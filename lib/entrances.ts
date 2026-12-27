import type { CheerioAPI } from 'cheerio'
import type { Element } from 'domhandler'

const number = (v: unknown, fallback = 0, max = 4000) =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max ? v : fallback

// Read only numeric animation data. Never evaluate the site's bootstrap scripts.
export function readEntrances($: CheerioAPI) {
  const result = new Map<Element, string[]>()
  const source = $('#__framer__appearAnimationsContent').first().text()
  // Inline word effects have no appear ID in published Framer HTML.
  for (const el of $('[style]').toArray()) {
    const style = el.attribs.style
    if (!/opacity:\s*(?:0?\.001|0)(?:;|$)/.test(style) || !/transform:|filter:/.test(style)) continue
    const classes: string[] = []
    const values = [
      ['x', /translateX\((-?[\d.]+)px\)/, 'px'],
      ['y', /translateY\((-?[\d.]+)px\)/, 'px'],
      ['turn', /rotate\((-?[\d.]+)deg\)/, 'deg'],
      ['scale', /scale\(([\d.]+)\)/, ''],
      ['blur', /blur\(([\d.]+)px\)/, 'px'],
    ] as const
    for (const [name, pattern, unit] of values) {
      const match = style.match(pattern)
      if (match && Math.abs(Number(match[1])) <= 4000)
        classes.push('[--fp-' + name + ':' + Number(match[1]) + unit + ']')
    }
    if (el.name === 'span' && /blur\(/.test(style)) {
      const index = $(el).prevAll('span').length
      classes.push(
        '[--fp-wait:' + Math.min(200 + index * 80, 2400) + 'ms]',
        '[--fp-time:1000ms]',
        '[--fp-ease:cubic-bezier(.16,1,.3,1)]',
      )
    }
    result.set(el, classes)
  }
  let data
  try {
    data = JSON.parse(source || '{}')
  } catch {
    return result
  }
  for (const el of $('[data-framer-appear-id]').toArray()) {
    const preset = data?.[el.attribs['data-framer-appear-id']]?.default
    const start = preset?.initial,
      end = preset?.animate,
      t = end?.transition
    if (!start || !t) continue
    const classes: string[] = []
    function variable(name: string, value: number, unit = '', base = 0) {
      if (value !== base) classes.push('[--fp-' + name + ':' + value + unit + ']')
    }
    variable('x', number(start.x), 'px')
    variable('y', number(start.y), 'px')
    variable('turn', number(start.rotate), 'deg')
    variable('scale', number(start.scale, 1, 10), '', 1)
    variable('alpha', number(start.opacity, 1, 1))
    variable('wait', Math.round(Math.max(0, number(t.delay, 0, 10)) * 1000), 'ms')
    variable('time', Math.round(Math.max(0, number(t.duration, 0.8, 20)) * 1000), 'ms', 800)
    if (t.type === 'spring') {
      const bounce = Math.max(0, number(t.bounce, 0.3, 1))
      classes.push(
        '[--fp-ease:linear(0,.18,.55,.86,1,' + (1 + bounce * 0.36).toFixed(3) + ',1.07,.98,.97,1.01,1)]',
      )
    } else if (
      Array.isArray(t.ease) &&
      t.ease.length === 4 &&
      t.ease.every(
        (n: unknown, i: number) =>
          number(n, NaN, 10) === n && (i % 2 || (Number(n) >= 0 && Number(n) <= 1)),
      )
    ) {
      classes.push('[--fp-ease:cubic-bezier(' + t.ease.join(',') + ')]')
    }
    if (number(end.rotate)) classes.push('rotate-[' + number(end.rotate) + 'deg]')
    if (number(end.scale, 1, 10) !== 1) classes.push('[scale:' + end.scale + ']')
    if (number(end.opacity, 1, 1) !== 1) classes.push('opacity-[' + end.opacity + ']')
    if (number(end.x) || number(end.y))
      classes.push('[translate:' + number(end.x) + 'px_' + number(end.y) + 'px]')
    result.set(el, classes)
  }
  return result
}

export const entranceCSS = `@keyframes fp-appear {from {opacity:var(--fp-alpha,0);translate:var(--fp-x,0) var(--fp-y,0);rotate:var(--fp-turn,0deg);scale:var(--fp-scale,1);filter:blur(var(--fp-blur,0px))}}
@media (prefers-reduced-motion:no-preference) {
  [data-fp-reveal="custom"][data-fp-shown]:not([data-fp-shown="focus"]):not(:focus-within) {animation:fp-appear var(--fp-time,800ms) var(--fp-ease,cubic-bezier(.22,1,.36,1)) var(--fp-wait,0ms) backwards!important}
}
`
export const swingCSS = `@keyframes fp-swing {from {transform:rotate(7deg)} 42% {transform:rotate(-1.5deg)} 72% {transform:rotate(.45deg)} to {transform:rotate(0)}}
@media (prefers-reduced-motion:no-preference) {
  [data-fp-reveal="swing"][data-fp-shown]:not([data-fp-shown="focus"]) {animation:fp-swing 950ms ease-in-out var(--fp-delay,0ms) both!important;transform-origin:top center}
}
`

export const retreatCSS = `@keyframes fp-retreat {to {transform:translateY(56px)}}
@supports (animation-timeline:scroll()) {
  @media (prefers-reduced-motion:no-preference) {
    .fp-retreat img {animation:fp-retreat linear both;animation-timeline:scroll(root);animation-range:0px 700px}
  }
}
`
