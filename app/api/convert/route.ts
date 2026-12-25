import { measureSections } from '../../../lib/measure'
import { bundleMedia } from '../../../lib/media'
import { generate } from '../../../lib/generate'
import { ConversionError, reader } from '../../../lib/network'
import type { Message, Options } from '../../../lib/types'

export const runtime = 'nodejs'
export const maxDuration = 300
let running = 0

export async function POST(request: Request) {
  let options: Options
  try {
    if (
      !request.headers.get('content-type')?.includes('application/json') ||
      Number(request.headers.get('content-length')) > 4096
    )
      throw new Error()
    if (!request.body) throw new Error()
    const stream = request.body.getReader()
    const chunks: Uint8Array[] = []
    let bytes = 0
    for (;;) {
      const part = await stream.read()
      if (part.done) break
      bytes += part.value.length
      if (bytes > 4096) {
        await stream.cancel()
        throw new Error()
      }
      chunks.push(part.value)
    }
    options = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (
      typeof options.url !== 'string' ||
      !['next', 'template'].includes(options.format) ||
      (options.industry !== undefined &&
        (typeof options.industry !== 'string' || options.industry.length > 80)) ||
      (options.templateName !== undefined &&
        (typeof options.templateName !== 'string' || options.templateName.length > 80)) ||
      !['page', 'site'].includes(options.scope)
    )
      throw new Error()
  } catch {
    return Response.json({ error: 'Invalid conversion request.' }, { status: 400 })
  }

  if (running >= 4)
    return Response.json({ error: 'The converter is busy. Try again in a moment.' }, { status: 429 })
  const encoder = new TextEncoder()
  const controller = new AbortController()
  const signal = AbortSignal.any([request.signal, controller.signal, AbortSignal.timeout(280000)])
  const body = new ReadableStream({
    async start(stream) {
      running++
      function send(event: Message) {
        if (!controller.signal.aborted) stream.enqueue(encoder.encode(JSON.stringify(event) + '\n'))
      }
      try {
        const project = await generate(options, reader(signal), (progress) => send({ progress }))
        await bundleMedia(project, signal, (progress) => send({ progress }))
        if (options.format === 'next') await measureSections(project, (progress) => send({ progress }))
        send({ project })
      } catch (error) {
        send({
          error:
            error instanceof ConversionError
              ? error.message
              : 'This page could not be converted. Try a different published Framer page.',
        })
      } finally {
        running--
        if (!controller.signal.aborted) stream.close()
      }
    },
    cancel() {
      controller.abort()
    },
  })
  return new Response(body, {
    headers: {
      'Content-Type': 'application/x-ndjson',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
