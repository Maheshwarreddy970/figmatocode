import { templateRoot } from './template-paths'
import { withRenderer } from './layout'
import { contentFile, type Progress, type Project } from './types'
import { serialize, type Catalog } from './content'

// Measure the finished markup with the actual local fonts and images. All
// requests, even during measurement, are intercepted in the offline context.
export async function measureSections(project: Project, progress: Progress) {
  const paired = project.layout === 'paired'
  const contents = paired
    ? project.pages.map((p) => JSON.parse(project.files[p.file.replace(/jsx$/, 'json')]))
    : []
  const catalog: Catalog = paired
    ? {
        pages: Object.fromEntries(project.pages.map((p, i) => [p.key, contents[i].page])),
        shared: contents[0].shared,
        links: [],
        images: [],
      }
    : JSON.parse(
        project.files[project.layout === 'flat' ? templateRoot(project) + '/master.json' : contentFile],
      )
  const resources = new Map(project.assets.map((a) => [a.path, a.url]))
  await withRenderer(async (tab) => {
    await tab.emulateMedia({ reducedMotion: 'reduce' })
    let html = ''
    await tab.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== 'https://preview.test') return route.abort()
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html })
      const src = resources.get(url.pathname)
      if (src)
        return route.fulfill({
          contentType: src.slice(5, src.indexOf(';')),
          body: Buffer.from(src.slice(src.indexOf(',') + 1), 'base64'),
        })
      const svg = project.files['public' + url.pathname]
      if (svg && url.pathname.endsWith('.svg'))
        return route.fulfill({ contentType: 'image/svg+xml', body: svg })
      return route.abort()
    })
    for (const [i, page] of project.pages.entries()) {
      progress('Measuring sections · ' + (i + 1) + '/' + project.pages.length)
      const css =
        page.inlineCSS + '\n' + (project.previewCSS || project.files['public/styles/tailwind.css'])
      html =
        '<!doctype html><meta charset="utf-8"><style>' +
        css.replace(/<\/style/gi, '<\\/style') +
        '</style><body class="' +
        page.bodyClass.replaceAll('&', '&amp;').replaceAll('"', '&quot;') +
        '">' +
        page.body +
        '</body>'
      for (const [view, width, height] of [
        ['desktop', 1440, 900],
        ['mobile', 390, 844],
      ] as const) {
        await tab.setViewportSize({ width, height })
        if (view === 'desktop') await tab.goto('https://preview.test/')
        const sizes = await tab.evaluate(async () => {
          document.body.getBoundingClientRect()
          await document.fonts.ready
          return Array.from(document.querySelectorAll<HTMLElement>('[data-section]'), (el) => ({
            name: el.dataset.section!,
            width: el.offsetWidth,
            height: el.offsetHeight,
          }))
        })
        const sections = catalog.pages[page.key].sections
        for (const rect of sizes) {
          const target = sections[rect.name] ?? catalog.shared[rect.name]
          // Responsive variants share a name. A hidden copy has a zero box.
          if (target?.size && (rect.width || rect.height || !target.size[view]))
            target.size[view] = rect.width + ' × ' + rect.height
        }
      }
    }
  })
  if (paired)
    project.pages.forEach((p, i) => {
      project.files[p.file.replace(/jsx$/, 'json')] =
        JSON.stringify({ ...contents[i], shared: catalog.shared }, null, 2) + '\n'
    })
  else
    project.files[project.layout === 'flat' ? templateRoot(project) + '/master.json' : contentFile] =
      serialize(catalog)
}
