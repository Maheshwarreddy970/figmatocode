import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import ts from 'typescript'
import { generateRaw as generate } from '../lib/generate'
import { isPublicIP, publicURL, readWithRetry, ConversionError, type Reader } from '../lib/network'
import { MAX_PAGES, type Options } from '../lib/types'

const origin = 'https://mystudio.framer.website'
const entry: Options = { url: origin, scope: 'page', format: 'next' }
const page = (content: string) => `<!doctype html>
<html lang="en"><head><meta name="generator" content="Framer 1.0">
<title>My studio</title><meta name="description" content="A project">
<style>.panel {background-image:url(/photo.jpg)} @media(max-width:800px){.panel{color:red}}</style>
</head><body class="studio">
<div id="main" data-framer-hydrate-v2="{}">${content}</div>
</body></html>`
const mock =
  (files: Record<string, string>): Reader =>
  async (url) => {
    assert.equal(url.origin, origin)
    if (!Object.hasOwn(files, url.pathname)) throw new Error('Missing page')
    return { url, text: files[url.pathname] }
  }
const noop = () => {}

test('accepts bare domains and custom paths, rejects non-public and editor links', () => {
  assert.equal(publicURL(' studio.example.com/hello#contact ').href, 'https://studio.example.com/hello')
  for (const url of [
    'file:///x',
    'https://localhost/',
    'http://user:pass@example.org',
    'https://127.0.0.1',
    'https://[::1]',
    'http://site.local',
    'https://a.com:4000',
    'https://framer.com/projects/abc',
    'broken url',
  ]) {
    assert.throws(() => publicURL(url))
  }
  for (const ip of [
    '127.0.0.1',
    '10.0.2.3',
    '172.16.2.3',
    '192.168.1.254',
    '169.254.169.254',
    '::1',
    'fe80::1',
    '::ffff:192.168.1.1',
    'fc00::1',
  ])
    assert.equal(isPublicIP(ip), false, ip)
  assert.ok(isPublicIP('8.8.8.8'))
  assert.ok(isPublicIP('2606:4700:4700::1111'))
})

test('generates editable JSX, compiles Tailwind, and keeps breakpoints', async () => {
  const html =
    page(`<main data-framer-appear-id="title" class="panel" style="display:flex;flex-direction:column;opacity:0.001;transform:translateY(4px)">
  <h1>Welcome {"designer"}</h1>
  <a href="./work">Work</a>
  <img src="https://framerusercontent.com/images/a.png" style="width:100%;object-fit:cover">
  <svg viewBox="0 0 10 10"><path stroke-width="3" d="M0 0"></path></svg></main>`)
  const project = await generate(entry, mock({ '/': html }), noop)
  const jsx = project.files['pages/index.jsx']
  assert.match(jsx, /export default function Page/)
  assert.match(jsx, /className="[^"]*flex flex-col/)
  assert.match(jsx, /data-fp-reveal="custom"/)
  assert.match(jsx, /src="\/assets\/vector-1.svg"/)
  assert.match(project.files['public/assets/vector-1.svg'], /stroke-width="3"/)
  const data = JSON.parse(project.files['content/index.json'])
  assert.equal(data.links[0], '/work')
  assert.equal(data.images[0], '/assets/media-1.png')
  assert.equal(data.pages.home.sections.hero.headings[0], 'Welcome {"designer"}')
  assert.match(jsx, /import content from "\.\.\/content\/index.json"/)
  assert.match(jsx, /href=\{content.links\[0\]\}/)
  assert.match(jsx, /src=\{content.images\[0\]\}/)
  assert.match(jsx, /\{sections.hero.headings\[0\]\}/)
  assert.doesNotMatch(jsx, /useEffect|Welcome|photo.jpg|a.png|My studio|A project/)
  assert.ok(!Object.keys(project.files).some((name) => name.includes('animations-')))
  assert.doesNotMatch(jsx, /data-framer-|style=|0\.001|translateY|dangerouslySetInnerHTML/)
  assert.match(project.files['tailwind.input.css'], /@keyframes fp-rise/)
  assert.equal(data.backgrounds, undefined)
  assert.ok(jsx.includes('/assets/media-2.jpg'))
  assert.match(project.files['public/styles/tailwind.css'], /display: flex;/)
  assert.match(project.files['public/styles/tailwind.css'], /@media/)
  assert.deepEqual(
    project.assets.map((a) => a.url),
    ['https://framerusercontent.com/images/a.png', origin + '/photo.jpg'],
  )
  const parsed = ts.transpileModule(jsx, {
    fileName: 'index.jsx',
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  })
  assert.deepEqual(parsed.diagnostics, [])
})

test('site follows links and sitemap, collecting all pages into one JSON file', async () => {
  const files = {
    '/': page('<a href="/work/case#hero">Case</a><a href="https://example.com">External</a>'),
    '/work/case': page('<a href="/">Home</a><a href="/work/case#hero">Up</a>'),
    '/about': page('About'),
    '/sitemap.xml':
      '<urlset><url><loc>' +
      origin +
      '/about</loc></url><url><loc>' +
      origin +
      '/missing</loc></url></urlset>',
  }
  const result = await generate({ ...entry, scope: 'site' }, mock(files), noop)
  assert.equal(result.pages.length, 3)
  const data = JSON.parse(result.files['content/index.json'])
  assert.deepEqual(Object.keys(data.pages), ['home', 'work/case', 'about'])
  assert.deepEqual(data.links, ['/work/case/#hero', 'https://example.com/', '/', '#hero'])
  assert.deepEqual(
    Object.keys(result.files).filter((f) => f.startsWith('content/')),
    ['content/index.json'],
  )
  assert.ok(
    result.files['pages/work/case.jsx'].includes('import content from "../../content/index.json"'),
  )
  assert.ok(!Object.keys(result.files).some((f) => f.endsWith('.html')))
  assert.match(result.warnings.join(), /1 linked page/)
})

test('drops embedded scripts, event handlers, forms endpoints and unsafe URLs', async () => {
  const html =
    page(`<script>alert(1)</script><iframe src="https://example.org"></iframe><form action="https://example.org"><input onfocus="hello()"></form>
  <a href="javascript:void(0)" onclick="hello()">Hello</a><img src="javascript:void(0)" onerror="hello()">`)
  const result = await generate(entry, mock({ '/': html }), noop)
  assert.doesNotMatch(
    Object.values(result.files).join('').replace('<script src="/motion.js" data-next-motion="" />', ''),
    /javascript:|hello\(\)|alert\(1\)|<iframe|example\.org|<script\b/,
  )
  assert.match(result.warnings.join(), /Forms/)
})

test('reports excessive JSX nesting without switching formats', async () => {
  const html = page('<div>'.repeat(190) + '<p>Deep</p>' + '</div>'.repeat(190))
  await assert.rejects(generate(entry, mock({ '/': html }), noop), /generate JSX/)
})

test('respects site size limits and reports missing pages', async () => {
  const links = Array.from(
    { length: MAX_PAGES + 2 },
    (_, i) => '<a href="/test' + i + '">Link</a>',
  ).join('')
  const result = await generate(
    { ...entry, scope: 'site' },
    async (url) => ({ url, text: page(url.pathname === '/' ? links : 'Hello') }),
    noop,
  )
  assert.equal(result.pages.length, MAX_PAGES)
  assert.match(result.warnings.join(), /up to/)
})

test('rejects pages that are not published Framer output', async () => {
  await assert.rejects(
    generate(entry, mock({ '/': '<html><body>unrelated</body></html>' }), noop),
    /published Framer/,
  )
})

test('restores hidden carousel slides and supplies local controls', async () => {
  const html = page(
    '<section style="opacity:0.001"><div><ul><li aria-hidden="false"><div style="visibility:hidden">Slide A</div></li><li aria-hidden="true">Clone</li></ul></div><fieldset><button aria-label="Next">Next</button></fieldset></section>',
  )
  const result = await generate(entry, mock({ '/': html }), noop)
  assert.doesNotMatch(result.pages[0].body, /Clone|visibility:hidden|opacity:0.001/)
  assert.match(result.files['public/carousel.js'], /data-export-track/)
})

test('resolves a Marketplace listing to its published preview before exporting', async () => {
  const project = await generate(
    { ...entry, url: 'https://www.framer.com/marketplace/templates/demo/' },
    async (url) => ({
      url,
      text:
        url.hostname === 'www.framer.com'
          ? '<a href="' + origin + '">Show Preview</a>'
          : page('Public preview'),
    }),
    noop,
  )
  assert.equal(project.source, origin + '/')
  assert.match(project.files['content/index.json'], /Public preview/)
})

test('retries a dropped connection and reports certificate errors without retrying', async () => {
  const signal = new AbortController().signal
  let calls = 0
  const result = await readWithRetry('example.com', signal, async () => {
    if (++calls === 1) throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })
    return 'ok'
  })
  assert.equal(result, 'ok')
  assert.equal(calls, 2)
  await assert.rejects(
    readWithRetry('example.com', signal, async () => {
      calls++
      throw new TypeError('fetch failed', { cause: { code: 'CERT_HAS_EXPIRED' } })
    }),
    /certificate verification/,
  )
  assert.equal(calls, 3)
  await assert.rejects(
    readWithRetry('example.com', signal, async () => {
      throw new TypeError('fetch failed', { cause: new ConversionError('Only public websites') })
    }),
    /Only public websites/,
  )
})

test('corrects an accidental trailing v on a Framer domain and preserves the path', async () => {
  const result = await generate(
    { ...entry, url: origin + 'v/work?lang=en' },
    mock({ '/work': page('Project') }),
    noop,
  )
  assert.equal(result.source, origin + '/work?lang=en')
  assert.match(result.warnings.join(), /Corrected/)
})

test('resolves inherited Framer tokens into responsive Tailwind markup', async () => {
  const html =
    page(`<div class="framer-Ed1hs" style="--token-Ri7pJcKrS:#b6fa5b;--token-Fy5TaejQe:#183523;background-color:var(--token-Ri7pJcKrS);border-radius:100px">
 <p class="framer-text" style="--extracted-x:var(--token-Fy5TaejQe);--framer-text-color:var(--extracted-x)">Compassionate care. Healthier pets.</p></div>`).replace(
      '</style>',
      `
 .framer-Ed1hs{display:flex;padding:8px 16px}
 .framer-text{color:var(--framer-text-color);font-weight:600}
 @media(min-width:810px){.framer-Ed1hs{padding:16px 32px}}
 </style>`,
    )
  const result = await generate(entry, mock({ '/': html }), noop)
  const source = result.files[result.pages[0].file]
  assert.match(source, /bg-\[#b6fa5b\]/)
  assert.match(source, /rounded-\[6\.25rem\]/)
  assert.match(source, /text-\[#183523\]/)
  assert.match(source, /font-semibold/)
  assert.match(source, /min-\[810px\]:px-8/)
  assert.doesNotMatch(source, /\bstyle=|framer-|var\(--|data-styles-preset/)
  assert.doesNotMatch(Object.values(result.files).join(''), /--token-|--extracted-|\.framer-/)
})

test('exported entrances wait for the viewport and respect reduced motion', async () => {
  const { withRenderer } = await import('../lib/layout')
  const fixture = page(`
    <header><div data-framer-name="Scrolled Backdrop" style="opacity:0"></div><h1>Navigation</h1></header>
    <div style="height:1500px"></div>
    <div style="display:flex">
      <article><h2>First</h2></article>
      <article><h2>Second</h2></article>
    </div>
    <div style="height:1200px"></div>
    <h2>Last</h2>`)
  const { files, pages } = await generate(entry, mock({ '/': fixture }), noop)
  const firstPage = pages[0]
  files['index.html'] =
    '<html><head><style>' +
    firstPage.inlineCSS +
    files['public/styles/tailwind.css'] +
    '</style><script src="/public/motion.js"></script></head><body>' +
    firstPage.body +
    '</body></html>'
  await withRenderer(async (renderer) => {
    const browser = renderer.context().browser()!
    const tab = await browser.newPage({ reducedMotion: 'no-preference' })
    tab.setDefaultTimeout(5000)
    await tab.route('**/*', (route) => {
      const name = new URL(route.request().url()).pathname.slice(1) || 'index.html'
      if (!files[name]) return route.abort()
      const contentType = name.endsWith('.js')
        ? 'text/javascript'
        : name.endsWith('.css')
          ? 'text/css'
          : 'text/html'
      return route.fulfill({ contentType, body: files[name] })
    })
    await tab.goto(origin)
    assert.equal(await tab.locator('header [data-fp-reveal],article [data-fp-reveal]').count(), 0)
    const first = tab.locator('article').first()
    const opacity = () => first.evaluate((el) => getComputedStyle(el).opacity)
    await tab.mouse.wheel(0, 420)
    await tab.waitForFunction(() => scrollY > 0)
    assert.ok((await tab.evaluate(() => scrollY)) < 420)
    await tab.waitForFunction(() => scrollY === 420)
    // The animation shorthand must not reset the header's 90px scroll range.
    await tab.waitForFunction(
      () => getComputedStyle(document.querySelector('header div')!).opacity === '1',
    )
    assert.equal(await opacity(), '0')
    assert.equal(await first.getAttribute('data-fp-shown'), null)
    await first.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }))
    await tab.locator('article[data-fp-shown="1"]').waitFor()
    assert.deepEqual(
      await tab.locator('article').evaluateAll((els) =>
        els.map((el) => {
          const style = getComputedStyle(el)
          return [style.animationName, style.animationDelay]
        }),
      ),
      [
        ['fp-rise', '0s'],
        ['fp-rise', '0.075s'],
      ],
    )
    await tab.waitForFunction(() => {
      const alpha = Number(getComputedStyle(document.querySelector('article')!).opacity)
      return alpha > 0 && alpha < 1
    })
    await first.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)).then(() => true))
    assert.equal(await opacity(), '1')
    await tab.emulateMedia({ reducedMotion: 'reduce' })
    await tab.waitForSelector('html:not([data-fp-motion])')
    assert.equal(
      await tab
        .locator('h2')
        .last()
        .evaluate((el) => getComputedStyle(el).opacity),
      '1',
    )
    assert.equal(
      await tab.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior),
      'auto',
    )
    await tab.reload()
    assert.equal(await tab.locator('[data-fp-shown]').count(), 0)
    assert.equal(await opacity(), '1')
  })
})

test('reuses photos, text and hrefs while keeping icons and attributes out of the catalog', async () => {
  const fixture = page(`<h1>Same title</h1><a href="/about">Visit</a><a href="/about">Go</a>
  <a href="./">See prices</a><div id="prices"></div>
  <img src="/dog.webp" alt="Dog portrait" srcset="/old.webp 2x"><img src="/logo.svg">
  <img data-framer-name="Icon" src="/paw.png" alt=""><input type="hidden" value="example.framer.website">
  <ul><li>First offer</li><li>Second offer</li></ul>`).replace(
    '</head>',
    '<link rel="canonical" href="/"></head>',
  )
  const p = await generate(
    { ...entry, scope: 'site' },
    mock({
      '/': fixture,
      '/about': page(
        '<h1>Same title</h1><img src="/dog.webp" alt="Other alt"><a href="/about">Back</a><a href="#home">Home</a>',
      ),
    }),
    noop,
  )
  const json = p.files['content/index.json'],
    data = JSON.parse(json)
  assert.deepEqual(data.links, ['/about/', '#prices', '#home', '/'])
  assert.deepEqual(data.images, ['/assets/media-1.webp'])
  assert.deepEqual(data.pages.home.sections.hero.headings, ['Same title'])
  assert.deepEqual(data.pages.about.sections.hero.headings, ['Same title'])
  assert.deepEqual(data.pages.home.sections.hero.items, ['First offer', 'Second offer'])
  assert.doesNotMatch(json, /logo|Dog portrait|Other alt|srcSet|\.svg|paw|old.webp/)
  assert.doesNotMatch(Object.values(p.files).join(''), /framer/i)
  assert.match(p.files['pages/index.jsx'], /canonical" href=\{content.links\[3\]/)
  assert.match(p.files['pages/about.jsx'], /sections.hero.headings\[0\]/)
  assert.match(p.files['pages/about.jsx'], /content.images\[0\]/)
})
test('large catalogs retain every text value within the line budget', async () => {
  const { siteContent } = await import('../lib/content')
  const { load } = await import('cheerio')
  const doc = {
    url: new URL(origin),
    $: load(Array.from({ length: 4200 }, (_, i) => '<p>Offer ' + i + '</p>').join('')),
  }
  const { json } = siteContent([
    { doc, route: '', title: 'Offers', description: '', icons: new WeakSet() },
  ])
  assert.ok(json.split('\n').length <= 4000)
  assert.equal(JSON.parse(json).pages.home.sections.other.copy.at(-1), 'Offer 4199')
})
test('download includes local assets with verified extensions and static SVG icons', async () => {
  const { bundleMedia, staticSVG } = await import('../lib/media')
  const { projectZip } = await import('../lib/archive')
  const { unzipSync } = await import('fflate')
  const svg = Buffer.from(
    '<svg onload="bad()"><script>bad()</script><image href="https://example.org/img"/><rect width="5"/></svg>',
  )
  assert.doesNotMatch(staticSVG(svg).toString(), /script|bad|example.org/)
  const p = await generate(entry, mock({ '/': page('<img src="/a.png"><img src="/b.svg">') }), noop)
  await bundleMedia(p, new AbortController().signal, noop, async (url) =>
    url.endsWith('svg')
      ? { type: 'image/svg+xml', bytes: svg }
      : { type: 'image/webp', bytes: Buffer.from('photo') },
  )
  const files = unzipSync(projectZip(p))
  assert.ok(files['public/assets/media-1.webp'])
  assert.ok(files['public/assets/media-2.svg'])
  assert.deepEqual(JSON.parse(p.files['content/index.json']).images, ['/assets/media-1.webp'])
})

test('groups page sections, keeps headers inline and measures local output at both viewports', async () => {
  const { measureSections } = await import('../lib/measure')
  const header =
    '<header><nav><a href="/about"><span>About</span></a></nav>' +
    '<div><b>Hi</b></div>'.repeat(6) +
    '</header>'
  const content = (title: string) =>
    page(
      header +
        '<div><a href="/about" aria-label="Built by studio" style="display:block;width:80px;height:24px">Built by</a></div>' +
        '<div><a href="/about" aria-label="Built by studio" style="display:none"></a></div>' +
        '<div id="overlay" data-framer-name="Site overlay" style="position:fixed"><p>Loading</p></div>' +
        '<main><section data-framer-name="Hero" style="height:200px;width:100vw"><h1>' +
        title +
        '</h1></section><section id="services"><h2>Services</h2><a href="#services">More</a></section></main>',
    )
  const result = await generate(
    { ...entry, scope: 'site' },
    mock({ '/': content('Home'), '/about': content('About us') }),
    noop,
  )
  await measureSections(result, noop)
  const { pages, shared, links } = JSON.parse(result.files['content/index.json'])
  assert.deepEqual(pages.home.sections.hero.headings, ['Home'])
  assert.deepEqual(pages.about.sections.hero.headings, ['About us'])
  assert.deepEqual(pages.home.sections.hero.size, { desktop: '1440 × 200', mobile: '390 × 200' })
  assert.deepEqual(pages.about.sections.services.headings, ['Services'])
  assert.equal(links[pages.about.sections.services.linkIds[0]], '#services')
  assert.deepEqual(shared.header.labels, ['About'])
  assert.deepEqual(shared.credits.labels, ['Built by'])
  assert.equal(shared.credits.size.desktop, '80 × 24')
  assert.equal(pages.home.sections.other, undefined)
  assert.deepEqual(shared.siteOverlay.copy, ['Loading'])
  assert.equal(result.files['components/Blocks.jsx'], undefined)
  for (const file of ['pages/index.jsx', 'pages/about.jsx']) {
    assert.match(result.files[file], /<header/)
    assert.doesNotMatch(result.files[file], /<Header /)
  }
})
test('deduplicates static vectors, preserves their colors and keeps editable SVG text live', async () => {
  const graphic =
    '<svg viewBox="0 0 10 10" aria-label="Star" style="color:#12abcd;width:20px"><path fill="currentColor" d="M0 0H10V10Z" onclick="evil()"/></svg>'
  const result = await generate(
    entry,
    mock({ '/': page(graphic.repeat(2) + '<svg><text>Editable</text></svg>') }),
    noop,
  )
  const file = result.files['pages/index.jsx']
  assert.equal(file.match(/<Decor.Vector1 \/>/g)?.length, 2)
  assert.match(result.files['components/common/decorations.jsx'], /src="\/assets\/vector-1.svg"/)
  assert.equal(Object.keys(result.files).filter((k) => k.endsWith('.svg')).length, 1)
  assert.match(file, /<svg/)
  assert.match(result.files['content/index.json'], /Editable/)
  assert.doesNotMatch(result.files['content/index.json'], /vector-|Star/)
  const vector = result.files['public/assets/vector-1.svg']
  assert.match(vector, /fill="#12abcd"/i)
  assert.doesNotMatch(vector, /evil|currentColor|onclick|<script/)
})

test('shares an SVG registry and static graphics across service URLs while keeping editable fields local', async () => {
  const graphic = '<div style="width:30px"><img src="/star.svg"></div>'
  const registry =
    '<div id="svg-templates" aria-hidden="true">\n<svg id="mark" viewBox="0 0 8 8"><path d="M0 0L3 3"/></svg>\n</div>'
  const service = (name: string) =>
    page(
      '<section id="intro"><div><h1>' +
        name +
        '</h1><img src="/' +
        name +
        '.jpg"></div>' +
        graphic +
        '</section>' +
        registry,
    )
  const project = await generate(
    { ...entry, scope: 'site' },
    mock({
      '/': page('<a href="/services/cut">Cut</a><a href="/services/wash">Wash</a>' + graphic + registry),
      '/services/cut': service('Trim'),
      '/services/wash': service('Bath'),
    }),
    noop,
  )
  const files = project.files,
    shared = files['components/common/decorations.jsx']
  assert.equal(shared.match(/id="svg-templates"/g)?.length, 1)
  assert.doesNotMatch(shared, /content\.|sections\.|Trim|Bath|startMotion/)
  assert.match(files['pages/index.jsx'], /<Decor.SvgTemplates \/>/)
  assert.match(files['pages/index.jsx'], /<Decor.Decoration/)
  const path = 'pages/services/[...slug].jsx',
    code = files[path]
  assert.deepEqual(
    Object.keys(files).filter((f) => f.startsWith('pages/services/')),
    [path],
  )
  assert.equal(code.match(/<h1/g)?.length, 1)
  assert.match(code, /\.\.\/\.\.\/components\/common\/decorations/)
  const api: Record<string, any> = {}
  const compiled = ts.transpileModule(code, {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: path,
    reportDiagnostics: true,
  })
  assert.deepEqual(compiled.diagnostics, [])
  new Function('exports', 'require', compiled.outputText)(api, () => ({}))
  assert.deepEqual(api.getStaticPaths().paths.sort(), ['/services/cut', '/services/wash'])
  const data = JSON.parse(files['content/index.json'])
  for (const [slug, name] of [
    ['cut', 'Trim'],
    ['wash', 'Bath'],
  ]) {
    const { props } = api.getStaticProps({ params: { slug: [slug] } })
    assert.equal(data.pages[props.contentKey].sections.intro.headings[0], name)
  }
})

test('JSON collections keep FAQ rows editable and render newly added entries', async () => {
  const result = await generate(
    entry,
    mock({
      '/': page(
        '<section id="faq"><h2>Questions</h2>' +
          ['One', 'Two', 'Three']
            .map((x) => '<article><h3>' + x + '?</h3><p>Answer ' + x + '</p></article>')
            .join('') +
          '</section>',
      ),
    }),
    noop,
  )
  const code = result.files['pages/index.jsx'],
    data = JSON.parse(result.files['content/index.json'])
  assert.match(code, /sections.faq.questions.map/)
  assert.equal(data.pages.home.sections.faq.questions.length, 3)
  assert.deepEqual(data.pages.home.sections.faq.headings, ['Questions'])
  const rows = data.pages.home.sections.faq.questions
  rows.push({ ...rows[0], heading: 'Four?', text: 'Fourth answer' })
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { createElement } = await import('react')
  const api: Record<string, any> = {}
  const compiled = ts.transpileModule(code, {
    fileName: 'index.jsx',
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  })
  new Function('exports', 'require', compiled.outputText)(api, (name: string) =>
    name.endsWith('.json') ? data : name === 'next/head' ? () => null : require(name),
  )
  const html = renderToStaticMarkup(createElement(api.default))
  assert.match(html, /Four\?/)
  assert.match(html, /Fourth answer/)
  assert.equal((html.match(/<article/g) || []).length, 4)
})
