import { isTag, isText, type AnyNode, type Element } from 'domhandler'
import type { Bindings } from './content'
import { jsx } from './markup'

type Slot = { node: AnyNode; field: string; expr: string; role?: string }
type Context = {
  bindings: Bindings
  common?: WeakMap<Element, string>
  guards?: WeakMap<Element, string>
}
const literal = (key: string) => /^(class|src|alt|width|height|data-i)$/.test(key)
const roleOf = (expr?: string) => expr?.match(/, (s\.\w+)\)$/)?.[1]

function slots(root: Element, { bindings, guards, common }: Context) {
  const row: Slot[] = []
  const stack: AnyNode[] = [root]
  while (stack.length) {
    const node = stack.pop()!
    const fields = bindings.get(node)
    if (isText(node) && fields?.text) row.push({ node, field: 'text', expr: fields.text })
    if (!isTag(node) || common?.has(node)) continue
    if (guards?.has(node)) row.push({ node, field: 'show', expr: '!!(' + guards.get(node) + ')' })
    for (const [field, value] of Object.entries(node.attribs)) {
      const bound = fields?.[field]
      if (field === 'class') row.push({ node, field, expr: value, role: roleOf(bound) })
      else if (bound || literal(field)) row.push({ node, field, expr: bound || JSON.stringify(value) })
    }
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i])
  }
  return row
}

function commonClasses(values: string[]) {
  const lists = values.map((v) => new Set(v.split(' ')))
  const common = new Set([...lists[0]].filter((token) => lists.every((list) => list.has(token))))
  const rest = lists.map((list) => [...list].filter((c) => !common.has(c)).join(' '))
  return { common: [...common].join(' '), rest }
}

// Intern the tag structure from the leaves up. Only adjacent siblings can
// become a list so text runs, layers and keyboard order remain in place.
export function inlineLists(
  nodes: Element[],
  bindings: Bindings,
  guards?: WeakMap<Element, string>,
  common?: WeakMap<Element, string>,
  collection?: (root: Element, rows: Record<string, string>[]) => string | undefined,
) {
  const lists = new WeakMap<Element, string>()
  const shapes = new Map<string, number>()
  const ids = new WeakMap<Element, number>()
  for (const node of [...nodes].reverse()) {
    const fields = bindings.get(node)
    const attrs = Object.entries(node.attribs).map(([k, v]) => [
      k,
      k === 'class' ? roleOf(fields?.class) : literal(k) || fields?.[k] ? null : v,
    ])
    const children = node.children.map((n) =>
      isTag(n) ? ids.get(n) : isText(n) && !bindings.has(n) ? n.data : null,
    )
    const shape = JSON.stringify([common?.get(node), node.name, attrs, children, guards?.has(node)])
    if (!shapes.has(shape)) shapes.set(shape, shapes.size)
    ids.set(node, shapes.get(shape)!)
  }
  const skip = new WeakSet<Element>()
  for (const root of nodes) {
    if (common?.has(root)) skip.add(root)
    if (root.parent && isTag(root.parent) && skip.has(root.parent)) skip.add(root)
    if (
      skip.has(root) ||
      root.namespace?.endsWith('/svg') ||
      root.attribs['data-section'] ||
      (root.parent && isTag(root.parent) && root.parent.name === 'body')
    )
      continue
    const group = [root]
    for (let n = root.next; n && isTag(n) && ids.get(n) === ids.get(root); n = n.next) group.push(n)
    if (group.length < 2) continue
    const rows = group.map((n) => slots(n, { bindings, guards, common }))
    const props: Bindings = new WeakMap()
    const checks = guards && new WeakMap<Element, string>()
    const args = group.map(() => [] as string[])
    const records = group.map(() => ({}) as Record<string, string>)
    const keys = new Set<string>()
    let cost = 0
    for (const [i, { node, field, expr, role }] of rows[0].entries()) {
      let values = rows.map((r) => r[i].expr)
      cost += values.reduce((sum, v) => sum + v.length + 10, 0)
      if (values.every((v) => v === expr) && !(collection && /^(content|sections)\./.test(expr))) {
        if (field === 'show') checks!.set(node as Element, expr.slice(3, -1))
        continue
      }
      const base =
        field === 'class'
          ? 'className'
          : field === 'data-i'
            ? 'order'
            : field === 'src'
              ? 'image'
              : field === 'text' && /\.heading/.test(expr)
                ? 'heading'
                : field
      let key = base
      for (let j = 2; keys.has(key); j++) key = base + j
      keys.add(key)
      let access = 'item.' + key
      if (field === 'class') {
        const { common, rest } = commonClasses(values)
        values = rest.map((v) => JSON.stringify(v))
        if (common) access = JSON.stringify(common + ' ') + ' + ' + access
        if (role) access = 'cn(' + access + ', ' + role + ')'
      }
      values.forEach((v, j) => {
        args[j].push(key + ': ' + v)
        records[j][key] = v
      })
      if (field === 'show') checks!.set(node as Element, access)
      else props.set(node, { ...props.get(node), [field]: access })
    }
    const data = args.map((row) => '  { ' + row.join(', ') + ' }').join(',\n')
    if (keys.size > 22 || (!root.children.length && cost < 300)) continue
    let source = keys.size
      ? '[\n' + data + '\n].map((item, index)'
      : 'Array.from({ length: ' + group.length + ' }, (_, index)'
    const markup = jsx([root], bindings, { props, guards: checks, row: root, common }, 1)
    if (keys.size && data.length + markup.length + 40 >= jsx(group, bindings, { guards, common }).length)
      continue
    const path = keys.size && collection?.(root, records)
    if (path) source = path + '.map((item, index)'
    for (const n of group) {
      skip.add(n)
      lists.set(n, '')
    }
    lists.set(root, '{' + source + ' => (\n  ' + markup + '\n))}')
  }
  return lists
}
