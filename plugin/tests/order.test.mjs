import assert from 'node:assert/strict'
import test from 'node:test'
import { changePath, reordered, sorted } from '../src/order.ts'
import { headingChanges } from '../src/headings.ts'

test('拖拽跨越目标，并在保存和重载后维持顺序', () => {
  const names = ['甲', '乙', '丙']
  const order = reordered(names, '甲', '丙', true)
  assert.deepEqual(sorted(names.map(name => ({ name })), JSON.parse(JSON.stringify(order))).map(f => f.name), ['乙', '丙', '甲'])
  assert.deepEqual(reordered(order, '甲', '乙', false), names)
})
test('重命名父文件夹与移动子目录时同步排序、颜色和展开状态', () => {
  const state = { order: { '/': ['A', 'B'], A: ['C'], 'A/C': ['d.md'] }, expanded: ['A', 'A/C'], colors: { 'A/C': 'blue' } }
  changePath(state, 'A', 'D')
  changePath(state, 'D/C', 'B/C')
  assert.deepEqual(state.order, { '/': ['D', 'B'], D: [], 'B/C': ['d.md'] })
  assert.deepEqual(state.expanded, ['D', 'B/C'])
  assert.deepEqual(state.colors, { 'B/C': 'blue' })
  changePath(state, 'B')
  assert.deepEqual(state.order, { '/': ['D'], D: [] })
  assert.deepEqual(state.colors, {})
})
test('标题重排与取消可重复执行，保留代码块、属性和一级标题', () => {
  const lines = ['---', '## ignore', '---', '# Page', '## First', '### Sub', '````md', '```', '## code', '````', '## Next', '# Page 2', '## End']
  const apply = (input, remove) => {
    const result = [...input]
    for (const { from, to, text } of headingChanges(input, remove)) {
      const value = input[from.line]
      result[from.line] = value.slice(0, from.ch) + text + value.slice(to.ch)
    }
    return result
  }
  const numbered = apply(lines, false)
  assert.deepEqual(numbered.slice(4, 6), ['## 1  First', '### 1.1  Sub'])
  assert.equal(numbered[8], '## code')
  assert.equal(numbered[10], '## 2  Next')
  assert.equal(numbered[12], '## 1  End')
  assert.deepEqual(apply(numbered, false), numbered)
  assert.deepEqual(apply(numbered, true), lines)
})
