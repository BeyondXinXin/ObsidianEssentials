import { ButtonComponent, FileSystemAdapter, MarkdownView, Notice, Plugin, PluginSettingTab, TAbstractFile, TFolder, Vault } from 'obsidian'
import { numberHeadings } from './headings'
import { changePath, isProjectPath, syncOrder, type TreeState } from './order'
import { ProjectTree, TREE } from './tree'
import { Toolbar } from './toolbar'
import { applyVaultProfile } from './vault-profile'
import { pushVault } from './push'
import { installSidebar } from './sidebar'
import { installPageWidth, type PageWidth } from './page-width'

export default class Essentials extends Plugin {
  state: TreeState & { width: PageWidth, appliedThemeHash?: string } = { order: {}, expanded: [], colors: {}, width: 700 }
  private saving = Promise.resolve()
  private saveQueued = false
  private renderFrame: number | null = null
  private pushing = false
  applyingProfile = false

  async onload() {
    const stored = await this.loadData()
    const width = stored?.width === 900 || stored?.width === 'full' ? stored.width : 700
    this.state = { ...this.state, ...stored, width }
    this.addSettingTab(new EssentialsSettings(this))
    this.registerView(TREE, leaf => new ProjectTree(leaf, this))
    this.addCommand({ id: 'projects', name: '打开项目树', callback: () => { void this.app.workspace.ensureSideLeaf(TREE, 'left') } })
    this.addCommand({ id: 'number-headings', name: '标题编号', editorCallback: editor => numberHeadings(editor, false) })
    this.addCommand({ id: 'remove-numbering', name: '取消标题编号', editorCallback: editor => numberHeadings(editor, true) })
    const { vault, workspace } = this.app
    let unloaded = false
    this.register(() => {
      unloaded = true
      if (this.renderFrame !== null) workspace.rootSplit.win.cancelAnimationFrame(this.renderFrame)
    })
    workspace.onLayoutReady(() => {
      if (unloaded) return
      if (syncOrder(this.state, vault.getAllFolders(true), true)) this.persist()
      installSidebar(this)
      const toolbar = new Toolbar(this.app, installPageWidth(this))
      this.register(() => toolbar.remove())
      this.registerEvent(workspace.on('layout-change', () => toolbar.refresh()))
      this.registerEvent(workspace.on('active-leaf-change', () => toolbar.refresh()))
      this.registerEvent(workspace.on('file-open', () => toolbar.refresh()))
      this.registerEvent(vault.on('create', file => this.syncProjectFile(file)))
      this.registerEvent(vault.on('rename', (file, old) => this.syncProjectFile(file, old)))
      this.registerEvent(vault.on('delete', file => {
        if (changePath(this.state, file.path, undefined, file instanceof TFolder)) this.changed()
      }))
      toolbar.refresh()
    })
  }

  private syncProjectFile(file: TAbstractFile, oldPath?: string) {
    const visible = isProjectPath(file.path)
    const moved = oldPath !== undefined && changePath(this.state, oldPath, visible ? file.path : undefined, file instanceof TFolder)
    const folders: TFolder[] = []
    if (visible && file.parent) folders.push(file.parent)
    if (visible && file instanceof TFolder) {
      Vault.recurseChildren(file, child => {
        if (child instanceof TFolder) folders.push(child)
      })
    }
    if (syncOrder(this.state, folders) || moved) this.changed()
  }

  async applyProfile() {
    if (this.applyingProfile) return
    this.applyingProfile = true
    try {
      this.state.appliedThemeHash = await applyVaultProfile(this.app, this.state.appliedThemeHash)
      this.persist()
      new Notice('已应用 MyNote 配置')
    } catch (error) {
      new Notice('仓库预设应用失败：' + String(error))
    } finally {
      this.applyingProfile = false
    }
  }

  async push() {
    if (this.pushing) return void new Notice('正在推送此笔记库')
    const adapter = this.app.vault.adapter
    if (!(adapter instanceof FileSystemAdapter)) return void new Notice('推送需要本地笔记库')
    this.pushing = true
    const progress = new Notice('正在提交并推送…', 0)
    try {
      for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
        if (leaf.view instanceof MarkdownView && leaf.view.file) await leaf.view.save()
      }
      await this.saving
      new Notice(await pushVault(adapter.getBasePath()))
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error), 10000)
    } finally {
      progress.hide()
      this.pushing = false
    }
  }

  renderTrees() {
    if (this.renderFrame !== null) return
    const workspace = this.app.workspace
    this.renderFrame = workspace.rootSplit.win.requestAnimationFrame(() => {
      this.renderFrame = null
      for (const leaf of workspace.getLeavesOfType(TREE)) {
        if (leaf.view instanceof ProjectTree) leaf.view.render()
      }
    })
  }

  changed() {
    this.renderTrees()
    this.persist()
  }

  persist() {
    if (this.saveQueued) return
    this.saveQueued = true
    this.saving = this.saving.then(() => {
      this.saveQueued = false
      return this.saveData(structuredClone(this.state))
    }).catch(error => {
      new Notice('无法保存插件设置：' + String(error))
    })
  }
}

class EssentialsSettings extends PluginSettingTab {
  constructor(readonly plugin: Essentials) { super(plugin.app, plugin) }
  display() {
    this.containerEl.empty()
    const actions = this.containerEl.createDiv({ cls: 'oe-settings-actions' })
    const button = new ButtonComponent(actions)
      .setButtonText(this.plugin.applyingProfile ? '正在应用…' : '应用我的配置')
      .setDisabled(this.plugin.applyingProfile)
    button.onClick(async () => {
      button.setDisabled(true).setButtonText('正在应用…')
      try { await this.plugin.applyProfile() } finally { this.display() }
    })
  }
}
