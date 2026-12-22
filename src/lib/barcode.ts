export const checkDigitOk = (c: string) => {
  const d = [...c].map(Number), last = d.pop()!
  const sum = d.reverse().reduce((s, x, i) => s + x * (i % 2 ? 1 : 3), 0)
  return (10 - (sum % 10)) % 10 === last
}
/** UPC-E (8 Stellen inkl. Zahlensystem und Prüfziffer) auf UPC-A erweitern. */
export function expandUpcE(c: string): string {
  const [n, a, b, d, e, f, x, chk] = c
  const body = '012'.includes(x) ? `${a}${b}${x}0000${d}${e}${f}` : x === '3' ? `${a}${b}${d}00000${e}${f}`
    : x === '4' ? `${a}${b}${d}${e}00000${f}` : `${a}${b}${d}${e}${f}0000${x}`
  return n + body + chk
}
/** Präfix 2: vom Markt vergeben, z. B. Waage oder Frischetheke. Nur manche stehen trotzdem in Open Food Facts. */
export const isStoreCode = (c: string) => c.length === 13 && c[0] === '2'
export type Parsed = { ok: true; code: string } | { ok: false; reason: string }
export function normalizeBarcode(raw: string, format?: string): Parsed {
  let c = raw.replace(/\D/g, '')
  if (/UPC-?E/i.test(format ?? '') && c.length === 8) c = expandUpcE(c)
  if (c.length === 14) c = c.slice(1).slice(0, 12) + gtinCheck(c.slice(1, 13))
  if (![8, 12, 13].includes(c.length)) return { ok: false, reason: 'Ein Produktcode hat 8, 12 oder 13 Ziffern.' }
  if (!checkDigitOk(c)) return { ok: false, reason: 'Prüfziffer stimmt nicht, bitte erneut scannen oder Ziffern prüfen.' }
  if (c.length === 12) c = '0' + c
  return { ok: true, code: c }
}
function gtinCheck(twelve: string) {
  const s = [...twelve].reverse().reduce((s, x, i) => s + +x * (i % 2 ? 1 : 3), 0)
  return String((10 - (s % 10)) % 10)
}
