import { isTag, isText, type AnyNode, type Element } from 'domhandler'
import type { Document } from './discover'

type Fields = Record<string, string>
export type Bindings = WeakMap<AnyNode, Fields>
export type Section = {
  size?: Record<string, string>
  headings?: string[]
  items?: string[]
  labels?: string[]
  quotes?: string[]
  copy?: string[]
  linkIds?: number[]
  imageIds?: number[]
}
type Group = Record<string, Section>
export type Catalog = {
  pages: Record<string, { title: string; description: string; sections: Group }>
  shared: Group
  links: string[]
  images: string[]
}
type Input = {
  doc: Document
  route: string
  title: string
  description: string
  icons: WeakSet<Element>
  headLinks?: { href: string }[]
}

function pool(values: string[]) {
  const indices = new Map<string, number>()
  return (value: string) => {
    if (!indices.has(value)) {
      indices.set(value, values.length)
      values.push(value)
    }
    return indices.get(value)!
  }
}

function category(node: Element) {
  for (let el: AnyNode | null = node; el && isTag(el); el = el.parent) {
    if (/^h[1-6]$/.test(el.name)) return 'headings'
    if (el.name === 'li') return 'items'
    if (el.name === 'a' || el.name === 'button') return 'labels'
    if (el.name === 'blockquote') return 'quotes'
  }
  return 'copy'
}

// Keep each section readable. Short lists and section sizes fit on one line.
// Increase items per line only for large sites, without dropping content.
export function serialize(data: Catalog) {
  for (const width of [96, 180, 360, 1080, Infinity]) {
    function write(value: unknown, level: number): string {
      const indent = '  '.repeat(level),
        next = indent + '  '
      if (Array.isArray(value)) {
        if (!value.length) return '[]'
        const rows: string[] = []
        let row = ''
        for (const item of value) {
          const chunk = JSON.stringify(item)
          if (row && row.length + chunk.length + 2 > width) {
            rows.push(row)
            row = ''
          }
          row += (row ? ', ' : '') + chunk
        }
        rows.push(row)
        return rows.length === 1
          ? '[' + rows[0] + ']'
          : '[\n' + next + rows.join(',\n' + next) + '\n' + indent + ']'
      }
      if (value && typeof value === 'object') {
        const entries = Object.entries(value)
        if (!entries.length) return '{}'
        const lines = entries.map(([k, v]) => JSON.stringify(k) + ': ' + write(v, level + 1))
        if (entries.every(([, v]) => typeof v === 'string') && lines.join(', ').length <= width)
          return '{ ' + lines.join(', ') + ' }'
        return '{\n' + next + lines.join(',\n' + next) + '\n' + indent + '}'
      }
      return JSON.stringify(value)
    }
    const json = write(data, 0) + '\n'
    if (json.split('\n').length <= 4000) return json
  }
  return JSON.stringify(data) + '\n'
}

export function siteContent(inputs: Input[]) {
  const data: Catalog = {
    pages: Object.create(null),
    shared: Object.create(null),
    links: [],
    images: [],
  }
  const href = pool(data.links),
    image = pool(data.images)
  const bindings: Bindings = new WeakMap()
  const copies = new WeakMap<Section, Map<string, string>>()
  const pageKeys: string[] = []
  const sharedNames = new Set(['header', 'footer', 'navigation', 'credits'])
  // Fixed overlays repeated throughout the site belong alongside the shared
  // header. Keep distinct page content local, even when layer names match.
  if (inputs.length > 1) {
    const fixed = inputs.map(
      ({ doc: { $ } }) =>
        new Map(
          $('[data-section].fixed')
            .toArray()
            .map((el) => [el.attribs['data-section'], $(el).text()]),
        ),
    )
    for (const [name, text] of fixed[0]) {
      if (fixed.every((page) => page.get(name) === text)) sharedNames.add(name)
    }
  }
  for (const { doc, route, title, description, icons } of inputs) {
    let key = route || 'home'
    if (route === 'home' && inputs.some((i) => !i.route)) key = 'home-page'
    while (Object.hasOwn(data.pages, key)) key += '-page'
    pageKeys.push(key)
    const sections: Group = Object.create(null)
    data.pages[key] = { title, description, sections }
    const service = /^services?\//i.test(route)
    const parents = new WeakMap<AnyNode, string>()
    for (const el of doc.$('body,body *').toArray()) {
      const a = el.attribs
      const name = a['data-section'] || (el.parent && parents.get(el.parent)) || 'other'
      parents.set(el, name)
      const shared = sharedNames.has(name)
      const scope = (shared ? 'content.shared.' : 'sections.') + name
      const group = shared ? data.shared : sections
      const section = () => (group[name] ??= a['data-section'] ? { size: {} } : {})
      if (a['data-section']) section()
      if (el.name === 'a' && a.href) {
        const id = href(a.href)
        const ids = (section().linkIds ??= [])
        if (!ids.includes(id)) ids.push(id)
        bindings.set(el, {
          href:
            'content.links[' +
            (service && !shared ? scope + '.linkIds[' + ids.indexOf(id) + ']' : id) +
            ']',
        })
      }
      if (el.name === 'img' && a.src && !icons.has(el) && !/^data:|\.svg(?:$|[?#])/i.test(a.src)) {
        const id = image(a.src)
        const ids = (section().imageIds ??= [])
        if (!ids.includes(id)) ids.push(id)
        bindings.set(el, {
          src:
            'content.images[' +
            (service && !shared ? scope + '.imageIds[' + ids.indexOf(id) + ']' : id) +
            ']',
        })
      }
      if (el.name === 'title' || el.name === 'desc') continue
      for (const child of el.children) {
        if (!isText(child) || !child.data.trim()) continue
        const target = section()
        if (!copies.has(target)) copies.set(target, new Map())
        const paths = copies.get(target)!
        const kind = category(el),
          id = kind + '\0' + child.data
        if (!paths.has(id)) {
          const list = (target[kind] ??= [])
          paths.set(id, scope + '.' + kind + '[' + list.length + ']')
          list.push(child.data)
        }
        bindings.set(child, { text: paths.get(id)! })
      }
    }
  }
  const headIndices = inputs.map(({ headLinks }) => headLinks?.map((item) => href(item.href)) || [])
  return { bindings, headIndices, pageKeys, json: serialize(data) }
}
