#!/usr/bin/env node
// 准备打包资源到 resources/：
//   resources/bundle.torrent   内置种子
//   resources/engine/aria2c    目标平台的 aria2 引擎
//   resources/aria2.conf       aria2 基础配置
//   resources/build.json       本安装包的随机编号（阅后即焚用它认出用过的安装包）
//
// 用法：
//   node scripts/prepare-resources.mjs [--torrent <文件|torrents/下的文件名|https 链接>]
//                                      [--platform win32|darwin|linux] [--arch x64|arm64|ia32] [--name-only]
// 也可以用环境变量 HAJIMI_TORRENT 指定种子。
// 未指定种子时：沿用上次选择的 resources/bundle.torrent，否则使用 torrents/ 下按名称排序的第一个种子。

import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync } from 'node:fs'
import { chmod, copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RES = path.join(ROOT, 'resources')
const BUNDLE = path.join(RES, 'bundle.torrent')
const TORRENTS = path.join(ROOT, 'torrents')

export function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--name-only') {
      out.nameOnly = true
      continue
    }
    const m = argv[i].match(/^--(torrent|platform|arch)(?:=(.*))?$/)
    if (!m) continue
    out[m[1]] = m[2] ?? argv[++i]
  }
  return out
}

/** 只读取种子名字的极简 bencode 解码 */
export function torrentName(buf) {
  let pos = 0
  const until = (ch) => {
    const end = buf.indexOf(ch, pos)
    if (end < 0) throw new Error('bad bencode')
    const s = buf.toString('ascii', pos, end)
    pos = end + 1
    return s
  }
  const next = () => {
    const c = String.fromCharCode(buf[pos])
    if (c === 'i') return pos++, Number(until(0x65))
    if (c === 'l') {
      pos++
      const l = []
      while (buf[pos] !== 0x65) l.push(next())
      pos++
      return l
    }
    if (c === 'd') {
      pos++
      const d = {}
      while (buf[pos] !== 0x65) d[next().toString('utf8')] = next()
      pos++
      return d
    }
    if (c >= '0' && c <= '9') {
      const len = Number(until(0x3a))
      const v = buf.subarray(pos, pos + len)
      pos += len
      return v
    }
    throw new Error('bad bencode')
  }
  const root = next()
  const info = root?.info
  const name = info?.['name.utf-8'] ?? info?.name
  if (!Buffer.isBuffer(name)) throw new Error('种子缺少 info.name')
  return name.toString('utf8')
}

async function resolveTorrent(spec) {
  if (!spec) {
    if (existsSync(BUNDLE)) return { buf: await readFile(BUNDLE), source: '上次选择的种子' }
    const files = existsSync(TORRENTS)
      ? (await readdir(TORRENTS)).filter((f) => f.toLowerCase().endsWith('.torrent')).sort()
      : []
    if (files.length === 0) throw new Error('torrents/ 目录下没有 .torrent 文件，请用 --torrent 指定')
    spec = path.join(TORRENTS, files[0])
  }
  if (/^https?:\/\//i.test(spec)) {
    const res = await fetch(spec)
    if (!res.ok) throw new Error(`下载种子失败：HTTP ${res.status}`)
    return { buf: Buffer.from(await res.arrayBuffer()), source: spec }
  }
  const candidates = [path.resolve(spec), path.join(TORRENTS, spec), path.join(TORRENTS, `${spec}.torrent`)]
  const found = candidates.find((p) => existsSync(p))
  if (!found) throw new Error(`找不到种子：${spec}`)
  return { buf: await readFile(found), source: found }
}

async function prepareEngine(platform, arch) {
  const bin = platform === 'win32' ? 'aria2c.exe' : 'aria2c'
  const src = path.join(ROOT, 'extra', platform, arch, bin)
  if (!existsSync(src)) {
    const r = spawnSync(
      process.execPath,
      [path.join(ROOT, 'scripts', 'fetch-engine.mjs'), '--platform', platform, '--arch', arch],
      { stdio: 'inherit' }
    )
    if (r.status !== 0 || !existsSync(src)) throw new Error(`无法获取 ${platform}-${arch} 的 aria2 引擎`)
  }
  await mkdir(path.join(RES, 'engine'), { recursive: true })
  const dest = path.join(RES, 'engine', bin)
  await copyFile(src, dest)
  if (platform !== 'win32') await chmod(dest, 0o755)
  return dest
}

/** 打包出来的文件名（不含扩展名）：<种子名称>安装器。去掉文件名不允许的字符，过长截断。 */
export function artifactBaseName(name) {
  const safe = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/, '')
    .slice(0, 120)
  return `${safe || '种子'}安装器`
}

function writeOutput(name) {
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `torrent_name<<__EOF__\n${name}\n__EOF__\nartifact_name<<__EOF__\n${artifactBaseName(name)}\n__EOF__\n`
    )
  }
}

export async function prepare({ torrent, platform = process.platform, arch = process.arch, nameOnly = false } = {}) {
  const { buf, source } = await resolveTorrent(torrent || process.env.HAJIMI_TORRENT)
  const name = torrentName(buf)
  if (nameOnly) {
    console.log(name)
    writeOutput(name)
    return { name }
  }
  await mkdir(RES, { recursive: true })
  await writeFile(BUNDLE, buf)
  await copyFile(path.join(ROOT, 'extra', 'aria2.conf'), path.join(RES, 'aria2.conf'))
  // 每次打包都换一个新编号：同一个安装包（及其副本）下载完毕后不能再用，新打的包不受影响
  await writeFile(path.join(RES, 'build.json'), JSON.stringify({ id: randomUUID() }))
  const engine = await prepareEngine(platform, arch)

  console.log(`[prepare] 内置种子：${name}`)
  console.log(`[prepare]   来源：${source}`)
  console.log(`[prepare] 引擎：${path.relative(ROOT, engine)}`)
  writeOutput(name)
  return { name }
}

const invokedAsMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedAsMain) {
  prepare(parseArgs(process.argv.slice(2))).catch((err) => {
    console.error(`[prepare] ${err.message}`)
    process.exit(1)
  })
}
