import { isTag, type Element } from 'domhandler'
import type { Document } from './discover'

const containers =
  /^(?:page|layout|desktop|mobile|tablet|phone|main|home|content|container|wrapper|stack|frame|root)(?:[ _-]?\d+)?$/i
const landmarks =
  /^(?:header|footer|nav|navigation|hero|banner|about|intro|services|features|pricing|testimonials|contact|faq|gallery|offers|prices|team|questions|products|benefits|reviews|(site )?overlay)(?: section)?$/i

function keyFor(label: string) {
  const words = label
    .trim()
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .slice(0, 6)
  const name = words
    .map((word, i) => {
      const part = word.toUpperCase() === word ? word.toLowerCase() : word
      return (i ? part.charAt(0).toUpperCase() : part.charAt(0).toLowerCase()) + part.slice(1)
    })
    .join('')
    .slice(0, 52)
  return /^[a-z]/.test(name) && !Object.hasOwn(Object.prototype, name) ? name : 'section'
}

// Find the major blocks before layout drops source layer names. Walk through
// page wrappers, but never split the cards and rows inside a chosen section.
export function identifySections({ $ }: Document) {
  const used = new Set<string>()
  let first = true
  for (const el of $('body *').toArray()) {
    delete el.attribs['data-section']
  }
  function mark(el: Element, base: string) {
    let name = base
    for (let n = 2; used.has(name); n++) name = base + n
    used.add(name)
    el.attribs['data-section'] = name
    if (!['header', 'footer', 'navigation', 'credits'].includes(base)) first = false
  }
  function visit(parent: Element, depth: number) {
    if (depth > 10) return
    const children = parent.children.filter(isTag)
    const named = children.filter((n) => n.attribs['data-framer-name'] || n.name === 'section')
    for (const el of children) {
      const a = el.attribs
      if (!['article', 'section', 'main', 'aside', 'nav', 'div', 'footer', 'header'].includes(el.name))
        continue
      const name = a['data-framer-name']?.trim() || ''
      const id = a.id || ''
      if (id === 'main' || el.name === 'main' || 'data-layout-template' in a || containers.test(name)) {
        visit(el, depth + 1)
        continue
      }
      const title = $(el).find('h1,h2,h3').first().text().trim()
      const semantic = ['header', 'footer', 'nav', 'section'].includes(el.name)
      if (!semantic && !el.children.length && !name) continue
      if (!name && !id && !title && !semantic) {
        const links = $(el).find('a')
        const label = links.attr('aria-label') || $(el).text().trim()
        if (links.length === 1 && /^(built|designed|made) by(?:\s|$)/i.test(label)) {
          // Desktop and phone wrappers can both be display:contents. Measure
          // the link itself and share its copy across the two variants.
          links.attr('data-section', 'credits')
          continue
        }
      }
      const label = name || a['aria-label'] || id
      const isHero = /^(?:\w+ )?hero(?: section)?$/i.test(label)
      const boundary =
        semantic ||
        isHero ||
        landmarks.test(label) ||
        (named.length > 1 && !!name && !!(title || id || $(el).find('h4,p,article,li').length)) ||
        (id && !!title && !$(el).find('section,header,main').length)
      if (boundary) {
        if (isHero) mark(el, 'hero')
        else if (el.name === 'header' || el.name === 'footer') mark(el, el.name)
        else if (el.name === 'nav') mark(el, 'navigation')
        else if (first && !label && $(el).find('h1').length) mark(el, 'hero')
        else mark(el, keyFor(label || title || 'section'))
      } else if (!name || !named.length || $(el).find('section,main,header,footer').length)
        visit(el, depth + 1)
    }
  }
  const body = $('body')[0]
  if (body) visit(body, 0)
  if (first) {
    const root = $('main').first()[0] || $('#main')[0] || $('body').first()[0]
    if (root && root !== body && !root.attribs['data-section'])
      mark(root, $(root).find('h1').length ? 'hero' : 'main')
  }
}
