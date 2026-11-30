import assert from 'node:assert/strict'
import test from 'node:test'
import { updateAvailable } from '../src/release.ts'

const assets = ['manifest.json', 'main.js', 'styles.css'].map(name => ({ name }))

test('更新检查按数字比较版本，只链接 GitHub 的完整正式发行版', () => {
  assert.deepEqual(updateAvailable({ tag_name: 'v0.1.10', assets, html_url: 'https://example.invalid' }, '0.1.2'), {
    version: '0.1.10',
    url: 'https://github.com/BeyondXinXin/ObsidianEssentials/releases/tag/v0.1.10',
  })
  assert.equal(updateAvailable({ tag_name: '0.1.2', assets }, '0.1.2'), null)
  assert.equal(updateAvailable({ tag_name: '0.1.2', assets }, '0.2.0'), null)
  assert.throws(() => updateAvailable({ tag_name: '0.1.3', assets: assets.slice(1) }, '0.1.2'), /缺少安装文件/)
  assert.throws(() => updateAvailable({ tag_name: '../0.1.3', assets }, '0.1.2'), /无法识别/)
})
