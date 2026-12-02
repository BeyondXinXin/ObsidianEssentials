import { FileSystemAdapter, MarkdownView, Notice, Plugin, PluginSettingTab, requestUrl, TAbstractFile, TFolder, Vault, type SettingDefinitionItem } from 'obsidian'
import { numberHeadings } from './headings'
import { changePath, isProjectPath, syncOrder, type TreeState } from './order'
import { ProjectTree, TREE } from './tree'
import { Toolbar } from './toolbar'
import { applyVaultProfile } from './vault-profile'
import { downloadVault, uploadVault } from './sync'
import { readOrder, strings, writeOrder } from './order-file'
import { installSidebar } from './sidebar'
import { installPageWidth, type PageWidth } from './page-width'
import { latestReleaseApi, updateAvailable } from './release'

type State = TreeState & { width: PageWidth, appliedThemeHash?: string }
type Direction = 'download' | 'upload'

export default class Essentials extends Plugin {
  state: State = { order: {}, expanded: [], colors: {}, width: 700 }
  private saving = Promise.resolve()
  private saveQueued = false
  private renderFrame: number | null = null
  private hasOrderFile = false
  private orderDirty = false
  private deferOrderWrites = false
  syncing: Direction | null = null
  applyingProfile = false

  async onload() {
    const stored: unknown = await this.loadData()
    const local = stored && typeof stored === 'object' ? stored as Partial<Record<Exclude<keyof State, 'order'>, unknown>> : {}
    const { expanded, colors, width, appliedThemeHash } = local
    if (strings(expanded)) this.state.expanded = expanded
    if (colors && typeof colors === 'object' && !Array.isArray(colors)) {
      this.state.colors = Object.fromEntries(Object.entries(colors as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
    }
    if (width === 900 || width === 'full') this.state.width = width
    if (typeof appliedThemeHash === 'string') this.state.appliedThemeHash = appliedThemeHash
    try {
      const shared = await readOrder(this.app.vault.adapter)
      this.hasOrderFile = shared !== null
      this.state.order = shared ?? {}
    } catch (error) {
      new Notice('无法加载项目排序：' + String(error), 10000)
      throw error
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
      if (syncOrder(this.state, vault.getAllFolders(true), true) && this.hasOrderFile) this.persist(true)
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
        if (changePath(this.state, file.path, undefined, file instanceof TFolder)) this.changed(true)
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
    if (syncOrder(this.state, folders) || moved) this.changed(true)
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

  async sync(direction: Direction) {
    if (this.syncing) return
    const adapter = this.app.vault.adapter
    if (!(adapter instanceof FileSystemAdapter)) return void new Notice('同步需要本地笔记库')
    this.syncing = direction
    const progress = new Notice(direction === 'download' ? '正在下载…' : '正在上传…', 0)
    try {
      for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
        if (leaf.view instanceof MarkdownView && leaf.view.file) await leaf.view.save()
      }
      if (direction === 'upload' && !this.hasOrderFile) this.changed(true)
      // Flush pending edits, including saves queued while a previous write was running.
      this.persist()
      let pending
      do {
        pending = this.saving
        await pending
      } while (pending !== this.saving)
      if (direction === 'upload') {
        new Notice(await uploadVault(adapter.getBasePath()))
      } else {
        this.deferOrderWrites = true
        const result = await downloadVault(adapter.getBasePath())
        if (result.order !== undefined) {
          this.state.order = result.order ?? {}
          this.hasOrderFile = result.order !== null
          this.orderDirty = false
          this.renderTrees()
        }
        new Notice(result.message)
      }
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error), 10000)
    } finally {
      progress.hide()
      this.deferOrderWrites = false
      if (this.orderDirty && this.hasOrderFile) this.persist()
      this.syncing = null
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

  changed(orderChanged = false) {
    if (orderChanged) this.hasOrderFile = true
    this.renderTrees()
    this.persist(orderChanged)
  }

  private saveSettings() {
    const { order, ...local } = this.state
    return this.saveData(structuredClone(local))
  }

  persist(orderChanged = false) {
    this.orderDirty ||= orderChanged
    if (this.saveQueued) return
    this.saveQueued = true
    this.saving = this.saving.catch(() => {}).then(async () => {
      this.saveQueued = false
      if (this.orderDirty && !this.deferOrderWrites) {
        this.orderDirty = false
        try { await writeOrder(this.app.vault.adapter, this.state.order) }
        catch (error) { this.orderDirty = true; throw error }
      }
      await this.saveSettings()
    })
    void this.saving.catch(error => new Notice('保存失败：' + String(error)))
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
        name: '同步',
        aliases: ['下载', '上传', 'Git'],
        render: setting => {
          for (const direction of ['download', 'upload'] as const) {
            const label = direction === 'download' ? '下载' : '上传'
            setting.addButton(button => button
              .setButtonText(this.plugin.syncing === direction ? label + '中…' : label)
              .setDisabled(this.plugin.syncing !== null)
              .onClick(() => {
                const syncing = this.plugin.sync(direction)
                this.update()
                void syncing.finally(() => this.update())
              }))
          }
        },
      },
      {
        name: 'MyNote 预设',
        aliases: ['应用我的配置'],
        desc: '应用主题和布局，并关闭 Obsidian Sync、文件恢复和删除确认。',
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
