import { commonBlocks } from './common'
import { pairedExport } from './paired'
import { collections, pruneCollections } from './collections'
import { builderTemplate } from './template'
import { compact } from './compact'
import { inlineLists } from './components'
import { vectorLibrary } from './vectors'
import { siteContent, serialize, type Catalog } from './content'
import { assetCatalog } from './assets'
import { motionScript } from './motion'
import { layout, withRenderer } from './layout'
import { discover, routeKey } from './discover'
import { link, jsx, prepare, relink, routePath } from './markup'
import { ConversionError, type Reader } from './network'
import { contentFile, type Options, type Progress, type Project, type Page } from './types'
import { motionCSS, tailwindSource, tailwindCSS } from './utilities'

type Meta = Awaited<ReturnType<typeof prepare>> & Awaited<ReturnType<typeof layout>>

const controls = `document.addEventListener("keydown",event=>{
  if(event.key==="Escape")document.querySelectorAll("[data-fp-open] [data-fp-toggle]").forEach(button=>button.click())
  if(event.target.matches('[data-fp-toggle]:not(button)') && ["Enter"," "].includes(event.key)){event.preventDefault();event.target.click()}
})
document.addEventListener("click", (event) => {
  const menu=event.target.closest("[data-fp-menu]")
  if(menu && event.target.closest("[data-fp-toggle],a")){
    const open=menu.toggleAttribute("data-fp-open", !event.target.closest("a") && !menu.hasAttribute("data-fp-open"))
    menu.querySelector("[data-fp-toggle]").setAttribute("aria-expanded",String(open))
  }
  const arrow = event.target.closest('button[data-fp-step]')
  const root = arrow?.closest("[data-export-slider]")
  if (!root) return
  const slides = [...root.querySelectorAll("[data-export-track] > li")]
  const current = slides.findIndex(item => item.getAttribute("aria-hidden") === "false")
  const delta = Number(arrow.dataset.fpStep)
  const next = (current + delta + slides.length) % slides.length
  slides.forEach((slide, i) => slide.setAttribute("aria-hidden", String(i !== next)))
})
`

function pageBody(page: Page, meta: Meta, markup: string, indices: number[]) {
  const css = page.inlineCSS.replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${')
  const head = meta.headLinks
    .map(
      ({ rel, lang }, i) =>
        '        <link rel="' +
        rel +
        '"' +
        (lang ? ' hrefLang={' + JSON.stringify(lang) + '}' : '') +
        ' href={content.links[' +
        (page.file.endsWith('/[...slug].jsx') ? 'headIds[' + i + ']' : indices[i]) +
        ']} />',
    )
    .join('\n')
  return `    <>
      <Head>
        <title>{title}</title>
        <meta name="description" content={description} />
${head}
${css ? '        <style>{`\n' + css + '\n`}</style>' : ''}
      </Head>
      ${meta.slider ? '<Script src="/carousel.js" />' : ''}
      ${markup}
    </>
`
}

type PageView = { page: Page; body: string; slider: boolean; headIds: number[] }

function component(file: string, views: PageView[]) {
  const base = '../'.repeat(file.split('/').length - 1)
  const dynamic = file.endsWith('/[...slug].jsx')
  const layouts = [...new Set(views.map((v) => v.body))]
  const imports = [
    'import Head from "next/head"',
    'import content from "' + base + contentFile + '"',
    views.some((v) => v.slider) ? 'import Script from "next/script"' : '',
    layouts.some((body) => body.includes('<Decor.'))
      ? 'import * as Decor from "' + base + 'components/common/decorations"'
      : '',
  ].filter(Boolean)
  const routes = views.map(({ page, body, headIds }) => ({
    route: page.path,
    contentKey: page.key,
    ...(headIds.length ? { headIds } : {}),
    ...(layouts.length > 1 ? { layout: layouts.indexOf(body) } : {}),
  }))
  const staticPaths = dynamic
    ? `
const services = ${JSON.stringify(routes, null, 2)}

export function getStaticPaths() {
  return { paths: services.map(({ route }) => route), fallback: false }
}

export function getStaticProps({ params }) {
  const slug = params.slug.join("/")
  return { props: services.find(({ route }) => route.split("/").slice(2).join("/") === slug) }
}
`
    : ''
  const args = dynamic
    ? '{ contentKey' +
      (views.some((v) => v.headIds.length) ? ', headIds' : '') +
      (layouts.length > 1 ? ', layout' : '') +
      ' }'
    : ''
  const key = dynamic ? 'contentKey' : JSON.stringify(views[0].page.key)
  const render = layouts
    .map(
      (body, i) =>
        '  ' +
        (i < layouts.length - 1 ? 'if (layout === ' + i + ') ' : '') +
        'return (\n' +
        body +
        '  )',
    )
    .join('\n')
  return `${imports.join('\n')}
${staticPaths}
function startMotion(node) {
  if (node) window.dispatchEvent(new Event("fp:ready"))
}

export default function Page(${args}) {
  const { title, description, sections } = content.pages[${key}]
${render}
}
`
}

function nextDocument(attrs: Record<string, { lang: string; className: string }>) {
  return `import { Html, Head, Main, NextScript } from "next/document"

const pages = ${JSON.stringify(attrs, null, 2)}

export default function Document({ __NEXT_DATA__ }) {
  const page = pages[__NEXT_DATA__.props?.pageProps?.route || __NEXT_DATA__.page] || {}
  return (
    <Html lang={page.lang || "en"} className="motion-safe:scroll-smooth scroll-pt-20">
      <Head>
        <script src="/motion.js" data-next-motion="" />
        <link rel="stylesheet" href="/styles/tailwind.css" />
      </Head>
      <body className={page.className}>
        <Main />
        <NextScript />
      </body>
    </Html>
  )
}
`
}

function projectFiles({ name, files, pages }: Project) {
  files['package.json'] =
    JSON.stringify(
      {
        name,
        private: true,
        scripts: {
          dev: 'next dev',
          build: 'next build',
          start: 'next start',
          styles: 'tailwindcss -i ./tailwind.input.css -o ./public/styles/tailwind.css',
        },
        dependencies: { next: '16.5.3', react: '19.3.1', 'react-dom': '19.3.1' },
        devDependencies: { '@tailwindcss/cli': '^4.3.5', tailwindcss: '^4.3.5' },
      },
      null,
      2,
    ) + '\n'
  files['.gitignore'] = 'node_modules/\n.next/\nout/\n.DS_Store\n'
  files['README.md'] = `# ${name}

Use Node.js 22 or newer. Run npm install and npm run dev, then open http://localhost:3000. For production run npm run build and npm start.

## Editing the site

Edit content/index.json and rebuild before publishing. Replace values in place so array positions stay stable. The homepage is pages.home. Each route has its own title, description and sections. For example, edit pages.home.sections.hero.headings to update a headline. Shared navigation and footer text live under shared. Section names are inferred from the page structure and headings.

Each section's size records width × height in CSS pixels at export time. Desktop uses a 1440 × 900 viewport and mobile uses 390 × 844. The measurements are for reference. Use Tailwind classes to adjust the layout. The linkIds and imageIds lists show which entries a section uses in the site-wide links and images arrays, counting from zero. Edit the URLs in those arrays.

Each page uses the desktop structure with responsive styles from matching smaller layouts. Review navigation and any content unique to the original phone layout. Repeated rows read arrays of objects from their section in content/index.json. Edit, reorder or duplicate a whole object to change the corresponding card, service, FAQ or testimonial. Each row retains its own text, image, link and any differing classes. Static vectors are saved once in public/assets and used as images. Some graphics, such as SVGs with editable text, stay inline.

${pages.map((p) => '- ' + p.path + ' → ' + p.file + ' → pages[' + JSON.stringify(p.key) + ']').join('\n')}

Put replacement images under public/assets and use /assets/filename in images. Icons, masks, alt attributes and fonts stay in the markup or styles. External destinations, phone numbers and email links are intentional.

Tailwind classes are precompiled. Run npm run styles after adding classes. Shared keyframes are in tailwind.input.css. Page-specific animation styles are embedded in each page. Local motion.js triggers entrances and smooths wheel input. Connect forms, live data and custom interactions before publishing.
`
}

export async function generate(options: Options, read: Reader, progress: Progress): Promise<Project> {
  return pairedExport(await generateRaw({ ...options, format: 'next' }, read, progress, true), options)
}

export async function generateRaw(
  options: Options,
  read: Reader,
  progress: Progress,
  folders = false,
): Promise<Project> {
  const warnings = new Set<string>(),
    used = new Set<string>()
  const stacks = new Map<string, string>()
  const catalog = assetCatalog()
  const docs = await discover(options, read, progress, warnings)
  const routes = new Map<string, string>()
  const paths = new Set<string>()
  for (const doc of docs) {
    const key = routeKey(doc.url)
    const base =
      options.scope === 'page' || (doc === docs[0] && !docs.some((d) => routeKey(d.url) === '/'))
        ? ''
        : routePath(key)
    let route = base
    for (let i = 2; paths.has(route.toLowerCase()); i++) route = base + '-' + i
    routes.set(key, route)
    paths.add(route.toLowerCase())
  }
  const entry = docs[0].url
  const name =
    entry.hostname
      .replace(/^www\./, '')
      .replace(/\.(framer\.(website|ai|media|app|photos)|com)$/, '')
      .replace(/[^a-z0-9-]/g, '-')
      .slice(0, 70) + '-export'
  progress('Converting layouts and responsive styles…')
  const metadata: Meta[] = []
  const fonts = new Set<string>()
  await withRenderer(async (browser) => {
    for (const [i, doc] of docs.entries()) {
      progress('Resolving Tailwind styles for page ' + (i + 1) + ' of ' + docs.length + '…')
      const info = await prepare(doc, read, warnings)
      const rendered = await layout(browser, doc, info.css, fonts, info.entrances, stacks)
      metadata.push({ ...info, ...rendered, css: rendered.css.replaceAll('<', '\\3c ') })
    }
  })
  progress('Collecting shared content and local asset paths…')
  const files: Record<string, string> = {}
  // Most pages use the same motion effects. Emit each definition once, except
  // when two routes intentionally use different keyframes under the same name.
  const animations = new Map<string, string>()
  for (const { keyframes } of metadata) {
    for (const rule of keyframes) {
      const name = rule.split('{', 1)[0]
      animations.set(name, animations.has(name) && animations.get(name) !== rule ? '' : rule)
    }
  }
  const shared = new Set([...animations.values()].filter(Boolean))
  if (stacks.size)
    shared.add(':root{' + [...stacks].map(([value, key]) => key + ':' + value).join(';') + '}')
  const commonCSS = [...shared].join('\n')
  const externalize = vectorLibrary(files)
  const inputs = docs.map((doc, i) => {
    const route = routes.get(routeKey(doc.url))!
    const meta = metadata[i]
    relink(doc, routes, route)
    for (const item of meta.headLinks) item.href = link(item.href, doc.url, routes, route)
    catalog.localize(doc)
    externalize(doc)
    compact(doc)
    for (const el of doc.$('body,body *').toArray())
      for (const token of el.attribs.class?.split(' ') || []) used.add(token)
    const vars = Object.entries(meta.backgrounds).map(
      ([key, src]) =>
        '--fp-' + key + ':url(' + JSON.stringify(catalog.local(src).replaceAll('<', '%3C')) + ')',
    )
    const inlineCSS = [
      meta.css.replace(motionCSS, ''),
      ...meta.keyframes.filter((rule) => !shared.has(rule)),
      vars.length ? ':root{' + vars.join(';') + '}' : '',
    ]
      .filter(Boolean)
      .join('\n')
    return { doc, route, ...meta, inlineCSS }
  })
  const { bindings, headIndices, pageKeys, json } = siteContent(inputs)
  progress('Compiling Tailwind CSS…')
  const source =
    tailwindSource +
    (options.format === 'template' ? '' : motionCSS) +
    '\n' +
    catalog.css([...fonts].join('\n')) +
    '\n' +
    commonCSS
  used.add('motion-safe:scroll-smooth')
  used.add('scroll-pt-20')
  if (options.format === 'template') used.add('overflow-x-clip').add('invert')
  const utilities = await tailwindCSS(used, source)
  files[contentFile] = json
  const structured: Catalog = JSON.parse(json)
  const attrs: Record<string, { lang: string; className: string }> = {}
  const pages: Page[] = []
  const modules = new Map<string, PageView[]>()
  const typed = folders ? new WeakMap<import('domhandler').Element, string>() : undefined
  const blocks = commonBlocks(
    options.format === 'template' ? [] : docs.map((doc) => doc.$('body *').toArray()),
    bindings,
    typed,
  )
  if (blocks.source) files['components/common/decorations.jsx'] = blocks.source
  progress('Writing Next.js pages…')
  for (const [i, meta] of inputs.entries()) {
    const { doc, route, title, bodyClass, inlineCSS } = meta
    const file =
      'pages/' +
      ((folders ? route : route.replace(/^(services?)\/.+$/i, '$1/[...slug]')) || 'index') +
      '.jsx'
    const page = {
      key: pageKeys[i],
      file,
      path: '/' + route,
      title,
      bodyClass,
      inlineCSS,
      body: doc.$('body').html() || '',
    }
    if (options.format === 'template') {
      pages.push(page)
      continue
    }
    if (meta.slider) files['public/carousel.js'] = controls
    try {
      const lists = inlineLists(
        doc.$('body *').toArray(),
        bindings,
        typed,
        blocks.references,
        collections(structured, page.key),
      )
      const body = pageBody(
        page,
        meta,
        jsx(doc.$('body').contents().toArray(), bindings, {
          lists,
          common: blocks.references,
          guards: typed,
        }),
        headIndices[i],
      )
      if (!modules.has(file)) modules.set(file, [])
      modules.get(file)!.push({ page, body, slider: meta.slider, headIds: headIndices[i] })
    } catch {
      throw new ConversionError(
        'Could not generate JSX for ' + page.path + '. The page may be nested too deeply.',
      )
    }
    attrs[page.path] = { lang: meta.lang, className: bodyClass }
    pages.push(page)
  }
  for (const [file, views] of modules) files[file] = component(file, views)
  files['pages/_document.jsx'] = nextDocument(attrs)
  files['public/styles/tailwind.css'] = utilities
  files['public/motion.js'] = motionScript
  files['tailwind.input.css'] = source
  const project: Project = {
    name,
    source: entry.href,
    format: 'next',
    pages,
    files,
    warnings: [...warnings],
    assets: catalog.assets,
  }
  if (options.format === 'template') {
    progress('Writing template components and seed.ts…')
    return builderTemplate(project, options.templateName, options.industry, commonCSS)
  }
  projectFiles(project)
  pruneCollections(structured, files, pages)
  files[contentFile] = serialize(structured)
  return project
}
