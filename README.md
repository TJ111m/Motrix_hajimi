# 哈基米种子安装器

基于 [Motrix](https://github.com/agalwood/Motrix) 精简改造的「种子下载安装器」：安装包里内置一个种子，打开软件就是这个种子的下载页面。

- 打开即显示种子全名、大小和文件数
- 选择保存位置（显示所需空间 / 剩余空间），可选限制下载速度
- 点「开始下载」后显示进度、速度、剩余时间、正在传输数据的节点数，可暂停 / 继续
- 每次启动自动更新公共 Tracker 列表，提高下载速度（私有种子不追加）
- 下载完毕后显示文件所在位置，可一键打开所在文件夹
- 点「关闭」直接退出整个下载器（包括后台的 aria2 引擎）
- 中途关闭会二次确认；再次打开并选择同一保存位置即可断点续传

界面沿用 Motrix 的风格（中性配色、圆角面板、像素渐变背景、胶囊按钮），下载引擎是 Motrix 使用的 aria2。

## 换成自己的种子

1. 把 `.torrent` 文件放进 `torrents/` 目录（仓库默认带了一个 Debian 安装镜像的种子作示例）。
2. 本地打包：

   ```powershell
   npm install
   npm run dist -- --torrent torrents/你的种子.torrent
   ```

   也可以直接给一个 https 链接：`npm run dist -- --torrent https://example.com/a.torrent`。
   产物在 `release/` 目录，文件名是「<种子名称>安装器」，Windows 下是一个免安装的 `.exe`。

   不写 `--torrent` 时沿用上次选择的种子；从没选过则用 `torrents/` 里按名称排序的第一个。

### 用 GitHub Actions 发布 Release

在仓库的 **Actions › Release › Run workflow** 中：

| 参数 | 说明 |
|---|---|
| torrent | `torrents/` 目录下的文件名，或种子的 https 直链；留空用 `torrents/` 中的第一个 |
| tag | Release 标签，留空自动生成 `v<版本号>-<运行编号>` |
| windows / macos / linux | 要打包的平台，默认只打 Windows |

运行完成后会自动创建 Release，标题为「哈基米种子安装器 · <种子全名>」，附件显示为「<种子名称>安装器」（GitHub 会改写附件文件名里的中文，所以下载下来的文件名是英文的）。

### 让 AI 帮你打包

`.claude/skills/package-torrent/SKILL.md` 用几句话写清了打包步骤。在 Claude Code 里直接说「把这个种子打包」并给出种子文件即可。

## 开发

```powershell
npm install        # 同时会下载当前平台的 aria2 引擎
npm start          # 开发模式运行
npm run typecheck  # 类型检查
```

目录结构：

```
src/main/       Electron 主进程：窗口、aria2 进程管理、种子解析、IPC
src/preload/    暴露给界面的 window.hajimi API
src/renderer/   React 界面（单页面）
src/shared/     主进程与界面共享的类型
scripts/        资源准备（选种子、准备引擎）、构建、打包
torrents/       可供打包的种子
extra/          aria2 配置；aria2 可执行文件下载到 extra/<平台>/<架构>/
```

## 许可

MIT。内置的 aria2 以 GPL-2.0 发布，许可证见 `THIRD_PARTY_LICENSES/`，会随安装包一起分发。
