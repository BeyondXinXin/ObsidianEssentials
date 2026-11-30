/*! SPDX-License-Identifier: MPL-2.0. Adapted from PKM-er/obsidian-editing-toolbar 4.1.14, src/util/textEnhancement.ts.
 * Source and license for each release: https://github.com/BeyondXinXin/ObsidianEssentials/tags */
import { Editor, Notice } from 'obsidian'

export class TextFormats {
  static splitLines(editor: Editor) {
    const text = editor.getSelection()
    if (!text) return void new Notice('请先选择文本')
    const patterns = [/\s*\d+(?:\.\s+|、\s*)/g, /\s*(?:→|=>)\s*/g]
    const pattern = patterns.find(rule => [...text.matchAll(rule)].length > 1)
    if (pattern) {
      editor.replaceSelection(text.split(pattern).map(part => part.trim()).filter(Boolean).join('\n'))
      return
    }

    const pairs: Record<string, string> = { '"': '"', "'": "'", '“': '”', '‘': '’', '(': ')', '（': '）', '《': '》', '[': ']' }
    const delimiters = '、，,;；|·'
    const stack: string[] = []
    const counts = new Map<string, number>()
    const positions: [number, string][] = []
    for (let i = 0; i < text.length; i++) {
      const char = text[i]
      if (stack.at(-1) === char) stack.pop()
      else if (pairs[char]) stack.push(pairs[char])
      else if (!stack.length && delimiters.includes(char)) {
        counts.set(char, (counts.get(char) ?? 0) + 1)
        positions.push([i, char])
      }
    }
    const separator = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
    if (!separator) return void new Notice('未找到可拆分的分隔符')
    const result: string[] = []
    let start = 0
    for (const [i, char] of positions) {
      if (char !== separator) continue
      result.push(text.slice(start, i).trim())
      start = i + 1
    }
    result.push(text.slice(start).trim())
    editor.replaceSelection(result.filter(Boolean).join('\n'))
  }

  static smartTypography(editor: Editor) {
    const text = editor.getSelection()
    if (!text.trim()) return void new Notice('请先选择文本')
    const chinese = (text.match(/[\u3400-\u9fff]/g)?.length ?? 0) > text.length * 0.1
    const ascii = ',.;:?!()', wide = '，。；：？！（）'
    // Keep Markdown links, URLs, code and math byte-for-byte.
    const protectedParts = /(!?\[[^\]]*\]\([^\n)]*\)|https?:\/\/[^\s)]+|`[^`\n]+`|\$[^$\n]+\$)/g
    const result = text.split(protectedParts).map((part, index) => {
      if (index % 2) return part
      if (chinese) return part.replace(/[,. ;:?!()]/g, (c: string, i: number) => {
        if (c === ' ' || (c === '.' && /\d/.test(part[i + 1] ?? ''))) return c
        return wide[ascii.indexOf(c)]
      }).replace(/"([^"]*)"/g, '“$1”').replace(/([\u3400-\u9fff])([a-z\d])/gi, '$1 $2').replace(/([a-z\d])([\u3400-\u9fff])/gi, '$1 $2')
      return part.replace(/[，。；：？！（）]/g, c => ascii[wide.indexOf(c)] + ('（）'.includes(c) ? '' : ' '))
        .replace(/[“”]/g, '"').replace(/ {2,}/g, ' ')
    })
    editor.replaceSelection(result.join(''))
  }

  static convertListToTableMultiDim(editor: Editor) {
    const text = editor.getSelection()
    const lines = text.split('\n')
    const items = lines.map(line => line.match(/^(\s*)(?:[-*+]|\d+\.)\s+(.*)$/))
    const indents = [...new Set(items.flatMap(item => item ? [item[1].replace(/\t/g, '    ').length] : []))].sort((a, b) => a - b)
    if (!indents.length) return void new Notice('请先选择列表')
    const rows: string[][] = []
    const leading: string[] = []
    let row: string[] = []
    for (const [i, item] of items.entries()) {
      if (!item) {
        if (!row.length) leading.push(lines[i])
        else if (lines[i].trim()) row[row.length - 1] += '<br>' + lines[i].trim()
        continue
      }
      const level = indents.indexOf(item[1].replace(/\t/g, '    ').length)
      if (level < row.length && !(indents.length === 2 && level === 1)) {
        rows.push(row)
        row = Array<string>(level).fill('')
      }
      const value = item[2].trim().replace(/\|/g, '\\|')
      row[level] = row[level] ? row[level] + '<br>' + value : value
    }
    rows.push(row)
    const columns = indents.map((_, i) => i ? '内容 ' + i : '项目')
    const render = (cells: string[]) => '| ' + columns.map((_, i) => cells[i] ?? '').join(' | ') + ' |'
    const table = [columns, columns.map(() => '---'), ...rows].map(render).join('\n')
    editor.replaceSelection(leading.length ? leading.join('\n') + '\n\n' + table : table)
  }

  static convertTableToList(editor: Editor) {
    let text = editor.getSelection()
    let start = editor.getCursor().line, end = start
    if (!text) {
      if (!editor.getLine(start).includes('|')) return void new Notice('请将光标放在表格内')
      while (start > 0 && editor.getLine(start - 1).includes('|')) start--
      while (end < editor.lastLine() && editor.getLine(end + 1).includes('|')) end++
      text = editor.getRange({ line: start, ch: 0 }, { line: end, ch: editor.getLine(end).length })
    }
    const rows = text.trim().split('\n').map(line => line.trim().replace(/^\||\|$/g, '')
      .split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|')))
    if (!rows[1]?.every(cell => /^:?-+:?$/.test(cell))) return void new Notice('请选择包含表头的 Markdown 表格')
    const generatedHeader = rows[0].every((cell, i) => cell === (i ? '内容 ' + i : '项目'))
    const data = generatedHeader ? rows.slice(2) : [rows[0], ...rows.slice(2)]
    const list = data.flatMap(row => row.flatMap((cell, level) => cell.split(/<br\s*\/?>/i)
      .filter(Boolean).map(value => '  '.repeat(level) + '- ' + value))).join('\n')
    if (editor.somethingSelected()) editor.replaceSelection(list)
    else editor.replaceRange(list, { line: start, ch: 0 }, { line: end, ch: editor.getLine(end).length })
  }
}
