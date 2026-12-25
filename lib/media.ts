import { isTag } from 'domhandler'
import { load } from 'cheerio'
import { readAsset, ConversionError } from './network'
import type { Progress, Project } from './types'

const formats = new Map(
  Object.entries({
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'image/webp': 'webp',
    'image/svg+xml': 'svg',
    'font/woff2': 'woff2',
    'font/woff': 'woff',
    'font/ttf': 'ttf',
    'font/otf': 'otf',
    'application/font-woff': 'woff',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'audio/mpeg': 'mp3',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
    'text/vtt': 'vtt',
  }),
)

// Public SVGs can be opened independently. Retain static graphics and local
// fragment references only, never executable elements or external documents.
export function staticSVG(input: Buffer) {
  const $ = load(input.toString('utf8'), { xml: true })
  const root = $.root().children().first()
  if (!root.is('svg')) throw new Error('Invalid vector')
  const tags = new Set(
    'svg g path defs pattern use mask clipPath symbol line circle ellipse rect polygon polyline linearGradient radialGradient stop filter feBlend feColorMatrix feComposite feFlood feGaussianBlur feOffset feMerge feMergeNode feDropShadow feTurbulence feDisplacementMap feMorphology title desc text tspan image'.split(
      ' ',
    ),
  )
  for (const node of root.find('*').addBack().toArray()) {
    if (!isTag(node)) continue
    if (!tags.has(node.name)) {
      $(node).remove()
      continue
    }
    for (const [key, value] of Object.entries(node.attribs)) {
      if (
        /^on|^xml:base$|^xmlns:/i.test(key) ||
        (/href$/i.test(key) && !/^#[\w.-]+$|^data:image\/(?:png|jpeg|webp);base64,/i.test(value)) ||
        /javascript:|@import|url\(\s*(?!['"]?#)|expression\(|\\/i.test(value)
      )
        delete node.attribs[key]
    }
  }
  root.attr('xmlns', 'http://www.w3.org/2000/svg')
  root.attr('xmlns:xlink', 'http://www.w3.org/1999/xlink')
  return Buffer.from($.xml(root))
}

export async function bundleMedia(
  project: Project,
  signal: AbortSignal,
  progress: Progress,
  read = readAsset,
) {
  let remaining = 64 * 1024 * 1024
  const account = (size: number) => {
    remaining -= size
    if (remaining < 0) throw new ConversionError('Media budget exhausted.')
  }
  const queue = [...project.assets]
  const paths = new Map<string, string>()
  const missing: string[] = []
  let count = 0
  async function worker() {
    while (queue.length) {
      const overLimit = project.assets.length - queue.length >= 400
      const item = queue.shift()!
      const old = item.path
      try {
        if (remaining <= 0 || overLimit) throw new ConversionError('Media limit reached.')
        const result = await read(item.url, signal, account)
        // A few font CDNs serve WOFF2 as generic binary data. Verify both
        // the header and declared length before assigning a font MIME type.
        const type =
          project.format === 'template' &&
          result.type === 'application/octet-stream' &&
          result.bytes.length >= 48 &&
          result.bytes.toString('ascii', 0, 4) === 'wOF2' &&
          result.bytes.readUInt32BE(8) === result.bytes.length
            ? 'font/woff2'
            : result.type
        const ext = formats.get(type)
        if (!ext || !result.bytes.length) throw new ConversionError('Unsupported media.')
        const bytes = ext === 'svg' ? staticSVG(result.bytes) : result.bytes
        item.path = old.replace(/\.\w+$/, '.' + ext)
        item.url = 'data:' + type + ';base64,' + bytes.toString('base64')
      } catch {
        if (signal.aborted)
          throw new ConversionError('Conversion timed out. Try exporting a smaller site.')
        item.path = old.replace(/\.\w+$/, '.svg')
        item.url =
          'data:image/svg+xml;base64,' +
          Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>').toString(
            'base64',
          )
        missing.push(item.path)
      }
      paths.set(old, item.path)
      progress('Saving local assets · ' + ++count + '/' + project.assets.length)
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  // A CDN may serve JPEG bytes for a .webp URL. Keep the names in every
  // source file and the preview consistent with the actual downloaded format.
  const rename = (text: string) =>
    text.replace(/\/assets(?:\/[a-z0-9-]+){0,2}\/media-\d+\.\w+/g, (path) => paths.get(path) ?? path)
  for (const key of Object.keys(project.files)) project.files[key] = rename(project.files[key])
  if (project.previewCSS) project.previewCSS = rename(project.previewCSS)
  for (const page of project.pages) {
    page.body = rename(page.body)
    page.inlineCSS = rename(page.inlineCSS)
  }
  if (missing.length) {
    project.warnings.unshift(
      missing.length +
        ' unavailable assets were replaced by local placeholders.' +
        (project.format === 'template' ? ' ' + missing.join(', ') : ' See README.md.'),
    )
    if (project.format === 'template') return
    project.files['README.md'] +=
      '\n## Replace these unavailable assets\n\n' + missing.sort().join('\n') + '\n'
  }
}
