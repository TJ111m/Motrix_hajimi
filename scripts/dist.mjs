#!/usr/bin/env node
// 一键打包：选择种子 → 准备引擎 → 构建 → electron-builder。
//   npm run dist -- --torrent torrents/xxx.torrent           # 当前平台
//   npm run dist -- --torrent https://.../a.torrent --win --x64
// 其余参数原样传给 electron-builder。
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { prepare } from './prepare-resources.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2).filter((a, i, all) => a !== '--' || i > 0)

let torrent
const builderArgs = []
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]
  if (a === '--torrent') torrent = argv[++i]
  else if (a.startsWith('--torrent=')) torrent = a.slice('--torrent='.length)
  else builderArgs.push(a)
}

const platform = builderArgs.includes('--win')
  ? 'win32'
  : builderArgs.includes('--mac')
    ? 'darwin'
    : builderArgs.includes('--linux')
      ? 'linux'
      : process.platform
const arch = ['x64', 'arm64', 'ia32'].find((a) => builderArgs.includes(`--${a}`)) ?? process.arch

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' })
  if (r.status !== 0) process.exit(r.status ?? 1)
}

await prepare({ torrent, platform, arch })
run(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs')])
run(process.execPath, [path.join(ROOT, 'node_modules/electron-builder/cli.js'), '--publish', 'never', ...builderArgs])
