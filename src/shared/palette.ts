// Adaptive accent (2.6): two accent colors from a picture's pixels (album art, a game cover). Pure, so it can be
// unit-checked with made-up pixels. Works in OKLab/OKLCH: grey, near-black and near-white pixels don't count, the
// strongest hue wins, the second color is another strong hue (else a neighbour of the first), and both are lifted
// so they read on Nova's dark background (lightness 0.74-0.88, chroma 0.10-0.19).

type Lab = [number, number, number]

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toGamma = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)

/** sRGB 0-255 → OKLab. */
export function oklab(r8: number, g8: number, b8: number): Lab {
  const r = toLinear(r8 / 255)
  const g = toLinear(g8 / 255)
  const b = toLinear(b8 / 255)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ]
}

/** OKLab → linear sRGB (may be out of 0-1). */
function linearRgb([L, a, b]: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ]
}

const inGamut = (rgb: number[]): boolean => rgb.every((c) => c >= -0.0005 && c <= 1.0005)

/** OKLCH → '#rrggbb', lowering chroma until it fits in sRGB. */
export function oklchHex(L: number, C: number, hDeg: number): string {
  const h = (hDeg * Math.PI) / 180
  let lo = 0
  let hi = C
  let rgb = linearRgb([L, C * Math.cos(h), C * Math.sin(h)])
  if (!inGamut(rgb)) {
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2
      if (inGamut(linearRgb([L, mid * Math.cos(h), mid * Math.sin(h)]))) lo = mid
      else hi = mid
    }
    rgb = linearRgb([L, lo * Math.cos(h), lo * Math.sin(h)])
  }
  return (
    '#' +
    rgb
      .map((c) =>
        Math.round(Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, c))))) * 255)
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  )
}

export const PALETTE_LIGHT = { min: 0.74, max: 0.88 }
export const PALETTE_CHROMA = { min: 0.1, max: 0.19 }
/** A pixel with less chroma than this is grey. */
const GREY = 0.05
const BINS = 24
const BIN = 360 / BINS

interface Pixel {
  L: number
  C: number
  h: number
  w: number
}

const hueDist = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

/** Weighted mean of the pixels within ±20° of a hue (averaged in OKLab so hues don't wrap wrongly). */
function meanNear(px: Pixel[], hue: number): { L: number; C: number; h: number } {
  let L = 0
  let a = 0
  let b = 0
  let w = 0
  for (const p of px) {
    if (hueDist(p.h, hue) > 20) continue
    const r = (p.h * Math.PI) / 180
    L += p.L * p.w
    a += p.C * Math.cos(r) * p.w
    b += p.C * Math.sin(r) * p.w
    w += p.w
  }
  if (!w) return { L: 0.8, C: 0.14, h: hue }
  a /= w
  b /= w
  return { L: L / w, C: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 }
}

const lift = ({ C, h }: { L: number; C: number; h: number }, L: number): string =>
  oklchHex(
    Math.min(PALETTE_LIGHT.max, Math.max(PALETTE_LIGHT.min, L)),
    Math.min(PALETTE_CHROMA.max, Math.max(PALETTE_CHROMA.min, C)),
    h
  )

/**
 * Two accent colors ('#rrggbb') from raw pixels, or null when the picture is mostly grey / black / white.
 * `order` is the byte order of each 4-byte pixel (Electron's toBitmap() on Windows is BGRA).
 */
export function paletteFrom(
  data: Uint8Array,
  order: 'rgba' | 'bgra' = 'rgba'
): [string, string] | null {
  const px: Pixel[] = []
  let opaque = 0
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    opaque++
    const [r, g, b] = order === 'rgba' ? [data[i], data[i + 1], data[i + 2]] : [data[i + 2], data[i + 1], data[i]]
    const [L, A, B] = oklab(r, g, b)
    const C = Math.hypot(A, B)
    if (C < GREY || L < 0.22 || L > 0.96) continue
    // Stronger colors count more; very dark ones less.
    px.push({ L, C, h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360, w: C * Math.min(1, L * 1.6) })
  }
  if (px.length < Math.max(6, opaque * 0.04)) return null

  // Hue histogram, smoothed with the neighbouring bins.
  const raw = new Array<number>(BINS).fill(0)
  for (const p of px) raw[Math.floor(p.h / BIN) % BINS] += p.w
  const score = raw.map((v, i) => v + 0.5 * (raw[(i + BINS - 1) % BINS] + raw[(i + 1) % BINS]))
  let first = 0
  for (let i = 1; i < BINS; i++) if (score[i] > score[first]) first = i
  let second = -1
  for (let i = 0; i < BINS; i++) {
    if (hueDist(i * BIN, first * BIN) < 45 || score[i] < score[first] * 0.12) continue
    if (second < 0 || score[i] > score[second]) second = i
  }

  const one = meanNear(px, first * BIN + BIN / 2)
  const two = second >= 0 ? meanNear(px, second * BIN + BIN / 2) : { ...one, h: (one.h + 40) % 360 }
  // The first color a little deeper than the second, like the built-in gradients.
  return [lift(one, Math.min(one.L, two.L) + 0.1), lift(two, Math.max(one.L, two.L) + 0.12)]
}
