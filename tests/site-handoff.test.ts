import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { sitePageFiles, sitePageZip } from '../lib/archive'
import type { Project } from '../lib/types'
import { unzipSync } from 'fflate'
import ts from 'typescript'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

test('site handoff shares identical FAQ data while keeping independent page components', () => {
  const root = 'src/templates/petcare/classic'
  const faq = { questions: [{ question: 'Can I book?', answer: 'Yes, call us.' }] }
  const catalog = {
    pages: {
      home: {
        title: 'Home',
        sections: { faq: { ...faq, size: { desktop: 100 } }, intro: { text: 'Home intro' } },
      },
      about: {
        title: 'About',
        sections: { faq: { ...faq, size: { desktop: 200 } }, intro: { text: 'About intro' } },
      },
    },
    shared: {},
    images: [],
    links: [],
  }
  const project: Project = {
    name: 'classic',
    industry: 'petcare',
    layout: 'flat',
    format: 'next',
    source: 'https://example.com',
    warnings: [],
    assets: [],
    pages: [],
    files: { [root + '/master.json']: JSON.stringify(catalog) },
  }
  for (const key of ['home', 'about']) {
    const file = root + '/' + key + '.tsx'
    project.pages.push({
      key,
      path: key === 'home' ? '/' : '/about',
      file,
      title: key,
      body: '',
      bodyClass: '',
      inlineCSS: '',
    })
    project.files[file] =
      `import defaultContent from "./master.json";\nexport default function Page({content=defaultContent}: {content?:typeof defaultContent} = {}) { const {sections}=content.pages["${key}"];return <article>{sections.intro.text}{sections.faq.questions.map(q=><p key={q.question}>{q.answer}</p>)}</article>}`
  }
  const files = sitePageFiles(project),
    data = JSON.parse(files['content.json'])
  assert.ok(files['page.tsx'] && files['about.tsx'])
  assert.deepEqual(Object.keys(data.pages), ['home', 'about'])
  assert.deepEqual(data.shared.faq, faq)
  assert.equal(data.pages.home.sections.faq.questions, undefined)
  assert.equal(data.pages.about.sections.intro.text, 'About intro')
  data.shared.faq.questions[0].answer = 'Updated everywhere'
  for (const file of ['page.tsx', 'about.tsx']) {
    const mod: Record<string, any> = {}
    const js = ts.transpileModule(files[file], {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }).outputText
    new Function('exports', 'require', js)(mod, (name: string) =>
      name === './content.json' ? data : require(name),
    )
    assert.match(renderToStaticMarkup(createElement(mod.default)), /Updated everywhere/)
    assert.doesNotMatch(files[file], /from.*(?:components|about|page)["']/)
  }
  const zip = unzipSync(sitePageZip(project))
  assert.ok(zip['about.tsx'] && zip['content.json'])
  assert.equal(Object.keys(zip).filter((f) => f.endsWith('.json')).length, 1)
  assert.equal(
    JSON.parse(project.files[root + '/master.json']).pages.home.sections.faq.questions[0].answer,
    'Yes, call us.',
  )
})
