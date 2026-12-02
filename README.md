MyNote Essentials adds drag-to-reorder files and folders, a note editing toolbar, a MyNote preset, and Git sync to Obsidian Desktop 1.13+. The preset turns off Obsidian Sync, File Recovery, and deletion confirmation. Check for updates in settings or download from [GitHub Releases](https://github.com/BeyondXinXin/ObsidianEssentials/releases). Includes [MPL 2.0 text tools](plugin/LICENSE-MPL-2.0.txt) and an [MIT theme](plugin/theme/theme.css).

## Git sync

In the plugin settings, **同步 → 下载** downloads from the current branch's upstream and fast-forwards when possible. **上传** commits eligible vault changes and pushes via your configured Git remote. If local and remote commits diverge, merge them with Git before syncing again.

The vault keeps its shared project order in `mynote-order.json` at the vault root. Folder expansion, colors, page width, and theme preferences stay in the local plugin settings.

Upload adds `/.obsidian/` to the vault's `.gitignore`. If Git already tracks this directory, run `git rm -r --cached -- .obsidian` in the vault root and upload again. This keeps the files on the current device. On other devices that tracked the directory, back up their local settings before pulling the removal commit with Git.
