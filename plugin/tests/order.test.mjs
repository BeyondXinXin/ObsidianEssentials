import assert from 'node:assert/strict'
import test from 'node:test'
import { changePath, projectChildren, reordered, sorted, syncOrder } from '../src/order.ts'
import { headingChanges } from '../src/headings.ts'
import { readOrder, writeOrder } from '../src/order-file.ts'

function folder(path, ...names) {
  return { path, children: names.map(name => ({ name, path: path === '/' ? name : path + '/' + name })) }
}

test('读写根目录的 mynote-order.json，损坏的文件保留原样', async () => {
  const files = new Map()
  const adapter = {
    exists: async path => files.has(path),
    read: async path => files.get(path),
    write: async (path, text) => files.set(path, text),
  }
  assert.equal(await readOrder(adapter), null)
  const order = { '/': ['乙.md', '甲.md'] }
  await writeOrder(adapter, order)
  assert.deepEqual(JSON.parse(files.get('mynote-order.json')), order)
  assert.deepEqual(await readOrder(adapter), order)
  files.set('mynote-order.json', '{"broken":true}')
  await assert.rejects(readOrder(adapter), /无法读取/)
  assert.equal(files.get('mynote-order.json'), '{"broken":true}')
})

test('下载后文件分批进入索引时保留远端顺序', () => {
  const state = { order: { '/': ['b.md', 'c.md', 'a.md'] }, expanded: [], colors: {} }
  const root = folder('/', 'a.md', 'b.md', 'mynote-order.json')
  assert.equal(syncOrder(state, [root]), false)
  root.children.push({ name: 'c.md', path: 'c.md' })
  assert.deepEqual(projectChildren(root, state.order).map(item => item.name), ['b.md', 'c.md', 'a.md'])
})

test('启动时按项目树的显示顺序补齐全部目录，再次启动无需写入', () => {
  const state = {
    order: { '/': ['B', 'gone', 'A'], A: ['手动2.md', '手动1.md'], gone: [], 'A/old_assets': ['x.md'] },
    expanded: ['B'], colors: { A: 'blue' },
  }
  const folders = [
    folder('/', 'A', 'B', 'index.md', '__proto__'), folder('__proto__'),
    folder('A', '手动1.md', '新10.md', '手动2.md', '新2.md', 'old_assets'), folder('A/old_assets', 'x.md'),
    folder('B', '未展开'), folder('B/未展开', '遗漏.md'),
  ]
  assert.equal(syncOrder(state, folders, true), true)
  assert.deepEqual(state.order, {
    '/': ['__proto__', 'B', 'A'], ['__proto__']: [], A: ['新2.md', '新10.md', '手动2.md', '手动1.md'],
    B: ['未展开'], 'B/未展开': ['遗漏.md'],
  })
  assert.deepEqual(projectChildren(folders[2], state.order).map(child => child.name), state.order.A)
  assert.equal(syncOrder(state, folders, true), false)
  assert.deepEqual(state.expanded, ['B'])
  assert.deepEqual(state.colors, { A: 'blue' })
})

test('已保存的顺序包含重复或过期条目时，只对新增项目按名称排序', () => {
  const root = folder('/', 'c.md', 'b.md', '2.md', '10.md', 'a.md', 'index.md', 'd.md')
  const order = { '/': ['b.md', 'a.md', 'gone.md', 'b.md', 'd.md'] }
  assert.deepEqual(projectChildren(root, order).map(item => item.name), ['2.md', '10.md', 'c.md', 'a.md', 'b.md', 'd.md'])
})

test('新建、同级重命名、跨目录移动和删除都会更新排序', () => {
  const state = { order: { '/': ['A', 'B'], A: ['2.md', '1.md'], B: ['z.md'] }, expanded: [], colors: {} }
  syncOrder(state, [folder('A', '1.md', '2.md', 'new.md')])
  assert.deepEqual(state.order.A, ['new.md', '2.md', '1.md'])
  changePath(state, 'A/2.md', 'A/renamed.md', false)
  syncOrder(state, [folder('A', 'new.md', '1.md', 'renamed.md')])
  assert.deepEqual(state.order.A, ['new.md', 'renamed.md', '1.md'])
  changePath(state, 'A/renamed.md', 'B/renamed.md', false)
  syncOrder(state, [folder('B', 'z.md', 'renamed.md')])
  assert.deepEqual(state.order.A, ['new.md', '1.md'])
  assert.deepEqual(state.order.B, ['renamed.md', 'z.md'])
  changePath(state, 'B/renamed.md', undefined, false)
  assert.deepEqual(state.order.B, ['z.md'])
})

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
