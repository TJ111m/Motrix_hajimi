import { type ChildProcess, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'

export interface Aria2Paths {
  binary: string
  conf: string
  dhtFile: string
  logFile: string
  defaultDir: string
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** 管理内置 aria2 进程，并通过 JSON-RPC 与之通信。 */
export class Aria2Engine {
  private child: ChildProcess | null = null
  private port = 0
  private readonly secret = randomBytes(16).toString('hex')
  private seq = 0
  private exitError: string | null = null

  async start(paths: Aria2Paths): Promise<void> {
    this.port = await freePort()
    const args = [
      `--conf-path=${paths.conf}`,
      '--enable-rpc=true',
      '--rpc-listen-all=false',
      `--rpc-listen-port=${this.port}`,
      `--rpc-secret=${this.secret}`,
      `--stop-with-process=${process.pid}`,
      `--dir=${paths.defaultDir}`,
      `--dht-file-path=${paths.dhtFile}`,
      `--log=${paths.logFile}`,
      '--log-level=warn',
      '--max-concurrent-downloads=1',
      '--continue=true',
      '--file-allocation=none',
      '--auto-file-renaming=false',
      '--follow-torrent=true',
      '--rpc-save-upload-metadata=false',
      '--seed-time=0',
      '--bt-enable-lpd=true',
      '--enable-dht=true',
    ]
    const child = spawn(paths.binary, args, {
      stdio: 'ignore',
      windowsHide: true,
    })
    this.child = child
    child.on('error', (err) => {
      this.exitError = `下载引擎启动失败：${err.message}`
    })
    child.on('exit', (code) => {
      if (this.child === child) {
        this.child = null
        this.exitError ??= `下载引擎意外退出（代码 ${code}）`
      }
    })

    for (let i = 0; i < 50; i++) {
      if (this.exitError) throw new Error(this.exitError)
      try {
        await this.call('aria2.getVersion')
        return
      } catch {
        await sleep(200)
      }
    }
    throw new Error('下载引擎启动超时')
  }

  get running(): boolean {
    return this.child !== null
  }

  async call<T = unknown>(method: string, ...params: unknown[]): Promise<T> {
    if (this.exitError) throw new Error(this.exitError)
    const res = await fetch(`http://127.0.0.1:${this.port}/jsonrpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: ++this.seq,
        method,
        params: [`token:${this.secret}`, ...params],
      }),
    })
    const body = (await res.json()) as {
      result?: T
      error?: { message: string }
    }
    if (body.error) throw new Error(body.error.message)
    return body.result as T
  }

  async stop(): Promise<void> {
    const child = this.child
    if (!child) return
    this.child = null
    try {
      await Promise.race([this.call('aria2.forceShutdown'), sleep(1500)])
    } catch {
      // 忽略，下面直接结束进程
    }
    await sleep(300)
    if (child.exitCode === null) child.kill()
  }
}
