import { ArrowDownToLine, ArrowRight, Check, ChevronRight, FileCode2, Link2, Plus } from 'lucide-react'
import { Brand, OutputMark } from './marks'
import { MAX_PAGES } from '../lib/types'

const faqs = [
  [
    'Which Framer URLs work?',
    'Use the public URL visitors see, such as a framer.website address or your own connected domain. Framer Marketplace template links with public previews also work. Private drafts, editor links, password-protected pages and sites that block automated requests cannot be converted.',
  ],
  [
    'What’s inside the download?',
    'The ZIP includes editable Next.js pages with Tailwind classes, animations and local assets. Pages use flat TSX files and share one master.json. Edit the JSON by page and section. It includes text, photo paths, links and section sizes on desktop and mobile.',
  ],
  [
    'How do I export a template folder?',
    'Both options use the same files under src/templates. The homepage is index.tsx; other pages use names such as About.tsx. Each includes its layout, animations and decorations. One master.json holds all editable content. The download includes Next.js routes and project configuration. Save to an empty folder to run it, or import the TSX files into your own project.',
  ],
  [
    'Will my whole site be included?',
    'Choose Entire site to find up to ' +
      MAX_PAGES +
      ' pages from same-domain links and the sitemap, with an 18 MB limit on source files. For one specific URL, choose Single page. Links to omitted pages need matching routes in your project.',
  ],
  [
    'Will everything work like it does in Framer?',
    'Both exports use the desktop layout with responsive styles from matching tablet and phone layers. Content unique to smaller variants is omitted. Frameport recreates common scroll entrances and smooth scrolling. Custom effects, scripts, live CMS connections, embeds and form submissions may need separate setup.',
  ],
  [
    'Are images and fonts included?',
    'Images, static SVGs, icons and fonts are saved in public/assets. If an asset is unavailable, the download includes a local placeholder and lists it in the README. Check that you have permission to reuse the site and its assets.',
  ],
  [
    'Where is my history saved?',
    'Your last ten successful conversion URLs and settings are saved in this browser. Clear them from History at any time. Project files are generated on demand.',
  ],
]

export function Info() {
  return (
    <>
      <section id="how-it-works" className="info">
        <h2>
          How it <em>works</em>
        </h2>
        <div className="steps">
          <article>
            <div className="sketch">
              <div className="tiny-field">
                <Link2 size={16} />
                your-site.framer.website
                <i />
              </div>
            </div>
            <h3>1. Paste your link</h3>
            <p>Enter the public URL of a Framer site you own or have permission to export.</p>
          </article>
          <article>
            <div className="sketch">
              <div className="tiny-choice">
                <OutputMark />
                Next.js <Check size={14} />
              </div>
              <div className="tiny-choice">
                <FileCode2 size={16} />
                JSON
              </div>
            </div>
            <h3>2. Choose your export</h3>
            <p>Choose a Next.js project or a template folder for one page or the entire site.</p>
          </article>
          <article>
            <div className="sketch">
              <div className="tiny-stack">
                <FileCode2 size={24} />
              </div>
              <ChevronRight size={17} />
              <div className="tiny-stack">
                <ArrowDownToLine size={24} />
              </div>
            </div>
            <h3>3. Download your project</h3>
            <p>Preview your pages, inspect the code and download a ZIP or save a template folder.</p>
          </article>
        </div>
      </section>
      <section id="faq" className="info">
        <h2>
          Frequently asked <em>questions</em>
        </h2>
        {faqs.map(([q, a]) => (
          <details key={q}>
            <summary>
              {q}
              <Plus size={20} />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
      <footer>
        <Brand />
        <small>Independent tool. Unaffiliated with Framer.</small>
        <a href="#converter">
          Back to top <ArrowRight size={16} />
        </a>
      </footer>
    </>
  )
}
