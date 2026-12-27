import { strToU8, zipSync, type Zippable } from 'fflate'
import { assetRoot, templateRoot, folderName } from './template-paths'
import type { Project, Progress } from './types'

function* entries(project: Project) {
  for (const { path, url } of project.assets) {
    const data = atob(url.slice(url.indexOf(',') + 1))
    const bytes = new Uint8Array(data.length)
    for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i)
    yield ['public' + path, bytes, true] as const
  }
  for (const [path, source] of Object.entries(project.files))
    yield [path, strToU8(source), false] as const
}
export function projectZip(project: Project) {
  const files: Zippable = {}
  for (const [path, bytes, binary] of entries(project))
    files[path] = binary ? [bytes, { level: 0 }] : bytes
  return zipSync(files, { level: 5 })
}

export function archive(project: Project, progress: Progress) {
  progress('Packaging ZIP…')
  const data = projectZip(project)
  const url = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: 'application/zip' }))
  const a = document.createElement('a')
  a.href = url
  a.download = project.name + '-' + project.format + '.zip'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
  return (
    project.assets.length +
    Object.keys(project.files).filter((path) => path.startsWith('public/')).length
  )
}

// Never write into an existing template or asset folder. An existing public
// directory can safely contain unrelated files belonging to the host project.
export async function writeTemplate(
  project: Project,
  root: FileSystemDirectoryHandle,
  progress: Progress,
) {
  if (
    project.format !== 'template' ||
    !/^[a-z0-9-]+$/.test(project.name) ||
    folderName(project.name) !== project.name ||
    !project.industry ||
    folderName(project.industry) !== project.industry
  )
    throw Error('Invalid template name.')
  const roots = [templateRoot(project), 'public' + assetRoot(project)]
  const shell = new Set(['package.json', '.gitignore', 'README.md', 'next.config.ts', 'tsconfig.json'])
  if (!!project.layout) roots.push('pages')
  const paths = [...Object.keys(project.files), ...project.assets.map((a) => 'public' + a.path)]
  for (const path of paths) {
    if (
      !(roots.some((r) => path.startsWith(r + '/')) || (!!project.layout && shell.has(path))) ||
      (!(!!project.layout && shell.has(path)) &&
        !path.split('/').every((s) => /^[a-zA-Z0-9_-]+(?:\.[a-z0-9]+)?$/.test(s)))
    )
      throw Error('Invalid template path.')
  }
  for (const path of roots) {
    try {
      let dir = root
      for (const segment of path.split('/')) dir = await dir.getDirectoryHandle(segment)
      throw Error(path + ' already exists. Choose a different location or template name.')
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e
    }
  }
  if (!!project.layout)
    for (const path of shell) {
      if (!(path in project.files)) continue
      try {
        await root.getFileHandle(path)
        throw Error(path + ' already exists. Choose an empty export folder.')
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e
      }
    }
  let i = 0
  for (const [path, bytes] of entries(project)) {
    progress('Saving files · ' + ++i + '/' + paths.length)
    const segments = path.split('/')
    const filename = segments.pop()!
    let dir = root
    for (const segment of segments) dir = await dir.getDirectoryHandle(segment, { create: true })
    const file = await dir.getFileHandle(filename, { create: true })
    const stream = await file.createWritable()
    try {
      await stream.write(new Uint8Array(bytes))
      await stream.close()
    } catch (e) {
      await stream.abort().catch(() => {})
      throw e
    }
  }
  return i
}
