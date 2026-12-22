import type { Food } from './db'
import { isMicro, NUTRIENT, type Values } from './nutrients'

/** Open Food Facts speichert Massen in g. Faktor = g -> App-Einheit. */
const MAP: Record<string, [string, number]> = {
  proteins: ['protein', 1], carbohydrates: ['carbs', 1], sugars: ['sugar', 1], fat: ['fat', 1], 'saturated-fat': ['satFat', 1],
  fiber: ['fiber', 1], 'linoleic-acid': ['la', 1], 'alpha-linolenic-acid': ['ala', 1],
  'vitamin-a': ['vitA', 1e6], 'vitamin-d': ['vitD', 1e6], 'vitamin-e': ['vitE', 1e3], 'vitamin-k': ['vitK', 1e6], 'vitamin-c': ['vitC', 1e3],
  'vitamin-b1': ['b1', 1e3], 'vitamin-b2': ['b2', 1e3], 'vitamin-pp': ['niacin', 1e3], 'pantothenic-acid': ['b5', 1e3],
  'vitamin-b6': ['b6', 1e3], biotin: ['biotin', 1e6], 'vitamin-b9': ['folate', 1e6], folates: ['folate', 1e6], 'vitamin-b12': ['b12', 1e6], choline: ['choline', 1e3],
  sodium: ['na', 1e3], chloride: ['cl', 1e3], potassium: ['k', 1e3], calcium: ['ca', 1e3], phosphorus: ['p', 1e3], magnesium: ['mg', 1e3],
  iron: ['fe', 1e3], zinc: ['zn', 1e3], iodine: ['i', 1e6], selenium: ['se', 1e6], copper: ['cu', 1e3], manganese: ['mn', 1e3],
  fluoride: ['f', 1e3], chromium: ['cr', 1e6], molybdenum: ['mo', 1e6],
}
const G_PER: Record<string, number> = { g: 1, mg: 1e-3, 'µg': 1e-6, 'μg': 1e-6, mcg: 1e-6 }
/** Obergrenze in g je 100 g, darüber ist ein Eingabefehler (meist Einheit) wahrscheinlicher als ein echter Wert. */
const MAX_G = (key: string) => ['sodium', 'chloride', 'potassium'].includes(key) ? 60 : ['calcium', 'phosphorus', 'magnesium', 'choline', 'vitamin-c'].includes(key) ? 10 : isMicro(MAP[key][0]) ? 0.5 : 100.5

/* eslint-disable @typescript-eslint/no-explicit-any */
export function parseOff(p: any): Food | null {
  const code = String(p?.code ?? '')
  const name = p?.product_name_de || p?.product_name || p?.generic_name_de || p?.generic_name
  if (!name) return null
  const agg = p.nutrition?.aggregated_set
  const old = p.nutriments ?? {}
  const usable = agg && ['100g', '100ml'].includes(agg.per) && (agg.preparation ?? 'as_sold') === 'as_sold'
  const grams = (key: string): number | undefined => {
    const a = usable ? agg.nutrients?.[key] : undefined
    if (a && a.source !== 'estimate' && a.value != null && G_PER[a.unit]) return +a.value * G_PER[a.unit]
    const v = old[`${key}_100g`]
    return v == null || v === '' ? undefined : +v
  }
  const per100: Values = {}, excluded: NonNullable<Food['excluded']> = []
  const kcal = (usable && agg.nutrients?.['energy-kcal']?.value) ?? old['energy-kcal_100g']
  const kj = (usable && agg.nutrients?.['energy-kj']?.value) ?? old['energy-kj_100g'] ?? old['energy_100g']
  const e = kcal != null && kcal !== false ? +kcal : kj != null && kj !== false ? +kj / 4.184 : undefined
  if (e != null && Number.isFinite(e)) {
    if (e >= 0 && e <= 905) per100.kcal = Math.round(e * 10) / 10
    else excluded.push({ id: 'kcal', reason: `unplausibel (${Math.round(e)} kcal)` })
  }
  for (const key of Object.keys(MAP)) {
    const [id, factor] = MAP[key]
    if (per100[id] != null) continue
    const g = grams(key)
    if (g == null || !Number.isFinite(g)) continue
    // Stichprobe im OFF-Dump: Mikronährstoffe stehen dort oft auf 0, obwohl nur nichts deklariert ist.
    if (g === 0 && isMicro(id) && id !== 'na') excluded.push({ id, reason: '0 ohne Aussagekraft (vermutlich nicht deklariert)' })
    else if (g < 0 || g > MAX_G(key)) excluded.push({ id, reason: `unplausibel (${g} g je 100 g)` })
    else per100[id] = Number((g * factor).toPrecision(5))
  }
  if (per100.na == null) {
    const salt = grams('salt')
    if (salt != null && salt >= 0 && salt <= 100) per100.na = Number((salt / 2.5 * 1000).toPrecision(5)) // LMIV: Salz = Natrium x 2,5
  }
  const alc = old['alcohol_100g'] ?? (usable ? agg.nutrients?.alcohol?.value : undefined)
  if (alc != null && Number.isFinite(+alc)) per100.alcohol = Number((+alc * 0.789).toPrecision(4)) // % vol -> g/100 ml
  const ml = agg?.per === '100ml' || p.nutrition_data_per === '100ml' || /\d\s*(ml|cl|l)\b/i.test(p.quantity ?? '')
  const portion = +p.serving_quantity || undefined
  return {
    id: `off:${code}`, barcode: code, source: 'off', name, brand: (Array.isArray(p.brands) ? String(p.brands[0] ?? '') : String(p.brands ?? '').split(',')[0]).replace(/^[a-z]{2}:/, '').trim() || undefined,
    categories: Array.isArray(p.categories_tags_de) ? p.categories_tags_de.map((c: string) => c.replace(/^[a-z]{2}:/, '')) : undefined,
    per100, excluded, portion, portionLabel: portion ? p.serving_size : undefined, unit: ml ? 'ml' : 'g', fetchedAt: Date.now(),
  }
}
export const missingMicros = (f: Food) =>
  Object.values(NUTRIENT).filter(n => n.group !== 'makro' && !n.hidden && f.per100[n.id] == null).map(n => n.id)

const FIELDS = 'code,product_name,product_name_de,generic_name,generic_name_de,brands,quantity,serving_size,serving_quantity,nutriments,nutrition,nutrition_data_per,categories_tags_de'
const BASE = 'https://world.openfoodfacts.org'
async function get(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000) })
  if (r.status === 404) return null
  if (r.status === 429) throw new Error('Open Food Facts: zu viele Anfragen, bitte eine Minute warten.')
  if (!r.ok) throw new Error(`Open Food Facts antwortet mit Fehler ${r.status}.`)
  return r.json()
}
export async function fetchProduct(code: string): Promise<Food | null> {
  const j = await get(`${BASE}/api/v2/product/${encodeURIComponent(code)}?fields=${FIELDS}`)
  return j?.product ? parseOff({ code, ...j.product }) : null
}
/** Nur auf Knopfdruck, nicht beim Tippen (Fair-Use der OFF-Server). Treffer enthalten evtl. nicht alle Nährwerte, daher bei Auswahl nachladen. */
export async function searchProducts(q: string): Promise<Food[]> {
  const text = q.replace(/[^\p{L}\p{N} ]/gu, ' ').trim()
  const run = async (query: string) => {
    const j = await get(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(query)}&langs=de,en&page_size=30&fields=code,product_name,product_name_de,brands,quantity,nutriments`)
    return ((j?.hits ?? []) as any[]).map(parseOff).filter((f): f is Food => !!f && f.per100.kcal != null)
  }
  const local = await run(`${text} (countries:"en:germany" OR countries:"en:austria" OR countries:"en:switzerland")`)
  return local.length ? local : run(text)
}
