import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { utility, tailwindCSS, tailwindSource } from '../lib/utilities'
test('SVG mask URLs escape quotes and whitespace before Tailwind compilation', async () => {
  const input = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16'%3E%3C/svg%3E")`
  for (const property of ['mask-image', 'background-image']) {
    const token = utility(property, input)!
    assert.ok(token.includes('%27http'))
    assert.ok(token.includes('%20xmlns'))
    const css = await tailwindCSS(new Set([token]), tailwindSource)
    assert.match(css, /data:image\/svg\+xml/)
    assert.doesNotMatch(css, /xmlns='http/)
  }
})
