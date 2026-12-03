---
name: package-torrent
description: 把一个种子打包成「<种子名称>安装器」。用户给出 .torrent 文件或链接并要求打包时使用。
---

# 打包种子

1. 第一次用先装依赖：`npm install`
2. 打包：`npm run dist -- --torrent "<种子文件路径或 https 链接>"`
   - 种子也可以先放进 `torrents/` 目录，再只写文件名。
   - 不写 `--torrent` 会沿用上次打包的种子。
3. 成品在 `release/` 目录，名字是「<种子名称>安装器.exe」。
4. 把成品的完整路径告诉用户。

只打包用户有权分发的内容（自己的作品、开源软件、公开授权资源等），盗版资源不要打包。

要发到 GitHub Release：在仓库 Actions 页面运行 Release，torrent 一栏填 `torrents/` 里的文件名或 https 链接。
