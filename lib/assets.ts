import type { Document } from './discover'
import type { Asset } from './types'

// Give each resource a stable public path before generating JSX, CSS and JSON.
// The source addresses stay in the converter's download manifest only.
export function assetCatalog() {
  const assets: Asset[] = []
  const paths = new Map<string, string>()
  function local(src: string) {
    if (!/^https?:\/\//i.test(src)) return src
    const url = new URL(src)
    const hash = url.hash
    url.hash = ''
    const key = url.href
    if (!paths.has(key)) {
      const extension =
        url.pathname
          .match(/\.(webp|png|jpg|jpeg|gif|avif|svg|woff2?|ttf|otf|mp4|webm|mp3|ogg|wav|mov|vtt)$/i)?.[1]
          ?.toLowerCase() || 'bin'
      const path = '/assets/media-' + (assets.length + 1) + '.' + extension
      assets.push({ url: key, path })
      paths.set(key, path)
    }
    return paths.get(key)! + hash
  }
  function css(value: string) {
    return value.replace(
      /url\(\s*(["']?)(https?:\/\/[^"'()]+)\1\s*\)/gi,
      (_, quote, src) => 'url("' + local(src) + '")',
    )
  }
  function localize({ $ }: Document) {
    for (const el of $('body *').toArray()) {
      const a = el.attribs
      for (const key of ['src', 'poster', 'background', 'xlink:href', 'href']) {
        if (!a[key] || (el.name === 'a' && key === 'href')) continue
        a[key] = local(a[key])
      }
      if (a.srcset) a.srcset = a.srcset.replace(/https?:\/\/[^\s,]+/gi, local)
    }
  }
  return { assets, local, css, localize }
}
