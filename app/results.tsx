import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  CodeXml,
  Copy,
  Download,
  Eye,
  FileCode2,
  FolderCode,
  FolderDown,
  LoaderCircle,
  Monitor,
  Smartphone,
  X,
} from 'lucide-react'
import { contentFile, type Project, type Page } from '../lib/types'
import { templateRoot } from '../lib/template-paths'
import { templatePreviewMotion } from '../lib/template-motion'
import { motionScript } from '../lib/motion'
import { OutputMark } from './marks'

function previewHTML(page: Page, project: Project) {
  const assets = new Map(project.assets.map((asset) => [asset.path, asset.url]))
  for (const [file, svg] of Object.entries(project.files)) {
    if (/^public\/.+\/vector-\d+\.svg$/.test(file))
      assets.set(file.slice(6), 'data:image/svg+xml,' + encodeURIComponent(svg))
  }
  const embed = (value: string) =>
    value.replace(
      /\/assets(?:\/[a-z0-9-]+){0,2}\/(?:media|vector)-\d+\.\w+/g,
      (path) => assets.get(path) ?? path,
    )
  const css = embed(
    page.inlineCSS + '\n' + (project.previewCSS ?? project.files['public/styles/tailwind.css']),
  )
  const bodyClass = page.bodyClass
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
  const template = project.format === 'template' && !project.layout
  const body = template ? '<main id="content">' + page.body + '</main>' : page.body
  // Only our own motion helper can execute. The frame retains an opaque origin.
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(18)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
  return `<!doctype html><html class="motion-safe:scroll-smooth scroll-pt-20"><head>
  <meta charset="utf-8"><meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <script nonce="${nonce}">${template ? templatePreviewMotion : motionScript}\n${project.previewScript || ''}</script>
  <style>${css.replace(/<\/style/gi, '<\\/style')}\na,button,input,form,textarea,select {pointer-events:none!important}</style>
  </head><body class="${bodyClass}">${embed(body)}</body></html>`
}

function Preview({ page, project, mobile }: { page: Page; project: Project; mobile: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const src = useMemo(() => previewHTML(page, project), [page, project])
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  const viewport = mobile ? 390 : 1440
  const scale = Math.min(1, width / viewport)
  return (
    <div className="preview" ref={ref}>
      {width > 0 && (
        <div style={{ width: viewport * scale }}>
          <iframe
            key={mobile ? 'mobile' : 'desktop'}
            title="Converted page preview"
            sandbox="allow-scripts"
            srcDoc={src}
            style={{ width: viewport, height: 100 / scale + '%', transform: 'scale(' + scale + ')' }}
          />
        </div>
      )}
    </div>
  )
}

export function Results({ project, close }: { project: Project; close: () => void }) {
  const [page, setPage] = useState(project.pages[0])
  const [file, setFile] = useState(page.file)
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 640px)').matches)
  const [code, setCode] = useState(false)
  const [copied, setCopied] = useState('')
  const [status, setStatus] = useState('')
  const [packaging, setPackaging] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const template = project.format === 'template'
  const catalog =
    project.layout === 'flat'
      ? templateRoot(project) + '/master.json'
      : project.layout === 'paired'
        ? page.file.replace(/jsx$/, 'json')
        : template
          ? templateRoot(project) + '/seed.ts'
          : contentFile
  const picker = (
    window as Window & {
      showDirectoryPicker?: (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>
    }
  ).showDirectoryPicker
  const files = [
    page.file,
    catalog,
    ...Object.keys(project.files)
      .filter((path) => path !== page.file && path !== catalog)
      .sort((a, b) => Number(a.startsWith('public/')) - Number(b.startsWith('public/'))),
  ]
  useEffect(() => {
    const viewer = dialog.current!
    viewer.showModal()
    return () => viewer.close()
  }, [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(project.files[file])
      setCopied('Copied')
    } catch {
      setCopied('Copy unavailable')
    }
    setTimeout(() => setCopied(''), 2000)
  }
  async function saveFolder() {
    if (!picker) return
    setStatus('')
    setPackaging('Choosing a folder…')
    try {
      const directory = await picker.call(window, { mode: 'readwrite' })
      const { writeTemplate } = await import('../lib/archive')
      const count = await writeTemplate(project, directory, setPackaging)
      setStatus('Saved ' + count + ' files in ' + directory.name)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setStatus(
          error instanceof Error && error.message.includes('already exists')
            ? error.message
            : 'Could not save the folder here. Download the ZIP to get the same files.',
        )
      }
    } finally {
      setPackaging('')
    }
  }
  async function download() {
    setPackaging('Preparing ZIP…')
    setStatus('')
    try {
      const { archive } = await import('../lib/archive')
      const count = await archive(project, setPackaging)
      setStatus(
        'ZIP ready · ' +
          count +
          ' local assets · ' +
          catalog +
          (project.warnings.find((w) => w.includes('placeholder'))
            ? template
              ? ' · Some assets were unavailable.'
              : ' · Check README for missing assets.'
            : ''),
      )
    } catch {
      setStatus('Download failed. Please try again.')
    } finally {
      setPackaging('')
    }
  }
  async function downloadHTMLContent(html = true) {
    setPackaging('Preparing page export…')
    setStatus('')
    try {
      const { htmlContentArchive } = await import('../lib/archive')
      await htmlContentArchive(project, page.key, setPackaging, html)
      setStatus(
        'Downloaded ' +
          project.pages.length +
          ' pages with one shared content.json and public assets' +
          (html ? ', plus HTML markup.' : '.'),
      )
    } catch {
      setStatus('Page export failed. Please try again.')
    } finally {
      setPackaging('')
    }
  }
  return (
    <dialog
      className="results"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        if (!packaging) close()
      }}
      aria-label="Conversion result"
    >
      <div className="result-header">
        <div className="project-name">
          {template ? <FolderCode size={27} /> : <OutputMark />}
          <div>
            <h3>{project.name}</h3>
            <small>
              {template ? 'TSX template' : 'Next.js'} · {project.pages.length}{' '}
              {project.pages.length === 1 ? 'page' : 'pages'}
            </small>
          </div>
        </div>
        {template && picker && (
          <button
            type="button"
            className="save-folder"
            disabled={!!packaging}
            onClick={saveFolder}
            aria-label="Save folder"
            title="Save folder"
          >
            <FolderDown size={17} />
            <span>Save folder</span>
          </button>
        )}
        <button className="save-folder" disabled={!!packaging} onClick={() => downloadHTMLContent(true)}>
          {packaging ? <LoaderCircle size={17} className="spin" /> : <FileCode2 size={17} />}
          <span>Export HTML and Content</span>
        </button>
        <button
          className="save-folder"
          disabled={!!packaging}
          onClick={() => downloadHTMLContent(false)}
        >
          <FileCode2 size={17} />
          <span>Export all pages + content.json</span>
        </button>
        <button className="primary" disabled={!!packaging} onClick={download}>
          {packaging ? (
            <>
              <LoaderCircle size={17} className="spin" />
              Packaging
            </>
          ) : (
            <>
              <Download size={17} />
              Download ZIP
            </>
          )}
        </button>
        <button
          aria-label="Close results"
          className="icon-button"
          disabled={!!packaging}
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      <div className="result-bar">
        <div className="segmented">
          <button onClick={() => setCode(false)} aria-pressed={!code}>
            <Eye size={16} />
            Preview
          </button>
          <button onClick={() => setCode(true)} aria-pressed={code}>
            <CodeXml size={16} />
            Code
          </button>
        </div>
        {code ? (
          <label className="file-picker">
            <FileCode2 size={16} />
            <select value={file} aria-label="Source file" onChange={(e) => setFile(e.target.value)}>
              {files.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
        ) : (
          <select
            aria-label="Preview page"
            value={page.path}
            onChange={(e) => {
              const p = project.pages.find((p) => p.path === e.target.value)!
              setPage(p)
              setFile(p.file)
            }}
          >
            {project.pages.map((p) => (
              <option key={p.path} value={p.path}>
                {p.path} · {p.title}
              </option>
            ))}
          </select>
        )}
        {code ? (
          <button className="copy" onClick={copy}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied || 'Copy'}
          </button>
        ) : (
          <div className="segmented">
            <button aria-label="Desktop preview" aria-pressed={!mobile} onClick={() => setMobile(false)}>
              <Monitor size={17} />
            </button>
            <button aria-label="Mobile preview" aria-pressed={mobile} onClick={() => setMobile(true)}>
              <Smartphone size={17} />
            </button>
          </div>
        )}
      </div>
      {code ? (
        <pre tabIndex={0} key={file}>
          <code>{project.files[file]}</code>
        </pre>
      ) : (
        <Preview page={page} project={project} mobile={mobile} />
      )}
      <div className="result-footer" role="status">
        {packaging ||
          status ||
          project.warnings.join(' ') ||
          (template && 'Save to an empty folder, then run npm install and npm run dev.') ||
          'Static export. Reconnect forms, CMS data and custom interactions before publishing.'}
      </div>
    </dialog>
  )
}
