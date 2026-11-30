export const latestReleaseApi = 'https://api.github.com/repos/BeyondXinXin/ObsidianEssentials/releases/latest'
const releasesUrl = 'https://github.com/BeyondXinXin/ObsidianEssentials/releases'
const requiredAssets = ['main.js', 'manifest.json', 'styles.css']

export function updateAvailable(release: unknown, installed: string) {
  if (typeof release !== 'object' || release === null || !('tag_name' in release) || typeof release.tag_name !== 'string') {
    throw Error('无法识别 GitHub 发行版')
  }

  const tag = release.tag_name
  const version = tag.replace(/^v/, '')
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('无法识别 GitHub 发行版版本号')
  const [major, minor, patch] = version.split('.').map(Number)
  const [currentMajor, currentMinor, currentPatch] = installed.split('.').map(Number)
  const newer = major - currentMajor || minor - currentMinor || patch - currentPatch
  if (newer <= 0) return null

  if (!('assets' in release) || !Array.isArray(release.assets)) throw Error('发行版缺少安装文件')
  const assets = new Set<string>()
  for (const asset of release.assets as unknown[]) {
    if (typeof asset === 'object' && asset !== null && 'name' in asset && typeof asset.name === 'string') {
      assets.add(asset.name)
    }
  }
  if (!requiredAssets.every(name => assets.has(name))) throw Error('发行版缺少安装文件')
  return { version, url: releasesUrl + '/tag/' + tag }
}
