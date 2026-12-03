// Steam's binary KeyValues format (appcache/stats/*.bin). Each entry is a type byte, a NUL-terminated name, then
// the value; 0x08 ends the current object. Pure: no Electron, no file access.
export type KV = { [key: string]: KVValue }
export type KVValue = KV | string | number | bigint

const END = 0x08

export function parseBinaryKV(buf: Buffer): KV {
  let pos = 0
  const cstr = (): string => {
    const end = buf.indexOf(0, pos)
    if (end < 0) throw new Error('unterminated string')
    const s = buf.toString('utf8', pos, end)
    pos = end + 1
    return s
  }
  const object = (): KV => {
    const out: KV = {}
    while (pos < buf.length) {
      const type = buf[pos++]
      if (type === END) return out
      const name = cstr()
      switch (type) {
        case 0x00:
          out[name] = object()
          break
        case 0x01:
          out[name] = cstr()
          break
        case 0x02: // int32
        case 0x04: // pointer
          out[name] = buf.readInt32LE(pos)
          pos += 4
          break
        case 0x03:
          out[name] = buf.readFloatLE(pos)
          pos += 4
          break
        case 0x06: // color
          out[name] = buf.readUInt32LE(pos)
          pos += 4
          break
        case 0x07:
          out[name] = buf.readBigUInt64LE(pos)
          pos += 8
          break
        case 0x0a:
          out[name] = buf.readBigInt64LE(pos)
          pos += 8
          break
        case 0x05: {
          // UTF-16 string, NUL (two bytes) terminated
          let end = pos
          while (end + 1 < buf.length && (buf[end] !== 0 || buf[end + 1] !== 0)) end += 2
          out[name] = buf.toString('utf16le', pos, end)
          pos = end + 2
          break
        }
        default:
          throw new Error(`unknown type 0x${type.toString(16)} at ${pos - 1}`)
      }
    }
    return out
  }
  return object()
}

export const isKV = (v: KVValue | undefined): v is KV => typeof v === 'object' && v !== null

/** Case-insensitive child lookup (Steam isn't consistent about key case). */
export function child(kv: KV | undefined, key: string): KVValue | undefined {
  if (!kv) return undefined
  if (key in kv) return kv[key]
  const k = Object.keys(kv).find((x) => x.toLowerCase() === key.toLowerCase())
  return k === undefined ? undefined : kv[k]
}

export const num = (v: KVValue | undefined): number | undefined =>
  typeof v === 'number' ? v : typeof v === 'bigint' ? Number(v) : typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : undefined
