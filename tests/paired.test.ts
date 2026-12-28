import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { singlePageFiles, singlePageZip } from '../lib/archive'
import { unzipSync } from 'fflate'
import { generate } from '../lib/generate'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import ts from 'typescript'
import { posix, resolve } from 'node:path'

test('both exports use identical flat TSX pages and a shared catalog with inline graphics, motion and data', async () => {
  const read = async (url: URL) => {
    if (!['/', '/about', '/services/wash', '/services/style'].includes(url.pathname))
      throw Error('missing')
    return {
      url,
      text:
        '<!doctype html><meta name="generator" content="Framer"><body><div id="main"><a href="/services/wash">Wash</a><a href="/services/style">Style</a><a href="/about">About</a><section id="faq"><h1>' +
        (url.pathname === '/' ? 'Home' : url.pathname.split('/').pop()) +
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
  assert.equal(
    next.pages
      .filter((p) => p.path.startsWith('/services/'))
      .map((p) => p.file)
      .filter((v, i, a) => a.indexOf(v) === i).length,
    1,
  )
  assert.equal(Object.keys(next.files).filter((p) => p.endsWith('/master.json')).length, 1)
  assert.ok(next.files['src/templates/petcare/classic/About.tsx'])
  assert.ok(
    Object.keys(next.files).every(
      (p) => !/(motion\.(js|ts)|decorations\.(jsx|tsx)|seed.ts|tailwind.css)$/.test(p),
    ),
  )
  for (const page of next.pages) {
    assert.ok(page.file.endsWith('.tsx'))
    const handoff = singlePageFiles(next, page.key)
    assert.deepEqual(Object.keys(JSON.parse(handoff['content.json']).pages), [page.key])
    assert.match(handoff['page.tsx'], /export default function Page\(\)/)
    assert.doesNotMatch(handoff['page.tsx'], /pageKey\?:|master.json/)
    const module: Record<string, any> = {}
    const js = ts.transpileModule(handoff['page.tsx'], {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }).outputText
    new Function('exports', 'require', js)(module, (name: string) =>
      name === './content.json' ? JSON.parse(handoff['content.json']) : require(name),
    )
    assert.match(
      renderToStaticMarkup(createElement(module.default)),
      new RegExp(page.path === '/' ? 'Home' : page.path.split('/').pop()!),
    )
    const zip = unzipSync(singlePageZip(next, page.key))
    assert.ok(zip['page.tsx'] && zip['content.json'])
    assert.ok(
      Object.keys(zip).every(
        (path) => ['page.tsx', 'content.json'].includes(path) || path.startsWith('public/'),
      ),
    )
    const source = next.files[page.file]
    assert.match(source, /import defaultContent from "\.\/master.json"/)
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
    const html = renderToStaticMarkup(createElement(api.default, { pageKey: page.key }))
    assert.match(html, new RegExp(page.path === '/' ? 'Home' : page.path.split('/').pop()!))
    assert.equal((html.match(/<article/g) || []).length, 3)
    data.pages[page.key].sections.faq.questions.push({
      ...data.pages[page.key].sections.faq.questions[0],
      heading: 'Fourth',
    })
    assert.match(
      renderToStaticMarkup(createElement(api.default, { content: data, pageKey: page.key })),
      /Fourth/,
    )
  }

  // Type-check the generated pages against real React declarations, including
  // shared service layouts. Transpilation alone misses invalid DOM props.
  const root = resolve('__generated_typecheck__').replaceAll('\\', '/')
  const virtual = new Map(Object.entries(next.files).map(([name, text]) => [root + '/' + name, text]))
  const config: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    esModuleInterop: true,
    resolveJsonModule: true,
  }
  const host = ts.createCompilerHost(config)
  const fallbackRead = host.readFile.bind(host),
    exists = host.fileExists.bind(host),
    directory = host.directoryExists!.bind(host)
  const normalize = (path: string) => path.replaceAll('\\', '/')
  host.readFile = (path) => virtual.get(normalize(path)) ?? fallbackRead(path)
  host.fileExists = (path) => virtual.has(normalize(path)) || exists(path)
  host.directoryExists = (path) =>
    [...virtual.keys()].some((file) => file.startsWith(normalize(path) + '/')) || directory(path)
  host.getSourceFile = (path, language) => {
    const text = host.readFile(path)
    return text === undefined ? undefined : ts.createSourceFile(path, text, language)
  }
  const program = ts.createProgram(
    [...virtual.keys()].filter((path) => path.endsWith('.tsx')),
    config,
    host,
  )
  assert.deepEqual(
    ts.getPreEmitDiagnostics(program).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
    [],
  )
  assert.match(next.files['pages/services/wash.tsx'], /src\/templates\/petcare\/classic\/ServiceDetails/)
})
