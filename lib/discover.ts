import { load, type CheerioAPI } from 'cheerio'
import { ConversionError, isTemplate, publicURL, type Reader, type Source } from './network'
import { MAX_PAGES, type Options, type Progress } from './types'

export type Document = { url: URL; $: CheerioAPI }
export const routeKey = (url: URL) => url.pathname.replace(/\/+$/, '') || '/'

function parse({ url, text }: Source): Document {
  const $ = load(text)
  if (
    !$(
      'meta[name="generator"][content*="Framer" i], [data-framer-hydrate-v2], [data-framer-css-ssr], [data-framer-name], [data-framer-component-type], style[data-framer-css-ssr-minified]',
    ).length
  )
    throw new ConversionError(
      'This page doesn’t look like a published Framer site. Try a .framer.website URL or a connected custom domain.',
    )
  if (!$('body').children().not('script, style, link, noscript').length)
    throw new ConversionError('This page has no published HTML to export.')
  return { url, $ }
}

export async function discover(
  options: Options,
  read: Reader,
  progress: Progress,
  warnings: Set<string>,
) {
  progress('Checking the published page…')
  const submitted = publicURL(options.url)
  if (submitted.hostname.endsWith('.framer.websitev')) {
    submitted.hostname = submitted.hostname.slice(0, -1)
    warnings.add('Corrected .framer.websitev to .framer.website in the submitted URL.')
  }
  let source = await read(submitted, 'html')
  if (isTemplate(source.url)) {
    progress('Finding the public template preview…')
    const listing = load(source.text)
    const link = listing('a[href]')
      .filter((_, a) => /^(?:show |live )?preview$/i.test(listing(a).text().trim()))
      .first()
      .attr('href')
    if (!link)
      throw new ConversionError(
        'No public preview was found. Open the template preview and paste its published URL.',
      )
    source = await read(publicURL(new URL(link, source.url).href), 'html')
  }
  const entry = parse(source)
  if (options.scope === 'page') return [entry]

  progress('Finding linked pages and reading the sitemap…')
  const home = entry.url.origin
  const queue = new Map<string, URL>([[routeKey(entry.url), entry.url]])
  const pages = new Map<string, Document>([[routeKey(entry.url), entry]])
  function add(href: string, base: URL) {
    if (!href || href.startsWith('#')) return
    try {
      const url = new URL(href, base)
      if (
        url.origin !== home ||
        url.username ||
        url.password ||
        /\.[a-z0-9]{1,6}$/i.test(url.pathname.replace(/\.html?$/i, '')) ||
        /^\/(?:api|_next|cdn-cgi)\//i.test(url.pathname)
      )
        return
      url.search = ''
      url.hash = ''
      if (queue.size <= MAX_PAGES && !queue.has(routeKey(url))) queue.set(routeKey(url), url)
    } catch {
      /* Invalid links are left out of discovery. */
    }
  }
  function links({ url, $ }: Document) {
    $('a[href]').each((_, element) => add($(element).attr('href')!, url))
  }
  add('/', entry.url)
  links(entry)
  try {
    const sitemap = await read(new URL('/sitemap.xml', home), 'sitemap')
    const $ = load(sitemap.text, { xml: true })
    $('url > loc').each((_, element) => add($(element).text().trim(), sitemap.url))
  } catch {
    /* A sitemap is optional. */
  }

  let attempted = 1,
    skipped = 0
  while (attempted < Math.min(queue.size, MAX_PAGES)) {
    const batch = [...queue.values()].slice(attempted, Math.min(attempted + 4, MAX_PAGES))
    progress(
      'Reading pages ' +
        (attempted + 1) +
        '–' +
        (attempted + batch.length) +
        ' of ' +
        Math.min(queue.size, MAX_PAGES) +
        '…',
    )
    const results = await Promise.all(
      batch.map(async (url) => {
        try {
          const source = await read(url, 'html')
          if (source.url.origin === home) return parse(source)
        } catch {
          /* One failed link must not discard other pages. */
        }
      }),
    )
    attempted += batch.length
    for (const doc of results) {
      if (!doc) {
        skipped++
        continue
      }
      links(doc)
      pages.set(routeKey(doc.url), doc)
    }
  }
  if (queue.size > MAX_PAGES)
    warnings.add('Exported up to ' + MAX_PAGES + ' pages. Additional local routes may need to be added.')
  if (skipped)
    warnings.add(
      skipped +
        ' linked page(s) could not be read. Check the corresponding local links before publishing.',
    )
  return [...pages.values()]
}
