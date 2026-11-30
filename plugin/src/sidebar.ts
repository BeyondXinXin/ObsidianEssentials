import { App, Notice, setIcon } from 'obsidian'
import type Essentials from './main'
import { TREE } from './tree'

export function installSidebar(plugin: Essentials) {
  const { app } = plugin
  const { workspace } = app
  const bar = createEl('nav', { cls: 'oe-sidebar-nav', attr: { 'aria-label': '仓库导航' } })
  function command(id: string, label: string) {
    const registry = (app as App & { commands: { executeCommandById(id: string): boolean } }).commands
    if (!registry.executeCommandById(id)) new Notice('当前无法打开' + label)
  }
  function button(label: string, icon: string, action: () => void) {
    const el = bar.createEl('button', { cls: 'clickable-icon', attr: { type: 'button', 'aria-label': label } })
    setIcon(el, icon)
    el.onclick = action
    return el
  }
  const projects = button('项目', 'folder-tree', () => { void workspace.ensureSideLeaf(TREE, 'left', { active: true }) })
  const search = button('搜索', 'search', () => command('global-search:open', '搜索'))
  button('管理仓库', 'vault', () => command('app:open-vault', '管理仓库'))
  const push = button('无脑推送', 'cloud-upload', () => {
    push.disabled = true
    void plugin.push().finally(() => { push.disabled = false })
  })
  button('设置', 'settings', () => command('app:open-settings', '设置'))

  let dock: HTMLElement | null = null
  let header: HTMLElement | null = null
  let active: string | undefined

  function syncActiveTab() {
    const next = header?.querySelector<HTMLElement>('.workspace-tab-header.is-active')?.dataset.type
    if (active === next && projects.hasAttribute('aria-pressed')) return
    active = next
    projects.setAttribute('aria-pressed', String(active === TREE))
    search.setAttribute('aria-pressed', String(active === 'search'))
  }

  function syncLayout() {
    const nextDock = workspace.containerEl.querySelector<HTMLElement>('.mod-left-split')
    if (dock !== nextDock) {
      dock?.classList.remove('oe-sidebar-installed')
      dock = nextDock
      dock?.classList.add('oe-sidebar-installed')
    }
    const nextHeader = dock?.querySelector<HTMLElement>('.workspace-tabs > .workspace-tab-header-container') ?? null
    if (header !== nextHeader) {
      header?.classList.remove('oe-sidebar-tabs-hidden')
      header = nextHeader
    }
    if (header) {
      if (bar.nextElementSibling !== header) header.before(bar)
      header.classList.toggle('oe-sidebar-tabs-hidden', !header.querySelector(
        '.workspace-tab-header:not([data-type="search"], [data-type="' + TREE + '"])',
      ))
    } else if (dock && bar.parentElement !== dock) {
      dock.prepend(bar)
    } else if (!dock) {
      bar.remove()
    }
    syncActiveTab()
  }

  plugin.registerEvent(workspace.on('layout-change', syncLayout))
  plugin.registerEvent(workspace.on('active-leaf-change', syncActiveTab))
  plugin.register(() => {
    bar.remove()
    dock?.classList.remove('oe-sidebar-installed')
    header?.classList.remove('oe-sidebar-tabs-hidden')
  })
  syncLayout()

  const status = workspace.rootSplit.win.document.querySelector<HTMLElement>('.status-bar')
  if (!status) return
  const visibleItem = ':scope > :not(:empty, [hidden], .is-hidden, [style*="display: none"], .plugin-editor-status, .plugin-cmenu-plugin, .plugin-obsidian-git, .plugin-editor-width-slider, .plugin-editing-toolbar)'
  const syncStatusBar = () => status.classList.toggle('oe-status-empty', status.querySelector(visibleItem) === null)

  // Only direct status items can change whether the bar has visible content.
  const observer = new MutationObserver(records => {
    if (records.some(({ target, type }) => type === 'characterData'
      ? target.parentNode?.parentNode === status
      : target.parentNode === status || (target === status && type === 'childList'))) syncStatusBar()
  })
  observer.observe(status, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden', 'style'] })
  plugin.register(() => {
    observer.disconnect()
    status.classList.remove('oe-status-empty')
  })
  syncStatusBar()
}
