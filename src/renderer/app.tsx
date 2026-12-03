import { CubicGlassGradient } from '@renderer/components/cubic-glass'
import { Button } from '@renderer/components/ui/button'
import { Progress } from '@renderer/components/ui/progress'
import { Switch } from '@renderer/components/ui/switch'
import { formatBytes, formatEta, formatSpeed } from '@renderer/lib/format'
import { cn } from '@renderer/lib/utils'
import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  CircleCheck,
  Download,
  Flame,
  FolderOpen,
  HardDrive,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import type {
  AppInfo,
  DownloadPhase,
  DownloadStatus,
} from '../shared/types'

const api = window.hajimi

const PHASE_LABEL: Record<DownloadPhase, string> = {
  idle: '准备就绪',
  starting: '正在连接',
  active: '下载中',
  paused: '已暂停',
  complete: '下载完毕',
  error: '下载出错',
}

const PHASE_DOT: Record<DownloadPhase, string> = {
  idle: 'bg-emerald-500',
  starting: 'bg-sky-500 animate-pulse',
  active: 'bg-sky-500 animate-pulse',
  paused: 'bg-amber-500',
  complete: 'bg-emerald-500',
  error: 'bg-red-500',
}

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [dir, setDir] = useState('')
  const [freeSpace, setFreeSpace] = useState<number | null>(null)
  const [limitEnabled, setLimitEnabled] = useState(false)
  const [limitMb, setLimitMb] = useState('5')
  const [status, setStatus] = useState<DownloadStatus | null>(null)
  const [started, setStarted] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.getInfo().then((value) => {
      setInfo(value)
      setDir(value.defaultDir)
    })
  }, [])

  useEffect(() => {
    if (!dir) return
    let stale = false
    api.getFreeSpace(dir).then((value) => {
      if (!stale) setFreeSpace(value)
    })
    return () => {
      stale = true
    }
  }, [dir])

  // 开始下载后每秒刷新一次进度，完成或出错后停止
  const polling = useRef(false)
  useEffect(() => {
    if (!started) return
    polling.current = true
    let timer: number | undefined
    const tick = async () => {
      const next = await api.getStatus()
      if (!polling.current) return
      setStatus(next)
      if (next.phase === 'complete' || next.phase === 'error') return
      timer = window.setTimeout(tick, 1000)
    }
    void tick()
    return () => {
      polling.current = false
      window.clearTimeout(timer)
    }
  }, [started])

  const start = useCallback(async () => {
    setBusy(true)
    setStarted(false)
    setStatus(null)
    try {
      const mb = Number.parseFloat(limitMb)
      await api.start({
        dir,
        maxDownloadLimit:
          limitEnabled && mb > 0 ? Math.round(mb * 1024 * 1024) : 0,
      })
    } catch {
      // 错误信息由 getStatus 返回
    } finally {
      setStarted(true)
      setBusy(false)
    }
  }, [dir, limitEnabled, limitMb])

  const chooseDir = async () => {
    const picked = await api.chooseDirectory(dir)
    if (picked) setDir(picked)
  }

  const togglePause = async () => {
    if (!status) return
    if (status.phase === 'paused') await api.resume()
    else await api.pause()
    setStatus(await api.getStatus())
  }

  const torrent = info?.torrent ?? null
  const phase: DownloadPhase = status?.phase ?? (busy ? 'starting' : 'idle')
  const showSetup = !started && !busy
  const isMac = info?.platform === 'darwin'

  return (
    <div className="flex h-full flex-col">
      <header
        className={cn(
          'app-drag flex h-11 shrink-0 items-center gap-2.5 pr-40',
          isMac ? 'pl-[84px]' : 'pl-5'
        )}
      >
        <span
          aria-hidden="true"
          className="h-2.5 w-11 shrink-0 bg-foreground"
          style={{
            maskImage: 'url("./mo-logo.svg")',
            maskPosition: 'center',
            maskRepeat: 'no-repeat',
            maskSize: 'contain',
          }}
        />
        <span className="text-xs font-medium text-muted-foreground">
          {info?.appName ?? '哈基米种子安装器'}
        </span>
      </header>

      <main className="relative mx-2 mb-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-background shadow-[0_0_0_1px_var(--border),0_1px_3px_rgb(0_0_0/0.04)]">
        <CubicGlassGradient
          preset="blue-pink"
          className="absolute inset-x-0 bottom-0 h-[64%]"
        />

        {info && !torrent ? (
          <MissingTorrent message={info.torrentError ?? '没有内置种子'} />
        ) : (
          <>
            <section className="relative z-10 px-8 pt-7">
              <p className="text-xs font-medium text-muted-foreground">
                种子全名
              </p>
              <h1
                title={torrent?.name}
                className="mt-1 line-clamp-3 text-2xl leading-tight font-bold tracking-tight break-all select-text"
              >
                {torrent?.name ?? '正在读取种子…'}
              </h1>
              {torrent && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Pill>{formatBytes(torrent.totalLength)}</Pill>
                  <Pill>{torrent.files.length} 个文件</Pill>
                </div>
              )}
            </section>

            <section className="relative z-10 flex min-h-0 flex-1 flex-col px-8 pt-6">
              {showSetup && torrent && (
                <SetupPanel
                  dir={dir}
                  freeSpace={freeSpace}
                  required={torrent.totalLength}
                  limitEnabled={limitEnabled}
                  limitMb={limitMb}
                  onChooseDir={chooseDir}
                  onLimitEnabled={setLimitEnabled}
                  onLimitMb={setLimitMb}
                  onStart={start}
                  burnAfterUse={info?.burnAfterUse ?? false}
                />
              )}
              {!showSetup && phase !== 'complete' && phase !== 'error' && (
                <ProgressPanel
                  status={status}
                  phase={phase}
                  onTogglePause={togglePause}
                />
              )}
              {phase === 'complete' && status && (
                <CompletePanel
                  targetPath={status.targetPath ?? dir}
                  burnAfterUse={info?.burnAfterUse ?? false}
                />
              )}
              {phase === 'error' && (
                <ErrorPanel
                  message={status?.errorMessage ?? '未知错误'}
                  onRetry={start}
                  onBack={() => {
                    setStarted(false)
                    setStatus(null)
                  }}
                />
              )}
            </section>
          </>
        )}

        <footer className="relative z-10 flex items-center justify-between gap-2 px-6 pb-4">
          <div className="flex h-7 items-center gap-2.5 rounded-full bg-background/70 px-3 text-xs tabular-nums backdrop-blur-md">
            <span className="flex items-center gap-1">
              <ArrowUp className="size-3.5 text-up" />
              {formatSpeed(status?.uploadSpeed ?? 0)}
            </span>
            <span className="h-3 w-px bg-border" />
            <span className="flex items-center gap-1">
              <ArrowDown className="size-3.5 text-down" />
              {formatSpeed(status?.downloadSpeed ?? 0)}
            </span>
          </div>
          <div className="flex h-7 items-center gap-2 rounded-full bg-background/70 px-3 text-xs font-medium backdrop-blur-md">
            <span className={cn('size-2 rounded-full', PHASE_DOT[phase])} />
            {PHASE_LABEL[phase]}
          </div>
        </footer>
      </main>
    </div>
  )
}

function Pill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-7 items-center rounded-full border bg-background/80 px-3 text-xs font-medium tabular-nums">
      {children}
    </span>
  )
}

function Card({
  className,
  children,
}: {
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'rounded-2xl border bg-card/85 shadow-xs backdrop-blur-xl',
        className
      )}
    >
      {children}
    </div>
  )
}

function SetupPanel(props: {
  dir: string
  freeSpace: number | null
  required: number
  limitEnabled: boolean
  limitMb: string
  onChooseDir: () => void
  onLimitEnabled: (value: boolean) => void
  onLimitMb: (value: string) => void
  onStart: () => void
  burnAfterUse: boolean
}) {
  const notEnough = props.freeSpace !== null && props.freeSpace < props.required
  return (
    <div className="flex flex-col gap-5">
      <Card className="divide-y">
        <div className="flex items-center gap-4 px-5 py-4">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm font-medium">保存位置</p>
            <p
              title={props.dir}
              className="truncate text-xs text-muted-foreground select-text"
            >
              {props.dir || '—'}
            </p>
            <p
              className={cn(
                'flex items-center gap-1 text-xs',
                notEnough ? 'text-destructive' : 'text-muted-foreground'
              )}
            >
              <HardDrive className="size-3" />
              需要 {formatBytes(props.required)}
              {props.freeSpace !== null &&
                ` · 可用 ${formatBytes(props.freeSpace)}`}
              {notEnough && '（空间不足）'}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={props.onChooseDir}
          >
            <FolderOpen />
            更改
          </Button>
        </div>
        <div className="flex items-center gap-4 px-5 py-4">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm font-medium">限制下载速度</p>
            <p className="text-xs text-muted-foreground">
              默认不限速，开启后按设定的速度上限下载
            </p>
          </div>
          {props.limitEnabled && (
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={0.1}
                step={0.5}
                value={props.limitMb}
                onChange={(e) => props.onLimitMb(e.target.value)}
                className="h-8 w-20 rounded-md border bg-background px-2 text-right text-sm tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              />
              <span className="text-xs text-muted-foreground">MB/s</span>
            </div>
          )}
          <Switch
            checked={props.limitEnabled}
            onCheckedChange={props.onLimitEnabled}
          />
        </div>
      </Card>
      <div className="flex items-center justify-end gap-4">
        {props.burnAfterUse && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Flame className="size-3.5 text-orange-500" />
            一次性安装器：下载完毕后自动销毁，不能再次使用
          </p>
        )}
        <Button
          size="lg"
          className="rounded-full px-8"
          disabled={!props.dir}
          onClick={props.onStart}
        >
          <Download />
          开始下载
        </Button>
      </div>
    </div>
  )
}

function ProgressPanel({
  status,
  phase,
  onTogglePause,
}: {
  status: DownloadStatus | null
  phase: DownloadPhase
  onTogglePause: () => void
}) {
  const total = status?.totalLength ?? 0
  const done = status?.completedLength ?? 0
  const percent = total > 0 ? (done / total) * 100 : 0
  const waiting = phase === 'starting' || (phase === 'active' && done === 0)
  return (
    <Card className="px-6 py-5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-muted-foreground">
            {waiting ? '正在连接节点…' : PHASE_LABEL[phase]}
          </p>
          <p className="mt-1 text-5xl font-bold tracking-tight tabular-nums">
            {percent.toFixed(1)}
            <span className="ml-0.5 text-2xl">%</span>
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="rounded-full"
          disabled={!status || waiting}
          onClick={onTogglePause}
        >
          {phase === 'paused' ? <Play /> : <Pause />}
          {phase === 'paused' ? '继续' : '暂停'}
        </Button>
      </div>
      <Progress
        value={percent}
        className="mt-4 h-2.5"
        indicatorClassName="bg-gradient-to-r from-[#5891ff] via-[#bea8fa] to-[#ffa5e4]"
      />
      <div className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
        <span>
          {formatBytes(done)} / {formatBytes(total)}
        </span>
        <span>
          剩余时间 {formatEta(total - done, status?.downloadSpeed ?? 0)}
        </span>
        <span>
          {status?.connections ?? 0} 个节点正在从哈基米云宇宙存储中心中传输数据
        </span>
      </div>
    </Card>
  )
}

function CompletePanel({
  targetPath,
  burnAfterUse,
}: {
  targetPath: string
  burnAfterUse: boolean
}) {
  return (
    <Card className="px-6 py-5">
      <div className="flex items-center gap-3">
        <CircleCheck className="size-8 text-emerald-500" />
        <p className="text-3xl font-bold tracking-tight">下载完毕</p>
      </div>
      <p className="mt-4 text-xs font-medium text-muted-foreground">
        文件位于
      </p>
      <p className="mt-1 rounded-lg bg-muted px-3 py-2 font-mono text-xs break-all select-text">
        {targetPath}
      </p>
      {burnAfterUse && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Flame className="size-3.5 shrink-0 text-orange-500" />
          本安装器已失效，关闭后会自动删除（连同装着它的压缩包）
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button
          variant="outline"
          className="rounded-full"
          onClick={() => api.openTarget()}
        >
          <FolderOpen />
          打开所在位置
        </Button>
        <Button className="rounded-full px-6" onClick={() => api.quit()}>
          关闭
        </Button>
      </div>
    </Card>
  )
}

function ErrorPanel({
  message,
  onRetry,
  onBack,
}: {
  message: string
  onRetry: () => void
  onBack: () => void
}) {
  return (
    <Card className="px-6 py-5">
      <div className="flex items-center gap-3">
        <CircleAlert className="size-7 text-destructive" />
        <p className="text-2xl font-bold tracking-tight">下载出错</p>
      </div>
      <p className="mt-3 text-sm break-all text-muted-foreground select-text">
        {message}
      </p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" className="rounded-full" onClick={onBack}>
          返回设置
        </Button>
        <Button className="rounded-full px-6" onClick={onRetry}>
          <RotateCcw />
          重试
        </Button>
      </div>
    </Card>
  )
}

function MissingTorrent({ message }: { message: string }) {
  return (
    <section className="relative z-10 flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
      <CircleAlert className="size-8 text-destructive" />
      <p className="text-xl font-bold">{message}</p>
      <Button className="mt-2 rounded-full px-6" onClick={() => api.quit()}>
        关闭
      </Button>
    </section>
  )
}
