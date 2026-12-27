import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { load } from 'cheerio'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { generateRaw as generate } from '../lib/generate'
import { withRenderer } from '../lib/layout'
import type { Format } from '../lib/types'

const url = 'https://studio.framer.website'
function convert(format: Format, body: string, css: string) {
  const text =
    '<meta name="generator" content="Framer"><style>' +
    css +
    '</style><body><div id="main">' +
    body +
    '</div></body>'
  return generate(
    { url, format, scope: 'page' },
    async (url) => ({ url, text }),
    () => {},
  )
}

const breakpoints = `
  body {margin:0}
  .ssr-variant { display: contents }
  .phone article { padding: 8px }
  .tablet article { padding: 16px }
  .desktop article { padding: 32px }
  @media (max-width:809.98px) { .desktop,.tablet {display:none} }
  @media (min-width:810px) and (max-width:1199.98px) { .desktop,.phone {display:none} }
  @media (min-width:1200px) { .phone,.tablet {display:none} }
  .spacer { pointer-events:none; display:flex; width:100%; overflow:hidden }
  @keyframes drift { from {transform:translateY(1px)} to {transform:translateY(4px)} }
  .spark { animation:drift 2s linear infinite }
`

for (const format of ['next', 'template'] as const) {
  test(
    format + ' keeps a single desktop tree with mobile and tablet styles, motion and local assets',
    async () => {
      function variant(width: string, text: string) {
        return (
          '<div class="ssr-variant ' +
          width +
          '"><article data-framer-name="' +
          width +
          '">' +
          '<h2>' +
          text +
          '</h2><img src="/' +
          width +
          '.png" alt="portrait"></article></div>'
        )
      }
      const project = await convert(
        format,
        '<section data-framer-name="Hero">' +
          variant('phone', 'Phone only') +
          variant('desktop', 'Full title') +
          variant('tablet', 'Tablet only') +
          '<div class="spacer"><div style="aspect-ratio:5.5556 / 1; max-height:54px;width:1px"></div><div style="height:0;width:1176px"></div></div>' +
          '<div class="spark"></div><div class="phone"><a href="/unused">Removed link</a></div></section>',
        breakpoints,
      )
      const page = project.pages[0]
      assert.equal(load(page.body)('article').length, 1)
      assert.equal(load(page.body)('[data-fp-reveal]').length, 1)
      assert.deepEqual(
        project.assets.map((a) => a.url),
        [url + '/desktop.png'],
      )
      const files = Object.values(project.files).join('\n')
      assert.match(files, /Full title/)
      assert.doesNotMatch(
        files,
        /Phone only|Tablet only|Removed link|unused|w-294|5\.5556|:contents|:hidden|ssr-variant|data-fp-layer/,
      )
      assert.match(files, /@keyframes drift/)
      assert.match(files, /motion-safe:animate-\[/)
      await withRenderer(async (tab) => {
        await tab.setContent(
          '<!doctype html><style>' +
            (project.previewCSS || project.files['public/styles/tailwind.css']) +
            page.inlineCSS +
            '</style><body class="' +
            page.bodyClass +
            '"><main id="content">' +
            page.body +
            '</main>',
        )
        for (const [width, padding] of [
          [375, '8px'],
          [900, '16px'],
          [1440, '32px'],
        ] as const) {
          await tab.setViewportSize({ width, height: 850 })
          assert.deepEqual(
            await tab
              .locator('article')
              .evaluate((el) => [
                el.textContent,
                getComputedStyle(el).padding,
                el.getBoundingClientRect().width,
              ]),
            ['Full title', padding, width],
          )
        }
      })
    },
  )
}

test('inline template lists share markup but preserve per-card links, class overrides, text and images', async () => {
  const cards = Array.from(
    { length: 5 },
    (_, i) =>
      '<article data-framer-name="Product" style="padding:' +
      (i + 1) * 4 +
      'px"><a href="/item-' +
      i +
      '">Buy ' +
      i +
      '</a><h2>Product ' +
      i +
      '</h2><img src="/item-' +
      i +
      '.jpg" alt="Photo ' +
      i +
      '"></article>',
  ).join('')
  const { files } = await convert('template', '<section id="catalog">' + cards + '</section>', '')
  const folder = 'src/templates/petcare/classic/'
  const code = files[folder + 'home.tsx']
  assert.equal(code.match(/<article /g)?.length, 1)
  assert.match(code, /\.map\(\(item, index\)/)
  assert.equal(files[folder + 'parts/blocks.tsx'], undefined)
  function compile(path: string): Record<string, any> {
    const out: Record<string, any> = {}
    const transpiled = ts.transpileModule(files[folder + path], {
      fileName: path,
      reportDiagnostics: true,
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    })
    assert.deepEqual(transpiled.diagnostics, [])
    new Function('exports', 'require', transpiled.outputText)(out, (name: string) => {
      if (name === '@/lib/model')
        return {
          sectionOrder: () => ['catalog'],
          sectionKind: () => 'catalog',
          siteLink: (_: string, value: string) => value,
          visible: () => true,
        }
      if (name === '@/components/blocks') return { isBlock: () => false }
      if (name === '@/lib/utils') return { cn: (...args: string[]) => args.filter(Boolean).join(' ') }
      if (name === './motion') return { connectMotion: () => null }
      assert.equal(name, 'react/jsx-runtime')
      return require('react/jsx-runtime')
    })
    return out
  }
  const page = compile('seed.ts').seed.pages.home
  const section = page.sections.catalog
  section.styles.heading = 'text-blue-500'
  section.fields['item-1-title'] = 'Updated title'
  section.fields['photo-2-image'] = 'https://example.com/two.png'
  const html = renderToStaticMarkup(
    createElement(compile('home.tsx').default, {
      page,
      settings: {},
      base: '',
      links: [{ href: '/item-1' }],
    }),
  )
  const $ = load(html)
  assert.equal($('article').length, 5)
  assert.equal($('article.p-2 h2.text-blue-500').text(), 'Updated title')
  assert.equal($('article.p-2 img').attr('src'), 'https://example.com/two.png')
  assert.equal($('article.p-2 a').text(), 'Buy 1')
  assert.equal($('article.p-3 h2').text(), 'Product 2')
  assert.equal($('article a').length, 1)
})

test('keeps the working menu toggle without shipping a second header', async () => {
  const desktop =
    '<div class="ssr-variant desktop"><div data-framer-name="Desktop"><div data-framer-name="Menu Panel"><a href="/book">Book</a></div><div data-framer-name="Bar">Desktop brand</div></div></div>'
  const mobile =
    '<div class="ssr-variant phone"><div data-framer-name="Phone"><div data-framer-name="Menu Panel"><a href="/old">Old link</a></div><div data-framer-name="Bar">Mobile brand<div data-framer-name="Menu Button" aria-label="Menu">Open</div></div></div></div>'
  const css =
    '.ssr-variant {display:contents} @media(width < 50rem){.desktop{display:none}} @media(width >= 50rem){.phone{display:none}}'
  const p = await convert('next', '<header>' + mobile + desktop + '</header>', css)
  const body = p.pages[0].body
  assert.doesNotMatch(body, /Mobile brand|Old link|:contents/)
  assert.match(body, /Desktop brand/)
  await withRenderer(async (renderer) => {
    const tab = await renderer
      .context()
      .browser()!
      .newPage({ viewport: { width: 390, height: 844 } })
    await tab.setContent(
      '<!doctype html><style>' + p.files['public/styles/tailwind.css'] + '</style>' + body,
    )
    await tab.addScriptTag({ content: p.files['public/carousel.js'] })
    const toggle = tab.locator('[data-fp-toggle]')
    assert.equal(await toggle.count(), 1)
    await toggle.click({ timeout: 3000 })
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
    await tab.keyboard.press('Escape')
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
    await tab.setViewportSize({ width: 1440, height: 900 })
    assert.equal(await toggle.isVisible(), false)
  })
})

for (const format of ['next', 'template'] as const) {
  test(format + ' preserves published entrance timing and editable accent words', async () => {
    const animation = {
      title: {
        default: {
          initial: { opacity: 0.001, y: 240, rotate: -40, scale: 0 },
          animate: { rotate: -8, transition: { duration: 1.1, delay: 0.65, ease: [0.16, 1, 0.3, 1] } },
        },
      },
    }
    const project = await convert(
      format,
      '<section id="hero"><h1 data-framer-appear-id="title">Stay <span style="color:#ff0055">fresh</span></h1></section><script type="application/json" id="__framer__appearAnimationsContent">' +
        JSON.stringify(animation) +
        '</script>',
      'h1 {font-size:36px} @media(min-width:640px){h1{min-height:64px}}',
    )
    const page = project.pages[0],
      file = project.files[page.file]
    assert.match(file, /text-\[2\.25rem\]/)
    assert.match(file, /sm:min-h-16/)
    assert.match(file, /text-\[#ff0055\]/)
    assert.match(file, /rotate-\[-8deg\]/)
    assert.match(file, /--fp-y:240px/)
    assert.match(file, /--fp-wait:650ms/)
    assert.match(file, /--fp-time:1100ms/)
    assert.match(page.inlineCSS, /fp-appear/)
    if (format === 'template') {
      assert.match(project.files['src/templates/petcare/classic/seed.ts'], /"heading-accent": "fresh"/)
      assert.match(file, /ref=\{connectMotion\}/)
    } else
      assert.deepEqual(
        JSON.parse(project.files['content/index.json']).pages.home.sections.hero.headings.map(
          (s: string) => s.trim(),
        ),
        ['Stay', 'fresh'],
      )
  })
}

