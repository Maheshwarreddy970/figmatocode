'use client'

import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Clipboard,
  Globe,
  FolderCode,
  History,
  Link2,
  LoaderCircle,
  Menu,
  PanelTop,
  Trash2,
  X,
} from 'lucide-react'
import { type Format, type Options, type Project, type Scope } from '../lib/types'
import { Brand, Diagram, OutputMark } from './marks'
import { Info } from './info'
import { convert } from './request'
import { folderName } from '../lib/template-paths'
import { Results } from './results'

const storageKey = 'frameport-history-v1'
type Recent = Options & { date: number }
const sample = 'https://spectra.framer.website'
const nav = [
  ['converter', 'Converter'],
  ['how-it-works', 'How it works'],
  ['faq', 'FAQ'],
]

function readHistory(): Recent[] {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '[]')
    if (Array.isArray(stored))
      return stored
        .filter(
          (item) =>
            typeof item?.url === 'string' &&
            ['next', 'template'].includes(item.format) &&
            ['site', 'page'].includes(item.scope),
        )
        .slice(0, 10)
  } catch {}
  return []
}

export default function Home() {
  const [url, setUrl] = useState('')
  const [format, setFormat] = useState<Format>('next')
  const [industry, setIndustry] = useState('petcare')
  const [templateName, setTemplateName] = useState('classic')
  const [scope, setScope] = useState<Scope>('site')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [project, setProject] = useState<Project | null>(null)
  const [history, setHistory] = useState<Recent[]>([])
  const [menu, setMenu] = useState(false)
  const [section, setSection] = useState('converter')
  const input = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = useRef<AbortController | null>(null)
  const busy = !!progress

  useEffect(() => {
    setHistory(readHistory())
    function onScroll() {
      const active = nav.filter(
        ([id]) =>
          (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <
          window.innerHeight * 0.44,
      )
      setSection(active.at(-1)?.[0] ?? 'converter')
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => {
      window.removeEventListener('scroll', onScroll)
      pending.current?.abort()
    }
  }, [])

  function saveHistory(items: Recent[]) {
    setHistory(items)
    try {
      localStorage.setItem(storageKey, JSON.stringify(items))
    } catch {}
  }
  function fill(value: string) {
    setUrl(value)
    setError('')
    input.current?.focus()
  }
  async function paste() {
    try {
      fill((await navigator.clipboard.readText()).trim())
    } catch {
      input.current?.focus()
      setError('Clipboard access is unavailable. Paste your link into the field.')
    }
  }
  async function start(options: Options) {
    if (pending.current) return
    if (!options.url.trim()) {
      input.current?.focus()
      setError('Paste a published Framer URL to get started.')
      return
    }
    const controller = new AbortController()
    pending.current = controller
    setError('')
    setProgress('Checking the published page…')
    try {
      const result = await convert(options, setProgress, controller.signal)
      setProject(result)
      saveHistory(
        [
          { ...options, url: result.source, date: Date.now() },
          ...history.filter(
            (item) =>
              item.url !== result.source ||
              item.format !== options.format ||
              item.scope !== options.scope ||
              item.templateName !== options.templateName ||
              item.industry !== options.industry,
          ),
        ].slice(0, 10),
      )
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : 'Could not convert the site. Please try again.')
    } finally {
      pending.current = null
      setProgress('')
    }
  }
  function replay(item: Recent) {
    dialog.current?.close()
    document.getElementById('converter')?.scrollIntoView()
    setUrl(item.url)
    setScope(item.scope)
    setFormat(item.format)
    setIndustry(item.industry || 'petcare')
    setTemplateName(item.templateName || 'classic')
    void start({
      url: item.url,
      format: item.format,
      scope: item.scope,
      templateName: item.templateName,
      industry: item.industry,
    })
  }

  return (
    <>
      <main>
        <div id="converter" className="landscape">
          <div className="mountains" aria-hidden="true" />
          <header>
            <Brand />
            <nav className={menu ? 'open' : ''} aria-label="Main navigation">
              {nav.map(([id, name]) => (
                <a
                  key={id}
                  href={'#' + id}
                  aria-current={section === id ? 'location' : undefined}
                  onClick={() => setMenu(false)}
                >
                  {name}
                </a>
              ))}
            </nav>
            <div className="header-actions">
              <button
                className="history-button"
                onClick={() => {
                  setMenu(false)
                  dialog.current?.showModal()
                }}
              >
                <History size={17} />
                History
              </button>
              <button
                className="icon-button menu-button"
                aria-label="Toggle navigation"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                {menu ? <X /> : <Menu />}
              </button>
            </div>
          </header>
          <section className="hero" aria-labelledby="headline">
            <Diagram />
            <h1 id="headline">
              Turn Framer sites into
              <br />
              <em>editable code.</em>
            </h1>
            <p className="subheading">
              Paste a published Framer URL to export a Next.js project or a TSX template folder with
              Tailwind CSS.
            </p>
            <form
              className="converter"
              onSubmit={(event) => {
                event.preventDefault()
                void start({
                  url,
                  format,
                  scope,
                  industry: format === 'template' ? industry.trim() || 'petcare' : undefined,
                  templateName: format === 'template' ? templateName.trim() || 'classic' : undefined,
                })
              }}
            >
              <div className="input-row">
                <div className={'input-box' + (error ? ' has-error' : '')}>
                  <Link2 size={22} strokeWidth={2} className="url-icon" />
                  <input
                    ref={input}
                    aria-label="Published Framer URL"
                    type="text"
                    inputMode="url"
                    autoComplete="url"
                    spellCheck={false}
                    placeholder="Paste your Framer URL..."
                    value={url}
                    maxLength={2048}
                    disabled={busy}
                    onChange={(e) => {
                      setUrl(e.target.value)
                      setError('')
                    }}
                  />
                  {url ? (
                    <button
                      type="button"
                      disabled={busy}
                      className="icon-button"
                      onClick={() => fill('')}
                      aria-label="Clear URL"
                    >
                      <X size={17} />
                    </button>
                  ) : (
                    <button
                      className="paste"
                      type="button"
                      onClick={paste}
                      aria-label="Paste URL from clipboard"
                    >
                      <Clipboard size={15} />
                      <span>Paste</span>
                    </button>
                  )}
                </div>
                {busy ? (
                  <button type="button" className="primary" onClick={() => pending.current?.abort()}>
                    <LoaderCircle className="spin" size={18} />
                    Cancel
                  </button>
                ) : (
                  <button className="primary" type="submit">
                    Convert <ArrowRight size={20} />
                  </button>
                )}
              </div>
              <div className="settings">
                <div className="formats" role="group" aria-label="Export format">
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={format === 'next'}
                    onClick={() => setFormat('next')}
                  >
                    <OutputMark />{' '}
                    <span>
                      Next.js<span className="full-label"> + Tailwind</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={format === 'template'}
                    onClick={() => setFormat('template')}
                  >
                    <FolderCode size={17} />{' '}
                    <span>
                      Template<span className="full-label"> folder</span>
                    </span>
                  </button>
                </div>
                <label className="scope">
                  {scope === 'site' ? <Globe size={16} /> : <PanelTop size={16} />}
                  {scope === 'site' ? 'Entire site' : 'Single page'}
                  <ChevronDown size={15} />
                  <select
                    aria-label="Pages to export"
                    value={scope}
                    disabled={busy}
                    onChange={(e) => setScope(e.target.value as Scope)}
                  >
                    <option value="page">Single page</option>
                    <option value="site">Entire site</option>
                  </select>
                </label>
              </div>
              {format === 'template' && (
                <div className="template-options">
                  <label>
                    Industry
                    <input
                      aria-label="Industry"
                      type="text"
                      spellCheck={false}
                      value={industry}
                      maxLength={63}
                      disabled={busy}
                      placeholder="petcare"
                      onChange={(e) => setIndustry(e.target.value)}
                    />
                  </label>
                  <label>
                    Template name
                    <input
                      aria-label="Template name"
                      type="text"
                      spellCheck={false}
                      value={templateName}
                      maxLength={63}
                      disabled={busy}
                      placeholder="classic"
                      onChange={(e) => setTemplateName(e.target.value)}
                    />
                  </label>
                  <small>
                    src/templates/{folderName(industry.trim() || 'petcare')}/{folderName(templateName)}/
                  </small>
                </div>
              )}
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              {progress && (
                <p role="status" className="progress">
                  {progress}
                </p>
              )}
            </form>
            {!busy && (
              <div className="example">
                No URL?{' '}
                <button onClick={() => fill(sample)}>
                  Try an example <ArrowUpRight size={15} />
                </button>
              </div>
            )}
          </section>
        </div>
        <Info />
      </main>
      <dialog
        className="history"
        ref={dialog}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close()
        }}
        aria-labelledby="history-title"
      >
        <div>
          <div className="dialog-title">
            <h3 id="history-title">Conversion history</h3>
            <button
              className="icon-button"
              aria-label="Close history"
              onClick={() => dialog.current?.close()}
            >
              <X size={20} />
            </button>
          </div>
          {history.length === 0 ? (
            <div className="empty">
              <History size={32} />
              <h4>No conversions yet</h4>
              <p>Your last 10 conversions will appear here on this device.</p>
            </div>
          ) : (
            <>
              <p>Choose a site to convert it again.</p>
              <div className="history-items">
                {history.map((item) => (
                  <button key={item.date} disabled={busy} onClick={() => replay(item)}>
                    <OutputMark />
                    <span>
                      <b>{item.url.replace(/^https?:\/\//, '')}</b>
                      <small>
                        {item.format === 'template'
                          ? 'Template · ' +
                            folderName(item.industry || 'petcare') +
                            '/' +
                            folderName(item.templateName || 'classic')
                          : 'Next.js'}{' '}
                        · {item.scope === 'page' ? 'Single page' : 'Entire site'} ·{' '}
                        {new Date(item.date).toLocaleDateString()}
                      </small>
                    </span>
                    <ArrowRight size={17} />
                  </button>
                ))}
              </div>
              <button className="clear" onClick={() => saveHistory([])}>
                <Trash2 size={14} /> Clear history
              </button>
            </>
          )}
        </div>
      </dialog>
      {project && <Results project={project} close={() => setProject(null)} />}
    </>
  )
}
