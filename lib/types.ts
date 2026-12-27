export type Scope = 'page' | 'site'
export type Format = 'next' | 'template'
export type Options = {
  url: string
  format: Format
  scope: Scope
  templateName?: string
  industry?: string
}
export type Page = {
  key: string
  title: string
  path: string
  file: string
  inlineCSS: string
  body: string
  bodyClass: string
}
export type Asset = { url: string; path: string }
export type Project = {
  layout?: 'paired' | 'flat'
  industry?: string
  name: string
  source: string
  format: Format
  previewCSS?: string
  previewScript?: string
  pages: Page[]
  files: Record<string, string>
  warnings: string[]
  assets: Asset[]
}
export type Progress = (message: string) => void
export type Message = { progress: string } | { error: string } | { project: Project }
export const MAX_PAGES = 24
export const contentFile = 'content/index.json'
