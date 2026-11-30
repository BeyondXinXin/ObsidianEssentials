import { ItemView, Menu, Notice, setIcon, TAbstractFile, TFile, TFolder, WorkspaceLeaf } from 'obsidian'
import type Essentials from './main'
import { ask } from './dialog'
import { reordered, sorted } from './order'

export const TREE = 'essentials-project-tree'
const hidden = ['css', 'index.md', 'push.bat', 'script', 'push.sh', 'decrypt_all.cmd']
const suffixes = ['.mdb', '_assets', '_blocks']
const transfer = 'application/x-essentials-path'

function childPath(folder: TFolder, name: string) {
  if (!name.trim() || /[\\/:*?"<>|]/.test(name) || /^\.+$/.test(name) || /[ .]$/.test(name)) throw Error('请输入有效名称')
  return folder.isRoot() ? name : folder.path + '/' + name
}

export class ProjectTree extends ItemView {
  private list!: HTMLElement
  constructor(leaf: WorkspaceLeaf, readonly plugin: Essentials) { super(leaf) }
  getViewType() { return TREE }
  getDisplayText() { return '项目' }
  getIcon() { return 'folder-tree' }

  async onOpen() {
    this.contentEl.addClass('oe-tree')
    this.registerDomEvent(this.contentEl, 'contextmenu', event => this.context(event))
    this.list = this.contentEl.createDiv()
    // Focusing the sidebar happens between mousedown and click. Keep the row in the DOM.
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.highlightActiveFile()))
    this.registerEvent(this.app.workspace.on('file-open', () => this.highlightActiveFile()))
    this.render()
  }

  private highlightActiveFile() {
    this.list.querySelector('.oe-row.is-active')?.removeClass('is-active')
    const file = this.app.workspace.getActiveFile()
    if (file) this.list.querySelector(`[data-path="${CSS.escape(file.path)}"]`)?.addClass('is-active')
  }

  create(folder: TFolder, directory: boolean) {
    ask(this.app, directory ? '新建文件夹' : '新建笔记', [['名称', '']], async ([name]) => {
      const path = childPath(folder, name.trim())
      if (directory) await this.app.vault.createFolder(path)
      else await this.app.workspace.getLeaf(false).openFile(await this.app.vault.create(path.endsWith('.md') ? path : path + '.md', ''))
      if (!folder.isRoot() && !this.plugin.state.expanded.includes(folder.path)) this.toggle(folder)
    })
  }
  toggle(folder: TFolder) {
    const { state } = this.plugin
    state.expanded = state.expanded.includes(folder.path)
      ? state.expanded.filter(path => path !== folder.path) : [...state.expanded, folder.path]
    this.plugin.changed()
  }

  children(folder: TFolder) {
    const order = this.plugin.state.order
    return sorted(folder.children.filter(item => !hidden.some(prefix => item.path.startsWith(prefix)) && !suffixes.some(ext => item.path.endsWith(ext))),
      Object.hasOwn(order, folder.path) ? order[folder.path] : [])
  }

  render() {
    if (!this.list) return
    const active = this.contentEl.ownerDocument.activeElement
    const focusPath = active instanceof HTMLElement && this.contentEl.contains(active) ? active.dataset.path : undefined
    const expandedFolders = new Set(this.plugin.state.expanded)
    const list = this.list.cloneNode(false) as HTMLElement
    const renderFolder = (folder: TFolder, container: HTMLElement) => {
      for (const item of this.children(folder)) {
        const isFolder = item instanceof TFolder
        const expanded = isFolder && expandedFolders.has(item.path)
        const row = container.createEl('button', { cls: 'oe-row', attr: { 'data-path': item.path, draggable: 'true' } })
        if (isFolder) row.setAttribute('aria-expanded', String(expanded))
        const icon = row.createSpan({ cls: 'oe-icon' })
        setIcon(icon, isFolder ? (expanded ? 'folder-open' : 'folder') : 'file-text')
        const color = this.plugin.state.colors[item.path]
        if (typeof color === 'string') icon.style.color = color
        row.createSpan({ text: item instanceof TFile && item.extension === 'md' ? item.basename : item.name })
        row.onclick = event => {
          if (isFolder) this.toggle(item)
          else if (item instanceof TFile) void this.app.workspace.getLeaf(event.ctrlKey || event.metaKey ? 'tab' : false).openFile(item)
        }
        row.oncontextmenu = event => this.context(event, item)
        row.ondragstart = event => {
          event.dataTransfer?.setData(transfer, item.path)
          if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
        }
        const placement = (event: DragEvent) => {
          const rect = row.getBoundingClientRect()
          const position = (event.clientY - rect.top) / rect.height
          return isFolder && position > 0.3 && position < 0.7 ? 'inside' : position > 0.5 ? 'after' : 'before'
        }
        row.ondragover = event => {
          if (!event.dataTransfer?.types.includes(transfer)) return
          event.preventDefault()
          row.dataset.drop = placement(event)
        }
        row.ondragleave = () => { delete row.dataset.drop }
        row.ondrop = event => {
          event.preventDefault()
          delete row.dataset.drop
          const source = this.app.vault.getAbstractFileByPath(event.dataTransfer?.getData(transfer) ?? '')
          if (source) void this.drop(source, item, placement(event)).catch(error => new Notice(String(error)))
        }
        if (isFolder && expanded) renderFolder(item, container.createDiv({ cls: 'oe-children' }))
      }
    }
    renderFolder(this.app.vault.getRoot(), list)
    this.list.replaceWith(list)
    this.list = list
    this.highlightActiveFile()
    if (focusPath) this.contentEl.querySelector<HTMLElement>('[data-path="' + CSS.escape(focusPath) + '"]')?.focus({ preventScroll: true })
  }

  async drop(source: TAbstractFile, target: TAbstractFile, placement: string) {
    const inside = placement === 'inside' && target instanceof TFolder
    const parent = inside ? target : target.parent
    if (!parent || source === target || parent.path === source.path || parent.path.startsWith(source.path + '/')) return
    if (source.parent !== parent) {
      const dest = childPath(parent, source.name)
      if (this.app.vault.getAbstractFileByPath(dest)) throw Error('目标文件夹已有同名项目')
      await this.app.fileManager.renameFile(source, dest)
    }
    const names = this.children(parent).map(item => item.name)
    const order = inside ? [...names.filter(name => name !== source.name), source.name] :
      reordered(names, source.name, target.name, placement === 'after')
    this.plugin.state.order = { ...this.plugin.state.order, [parent.path]: order }
    if (inside && !this.plugin.state.expanded.includes(parent.path)) this.plugin.state.expanded.push(parent.path)
    this.plugin.changed()
  }

  context(event: MouseEvent, item?: TAbstractFile) {
    event.preventDefault()
    event.stopPropagation()
    const menu = new Menu()
    const target = item ?? this.app.vault.getRoot()
    if (target instanceof TFolder) {
      menu.addItem(entry => entry.setTitle('新建笔记').setIcon('file-plus').onClick(() => this.create(target, false)))
      menu.addItem(entry => entry.setTitle('新建文件夹').setIcon('folder-plus').onClick(() => this.create(target, true)))
    }
    if (item) {
      menu.addItem(entry => entry.setTitle('重命名').setIcon('pencil').onClick(() => {
        ask(this.app, '重命名', [['名称', item.name]], async ([name]) => {
          if (item.parent && item.name !== name) await this.app.fileManager.renameFile(item, childPath(item.parent, name))
        })
      }))
      menu.addItem(entry => entry.setTitle('移至回收站').setIcon('trash-2').onClick(() => this.app.fileManager.promptForDeletion(item)))
      this.app.workspace.trigger('file-menu', menu, item, TREE, this.leaf)
    }
    menu.showAtMouseEvent(event)
  }
}
