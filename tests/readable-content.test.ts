import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readableContent } from '../lib/readable-content'
import ts from 'typescript'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
test('readable content preserves rendered text and shares repeated class strings', () => {
  const catalog: any = {
    pages: {
      home: {
        title: 'Home',
        description: 'Studio',
        sections: { hero: { headings: ['Welcome'], copy: ['Gentle care'], labels: ['Book'] } },
      },
    },
    shared: { faq: { copy: ['Shared answer'] } },
  }
  const css = 'flex flex-col items-start justify-between gap-6 rounded-lg text-green-900'
  const files = {
    'page.tsx': `import defaultContent from "./content.json";\nexport default function Page(){const content=defaultContent;const { title, description, sections } = content.pages["home"];return <main><title>{title}</title><h1>{sections.hero.headings[0]}</h1><p>{sections.hero.copy[0]}</p><p>{content.shared.faq.copy[0]}</p><div className="${css}"/><div className="${css}"/><div className="${css}"/></main>}`,
  }
  readableContent(catalog, files, new Map([['home', 'page.tsx']]))
  assert.equal(catalog.pages.home.meta.title, 'Home')
  assert.equal(catalog.pages.home.sections.hero.title, 'Welcome')
  assert.equal(catalog.pages.home.sections.hero.text, 'Gentle care')
  assert.equal(catalog.shared.faq.text, 'Shared answer')
  assert.match(files['page.tsx'], /pageClasses.group1/)
  const mod: any = {}
  const js = ts.transpileModule(files['page.tsx'], {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText
  new Function('exports', 'require', js)(mod, (name: string) =>
    name === './content.json' ? catalog : require(name),
  )
  const html = renderToStaticMarkup(createElement(mod.default))
  assert.match(html, /Welcome/)
  assert.match(html, /Gentle care/)
  assert.match(html, /Shared answer/)
  assert.equal(html.split(css).length - 1, 3)
})
