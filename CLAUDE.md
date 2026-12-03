# CLAUDE.md

哈基米种子安装器：一个只做一件事的 Electron 应用——下载安装包内置的那个种子。
从 Motrix Turbo 精简而来，只保留了它的界面风格和 aria2 引擎。

- `src/main/index.ts`：窗口、IPC（`hajimi:*` 通道）、下载状态
- `src/main/aria2.ts`：启动 aria2c（随机端口 + secret，`--stop-with-process` 绑定主进程），JSON-RPC 调用
- `src/main/torrent.ts`：读取种子元数据的极简 bencode 解码
- `src/main/burn.ts`：阅后即焚（仅打包后生效）：下载完毕后作废安装包、删除装着它的 zip，退出后由无窗口的后台进程删除安装器本身
- `src/renderer/app.tsx`：唯一的页面，阶段：设置 → 下载中 → 完毕 / 出错
- `scripts/prepare-resources.mjs`：把选中的种子、目标平台 aria2、aria2.conf、随机安装包编号 `build.json` 放进 `resources/`（打包时作为 extraResources）

命令：`npm start`、`npm run typecheck`、`npm run build`、`npm run dist -- --torrent <种子>`。
保持精简：不要加回多任务、设置页、插件等功能。
