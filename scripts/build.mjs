#!/usr/bin/env node
// 构建：esbuild 打包主进程 / preload，vite 打包界面。
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build as esbuild } from 'esbuild'
import { build as viteBuild } from 'vite'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export async function buildMain({ minify = true } = {}) {
  const common = {
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    minify,
    sourcemap: !minify,
    logLevel: 'warning',
  }
  await esbuild({
    ...common,
    entryPoints: [path.join(ROOT, 'src/main/index.ts')],
    outfile: path.join(ROOT, 'dist/main.cjs'),
  })
  await esbuild({
    ...common,
    entryPoints: [path.join(ROOT, 'src/preload/index.ts')],
    outfile: path.join(ROOT, 'dist/preload.cjs'),
  })
}

const invokedAsMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedAsMain) {
  await viteBuild({ root: ROOT, configFile: path.join(ROOT, 'vite.config.ts') })
  await buildMain()
  console.log('[build] done')
}
