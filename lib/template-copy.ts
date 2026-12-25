import type { CheerioAPI } from 'cheerio'
import { isTag, isText, type Element, type Text } from 'domhandler'

const title = /^h[1-6]$/
const marker = /^(?:[|/•→↗+–—]+|\[\s*\d+\s*\])$/
const clean = (s: string) => s.replace(/\s+/g, ' ').trim()

// Framer wraps each animated word in its own span, sometimes with empty spans
// before an accent colour. Keep the accent markup and reveal the line as a unit.
export function prepareCopy($: CheerioAPI, root: Element) {
  const $root = $(root)
  for (const el of $root.find('h1,h2,h3,h4,h5,h6,p,small,blockquote,button').toArray()) {
    const node = $(el)
    const words = node.find('span[data-fp-reveal]:not([data-fp-reveal=custom])')
    if (!words.length || node.find('img,svg,input,textarea').length) continue
    if (!node.closest('[data-fp-reveal]').length) node.attr('data-fp-reveal', 'rise')
    for (const span of words.toArray().reverse()) {
      const word = $(span)
      word.removeAttr('data-fp-reveal')
      if (!word.text().trim() && !word.children().length) {
        word.remove()
        continue
      }
      const cls = (word.attr('class') || '')
        .split(' ')
        .filter((c) => c && c !== 'box-border' && c !== 'inline-block')
      if (!cls.length && !span.attribs.id) word.replaceWith(word.contents())
    }
  }
  for (const el of [root, ...$root.find('*').toArray()]) {
    const value = el.attribs.class
    if (value?.includes('whitespace-pre') && title.test(el.name))
      el.attribs.class = el.attribs.class.replace(/\bwhitespace-pre(?!-wrap)\b/g, 'whitespace-pre-wrap')
    // Coalesce adjacent text after unwrapping word spans. Leave line breaks
    // and styled runs in place for the generated component.
    for (let i = el.children.length - 1; i > 0; i--) {
      const current = el.children[i],
        previous = el.children[i - 1]
      if (isText(current) && isText(previous)) {
        previous.data += current.data
        $(current).remove()
      }
    }
  }
}

export function copyBindings(
  $: CheerioAPI,
  root: Element,
  field: (role: string, value: string) => string,
) {
  const result = new Map<Text, string>()
  const blocks = $(root)
    .find('h1,h2,h3,h4,h5,h6,p,blockquote,small,button')
    .toArray()
    .filter(
      (el) =>
        !$(el).closest('a, label, svg').length &&
        !$(el).find('p,h1,h2,h3,h4,h5,h6,a,button,small,select,input,textarea').length,
    )
  const first = blocks.findIndex((el) => title.test(el.name))
  const hero = blocks.filter((el) => el.name === 'h1')
  const statement = blocks
    .slice(0, Math.max(0, first))
    .filter(
      (el) =>
        el.name === 'p' &&
        /(?:^| )text-\[(?:(?:[3-9]\d|\d{3})(?:\.\d+)?px|(?:1\.875|1\.9\d*|[2-9]\d*(?:\.\d+)?)rem)\]/.test(
          el.attribs.class || '',
        ),
    )
  const assigned = new Set<Element>()
  function group(nodes: Element[], role: string) {
    const runs: { node: Text; value: string; gap: boolean }[] = []
    let gap = false
    for (const el of nodes) {
      assigned.add(el)
      gap = true
      function visit(parent: Element) {
        for (const n of parent.children) {
          if (isTag(n)) {
            if (n.name === 'br') gap = true
            else if (n.name !== 'svg') visit(n)
          }
          if (!isText(n)) continue
          const value = clean(n.data)
          if (!value) {
            gap = true
            continue
          }
          runs.push({ node: n, value, gap: gap || /^\s/.test(n.data) })
          gap = /\s$/.test(n.data)
        }
      }
      visit(el)
    }
    if (!runs.length) return
    const text = runs.map(({ value, gap }, i) => (i && gap ? ' ' : '') + value).join('')
    if (marker.test(text)) {
      for (const run of runs) result.set(run.node, JSON.stringify(run.node.data))
      return
    }
    const accents = runs.map(({ node }) =>
      $(node)
        .parentsUntil('h1,h2,h3,h4,h5,h6,p')
        .toArray()
        .some((n) =>
          /(?:^|:)text-(?:\[#|white|black)/.test((n.attribs.class || '').replaceAll(' ', ':')),
        ),
    )
    if (runs.length > 1 && accents.some(Boolean)) {
      runs.forEach(({ node, value }, i) =>
        result.set(
          node,
          (/^\s/.test(node.data) ? '" " + ' : '') +
            field(role + (accents[i] ? '-accent' : ''), value) +
            (/\s$/.test(node.data) ? ' + " "' : ''),
        ),
      )
      return
    }
    const expr = field(role, text)
    if (runs.length === 1) {
      result.set(runs[0].node, expr)
      return
    }
    // Store a complete phrase once. Only use word positions to decide which
    // words keep an accent style or sit beside an inline image. The last run
    // receives the rest, so longer translations never lose words.
    const byWord = runs.slice(1).every((r) => r.gap)
    let start = 0
    runs.forEach(({ node, value }, i) => {
      const end = start + (byWord ? value.split(' ').length : Array.from(value).length)
      const part =
        'part(' +
        expr +
        ', ' +
        start +
        ', ' +
        (i === runs.length - 1 ? 'undefined' : end) +
        (byWord ? '' : ', true') +
        ')'
      const leading = /^\s/.test(node.data) ? '" " + ' : ''
      const trailing = /\s$/.test(node.data) ? ' + " "' : ''
      result.set(node, leading + part + trailing)
      start = end
    })
  }
  let hasBody = false
  for (const [i, el] of blocks.entries()) {
    if (assigned.has(el)) continue
    const text = clean($(el).text())
    if (!text) continue
    if (
      el === hero[0] &&
      hero.length > 1 &&
      hero.every((n) => $(n).text().trim().split(/\s+/).length <= 3)
    ) {
      group(hero, 'heading')
      continue
    }
    if (el === statement[0] && statement.length > 1) {
      group(statement, 'statement')
      continue
    }
    const role = title.test(el.name)
      ? 'heading'
      : el.name === 'button'
        ? 'button-text'
        : el.name === 'small' || (i < first && text.length < 95)
          ? 'eyebrow'
          : $(el).closest('li').length
            ? 'item'
            : text.length >= 40 || !hasBody
              ? 'body'
              : 'caption'
    if (role === 'body' && !marker.test(text)) hasBody = true
    group([el], role)
  }
  return result
}
