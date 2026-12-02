import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * 公共 Tracker 列表来源。每组内按顺序尝试（CDN 优先，GitHub 兜底），
 * 各组结果合并去重。
 */
const SOURCES: string[][] = [
  [
    'https://cdn.jsdelivr.net/gh/ngosang/trackerslist@master/trackers_best.txt',
    'https://raw.githubusercontent.com/ngosang/trackerslist/master/trackers_best.txt',
  ],
  [
    'https://cdn.jsdelivr.net/gh/XIU2/TrackersListCollection@master/best.txt',
    'https://raw.githubusercontent.com/XIU2/TrackersListCollection/master/best.txt',
  ],
]

const TRACKER_RE = /^(udp|https?|wss?):\/\/\S+$/i
const REQUEST_TIMEOUT_MS = 8000

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export function parseTrackerList(text: string): string[] {
  return text
    .split(/[\r\n,]+/)
    .map((line) => line.trim())
    .filter((line) => TRACKER_RE.test(line))
}

async function fetchGroup(urls: string[], fetchFn: Fetch): Promise<string[]> {
  for (const url of urls) {
    try {
      const res = await fetchFn(url, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      if (!res.ok) continue
      const list = parseTrackerList(await res.text())
      if (list.length > 0) return list
    } catch {
      // 换下一个地址
    }
  }
  return []
}

/**
 * 每次启动时在后台联网更新 Tracker 列表；更新成功写入缓存，
 * 失败则沿用上一次缓存的列表。
 */
export class TrackerList {
  private trackers: string[] = []
  private refreshing: Promise<void> | null = null

  constructor(
    private readonly cacheFile: string,
    private readonly fetchFn: Fetch
  ) {}

  refresh(): Promise<void> {
    this.refreshing ??= (async () => {
      await this.loadCache()
      const groups = await Promise.all(
        SOURCES.map((urls) => fetchGroup(urls, this.fetchFn))
      )
      const merged = [...new Set(groups.flat())]
      if (merged.length === 0) return
      this.trackers = merged
      await mkdir(path.dirname(this.cacheFile), { recursive: true })
      await writeFile(
        this.cacheFile,
        JSON.stringify({ updatedAt: new Date().toISOString(), trackers: merged })
      )
    })().catch(() => {})
    return this.refreshing
  }

  /** 最多等待 waitMs 让本次更新完成，超时则返回当前已有的列表。 */
  async get(waitMs: number): Promise<string[]> {
    if (this.refreshing) {
      await Promise.race([
        this.refreshing,
        new Promise((r) => setTimeout(r, waitMs)),
      ])
    }
    return this.trackers
  }

  private async loadCache() {
    try {
      const data = JSON.parse(await readFile(this.cacheFile, 'utf8'))
      if (Array.isArray(data.trackers)) {
        this.trackers = data.trackers.filter(
          (t: unknown) => typeof t === 'string' && TRACKER_RE.test(t)
        )
      }
    } catch {
      // 没有缓存
    }
  }
}
