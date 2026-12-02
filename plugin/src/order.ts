import { orderFile } from './order-file.ts'

export interface TreeState {
  order: Record<string, string[]>
  expanded: string[]
  colors: Record<string, string>
}

const nameCollator = new Intl.Collator('zh-CN', { numeric: true })
const hidden = ['css', 'index.md', 'push.bat', 'script', 'push.sh', 'decrypt_all.cmd']

export function isProjectPath(path: string) {
  return path !== orderFile && !path.startsWith('.') && !hidden.some(prefix => path.startsWith(prefix)) && !/(?:\.mdb|_assets|_blocks)(?:\/|$)/.test(path)
}

export function sorted<T extends { name: string }>(children: readonly T[], names: readonly string[] = []): T[] {
  if (!names.length) return [...children].sort((a, b) => nameCollator.compare(a.name, b.name))
  const ranks = new Map(names.map((name, index) => [name, index]))
  // make.md assigns -1 to entries that have not been ranked yet.
  return [...children].sort((a, b) =>
    (ranks.get(a.name) ?? -1) - (ranks.get(b.name) ?? -1) ||
    nameCollator.compare(a.name, b.name))
}

interface ProjectItem { path: string; name: string }
interface ProjectFolder<T extends ProjectItem = ProjectItem> { path: string; children: readonly T[] }

export function projectChildren<T extends ProjectItem>(folder: ProjectFolder<T>, order: TreeState['order']) {
  const names = Object.hasOwn(order, folder.path) ? order[folder.path] : []
  if (!names.length) return sorted(folder.children.filter(item => isProjectPath(item.path)))

  const remaining = new Map<string, T>()
  for (const item of folder.children) {
    if (isProjectPath(item.path)) remaining.set(item.name, item)
  }
  const ranked: T[] = []
  // Read from the end so the last occurrence wins in older order lists.
  for (let i = names.length - 1; i >= 0; i--) {
    const item = remaining.get(names[i])
    if (!item) continue
    ranked.push(item)
    remaining.delete(names[i])
  }
  const result = [...remaining.values()].sort((a, b) => nameCollator.compare(a.name, b.name))
  for (let i = ranked.length - 1; i >= 0; i--) result.push(ranked[i])
  return result
}

export function syncOrder(state: TreeState, folders: readonly ProjectFolder[], full = false) {
  const stale = full ? new Set(Object.keys(state.order)) : undefined
  const updates: [string, string[]][] = []
  for (const folder of folders) {
    if (!isProjectPath(folder.path)) continue
    stale?.delete(folder.path)
    const previous = Object.hasOwn(state.order, folder.path) ? state.order[folder.path] : undefined
    // File watcher events for a checkout can arrive one by one. A later create
    // may already have a rank in the downloaded order.
    let names = projectChildren(folder, state.order).map(child => child.name)
    if (!full && previous) {
      const ranked = new Set(previous)
      names = [...names.filter(name => !ranked.has(name)), ...previous]
    }
    if (previous?.length === names.length && names.every((name, i) => name === previous[i])) continue
    updates.push([folder.path, names])
  }
  if (!updates.length && !stale?.size) return false
  state.order = { ...state.order, ...Object.fromEntries(updates) }
  for (const path of stale ?? []) delete state.order[path]
  return true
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
