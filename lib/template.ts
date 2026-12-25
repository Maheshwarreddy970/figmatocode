import { load, type CheerioAPI } from 'cheerio'
import { isTag, isText, type AnyNode, type Element } from 'domhandler'
import type { Bindings, Catalog } from './content'
import { jsx } from './markup'
import { inlineLists } from './components'
import { labelFor, layouts, seedSource, type Fields, type SeedPage } from './template-model'
import { prepareCopy, copyBindings } from './template-copy'
import { templateMotionCSS, templateMotionSource } from './template-motion'
import {
  componentPath,
  folderName,
  templateRoutes,
  pageSlugs,
  templateRoot,
  assetRoot,
} from './template-paths'
import { contentFile, type Page, type Project } from './types'

function normalizeLink(raw: string, routes: Map<string, string>) {
  const parts = raw.match(/^(\/[^?#]*)(.*)$/)
  if (!parts) return raw
  const key = parts[1].replace(/\/+$/, '') || '/'
  const route = routes.get(key)
  return route === undefined ? raw : '/' + route + parts[2]
}

function bindSection(
  $: CheerioAPI,
  root: Element,
  fields: Fields,
  routes: Map<string, string>,
  photos: Set<string>,
  bindings: Bindings,
  guards: WeakMap<Element, string>,
) {
  const keys = new Map<string, string>()
  // Field suffixes drive the editor's automatic image, URL and colour inputs.
  function field(role: string, value: string): string {
    if (value.length > 5000) {
      const cut = value.charCodeAt(4999) >= 0xd800 && value.charCodeAt(4999) <= 0xdbff ? 4999 : 5000
      return '(' + field(role, value.slice(0, cut)) + ' + ' + field(role, value.slice(cut)) + ')'
    }
    const identity = role + '\0' + value
    if (!keys.has(identity)) {
      let name = role
      for (let n = 2; Object.hasOwn(fields, name); n++) {
        name =
          role === 'heading'
            ? 'item-' + (n - 1) + '-title'
            : role === 'body'
              ? 'paragraph-' + n
              : role === 'eyebrow'
                ? 'label-' + n
                : role === 'image'
                  ? 'photo-' + n + '-image'
                  : role + '-' + n
      }
      fields[name] = role === 'image' ? '' : value
      const access = /^[a-z]+$/.test(name) ? 'f.' + name : 'f["' + name + '"]'
      keys.set(identity, role === 'image' ? access + ' || ' + JSON.stringify(value) : access)
    }
    return keys.get(identity)!
  }
  const phrases = copyBindings($, root, field)
  function bind(node: AnyNode, attr: string, expr: string) {
    bindings.set(node, { ...bindings.get(node), [attr]: expr })
  }
  function style(el: Element, role: string) {
    const a = el.attribs
    a.class ??= ''
    bind(el, 'class', 'cn(' + JSON.stringify(a.class) + ', s.' + role + ')')
  }
  const elements = [root, ...$(root).find('*').toArray()]
  const heading = elements.find((el) => /^h[1-6]$/.test(el.name))
  const paragraphs = elements.filter(
    (el) => el.name === 'p' && !$(el).closest('button,a,h1,h2,h3,h4,h5,h6').length,
  )
  const firstBody = paragraphs.find((el) => $(el).text().trim().length >= 40)
  let beforeHeading = !!heading
  const buttons = new Map<Element, string>()
  const actions = new Map<string, { url: string; text?: string }>()
  for (const el of elements) {
    if (el === heading) beforeHeading = false
    const $el = $(el),
      a = el.attribs
    const title = /^h[1-6]$/.test(el.name)
    if (title) style(el, 'heading')
    if (el.name === 'p' || el.name === 'blockquote') style(el, 'body')
    if (el.name === 'a' && a.href) {
      const target = normalizeLink(a.href, routes)
      const label = $el.text().trim()
      const single =
        $el
          .find('*')
          .addBack()
          .contents()
          .toArray()
          .filter((n) => isText(n) && n.data.trim()).length === 1
      const identity = target + '\0' + label + '\0' + single
      if (!actions.has(identity)) {
        let prefix = 'button'
        for (let n = 2; prefix + '-link' in fields || prefix + '-text' in fields; n++)
          prefix = 'button-' + n
        let url: string
        if (/^(tel|mailto):/i.test(target)) {
          const [scheme, ...parts] = target.split(':')
          const address = field(scheme === 'tel' ? 'phone' : 'email', parts.join(':'))
          url = '(' + address + ' ? ' + JSON.stringify(scheme + ':') + ' + ' + address + ' : "")'
        } else {
          // The model validates paths and hashes independently. Keep a query
          // or cross-page fragment attached to its original destination.
          const internal = target.match(/^(\/(?!\/)[a-z0-9/-]*)([?#].*)$/i)
          const value = internal?.[1] || target
          const valid =
            /^\/(?!\/)[a-z0-9/-]*$|^#[a-z][a-z0-9-]*$|^https:\/\//i.test(value) && value.length <= 2048
          if (valid) {
            fields[prefix + '-link'] = value
            const suffix = internal
              ? ', ' + JSON.stringify(internal[2]) + ', ' + JSON.stringify(value)
              : ''
            url = 'linkFor(f["' + prefix + '-link"]' + suffix + ')'
          } else {
            // Never populate a field with a URL rejected by validatePage.
            url = target === '#' ? '""' : 'linkFor(' + JSON.stringify(target) + ')'
          }
        }
        const text = label && single ? field(prefix + '-text', label) : undefined
        actions.set(identity, { url, text })
      }
      const { url, text } = actions.get(identity)!
      bind(el, 'href', '(' + url + ') || undefined')
      if (text) {
        guards.set(el, text + ' && ' + url)
        buttons.set(el, text)
      }
      style(el, 'button')
    } else if (el.name === 'button') style(el, 'button')
    if (el.name === 'img' && a.src && photos.has(a.src)) {
      const src = field('image', a.src)
      bind(el, 'src', src)
      if (a.alt) bind(el, 'alt', field('image-alt', a.alt))
      delete a.srcset
      delete a.sizes
      style(el, 'image')
    }
    if (a.placeholder) bind(el, 'placeholder', field('placeholder', a.placeholder))
    if (el.name === 'title' || el.name === 'desc') continue
    for (const child of el.children) {
      if (!isText(child) || !child.data.trim()) continue
      const phrase = phrases.get(child)
      if (phrase) {
        bind(child, 'text', phrase)
        continue
      }
      if (/^[/|•↗→]$/.test(child.data.trim())) continue
      const anchor = $el.closest('a')[0]
      if (anchor && isTag(anchor) && buttons.has(anchor)) {
        bind(child, 'text', buttons.get(anchor)!)
        buttons.set(anchor, '""')
        continue
      }
      const text = child.data
      const role =
        title || $el.closest('h1,h2,h3,h4,h5,h6').length
          ? 'heading'
          : $el.closest('button').length
            ? 'button-text'
            : $el.closest('li').length
              ? 'item'
              : $el.closest('label').length
                ? 'label'
                : el.name === 'small' || (beforeHeading && text.length < 95)
                  ? 'eyebrow'
                  : firstBody && el !== firstBody && text.length < 40
                    ? 'caption'
                    : 'body'
      bind(child, 'text', field(role, text))
    }
  }
  const bg = root.attribs.class?.match(/(?:^| )bg-\[(#[0-9a-f]{6})\]/i)
  fields['background-color'] = bg?.[1] || ''
  root.name = 'section'
  delete root.attribs.id
  delete root.attribs['data-section']
  style(root, 'section')
}

function renderPage(
  component: string,
  route: string,
  bodyClass: string,
  branches: string[],
  css: string,
  sharedStyles: boolean,
) {
  const primary = route ? 'intro' : 'hero'
  const usesLink = branches.some((branch) => branch.includes('linkFor('))
  const imports = usesLink ? ', siteLink' : ''
  const helper = usesLink
    ? `  function linkFor(value: string, suffix = "", original = "") {
    if (!value) return "";
    const prefix = base.replace(/\\\/+$/, "");
    const href = siteLink(prefix, value) + (value === original ? suffix : "");
    if (!href.startsWith("/") || href.startsWith("//")) return href;
    const path = (url: string) => url.split(/[?#]/)[0].replace(/^\\\/+/, "/").replace(/\\\/+$/, "") || "/";
    return links.some((link) => path(link.href) === path(href)) ? href : "";
  }

`
    : ''
  const part = branches.some((branch) => branch.includes('part('))
    ? `
function part(value: string, start: number, end?: number, letters = false) {
  const units = letters ? Array.from(value || "") : (value || "").trim().split(/\\s+/);
  return units.slice(start, end).join(letters ? "" : " ");
}
`
    : ''
  const motionImport = route.includes('/') ? '../'.repeat(route.split('/').length - 1) : './'
  const styles = [
    sharedStyles ? 'styles' : '',
    css ? JSON.stringify(css.replace(/<\/style/gi, '<\\/style')) : '',
  ].filter(Boolean)
  const inline = '<style>{' + styles.join(' + ') + '}</style>'
  return `"use client";

import { Block, isBlock } from "@/components/blocks";
import { type RenderProps, sectionKind, sectionOrder${imports}, visible } from "@/lib/model";
import { cn } from "@/lib/utils";
import { connectMotion } from "${motionImport}motion";
${sharedStyles ? 'import { styles } from "' + motionImport + 'styles";' : ''}
${part}
export default function ${component}({ page, settings, base, links }: RenderProps) {
${helper}  return (
    <main id="content" ref={connectMotion}${bodyClass ? ' className={' + JSON.stringify(bodyClass) + '}' : ''}>
      {sectionOrder(page).map((id) => {
        if (isBlock(page, id))
          return (
            <Block key={id} id={id} page={page} links={links} base={base} />
          );
        const data = page.sections[id];
        if (!visible(data)) return null;
        const { fields: f, styles: s } = data;
        const kind = sectionKind(page, id);
        switch (kind) {
${branches.join('\n')}
          default: {
            const Heading = id === "${primary}" ? "h1" : "h2";
            return (
              <section key={id} id={id}
                style={{ backgroundColor: f["background-color"] || undefined }}
                className={cn("mx-auto max-w-6xl space-y-5 px-6 py-16", s.section)}>
                {f.eyebrow && <p className="text-xs font-semibold uppercase">{f.eyebrow}</p>}
                <Heading className={cn("text-5xl font-semibold", s.heading)}>{f.heading || settings.name}</Heading>
                {f.body && <p className={cn("whitespace-pre-line text-lg", s.body)}>{f.body}</p>}
                {f.image && <img className={cn("w-full rounded-xl object-cover", s.image)} src={f.image} alt="" />}
                ${usesLink ? '{f["button-text"] && linkFor(f["button-link"]) && <a className={cn("inline-flex rounded-full px-6 py-3", s.button)} href={linkFor(f["button-link"])}>{f["button-text"]}</a>}' : ''}
              </section>
            );
          }
        }
      })}
      ${inline}
    </main>
  );
}
`
}

export function builderTemplate(
  project: Project,
  rawName = 'classic',
  rawIndustry = 'petcare',
  commonCSS = '',
): Project {
  const name = folderName(rawName)
  const industry = folderName(rawIndustry.trim() || 'petcare')
  const folder = templateRoot({ industry, name })
  const base = assetRoot({ industry, name }) + '/'
  const local = (source: string) => source.replace(/\/assets\/(?=(?:vector|media)-\d+\.)/g, base)
  const catalog: Catalog = JSON.parse(project.files[contentFile])
  const photos = new Set(catalog.images.map(local))
  const routes = templateRoutes(project.pages.map((p) => p.path))
  const slugs = pageSlugs(routes)
  const links = new Map([...routes].map(([path, route]) => [path, route ? slugs.get(route)! : '']))
  const pages: Record<string, SeedPage> = Object.create(null)
  const files: Record<string, string> = {}
  const fonts = local(
    project.files['tailwind.input.css'].match(/@font-face\s*\{[^}]*\}/g)?.join('\n') || '',
  )
  const output: Page[] = []
  const sharedStyles = !!(fonts || commonCSS)
  if (sharedStyles) {
    const css = [fonts, commonCSS, templateMotionCSS].filter(Boolean).join('\n')
    files[folder + '/styles.ts'] =
      'export const styles = `\n' +
      css
        .replaceAll('\\', '\\\\')
        .replaceAll('`', '\\`')
        .replaceAll('${', '\\${')
        .replace(/<\/style/gi, '<\\\\/style') +
      '\n`;\n'
  }
  const bindings: Bindings = new WeakMap()
  const guards = new WeakMap<Element, string>()
  for (const page of project.pages) {
    const route = routes.get(page.path)!
    const key = slugs.get(route)!
    const title = labelFor(route)
    const source = catalog.pages[page.key]
    const sections: Record<string, Fields> = Object.create(null)
    pages[key] = { title, description: source.description, sections }
    const $ = load('<body>' + local(page.body) + '</body>')
    const roots = layouts($, !route)
    for (const { root } of roots) prepareCopy($, root)
    const body = roots.map(({ root, id }) => $.html($(root).clone().attr('id', id))).join('\n')
    for (const { id, root } of roots) {
      const fields: Fields = Object.create(null)
      sections[id] = fields
      bindSection($, root, fields, links, photos, bindings, guards)
    }
    const branches = roots.map(({ id, root }) => {
      const lists = inlineLists($(root).find('*').toArray(), bindings, guards)
      const source = jsx([root], bindings, { guards, section: root, lists }, 6)
      return (
        '          case ' +
        JSON.stringify(id) +
        ':\n            return (\n              ' +
        source +
        '\n            );'
      )
    })
    const file = folder + '/' + componentPath(route)
    if (route.includes('/'))
      files[folder + '/' + key + '.tsx'] = 'export { default } from "./' + route + '";\n'
    const className = title.replaceAll(' ', '')
    const component =
      /^[A-Z]/.test(className) && !['Block', 'RenderProps', 'React', 'Motion'].includes(className)
        ? className
        : 'Page' + className
    // The host supplies the outer shell. Clip decorative elements which used
    // to extend past the source page wrapper without adding a scroll container.
    const bodyClass = (page.bodyClass + ' overflow-x-clip').trim()
    const localCSS = local(
      page.inlineCSS.replace(':where(body, body *)', ':where(#content, #content *)'),
    )
    const inlineCSS = [localCSS, templateMotionCSS].filter(Boolean).join('\n')
    files[file] = renderPage(
      component,
      route,
      bodyClass,
      branches,
      sharedStyles ? localCSS : inlineCSS,
      sharedStyles,
    )
    output.push({ ...page, key, path: '/' + (route ? key : ''), body, bodyClass, inlineCSS, file })
  }
  files[folder + '/motion.ts'] = templateMotionSource
  files[folder + '/seed.ts'] = seedSource(
    labelFor(name),
    pages.home?.description || project.pages[0].title,
    pages,
  )
  const needed = new Set(
    Object.values(files)
      .join('\n')
      .match(/\/assets\/[a-z0-9-]+\/[a-z0-9-]+\/(?:media|vector)-\d+\.\w+/g),
  )
  for (const [path, content] of Object.entries(project.files)) {
    if (path.startsWith('public/assets/') && needed.has(local(path.slice(6))))
      files[local(path)] = local(content)
  }
  return {
    ...project,
    format: 'template',
    industry,
    name,
    files,
    pages: output,
    assets: project.assets.map((a) => ({ ...a, path: local(a.path) })).filter((a) => needed.has(a.path)),
    previewCSS: local(project.files['public/styles/tailwind.css']),
  }
}
