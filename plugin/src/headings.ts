import type { Editor, EditorChange } from 'obsidian'

// Only replace the numbering prefix so one undo restores all headings.
export function headingChanges(lines: string[], remove: boolean): EditorChange[] {
  const changes: EditorChange[] = []
  let chapter = 0, section = 0, fence = '', blockEnd = ''
  let frontmatter = lines[0]?.replace(/^\uFEFF/, '').trimEnd() === '---'
  for (const [line, text] of lines.entries()) {
    const trimmed = text.trim()
    if (frontmatter) {
      if (line > 0 && /^(---|\.\.\.)$/.test(trimmed)) frontmatter = false
      continue
    }
    if (fence) {
      if (trimmed[0] === fence[0] && trimmed.length >= fence.length && [...trimmed].every(c => c === fence[0])) fence = ''
      continue
    }
    if (blockEnd) {
      if (text.includes(blockEnd)) blockEnd = ''
      continue
    }
    const delimiter = text.match(/^ {0,3}(`{3,}|~{3,})/)
    if (delimiter) { fence = delimiter[1]; continue }
    const block = text.match(/<!--|%%|^\s*\$\$/)
    if (block) {
      const end = block[0] === '<!--' ? '-->' : block[0].trim()
      if (!text.slice(block.index! + block[0].length).includes(end)) blockEnd = end
    }
    const heading = text.match(/^( {0,3})(#{1,3})([ \t]+)(.*)$/)
    if (!heading) continue
    if (heading[2].length === 1) { chapter = 0; section = 0; continue }
    const number = heading[2].length === 2 ? String(++chapter) : chapter + '.' + (++section)
    if (heading[2].length === 2) section = 0
    const prefix = heading[4].match(/^\d+(?:\.\d+)*[.)]?[ \t]+/)?.[0] ?? ''
    const ch = heading[1].length + heading[2].length + heading[3].length
    const replacement = remove ? '' : number + '  '
    if (prefix !== replacement) changes.push({ from: { line, ch }, to: { line, ch: ch + prefix.length }, text: replacement })
  }
  return changes
}

export function numberHeadings(editor: Editor, remove: boolean) {
  const changes = headingChanges(editor.getValue().split('\n'), remove)
  if (changes.length) editor.transaction({ changes })
}
