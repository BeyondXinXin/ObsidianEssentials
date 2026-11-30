import { App, MarkdownView, Notice, setIcon } from 'obsidian'
import { numberHeadings } from './headings'
import { textMenu } from './text-menu'

interface HostCommands { commands: { executeCommandById(id: string): boolean } }
type Mode = 'reading' | 'source' | 'live'

export class Toolbar {
  private element?: HTMLElement
  private host?: MarkdownView
  private mode?: Mode

  constructor(readonly app: App, private cycleWidth: () => void) {}

  remove() {
    this.element?.remove()
    this.element = undefined
    this.host = undefined
  }

  private async toggleMode(view: MarkdownView) {
    const file = view.file
    const state = view.leaf.getViewState()
    try {
      await view.leaf.setViewState({
        ...state,
        state: { ...state.state, mode: 'source', source: !state.state?.source },
      }, view.getEphemeralState())
      if (this.host === view && view.file === file) {
        view.editor.focus()
        this.refresh()
      }
    } catch (error) {
      new Notice('切换编辑模式失败：' + String(error))
    }
  }

  refresh() {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView)
    if (!view?.file) { this.remove(); return }
    const mode: Mode = view.getMode() === 'preview' ? 'reading' : view.getState().source ? 'source' : 'live'
    if (this.host === view && this.mode === mode && this.element?.isConnected) return
    this.remove()
    this.host = view
    this.mode = mode
    const bar = view.containerEl.createDiv({ cls: 'oe-toolbar', attr: { role: 'toolbar', 'aria-label': '编辑工具栏' } })
    this.element = bar
    const button = (icon: string, label: string, run: (event: MouseEvent) => void) => {
      const el = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label, type: 'button' } })
      setIcon(el, icon)
      el.onmousedown = event => event.preventDefault()
      el.onclick = run
    }
    if (mode !== 'reading') {
      button(mode === 'source' ? 'code-xml' : 'pencil-line', '源码模式/实时预览切换', () => { void this.toggleMode(view) })
      button('case-sensitive', '文本工具', event => textMenu(this.app, view, event))
    }
    button('move-horizontal', '页面宽度', this.cycleWidth)
    if (mode === 'reading') return

    bar.createSpan({ cls: 'oe-divider', attr: { 'aria-hidden': 'true' } })
    const editor = view.editor
    const command = (icon: string, label: string, ...ids: string[]) => button(icon, label, () => {
      editor.focus()
      const registry = (this.app as App & HostCommands).commands
      if (!ids.some(id => registry?.executeCommandById(id))) new Notice('当前编辑器无法执行「' + label + '」')
    })
    command('table', '插入表格', 'editor:insert-table')
    command('code', '行内代码', 'editor:toggle-code')
    command('square-code', '插入代码块', 'editor:insert-codeblock')
    command('file-input', '插入模板', 'insert-template', 'templates:insert-template')
    button('list-ordered', '标题编号', () => { editor.focus(); numberHeadings(editor, false) })
    button('list-x', '取消标题编号', () => { editor.focus(); numberHeadings(editor, true) })
  }
}
