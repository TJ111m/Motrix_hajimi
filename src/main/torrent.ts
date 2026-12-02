import type { TorrentFile, TorrentMeta } from '../shared/types'

type BValue = Buffer | number | BValue[] | { [key: string]: BValue }

/** 极简 bencode 解码器，只用来读取种子元数据。 */
function decode(buf: Buffer): BValue {
  let pos = 0

  const readUntil = (char: number) => {
    const end = buf.indexOf(char, pos)
    if (end < 0) throw new Error('种子文件格式错误')
    const text = buf.toString('ascii', pos, end)
    pos = end + 1
    return text
  }

  const next = (): BValue => {
    const c = buf[pos]
    if (c === 0x69 /* i */) {
      pos++
      return Number(readUntil(0x65 /* e */))
    }
    if (c === 0x6c /* l */) {
      pos++
      const list: BValue[] = []
      while (buf[pos] !== 0x65) list.push(next())
      pos++
      return list
    }
    if (c === 0x64 /* d */) {
      pos++
      const dict: { [key: string]: BValue } = {}
      while (buf[pos] !== 0x65) {
        const key = (next() as Buffer).toString('utf8')
        dict[key] = next()
      }
      pos++
      return dict
    }
    if (c !== undefined && c >= 0x30 && c <= 0x39) {
      const len = Number(readUntil(0x3a /* : */))
      const value = buf.subarray(pos, pos + len)
      pos += len
      return value
    }
    throw new Error('种子文件格式错误')
  }

  return next()
}

function text(dict: Record<string, BValue>, key: string): string | null {
  const value = dict[`${key}.utf-8`] ?? dict[key]
  return Buffer.isBuffer(value) ? value.toString('utf8') : null
}

export function parseTorrent(buf: Buffer): TorrentMeta {
  const root = decode(buf) as Record<string, BValue>
  const info = root.info as Record<string, BValue> | undefined
  if (!info || typeof info !== 'object') throw new Error('种子缺少 info 字段')

  const name = text(info, 'name')
  if (!name) throw new Error('种子缺少名称')

  const rawFiles = info.files as Record<string, BValue>[] | undefined
  let files: TorrentFile[]
  if (Array.isArray(rawFiles)) {
    files = rawFiles.map((file) => {
      const parts = (file['path.utf-8'] ?? file.path) as Buffer[]
      return {
        path: parts.map((p) => p.toString('utf8')).join('/'),
        length: Number(file.length),
      }
    })
  } else {
    files = [{ path: name, length: Number(info.length) }]
  }

  return {
    name,
    files,
    totalLength: files.reduce((sum, f) => sum + f.length, 0),
    multiFile: Array.isArray(rawFiles),
    isPrivate: info.private === 1,
  }
}
