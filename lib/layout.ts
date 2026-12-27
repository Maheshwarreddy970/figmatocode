import { entranceCSS, swingCSS, retreatCSS } from './entrances'
import { existsSync } from 'node:fs'
import { chromium, type Page } from 'playwright-core'
import { type Document } from './discover'
import { ConversionError } from './network'
import { effects, motionCSS, utility } from './utilities'
import { identifySections } from './sections'
import { singleLayout, type Snapshot } from './responsive'

const inherited =
  'color font-family font-weight font-size font-style font-variation-settings line-height letter-spacing text-align text-transform white-space word-break overflow-wrap text-shadow visibility pointer-events cursor user-select list-style-type'
const viewportHeight = 947
const properties =
  `display position top right bottom left width height min-width max-width min-height max-height
box-sizing flex flex-direction flex-wrap align-items align-self align-content justify-content justify-items justify-self
order gap grid-template-columns grid-template-rows grid-column grid-row grid-auto-flow grid-auto-rows
margin padding aspect-ratio overflow z-index opacity background-color background-image background-position
background-size background-repeat background-clip background-attachment border-radius border-width border-color border-style
box-shadow object-fit object-position transform transform-origin translate rotate scale filter backdrop-filter
clip-path mask-image mix-blend-mode isolation perspective transform-style text-decoration text-overflow vertical-align
float animation transition`.split(/\s+/)

export async function withRenderer<T>(run: (page: Page) => Promise<T>) {
  const executablePath =
    process.env.CHROMIUM_PATH ||
    ['/usr/bin/chromium', '/usr/bin/google-chrome'].find((path) => existsSync(path))
  const browser = await chromium.launch({ executablePath, headless: true }).catch(() => {
    throw new ConversionError(
      'The server needs Chromium for Tailwind conversion. Run npm run setup:browser on the server.',
    )
  })
  try {
    const page = await browser.newPage({
      javaScriptEnabled: false,
      offline: true,
      serviceWorkers: 'block',
    })
    await page.route('**/*', (route) => route.abort())
    return await run(page)
  } finally {
    await browser.close()
  }
}

// Use CSS Typed OM so auto, percentages, grid tracks and flex sizing stay fluid.
// Only measure sanitized, inert markup. Disable transitions during each resize.
async function inspect(page: Page) {
  return page.evaluate(
    ({ properties, inherited, viewportHeight }) => {
      for (const animation of document.getAnimations()) {
        animation.pause()
        animation.currentTime = 0
        if (animation instanceof CSSTransition) animation.finish()
      }
      const output: Record<string, Record<string, string>> = {}
      const defaults = (window as any).__defaults as Record<string, Record<string, string>>
      const inherit = inherited.split(' ')
      const hidden = new WeakSet<Element>()
      const computed = new WeakMap<Element, Record<string, string>>()
      for (const el of document.querySelectorAll('[data-snapshot]')) {
        if (el.parentElement && hidden.has(el.parentElement)) {
          hidden.add(el)
          continue
        }
        const id = el.getAttribute('data-snapshot')!
        const map = el.computedStyleMap()
        const display = String(map.get('display'))
        if (display === 'none') {
          hidden.add(el)
          output[id] = { display }
          continue
        }
        const base = defaults[el.localName] || defaults.div
        const parent = el.parentElement && computed.get(el.parentElement)
        const local: Record<string, string> = {}
        const all: Record<string, string> = {}
        for (const k of inherit) {
          const value = String(map.get(k))
          all[k] = value
          const native =
            /^(h[1-6]|a|strong|small|b|code|pre|button|input|select|textarea|em|i|th|label|summary)$/.test(
              el.localName,
            )
          if (value !== (native ? base[k] : (parent?.[k] ?? base[k]))) local[k] = value
        }
        computed.set(el, all)
        for (const k of properties) {
          const value = String(map.get(k))
          if (value === 'undefined' || value === base[k]) continue
          if (k === 'border-color' && String(map.get('border-style')) === 'none') continue
          if (k === 'transform-origin' && String(map.get('transform')) === 'none') continue
          if (k === 'transition' && value === 'all 0s') continue
          // Chromium resolves inline viewport units to the sampled pixel width.
          // Keep explicit 100vw fluid without changing fixed-width containers.
          if (
            value === window.innerWidth + 'px' &&
            k.endsWith('width') &&
            el instanceof HTMLElement &&
            el.style.getPropertyValue(k) === '100vw'
          )
            local[k] = '100vw'
          else local[k] = value === viewportHeight + 'px' && k.endsWith('height') ? '100vh' : value
        }
        for (const prop of ['fill', 'stroke', 'stop-color']) {
          if (
            /var\(|currentcolor/i.test(el.getAttribute(prop) || '') ||
            (el instanceof SVGElement && el.style.getPropertyValue(prop))
          )
            local[prop] = String(map.get(prop))
        }
        if (local.animation) {
          local.animation = local.animation.replace(/\bpaused\s*/g, '')
          for (const property of (window as any).__motionVars as string[]) {
            const value = getComputedStyle(el).getPropertyValue(property).trim()
            if (value) local[property] = value
          }
          for (const side of ['before', 'after']) {
            const pseudo = getComputedStyle(el, '::' + side)
            if (pseudo.animationName === 'none' || pseudo.content === 'none') continue
            const prefix = side + ':'
            local[prefix + 'position'] = pseudo.position
            local[prefix + 'border-radius'] = pseudo.borderRadius
            local[prefix + 'animation'] = pseudo.animation.replace(/\bpaused\s*/g, '')
            local[prefix + 'inset'] =
              pseudo.inset === '0px'
                ? '0px'
                : el.clientWidth
                  ? Math.round((parseFloat(pseudo.left) / el.clientWidth) * 100) + '%'
                  : '0px'
            if (pseudo.borderStyle !== 'none') local[prefix + 'border'] = pseudo.border
            if (pseudo.backgroundImage !== 'none')
              local[prefix + 'background-image'] = pseudo.backgroundImage
            if (pseudo.boxShadow !== 'none') local[prefix + 'box-shadow'] = pseudo.boxShadow
          }
        }
        if (el.hasAttribute('data-border')) {
          const after = getComputedStyle(el, '::after')
          if (after.content !== 'none' && after.borderStyle !== 'none') {
            local['border-width'] = after.borderWidth
            local['border-style'] = after.borderStyle
            local['border-color'] = after.borderColor
          }
        }
        // A slight tilt on tall grid cards can push the first or last card
        // past a phone's edge. Keep a consistent angle across the row.
        const tilt = local.transform?.match(/^rotate\((-?[\d.]+)deg\)$/)
        if (
          tilt &&
          !local.animation &&
          window.innerWidth < 600 &&
          el.parentElement &&
          local.position !== 'absolute' &&
          el.querySelector('h1,h2,h3,h4,p') &&
          getComputedStyle(el.parentElement).display === 'grid'
        ) {
          const angle = Number(tilt[1])
          const grid = el.parentElement.getBoundingClientRect()
          if (grid.width > window.innerWidth * 0.85 && Math.abs(angle) > 2 && Math.abs(angle) < 15)
            local.transform = 'rotate(' + Math.sign(angle) * 2 + 'deg)'
        }
        output[id] = local
      }
      return output
    },
    { properties, inherited, viewportHeight },
  )
}

async function initialize(page: Page, tags: string[]) {
  await page.setContent(
    "<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\"><body></body>",
  )
  await page.evaluate(
    ({ tags, keys }) => {
      const defaults: Record<string, Record<string, string>> = {}
      for (const tag of tags) {
        const el = document.createElement(tag)
        if (tag === 'a') el.setAttribute('href', '#')
        document.body.append(el)
        const map = el.computedStyleMap()
        defaults[tag] = Object.fromEntries(keys.map((k) => [k, String(map.get(k))]))
        el.remove()
      }
      ;(window as any).__defaults = defaults
    },
    { tags, keys: [...properties, ...inherited.split(' ')] },
  )
}

export async function layout(
  page: Page,
  doc: Document,
  css: string,
  fonts: Set<string>,
  entrances: Map<import('domhandler').Element, string[]>,
  stacks: Map<string, string>,
) {
  const { $ } = doc
  const nodes = $('body,body *').toArray()
  const depths = new WeakMap<object, number>()
  nodes.forEach((node, i) => {
    const depth = ((node.parent && depths.get(node.parent)) || 0) + 1
    if (depth > 180) throw new ConversionError('Could not generate JSX. The page is nested too deeply.')
    depths.set(node, depth)
    node.attribs['data-snapshot'] = String(i)
  })
  await initialize(page, [...new Set(['div', ...nodes.map((n) => n.tagName)])])
  const settings = await page.evaluate(
    ({ markup, css, bodyClass }) => {
      document.body.className = bodyClass
      document.body.setAttribute('data-snapshot', '0')
      document.body.innerHTML = markup
      const sheet = document.createElement('style')
      sheet.textContent = css
      document.head.append(sheet)

      const fonts: string[] = [],
        animations: string[] = []
      const points = new Set<number>()
      for (const rule of sheet.sheet!.cssRules) {
        if (rule instanceof CSSFontFaceRule) fonts.push(rule.cssText)
        if (
          rule instanceof CSSKeyframesRule &&
          !/--(?:token|framer|extracted)-|framer-|url\(/i.test(rule.cssText)
        )
          animations.push(rule.cssText)
        if (rule instanceof CSSMediaRule) {
          const boundaries = /\b(?:(min|max)-width:|width\s*([<>]=?))\s*([\d.]+)(px|rem|em)\b/g
          for (const m of rule.conditionText.matchAll(boundaries)) {
            const pixels = Number(m[3]) * (m[4] === 'px' ? 1 : 16)
            const width =
              m[1] === 'max' || m[2] === '<=' || m[2] === '>'
                ? Math.floor(pixels) + 1
                : Math.ceil(pixels)
            if (width >= 280 && width <= 2560) points.add(width)
          }
        }
      }
      ;(window as any).__motionVars = [
        ...new Set(Array.from(animations.join('').matchAll(/var\((--[\w-]+)/g), (m) => m[1])),
      ].slice(0, 16)
      const sorted = [...points].sort((a, b) => a - b)
      if (sorted.length > 10) sorted.splice(9, sorted.length - 10)
      return { points: sorted, fonts, animations }
    },
    { markup: $('body').html() || '', css, bodyClass: $('body').attr('class') || '' },
  )
  const widths = [0, ...settings.points]
  // Emit the first visible style as the base utility, then only breakpoint differences.
  const samples: Snapshot[] = []
  for (const width of widths) {
    await page.setViewportSize({
      width: width || (widths[1] ? Math.min(390, widths[1] - 1) : 1440),
      height: viewportHeight,
    })
    samples.push(await inspect(page))
  }
  singleLayout(doc, samples)
  identifySections(doc)
  const remaining = $('body,body *').toArray()
  const borderBox = remaining.every((n) =>
    samples.every((sample) => {
      const style = sample[n.attribs['data-snapshot']]
      return (
        !style ||
        style.display === 'none' ||
        style['box-sizing'] === 'border-box' ||
        /^(?:button|select)$/.test(n.name)
      )
    }),
  )
  const families = new Set<string>()
  const backgrounds: Record<string, string> = {}
  const backgroundNames = new Map<string, string>()
  function imageVariable(_: string, url: string) {
    let key = backgroundNames.get(url)
    if (!key) {
      key = 'image' + (backgroundNames.size + 1)
      backgrounds[key] = url
      backgroundNames.set(url, key)
    }
    return 'var(--fp-' + key + ')'
  }
  // Published Framer HTML often has explicit entrance metadata only in the hero.
  // Group related content once instead of animating every nested text span.
  const excluded = $(
    'header,nav,[data-fp-scroll-words],[data-fp-slideshow],[data-fp-ticker],[data-fp-archive],[data-fp-menu],[data-export-slider],[data-framer-name="Header"],[data-framer-name="Menu Panel"]',
  )
  const blocks =
    /^(?:heading|headline|section (?:title|head|header)|.+ (?:card|head|title|panel|copy|visual)|card|tag item|step|poster|polaroid|testimonial|product|prod|fcard|fnote|fpolaroid|cardbox|call to action|size picker|feature|faq item|gallery item|footer column)$/i
  for (const node of remaining) {
    const attrs = node.attribs
    const index = attrs['data-snapshot']
    const classes = new Set<string>()
    const states = samples.map((s) => s[index])
    const visible = states.filter((s) => s && s.display !== 'none')
    const unwrapped = visible.every((s) => !s['flex-wrap'] && s.display === 'flex')
    const allInset = visible.every((s) =>
      ['top', 'right', 'bottom', 'left'].every((k) => s[k] === '0px'),
    )
    for (const state of visible) {
      if (borderBox && state['box-sizing'] === 'border-box') delete state['box-sizing']
      if (allInset) {
        for (const k of ['top', 'right', 'bottom', 'left']) delete state[k]
        state.inset = '0px'
      }
      if (node.name === 'img' && state['aspect-ratio'] === 'auto ' + attrs.width + ' / ' + attrs.height)
        delete state['aspect-ratio']
      if (unwrapped) delete state['align-content']
      if (state.position === 'absolute' || state.position === 'fixed') delete state.flex
    }
    // Keep a proportional line-height when the type scale changes. A single
    // unitless value also follows font-size overrides made in the builder.
    const ratios = visible.map((s) => parseFloat(s['line-height']) / parseFloat(s['font-size']))
    if (ratios.length > 1 && ratios.every((r) => Math.abs(r - ratios[0]) < 0.0001))
      for (const state of visible) state['line-height'] = String(+ratios[0].toFixed(4))
    const keys = new Set(states.flatMap((s) => Object.keys(s || {})))
    if (visible.every((s) => !s.gap || s.gap === '0px')) keys.delete('gap')
    if (
      unwrapped &&
      visible.every((s) => !s['justify-content'] || /^(flex|flow)-start$/.test(s['justify-content']))
    )
      keys.delete('justify-content')
    for (const key of keys) {
      let last: string | undefined
      for (let i = 0; i < states.length; i++) {
        const state = states[i]
        if (!state || (state.display === 'none' && key !== 'display')) continue
        let value = state[key]
        if (!value && last === undefined) continue
        if (!value) value = 'revert'
        if (value === last) continue
        last = value
        if (key === 'font-family')
          for (const family of value.split(',')) families.add(family.trim().replace(/['"]/g, ''))
        if (key.endsWith('background-image') || key.endsWith('mask-image'))
          value = value.replace(/url\(["']?((?:https?:|data:image\/)[^"')]+)["']?\)/gi, imageVariable)
        let token = utility(key, value)
        // Use one shared variable per long font stack across all routes.
        if (key === 'font-family' && value.length > 36 && /^[-a-zA-Z0-9 '",._]+$/.test(value)) {
          if (!stacks.has(value)) {
            const family = value.match(/[a-zA-Z]+/)?.[0].toLowerCase() || 'font'
            stacks.set(value, '--fp-' + family + '-' + (stacks.size + 1))
          }
          token = 'font-(family-name:' + stacks.get(value) + ')'
        }
        if (!token) continue
        const variant =
          i && states.slice(0, i).some((s) => (s && s.display !== 'none') || (key === 'display' && s))
            ? (
                { 640: 'sm:', 768: 'md:', 1024: 'lg:', 1280: 'xl:', 1536: '2xl:' } as Record<
                  number,
                  string
                >
              )[widths[i]] || 'min-[' + widths[i] + 'px]:'
            : ''
        for (const part of token.split(' ')) classes.add(variant + part)
      }
    }
    const name = attrs['data-framer-name'] || ''
    const custom = entrances.get(node)
    const swing = name === 'Tag Item' && visible.some((state) => /^rotate\(/.test(state.transform || ''))
    if (custom && name === 'Pet' && custom.includes('[--fp-y:240px]')) classes.add('fp-retreat')
    const explicit = attrs['data-enter'] || (swing ? 'swing' : '')
    const accent = /^(Tick|Used|Fnote|Fpolaroid)$/i.test(name)
    const observed =
      /^(Regulars|Lead|Wash Deal|Station|Visit Ctas|H2)$/i.test(name) ||
      (name === 'Item' && $(node).parents('[data-framer-name="Poster List"]').length)

    const candidate =
      explicit ||
      observed ||
      accent ||
      blocks.test(name) ||
      /^(?:h[1-4]|figure|blockquote|article)$/.test(node.name) ||
      (node.name === 'p' && $(node).text().trim().length >= 45) ||
      (node.name === 'img' && states.some((s) => s?.['object-fit'] === 'cover'))
    if (
      candidate &&
      !states.some((s) => s?.animation || s?.position === 'fixed' || s?.position === 'sticky') &&
      !$(node).closest(excluded).length &&
      (custom || accent || !$(node).parents('[data-fp-reveal]').length) &&
      (explicit || !$(node).find('[data-enter]').length)
    ) {
      attrs['data-fp-reveal'] =
        custom || accent ? 'custom' : swing ? 'swing' : explicit === 'pop' ? 'pop' : 'rise'
      if (custom) for (const token of custom) classes.add(token)
      else if (accent) {
        classes.add('[--fp-wait:var(--fp-delay,0ms)]')
        if (/^F/i.test(name)) {
          classes.add('[--fp-y:-18px]')
          classes.add('[--fp-scale:1.04]')
        } else classes.add('[--fp-scale:.4]')
      }
    }
    for (const extra of effects(attrs)) classes.add(extra)
    // Framer also serializes component properties as unrecognized div
    // attributes. They aren't CSS and make otherwise identical cards differ.
    if (node.tagName === 'div')
      for (const attr of Object.keys(attrs)) {
        if (
          /^(?:name|width|height|borderRadius|(?:top|bottom)(?:left|right)radius)$/i.test(attr) ||
          (/^[a-z][a-z0-9]{8}$/.test(attr) && /\d/.test(attr))
        )
          delete attrs[attr]
      }
    for (const name of Object.keys(attrs)) {
      if (attrs[name]?.includes('var(--') && ['stroke', 'fill', 'stop-color'].includes(name))
        delete attrs[name]
      if (
        /^(class|style|data-snapshot|data-enter|data-delay|data-code-component-plugin-id|data-layout-template|data-styles-preset|data-highlight|data-border)$|^data-framer-/.test(
          name,
        )
      )
        delete attrs[name]
    }
    if (classes.size) attrs.class = [...classes].join(' ')
  }
  for (const font of settings.fonts) {
    const family = font
      .match(/font-family:\s*([^;]+)/)?.[1]
      .replace(/['"]/g, '')
      .trim()
    if (family && families.has(family) && !font.includes('var(')) fonts.add(font)
  }
  return {
    backgrounds,
    bodyClass: nodes[0].attribs.class || '',
    keyframes: [...new Set(settings.animations)].map((rule) => rule.replaceAll('<', '\\3c ')),
    css:
      motionCSS +
      ($('.fp-retreat').length ? retreatCSS : '') +
      ($('[data-fp-reveal=custom]').length ? entranceCSS : '') +
      ($('[data-fp-reveal=swing]').length ? swingCSS : '') +
      (borderBox ? ':where(body, body *){box-sizing:border-box}' : ''),
  }
}
