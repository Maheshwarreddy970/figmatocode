import { setTimeout as delay } from 'node:timers/promises'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'
import { Agent, EnvHttpProxyAgent, fetch } from 'undici'

export class ConversionError extends Error {}

export function isTemplate(url: URL) {
  return (
    /^(?:www\.)?framer\.com$/.test(url.hostname) &&
    /^\/marketplace\/templates\/[a-z0-9_-]+\/?$/i.test(url.pathname)
  )
}

export function publicURL(input: string) {
  const raw = input.trim()
  if (
    !raw ||
    (raw.includes(':') && !/^https?:\/\//i.test(raw)) ||
    raw.length > 2048 ||
    /[\\\s]/.test(raw)
  )
    throw new ConversionError('Enter a valid published Framer URL.')
  let url: URL
  try {
    url = new URL(raw.includes('://') ? raw : 'https://' + raw)
  } catch {
    throw new ConversionError('Enter a valid published Framer URL.')
  }
  const host = url.hostname
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    !host.includes('.') ||
    isIP(host) ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) ||
    /\.(?:localhost|local|internal|test|invalid|onion|home|lan|arpa)$/.test(host)
  ) {
    throw new ConversionError('Use a public website address on HTTP or HTTPS.')
  }
  if (
    /(^|\.)framer\.com$/.test(host) &&
    !isTemplate(url) &&
    /^\/(projects|design|m|marketplace|edit|share)(\/|$)/.test(url.pathname)
  ) {
    throw new ConversionError(
      'This is a Framer workspace or template link. Paste the published site URL visitors see.',
    )
  }
  url.hash = ''
  return url
}

export function isPublicIP(value: string) {
  const ip = ipaddr.process(value)
  return ip.range() === 'unicast' && (ip.kind() === 'ipv4' || ip.match(ipaddr.parse('2000::'), 3))
}

async function checkHost(host: string) {
  const records = await lookup(host, { all: true })
  if (!records.length || records.some(({ address }) => !isPublicIP(address))) {
    throw new ConversionError('Only public websites can be converted.')
  }
  return records
}

// Validate each redirect. Direct connections also validate the actual addresses
// at connect time to stop DNS rebinding. Configured outbound proxies must enforce
// the same public-only destination policy when resolving hostnames themselves.
const direct = new Agent({
  connect: {
    lookup(host, options, callback) {
      checkHost(host).then(
        (records) => {
          const list = options.family ? records.filter((x) => x.family === options.family) : records
          if (!list.length) return callback(new Error('No matching IP address'), '', 0)
          if (options.all) callback(null, list)
          else callback(null, list[0].address, list[0].family)
        },
        (err) => callback(err, '', 0),
      )
    },
  },
  connections: 5,
})
const usesProxy = Boolean(
  process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy,
)
const dispatcher = usesProxy ? new EnvHttpProxyAgent({ connections: 5 }) : direct

export type Source = { url: URL; text: string }
export type Reader = (url: URL, kind: 'html' | 'sitemap' | 'css' | 'script') => Promise<Source>

// A proxy, DNS lookup or socket can fail before any HTTP response arrives.
// Retry the complete GET so every attempt rechecks DNS and all redirect targets.
export async function readWithRetry<T>(
  host: string,
  signal: AbortSignal,
  attempt: () => Promise<T>,
): Promise<T> {
  for (let n = 0; ; n++) {
    if (signal.aborted)
      throw new ConversionError(host + ' took too long to respond. Try again or select Single page.')
    try {
      return await attempt()
    } catch (error) {
      if (error instanceof ConversionError) throw error
      const cause = error instanceof Error ? error.cause : undefined
      if (cause instanceof ConversionError) throw cause
      const code = (cause as NodeJS.ErrnoException)?.code || (error as NodeJS.ErrnoException)?.code || ''
      if (/CERT|TLS|SSL|SELF_SIGNED/.test(code))
        throw new ConversionError(
          'The secure connection to ' +
            host +
            ' failed certificate verification. Check the site’s HTTPS configuration.',
        )
      if (
        n < 2 &&
        !signal.aborted &&
        [
          'EAI_AGAIN',
          'ECONNRESET',
          'ECONNREFUSED',
          'EPIPE',
          'ETIMEDOUT',
          'UND_ERR_SOCKET',
          'UND_ERR_CONNECT_TIMEOUT',
          'ENOTFOUND',
        ].includes(code)
      ) {
        await delay(350 * (n + 1), undefined, { signal }).catch(() => {})
        continue
      }
      if (['EAI_AGAIN', 'ENOTFOUND'].includes(code))
        throw new ConversionError(
          'DNS could not resolve ' +
            host +
            '. Check the domain spelling or try the published framer.website address.',
        )
      if (signal.aborted || code.includes('TIMEOUT') || code === 'ETIMEDOUT')
        throw new ConversionError(host + ' took too long to respond. Try again or select Single page.')
      throw new ConversionError(
        'The converter could not connect to ' +
          host +
          '. Try the published framer.website address or check the server’s outbound network access.',
      )
    }
  }
}

export function reader(signal: AbortSignal): Reader {
  let remaining = 18 * 1024 * 1024
  return async function read(input, kind) {
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(kind === 'html' ? 16000 : 5500)])
    const initial = publicURL(input.href)
    return readWithRetry(initial.hostname, timeout, async () => {
      let url = initial
      for (let i = 0; i <= 4; i++) {
        if (remaining <= 0)
          throw new ConversionError('The site exceeds the 18 MB source limit. Try a single page.')
        if (usesProxy) await checkHost(url.hostname)
        const response = await fetch(url, {
          dispatcher,
          signal: timeout,
          redirect: 'manual',
          headers: {
            accept:
              kind === 'html'
                ? 'text/html,application/xhtml+xml'
                : kind === 'css'
                  ? 'text/css'
                  : kind === 'script'
                    ? 'text/javascript,application/javascript'
                    : 'application/xml,text/xml',
            'user-agent': 'Mozilla/5.0 (compatible; Frameport/1.0; website exporter)',
          },
        })
        const location = response.headers.get('location')
        if (location && [301, 302, 303, 307, 308].includes(response.status)) {
          await response.body?.cancel()
          url = publicURL(new URL(location, url).href)
          continue
        }
        const type = response.headers.get('content-type') || ''
        if (
          !response.ok ||
          !response.body ||
          !(
            kind === 'html'
              ? /text\/html|application\/xhtml/i
              : kind === 'css'
                ? /text\/css/i
                : kind === 'script'
                  ? /(?:java|ecma)script/i
                  : /xml|text\/plain/i
          ).test(type)
        ) {
          await response.body?.cancel()
          throw new ConversionError(
            response.ok
              ? 'The link did not return a website. Paste the published page URL.'
              : 'The website returned HTTP ' +
                  response.status +
                  '. Check that the page is published and publicly accessible.',
          )
        }
        let size = 0
        const chunks: Uint8Array[] = []
        for await (const chunk of response.body) {
          size += chunk.length
          remaining -= chunk.length
          if (size > (kind === 'html' ? 6 : 2) * 1024 * 1024 || remaining < 0)
            throw new ConversionError('This page exceeds the conversion size limit.')
          chunks.push(chunk)
        }
        return { url, text: Buffer.concat(chunks).toString('utf8') }
      }
      throw new ConversionError('Too many redirects. Paste the final URL of the site.')
    })
  }
}

// Media uses the same public-host validation, DNS pinning and redirect policy as page reads.
export async function readAsset(input: string, signal: AbortSignal, account: (size: number) => void) {
  const initial = publicURL(input)
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(15000)])
  return readWithRetry(initial.hostname, timeout, async () => {
    let url = initial
    for (let i = 0; i <= 4; i++) {
      if (usesProxy) await checkHost(url.hostname)
      const response = await fetch(url, {
        dispatcher,
        signal: timeout,
        redirect: 'manual',
        headers: { accept: 'image/avif,image/webp,image/*,font/*,*/*;q=0.8' },
      })
      const location = response.headers.get('location')
      if (location && [301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel()
        url = publicURL(new URL(location, url).href)
        continue
      }
      const limit = 16 * 1024 * 1024
      if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
        await response.body?.cancel()
        throw new ConversionError('Media unavailable or over the file size limit.')
      }
      const chunks: Uint8Array[] = []
      let size = 0
      for await (const chunk of response.body) {
        account(chunk.byteLength)
        size += chunk.byteLength
        if (size > limit) throw new ConversionError('Media file too large.')
        chunks.push(chunk)
      }
      return {
        type: response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() || '',
        bytes: Buffer.concat(chunks),
      }
    }
    throw new ConversionError('Too many asset redirects.')
  })
}
