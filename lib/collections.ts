import { isTag, type Element } from 'domhandler'
import type { Catalog } from './content'

// Resolve generated catalog paths without evaluating source text.
function value(expression: string, scope: Record<string, any>): any {
  if (expression.startsWith('"')) return JSON.parse(expression)
  const tokens = expression.match(/[A-Za-z_$][\w$]*|\d+|[.\[\]]/g) || []
  if (tokens.join('') !== expression) throw Error('Unsupported binding')
  let i = 0
  function path(): any {
    let result = scope[tokens[i++]]
    while (i < tokens.length && tokens[i] !== ']') {
      if (tokens[i++] === '.') result = result[tokens[i++]]
      else {
        const key = /^\d+$/.test(tokens[i]) ? Number(tokens[i++]) : path()
        if (tokens[i++] !== ']') throw Error('Binding')
        result = result[key]
      }
    }
    return result
  }
  const result = path()
  if (result === undefined || i !== tokens.length) throw Error('Binding')
  return result
}
export function collections(content: Catalog, pageKey: string) {
  const sections = content.pages[pageKey].sections
  return (root: Element, rows: Record<string, string>[]) => {
    if (!rows.some((row) => Object.values(row).some((v) => /^(sections|content)\./.test(v)))) return
    let node: Element | null = root
    while (node && !node.attribs['data-section'])
      node = node.parent && isTag(node.parent) ? node.parent : null
    const name = node?.attribs['data-section']
    if (!name) return
    const shared = rows.some((row) => Object.values(row).some((v) => v.startsWith('content.shared.')))
    const section = (shared ? content.shared : sections)[name] as unknown as Record<string, unknown>
    if (!section) return
    let records: Record<string, unknown>[]
    try {
      records = rows.map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([key, expr]) => [key, value(expr, { content, sections })]),
        ),
      )
    } catch {
      return
    }
    const base = /faq|question/i.test(name)
      ? 'questions'
      : /testimonial|review/i.test(name)
        ? 'testimonials'
        : /service/i.test(name)
          ? 'services'
          : 'cards'
    let key = base
    for (let n = 2; key in section; n++) key = base + n
    section[key] = records
    return (shared ? 'content.shared.' : 'sections.') + name + '.' + key
  }
}

export function pruneCollections(
  content: Catalog,
  files: Record<string, string>,
  pages: { key: string; file: string }[],
) {
  const sections = [
    ...Object.entries(content.shared).map(([name, data]) => ({
      prefix: 'content.shared.' + name,
      data,
      paths: pages.map((p) => p.file),
    })),
    ...pages.flatMap((p) =>
      Object.entries(content.pages[p.key].sections).map(([name, data]) => ({
        prefix: 'sections.' + name,
        data,
        paths: [p.file],
      })),
    ),
  ]
  for (const { prefix, data, paths } of sections) {
    // Shared dynamic service files can select several catalogs. Preserve their indices.
    if (paths.some((path) => path.includes('[...slug]'))) continue
    for (const key of ['headings', 'labels', 'quotes', 'copy', 'items'] as const) {
      const values = data[key]
      if (!values) continue
      const path = prefix + '.' + key
      const pattern = new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\[(\\d+)\\]', 'g')
      const used = new Set<number>()
      for (const file of paths)
        for (const match of files[file].matchAll(pattern)) used.add(Number(match[1]))
      const keep = [...used].sort((a, b) => a - b)
      if (!keep.length) {
        delete data[key]
        continue
      }
      if (keep.length === values.length) continue
      data[key] = keep.map((i) => values[i])
      for (const file of new Set(paths))
        files[file] = files[file].replace(pattern, (_, i) => path + '[' + keep.indexOf(Number(i)) + ']')
    }
  }
}
