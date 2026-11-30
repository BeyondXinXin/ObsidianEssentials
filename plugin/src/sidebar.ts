import { App, Notice, setIcon } from 'obsidian'
import type Essentials from './main'
import { TREE } from './tree'

export function installSidebar(plugin: Essentials) {
  const { app } = plugin
  const { workspace } = app
  const bar = document.createElement('nav')
  bar.className = 'oe-sidebar-nav'
  bar.ariaLabel = '仓库导航'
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
  const push = button('无脑推送', 'cloud-upload', async () => {
    push.disabled = true
    try { await plugin.push() } finally { push.disabled = false }
  })
  button('设置', 'settings', () => command('app:open-settings', '设置'))

  function sync() {
    const dock = document.querySelector<HTMLElement>('.workspace .mod-left-split')
    if (!dock) return
    const header = dock.querySelector<HTMLElement>('.workspace-tabs > .workspace-tab-header-container')
    if (header && bar.nextElementSibling !== header) header.before(bar)
    if (!header && bar.parentElement !== dock) dock.prepend(bar)
    const active = header?.querySelector<HTMLElement>('.workspace-tab-header.is-active')?.dataset.type
    projects.setAttribute('aria-pressed', String(active === TREE))
    search.setAttribute('aria-pressed', String(active === 'search'))
  }
  plugin.registerEvent(workspace.on('layout-change', sync))
  plugin.registerEvent(workspace.on('active-leaf-change', sync))
  plugin.register(() => bar.remove())
  sync()
}
