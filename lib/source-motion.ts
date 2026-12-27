import ts from 'typescript'
import type { CheerioAPI } from 'cheerio'
import type { Reader } from './network'

const property = (node: ts.ObjectLiteralExpression, name: string) =>
  node.properties.find(
    (p): p is ts.PropertyAssignment =>
      ts.isPropertyAssignment(p) && p.name.getText().replace(/^['"]|['"]$/g, '') === name,
  )?.initializer
const literal = (node?: ts.Node): string => (node && ts.isStringLiteralLike(node) ? node.text : '')
const numeric = (node: ts.Node | undefined, fallback: number) =>
  node && ts.isNumericLiteral(node) ? Number(node.text) : fallback
const cache = new WeakMap<Reader, Map<string, Promise<string>>>()

// Inspect literal configuration only. Published scripts are never executed.
export function motionMetadata(source: string) {
  const tree = ts.createSourceFile('source.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const slides: {
    images: { src: string; alt: string }[]
    interval: number
    fade: number
    autoplay: boolean
  }[] = []
  let navColor = ''
  function walk(node: ts.Node) {
    if (ts.isObjectLiteralExpression(node)) {
      const list = property(node, 'slides')
      if (list && ts.isArrayLiteralExpression(list)) {
        const images: { src: string; alt: string }[] = []
        for (const item of list.elements) {
          const image = ts.isObjectLiteralExpression(item) && property(item, 'image')
          if (!image) continue
          const data = ts.isCallExpression(image) ? image.arguments[0] : image
          const src = data && ts.isObjectLiteralExpression(data) ? literal(property(data, 'src')) : ''
          if (/^https:\/\//.test(src))
            images.push({ src, alt: ts.isCallExpression(image) ? literal(image.arguments[1]) : '' })
        }
        const animation = property(node, 'animation')
        const setting = animation && ts.isObjectLiteralExpression(animation) ? animation : undefined
        if (images.length > 1 && images.length <= 30)
          slides.push({
            images,
            interval: Math.min(60, Math.max(1, numeric(setting && property(setting, 'interval'), 5))),
            fade: Math.min(5, Math.max(0, numeric(setting && property(setting, 'fade'), 1))),
            autoplay: !setting || property(setting, 'autoplay')?.kind !== ts.SyntaxKind.FalseKeyword,
          })
      }
    }
    if (
      ts.isCallExpression(node) &&
      node.arguments.length > 1 &&
      /\.nav$/.test(node.arguments[0].getText())
    ) {
      const props = node.arguments[1]
      const variants = ts.isObjectLiteralExpression(props) && property(props, 'variants')
      if (variants && ts.isObjectLiteralExpression(variants)) {
        for (const p of variants.properties) {
          if (ts.isPropertyAssignment(p) && ts.isObjectLiteralExpression(p.initializer)) {
            const color = literal(property(p.initializer, 'backgroundColor'))
            if (color && color !== 'transparent' && !color.endsWith(', 0)')) navColor ||= color
          }
        }
      }
    }
    ts.forEachChild(node, walk)
  }
  walk(tree)
  return { slides, navColor }
}

export async function restoreMotion($: CheerioAPI, url: URL, read: Reader, warnings: Set<string>) {
  const slideshow = $('[aria-roledescription="carousel"]').filter(
    (_, el) => $(el).find('button[aria-label^="Show photo"]').length > 0,
  )
  const nav = $('[data-framer-name="Nav"] nav')
  if (slideshow.length || nav.length) {
    let files = cache.get(read)
    if (!files) cache.set(read, (files = new Map()))
    const sources = [
      ...new Set(
        $('script[src],link[rel="modulepreload"]')
          .toArray()
          .map((n) => n.attribs.src || n.attribs.href),
      ),
    ]
      .filter((s) => /(?:script_main\.|\/[\w-]{35,}\.)/.test(s))
      .slice(0, 3)
    for (const path of sources) {
      try {
        const href = new URL(path, url).href
        let pending = files.get(href)
        if (!pending)
          files.set(
            href,
            (pending = read(new URL(href), 'script').then((s) =>
              s.text.length <= 2_000_000 ? s.text : '',
            )),
          )
        const metadata = motionMetadata(await pending)
        for (const group of metadata.slides) {
          slideshow.each((_, el) => {
            const root = $(el),
              first = root.find('img').first()
            if (first.attr('src') !== group.images[0].src || root.is('[data-fp-slideshow]')) return
            root.attr({
              'data-fp-slideshow': String(group.autoplay ? group.interval * 1000 : 0),
              'data-fp-fade': String(group.fade * 1000),
            })
            const layer = first.parent().attr('data-fp-slide', '0')
            let last = layer
            group.images.slice(1).forEach((image, i) => {
              const clone = layer.clone().attr('data-fp-slide', String(i + 1))
              clone.find('img').attr({ src: image.src, alt: image.alt }).removeAttr('srcset')
              last.after(clone)
              last = clone
            })
            root.find('button[aria-label^="Show photo"]').each((i, button) => {
              $(button).attr('data-fp-photo', String(i))
            })
          })
        }
        if (metadata.navColor) {
          let color = metadata.navColor
          const token = color.match(/^var\((--[\w-]+)\)$/)?.[1]
          if (token)
            color =
              $('style')
                .text()
                .match(new RegExp(token + ':\\s*([^;}]+)'))?.[1]
                ?.trim() || ''
          if (/^(?:#[\da-f]{3,8}|rgba?\([\d.,%\s]+\)|hsla?\([\d.,%\s]+\))$/i.test(color))
            nav.attr('data-fp-scroll-color', color)
        }
      } catch {
        warnings.add(
          'Some published animation settings could not be read; their visible content is retained.',
        )
      }
    }
    if (slideshow.not('[data-fp-slideshow]').length)
      warnings.add(
        'A custom slideshow exposes only its first image. Its remaining slides could not be recovered.',
      )
  }
  $('[data-framer-name="Before After Slider"]').each((_, el) => {
    const root = $(el).children('div').first()
    const layer = root.children('[style*="clip-path"]').first()
    const handle = root.find('[tabindex="0"]').first()
    if (!layer.length || !handle.length) return
    root.attr('data-fp-compare', '')
    layer.attr('data-fp-compare-layer', '')
    handle.parent().attr('data-fp-compare-position', '')
    handle.attr({
      'data-fp-compare-handle': '',
      role: 'slider',
      'aria-label': 'Before and after comparison',
      'aria-valuemin': '0',
      'aria-valuemax': '100',
      'aria-valuenow': '50',
    })
  })
  $('[data-framer-name="Statement Group"] h2').each((_, el) => {
    const words = $(el)
      .find('span[style*="opacity"]')
      .filter((_, span) => {
        const alpha = Number(span.attribs.style.match(/opacity:\s*([\d.]+)/)?.[1])
        return alpha > 0 && alpha < 1 && !!$(span).text().trim()
      })
    if (words.length < 3) return
    $(el).attr('data-fp-scroll-words', '')
    words.each((_, word) => {
      $(word).attr('data-fp-word', word.attribs.style.match(/opacity:\s*([\d.]+)/)![1])
    })
  })
  $('ul')
    .has('> li.ticker-item')
    .each((_, el) => {
      const root = $(el)
      root
        .attr('data-fp-ticker', '')
        .attr(
          'style',
          (root.attr('style') || '')
            .replace(/opacity:[^;]+/g, 'opacity:1')
            .replace(/transform:[^;]+/g, 'transform:none'),
        )
    })
  if ($('[aria-label="Image archive"]').length)
    warnings.add(
      'The curved archive uses a local scroll approximation of the original custom component.',
    )
  $('[aria-label="Image archive"]').each((_, el) => {
    $(el).attr('data-fp-archive', '').parent().attr('data-fp-archive-track', '')
  })
  if ($('[data-framer-name="Client Selector"]').length)
    warnings.add(
      'Custom testimonial selectors expose only their initial review in the published HTML. Additional review variants need their original component data.',
    )
  if ($('[data-framer-name="Tab Bar"]').length)
    warnings.add(
      'Custom tab variants absent from the published HTML need their original component data.',
    )
  // Keep one navigation tree: its existing links become the narrow-screen menu.
  if ($('[data-framer-name="Menu Toggle"]').length)
    nav.each((_, el) => {
      const root = $(el),
        links = root.find('[data-framer-name="Links"]').first()
      if (!links.length || root.find('[data-fp-toggle]').length) return
      root.attr('data-fp-menu', '')
      links.attr('data-fp-nav-links', '')
      root.append(
        '<button type="button" data-fp-nav-toggle="" data-fp-toggle="" aria-label="Toggle navigation" aria-expanded="false" style="position:absolute;top:16px;right:16px">Menu</button>',
      )
    })
  // Framer omits closed component variants from SSR. Report that boundary.
  $('[data-framer-name="FAQ"]').each((_, el) => {
    if ($(el).find('[data-framer-name="Closed"]').length)
      warnings.add(
        'Some closed FAQ answers are absent from the published HTML. Add their content to enable those answers.',
      )
  })
}
