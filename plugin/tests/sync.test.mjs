import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { downloadVault, uploadVault } from '../src/sync.ts'
import { orderFile } from '../src/order-file.ts'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'essentials-git-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const vault = join(root, 'My Notes')
  const remote = join(root, 'remote.git')
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  git(root, 'init', '-b', 'main', vault)
  git(root, 'init', '--bare', remote)
  git(vault, 'config', 'user.name', 'Essentials Test')
  git(vault, 'config', 'user.email', 'test@localhost')
  git(vault, 'config', 'commit.gpgsign', 'false')
  git(vault, 'remote', 'add', 'origin', remote)
  git(vault, 'config', 'branch.main.remote', 'origin')
  git(vault, 'config', 'branch.main.merge', 'refs/heads/main')
  await writeFile(join(vault, 'note.md'), 'first')
  return { root, vault, remote, git }
}

test('上传失败后可重试已有提交，嵌套笔记库无法操作上级仓库', async t => {
  const { root, vault, remote, git } = await fixture(t)
  assert.equal(await uploadVault(vault), '已提交并上传')
  assert.equal(git(remote, 'show', 'main:note.md'), 'first')
  assert.equal(await uploadVault(vault), '远端已是最新')

  await writeFile(join(vault, 'note.md'), 'second')
  const nested = join(vault, 'nested')
  await mkdir(nested)
  await assert.rejects(uploadVault(nested), /上级 Git 仓库/)
  await assert.rejects(downloadVault(nested), /上级 Git 仓库/)
  assert.equal(git(vault, 'diff', '--cached', '--name-only'), '')
  git(vault, 'remote', 'set-url', 'origin', join(root, 'missing.git'))
  await assert.rejects(uploadVault(vault), /已在本地提交。上传失败/)
  const local = git(vault, 'rev-parse', 'HEAD')
  assert.notEqual(git(remote, 'rev-parse', 'main'), local)
  git(vault, 'remote', 'set-url', 'origin', remote)
  assert.equal(await uploadVault(vault), '已上传本地提交')
  assert.equal(git(remote, 'rev-parse', 'main'), local)
  assert.equal(git(vault, 'rev-list', '--count', 'main'), '2')
})

test('两台设备共享排序，下载保护未提交的笔记和分叉的历史', async t => {
  const { root, vault, remote, git } = await fixture(t)
  await mkdir(join(vault, '.obsidian'))
  await writeFile(join(vault, '.obsidian', 'app.json'), 'device A')
  await writeFile(join(vault, '.gitignore'), '*.log\r\n.*\r\n*.json')
  await writeFile(join(vault, orderFile), '{}')
  await uploadVault(vault)
  assert.equal(git(remote, 'ls-tree', '-r', '--name-only', 'main').split('\n').join(' '),
    '.gitignore mynote-order.json note.md')
  const ignore = await readFile(join(vault, '.gitignore'), 'utf8')
  assert.ok(ignore.startsWith('*.log\r\n.*\r\n'))
  assert.equal(await uploadVault(vault), '远端已是最新')
  assert.equal(await readFile(join(vault, '.gitignore'), 'utf8'), ignore)

  const other = join(root, 'device B')
  git(root, 'clone', '-b', 'main', remote, other)
  git(other, 'config', 'user.name', 'Device B')
  git(other, 'config', 'user.email', 'b@localhost')
  git(other, 'config', 'commit.gpgsign', 'false')
  const order = { '/': ['note.md', 'new.md'] }
  await writeFile(join(other, orderFile), JSON.stringify(order))
  await writeFile(join(other, 'note.md'), 'remote edit')
  await writeFile(join(other, 'new.md'), 'new')
  await uploadVault(other)
  const original = git(vault, 'rev-parse', 'HEAD')
  await writeFile(join(vault, 'note.md'), 'local edit')
  await assert.rejects(downloadVault(vault), /本地有文件会被覆盖/)
  assert.equal(await readFile(join(vault, 'note.md'), 'utf8'), 'local edit')
  assert.equal(git(vault, 'rev-parse', 'HEAD'), original)
  git(vault, 'restore', '--', 'note.md')
  assert.deepEqual(await downloadVault(vault), { message: '已下载远端更新', order })
  assert.equal(await readFile(join(vault, 'new.md'), 'utf8'), 'new')
  assert.equal(await readFile(join(vault, '.obsidian', 'app.json'), 'utf8'), 'device A')
  assert.deepEqual(await downloadVault(vault), { message: '本地已是最新' })

  git(vault, 'commit', '--allow-empty', '-m', 'local')
  assert.deepEqual(await downloadVault(vault), { message: '本地有尚未上传的提交' })
  await writeFile(join(other, 'new.md'), 'remote commit')
  await uploadVault(other)
  const local = git(vault, 'rev-parse', 'HEAD')
  const upstream = git(remote, 'rev-parse', 'main')
  await assert.rejects(downloadVault(vault), /各有新的提交/)
  await assert.rejects(uploadVault(vault), /远端有新的提交/)
  assert.equal(git(vault, 'rev-parse', 'HEAD'), local)
  assert.equal(git(remote, 'rev-parse', 'main'), upstream)
})

test('一次上传即可取消跟踪 .obsidian、保留本地修改并提交笔记', async t => {
  const { root, vault, remote, git } = await fixture(t)
  await mkdir(join(vault, '.obsidian'))
  await writeFile(join(vault, '.obsidian', 'app.json'), 'legacy settings')
  git(vault, 'add', '-f', '--', '.obsidian/app.json')
  git(vault, 'commit', '-m', 'old settings')
  git(vault, 'push')
  const other = join(root, 'legacy clone')
  git(root, 'clone', '-b', 'main', remote, other)
  const config = join(vault, '.obsidian', 'app.json')
  await writeFile(config, 'device settings')
  assert.equal(await uploadVault(vault), '已提交并上传')
  assert.equal(git(vault, 'ls-files', '--', '.obsidian'), '')
  assert.equal(git(remote, 'ls-tree', 'main', '--', '.obsidian'), '')
  assert.equal(git(remote, 'show', 'main:note.md'), 'first')
  assert.match(git(remote, 'show', 'main:.gitignore'), /^\/\.obsidian\/$/m)
  assert.equal(await readFile(config, 'utf8'), 'device settings')
  assert.equal(await uploadVault(vault), '远端已是最新')
  assert.equal(git(remote, 'rev-list', '--count', 'main'), '2')
  await assert.rejects(downloadVault(other), /备份/)
  assert.equal(await readFile(join(other, '.obsidian', 'app.json'), 'utf8'), 'legacy settings')
})
