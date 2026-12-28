import ts from 'typescript'
import { load } from 'cheerio'
import { tailwindCSS } from './utilities'
import { interactiveMotionSource, interactiveMotionCSS } from './interactive-motion'
import type { Options, Project } from './types'
import { folderName, templateRoot, assetRoot } from './template-paths'
import { templateMotionSource, templateMotionCSS } from './template-motion'

const interaction = `
function connect(root: HTMLElement | null) {
 if (!root) return;
 const stop = connectMotion(root);
 const stopInteractive = connectInteractiveMotion(root);
 const click = (event: MouseEvent) => {
  if (!(event.target instanceof Element)) return;
  const toggle=event.target.closest('[data-fp-toggle]');
  const menu=event.target.closest('[data-fp-menu]');
  if(menu && (toggle || event.target.closest('a'))) {
   const open=menu.toggleAttribute('data-fp-open',!!toggle&&!menu.hasAttribute('data-fp-open'));
   menu.querySelector('[data-fp-toggle]')?.setAttribute('aria-expanded',String(open));
  }
  const arrow=event.target.closest<HTMLElement>('[data-fp-step]');
  const track=arrow?.closest('[data-export-slider]')?.querySelector('[data-export-track]');
  if(track && arrow){const slides=[...track.children];const i=slides.findIndex(n=>n.getAttribute('aria-hidden')==='false');const next=(i+Number(arrow.dataset.fpStep)+slides.length)%slides.length;slides.forEach((n,j)=>n.setAttribute('aria-hidden',String(j!==next)))}
 };
 const key=(event: KeyboardEvent)=>{
  if (!(event.target instanceof Element)) return;
  if(event.key==='Escape')root.querySelectorAll<HTMLElement>('[data-fp-open] [data-fp-toggle]').forEach(n=>n.click());
  if(event.target instanceof HTMLElement && ['Enter',' '].includes(event.key)&&event.target.matches('[data-fp-toggle]:not(button)')){event.preventDefault();event.target.click()}
 };
 root.addEventListener('click',click);root.addEventListener('keydown',key);
 return ()=>{stop?.();stopInteractive?.();root.removeEventListener('click',click);root.removeEventListener('keydown',key)};
}
`
export async function pairedExport(project: Project, options: Options): Promise<Project> {
  const name = folderName(options.templateName || 'classic'),
    industry = folderName(options.industry || 'petcare')
  const root = templateRoot({ name, industry }),
    assets = assetRoot({ name, industry })
  const local = (s: string) => s.replace(/\/assets\/(?=(?:vector|media)-\d+\.)/g, assets + '/')
  const files: Record<string, string> = {}
  const catalog = JSON.parse(project.files['content/index.json'])
  const css = local(project.files['public/styles/tailwind.css'])
  const motion = templateMotionSource.replace('"use client";', '').replace('export function', 'function')

  const definitions = (project.files['components/common/decorations.jsx'] || '').split(
    /(?=^export (?:function|const) )/m,
  )
  const used = new Set<string>()
  const pageStyles = new Map<string, string>()
  const globalStyles: string[] = []
  const serviceBodies = project.pages
    .filter((p) => /^\/services?\/.+/.test(p.path))
    .map((p) => p.body)
    .join('')
  async function stylesFor(page: Project['pages'][number]) {
    const key = /^\/services?\/.+/.test(page.path) ? 'services' : page.path
    if (!pageStyles.has(key)) {
      const tokens = new Set(page.bodyClass.split(/\s+/))
      const $ = load(key === 'services' ? serviceBodies : page.body)
      $('[class]').each((_, node) => {
        for (const token of node.attribs.class.split(/\s+/)) if (token) tokens.add(token)
      })
      pageStyles.set(key, local(await tailwindCSS(tokens, project.files['tailwind.input.css'])))
    }
    return pageStyles.get(key)!
  }
  for (const page of project.pages) {
    let route =
      page.path === '/'
        ? 'index'
        : page.path
            .split(/[^a-zA-Z0-9]+/)
            .filter(Boolean)
            .map((word) => word[0].toUpperCase() + word.slice(1))
            .join('')
    const baseName = route
    for (let n = 2; used.has(route.toLowerCase()); n++) route = baseName + n
    used.add(route.toLowerCase())
    const filename = root + '/' + route
    let code = project.files[page.file]
    const names = new Set(Array.from(code.matchAll(/<Decor\.(\w+)/g), (m) => m[1]))
    const blocks = definitions
      .filter((d) => names.has(d.match(/^export (?:function|const) (\w+)/)?.[1] || ''))
      .map((d) => d.replace(/^export /, ''))
      .join('\n')
    code = code
      .replace(/^import .*\n/gm, '')
      .replace(/function startMotion\(node\) \{[^]*?\n\}/, '')
      .replaceAll(' ref={startMotion}', '')
      .replace(/<Script src="\/carousel.js" \/>/g, '')
      .replaceAll('<Head>', '<>')
      .replaceAll('</Head>', '</>')
    code = code.replace(
      'export default function Page()',
      'export default function Page({ content = defaultContent }: { content?: typeof defaultContent } = {})',
    )

    code = code
      .replace(
        '  return (\n    <>',
        '  return (\n    <div ref={connect} className=' +
          JSON.stringify(page.bodyClass) +
          '>',
      )
      .replace(/    <\/>(\s*\n\s*\))/, '    </div>$1')
    const styles =
      (await stylesFor(page)) +
      '\n' +
      interactiveMotionCSS +
      templateMotionCSS.replaceAll('#content', '[data-export-page]')
    globalStyles.push(styles)
    code = code.replace('<div ref={connect}', '<div data-export-page="" ref={connect}')
    files[filename + '.tsx'] = local(
      '"use client";\nimport defaultContent from "./master.json";\n\n' +
        motion +
        interactiveMotionSource +
        interaction +
        '\n' +
        blocks +
        (names.size ? '\nconst Decor = { ' + [...names].join(', ') + ' };\n' : '') +
        code,
    )
    const target = 'pages/' + (page.path === '/' ? 'index' : page.path.slice(1)) + '.tsx'
    files[target] =
      'export { default } from "' + '../'.repeat(target.split('/').length - 1) + filename + '";\n'
    page.file = filename + '.tsx'
    page.body = local(page.body)
    page.inlineCSS = local(page.inlineCSS)
  }
  // Keep service URLs while sharing one flat implementation file.
  const servicePages = project.pages.filter((page) => /^\/services?\/.+/.test(page.path))
  if (servicePages.length) {
    let name = 'ServiceDetails'
    for (let n = 2; used.has(name.toLowerCase()); n++) name = 'ServiceDetails' + n
    const file = root + '/' + name + '.tsx'
    const bodies = servicePages.map((page) => {
      const source = files[page.file]
      return {
        page,
        source,
        body: source
          .slice(source.indexOf('export default function Page('))
          .replace(/^export default function Page\([^]*? = \{\}\) \{\n/, '')
          .replace(/\n\}\s*$/, ''),
      }
    })
    const names = new Set(
      bodies.flatMap(({ source }) => Array.from(source.matchAll(/<Decor\.(\w+)/g), (m) => m[1])),
    )
    const blocks = definitions
      .filter((d) => names.has(d.match(/^export (?:function|const) (\w+)/)?.[1] || ''))
      .map((d) => d.replace(/^export /, ''))
      .join('\n')
    const prefix = bodies[0].source.slice(0, bodies[0].source.indexOf('export default function Page('))
    const runtime = prefix.slice(0, prefix.indexOf('function connect(root:')) + interaction
    const layouts = new Map<string, string[]>()
    for (const { page, body } of bodies) {
      const shared = body.replace(
        'content.pages[' + JSON.stringify(page.key) + ']',
        'content.pages[pageKey]',
      )
      const keys = layouts.get(shared) || []
      keys.push(page.key)
      layouts.set(shared, keys)
    }
    files[file] =
      runtime +
      '\n' +
      local(blocks) +
      (names.size ? '\nconst Decor = { ' + [...names].join(', ') + ' };\n' : '') +
      'export default function Page({content = defaultContent, pageKey = ' +
      JSON.stringify(servicePages[0].key) +
      '}: {content?: typeof defaultContent; pageKey?: ' +
      servicePages.map((p) => JSON.stringify(p.key)).join(' | ') +
      '} = {}) {\n' +
      [...layouts]
        .map(
          ([body, keys]) =>
            ' if (' +
            keys.map((key) => 'pageKey === ' + JSON.stringify(key)).join(' || ') +
            ') {\n' +
            body +
            '\n }',
        )
        .join('\n') +
      '\n return null;\n}\n'
    for (const { page } of bodies) {
      delete files[page.file]
      page.file = file
      const target = 'pages/' + page.path.slice(1) + '.tsx'
      files[target] =
        'export { default } from "' +
        '../'.repeat(target.split('/').length - 1) +
        file.slice(0, -4) +
        '";\nexport function getStaticProps(){return {props:{pageKey:' +
        JSON.stringify(page.key) +
        '}}}\n'
    }
  }
  files[root + '/master.json'] = local(JSON.stringify(catalog, null, 2) + '\n')
  files['global.css'] = local(globalStyles.join('\n'))
  for (const [path, source] of Object.entries(project.files))
    if (path.startsWith('public/assets/')) files[local(path)] = local(source)
  for (const file of ['package.json', 'next.config.ts', '.gitignore'])
    if (project.files[file]) files[file] = project.files[file]
  files['tsconfig.json'] =
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          lib: ['dom', 'dom.iterable', 'esnext'],
          strict: true,
          noEmit: true,
          skipLibCheck: true,
          esModuleInterop: true,
          module: 'esnext',
          moduleResolution: 'bundler',
          resolveJsonModule: true,
          isolatedModules: true,
          jsx: 'react-jsx',
        },
        include: ['next-env.d.ts', 'pages/**/*.tsx', 'src/**/*.tsx'],
        exclude: ['node_modules'],
      },
      null,
      2,
    ) + '\n'
  files['pages/_document.tsx'] =
    'import { Html, Head, Main, NextScript } from "next/document";\nexport default function Document(){return <Html><Head/><body><Main/><NextScript/></body></Html>}\n'
  files['README.md'] =
    'Pages in ' +
    root +
    ' use flat TSX files and one master.json. Home is index.tsx. Both export modes use these files. Next.js route files re-export the TSX pages. Run npm install and npm run dev. Edit arrays in master.json to add or reorder cards. Animation, interaction, decorations and compiled Tailwind styles are included in each TSX page. Assets stay in public/assets. This replaces the earlier seed.ts host contract.\n'
  const pkg = JSON.parse(files['package.json'])
  pkg.devDependencies = {
    ...pkg.devDependencies,
    typescript: '^5.9.3',
    '@types/react': '^19.0.0',
    '@types/react-dom': '^19.0.0',
    '@types/node': '^24.0.0',
  }
  delete pkg.scripts.styles
  files['package.json'] = JSON.stringify(pkg, null, 2) + '\n'
  return {
    ...project,
    name,
    industry,
    format: options.format,
    layout: 'flat',
    files,
    previewCSS: css + interactiveMotionCSS,
    previewScript:
      ts.transpile(interactiveMotionSource, { target: ts.ScriptTarget.ES2022 }) +
      '\ndocument.addEventListener("DOMContentLoaded",()=>connectInteractiveMotion(document.body),{once:true});',
    assets: project.assets.map((a) => ({ ...a, path: local(a.path) })),
  }
}
