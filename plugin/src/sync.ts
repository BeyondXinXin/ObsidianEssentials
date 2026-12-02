import { execFile } from 'node:child_process'
import { appendFile, lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { orderFile, parseOrder } from './order-file.ts'
import type { TreeState } from './order'

type Environment = Record<string, string | undefined>

// Use only the UTF-8 callback overload of Node's execFile API.
const execute = execFile as (
  file: string,
  args: string[],
  options: { cwd: string, windowsHide: boolean, encoding: 'utf8', env: Environment, maxBuffer: number },
  callback: (error: Error | null, stdout: string, stderr: string) => void,
) => void

function message(error: unknown) {
  const failure = error instanceof Error ? error : undefined
  if (failure && 'code' in failure && failure.code === 'ENOENT') return '找不到 Git，请确认已安装并在 PATH 中'
  const details = failure?.message || String(error)
  return details.replace(/(https?:\/\/)[^\s/@]+@/gi, '$1***@').slice(0, 1200)
}

function gitClient(cwd: string) {
  const { env: inherited } = process as { env: Environment }
  const env = { ...inherited, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' }
  return (...args: string[]) => new Promise<string>((resolve, reject) => {
    execute('git', args, { cwd, windowsHide: true, encoding: 'utf8', env, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        error.message = [stderr.trim(), stdout.trim()].filter(Boolean).join('\n') || error.message
        reject(error)
      } else {
        resolve(stdout)
      }
    })
  })
}

type Git = ReturnType<typeof gitClient>

async function succeeds(git: Git, ...args: string[]) {
  try {
    await git(...args)
    return true
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 1) return false
    throw error
  }
}

async function checkVault(git: Git) {
  if ((await git('rev-parse', '--show-prefix')).trim()) throw Error('笔记库位于上级 Git 仓库中，请使用独立的笔记仓库')
  if (!await succeeds(git, 'symbolic-ref', '--quiet', 'HEAD')) throw Error('请先切换到本地分支')
  if (await git('ls-files', '--unmerged')) throw Error('请先解决 Git 合并冲突')
}

async function ensureIgnore(cwd: string, git: Git) {
  const path = join(cwd, '.gitignore')
  let content = ''
  try {
    if (!(await lstat(path)).isFile()) throw Error('.gitignore 必须是普通文件')
    content = await readFile(path, 'utf8')
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
  }
  const rules: string[] = []
  if (!/^\/?\.obsidian\/\r?$/m.test(content) || !await succeeds(git, 'check-ignore', '-q', '--no-index', '--', '.obsidian/')) {
    rules.push('/.obsidian/')
  }
  if (await succeeds(git, 'check-ignore', '-q', '--no-index', '--', orderFile)) rules.push('!/' + orderFile)
  if (rules.length) {
    const eol = content.includes('\r\n') ? '\r\n' : '\n'
    await appendFile(path, (content && !content.endsWith('\n') ? eol : '') + rules.join(eol) + eol)
  }
}

export async function uploadVault(cwd: string): Promise<string> {
  const git = gitClient(cwd)

  let stage = '检查仓库'
  let committed = false
  try {
    await checkVault(git)
    await ensureIgnore(cwd, git)
    if (await git('ls-files', '--', '.obsidian')) {
      throw Error('Git 仍在跟踪 .obsidian。请在笔记库根目录运行 git rm -r --cached -- .obsidian 后重新上传。')
    }

    stage = '暂存'
    await git('add', '-A', '--', '.')
    await git('add', '-f', '--', '.gitignore')
    if (!await succeeds(git, 'diff', '--cached', '--quiet', '--exit-code')) {
      stage = '提交'
      const now = new Date()
      const pad = (n: number) => String(n).padStart(2, '0')
      const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
      await git('commit', '-m', stamp)
      committed = true
    }
    stage = '上传'
    const stdout = await git('push', '--porcelain')
    if (committed) return '已提交并上传'
    return /^=\t/m.test(stdout) && !/^[ *+-]\t/m.test(stdout) ? '远端已是最新' : '已上传本地提交'
  } catch (error) {
    const detail = message(error)
    const reason = /\[(?:rejected|remote rejected)\].*\((?:fetch first|non-fast-forward)\)/i.test(detail)
      ? '远端有新的提交，请先下载。若分支已分叉，请用 Git 合并后再上传。' : detail
    throw Error((committed ? '已在本地提交。' : '') + stage + '失败：' + reason)
  }
}

type Download = { message: string, order?: TreeState['order'] | null }

export async function downloadVault(cwd: string): Promise<Download> {
  const git = gitClient(cwd)
  try {
    await checkVault(git)
    const branch = (await git('symbolic-ref', '--short', 'HEAD')).trim()
    let remote: string
    let upstream: string
    try {
      remote = (await git('config', '--get', 'branch.' + branch + '.remote')).trim()
      upstream = (await git('config', '--get', 'branch.' + branch + '.merge')).trim()
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 1) throw Error('请先为当前 Git 分支设置上游分支。')
      throw error
    }
    await git('fetch', '--no-tags', '--', remote, upstream)
    const target = (await git('rev-parse', '--verify', 'FETCH_HEAD^{commit}')).trim()
    const head = (await git('rev-parse', '--verify', 'HEAD')).trim()
    if (head === target) return { message: '本地已是最新' }
    if (await succeeds(git, 'merge-base', '--is-ancestor', target, head)) return { message: '本地有尚未上传的提交' }
    if (!await succeeds(git, 'merge-base', '--is-ancestor', head, target)) {
      throw Error('本地和远端各有新的提交，请用 Git 合并后再同步。')
    }
    if (!await succeeds(git, 'diff', '--quiet', head, target, '--', '.obsidian')) {
      throw Error('此次更新会修改本机的 .obsidian。请先备份该目录，再用 Git 手动合并这次更新。')
    }
    const result: Download = { message: '已下载远端更新' }
    if (!await succeeds(git, 'diff', '--quiet', head, target, '--', orderFile)) {
      const exists = (await git('ls-tree', '--name-only', target, '--', orderFile)).trim()
      try { result.order = exists ? parseOrder(await git('show', target + ':' + orderFile)) : null }
      catch (error) { throw Error('远端 ' + orderFile + ' 无法读取：' + message(error)) }
    }
    await git('merge', '--ff-only', '--no-stat', '--no-autostash', '--no-overwrite-ignore', target)
    return result
  } catch (error) {
    const detail = message(error)
    const reason = /would be overwritten by merge/i.test(detail)
      ? '本地有文件会被覆盖，请先用 Git 保存或合并本地更改。\n' + detail : detail
    throw Error('下载失败：' + reason)
  }
}
