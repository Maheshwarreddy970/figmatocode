import type { CheerioAPI } from 'cheerio'
import { isTag, isText, type Element } from 'domhandler'

import { folderName } from './template-paths'

export function sectionKey(value: string) {
  const key = folderName(value.replace(/([a-z0-9])([A-Z])/g, '$1-$2'))
    .slice(0, 56)
    .replace(/-$/, '')
  return key === 'content' || key.startsWith('block-') || key.startsWith('copy-') || /^\d+$/.test(key)
    ? 's-' + key
    : key
}

export type Fields = Record<string, string>
export type SeedPage = {
  title: string
  description: string
  sections: Record<string, Fields>
}
export type Layout = { id: string; root: Element }

export function labelFor(path: string) {
  return (path.split('/').pop() || 'home')
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

// The host supplies navigation and the outer shell. Flatten only the wrappers
// above editable sections. Content inside a section keeps its responsive layout.
export function layouts($: CheerioAPI, home: boolean): Layout[] {
  const result: Layout[] = []
  const used = new Set<string>()
  const body = $('body')[0]
  // Static symbols were externalized before template extraction. Resolve
  // their <use> instances before dropping the hidden sprite container.
  const symbols = new Map<string, string>()
  for (const node of $('#svg-templates img[id][src]').toArray()) {
    const { id, src } = node.attribs
    if (src.startsWith('/assets/')) symbols.set('#' + id, src)
  }
  for (const use of $('svg > use:only-child').toArray()) {
    const src = symbols.get(use.attribs.href || use.attribs['xlink:href'])
    if (!src || !use.parent || !isTag(use.parent)) continue
    const svg = use.parent
    const { viewBox, xmlns, ...rest } = svg.attribs
    const icon = $('<img>').attr({ ...rest, src, alt: rest['aria-label'] || '' })
    const bg = $(svg)
      .parent()
      .attr('class')
      ?.match(/(?:^| )bg-\[#([a-f0-9]{6})\]/i)?.[1]
    if (bg && [0, 2, 4].every((i) => parseInt(bg.slice(i, i + 2), 16) < 95)) icon.addClass('invert')
    $(svg).replaceWith(icon)
  }
  $('#svg-templates[aria-hidden=true],body > #overlay:empty').remove()
  for (const node of $('[data-section],nav,header,footer').toArray()) {
    const label = node.attribs['data-section'] || ''
    if (
      /^(header|footer|navigation|nav|credits)\d*$/i.test(label) ||
      (/^(nav|header|footer)$/.test(node.name) &&
        !$(node).parents('article,section,[data-section]').length)
    )
      $(node).remove()
  }
  $('input[aria-hidden=true][tabindex="-1"]').remove()
  for (const el of $('[data-section].fixed').toArray()) {
    const tokens = new Set(el.attribs.class.split(' '))
    if (tokens.has('pointer-events-none') && tokens.has('w-[1px]') && tokens.has('h-[1px]'))
      $(el).remove()
  }

  function add(root: Element, name: string) {
    const hasH1 = $(root).find('h1').length > 0
    const anchor = root.attribs.id
    if (anchor && anchor !== 'main' && anchor !== 'content' && /^[a-zA-Z][\w-]*$/.test(anchor))
      name = anchor
    else if (!name || name === 'main') name = hasH1 ? 'hero' : 'section'
    if (name === 'hero' && !home && !anchor) name = 'intro'
    if (Object.hasOwn(Object.prototype, name) || !/^[a-zA-Z][\w-]*$/.test(name)) name = 'section'
    name = sectionKey(name)
    let id = name
    for (let n = 2; used.has(id); n++) id = name + '-' + n
    used.add(id)
    // An anchor inside a section can have the same name as its outer editor handle.
    for (const n of $(root).find('[id]').toArray()) if (n.attribs.id === id) delete n.attribs.id
    if (result.length === 100) {
      $(result[99].root).append(root)
      return
    }
    result.push({ id, root })
  }

  function visit(parent: Element) {
    const el = $(parent)
    if (parent !== body && parent.attribs['data-section'] && !el.find('[data-section]').length) {
      add(parent, parent.attribs['data-section'])
      return
    }
    // Keep unlabelled copy and images in their original reading order, even
    // when the source mixes raw markup and named sections.
    let siblings: typeof parent.children = []
    function flush() {
      if (siblings.length) {
        const wrapper = $('<section></section>')
        for (const node of siblings) wrapper.append($(node))
        if (isTag(wrapper[0])) add(wrapper[0], '')
        siblings = []
      }
    }
    for (const child of [...parent.children]) {
      if (isTag(child) && (child.attribs['data-section'] || $(child).find('[data-section]').length)) {
        flush()
        visit(child)
      } else if (
        (isText(child) && child.data.trim()) ||
        (isTag(child) &&
          ($(child).text().trim() ||
            $(child).is('img,svg,video,input,form') ||
            $(child).find('img,svg,video,input,form').length))
      ) {
        siblings.push(child)
      }
    }
    flush()
  }
  visit(body)
  return result
}

function key(name: string) {
  return /^[a-zA-Z][a-zA-Z0-9]*$/.test(name) ? name : JSON.stringify(name)
}

// Source text stays in quoted literals. The only generated calls in the seed
// are our section helper and the compile-time type check against the host.
export function seedSource(label: string, description: string, pages: Record<string, SeedPage>) {
  const quote = JSON.stringify
  const lines = [
    'import type { PageData, SectionData } from "@/lib/model";',
    '',
    'const section = (',
    '  fields: Record<string, string>,',
    '  enabled = true,',
    '): SectionData => ({ fields, enabled, styles: {} });',
    '',
    'export const seed = {',
    '  label: ' + quote(label) + ',',
    '  description: ' + quote(description) + ',',
    '  pages: {',
  ]
  for (const [route, page] of Object.entries(pages)) {
    lines.push(
      '    ' + key(route) + ': {',
      '      enabled: true,',
      '      title: ' + quote(page.title.slice(0, 80)) + ',',
      '      description: ' + quote(page.description.slice(0, 300)) + ',',
      '      sections: {',
    )
    for (const [id, fields] of Object.entries(page.sections)) {
      lines.push('        ' + key(id) + ': section({')
      let row = ''
      for (const [field, value] of Object.entries(fields)) {
        const pair = key(field) + ': ' + quote(value) + ','
        if (row && row.length + pair.length > 95) {
          lines.push('          ' + row)
          row = ''
        }
        row += (row ? ' ' : '') + pair
      }
      if (row) lines.push('          ' + row)
      lines.push('        }),')
    }
    lines.push('      },', '    },')
  }
  lines.push('  } satisfies Record<string, PageData>,', '};', '')
  return lines.join('\n')
}
