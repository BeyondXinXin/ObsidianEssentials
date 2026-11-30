import { FileSystemAdapter, MarkdownView, Notice, Plugin, PluginSettingTab, requestUrl, TAbstractFile, TFolder, Vault, type SettingDefinitionItem } from 'obsidian'
import { numberHeadings } from './headings'
import { changePath, isProjectPath, syncOrder, type TreeState } from './order'
import { ProjectTree, TREE } from './tree'
import { Toolbar } from './toolbar'
import { applyVaultProfile } from './vault-profile'
import { pushVault } from './push'
import { installSidebar } from './sidebar'
import { installPageWidth, type PageWidth } from './page-width'
import { latestReleaseApi, updateAvailable } from './release'

type State = TreeState & { width: PageWidth, appliedThemeHash?: string }

export default class Essentials extends Plugin {
  state: State = { order: {}, expanded: [], colors: {}, width: 700 }
  private saving = Promise.resolve()
  private saveQueued = false
  private renderFrame: number | null = null
  private pushing = false
  applyingProfile = false

  async onload() {
    const stored: unknown = await this.loadData()
    if (stored && typeof stored === 'object') {
      const { order, expanded, colors, width, appliedThemeHash } = stored as Partial<Record<keyof State, unknown>>
      const strings = (value: unknown): value is string[] =>
        Array.isArray(value) && (value as unknown[]).every(item => typeof item === 'string')
      if (order && typeof order === 'object' && !Array.isArray(order)) {
        this.state.order = Object.fromEntries(Object.entries(order as Record<string, unknown>).filter((entry): entry is [string, string[]] => strings(entry[1])))
      }
      if (strings(expanded)) this.state.expanded = expanded
      if (colors && typeof colors === 'object' && !Array.isArray(colors)) {
        this.state.colors = Object.fromEntries(Object.entries(colors as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
      }
      if (width === 900 || width === 'full') this.state.width = width
      if (typeof appliedThemeHash === 'string') this.state.appliedThemeHash = appliedThemeHash
    }
    this.addSettingTab(new EssentialsSettings(this))
    this.registerView(TREE, leaf => new ProjectTree(leaf, this))
    this.addCommand({ id: 'projects', name: '打开项目树', callback: () => { void this.app.workspace.ensureSideLeaf(TREE, 'left') } })
    this.addCommand({ id: 'number-headings', name: '标题编号', editorCallback: editor => numberHeadings(editor, false) })
    this.addCommand({ id: 'remove-numbering', name: '取消标题编号', editorCallback: editor => numberHeadings(editor, true) })
    const { vault, workspace } = this.app
    let unloaded = false
    let toolbarFrame: number | null = null
    this.register(() => {
      unloaded = true
      if (this.renderFrame !== null) workspace.rootSplit.win.cancelAnimationFrame(this.renderFrame)
      if (toolbarFrame !== null) workspace.rootSplit.win.cancelAnimationFrame(toolbarFrame)
    })
    workspace.onLayoutReady(() => {
      if (unloaded) return
      if (syncOrder(this.state, vault.getAllFolders(true), true)) this.persist()
      installSidebar(this)
      const toolbar = new Toolbar(this.app, installPageWidth(this))
      this.register(() => toolbar.remove())
      const win = workspace.rootSplit.win
      const refreshToolbar = () => {
        if (toolbarFrame !== null) return
        toolbarFrame = win.requestAnimationFrame(() => {
          toolbarFrame = null
          toolbar.refresh()
        })
      }
      this.registerEvent(workspace.on('layout-change', refreshToolbar))
      this.registerEvent(workspace.on('active-leaf-change', refreshToolbar))
      this.registerEvent(workspace.on('file-open', refreshToolbar))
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
  private checking = false
  private updateStatus = ''
  private release: ReturnType<typeof updateAvailable> = null

  constructor(readonly plugin: Essentials) { super(plugin.app, plugin) }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        name: '插件版本',
        aliases: ['检查更新', 'GitHub'],
        desc: ['v' + this.plugin.manifest.version, this.updateStatus].filter(Boolean).join(' · '),
        render: setting => {
          if (this.release) {
            setting.controlEl.createEl('a', {
              text: '下载更新',
              cls: 'external-link',
              href: this.release.url,
              attr: { target: '_blank', rel: 'noopener' },
            })
          }
          setting.addButton(button => button
            .setButtonText(this.checking ? '检查中…' : '检查更新')
            .setDisabled(this.checking)
            .onClick(() => { void this.checkForUpdate() }))
        },
      },
      {
        name: 'MyNote 预设',
        aliases: ['应用我的配置'],
        desc: '应用主题和布局，并关闭同步、文件恢复和删除确认。',
        render: setting => {
          setting.addButton(button => button
            .setButtonText(this.plugin.applyingProfile ? '正在应用…' : '应用')
            .setDisabled(this.plugin.applyingProfile)
            .onClick(() => {
              const applying = this.plugin.applyProfile()
              this.update()
              void applying.finally(() => this.update())
            }))
        },
      },
    ]
  }

  private async checkForUpdate() {
    if (this.checking) return
    this.checking = true
    this.release = null
    this.updateStatus = ''
    this.update()
    try {
      const response = await requestUrl({
        url: latestReleaseApi,
        headers: { Accept: 'application/vnd.github+json' },
        throw: false,
      })
      if (response.status !== 200) throw Error('GitHub HTTP ' + response.status)
      this.release = updateAvailable(response.json, this.plugin.manifest.version)
      this.updateStatus = this.release ? '可下载 v' + this.release.version : '已是最新版本'
    } catch {
      this.updateStatus = '检查失败，请稍后重试'
    } finally {
      this.checking = false
      this.update()
    }
  }
}
