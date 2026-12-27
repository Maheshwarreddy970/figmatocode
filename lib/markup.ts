import { restoreMotion } from './source-motion'
import { readEntrances } from './entrances'
import type { Bindings } from './content'
import { isTag, isText, type AnyNode, type Element } from 'domhandler'
import { find, html, svg, hastToReact } from 'property-information'
import postcss from 'postcss'
import type { Document } from './discover'
import { routeKey } from './discover'
import type { Reader } from './network'

const safeTags = new Set(
  'a abbr address article aside audio b bdi bdo blockquote br button canvas caption cite code col colgroup data datalist dd del details dfn dialog div dl dt em fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr i img input ins kbd label legend li main map mark menu meter nav ol optgroup option output p picture pre progress q rp rt ruby s samp section select small source span strong sub summary sup table tbody td textarea tfoot th thead time tr track u ul var video wbr svg g defs path circle rect ellipse line polyline polygon text tspan textPath clipPath mask pattern marker filter feBlend feColorMatrix feComposite feFlood feGaussianBlur feOffset feMerge feMergeNode feDropShadow feTurbulence feDisplacementMap feImage feMorphology linearGradient radialGradient stop symbol use image title desc'.split(
    ' ',
  ),
)
const voidTags = new Set('br col hr img input source track wbr'.split(' '))
const urlAttrs = new Set(['src', 'href', 'poster', 'xlink:href', 'cite', 'background'])
const discarded =
  /^(?:on.*|action|formaction|srcdoc|ping|nonce|is|dangerouslysetinnerhtml|children|ref|key|data-framer-hydrate.*|data-framer-ssr.*|data-framer-page-optimized-at|data-framer-original-sizes|data-framer-appear-id)$/i

export function routePath(path: string) {
  const segments = path
    .split('/')
    .filter(Boolean)
    .map((value) => value.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 90))
  if (
    segments[0] &&
    /^(?:api|styles|assets|_.*|index|404|500|public|con|nul|aux|prn)$/i.test(segments[0])
  )
    segments[0] = 'page-' + segments[0]
  return segments.join('/').slice(0, 210).replace(/\/$/, '')
}

export function link(value: string, base: URL, routes: Map<string, string>, route: string) {
  try {
    if (value.startsWith('#')) return value
    const url = new URL(value, base)
    const target = routes.get(routeKey(url))
    if (url.origin === base.origin && target !== undefined) {
      if (route === target && url.hash && !url.search) return url.hash
      return '/' + target + (target ? '/' : '') + url.search + url.hash
    }
    if (url.origin === base.origin) return url.pathname + url.search + url.hash
    if (['mailto:', 'tel:', 'http:', 'https:'].includes(url.protocol)) return url.href
  } catch {}
  return '#'
}

export async function prepare(doc: Document, read: Reader, warnings: Set<string>) {
  const { url, $ } = doc
  await restoreMotion($, url, read, warnings)
  const entrances = readEntrances($)
  function resource(value: string, base: URL = url) {
    if (value.startsWith('#') || /^data:(?:image|font)\//i.test(value)) return value
    if (!value.trim()) return ''
    try {
      const remote = new URL(value, base)
      if (!/^https?:$/.test(remote.protocol) || remote.username || remote.password) return ''
      return remote.href
    } catch {
      return ''
    }
  }
  function css(value: string, base: URL) {
    return value.replace(
      /url\(\s*(['"]?)([^'"()]+?)\1\s*\)/gi,
      (_, quote, src) => 'url("' + resource(src, base).replaceAll('"', '%22') + '")',
    )
  }
  const title = $('title').first().text().trim() || url.hostname.split('.')[0]
  const description = $('meta[name="description"]').attr('content') || ''
  const headLinks = $('head link[rel="canonical"][href],head link[rel="alternate"][hreflang][href]')
    .toArray()
    .map((n) => ({
      rel: n.attribs.rel === 'canonical' ? 'canonical' : 'alternate',
      lang: n.attribs.hreflang || '',
      href: n.attribs.href,
    }))
  const lang = $('html').attr('lang') || 'en'

  const sheets: string[] = []

  let sheetCount = 0
  for (const node of $('style,link[rel="stylesheet"]').toArray()) {
    if (node.tagName === 'style') sheets.push(css($(node).text(), url))
    else {
      const href = resource($(node).attr('href') || '')
      if (!href.startsWith('http')) continue
      try {
        if (++sheetCount > 4) throw new Error()
        const source = await read(new URL(href), 'css')
        sheets.push(css(source.text, source.url))
      } catch {
        warnings.add('One or more external stylesheets could not be loaded.')
      }
    }
  }
  $(
    'script,style,iframe,object,embed,base,link,meta,noscript,template,input[type="hidden"],#__framer-badge-container,[data-framer-badge],foreignObject',
  ).remove()
  if ($('form').length)
    warnings.add('Forms are visual only. Connect a submission handler before publishing.')
  // A full-resolution img src is the single editable source. A stale srcset
  // would override changes made to it in the shared JSON.
  $('img[src]').removeAttr('srcset').removeAttr('sizes')
  const icons = new WeakSet<import('domhandler').Element>()
  for (const el of $('img').toArray()) {
    const attrs = el.attribs
    const names = [
      attrs['data-framer-name'],
      attrs.alt,
      attrs.role,
      ...$(el)
        .parents()
        .slice(0, 3)
        .toArray()
        .map((n) => n.attribs['data-framer-name']),
    ]
    if (
      names.some(
        (n) => n && /(?:^|[ _-])(?:icon|logo|badge|decorative|decoration)(?:$|[ _-])/i.test(n),
      ) ||
      (Number(attrs.width) > 0 && Number(attrs.width) <= 48 && !attrs.alt)
    )
      icons.add(el)
  }
  let slider = false

  $('[data-framer-name="Menu Panel"]').each((_, panel) => {
    const root = $(panel).parent()
    const button = root.find('[data-framer-name="Menu Button"]').first()
    if (!button.length) return
    slider = true
    root.attr('data-fp-menu', '')
    button.attr({ 'data-fp-toggle': '', role: 'button', 'aria-expanded': 'false', tabindex: '0' })
  })
  // The Framer carousel hides all slides until hydration and duplicates its
  // children to wrap at both ends. Keep one set and supply small local controls.
  $('section').each((_, section) => {
    const root = $(section)
    if (!root.find('> fieldset button[aria-label="Next"]').length) return
    const track = root.find('> div > ul').first()
    const slides = track.children('li[aria-hidden="false"]')
    if (!slides.length) return
    slider = true
    root.attr('data-export-slider', '')
    root.find('> fieldset button[aria-label="Next"]').attr('data-fp-step', '1')
    root.find('> fieldset button[aria-label="Previous"]').attr('data-fp-step', '-1')
    track.attr('data-export-track', '')
    track.children('li[aria-hidden="true"]').remove()
    slides.find('[style*="visibility:hidden"]').each((_, node) => {
      node.attribs.style = node.attribs.style.replace(/visibility:hidden/g, 'visibility:visible')
    })
    slides.each((i, node) => {
      $(node).attr('aria-hidden', String(i !== 0))
    })
  })

  $('body,body *')
    .contents()
    .filter((_, node) => node.type === 'comment')
    .remove()
  const nodes = $('body *').toArray()
  if (nodes.length > 45000) throw new Error('Too many elements')
  for (const node of nodes) {
    if (!safeTags.has(node.tagName)) {
      $(node).remove()
      continue
    }
    const attrs = node.attribs
    const appear = 'data-framer-appear-id' in attrs
    delete attrs['data-fp-bind']
    delete attrs['data-fp-reveal']
    delete attrs['data-fp-shown']
    if (appear) attrs['data-enter'] = 'rise'
    if (node.tagName === 'form') {
      attrs.method = 'dialog'
      delete attrs.target
    }
    for (const [name, value] of Object.entries(attrs)) {
      if (discarded.test(name) || !(/^[A-Za-z][A-Za-z0-9_-]*$/.test(name) || name === 'xlink:href')) {
        delete attrs[name]
        continue
      }
      if (name === 'style') {
        attrs.style = css(value, url)
        if (
          appear ||
          /opacity:\s*0?\.001(?:;|$)/.test(value) ||
          (/opacity:\s*0(?:;|$)/.test(value) &&
            /will-change:|transform:\s*(?:translate[XY(]|scale|perspective)/i.test(value))
        ) {
          attrs['data-enter'] = value.includes('scale(0)') ? 'pop' : 'rise'
          try {
            const rule = postcss.parse('a{' + attrs.style + '}').first
            if (rule?.type === 'rule') {
              rule.walkDecls((decl) => {
                if (decl.prop === 'transform') {
                  const center = decl.value.match(/translate(?:X|Y)?\([^)]*%[^)]*\)/g)
                  if (center) {
                    decl.value = center.join(' ')
                    return
                  }
                }
                if (
                  ['opacity', 'transform', 'filter', '-webkit-filter', 'will-change'].includes(decl.prop)
                )
                  decl.remove()
              })
              attrs.style = rule.nodes.map((node) => node.toString()).join(';')
            }
          } catch {
            delete attrs.style
          }
        }
      } else if (name === 'srcset') {
        if (value.includes('data:')) {
          delete attrs[name]
          continue
        }
        attrs[name] = value
          .split(',')
          .map((part) => {
            const [src, descriptor] = part.trim().split(/\s+/)
            const target = resource(src)
            return target ? [target, descriptor].filter(Boolean).join(' ') : ''
          })
          .filter(Boolean)
          .join(', ')
      } else if (urlAttrs.has(name) && !(node.tagName === 'a' && name === 'href')) {
        const target = resource(value)
        if (target) attrs[name] = target
        else delete attrs[name]
      }
    }
    if (node.tagName === 'a' && attrs.target === '_blank') attrs.rel = 'noopener noreferrer'
    if (node.tagName === 'img') attrs.alt ??= ''
  }
  return { entrances, title, description, lang, slider, icons, headLinks, css: sheets.join('\n\n') }
}

export function relink(doc: Document, routes: Map<string, string>, route: string) {
  const { $, url } = doc
  const ids = new Set(
    $('body [id]')
      .toArray()
      .map((node) => node.attribs.id),
  )
  $('a[href]').each((_, node) => {
    const original = node.attribs.href
    const href = link(original, url, routes, route)
    // Some published jump links point back to the current page until Framer
    // hydrates. Only repair a placeholder when its label names an existing ID.
    const jump = $(node)
      .text()
      .trim()
      .match(/^(?:see|view|go to|jump to)\s+([\w -]+)$/i)
    const id = jump?.[1].toLowerCase().replace(/\s+/g, '-')
    const self = '/' + (route ? route + '/' : '')
    node.attribs.href = id && ids.has(id) && href === self ? '#' + id : href
  })
}

// A builder compiles against React's DOM types. Discard editor-only attributes
// and emit numbers for props such as tabIndex, rows and aria-valuenow.
const templateAttributes = new Set(
  'id class dir lang role hidden title tabindex draggable inputmode contenteditable spellcheck href rel target download src alt width height srcset sizes loading decoding fetchpriority crossorigin poster autoplay controls loop muted playsinline preload type accept name value checked disabled readonly required multiple autocomplete placeholder pattern min max step rows cols colspan rowspan minlength maxlength for form method novalidate selected datetime open start reversed cite scope'.split(
    ' ',
  ),
)
function jsxAttribute(
  tag: string,
  key: string,
  value: string,
  isSvg: boolean,
  path?: string,
  typed = false,
) {
  if (typed && !isSvg && !/^(data|aria)-/.test(key)) {
    if (!templateAttributes.has(key)) return ''
    if ((key === 'width' || key === 'height') && !/^(img|video|canvas|input|source)$/.test(tag))
      return ''
    if (key === 'name' && !/^(input|textarea|button|select|form|fieldset|output)$/.test(tag)) return ''
  }
  if (typed && isSvg && key === 'focusable' && !['true', 'false', 'auto'].includes(value)) return ''
  const info = find(isSvg ? svg : html, key)
  let name = /^(?:data|aria)-/.test(key) ? key : hastToReact[info.property] || info.property
  if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(name) || discarded.test(name)) return ''
  if (key === 'value' && ['input', 'textarea', 'select'].includes(tag)) name = 'defaultValue'
  if (key === 'checked') name = 'defaultChecked'
  if (
    typed &&
    !path &&
    /^(tabIndex|rows|cols|colSpan|rowSpan|minLength|maxLength|start|aria-(valuemin|valuemax|valuenow|posinset|setsize|level|colcount|colindex|colspan|rowcount|rowindex|rowspan))$/.test(
      name,
    )
  ) {
    return Number.isFinite(Number(value)) ? ' ' + name + '={' + Number(value) + '}' : ''
  }
  if (!path && (info.boolean || (info.overloadedBoolean && !value))) return ' ' + name
  if (path) {
    return ' ' + name + '={' + path + '}'
  }
  if (!/["&<>\n\r]/.test(value)) return ' ' + name + '="' + value + '"'
  return ' ' + name + '={' + JSON.stringify(value) + '}'
}

// Only validated element/attribute names enter JSX. Every user-controlled
// value is serialized as data, including quotes, braces and template syntax.
type RenderOptions = {
  props?: WeakMap<AnyNode, Record<string, string>>
  lists?: WeakMap<Element, string>
  common?: WeakMap<Element, string>
  row?: Element
  guards?: WeakMap<Element, string>
  section?: Element
}
export function jsx(
  nodes: AnyNode[],
  bindings: Bindings,
  options: RenderOptions = {},
  depth = 3,
  parentSVG = false,
): string {
  if (depth > 180) throw new Error('Nested markup is too deep for JSX')
  return nodes
    .filter((node) => options.props || depth !== 3 || !isText(node) || node.data.trim())
    .map((node) => {
      const props = options.props?.get(node)
      const fields = props ? { ...bindings.get(node), ...props } : bindings.get(node)
      if (isText(node) && fields?.text) return '{' + fields.text + '}'
      if (isText(node)) return node.data ? '{' + JSON.stringify(node.data) + '}' : ''
      if (!isTag(node) || !safeTags.has(node.name)) return ''
      const list = options.lists?.get(node)
      if (list !== undefined) return list.replaceAll('\n', '\n' + '  '.repeat(depth))
      const common = options.common?.get(node)
      if (common) return '<Decor.' + common + ' />'
      const isSvg = parentSVG || node.name === 'svg'
      const tag = node.name
      const attrs = Object.entries(node.attribs)
        .map(([k, v]) =>
          jsxAttribute(
            tag,
            k,
            v,
            isSvg,
            fields && Object.hasOwn(fields, k) ? fields[k] : undefined,
            !!options.guards,
          ),
        )
        .join('')
      const open =
        '<' +
        tag +
        (node === options.row ? ' key={index}' : '') +
        (options.section === node
          ? ' key={id} id={id} style={{ backgroundColor: f["background-color"] || undefined }}'
          : '') +
        (depth === 3 &&
        !options.guards &&
        !options.props &&
        node === nodes.find((n) => isTag(n) && !options.common?.has(n))
          ? ' ref={startMotion}'
          : '') +
        attrs
      const guard = options.guards?.get(node)
      const wrap = (body: string) =>
        guard && options.row === node
          ? guard + ' && (' + body + ')'
          : guard
            ? '{' + guard + ' && (' + body + ')}'
            : body
      if (voidTags.has(tag) || !node.children.length) return wrap(open + ' />')
      const nested = node.children.some(isTag)
      const indent = '  '.repeat(depth)
      let children = jsx(node.children, bindings, options, depth + 1, isSvg)
      const inline = nested && node.children.every((n) => isText(n) || (isTag(n) && n.name === 'br'))
      if (inline) children = children.split('\n' + indent + '  ').join('')
      const multiline =
        nested && !inline && (children.includes('\n') || open.length + children.length > 150)
      return wrap(
        open +
          '>' +
          (multiline ? '\n' + indent + '  ' : '') +
          children +
          (multiline ? '\n' + indent : '') +
          '</' +
          tag +
          '>',
      )
    })
    .filter(Boolean)
    .join('\n' + '  '.repeat(depth))
}
