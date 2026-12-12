// What kind of picture some bytes are, by their first bytes, never by the file name (3.1). Pure, so it has unit checks.

/** Custom tile icons and covers: at most 10 MB. */
export const MAX_IMAGE = 10 * 1024 * 1024

const ascii = (data: Uint8Array, from: number, to: number): string =>
  String.fromCharCode(...data.subarray(from, to))

/** Window backgrounds: JPG, PNG, BMP, GIF or WebP. Null if it's none of them. */
export function pictureExt(data: Uint8Array): string | null {
  if (data.length < 12) return null
  if (data[0] === 0xff && data[1] === 0xd8) return '.jpg'
  if (data[0] === 0x89 && ascii(data, 1, 4) === 'PNG') return '.png'
  if (ascii(data, 0, 2) === 'BM') return '.bmp'
  if (ascii(data, 0, 3) === 'GIF') return '.gif'
  if (ascii(data, 0, 4) === 'RIFF' && ascii(data, 8, 12) === 'WEBP') return '.webp'
  return null
}

/** Tile icons and covers: the background formats plus ICO and SVG (checked as text). */
export function iconImageExt(data: Uint8Array): string | null {
  const ext = pictureExt(data)
  if (ext) return ext
  if (data.length >= 6 && data[0] === 0 && data[1] === 0 && data[2] === 1 && data[3] === 0) return '.ico'
  // trimStart also drops a byte-order mark.
  const head = new TextDecoder().decode(data.subarray(0, 4096)).trimStart().toLowerCase()
  if (/^(<\?xml|<svg|<!--|<!doctype svg)/.test(head) && /<svg[\s>]/.test(head)) return '.svg'
  return null
}
