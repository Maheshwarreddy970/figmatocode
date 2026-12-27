import { isTag, isText, type Element } from 'domhandler'
import type { Bindings } from './content'
import { jsx } from './markup'
import { inlineLists } from './components'

// Intern exact static subtrees bottom-up. A binding anywhere below a candidate
// keeps the entire ancestor chain in the page, including editor style overrides.
export function commonBlocks(
  groups: Element[][],
  bindings: Bindings,
  guards?: WeakMap<Element, string>,
) {
  const shapes = new Map<string, number>()
  const ids = new WeakMap<Element, number>()
  const counts = new Map<number, number>()
  const candidates = new WeakSet<Element>()
  for (const nodes of groups) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i]
      if (
        bindings.has(node) ||
        guards?.has(node) ||
        node.children.some((child) => bindings.has(child) || (isTag(child) && !ids.has(child)))
      )
        continue
      const children = node.children.map((n) => (isTag(n) ? ids.get(n) : isText(n) ? n.data : null))
      const key = JSON.stringify([
        node.name,
        Object.entries(node.attribs).sort(([a], [b]) => a.localeCompare(b)),
        children,
      ])
      if (!shapes.has(key)) shapes.set(key, shapes.size)
      const id = shapes.get(key)!
      ids.set(node, id)
      if (
        node.attribs.id === 'svg-templates' ||
        (node.name === 'div' && (node.children.some(isTag) || node.attribs.class)) ||
        node.name === 'svg' ||
        (node.name === 'img' && node.attribs.src?.endsWith('.svg'))
      ) {
        candidates.add(node)
        counts.set(id, (counts.get(id) || 0) + 1)
      }
    }
  }
  const references = new WeakMap<Element, string>()
  const selected = new Map<number, { name: string; root: Element; nodes: Element[] }>()
  const names = new Set<string>()
  for (const nodes of groups) {
    const owners = new WeakMap<Element, Element[]>()
    for (const node of nodes) {
      const outer = node.parent && isTag(node.parent) && owners.get(node.parent)
      if (outer) {
        outer.push(node)
        owners.set(node, outer)
        continue
      }
      if (!candidates.has(node)) continue
      const id = ids.get(node)!
      const sprite = node.attribs.id === 'svg-templates'
      if (!sprite && counts.get(id)! < 2) continue
      if (!selected.has(id)) {
        const base = sprite
          ? 'SvgTemplates'
          : 'data-fp-toggle' in node.attribs
            ? 'MenuToggle'
            : !node.children.length && /(?:^| )w-\[1px\]/.test(node.attribs.class || '')
              ? 'Spacer'
              : node.name === 'img'
                ? 'Vector' + (node.attribs.src.match(/vector-(\d+)/)?.[1] || '')
                : node.name === 'svg'
                  ? 'Icon'
                  : node.attribs['data-fp-reveal']
                    ? 'Reveal'
                    : node.attribs.class?.includes('animate-')
                      ? 'Animation'
                      : 'Decoration'
        let name = base
        for (let i = 2; names.has(name); i++) name = base + i
        names.add(name)
        selected.set(id, { name, root: node, nodes: [] })
      }
      const item = selected.get(id)!
      references.set(node, item.name)
      owners.set(node, item.root === node ? item.nodes : [])
    }
  }
  const source = Array.from(selected.values(), ({ name, root, nodes }) => {
    const lists = inlineLists(nodes, bindings, guards)
    const body = jsx([root], bindings, { lists, guards, props: new WeakMap() }, 2)
    if (!body.includes('\n')) return 'export const ' + name + ' = () => ' + body + '\n'
    return 'export function ' + name + '() {\n  return (\n    ' + body + '\n  )\n}\n'
  }).join('\n')
  return { references, source }
}
