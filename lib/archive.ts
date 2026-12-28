import { readableContent } from './readable-content'
import { strToU8, zipSync, type Zippable } from 'fflate'
import { assetRoot, templateRoot, folderName } from './template-paths'
import type { Project, Progress } from './types'

function* entries(project: Project) {
  for (const { path, url } of project.assets) {
    const data = atob(url.slice(url.indexOf(',') + 1))
    const bytes = new Uint8Array(data.length)
    for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i)
    yield ['public' + path, bytes, true] as const
  }
  for (const [path, source] of Object.entries(project.files))
    yield [path, strToU8(source), false] as const
}
export function projectZip(project: Project) {
  const files: Zippable = {}
  for (const [path, bytes, binary] of entries(project))
    files[path] = binary ? [bytes, { level: 0 }] : bytes
  return zipSync(files, { level: 5 })
}

export function archive(project: Project, progress: Progress) {
  progress('Packaging ZIP…')
  const data = projectZip(project)
  const url = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: 'application/zip' }))
  const a = document.createElement('a')
  a.href = url
  a.download = project.name + '-' + project.format + '.zip'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
  return (
    project.assets.length +
    Object.keys(project.files).filter((path) => path.startsWith('public/')).length
  )
}

/** A selected page, ready to replace app/page.tsx in an existing project. */
export function singlePageFiles(project: Project, pageKey: string): Record<string, string> {
  const page = project.pages.find((p) => p.key === pageKey)
  if (!page || project.layout !== 'flat') throw Error('Convert the page again to use this export.')
  let source = project.files[page.file].replace('./master.json', './content.json')
  const catalog = JSON.parse(project.files[templateRoot(project) + '/master.json'])
  if (source.includes('pageKey?:')) {
    const start = source.indexOf('export default function Page(')
    const branches = source
      .slice(start)
      .split(/\n if \(/)
      .slice(1)
    const branch = branches.find((part) =>
      part.slice(0, part.indexOf(') {')).includes(JSON.stringify(pageKey)),
    )
    if (!branch) throw Error('Page layout unavailable.')
    const body = branch
      .slice(branch.indexOf(') {\n') + 4, branch.lastIndexOf('\n }'))
      .replaceAll('content.pages[pageKey]', 'content.pages[' + JSON.stringify(pageKey) + ']')
    source =
      source.slice(0, start) +
      'export default function Page() {\nconst content = defaultContent;\n' +
      body +
      '\n}\n'
  } else {
    source = source.replace(
      /export default function Page\([^]*? = \{\}\) \{/,
      'export default function Page() {\nconst content = defaultContent;',
    )
  }
  catalog.pages = { [pageKey]: catalog.pages[pageKey] }
  return { 'page.tsx': source, 'content.json': JSON.stringify(catalog, null, 2) + '\n' }
}

export function singlePageZip(project: Project, pageKey: string, html = false) {
  const sources = singlePageFiles(project, pageKey)
  const page = project.pages.find((p) => p.key === pageKey)!
  const files: Zippable = Object.fromEntries(
    Object.entries(sources).map(([path, text]) => [path, strToU8(text)]),
  )
  if (html)
    files['index.html'] = strToU8(
      '<!-- Paste this markup into your existing layout. Interactive behavior lives in page.tsx. -->\n<div class="' +
        page.bodyClass.replaceAll('"', '&quot;') +
        '">' +
        page.body +
        '</div>',
    )
  // Include visible page images, inline vectors and fonts referenced by its CSS.
  const css = sources['page.tsx'].match(/const pageStyles = ("(?:[^"\\]|\\.)*");/)?.[1] || ''
  const refs = new Set((page.body + page.inlineCSS + css).match(/\/assets\/[a-zA-Z0-9_./-]+/g) || [])
  for (const [path, bytes, binary] of entries(project)) {
    if (path.startsWith('public/') && refs.has(path.slice(6)))
      files[path] = binary ? [bytes, { level: 0 }] : bytes
  }
  return zipSync(files, { level: 5 })
}

/** Independent page modules with one site-wide editable content catalog. */
export function sitePageFiles(project: Project): Record<string, string> {
  if (project.layout !== 'flat') throw Error('Convert the entire site again to use this export.')
  const catalog = JSON.parse(project.files[templateRoot(project) + '/master.json'])
  const files: Record<string, string> = {}
  const modules = new Map<string, string>()
  const used = new Set(['content', 'page'])
  const routes: string[] = []
  for (const page of project.pages) {
    const base =
      page.path === '/'
        ? 'page'
        : page.path
            .slice(1)
            .replace(/[^a-zA-Z0-9_-]+/g, '-')
            .toLowerCase()
    let name = base
    if (page.path !== '/') for (let n = 2; used.has(name); n++) name = base + '-' + n
    used.add(name)
    const file = name + '.tsx'
    files[file] = singlePageFiles(project, page.key)['page.tsx']
    modules.set(page.key, file)
    routes.push('- ' + page.path + ': ' + file)
  }
  const stable = (value: unknown): string =>
    JSON.stringify(value, (_, v) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
        : v,
    )
  const groups = new Map<string, { page: string; section: string; value: Record<string, unknown> }[]>()
  for (const page of project.pages) {
    for (const [section, data] of Object.entries(catalog.pages[page.key].sections)) {
      const { size, ...value } = data as Record<string, unknown>
      if (!Object.keys(value).length) continue
      const signature = stable(value)
      const group = groups.get(signature) || []
      group.push({ page: page.key, section, value })
      groups.set(signature, group)
    }
  }
  for (const group of groups.values()) {
    if (new Set(group.map((g) => g.page)).size < 2) continue
    const base = group[0].section
    let key = base
    for (let n = 2; Object.hasOwn(catalog.shared, key); n++) key = base + n
    catalog.shared[key] = group[0].value
    for (const entry of group) {
      const file = modules.get(entry.page)!
      files[file] = files[file].replace(
        new RegExp('\\bsections\\.' + entry.section + '\\b', 'g'),
        'content.shared.' + key,
      )
      const size = catalog.pages[entry.page].sections[entry.section].size
      if (size && Object.keys(size).length) catalog.pages[entry.page].sections[entry.section] = { size }
      else delete catalog.pages[entry.page].sections[entry.section]
    }
  }
  readableContent(catalog, files, modules)
  files['content.json'] = JSON.stringify(catalog, null, 2) + '\n'
  files['README.md'] =
    'Copy content.json beside these independent TSX files and merge public/ into your existing project. Each page keeps its own markup and animation code. Edit content.shared to update identical sections across pages. Different section content remains page-specific.\n\nApp Router: app/page.tsx serves home. To serve About at /about, place about.tsx at app/about/page.tsx and change its content.json import to ../content.json. Follow the same pattern for other routes; flat about.tsx alone does not register a Next.js route.\n\nExported routes:\n' +
    routes.join('\n') +
    '\n'
  return files
}

export function sitePageZip(project: Project, html = false) {
  const files: Zippable = Object.fromEntries(
    Object.entries(sitePageFiles(project)).map(([path, text]) => [path, strToU8(text)]),
  )
  if (html)
    for (const page of project.pages) {
      const name = page.key.replace(/[^a-zA-Z0-9_-]/g, '-')
      files['html/' + name + '.html'] = strToU8(page.body)
    }
  for (const [path, bytes, binary] of entries(project))
    if (path.startsWith('public/')) files[path] = binary ? [bytes, { level: 0 }] : bytes
  return zipSync(files, { level: 5 })
}

export function htmlContentArchive(project: Project, pageKey: string, progress: Progress, html = true) {
  progress('Packaging selected page�')
  const data = sitePageZip(project, html)
  const url = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: 'application/zip' }))
  const a = document.createElement('a')
  a.href = url
  a.download = project.name + (html ? '-site-html-content' : '-site-pages') + '.zip'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

// Never write into an existing template or asset folder. An existing public
// directory can safely contain unrelated files belonging to the host project.
export async function writeTemplate(
  project: Project,
  root: FileSystemDirectoryHandle,
  progress: Progress,
) {
  if (
    project.format !== 'template' ||
    !/^[a-z0-9-]+$/.test(project.name) ||
    folderName(project.name) !== project.name ||
    !project.industry ||
    folderName(project.industry) !== project.industry
  )
    throw Error('Invalid template name.')
  const roots = [templateRoot(project), 'public' + assetRoot(project)]
  const shell = new Set(['package.json', '.gitignore', 'README.md', 'next.config.ts', 'tsconfig.json'])
  if (!!project.layout) roots.push('pages')
  const paths = [...Object.keys(project.files), ...project.assets.map((a) => 'public' + a.path)]
  for (const path of paths) {
    if (
      !(roots.some((r) => path.startsWith(r + '/')) || (!!project.layout && shell.has(path))) ||
      (!(!!project.layout && shell.has(path)) &&
        !path.split('/').every((s) => /^[a-zA-Z0-9_-]+(?:\.[a-z0-9]+)?$/.test(s)))
    )
      throw Error('Invalid template path.')
  }
  for (const path of roots) {
    try {
      let dir = root
      for (const segment of path.split('/')) dir = await dir.getDirectoryHandle(segment)
      throw Error(path + ' already exists. Choose a different location or template name.')
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e
    }
  }
  if (!!project.layout)
    for (const path of shell) {
      if (!(path in project.files)) continue
      try {
        await root.getFileHandle(path)
        throw Error(path + ' already exists. Choose an empty export folder.')
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e
      }
    }
  let i = 0
  for (const [path, bytes] of entries(project)) {
    progress('Saving files · ' + ++i + '/' + paths.length)
    const segments = path.split('/')
    const filename = segments.pop()!
    let dir = root
    for (const segment of segments) dir = await dir.getDirectoryHandle(segment, { create: true })
    const file = await dir.getFileHandle(filename, { create: true })
    const stream = await file.createWritable()
    try {
      await stream.write(new Uint8Array(bytes))
      await stream.close()
    } catch (e) {
      await stream.abort().catch(() => {})
      throw e
    }
  }
  return i
}
