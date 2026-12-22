import type { Profile } from './db'

export interface Ref { value: number; kind: string; source: string; url?: string; checked: boolean; note?: string }
export interface Limit {
  value: number; unit?: string; type: 'UL' | 'sicher' | 'Orientierung'
  /** welcher Nährstoff gezählt wird (z. B. nur Retinol statt gesamtes Vitamin A) */
  counts: string
  /** total = gesamte Zufuhr, supplement = nur Supplemente */
  scope: 'total' | 'supplement'
  source: string; url?: string; checked: boolean; risk: string
}
type Sexed = [m: number, w: number]
const band = (a: number) => (a < 25 ? 0 : a < 51 ? 1 : a < 65 ? 2 : 3)
/** [19-24, 25-50, 51-64, ab 65] je [Männer, Frauen]; preg/lact ersetzen den Wert.
 *  est = laut DGE Schätzwert, sonst empfohlene Zufuhr. preg null = kein eigener Wert für das 1. Trimester. */
interface Row { v: Sexed[] | Sexed; preg?: number | [number | null, number, number]; lact?: number; page: string; est?: boolean; note?: string }

const TRACE = 'kupfer-mangan-chrom-molybdaen'
/* D-A-CH-Referenzwerte (DGE/ÖGE), abgeglichen mit den Tabellen auf dge.de am 22.12.2026. */
export const DACH: Record<string, Row> = {
  vitA: { v: [[850, 700], [850, 700], [850, 700], [800, 700]], preg: 800, lact: 1300, page: 'vitamin-a' },
  vitD: { v: [20, 20], page: 'vitamin-d', est: true, note: 'gilt bei fehlender körpereigener Bildung durch Sonne' },
  vitE: { v: [8, 8], preg: 8, lact: 13, page: 'vitamin-e', est: true },
  vitK: { v: [[70, 60], [70, 60], [80, 65], [80, 65]], preg: 60, lact: 60, page: 'vitamin-k', est: true },
  b1: { v: [[1.3, 1.0], [1.2, 1.0], [1.2, 1.0], [1.1, 1.0]], preg: [null, 1.2, 1.3], lact: 1.3, page: 'thiamin' },
  b2: { v: [[1.4, 1.1], [1.4, 1.1], [1.3, 1.0], [1.3, 1.0]], preg: [null, 1.3, 1.4], lact: 1.4, page: 'riboflavin' },
  niacin: { v: [[16, 13], [15, 12], [15, 11], [14, 11]], preg: [null, 14, 16], lact: 16, page: 'niacin', note: 'Niacin-Äquivalente' },
  b5: { v: [5, 5], preg: 5, lact: 7, page: 'pantothensaeure', est: true },
  b6: { v: [1.6, 1.4], preg: [1.5, 1.8, 1.8], lact: 1.6, page: 'vitamin-b6' },
  biotin: { v: [40, 40], preg: 40, lact: 45, page: 'biotin', est: true },
  folate: { v: [300, 300], preg: 550, lact: 450, page: 'folat', note: 'Folat-Äquivalente' },
  b12: { v: [4, 4], preg: 4.5, lact: 5.5, page: 'vitamin-b12', est: true },
  vitC: { v: [110, 95], preg: [null, 105, 105], lact: 125, page: 'vitamin-c' },
  na: { v: [1500, 1500], page: 'natrium', est: true },
  cl: { v: [2300, 2300], page: 'chlorid', est: true },
  k: { v: [4000, 4000], preg: 4000, lact: 4400, page: 'kalium', est: true },
  ca: { v: [1000, 1000], page: 'calcium' },
  p: { v: [550, 550], page: 'phosphor', est: true },
  mg: { v: [350, 300], page: 'magnesium', est: true },
  fe: { v: [11, 16], preg: 27, lact: 16, page: 'eisen' },
  i: { v: [150, 150], preg: 220, lact: 230, page: 'jod' },
  se: { v: [70, 60], preg: 60, lact: 75, page: 'selen', est: true },
  cu: { v: [1, 1], page: TRACE, est: true, note: 'Untergrenze des Schätzbereichs 1,0–1,5 mg' },
  mn: { v: [2, 2], page: TRACE, est: true, note: 'Untergrenze des Schätzbereichs 2,0–5,0 mg' },
  f: { v: [3.5, 3.0], page: 'fluorid', est: true, note: 'angemessene Gesamtzufuhr, Zahnpasta und Trinkwasser fehlen im Protokoll' },
  cr: { v: [30, 30], page: TRACE, est: true, note: 'Untergrenze des Schätzbereichs 30–100 µg' },
  mo: { v: [50, 50], page: TRACE, est: true, note: 'Untergrenze des Schätzbereichs 50–100 µg' },
}
const FATS = 'fett-essenzielle-fettsaeuren'
const DGE = (page: string) => `https://www.dge.de/wissenschaft/referenzwerte/${page}/`
const ZINC = { low: [11, 7], mid: [14, 8], high: [16, 10] } as const

export function kcalTarget(p: Profile): number {
  if (p.kcalOverride) return p.kcalOverride
  // Mifflin-St Jeor 1990, Ruheumsatz x PAL
  const rmr = 10 * p.weight + 6.25 * p.height - 5 * p.age + (p.sex === 'm' ? 5 : -161)
  return Math.round((rmr * p.pal + p.goal) / 10) * 10
}
export function reference(id: string, p: Profile): Ref | undefined {
  const s = p.sex === 'm' ? 0 : 1, kcal = kcalTarget(p)
  const mk = (value: number, kind: string, source: string, checked: boolean, note?: string, page?: string): Ref => ({ value, kind, source, checked, note, url: page && DGE(page) })
  const pregIdx = p.state === 'preg1' ? 0 : p.state === 'preg2' ? 1 : p.state === 'preg3' ? 2 : -1
  switch (id) {
    case 'kcal': return mk(kcal, 'Richtwert', p.kcalOverride ? 'eigene Vorgabe' : 'Mifflin-St Jeor × PAL', true)
    case 'protein': {
      const w = Math.min(p.weight, 25 * (p.height / 100) ** 2) // DGE: bei BMI > 25 zählt das Normalgewicht
      const perKg = p.state === 'lact' ? 1.2 : pregIdx === 1 ? 0.9 : pregIdx === 2 ? 1.0 : p.age >= 65 ? 1.0 : 0.8
      return mk(Math.round(w * perKg), 'empfohlene Zufuhr', `D-A-CH, ${perKg.toLocaleString('de-DE')} g je kg Normalgewicht`, true, undefined, 'protein')
    }
    case 'fiber': return mk(30, 'Richtwert', 'D-A-CH, mindestens', true, undefined, 'ballaststoffe')
    case 'fat': return mk(Math.round(kcal * 0.3 / 9), 'Richtwert', 'D-A-CH, 30 % der Energie', true, undefined, FATS)
    case 'carbs': return mk(Math.round(kcal * 0.5 / 4), 'Richtwert', 'D-A-CH, mehr als 50 % der Energie', true, undefined, 'kohlenhydrate')
    case 'la': return mk(+(kcal * 0.025 / 9).toFixed(1), 'Referenzwert', 'D-A-CH, 2,5 % der Energie', true, undefined, FATS)
    case 'ala': return mk(+(kcal * 0.005 / 9).toFixed(1), 'Referenzwert', 'D-A-CH, 0,5 % der Energie', true, undefined, FATS)
    case 'epaDha': return mk(250, 'Adequate Intake', 'EFSA 2010', false)
    case 'choline': return mk(p.state === 'lact' ? 520 : p.state.startsWith('preg') ? 480 : 400, 'Adequate Intake', 'EFSA 2016', false)
  }
  if (id === 'zn') {
    let v: number = ZINC[p.phytate][s]
    if (pregIdx >= 0) v = pregIdx === 0 ? { low: 7, mid: 9, high: 11 }[p.phytate] : { low: 9, mid: 11, high: 13 }[p.phytate]
    if (p.state === 'lact') v = { low: 11, mid: 13, high: 14 }[p.phytate]
    return mk(v, 'empfohlene Zufuhr', 'D-A-CH, abhängig von der Phytatzufuhr', true, undefined, 'zink')
  }
  const r = DACH[id]
  if (!r) return undefined
  let v = Array.isArray(r.v[0]) ? (r.v as Sexed[])[band(p.age)][s] : (r.v as Sexed)[s]
  if (id === 'fe' && s === 1 && !p.menses && p.state === 'none') v = FE_POSTMENO
  if (id === 'vitC' && p.smoker && pregIdx < 0) v = s === 0 ? 155 : 135
  if (pregIdx >= 0 && r.preg != null) v = typeof r.preg === 'number' ? r.preg : (pregIdx === 0 ? r.preg[0] : pregIdx === 1 ? r.preg[1] : r.preg[2]) ?? v
  if (p.state === 'lact' && r.lact != null) v = r.lact
  return mk(v, r.est ? 'Schätzwert' : 'empfohlene Zufuhr', 'D-A-CH (DGE/ÖGE)', true, r.note, r.page)
}
const FE_POSTMENO = 14

const efsa = (value: number, counts: string, type: Limit['type'], year: number, doi: string, risk: string, scope: Limit['scope'] = 'total', checked = true): Limit =>
  ({ value, counts, type, scope, source: `EFSA ${year}`, url: `https://doi.org/${doi}`, checked, risk })

const scf = (value: number, counts: string, risk: string, scope: Limit['scope'] = 'total'): Limit =>
  ({ value, counts, type: 'UL', scope, source: 'SCF/EFSA, Übersicht Version 11 (2025)', url: 'https://www.efsa.europa.eu/sites/default/files/2024-05/ul-summary-report.pdf', checked: true, risk })

/** Obergrenzen für Erwachsene, abgeglichen mit der EFSA-Übersicht Version 11 (August 2025).
 *  Laut EFSA kein UL ableitbar: B1, B2, B5, B12, Biotin, C, K, Kalium, Phosphor, Chrom, Natrium, Chlorid.
 *  Niacin: UL nur getrennt für Nicotinamid (900 mg) und Nicotinsäure (10 mg), ohne Angabe der Form nicht prüfbar. */
export const NO_LIMIT: Record<string, string> = {
  ...Object.fromEntries(['b1', 'b2', 'b5', 'biotin', 'vitC', 'vitK', 'k', 'p', 'cr', 'na', 'cl', 'epaDha', 'protein', 'fat', 'satFat', 'sugar'].map(k => [k, 'kein UL ableitbar (EFSA)'])),
  b12: 'kein UL, keine Schadwirkung bekannt (EFSA)',
  niacin: 'UL nur je Form: Nicotinamid 900 mg, Nicotinsäure 10 mg',
}
export const LIMITS: Record<string, Limit> = {
  vitA: efsa(3000, 'retinol', 'UL', 2024, '10.2903/j.efsa.2024.8814', 'Leberschäden, Fehlbildungen in der Schwangerschaft'),
  vitD: efsa(100, 'vitD', 'UL', 2023, '10.2903/j.efsa.2023.8145', 'erhöhte Calciumausscheidung, Hypercalcämie'),
  vitE: efsa(300, 'vitE', 'UL', 2024, '10.2903/j.efsa.2024.8953', 'gestörte Blutgerinnung'),
  b6: efsa(12, 'b6', 'UL', 2023, '10.2903/j.efsa.2023.8006', 'Nervenschäden (periphere Neuropathie)'),
  folate: efsa(1000, 'folicAcid', 'UL', 2023, '10.2903/j.efsa.2023.8353', 'Fortschreiten von Nervenschäden bei unerkanntem B12-Mangel'),
  ca: efsa(2500, 'ca', 'UL', 2012, '10.2903/j.efsa.2012.2814', 'Hypercalcämie, Nierensteine'),
  mg: scf(250, 'mg', 'Durchfall', 'supplement'), // gilt ausdrücklich nicht für natürlich enthaltenes Magnesium
  fe: efsa(40, 'fe', 'sicher', 2024, '10.2903/j.efsa.2024.8819', 'Magen-Darm-Beschwerden, langfristig Eisenüberladung'),
  zn: scf(25, 'zn', 'Kupfermangel'),
  i: scf(600, 'i', 'Störungen der Schilddrüsenfunktion'),
  se: efsa(255, 'se', 'UL', 2023, '10.2903/j.efsa.2023.7704', 'Haarausfall, Selenose'),
  cu: scf(5, 'cu', 'Leberschäden'),
  mn: efsa(8, 'mn', 'sicher', 2023, '10.2903/j.efsa.2023.8413', 'Schädigung des Nervensystems'),
  f: efsa(3.3, 'f', 'sicher', 2025, '10.2903/j.efsa.2025.9478', 'Zahn- und Skelettfluorose'),
  mo: scf(600, 'mo', 'Fortpflanzungsstörungen (Tierversuch)'),
}
