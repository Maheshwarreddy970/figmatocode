import type { Metadata } from 'next'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '@fontsource/instrument-serif/latin-400-italic.css'
import './globals.css'

export const metadata: Metadata = {
  title: 'Frameport — Framer to Next.js',
  description:
    'Convert a published Framer site into an editable Next.js + Tailwind CSS project. Preview the pages, inspect the code and download a ZIP.',
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
