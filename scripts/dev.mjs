#!/usr/bin/env node
// 开发模式：启动 vite 开发服务器，然后用 electron 打开。
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'
import { createServer } from 'vite'
import { buildMain } from './build.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

await buildMain({ minify: false })
const server = await createServer({
  root: ROOT,
  configFile: path.join(ROOT, 'vite.config.ts'),
})
await server.listen()
const url = server.resolvedUrls.local[0]

const child = spawn(String(electron), [ROOT], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url },
})
child.on('exit', async (code) => {
  await server.close()
  process.exit(code ?? 0)
})
