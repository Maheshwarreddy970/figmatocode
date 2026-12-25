import type { NextConfig } from 'next'

const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  serverExternalPackages: ['undici', 'tailwindcss', 'cheerio', 'playwright-core', '@sparticuz/chromium'],
  outputFileTracingIncludes: {
    '/api/**': [
      './node_modules/playwright-core/browsers.json',
      './node_modules/@sparticuz/chromium/bin/**',
    ],
  },
  allowedDevOrigins: process.env.CODEX_PREVIEW_HOST ? [process.env.CODEX_PREVIEW_HOST] : [],
}

export default config