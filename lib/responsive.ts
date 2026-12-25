import { isTag, isText, type Element } from 'domhandler'
import type { Document } from './discover'

export type Snapshot = Record<string, Record<string, string>>

// Match occurrences within their own parent. Framer can emit several sets of
// adjacent ssr-variant siblings, with phone and desktop in either order.
function layer(node: Element) {
  const name = (node.attribs['data-framer-name'] || '')
    .replace(/\b(?:desktop|tablet|phone|mobile|laptop)\b.*$/i, '')
    .trim()
  return node.name + ':' + name
}

function visible(node: Element, sample: Snapshot) {
  const state = sample[node.attribs['data-snapshot']]
  return state && state.display !== 'none'
}

function layers(parent: Element, sample: Snapshot, flatten: boolean) {
  const result: Element[] = []
  const stack = [...parent.children].reverse()
  while (stack.length) {
    const n = stack.pop()!
    if (!isTag(n) || !visible(n, sample)) continue
    if (flatten && sample[n.attribs['data-snapshot']].display === 'contents') {
      for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i])
    } else result.push(n)
  }
  return result
}

function spacer(node: Element, desktop: Snapshot) {
  const children = node.children.filter(isTag)
  if (node.name !== 'div' || children.length !== 2 || node.attribs.id) return false
  if (node.children.some((n) => isText(n) && n.data.trim())) return false
  const style = desktop[node.attribs['data-snapshot']]
  const [grow, fixed] = children.map((n) => desktop[n.attribs['data-snapshot']])
  return (
    style?.['pointer-events'] === 'none' &&
    style.display === 'flex' &&
    grow?.['aspect-ratio'] &&
    fixed?.height === '0px' &&
    children.every((n) => n.name === 'div' && !n.children.length && !n.attribs.id) &&
    [style, grow, fixed].every((s) => !s.animation && !s['background-image'] && !s['background-color'])
  )
}

// Keep desktop elements and content. Borrow only styles from corresponding
// visible layers at narrower widths, before discarding the alternate trees.
export function singleLayout({ $ }: Document, samples: Snapshot[]) {
  const desktop = samples.at(-1)!
  const body = $('body')[0]
  const menus = new Map<Element, Element>()
  for (const sample of samples.slice(0, -1)) {
    const stack: [Element, Element][] = [[body, body]]
    while (stack.length) {
      const [parent, source] = stack.pop()!
      if (source !== parent && 'data-fp-menu' in source.attribs && !('data-fp-menu' in parent.attribs)) {
        const toggle = $(source).find('[data-fp-toggle]').first()[0]
        if (toggle) {
          if (!menus.has(parent)) menus.set(parent, toggle)
          const button = menus.get(parent)!
          const controls = [toggle, ...$(toggle).find('*').toArray()]
          for (const [i, n] of [button, ...$(button).find('*').toArray()].entries()) {
            if (controls[i])
              sample[n.attribs['data-snapshot']] = sample[controls[i].attribs['data-snapshot']]
          }
        }
      }
      const children = layers(parent, desktop, parent !== source)
      const variants = layers(source, sample, parent !== source)
      const byPosition =
        parent !== source &&
        children.length === variants.length &&
        children.every((child, i) => child.name === variants[i].name)
      const candidates = new Map<string, Element[]>()
      for (let i = variants.length - 1; i >= 0; i--) {
        const other = variants[i]
        if (parent === source && visible(other, desktop)) continue
        const key = layer(other)
        if (!candidates.has(key)) candidates.set(key, [])
        candidates.get(key)!.push(other)
      }
      for (const [i, child] of children.entries()) {
        const id = child.attribs['data-snapshot']
        const same = parent === source && visible(child, sample)
        const other = same ? child : byPosition ? variants[i] : candidates.get(layer(child))?.pop()
        if (other) {
          if (!same) sample[id] = sample[other.attribs['data-snapshot']]
          if (child.children.length) stack.push([child, other])
        } else if (
          desktop[id].display === 'contents' ||
          child.name === 'main' ||
          child.attribs.class?.split(/\s+/).includes('ssr-variant')
        ) {
          // A missing compact variant must not leave the only page tree hidden.
          delete sample[id]
        } else if (parent !== source) {
          // A desktop-only detail inside a matched component (e.g. a card
          // subtitle) must not take space in the compact layout.
          sample[id] = { display: 'none' }
        }
      }
    }
  }
  for (const [parent, toggle] of menus) {
    parent.attribs['data-fp-menu'] = ''
    const bar = $(parent).find('[data-framer-name="Bar"]').first()[0] || parent
    $(bar).append(toggle)
    for (const sample of samples) sample[toggle.attribs['data-snapshot']] ??= { display: 'none' }
  }
  const toggles = new Set(menus.values())
  for (const node of $('body *').toArray()) {
    if (toggles.has(node)) continue
    const state = desktop[node.attribs['data-snapshot']]
    if (!state) continue
    if (
      spacer(node, desktop) ||
      (state.display === 'none' && samples.some((sample) => visible(node, sample)))
    ) {
      $(node).remove()
    }
  }
}
