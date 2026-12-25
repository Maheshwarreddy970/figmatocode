import type { Message, Options, Progress, Project } from '../lib/types'

export async function convert(
  options: Options,
  progress: Progress,
  signal: AbortSignal,
): Promise<Project> {
  const response = await fetch('/api/convert', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(options),
    signal,
  })
  if (!response.ok || !response.body)
    throw new Error(
      (await response.json().catch(() => null))?.error || 'Conversion failed. Please try again.',
    )
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    let newline = buffer.indexOf('\n')
    while (newline !== -1) {
      const message: Message = JSON.parse(buffer.slice(0, newline))
      buffer = buffer.slice(newline + 1)
      if ('error' in message) throw new Error(message.error)
      if ('project' in message) return message.project
      progress(message.progress)
      newline = buffer.indexOf('\n')
    }
  }
  throw new Error('The connection ended early. Please try again.')
}
