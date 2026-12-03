# 哈基米种子安装器

基于 [Motrix](https://github.com/agalwood/Motrix) 精简改造的「种子下载安装器」：安装包里内置一个种子，打开软件就是这个种子的下载页面。

- 打开即显示种子全名、大小和文件数
- 选择保存位置（显示所需空间 / 剩余空间），可选限制下载速度
- 点「开始下载」后显示进度、速度、剩余时间、正在传输数据的节点数，可暂停 / 继续。进度和剩余时间按 `src/renderer/lib/optimistic.ts` 里的曲线略微乐观地显示（剩余时间软上限约 12 小时）
- 每次启动自动更新公共 Tracker 列表，提高下载速度（私有种子不追加）
- 下载完毕后显示文件所在位置，可一键打开所在文件夹
- 点「关闭」直接退出整个下载器（包括后台的 aria2 引擎）
- 中途关闭会二次确认；再次打开并选择同一保存位置即可断点续传
- **阅后即焚**（仅打包后的发布版）：下载完毕后安装器立即作废，关闭后自动删除，详见下文

## 阅后即焚

打包出来的安装器是一次性的。下载完毕后：

1. **作废**：在用户数据目录里记下这个安装包已经用过。之后再打开它，或者打开它的副本，只会显示「安装器无法启动，请重新获取安装包」（界面里不提用过或删除）。每次打包都会生成新的编号，新打的包不受影响。
2. **删除压缩包**：在安装器所在目录、上一级目录、「下载」和「桌面」里，找到装着这个安装器的 zip 并删除。要求 zip 里有一个文件和安装器完全相同（按 CRC32 和大小比对），并且 zip 和安装器同名，或者 zip 里只有这个安装器。别的压缩包不会被误删。
3. **删除安装器本身**：关闭后由一个没有窗口的后台小进程等安装器完全退出，再删除 exe（Linux 是 AppImage，macOS 是 .app），最多等两分钟。

下载好的文件不受任何影响。中途退出不会触发，下次打开仍可断点续传。开发模式（`npm start`）不会删除任何东西。

做不到的地方：已经拷到别的电脑上的副本、删掉用户数据目录后的副本，仍然可以再用一次；放在只读位置或被其他程序占用的文件可能删不掉，但仍然打不开。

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
