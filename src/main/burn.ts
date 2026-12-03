// 阅后即焚：发布版下载完毕后，这个安装器作废并删除自己。
//
// - 作废：index.ts 在用户数据里记下本安装包的编号（打包时随机生成，见 resources/build.json），
//   之后再打开它或它的副本，只会显示「已失效」。
// - 删除压缩包：找到装着这个安装器的 zip（与安装器同名的，或里面只有它的）并删除。
//   按 zip 目录里记录的 CRC32 和大小比对，确认装的就是这个安装器，不会误删别的压缩包。
// - 删除安装器本身：运行中的 exe 删不掉，退出时交给一个独立的小进程，等安装器完全退出后再删。
//   这个小进程没有任何窗口，不会打扰用户。

import { execFileSync, spawn } from 'node:child_process'
import { createReadStream, readFileSync } from 'node:fs'
import { open, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { crc32 } from 'node:zlib'

export interface Installer {
  /** 安装器本身：Windows 便携版 exe、Linux AppImage 或 macOS 的 .app */
  file: string
  /** 判断 zip 里装的是不是这个安装器时比对的文件 */
  fingerprint: string
}

/** 找到正在运行的安装器文件；找不到（例如解压版）时返回 null，只作废不删除。 */
export function findInstaller(resourcesDir: string): Installer | null {
  if (process.platform === 'win32') {
    // electron-builder 便携版的启动器会把自己的路径放进这个环境变量
    const exe = process.env.PORTABLE_EXECUTABLE_FILE
    return exe ? { file: exe, fingerprint: exe } : null
  }
  if (process.platform === 'linux') {
    const image = process.env.APPIMAGE
    return image ? { file: image, fingerprint: image } : null
  }
  if (process.platform === 'darwin') {
    const bundle = path.resolve(process.execPath, '../../..')
    if (!bundle.endsWith('.app')) return null
    // .app 是文件夹，zip 里用随机编号文件来辨认
    const buildInfo = path.join(resourcesDir, 'build.json')
    const original = untranslocate(bundle, buildInfo)
    return original ? { file: original, fingerprint: buildInfo } : null
  }
  return null
}

// 直接从「下载」里打开未签名的 app 时，macOS 会把它挂到一个只读的随机路径下运行（App Translocation）。
// 从挂载表里找回原来的位置，并确认那里确实是同一个安装包。
function untranslocate(bundle: string, buildInfo: string): string | null {
  if (!bundle.includes('/AppTranslocation/')) return bundle
  try {
    const mounts = execFileSync('/sbin/mount', { encoding: 'utf8' })
    for (const line of mounts.split('\n')) {
      const m = /^(.+) on (.+) \(nullfs/.exec(line)
      if (!m) continue
      const [, source, point] = m
      if (bundle !== point && !bundle.startsWith(`${point}/`)) continue
      const rest = path.relative(point, bundle)
      const original =
        path.basename(source) === rest ? source : path.join(source, rest)
      const same = readFileSync(
        path.join(original, 'Contents', 'Resources', 'build.json')
      ).equals(readFileSync(buildInfo))
      return same ? original : null
    }
  } catch {
    // 找不到就算了，安装器仍然会被作废
  }
  return null
}

interface ZipEntry {
  name: string
  crc: number
  size: number
}

const EOCD = Buffer.from([0x50, 0x4b, 0x05, 0x06])

/** 读出 zip 中央目录里的文件列表（不解压）。不是 zip 或格式不支持时返回 null。 */
async function listZip(file: string): Promise<ZipEntry[] | null> {
  const fh = await open(file, 'r').catch(() => null)
  if (!fh) return null
  try {
    const { size } = await fh.stat()
    const tail = Buffer.alloc(Math.min(size, 0xffff + 22))
    await fh.read(tail, 0, tail.length, size - tail.length)
    const end = tail.lastIndexOf(EOCD)
    if (end < 0 || end + 22 > tail.length) return null
    const count = tail.readUInt16LE(end + 10)
    const dirSize = tail.readUInt32LE(end + 12)
    const dirOffset = tail.readUInt32LE(end + 16)
    if (dirSize > 16 * 1024 * 1024 || dirOffset + dirSize > size) return null
    const dir = Buffer.alloc(dirSize)
    await fh.read(dir, 0, dirSize, dirOffset)
    const entries: ZipEntry[] = []
    for (let i = 0, p = 0; i < count; i++) {
      if (p + 46 > dir.length || dir.readUInt32LE(p) !== 0x02014b50) return null
      const nameLen = dir.readUInt16LE(p + 28)
      entries.push({
        // 文件名编码不一（UTF-8 / GBK），这里只用来判断目录结构，按字节读即可
        name: dir.toString('latin1', p + 46, p + 46 + nameLen),
        crc: dir.readUInt32LE(p + 16),
        size: dir.readUInt32LE(p + 24),
      })
      p += 46 + nameLen + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32)
    }
    return entries
  } catch {
    return null
  } finally {
    await fh.close()
  }
}

async function fileCrc(file: string): Promise<number> {
  let crc = 0
  for await (const chunk of createReadStream(file)) crc = crc32(chunk, crc)
  return crc
}

const stem = (name: string) => path.parse(name).name.toLowerCase()

/**
 * 在给定目录（不含子目录）里找装着这个安装器的 zip：
 * 里面有一个文件与安装器完全相同，并且 zip 与安装器同名，或者 zip 里只有这个安装器。
 */
export async function findInstallerZips(
  installer: Installer,
  dirs: string[]
): Promise<string[]> {
  const fpSize = (await stat(installer.fingerprint)).size
  let fpCrc: number | undefined
  const installerStem = stem(installer.file)
  const found: string[] = []
  for (const dir of new Set(dirs.map((d) => path.resolve(d)))) {
    const items = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const item of items) {
      if (!item.isFile() || !item.name.toLowerCase().endsWith('.zip')) continue
      const file = path.join(dir, item.name)
      const files = ((await listZip(file)) ?? []).filter(
        (e) => !/[/\\]$/.test(e.name) && !e.name.startsWith('__MACOSX/')
      )
      const sameSize = files.filter((e) => e.size === fpSize)
      if (sameSize.length === 0) continue
      fpCrc ??= await fileCrc(installer.fingerprint)
      if (!sameSize.some((e) => e.crc === fpCrc)) continue
      const tops = new Set(files.map((e) => e.name.split(/[/\\]/)[0]))
      const onlyInstaller =
        files.length === 1 ||
        (tops.size === 1 && [...tops][0].toLowerCase().endsWith('.app'))
      if (onlyInstaller || stem(item.name) === installerStem) found.push(file)
    }
  }
  return found
}

// 逐个删除，删不掉（安装器还没退出）就半秒后再试，最多等两分钟
const WINDOWS_SHREDDER = [
  "$targets = $env:HAJIMI_BURN.Split('|');",
  'for ($i = 0; $i -lt 240; $i++) {',
  '$targets = @($targets | Where-Object { Test-Path -LiteralPath $_ });',
  'if ($targets.Count -eq 0) { break };',
  'foreach ($t in $targets) { Remove-Item -LiteralPath $t -Recurse -Force -ErrorAction SilentlyContinue };',
  'Start-Sleep -Milliseconds 500',
  '}',
].join(' ')

// Windows 上不能直接用 detached 启动：PowerShell 没有控制台时什么也不做，
// 而 cmd 再启动的命令行程序会弹出终端窗口。不 detached 的子进程又会随安装器一起被结束
// （Node 把它放进了关闭即结束的作业对象）。所以先启动一个不 detached、没有窗口的 PowerShell，
// 由它以 CreateNoWindow 再启动真正干活的 PowerShell——后者不在作业对象里，也没有任何窗口。
const WINDOWS_LAUNCHER = [
  '$p = New-Object System.Diagnostics.ProcessStartInfo;',
  '$p.FileName = (Get-Process -Id $PID).Path;',
  "$p.Arguments = '-NoLogo -NoProfile -NonInteractive -Command ' + $env:HAJIMI_SHREDDER;",
  '$p.CreateNoWindow = $true;',
  '$p.UseShellExecute = $false;',
  '[void][System.Diagnostics.Process]::Start($p)',
].join(' ')

// 等安装器进程退出（最多两分钟）后删除
const POSIX_SHREDDER =
  'pid=$1; shift; n=0; while kill -0 "$pid" 2>/dev/null && [ $n -lt 600 ]; do sleep 0.2; n=$((n+1)); done; rm -rf -- "$@"'

/**
 * 启动一个独立的小进程，在安装器退出后删除这些文件。
 * 返回的 Promise 在删除进程已经接手后完成，之后安装器才能退出。
 */
export function shredAfterExit(targets: string[]): Promise<void> {
  if (targets.length === 0) return Promise.resolve()
  // 不占用安装器所在或解压出来的目录
  const options = { stdio: 'ignore' as const, windowsHide: true, cwd: homedir() }
  if (process.platform !== 'win32') {
    const child = spawn(
      '/bin/sh',
      ['-c', POSIX_SHREDDER, 'hajimi-burn', String(process.pid), ...targets],
      { ...options, detached: true }
    )
    child.on('error', () => {})
    child.unref()
    return Promise.resolve()
  }
  const powershell = path.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe'
  )
  const child = spawn(
    powershell,
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', WINDOWS_LAUNCHER],
    {
      ...options,
      // 路径用环境变量传，避免命令行里的引号和中文问题
      env: {
        ...process.env,
        HAJIMI_BURN: targets.join('|'),
        HAJIMI_SHREDDER: WINDOWS_SHREDDER,
      },
    }
  )
  // 第一层启动完第二层就退出；最多等 10 秒，免得卡住退出
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 10_000)
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    child.on('exit', done)
    child.on('error', done)
  })
}
