import type { Food } from './db'
import { fold, stem } from './foods'

/** Toleranzen je 100 g: Abweichung in dieser Höhe zählt als eine Einheit Unähnlichkeit. */
const MACROS: Record<string, number> = { kcal: 60, protein: 4, carbs: 8, sugar: 5, fat: 5, satFat: 3, fiber: 4, na: 400 }
const STOP = new Set('und mit ohne aus der die das in im von bio organic fein classic original natur auf basierende lebensmittel getranke pflanzliche zubereitetes produkte g ml suss susse susser susses gesusst ungesusst gesalzen gesalzene roh gekocht gebacken gebraten frisch fettarm light luftgetrocknet aromatisiert aromatisierte'.split(' '))
const words = (s: string) => fold(s).split(' ').filter(w => w.length > 2 && !STOP.has(w) && !/^(vegan|vegetar)/.test(w)).map(w => stem(w).replace(/(?<=.{4})as?$/, ''))

/** 1 = gleiche Makronährstoffe, 0 = völlig verschieden. undefined, wenn weniger als 3 vergleichbare Werte vorliegen. */
export function macroSimilarity(a: Food, b: Food): number | undefined {
  let sum = 0, n = 0
  for (const [k, tol] of Object.entries(MACROS)) {
    const x = a.per100[k], y = b.per100[k]
    if (x == null || y == null) continue
    sum += Math.min(4, Math.abs(x - y) / (tol + 0.1 * Math.max(x, y))); n++
  }
  return n < 3 ? undefined : Math.exp(-0.9 * sum / n)
}
/** Handelsübliche Bezeichnungen, die im BLS anders heißen. */
const ALIAS: [RegExp, string][] = [[/nutella|nuss-?nougat|haselnusscreme|haselnussaufstrich/i, 'Nuss-Nougat-Creme Nussnougatcreme']]
/** Wie gut trifft das Wort t eines der Wörter? Komposita zählen über ihr Grundwort am Ende (Roggenvollkornbrot > Vollkornbrot > Brot). */
function hit(t: string, ws: string[], heads: Set<string>): number {
  let best = 0
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i], pair = i + 1 < ws.length ? w + ws[i + 1] : ''
    const s = w === t || pair === t ? 1 : t.length > 3 && w.length >= t.length + 3 && w.endsWith(t) ? 0.85 : w.length > 3 && t.length >= w.length + 3 && t.endsWith(w) ? 0.6 : t.length > 4 && w.startsWith(t) ? 0.4 : 0
    // Das erste Wort im BLS-Namen ist das Lebensmittel selbst, spätere sind Zutaten oder Zubereitung
    best = Math.max(best, s * (i === 0 || heads.has(w) ? 1 : 0.55))
  }
  return best
}
/** BLS-Hauptgruppen: E Eier, M Milch, T Fisch, U/V/W Fleisch und Wurst. */
const MEAT = /^bls:[TUVW]/, ANIMAL = /^bls:[EMTUVW]/, PLANT = /vegan|vegetarisch|alternative|tofu/i
// Gemischte Gerichte (X, Y) und Backwaren sind im Schlüssel nicht getrennt, daher zusätzlich nach Zutat im Namen
const MEAT_WORD = /(?<!frucht)fleisch|wurst|würst|schinken|speck|salami|fisch|lachs|hering|garnele|meeresfr|huhn|hühn|hähn|pute|rind(?!e)|schwein|gelatine/i
const DAIRY_WORD = /käse|(?<!kokos|kokosnuss|soja)milch|sahne|mozzarella|parmesan|quark|joghurt|(?<!nuss|kakao|mandel)butter|honig|\b(mit|und|aus) ei(ern)?\b|\bei(er)?\b/i
export interface Match { food: Food; score: number; macro?: number }
/** Vergleichslebensmittel nach Name, Open-Food-Facts-Kategorie und Makronährstoffen. */
export function similarFoods(target: Food, foods: Food[], limit = 5): Match[] {
  const label = [target.name, ...(target.categories ?? [])].join(' ')
  const name = words([target.name, ...ALIAS.filter(([re]) => re.test(label)).map(a => a[1])].join(' ')), cats = (target.categories ?? []).map(words).filter(c => c.length)
  const vegan = /\bvegan/i.test(label), veggie = vegan || /\bvegetari/i.test(label)
  const found: (Match & { text: number })[] = []
  for (const food of foods) {
    if (food.source !== 'bls') continue
    // Tierische Vergleichswerte wären für pflanzliche Produkte irreführend, etwa bei B12 und Eisen
    const plant = PLANT.test(food.name)
    if (veggie && !plant && (((vegan ? ANIMAL : MEAT).test(food.id) && !/^Teigwaren eifrei/.test(food.name)) || MEAT_WORD.test(food.name) || (vegan && DAIRY_WORD.test(food.name)))) continue
    if (vegan && /\bmit ei\b/i.test(food.name)) continue
    const ws = words(food.name)
    if (!ws.length) continue
    // „Tomaten passiert/Tomatenpüree“: beide Bezeichnungen sind Hauptnamen
    const heads = new Set(food.name.split(/[,(]/)[0].split('/').map(x => words(x)[0]).filter(Boolean))
    const byName = name.reduce((m, t) => Math.max(m, hit(t, ws, heads)), 0)
    // Kategorien gehen vom Allgemeinen zum Speziellen, die hinteren zählen mehr
    const byCat = cats.reduce((m, c, i) => Math.max(m, (0.3 + 0.7 * ((i + 1) / cats.length) ** 2) * Math.max(...c.map(t => hit(t, ws, heads)))), 0)
    const text = Math.max(byName, byCat) * 0.7 + Math.min(byName, byCat) * 0.3
    if (text < 0.2) continue
    const macro = macroSimilarity(target, food)
    // Kein Vorschlag, wenn die Zusammensetzung klar widerspricht (Vollkornbrot gegen Russisch Brot)
    if (macro != null && macro < 0.2) continue
    const extra = Math.max(0, ws.length - 2) * 0.015 + (/ mit /.test(` ${fold(food.name)} `) ? 0.05 : 0) + (/^bls:[XY]/.test(food.id) ? 0.05 : 0)
    const bonus = veggie && plant ? 0.15 : 0
    found.push({ food, macro, text: text + 2 * bonus, score: text * 0.5 + (macro ?? 0.3) * 0.5 + bonus - extra })
  }
  // Nur nach Zahlen ähnliche Lebensmittel nicht auffüllen, wenn es namentlich deutlich bessere gibt
  const top = found.reduce((m, f) => Math.max(m, f.text), 0)
  return found.filter(f => f.text >= top * 0.5).sort((a, b) => b.score - a.score).slice(0, limit)
    .map(({ food, macro, score }) => ({ food, macro, score }))
}
