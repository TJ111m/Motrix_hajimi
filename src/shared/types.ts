export interface TorrentFile {
  path: string
  length: number
}

export interface TorrentMeta {
  /** 种子全名（info.name，优先 UTF-8 字段） */
  name: string
  totalLength: number
  files: TorrentFile[]
  /** 多文件种子会在保存目录下创建同名文件夹 */
  multiFile: boolean
  /** 私有种子（BEP 27）只能使用自带的 Tracker */
  isPrivate: boolean
}

export interface AppInfo {
  appName: string
  version: string
  platform: NodeJS.Platform
  torrent: TorrentMeta | null
  torrentError: string | null
  defaultDir: string
  /** 阅后即焚：下载完毕后安装器作废并自动删除（只在打包后的发布版开启） */
  burnAfterUse: boolean
}

export interface StartOptions {
  dir: string
  /** 下载限速，字节/秒；0 表示不限速 */
  maxDownloadLimit: number
}

export type DownloadPhase =
  | 'idle'
  | 'starting'
  | 'active'
  | 'paused'
  | 'complete'
  | 'error'

export interface DownloadStatus {
  phase: DownloadPhase
  completedLength: number
  totalLength: number
  downloadSpeed: number
  uploadSpeed: number
  /** 已连接、正在交换数据的节点数 */
  connections: number
  /** 下载完成后文件（或文件夹）所在的完整路径 */
  targetPath: string | null
  errorMessage: string | null
}

export interface HajimiApi {
  getInfo(): Promise<AppInfo>
  getFreeSpace(dir: string): Promise<number | null>
  chooseDirectory(current: string): Promise<string | null>
  start(options: StartOptions): Promise<void>
  getStatus(): Promise<DownloadStatus>
  pause(): Promise<void>
  resume(): Promise<void>
  openTarget(): Promise<void>
  quit(): Promise<void>
}
