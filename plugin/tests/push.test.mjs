import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pushVault } from '../src/push.ts'

test('推送失败后重试已有提交，嵌套笔记库不会暂存上级仓库', async t => {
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
  assert.equal(await pushVault(vault), '已提交并推送')
  assert.equal(git(remote, 'show', 'main:note.md'), 'first')
  assert.equal(await pushVault(vault), '远端已是最新')

  await writeFile(join(vault, 'note.md'), 'second')
  const nested = join(vault, 'nested')
  await mkdir(nested)
  await assert.rejects(pushVault(nested), /上级 Git 仓库/)
  assert.equal(git(vault, 'diff', '--cached', '--name-only'), '')
  git(vault, 'remote', 'set-url', 'origin', join(root, 'missing.git'))
  await assert.rejects(pushVault(vault), /已在本地提交。推送失败/)
  const local = git(vault, 'rev-parse', 'HEAD')
  assert.notEqual(git(remote, 'rev-parse', 'main'), local)
  git(vault, 'remote', 'set-url', 'origin', remote)
  assert.equal(await pushVault(vault), '已推送本地提交')
  assert.equal(git(remote, 'rev-parse', 'main'), local)
  assert.equal(git(vault, 'rev-list', '--count', 'main'), '2')
})
