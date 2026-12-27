// Treat every path component as a filename, never as a path from the input.
export function folderName(raw: string) {
  let name = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 63)
    .replace(/^-|-$/g, '')
  if (/^(public|con|prn|aux|nul|com[1-9]|lpt[1-9]|constructor|prototype)$/.test(name))
    name = 'site-' + name
  return name || 'classic'
}

const reserved = [
  'home',
  'seed',
  'motion',
  'styles',
  'blog',
  'api',
  'dashboard',
  'root-admin',
  'tenant-site',
  'www',
  'assets',
  'admin',
  'preview',
]

export function templateRoutes(paths: string[]) {
  const used = new Set(reserved)
  const routes = new Map<string, string>()
  for (const path of paths) {
    if (path === '/') {
      routes.set(path, '')
      continue
    }
    const base = path
      .slice(1)
      .split('/')
      .map((part) => {
        const segment = folderName(part)
        return segment === 'index' ? 'page-index' : segment
      })
      .join('/')
    const start = base.lastIndexOf('/') + 1
    let route = base
    for (let n = 2; used.has(route); n++) route = base.slice(0, start + 58).replace(/-$/, '') + '-' + n
    routes.set(path, route)
    used.add(route)
  }
  return routes
}

export function componentPath(route: string) {
  return (route || 'home') + '.tsx'
}

// The host registry only imports files immediately inside the template and
// its public router only accepts one path segment. Each source route needs
// a distinct top-level registry name, even when it uses a shared page.
export function pageSlugs(routes: Map<string, string>) {
  const slugs = new Map<string, string>()
  const used = new Set(reserved)
  for (const route of [...routes.values()].sort((a, b) => a.split('/').length - b.split('/').length)) {
    if (!route) {
      slugs.set(route, 'home')
      continue
    }
    const leaf = route.split('/').pop()!
    const base = used.has(leaf) && route.includes('/') ? folderName(route.replaceAll('/', '-')) : leaf
    let slug = base
    for (let i = 2; used.has(slug); i++) slug = base.slice(0, 58).replace(/-$/, '') + '-' + i
    slugs.set(route, slug)
    used.add(slug)
  }
  return slugs
}

export function templateRoot({ industry, name }: { industry?: string; name: string }) {
  return 'src/templates/' + (industry || 'petcare') + '/' + name
}

export function assetRoot({ industry, name }: { industry?: string; name: string }) {
  return '/assets/' + (industry || 'petcare') + '/' + name
}
