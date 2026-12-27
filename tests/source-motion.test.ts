import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { load } from 'cheerio'
import { readEntrances, entranceCSS } from '../lib/entrances'
import { motionMetadata, restoreMotion } from '../lib/source-motion'
import { interactiveMotionSource, interactiveMotionCSS } from '../lib/interactive-motion'
import ts from 'typescript'
import { chromium } from 'playwright-core'

test('preserves inline blur and word staggering without an appear script', () => {
  const $ = load(
    '<h1><span style="opacity:0.001;filter:blur(10px);transform:translateY(50px)">Hello</span> <span style="opacity:0.001;filter:blur(10px);transform:translateY(50px)">world</span></h1>',
  )
  const map = readEntrances($)
  assert.ok(map.get($('span')[0])?.includes('[--fp-blur:10px]'))
  assert.ok(map.get($('span')[1])?.includes('[--fp-wait:280ms]'))
  assert.match(entranceCSS, /filter:blur/)
})

test('reads literal slideshow data without executing published JavaScript', async () => {
  const source = `throw Error('never run'); render(Component, {slides:[{image:image({src:'https://example.com/a.jpg'},'One')},{image:image({src:'https://example.com/b.jpg'},'Two')}],animation:{autoplay:true,interval:7,fade:1.4}}); jsx(motion.nav,{variants:{scrolled:{backgroundColor:'#123456'}}});`
  assert.equal(motionMetadata(source).slides[0].interval, 7)
  const $ = load(
    '<script src="https://example.com/script_main.test.mjs"></script><div data-framer-name="Nav"><nav></nav></div><div aria-roledescription="carousel"><div><img src="https://example.com/a.jpg"></div><button aria-label="Show photo 1"></button><button aria-label="Show photo 2"></button></div>',
  )
  await restoreMotion(
    $,
    new URL('https://example.com'),
    async (url) => ({ url, text: source }),
    new Set(),
  )
  assert.equal($('[data-fp-slide]').length, 2)
  assert.equal($('[data-fp-slideshow]').attr('data-fp-slideshow'), '7000')
  assert.equal($('nav').attr('data-fp-scroll-color'), '#123456')
  assert.equal($('img').last().attr('alt'), 'Two')
})

test('inline runtime restores scroll color, slideshow, comparison and cleans up', async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } })
    await page.setContent(
      `<style>${interactiveMotionCSS}</style><main><nav data-fp-scroll-color="#123456" style="position:fixed;top:0">Nav</nav><div data-fp-slideshow="5000" data-fp-fade="0"><div data-fp-slide="0">One</div><div data-fp-slide="1">Two</div><button data-fp-photo="0">One</button><button data-fp-photo="1">Two</button></div><div data-fp-compare style="width:400px;height:80px;position:relative"><div data-fp-compare-layer></div><div data-fp-compare-position><button data-fp-compare-handle role="slider" aria-valuenow="50">Drag</button></div></div><ul data-fp-ticker style="display:flex;width:400px"><li style="width:300px;flex-shrink:0">A</li><li style="width:300px;flex-shrink:0">B</li></ul><div style="height:2000px"></div></main>`,
    )
    await page.addScriptTag({
      content:
        ts.transpile(interactiveMotionSource, { target: ts.ScriptTarget.ES2022 }) +
        ';window.stopMotion=connectInteractiveMotion(document.querySelector("main"));',
    })
    await page.locator('[data-fp-photo="1"]').click()
    assert.equal(await page.locator('[data-fp-slide="1"]').getAttribute('aria-hidden'), 'false')
    await page.locator('[data-fp-compare-handle]').press('ArrowRight')
    assert.equal(await page.locator('[data-fp-compare-handle]').getAttribute('aria-valuenow'), '55')
    await page.evaluate(() => window.scrollTo(0, 800))
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('nav')!).backgroundColor === 'rgb(18, 52, 86)',
    )
    assert.equal(await page.locator('[data-fp-ticker] > li').count(), 4)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.waitForFunction(
      () => document.querySelector('[data-fp-ticker]')!.getAnimations().length === 0,
    )
    await page.evaluate(() => (window as any).stopMotion())
    assert.equal(await page.locator('[data-fp-ticker] > li').count(), 2)
    assert.equal(await page.locator('nav').evaluate((n) => (n as HTMLElement).style.backgroundColor), '')
  } finally {
    await browser.close()
  }
})

test('both export modes keep verified WOFF2 served as binary data', async () => {
  const { bundleMedia } = await import('../lib/media')
  const font = Buffer.alloc(48)
  font.write('wOF2', 0)
  font.writeUInt32BE(48, 8)
  for (const format of ['next', 'template'] as const) {
    const project = {
      name: 'sample',
      source: 'https://example.com',
      format,
      files: { 'README.md': '' },
      pages: [],
      warnings: [],
      assets: [{ url: 'https://example.com/font.woff2', path: '/assets/media-1.woff2' }],
    }
    await bundleMedia(
      project,
      new AbortController().signal,
      () => {},
      async () => ({ type: 'application/octet-stream', bytes: font }),
    )
    assert.equal(project.assets[0].path, '/assets/media-1.woff2')
    assert.match(project.assets[0].url, /^data:font\/woff2;/)
    assert.deepEqual(project.warnings, [])
  }
})
