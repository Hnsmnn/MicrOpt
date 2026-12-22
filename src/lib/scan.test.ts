import fs from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { prepareZXingModule } from 'zxing-wasm/reader'
import { confirmer, decodeFrame, decodeStill } from './scan'

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const R = L.map(x => [...x].map(b => b === '1' ? '0' : '1').join('')), G = R.map(x => [...x].reverse().join(''))
// 4006381333931: erste Ziffer 4 → Muster LGLLGG
const BITS = '101' + [...'006381'].map((d, i) => ('LGLLGG'[i] === 'L' ? L : G)[+d]).join('') + '01010' + [...'333931'].map(d => R[+d]).join('') + '101'
/** Kamerabild mit Unschärfe (px), Helligkeit, Rauschen und Drehung. Der Zufall ist fest gesetzt. */
function frame({ mod = 5, blur = 1, light = 1, noise = 4, deg = 0, seed = 1 }: { mod?: number; blur?: number; light?: number; noise?: number; deg?: number; seed?: number }, blank = false): ImageData {
  const w = 720, h = 720, data = new Uint8ClampedArray(w * h * 4).fill(255), a = deg * Math.PI / 180, bw = 95 * mod
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const ink = (u: number) => { const b = Math.floor((u + bw / 2) / mod); return b >= 0 && b < 95 && BITS[b] === '1' ? 30 : Math.abs(u) < bw * 0.62 ? 235 : 150 }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x - w / 2) * Math.cos(a) + (y - h / 2) * Math.sin(a), v = (y - h / 2) * Math.cos(a) - (x - w / 2) * Math.sin(a)
    let s = 0, n = 0
    for (let k = -2 * blur; k <= 2 * blur; k += blur / 2) { const g = Math.exp(-k * k / 2 / blur / blur); s += g * (Math.abs(v) < bw * 0.4 && !blank ? ink(u + k) : 150); n += g }
    const i = 4 * (y * w + x)
    data[i] = data[i + 1] = data[i + 2] = s / n * light + noise * Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd())
  }
  return { data, width: w, height: h, colorSpace: 'srgb' } as ImageData
}
// Unschärfe 2,75 px: Rohbild allein scheitert, mit Aufbereitung lesbar. Ab 3 px ist auch das nicht mehr möglich.
describe('Scanner', () => {
  beforeAll(() => { prepareZXingModule({ overrides: { wasmBinary: fs.readFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm').buffer as ArrayBuffer } }) })
  it.each([['gut', {}], ['dunkel', { light: 0.25, noise: 8 }], ['unscharf', { blur: 2.75 }], ['schräg', { deg: 45 }], ['hochkant', { deg: 90 }]])('liest %s', async (_, o) => {
    let code
    for (let t = 0; t < 8 && !code; t++) code = (await decodeFrame(frame({ ...o, seed: t + 1 }), t))?.code
    expect(code).toBe('4006381333931')
  })
  it('erfindet keinen Code', async () => { expect(await decodeStill(frame({ noise: 12 }, true))).toBeUndefined() })
  it('verlangt Bestätigung', () => {
    let t = 0
    const ok = confirmer(() => t), a = { code: 'a', sure: true }, b = { code: 'b', sure: false }
    expect([ok(a), ok(b), ok(b), ok(a)]).toEqual([false, false, false, true])
    t = 9000; expect(ok(a)).toBe(false)
  })
})
