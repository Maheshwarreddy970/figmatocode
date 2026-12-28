/** Presentation-only cleanup: keep existing layout and bindings intact. */
export function readableContent(
  catalog: any,
  files: Record<string, string>,
  modules: Map<string, string>,
) {
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  function section(data: Record<string, any>, prefix: string, paths: string[]) {
    for (const [old, single, plural] of [
      ['headings', 'title', 'titleParts'],
      ['copy', 'text', 'paragraphs'],
      ['quotes', 'quote', 'quotes'],
    ] as const) {
      const list = data[old]
      if (!Array.isArray(list) || !list.length || !list.every((x) => typeof x === 'string')) continue
      const key = list.length === 1 ? single : plural
      if (key === old || key in data) continue
      const pattern = new RegExp(escape(prefix + '.' + old) + '\\[(\\d+)\\]', 'g')
      // Preserve arrays accessed dynamically by an existing map or index.
      if (paths.some((path) => files[path].replace(pattern, '').includes(prefix + '.' + old))) continue
      data[key] = list.length === 1 ? list[0] : list
      delete data[old]
      for (const path of paths)
        files[path] = files[path].replace(
          pattern,
          (_, index) => prefix + '.' + key + (list.length === 1 ? '' : '[' + index + ']'),
        )
    }
  }
  for (const [key, file] of modules) {
    const page = catalog.pages[key]
    for (const [name, data] of Object.entries(page.sections))
      section(data as Record<string, any>, 'sections.' + name, [file])
    // Keep the multi-page namespace while giving metadata its own clear home.
    page.meta = { title: page.title, description: page.description || '' }
    files[file] = files[file].replace(
      /const \{ title, description, sections \} = content.pages\[/g,
      'const { meta: { title, description }, sections } = content.pages[',
    )
    // Older/custom modules may read metadata directly; retain those keys if used.
    const expression = 'content.pages[' + JSON.stringify(key) + ']'
    if (
      !files[file].includes(expression + '.title') &&
      !files[file].includes(expression + '.description')
    ) {
      delete page.title
      delete page.description
    }
  }
  for (const [name, data] of Object.entries(catalog.shared))
    section(data as Record<string, any>, 'content.shared.' + name, [...modules.values()])
  for (const file of modules.values()) {
    const counts = new Map<string, number>()
    for (const match of files[file].matchAll(/className="([^"\n]{48,})"/g))
      counts.set(match[1], (counts.get(match[1]) || 0) + 1)
    const styles: Record<string, string> = {}
    for (const [value, count] of counts) {
      if (count < 3) continue
      const name = 'group' + (Object.keys(styles).length + 1)
      styles[name] = value
      files[file] = files[file].replaceAll(
        'className="' + value + '"',
        'className={pageClasses.' + name + '}',
      )
    }
    if (Object.keys(styles).length)
      files[file] = files[file].replace(
        /(import defaultContent from [^\n]+\n)/,
        '$1\nconst pageClasses = ' + JSON.stringify(styles, null, 2) + ';\n',
      )
  }
}
