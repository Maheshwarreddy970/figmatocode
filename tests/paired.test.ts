import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { generate } from '../lib/generate'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import ts from 'typescript'
import { posix } from 'node:path'

test('both exports use identical page pairs with inline graphics, motion and data', async () => {
  const read = async (url: URL) => {
    if (!['/', '/services/wash'].includes(url.pathname)) throw Error('missing')
    return {
      url,
      text:
        '<!doctype html><meta name="generator" content="Framer"><body><div id="main"><a href="/services/wash">Wash</a><section id="faq"><h1>' +
        (url.pathname === '/' ? 'Home' : 'Wash') +
        '</h1>' +
        ['One', 'Two', 'Three']
          .map(
            (x) =>
              '<article><h3>' +
              x +
              '?</h3><p>Answer ' +
              x +
              '</p><svg viewBox="0 0 4 4"><path d="M0 0L4 4"/></svg></article>',
          )
          .join('') +
        '</section></div></body>',
    }
  }
  const next = await generate(
    { url: 'https://example.framer.website', format: 'next', scope: 'site' },
    read,
    () => {},
  )
  const theme = await generate(
    { url: 'https://example.framer.website', format: 'template', scope: 'site' },
    read,
    () => {},
  )
  assert.deepEqual(next.files, theme.files)
  assert.equal(next.layout, 'flat')
  assert.ok(
    Object.keys(next.files).every(
      (p) => !/(motion\.(js|ts)|decorations\.(jsx|tsx)|seed.ts|tailwind.css)$/.test(p),
    ),
  )
  for (const page of next.pages) {
    assert.ok(page.file.endsWith('.tsx'))
    const source = next.files[page.file]
    assert.match(source, /import defaultContent from "\.\/index.json"/)
    assert.match(source, /function connectMotion/)
    assert.doesNotMatch(source, /from ["'](?:next|@\/|.*decorations)/)
    const api: Record<string, any> = {}
    const compiled = ts.transpileModule(source, {
      fileName: page.file,
      reportDiagnostics: true,
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    })
    assert.deepEqual(compiled.diagnostics, [])
    const jsonPath = posix.join(posix.dirname(page.file), 'master.json')
    const data = JSON.parse(next.files[jsonPath])
    new Function('exports', 'require', compiled.outputText)(api, (name: string) =>
      name === './master.json' ? data : require(name),
    )
    const html = renderToStaticMarkup(createElement(api.default))
    assert.match(html, new RegExp(page.path === '/' ? 'Home' : 'Wash'))
    assert.equal((html.match(/<article/g) || []).length, 3)
    data.pages[page.key].sections.faq.questions.push({
      ...data.page.sections.faq.questions[0],
      heading: 'Fourth',
    })
    assert.match(renderToStaticMarkup(createElement(api.default, { content: data })), /Fourth/)
  }
  assert.match(next.files['pages/services/wash.tsx'], /src\/templates\/petcare\/classic\/ServicesWash/)
})
