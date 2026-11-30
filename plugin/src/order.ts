export interface TreeState {
  order: Record<string, string[]>
  expanded: string[]
  colors: Record<string, string>
}

const nameCollator = new Intl.Collator('zh-CN', { numeric: true })

export function sorted<T extends { name: string }>(children: readonly T[], names: readonly string[] = []): T[] {
  const ranks = new Map(names.map((name, index) => [name, index]))
  // make.md assigns -1 to entries that have not been ranked yet.
  return [...children].sort((a, b) =>
    (ranks.get(a.name) ?? -1) - (ranks.get(b.name) ?? -1) ||
    nameCollator.compare(a.name, b.name))
}

export function reordered(names: string[], source: string, target: string, after: boolean): string[] {
  if (source === target || !names.includes(target)) return names
  const result = names.filter(name => name !== source)
  result.splice(result.indexOf(target) + Number(after), 0, source)
  return result
}

function splitPath(path: string): [string, string] {
  const slash = path.lastIndexOf('/')
  return [path.slice(0, Math.max(0, slash)) || '/', path.slice(slash + 1)]
}

export function changePath(state: TreeState, oldPath: string, next?: string, folder = true) {
  const [parent, oldName] = splitPath(oldPath)
  const [newParent, newName] = next ? splitPath(next) : ['', '']
  const siblings = Object.hasOwn(state.order, parent) ? state.order[parent] : []
  const index = siblings.indexOf(oldName)
  if (index >= 0) siblings.splice(index, 1, ...(parent === newParent ? [newName] : []))
  if (!folder) return index >= 0
  const remap = (path: string) => {
    if (path !== oldPath && !path.startsWith(oldPath + '/')) return path
    return next ? next + path.slice(oldPath.length) : ''
  }
  function mapKeys<T>(entries: [string, T][]) {
    return Object.fromEntries(entries.flatMap(([path, value]) => {
      const key = remap(path)
      return key ? [[key, value]] : []
    }))
  }
  state.order = mapKeys(Object.entries(state.order))
  state.colors = mapKeys(Object.entries(state.colors))
  state.expanded = state.expanded.map(remap).filter(Boolean)
  return true
}
