# MyNote Essentials

MyNote Essentials 为 Obsidian 桌面端提供可拖拽排序的项目树、笔记编辑工具栏、MyNote 预设和一键 Git 推送。需要 Obsidian 1.13.0 或更高版本。

- **项目树**可拖拽文件和文件夹。排序和展开状态保存在当前笔记库的插件数据中。
- **编辑工具栏**提供页面宽度、标题编号和文本转换。「复制纯文本」仅把选中的内容写入系统剪贴板。
- **MyNote 预设**会安装并应用内置主题，调整布局和编辑设置，并关闭同步、文件恢复和删除确认。
- **Git 推送**在点击时调用本机 Git。它会暂存、提交并推送该笔记库中全部可提交的更改，使用本机的 Git 配置和凭据连接你配置的远端。请通过 `.gitignore` 排除不想上传的文件。

在插件设置中可以查看当前版本。「检查更新」只在点击时请求 GitHub 的公开发行版信息。发现新版后，「下载更新」会打开对应的 GitHub Release。

## English

MyNote Essentials adds a drag-to-reorder project tree, a note editing toolbar, a MyNote vault preset, and one-click Git push to Obsidian Desktop 1.13.0 or later.

The editing toolbar includes page width controls, heading numbering, and text transforms. Copy as Plain Text writes selected text to the system clipboard. Applying the preset changes the theme, layout, and editor settings and turns off Obsidian Sync, File Recovery, and deletion confirmation.

Git push runs the local Git executable when clicked. It stages and commits all eligible changes in the vault and pushes to the configured remote using local Git settings and credentials. Use `.gitignore` to exclude files you want to keep local. Check for Updates requests public release metadata from GitHub only when clicked.

## Installation and manual updates

Find **MyNote Essentials** under Community plugins, or download `main.js`, `manifest.json`, and `styles.css` from [GitHub Releases](https://github.com/BeyondXinXin/ObsidianEssentials/releases). Place the three files in `<vault>/.obsidian/plugins/mynote-essentials/` or the matching location under your custom Obsidian configuration folder. Enable the plugin. For manual updates, replace only those three files and reload the plugin.

The repository is under [0BSD](LICENSE). The [text formatting code](plugin/src/text-formats.ts) adapted from Editing Toolbar is available under [MPL 2.0](plugin/LICENSE-MPL-2.0.txt). The bundled theme carries its own license notice in [theme.css](plugin/theme/theme.css). Source for each release is available by [tag](https://github.com/BeyondXinXin/ObsidianEssentials/tags).
