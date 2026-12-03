import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, statfs, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  net,
  shell,
} from 'electron'
import type {
  AppInfo,
  DownloadPhase,
  DownloadStatus,
  StartOptions,
  TorrentMeta,
} from '../shared/types'
import { Aria2Engine } from './aria2'
import {
  findInstaller,
  findInstallerZips,
  type Installer,
  shredAfterExit,
} from './burn'
import { parseTorrent } from './torrent'
import { TrackerList } from './trackers'

const APP_NAME = '哈基米种子安装器'
const isMac = process.platform === 'darwin'

app.setName(APP_NAME)

const resourcesDir = app.isPackaged
  ? process.resourcesPath
  : path.join(app.getAppPath(), 'resources')
const torrentPath = path.join(resourcesDir, 'bundle.torrent')
const enginePath = path.join(
  resourcesDir,
  'engine',
  process.platform === 'win32' ? 'aria2c.exe' : 'aria2c'
)
const statePath = () => path.join(app.getPath('userData'), 'hajimi.json')
// 阅后即焚只对打包后的发布版生效，开发模式不会删除任何东西
const burnAfterUse = app.isPackaged

const engine = new Aria2Engine()
let enginePromise: Promise<void> | null = null
let trackerList: TrackerList | null = null
let win: BrowserWindow | null = null
let torrentBuffer: Buffer | null = null
let torrent: TorrentMeta | null = null
let torrentError: string | null = null
let gid: string | null = null
let targetPath: string | null = null
let startError: string | null = null
let lastPhase: DownloadPhase = 'idle'
let quitting = false
/** 本安装包的编号，打包时随机生成 */
let buildId: string | null = null
let burning: Promise<void> | null = null
let installer: Installer | null = null
let installerZips: string[] = []

interface State {
  dir?: string
  /** 已经用过（下载完毕）的安装包编号 */
  burned?: string[]
}

async function loadState(): Promise<State> {
  try {
    return JSON.parse(await readFile(statePath(), 'utf8'))
  } catch {
    return {}
  }
}

async function saveState(patch: State) {
  const state = { ...(await loadState()), ...patch }
  await mkdir(path.dirname(statePath()), { recursive: true })
  await writeFile(statePath(), JSON.stringify(state))
}

async function readBuildId(): Promise<string | null> {
  try {
    const info = JSON.parse(
      await readFile(path.join(resourcesDir, 'build.json'), 'utf8')
    )
    return typeof info.id === 'string' ? info.id : null
  } catch {
    return null
  }
}

/**
 * 阅后即焚：记下这个安装包已经用过，删掉装着它的 zip。
 * 安装器本身正在运行，退出时再删（见 before-quit）。
 */
function burn(): Promise<void> {
  if (!burnAfterUse) return Promise.resolve()
  burning ??= (async () => {
    if (buildId) {
      const { burned = [] } = await loadState()
      if (!burned.includes(buildId)) {
        await saveState({ burned: [...burned, buildId] })
      }
    }
    installer = findInstaller(resourcesDir)
    if (!installer) return
    installerZips = await findInstallerZips(installer, [
      path.dirname(installer.file),
      path.dirname(path.dirname(installer.file)),
      app.getPath('downloads'),
      app.getPath('desktop'),
    ])
    await Promise.all(
      installerZips.map((zip) => rm(zip, { force: true }).catch(() => {}))
    )
  })().catch((err) => console.error('[hajimi] 阅后即焚失败', err))
  return burning
}

function ensureEngine(): Promise<void> {
  enginePromise ??= (async () => {
    const userData = app.getPath('userData')
    await mkdir(userData, { recursive: true })
    await engine.start({
      binary: enginePath,
      conf: path.join(resourcesDir, 'aria2.conf'),
      dhtFile: path.join(userData, 'dht.dat'),
      logFile: path.join(userData, 'aria2.log'),
      defaultDir: app.getPath('downloads'),
    })
  })().catch((err) => {
    enginePromise = null
    throw err
  })
  return enginePromise
}

function titleBarColors() {
  return nativeTheme.shouldUseDarkColors
    ? { color: '#1d1d20', symbolColor: '#f2f2f2' }
    : { color: '#eceef2', symbolColor: '#1f1f1f' }
}

function createWindow() {
  const colors = titleBarColors()
  win = new BrowserWindow({
    width: 760,
    height: 580,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    title: APP_NAME,
    backgroundColor: colors.color,
    titleBarStyle: 'hidden',
    ...(isMac
      ? { trafficLightPosition: { x: 18, y: 17 } }
      : { titleBarOverlay: { ...colors, height: 44 } }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  })

  win.once('ready-to-show', () => win?.show())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())

  win.on('close', (event) => {
    if (quitting || !win) return
    const busy = ['starting', 'active', 'paused'].includes(lastPhase)
    if (busy) {
      const choice = dialog.showMessageBoxSync(win, {
        type: 'question',
        buttons: ['退出', '继续下载'],
        defaultId: 1,
        cancelId: 1,
        title: APP_NAME,
        message: '下载尚未完成，确定要退出吗？',
        detail: '下次打开后选择相同的保存位置即可继续下载。',
      })
      if (choice !== 0) {
        event.preventDefault()
        return
      }
    }
    quitting = true
    app.quit()
  })

  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) win.loadURL(devUrl)
  else win.loadFile(path.join(__dirname, 'renderer', 'index.html'))
}

async function nearestExistingDir(dir: string): Promise<string> {
  let current = path.resolve(dir)
  while (!existsSync(current)) {
    const parent = path.dirname(current)
    if (parent === current) break
    current = parent
  }
  return current
}

function registerIpc() {
  ipcMain.handle('hajimi:getInfo', async (): Promise<AppInfo> => {
    const state = await loadState()
    return {
      appName: APP_NAME,
      version: app.getVersion(),
      platform: process.platform,
      torrent,
      torrentError,
      defaultDir: state.dir || app.getPath('downloads'),
      burnAfterUse,
    }
  })

  ipcMain.handle('hajimi:getFreeSpace', async (_e, dir: string) => {
    try {
      const stats = await statfs(await nearestExistingDir(dir))
      return stats.bavail * stats.bsize
    } catch {
      return null
    }
  })

  ipcMain.handle('hajimi:chooseDirectory', async (_e, current: string) => {
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      title: '选择保存位置',
      defaultPath: current,
      properties: ['openDirectory', 'createDirectory'],
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })

  ipcMain.handle('hajimi:start', async (_e, options: StartOptions) => {
    if (!torrentBuffer || !torrent) throw new Error('没有可下载的种子')
    startError = null
    lastPhase = 'starting'
    try {
      const dir = path.resolve(options.dir)
      await mkdir(dir, { recursive: true })
      await saveState({ dir })
      await ensureEngine()
      if (gid) {
        await engine.call('aria2.forceRemove', gid).catch(() => {})
        await engine.call('aria2.removeDownloadResult', gid).catch(() => {})
      }
      const limit = Math.max(0, Math.floor(options.maxDownloadLimit || 0))
      const taskOptions: Record<string, string> = {
        dir,
        'max-download-limit': String(limit),
        'seed-time': '0',
        'check-integrity': 'true',
      }
      // 私有种子只能用自带的 Tracker；公开种子追加自动获取的公共 Tracker
      const trackers =
        torrent.isPrivate || !trackerList ? [] : await trackerList.get(5000)
      if (trackers.length > 0) taskOptions['bt-tracker'] = trackers.join(',')
      console.log(`[hajimi] 追加公共 Tracker ${trackers.length} 个`)
      gid = await engine.call<string>(
        'aria2.addTorrent',
        torrentBuffer.toString('base64'),
        [],
        taskOptions
      )
      targetPath = path.join(dir, torrent.name)
    } catch (err) {
      startError = err instanceof Error ? err.message : String(err)
      lastPhase = 'error'
      throw err
    }
  })

  ipcMain.handle('hajimi:getStatus', async (): Promise<DownloadStatus> => {
    const status: DownloadStatus = {
      phase: 'idle',
      completedLength: 0,
      totalLength: torrent?.totalLength ?? 0,
      downloadSpeed: 0,
      uploadSpeed: 0,
      connections: 0,
      targetPath,
      errorMessage: null,
    }
    if (startError) {
      status.phase = 'error'
      status.errorMessage = startError
    } else if (gid) {
      try {
        const s = await engine.call<Record<string, string>>(
          'aria2.tellStatus',
          gid,
          [
            'status',
            'completedLength',
            'totalLength',
            'downloadSpeed',
            'uploadSpeed',
            'connections',
            'errorMessage',
          ]
        )
        status.completedLength = Number(s.completedLength) || 0
        status.totalLength = Number(s.totalLength) || status.totalLength
        status.downloadSpeed = Number(s.downloadSpeed) || 0
        status.uploadSpeed = Number(s.uploadSpeed) || 0
        status.connections = Number(s.connections) || 0
        status.phase =
          s.status === 'complete'
            ? 'complete'
            : s.status === 'paused'
              ? 'paused'
              : s.status === 'error' || s.status === 'removed'
                ? 'error'
                : s.status === 'waiting'
                  ? 'starting'
                  : 'active'
        if (status.phase === 'error') {
          status.errorMessage = s.errorMessage || '下载失败'
        }
      } catch (err) {
        status.phase = 'error'
        status.errorMessage = err instanceof Error ? err.message : String(err)
      }
    }
    lastPhase = status.phase
    if (status.phase === 'complete') void burn()
    return status
  })

  // 正在校验或连接时 aria2 可能拒绝暂停，忽略即可，下次轮询会反映真实状态
  ipcMain.handle('hajimi:pause', async () => {
    if (gid) await engine.call('aria2.forcePause', gid).catch(() => {})
  })

  ipcMain.handle('hajimi:resume', async () => {
    if (gid) await engine.call('aria2.unpause', gid).catch(() => {})
  })

  ipcMain.handle('hajimi:openTarget', async () => {
    if (!targetPath || !torrent) return
    if (torrent.multiFile) await shell.openPath(targetPath)
    else shell.showItemInFolder(targetPath)
  })

  ipcMain.handle('hajimi:quit', () => {
    quitting = true
    app.quit()
  })
}

async function loadTorrent() {
  try {
    torrentBuffer = await readFile(torrentPath)
    torrent = parseTorrent(torrentBuffer)
  } catch (err) {
    torrentError =
      err instanceof Error && 'code' in err && err.code === 'ENOENT'
        ? '安装器中没有内置种子文件'
        : `种子文件无法读取：${err instanceof Error ? err.message : err}`
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
  })

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(
      isMac
        ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }])
        : null
    )
    nativeTheme.on('updated', () => {
      if (!isMac) win?.setTitleBarOverlay({ ...titleBarColors(), height: 44 })
    })
    buildId = await readBuildId()
    const { burned = [] } = await loadState()
    if (burnAfterUse && buildId && burned.includes(buildId)) {
      // 这个安装包已经用过：只显示「已失效」，并再删一次（可能是它的副本）
      torrentError = '这个安装器已经用过，不能再次使用'
      void burn()
    } else {
      await loadTorrent()
    }
    // 每次启动后台更新公共 Tracker 列表，失败时沿用上次的缓存
    trackerList = new TrackerList(
      path.join(app.getPath('userData'), 'trackers.json'),
      (url, init) => net.fetch(url, init)
    )
    void trackerList.refresh()
    registerIpc()
    createWindow()
    // 提前启动引擎，点击“开始下载”时无需等待
    if (torrent) ensureEngine().catch(() => {})
  })

  app.on('window-all-closed', () => app.quit())

  // 退出前先停掉引擎、等阅后即焚删完压缩包，再交给独立进程在退出后删除安装器本身
  let readyToQuit = false
  let cleaningUp = false
  app.on('before-quit', (event) => {
    quitting = true
    if (readyToQuit) return
    event.preventDefault()
    if (cleaningUp) return
    cleaningUp = true
    void (async () => {
      await Promise.allSettled([
        engine.running ? engine.stop() : null,
        burning,
      ])
      if (burning && installer) {
        await shredAfterExit([installer.file, ...installerZips])
      }
      readyToQuit = true
      app.quit()
    })()
  })
}
