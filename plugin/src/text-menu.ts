import { App, MarkdownView, Menu, Notice } from 'obsidian'
import { ask } from './dialog'
import { TextFormats } from './text-formats'

export function textMenu(app: App, view: MarkdownView, event: MouseEvent) {
  const editor = view.editor
  const menu = new Menu()
  async function run(action: () => void | Promise<void>) {
    try {
      editor.focus()
      await action()
    } catch (error) {
      new Notice(String(error))
    }
  }
  function item(title: string, action: () => void | Promise<void>) {
    menu.addItem(entry => entry.setTitle(title).onClick(() => { void run(action) }))
  }
  function transform(fn: (text: string) => string, whole = false) {
    const selection = editor.getSelection()
    if (selection && !whole) editor.replaceSelection(fn(selection))
    else if (whole) editor.replaceRange(fn(editor.getValue()), { line: 0, ch: 0 }, editor.offsetToPos(editor.getValue().length))
    else new Notice('请先选择文本')
  }
  function fields(title: string, inputs: [string, string][], apply: (text: string, values: string[]) => string, whole = false) {
    item(title, () => {
      const file = view.file
      const original = editor.getValue()
      const from = editor.getCursor('from'), to = editor.getCursor('to')
      ask(app, title, inputs, values => {
        if (view.file !== file || editor.getValue() !== original) throw Error('笔记已变化，请重新选择')
        editor.setSelection(from, to)
        transform(text => apply(text, values), whole || (title === '添加前后缀' && !editor.somethingSelected()))
      })
    })
  }
  item('复制纯文本', async () => {
    const selected = editor.getSelection()
    if (!selected) return void new Notice('请先选择文本')
    const plain = selected.replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, alias: string | undefined) => alias ?? target)
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+(?:\[[ xX]\]\s+)?)/gm, '')
      .replace(/(\*\*|__|~~|==|\*|_|`)([^\n]+?)\1/g, '$2').replace(/<\/?[a-z][^>]*>/gi, '')
    await navigator.clipboard.writeText(plain)
    new Notice('已复制纯文本')
  })
  item('全角与半角转换', () => TextFormats.smartTypography(editor))
  menu.addSeparator()
  item('插入空行', () => transform(s => s.replace(/([^\n])\n(?=[^\n])/g, '$1\n\n'), true))
  item('删除空行', () => transform(s => s.split('\n').filter(line => line.trim()).join('\n')))
  item('拆分行', () => TextFormats.splitLines(editor))
  fields('合并行', [['分隔符（留空自动识别）', '']], (s, [sep]) => {
    const lines = s.split('\n').map(line => line.trim())
    if (sep) return lines.filter(Boolean).join(sep)
    return lines.join('\n').replace(/(?<=[\u3400-\u9fff])\n(?=[\u3400-\u9fff])/g, '').replace(/(?<!\n)\n(?!\n)/g, ' ')
  })
  item('按行去重', () => transform(s => {
    const seen = new Set<string>()
    return s.split('\n').filter(line => {
      const key = line.trim()
      if (!key) return true
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }).join('\n')
  }))
  menu.addSeparator()
  fields('添加前后缀', [['前缀', ''], ['后缀', '']], (s, [prefix, suffix]) =>
    s.split('\n').map(line => line.trim() ? prefix + line + suffix : line).join('\n'))
  fields('行编号', [['起始值', '1'], ['步长', '1'], ['分隔符', '. ']], (s, [start, step, sep]) => {
    if (![start, step].every(n => /^-?\d+$/.test(n))) throw Error('起始值和步长须为整数')
    let n = Number(start)
    return s.split('\n').map(line => {
      if (!line.trim()) return line
      const result = n + sep + line.replace(/^\s*\d+[.)）、]\s*/, '')
      n += Number(step)
      return result
    }).join('\n')
  })
  item('清除行首尾空白', () => transform(s => s.split('\n').map(line => line.trim()).join('\n')))
  item('压缩连续空格', () => transform(s => s.replace(/[ \u3000]+/g, ' ')))
  item('移除所有空格', () => transform(s => s.replace(/[ \u3000\t]+/g, '')))
  menu.addSeparator()
  item('列表转表格', () => TextFormats.convertListToTableMultiDim(editor))
  item('表格转列表', () => TextFormats.convertTableToList(editor))
  fields('提取全文中标记之间的文字', [['开始标记', '['], ['结束标记', ']']], (s, [start, end]) => {
    if (!start || !end) throw Error('请输入两个标记')
    const matches: string[] = []
    let offset = 0
    while (offset < s.length) {
      const open = s.indexOf(start, offset)
      if (open < 0) break
      const close = s.indexOf(end, open + start.length)
      if (close < 0) break
      matches.push(s.slice(open + start.length, close))
      offset = close + end.length
    }
    if (!matches.length) throw Error('没有匹配的文本')
    return matches.join('\n')
  }, true)
  menu.showAtMouseEvent(event)
}
