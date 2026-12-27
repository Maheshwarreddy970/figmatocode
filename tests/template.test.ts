import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { unzipSync } from 'fflate'
import ts from 'typescript'
import { generateRaw as generate } from '../lib/generate'
import { templateRoutes, folderName, componentPath, pageSlugs } from '../lib/template-paths'
import { bundleMedia } from '../lib/media'
import { projectZip, writeTemplate } from '../lib/archive'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

test('template paths use lowercase slugs, nested routes and safe filenames', () => {
  const map = templateRoutes([
    '/',
    '/About',
    '/services',
    '/services/Deep-Clean',
    '/services/Deep-Clean/FAQ',
    '/services/index',
    '/HOME',
    '/CON',
  ])
  assert.equal(componentPath(''), 'home.tsx')
  assert.equal(componentPath(map.get('/services/Deep-Clean')!), 'services/deep-clean.tsx')
  assert.equal(map.get('/services/index'), 'services/page-index')
  assert.equal(map.get('/HOME'), 'home-2')
  assert.equal(map.get('/CON'), 'site-con')
  assert.equal(folderName('../My Pet\\Classic/..'), 'my-pet-classic')
  assert.equal(folderName('PUBLIC'), 'site-public')
  const keys = pageSlugs(templateRoutes(['/', '/services/wash', '/wash', '/products/wash', '/blog']))
  assert.equal(keys.get('services/wash'), 'services-wash')
  assert.equal(keys.get('products/wash'), 'products-wash')
  assert.equal(keys.get('wash'), 'wash')
  assert.equal(new Set(keys.values()).size, 5)
})

test('builder export follows the supplied seed contract, resolves media and renders editable components', async () => {
  const pages: Record<string, string> = {
    '/': '<header><a href="/">Clover</a></header><main><section id="hero"><p>/</p><svg viewBox="0 0 20 20"><use href="#paw"></use></svg><small>Neighborhood studio</small><h1><span style="opacity:0.001">Good</span> <span style="opacity:0.001">dogs</span></h1><p>Good hair days</p><a href="/services">Menu</a><a href="#story">More</a><img src="/photo.jpg" alt="Portrait"></section><section id="story"><h2>Visit</h2><a href="/About">About</a><a href="/contact">Contact</a></section></main><div id="svg-templates" aria-hidden="true"><svg id="paw" viewBox="0 0 20 20"><path d="M0 0L20 10Z"/></svg></div>',
    '/About':
      '<section id="story"><h1><span>Our</span> <strong>groomer</strong></h1><p>Say hello</p></section><section data-framer-name="Walk In Note">Walk-ins welcome</section>',
    '/contact':
      '<section id="intro"><h1>Request a visit</h1><form><label for="dog">Your dog</label><input name="dog" id="dog" type="text" required/><input type="text" name="spam" aria-hidden="true" tabindex="-1"><button>Send</button></form><a href="mailto:info@example.com">Email us</a></section>',
    '/services':
      '<section id="intro"><h1>Services</h1><div><a href="/services/Full-Groom"><h3>Groom</h3></a><a href="/services/bath"><h3>Bath</h3></a></div></section>',
    '/services/Full-Groom':
      '<main><h1>Full groom</h1><p>A full brush</p><p>From $85</p><p>90 minutes</p><img src="/photo.jpg"/></main>',
    '/services/bath': '<main><h1>Bath</h1><p>Soak</p></main>',
  }
  const result = await generate(
    { url: 'https://clover.framer.website', format: 'template', templateName: 'Classic', scope: 'site' },
    async (url) => {
      if (!Object.hasOwn(pages, url.pathname)) throw Error()
      return {
        url,
        text:
          '<!doctype html><html><head><meta name="generator" content="Framer"><title>Clover</title></head><body><div id="main">' +
          pages[url.pathname] +
          '</div></body></html>',
      }
    },
    () => {},
  )
  await bundleMedia(
    result,
    AbortSignal.timeout(30000),
    () => {},
    async () => ({ type: 'image/webp', bytes: Buffer.from('fixture') }),
  )
  const files = unzipSync(projectZip(result))
  assert.deepEqual(
    Object.keys(files).sort(),
    [
      'src/templates/petcare/classic/home.tsx',
      'src/templates/petcare/classic/seed.ts',
      'src/templates/petcare/classic/motion.ts',
      'src/templates/petcare/classic/full-groom.tsx',
      'src/templates/petcare/classic/bath.tsx',
      'src/templates/petcare/classic/contact.tsx',
      'src/templates/petcare/classic/about.tsx',
      'src/templates/petcare/classic/services.tsx',
      'src/templates/petcare/classic/components/common/service-page.tsx',
      'src/templates/petcare/classic/components/common/decorations.tsx',
      'public/assets/petcare/classic/media-1.webp',
      'public/assets/petcare/classic/vector-1.svg',
    ].sort(),
  )
  function loadSource(path: string) {
    const code = result.files['src/templates/petcare/classic/' + path]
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
    const api: Record<string, any> = {}
    function modules(name: string) {
      if (name === 'react') return require('react')
      if (name.endsWith('/motion')) return loadSource('motion.ts')
      if (name.startsWith('./components/common/')) return loadSource(name.slice(2) + '.tsx')
      if (name === '@/lib/model')
        return {
          sectionOrder: (page: any) => page.order || Object.keys(page.sections),
          sectionKind: (page: any, id: string) => page.sections[id]?.kind || id,
          siteLink: (base: string, value: string) => (value.startsWith('/') ? base + value : value),
          visible: (section: any) => !!section?.enabled,
        }
      if (name === '@/lib/utils') return { cn: (...args: string[]) => args.filter(Boolean).join(' ') }
      if (name === '@/components/blocks')
        return {
          isBlock: (_: unknown, id: string) => id === 'custom',
          Block: () => createElement('aside', null, 'Custom block'),
        }
      assert.equal(name, 'react/jsx-runtime')
      return require('react/jsx-runtime')
    }
    new Function('exports', 'require', compiled.outputText)(api, modules)
    return api
  }
  const { seed } = loadSource('seed.ts')
  assert.deepEqual(Object.keys(seed), ['label', 'description', 'pages'])
  assert.equal(seed.label, 'Classic')
  const home = seed.pages.home
  const hero = home.sections.hero
  assert.deepEqual(hero.styles, {})
  assert.equal(hero.fields.image, '')
  assert.ok(!('eyebrow-2' in hero.fields))
  assert.ok(!('heading-2' in hero.fields))
  assert.equal(seed.pages.about.sections.story.fields.heading, 'Our groomer')
  assert.equal(seed.pages.services.sections.intro.fields['button-link'], '/full-groom')
  assert.equal(hero.fields['button-2-link'], '#story')
  for (const page of Object.values(seed.pages) as any[])
    for (const [id, data] of Object.entries(page.sections) as [string, any][]) {
      for (const key of [id, ...Object.keys(data.fields)])
        assert.match(key, /^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    }
  assert.equal(hero.fields.eyebrow, 'Neighborhood studio')
  assert.equal(hero.fields.heading, 'Good dogs')
  assert.equal(hero.fields.body, 'Good hair days')
  assert.equal(hero.fields['button-text'], 'Menu')
  assert.equal(hero.fields['button-link'], '/services')
  assert.equal(seed.pages.about.sections.story.enabled, true)
  assert.equal(seed.pages.about.sections['walk-in-note'].fields.body, 'Walk-ins welcome')
  assert.equal(seed.pages.contact.sections.intro.fields['button-text'], 'Send')
  assert.equal(seed.pages.contact.sections.intro.fields['button-2-text'], 'Email us')
  function render(key: string) {
    const Component = loadSource(key + '.tsx').default
    return renderToStaticMarkup(
      createElement(Component, {
        page: seed.pages[key],
        settings: { name: 'Clover' },
        base: '/tenant',
        links: Object.keys(seed.pages)
          .filter((k) => seed.pages[k].enabled)
          .map((k) => ({ href: '/tenant/' + k })),
      }),
    )
  }
  for (const key of Object.keys(seed.pages)) assert.match(render(key), /<main id="content"/)
  assert.match(render('home'), /href="\/tenant\/about"/)
  assert.match(render('home'), /href="#story"/)
  assert.match(render('home'), /overflow-x-clip/)
  assert.ok(render('home').includes('src="/assets/petcare/classic/vector-1.svg"'))
  assert.match(render('full-groom'), /Full groom/)
  assert.match(render('bath'), /Soak/)
  assert.match(render('services'), /href="\/tenant\/full-groom"/)
  assert.match(render('contact'), /href="mailto:info@example.com"/)
  assert.ok(render('home').includes('src="/assets/petcare/classic/media-1.webp"'))
  hero.fields.image = 'https://example.org/changed.jpg'
  assert.ok(render('home').includes('src="https://example.org/changed.jpg"'))
  seed.pages.about.sections.story.fields.heading = 'A longer heading with different words'
  assert.ok(
    render('about')
      .replace(/<[^>]+>/g, '')
      .includes('A longer heading with different words'),
  )
  hero.fields.heading = 'New heading'
  hero.fields['background-color'] = '#a12345'
  hero.styles.heading = 'text-green-600'
  home.order = ['story', 'custom', 'copy', 'hero']
  home.sections.copy = { ...hero, kind: 'hero', fields: { ...hero.fields, heading: 'Copy of hero' } }
  const reordered = render('home')
  assert.match(reordered, /Visit[\s\S]*Custom block[\s\S]*Copy of hero[\s\S]*New heading/)
  assert.match(reordered, /text-green-600/)
  assert.match(reordered, /background-color:#a12345/)
  hero.enabled = false
  seed.pages.about.enabled = false
  assert.doesNotMatch(render('home'), /New heading|tenant\/about/)
  const writes = new Map<string, Uint8Array>()
  const dirs = new Set<string>()
  function directory(prefix = ''): FileSystemDirectoryHandle {
    return {
      async getDirectoryHandle(name: string, options?: { create?: boolean }) {
        const next = prefix + name + '/'
        if (!options?.create && !dirs.has(next)) throw new DOMException('Missing', 'NotFoundError')
        dirs.add(next)
        return directory(next)
      },
      async getFileHandle(name: string) {
        return {
          async createWritable() {
            return {
              write: async (data: Uint8Array) => {
                writes.set(prefix + name, data)
              },
              close: async () => {},
            }
          },
        }
      },
    } as unknown as FileSystemDirectoryHandle
  }
  await writeTemplate(result, directory(), () => {})
  assert.equal(writes.size, Object.keys(files).length)
  for (const [path, content] of writes) assert.deepEqual(content, files[path])
  await assert.rejects(
    writeTemplate(result, directory(), () => {}),
    /already exists/,
  )
})

test('template motion runs once per element inside an editor iframe and observes newly added sections', async () => {
  const { withRenderer } = await import('../lib/layout')
  const { templateMotionCSS, templateMotionSource } = await import('../lib/template-motion')
  const compiled = ts.transpileModule(templateMotionSource, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText
  await withRenderer(async (renderer) => {
    const tab = await renderer.context().browser()!.newPage({ reducedMotion: 'no-preference' })
    tab.setDefaultTimeout(8000)
    await tab.setContent('<iframe height="260" width="380"></iframe>')
    const frame = tab.frames()[1]
    await frame.setContent(
      '<style>' +
        templateMotionCSS +
        '</style><main id="content"><h1 data-fp-reveal="rise">Hello</h1><div style="height:1100px"></div><p data-fp-reveal="pop">Next</p><span hidden></span></main>',
    )
    // The React ref runs in the parent realm against the iframe portal node.
    await tab.evaluate((source) => {
      const doc = document.querySelector('iframe')!.contentDocument!
      const api: Record<string, any> = {}
      new Function('exports', 'require', source)(api, () => ({
        createElement(_: unknown, props: any) {
          return props
        },
      }))
      api.connectMotion(doc.querySelector('main'))
    }, compiled)
    await frame.waitForSelector('h1[data-fp-shown]', { state: 'attached' })
    assert.equal(await frame.locator('p').evaluate((n) => getComputedStyle(n).opacity), '0')
    await frame.locator('p').evaluate((n) => n.scrollIntoView({ behavior: 'instant' }))
    await frame.waitForSelector('p[data-fp-shown]', { state: 'attached' })
    assert.equal(await frame.locator('p').evaluate((n) => getComputedStyle(n).animationName), 'fp-zoom')
    await frame.evaluate(() => {
      const added = document.createElement('section')
      added.dataset.fpReveal = 'rise'
      added.textContent = 'Added'
      document.querySelector('main')!.prepend(added)
    })
    await frame.waitForSelector('section[data-fp-pending]', { state: 'attached' })
    await tab.emulateMedia({ reducedMotion: 'reduce' })
    await frame.waitForSelector('[data-fp-pending]', { state: 'detached' })
    assert.equal(await frame.locator('section').evaluate((n) => getComputedStyle(n).opacity), '1')
    assert.equal(await frame.locator('p').evaluate((n) => getComputedStyle(n).animationName), 'none')
  })
})

