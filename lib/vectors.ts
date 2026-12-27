import { isTag } from 'domhandler'
import type { Document } from './discover'
import { staticSVG } from './media'

// Keep document-linked graphics and live text in the DOM. Other vectors can
// use a single public image across pages, independent of their layout classes.
export function vectorLibrary(files: Record<string, string>) {
  const paths = new Map<string, string>()
  return ({ $ }: Document) => {
    for (const template of $('#svg-templates,#template-overlay').toArray()) {
      if (template.attribs.id === 'svg-templates')
        $(template)
          .contents()
          .filter((_, n) => n.type === 'text' && !n.data.trim())
          .remove()
      if (!$(template).children().length && !$(template).text().trim()) $(template).remove()
    }
    const referenced = new Set<string>()
    for (const el of $('body *').not('svg *').toArray()) {
      for (const value of Object.values(el.attribs)) {
        for (const m of value.matchAll(/(?:^#|url\(["']?#)([\w.-]+)/g)) referenced.add(m[1])
      }
    }
    for (const el of $('svg').toArray()) {
      const original = $(el)
      if (
        original.parents('svg').length ||
        original.find('text,tspan,textPath,a,use,image,feImage,svg,[data-fp-reveal]').length
      )
        continue
      const children = original.find('*').toArray()
      if (
        children.some(
          (n) => referenced.has(n.attribs.id) || /animate-|\bmin-\[/.test(n.attribs.class || ''),
        )
      )
        continue
      const copy = original.clone()
      const root = copy[0]
      const image: Record<string, string> = {}
      for (const [attr, value] of Object.entries(el.attribs)) {
        if (
          /^(?:class|id|role|width|height|tabindex|focusable|title|lang|dir|aria-.*|data-.*)$/.test(attr)
        ) {
          image[attr] = value
          delete root.attribs[attr]
        }
      }
      if (!root.attribs.viewBox && el.attribs.width && el.attribs.height) {
        root.attribs.width = el.attribs.width
        root.attribs.height = el.attribs.height
      }
      // SVG documents cannot see the parent page's Tailwind stylesheet.
      // Bake resolved paint into SVG presentation attributes. Preserve the
      // original geometry and keep layout, filters and motion on the img.
      for (const node of [root, ...copy.find('*').toArray()]) {
        const attrs = node.attribs
        const classes = node === root ? image.class : attrs.class
        for (const token of classes?.split(' ') || []) {
          const match = token.match(/^\[(fill|stroke|stop-color|transform):([^\]]+)\]$/)
          if (match) {
            if (match[1] === 'transform' && (node === root || attrs.transform)) continue
            attrs[match[1]] = match[2].replaceAll('_', ' ')
          }
          if (node !== root && /^opacity-\d+$/.test(token))
            attrs.opacity = String(Number(token.slice(8)) / 100)
        }
        delete attrs.class
      }
      const source = staticSVG(Buffer.from($.xml(copy))).toString()
      if (!paths.has(source)) {
        const path = '/assets/vector-' + (paths.size + 1) + '.svg'
        paths.set(source, path)
        files['public' + path] = source + '\n'
      }
      image.src = paths.get(source)!
      image.alt =
        image['aria-hidden'] === 'true'
          ? ''
          : image['aria-label'] || original.children('title').text() || ''
      original.replaceWith($('<img>').attr(image))
    }
    // After externalization an SVG use cannot reference an HTML image by ID.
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
  }
}
