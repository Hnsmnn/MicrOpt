import { readBarcodes, type ReaderOptions } from 'zxing-wasm/reader'
import { normalizeBarcode } from './barcode'

const BASE: ReaderOptions = { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: true, tryInvert: false, maxNumberOfSymbols: 1 }
export interface Gray { data: Uint8Array; width: number; height: number }

export function toGray(img: { data: Uint8ClampedArray; width: number; height: number }): Gray {
  const { data: d, width, height } = img, out = new Uint8Array(width * height)
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = (d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8
  return { data: out, width, height }
}
export function brightness(g: Gray) {
  let s = 0, n = 0
  for (let i = 0; i < g.data.length; i += 97) { s += g.data[i]; n++ }
  return s / n
}

const UP = 2, ROWS = 9, STEP = 40, AVG = 24, ROW_H = 10
/** Mehrere Abtastlinien unter dem Winkel. Entlang der Striche gemittelt (senkt Bildrauschen), quer dazu doppelt aufgelöst. */
function scanLines(g: Gray, deg: number): Float32Array[] {
  const { data, width: w, height: h } = g, a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a)
  const W = Math.round(Math.min(1000, Math.hypot(w * c, h * s)) * UP)
  return Array.from({ length: ROWS }, (_, r) => {
    const off = (r - (ROWS - 1) / 2) * STEP, line = new Float32Array(W)
    for (let x = 0; x < W; x++) {
      const u = (x - W / 2) / UP
      let sum = 0, n = 0
      for (let k = -AVG / 2; k < AVG / 2; k += 2) {
        const v = off + k, X = w / 2 + u * c - v * s, Y = h / 2 + u * s + v * c, i = X | 0, j = Y | 0
        if (X < 0 || Y < 0 || i >= w - 1 || j >= h - 1) continue
        const fx = X - i, fy = Y - j, p = j * w + i
        sum += (data[p] * (1 - fx) + data[p + 1] * fx) * (1 - fy) + (data[p + w] * (1 - fx) + data[p + w + 1] * fx) * fy
        n++
      }
      line[x] = n ? sum / n : 128
    }
    return line
  })
}
function gauss(l: Float32Array, sigma: number) {
  const r = Math.ceil(sigma * 2.5), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / 2 / sigma ** 2)), t = k.reduce((x, y) => x + y)
  return l.map((_, x) => { let a = 0; for (let i = 0; i < k.length; i++) a += k[i] * l[Math.min(l.length - 1, Math.max(0, x + i - r))]; return a / t })
}
/** Schärfen und Kontrast abschnittsweise spreizen, dann als kleines Bild an den Decoder geben. */
function render(lines: Float32Array[], sharp: number, sigma: number): ImageData {
  const W = lines[0].length, H = ROW_H * lines.length, px = new Uint8ClampedArray(W * H * 4).fill(255)
  lines.forEach((l, r) => {
    const b = sharp ? gauss(l, sigma) : l, m = l.map((v, i) => v + sharp * (v - b[i]))
    for (let s = 0; s < W; s += 20) {
      let lo = Infinity, hi = -Infinity
      for (let i = Math.max(0, s - 80); i < Math.min(W, s + 100); i++) { if (m[i] < lo) lo = m[i]; if (m[i] > hi) hi = m[i] }
      const f = 255 / Math.max(12, hi - lo)
      for (let x = s; x < Math.min(W, s + 20); x++) for (let y = 0; y < ROW_H; y++) { const p = 4 * ((r * ROW_H + y) * W + x); px[p] = px[p + 1] = px[p + 2] = (m[x] - lo) * f }
    }
  })
  return { data: px, width: W, height: H, colorSpace: 'srgb' } as ImageData
}
async function read(img: ImageData, rotate: boolean, minLineCount = 2): Promise<string | undefined> {
  const [r] = await readBarcodes(img, { ...BASE, tryRotate: rotate, minLineCount })
  if (!r?.isValid) return
  const p = normalizeBarcode(r.text, r.format)
  return p.ok ? p.code : undefined
}
const SHARP = [[0, 1], [2, 4], [5, 4], [8, 5], [14, 5]]
const TILTED = [45, -45, 22, -22]
/** sure: mehrere unabhängige Abtastlinien stimmen überein. Sonst ist eine Fehllesung möglich und es braucht mehr Bestätigung. */
export interface Reading { code: string; sure: boolean }
/** Erst das Rohbild, dann aufbereitete Linien. turn wechselt je Bild den schrägen Winkel, damit jedes Bild schnell bleibt. */
export async function decodeFrame(img: ImageData, turn: number, gray = toGray(img)): Promise<Reading | undefined> {
  let loose: string | undefined
  const raw = await read(img, true)
  if (raw) return { code: raw, sure: true }
  for (const deg of [0, 90, TILTED[turn % TILTED.length]]) {
    const lines = scanLines(gray, deg)
    for (const [s, sigma] of deg === 0 || deg === 90 ? SHARP : SHARP.slice(1, 4)) {
      const view = render(lines, s, sigma), c = await read(view, false)
      if (!c) continue
      if (await read(view, false, ROW_H + 2) === c) return { code: c, sure: true }
      loose ??= c
    }
  }
  return loose ? { code: loose, sure: false } : undefined
}
/** Einzelfoto: hier gibt es keine zweite Aufnahme zur Bestätigung, daher nur sichere Lesungen. */
export async function decodeStill(img: ImageData) {
  const gray = toGray(img)
  for (let t = 0; t < TILTED.length; t++) { const c = await decodeFrame(img, t, gray); if (c?.sure) return c.code }
}
/** Ein Code gilt nach zwei sicheren oder drei unsicheren gleichen Lesungen innerhalb von 3 s. */
export function confirmer(now = () => performance.now()) {
  const seen: { code: string; weight: number; t: number }[] = []
  return ({ code, sure }: Reading) => {
    const t = now()
    seen.push({ code, weight: sure ? 3 : 2, t })
    while (seen[0].t < t - 3000) seen.shift()
    return seen.reduce((sum, r) => sum + (r.code === code ? r.weight : 0), 0) >= 6
  }
}
