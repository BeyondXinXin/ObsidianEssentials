import { App, normalizePath, Vault, Workspace, WorkspaceLeaf, WorkspaceSidedock } from 'obsidian'
import coreProfile from './core-plugins.json'
import editorProfile from './editor-profile.json'
import { TREE } from './tree'
import manifest from '../theme/manifest.json'
import themeCss from '../theme/theme.css'

// The core plugin manager and theme picker use desktop internals.
interface CoreEntry {
  enabled: boolean
  enable(userAction: boolean): Promise<void>
  disable(userAction: boolean): void
}
interface DesktopApp extends App {
  vault: Vault & {
    setConfig(key: string, value: unknown): void
    saveConfig(): Promise<void>
  }
  hotkeyManager: { setHotkeys(id: string, keys: unknown[]): void, save(): Promise<void> }
  internalPlugins?: { plugins: Record<string, CoreEntry> & {
    templates?: CoreEntry & {
      loadData(): Promise<Record<string, unknown> | null>
      saveData(options: Record<string, unknown>): Promise<void>
      instance: { onExternalSettingsChange(): Promise<void> }
    }
  }, saveConfig(): Promise<void> }
  customCss?: {
    theme: string
    readThemes(reload: boolean): Promise<void>
    setTheme(name: string): void
    loadTheme(): Promise<void>
  }
}

async function hash(text: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function arrangeSidebar(workspace: Workspace, side: 'left' | 'right', types: string[], width: number) {
  const dock = side === 'left' ? workspace.leftSplit : workspace.rightSplit
  if (!(dock instanceof WorkspaceSidedock)) throw Error('此布局需要桌面侧栏')
  const leaves: WorkspaceLeaf[] = []
  workspace.iterateAllLeaves(leaf => { if (leaf.getRoot() === dock) leaves.push(leaf) })
  const matches = leaves.length === types.length && leaves.every((leaf, index) =>
    leaf.getViewState().type === types[index] && leaf.parent === leaves[0].parent)
  if (!matches) {
    for (const leaf of leaves) leaf.detach()
    leaves.length = 0
    for (const type of types) {
      const leaf = side === 'left' ? workspace.getLeftLeaf(false) : workspace.getRightLeaf(false)
      if (!leaf) throw Error('无法创建侧栏标签')
      await leaf.setViewState({ type })
      leaves.push(leaf)
    }
  }
  dock.expand()
  ;(dock as WorkspaceSidedock & { setSize(width: number): void }).setSize(width)
  await workspace.revealLeaf(leaves[leaves.length - 1])
}

export async function applyVaultProfile(host: App, previousHash?: string): Promise<string> {
  const app = host as DesktopApp
  const { internalPlugins: core, customCss: appearance } = app
  if (!appearance?.readThemes || !appearance.setTheme || !appearance.loadTheme || !core?.plugins || !core.saveConfig)
    throw Error('当前 Obsidian 版本不支持配置主题与核心插件')
  if (!app.vault.setConfig || !app.vault.saveConfig || !app.hotkeyManager?.setHotkeys)
    throw Error('当前 Obsidian 版本不支持应用此预设')

  const { adapter, configDir } = app.vault
  const themes = normalizePath(configDir + '/themes')
  const folder = themes + '/' + manifest.name
  const cssPath = folder + '/theme.css'
  const manifestPath = folder + '/manifest.json'
  for (const path of [themes, folder]) {
    if (!await adapter.exists(path)) await adapter.mkdir(path)
  }
  const hasManifest = await adapter.exists(manifestPath)
  if (hasManifest) {
    const existing: unknown = JSON.parse(await adapter.read(manifestPath))
    if (!existing || typeof existing !== 'object' || !('name' in existing) || existing.name !== manifest.name) {
      throw Error('主题目录中有其他主题：' + folder)
    }
  }
  const current = await adapter.exists(cssPath) ? await adapter.read(cssPath) : null
  // Refresh shipped CSS on upgrade only if the user has kept the bundled copy.
  if (current === null || (previousHash && await hash(current) === previousHash)) {
    await adapter.write(cssPath, themeCss)
  }
  if (!hasManifest) await adapter.write(manifestPath, JSON.stringify(manifest, null, 2))
  await appearance.readThemes(false)
  appearance.setTheme(manifest.name)
  await appearance.loadTheme()

  const mainLeaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)
  for (const [id, enabled] of Object.entries(coreProfile)) {
    const entry = core.plugins[id]
    if (!entry || entry.enabled === enabled) continue
    if (enabled) await entry.enable(true)
    else entry.disable(true)
  }
  await core.saveConfig()
  const appearanceProfile = { theme: 'obsidian', showViewHeader: false, showRibbon: false, accentColor: '', nativeMenus: false, translucency: false }
  for (const [key, value] of Object.entries({ ...editorProfile, ...appearanceProfile })) app.vault.setConfig(key, value)
  await app.vault.saveConfig()
  for (const command of ['editor:toggle-comments', 'command-palette:open']) app.hotkeyManager.setHotkeys(command, [])
  await app.hotkeyManager.save()
  const templates = core.plugins.templates
  if (templates) {
    const options = await templates.loadData()
    await templates.saveData({ ...options, folder: '模板' })
    await templates.instance.onExternalSettingsChange()
  }
  await arrangeSidebar(app.workspace, 'left', ['search', TREE], 295)
  await arrangeSidebar(app.workspace, 'right', ['outline'], 254)
  if (mainLeaf?.getRoot() === app.workspace.rootSplit) app.workspace.setActiveLeaf(mainLeaf, { focus: false })
  app.workspace.requestSaveLayout()
  return BUNDLED_THEME_HASH
}
