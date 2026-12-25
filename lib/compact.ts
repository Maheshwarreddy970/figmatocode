import { isTag, type Element } from 'domhandler'
import type { Document } from './discover'

const tokens = (el: Element) => el.attribs.class?.split(' ') || []

// Only fold boxes whose single child occupies their entire inline size.
// Keep the outer flex item sizing and the inner layout and paint.
function container(parent: Element, child: Element) {
  if (!['div', 'a', 'figure'].includes(child.name)) return
  const outer = tokens(parent)
  const inner = tokens(child)
  if (!inner.includes('relative') || !inner.includes('w-full') || !outer.includes('relative')) return
  if (
    !outer.some((c) => c.startsWith('w-')) ||
    !outer.every((c) =>
      /^(?:min-\[[.\d]+px\]:)?(?:relative|flex|flex-col|items-start|h-min|w-.+|flex-none|flex-\[.+\]|box-border|gap-.+|\[(?:align|justify)-self:start\])$/.test(
        c,
      ),
    )
  )
    return
  if (
    inner.some((c) =>
      /(?:^|:)(?:w-(?!full)|max-w-|min-w-|h-full|absolute|fixed|sticky|flex-\[|m[trblxy]?-|\[(?:align|justify)-self:)/.test(
        c,
      ),
    )
  )
    return
  return [
    ...outer.filter((c) => !/^(?:flex|flex-col|items-start|h-min|gap-.+)$/.test(c)),
    ...inner.filter((c) => !['w-full', 'flex-none'].includes(c)),
  ]
}

function allowWrapping({ $ }: Document) {
  // Long preformatted labels and fixed text columns can exceed a narrow
  // grid cell. Preserve intentional horizontal tracks and positioned art.
  for (const el of $('p,h1,h2,h3,h4,h5,h6').toArray()) {
    const text = $(el).text().trim()
    if (text.length < 8 || $(el).closest('.overflow-scroll,.overflow-auto,[data-export-track]').length)
      continue
    const wrap = text.length > 18 && text.includes(' ') && tokens(el).includes('whitespace-pre')
    if (wrap) {
      $(el).removeClass('whitespace-pre').addClass('whitespace-pre-wrap')
      const parent = el.parent
      if (
        parent &&
        isTag(parent) &&
        tokens(parent).includes('flex') &&
        !tokens(parent).includes('flex-col')
      )
        $(el).removeClass('flex-none').addClass('min-w-0')
    }
    for (const n of [el, ...$(el).parents().slice(0, 3).toArray()]) {
      const classes = tokens(n)
      if (classes.includes('absolute') || classes.includes('fixed')) break
      if (wrap && classes.includes('w-min')) $(n).removeClass('w-min').addClass('w-fit')
      if (classes.some((c) => c.startsWith('max-w-'))) {
        const fixed = classes.find((c) => /^w-\[\d{3,}(?:\.\d+)?px\]$/.test(c))
        if (fixed && n === el)
          $(n)
            .removeClass(fixed)
            .addClass('w-[min(100%,' + fixed.slice(3, -1) + ')]')
        continue
      }
      if (
        classes.some((c) => /^(?:w-min|w-\d{2,}|w-\[\d{3,}(?:\.\d+)?px\])$/.test(c)) ||
        (n === el && classes.includes('whitespace-pre-wrap') && !classes.includes('w-full'))
      )
        $(n).addClass('max-w-full')
    }
  }
}

// A Framer rich text layer often consists of a flex column containing one
// paragraph. Move its outer sizing and reveal onto the paragraph itself.
function textLayer(parent: Element, child: Element) {
  const classes = tokens(parent)
  if (!/^h[1-6]$|^p$/.test(child.name) || !classes.includes('flex-col')) return
  if (
    classes.some((c) =>
      /(?:^|:)(?:items-(?!start)|justify-(?!center)|overflow-|h-(?!min)|absolute|fixed|sticky|grid)/.test(
        c,
      ),
    )
  )
    return
  const own = tokens(child)
  if (
    !own.includes('m-0') ||
    own.some((c) =>
      /(?:^|:)(?:w-(?!full)|h-|flex(?!-none)|absolute|fixed|sticky|hidden|m-(?!0)|bg-|p[xytblr]?-|border-|max-w-)/.test(
        c,
      ),
    )
  )
    return
  if (classes.includes('items-start') && !own.includes('w-full') && !classes.includes('w-min')) return
  if (own.includes('w-full') && !classes.some((c) => c.startsWith('w-'))) return
  const keep = classes.filter(
    (c) =>
      !['flex', 'flex-col', 'items-start', 'justify-center'].includes(c) &&
      !c.endsWith(':flex') &&
      !c.startsWith('gap-'),
  )
  if (keep.includes('hidden')) {
    for (const c of classes) if (c.endsWith(':flex')) keep.push(c.replace(/:flex$/, ':block'))
  }
  return [...keep, ...own.filter((c) => !['w-full', 'relative', 'flex-none'].includes(c))]
}

function imageLayer(parent: Element, child: Element) {
  if (child.name !== 'img') return
  const classes = tokens(parent)
  const own = tokens(child)
  if (!own.includes('w-full') || !own.includes('h-full')) return
  if (
    classes.includes('absolute') &&
    classes.includes('inset-0') &&
    classes.every((c) => own.includes(c) || c === 'absolute' || c === 'inset-0')
  ) {
    return [...own, 'absolute', 'inset-0']
  }
  // A fixed-size decoration does not need a positioning div around its image.
  if (
    !classes.some((c) => /^w-(?:\d|\[\d)/.test(c)) ||
    !classes.some((c) => /^h-(?:\d|\[\d)/.test(c)) ||
    classes.some((c) => /^(?:flex$|grid|p-|overflow-|bg-|border-)/.test(c)) ||
    !(
      own.includes('inset-0') ||
      own.every((c) => ['block', 'relative', 'w-full', 'h-full', 'box-border'].includes(c))
    )
  )
    return
  return [
    ...classes,
    ...own.filter(
      (c) =>
        !['w-full', 'h-full', 'absolute', 'relative', 'inset-0'].includes(c) &&
        !(c === 'block' && classes.includes('hidden')),
    ),
  ]
}

export function compact(doc: Document) {
  const { $ } = doc
  for (const node of $('body div,body span').toArray().reverse()) {
    const attrs = node.attribs
    if (Object.keys(attrs).some((k) => k !== 'class' && k !== 'data-fp-reveal')) continue
    if (
      !attrs['data-fp-reveal'] &&
      tokens(node).includes('contents') &&
      tokens(node).every((c) =>
        /^(contents|box-border|relative|h-min|min-h-screen|flex-col|items-center|content-center|justify-start|overflow-clip|bg-white)$/.test(
          c,
        ),
      )
    ) {
      $(node).replaceWith($(node).contents())
      continue
    }
    const child = node.children[0]
    if (node.children.length !== 1 || !isTag(child) || node.name !== 'div') continue
    if (attrs['data-fp-reveal'] && child.attribs['data-fp-reveal']) continue
    const classes = textLayer(node, child) || imageLayer(node, child) || container(node, child)
    if (!classes) continue
    child.attribs.class = [...new Set(classes)].join(' ')
    if (attrs['data-fp-reveal']) child.attribs['data-fp-reveal'] = attrs['data-fp-reveal']
    $(node).replaceWith(child)
  }
  allowWrapping(doc)
}
