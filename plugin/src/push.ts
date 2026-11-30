import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)

function message(error: unknown) {
  const failure = error as { code?: string, stderr?: string, stdout?: string, message?: string }
  if (failure.code === 'ENOENT') return '找不到 Git，请确认已安装并在 PATH 中'
  const details = failure.stderr?.trim() || failure.stdout?.trim() || failure.message || String(error)
  return details.replace(/(https?:\/\/)[^\s/@]+@/gi, '$1***@').slice(0, 1200)
}

export async function pushVault(cwd: string): Promise<string> {
  const git = (...args: string[]) => exec('git', args, {
    cwd, windowsHide: true, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })

  let stage = '检查仓库'
  let committed = false
  try {
    // Only stage changes when the vault itself is the Git root.
    const prefix = await git('rev-parse', '--show-prefix')
    if (prefix.stdout.trim()) throw Error('笔记库位于上级 Git 仓库中，请使用独立的笔记仓库')
    await git('symbolic-ref', '--quiet', 'HEAD')
    if ((await git('ls-files', '--unmerged')).stdout) throw Error('请先解决 Git 合并冲突')

    stage = '暂存'
    await git('add', '-A', '--', '.')
    let changed = true
    try {
      await git('diff', '--cached', '--quiet', '--exit-code')
      changed = false
    } catch (error) {
      if ((error as { code?: number }).code !== 1) throw error
    }
    if (changed) {
      stage = '提交'
      const now = new Date()
      const pad = (n: number) => String(n).padStart(2, '0')
      const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
      await git('commit', '-m', stamp)
      committed = true
    }
    stage = '推送'
    const { stdout } = await git('push', '--porcelain')
    if (committed) return '已提交并推送'
    return /^=\t/m.test(stdout) && !/^[ *+-]\t/m.test(stdout) ? '远端已是最新' : '已推送本地提交'
  } catch (error) {
    throw Error((committed ? '已在本地提交。' : '') + stage + '失败：' + message(error))
  }
}
