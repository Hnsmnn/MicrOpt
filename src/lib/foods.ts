import type { Food, Source } from './db'
import type { Values } from './nutrients'

export const fold = (s: string) => s.toLowerCase().replace(/ä|ae/g, 'a').replace(/ö|oe/g, 'o').replace(/ü|ue/g, 'u').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9%]+/g, ' ').trim()

interface Indexed { food: Food; words: string[]; stems: string[]; text: string; malus: number }
/** Fertiggerichte (BLS-Gruppen X, Y) und Verarbeitungsformen hinter das Grundlebensmittel stellen. */
const malusOf = (f: Food, text: string) => (/^bls:[XY]/.test(f.id) ? 1 : 0) + (/ (mehl|starke|griess|kleie|dip|dressing|quellmehl)\b/.test(text) ? 2 : 0) + (/ mit /.test(text) ? 1 : 0) + (f.source === 'usda' ? 3 : 0)
export function unpack(d: { source: string; keys: string[]; foods: [string, string, (number | null)[]][] }): Food[] {
  return d.foods.map(([id, name, vals]) => {
    const per100: Values = {}
    vals.forEach((v, i) => { if (v != null) per100[d.keys[i]] = v })
    return { id: `${d.source}:${id}`, name, source: d.source as Source, per100, unit: 'g' }
  })
}
export const buildIndex = (foods: Food[]): Indexed[] => foods.map(food => {
  const text = fold(`${food.name} ${food.brand ?? ''}`)
  return { food, text, words: text.split(' '), stems: text.split(' ').map(stem), malus: malusOf(food, text) }
})
export const stem = (w: string) => w.length > 3 ? w.replace(/(en|er|n|e)$/, '') : w
/** Alle Suchwörter müssen vorkommen; Wortanfang zählt mehr als Wortmitte, kurze Namen vor langen. */
export function search(index: Indexed[], q: string, limit = 40): Food[] {
  const terms = fold(q).split(' ').filter(Boolean)
  if (!terms.length) return []
  const hits: [number, Food][] = []
  for (const { food, words, stems, text, malus } of index) {
    let score = 0
    for (const t of terms) {
      const i = words.findIndex(w => w === t)
      if (i >= 0) score += 10 - Math.min(i, 5)
      else if (stems.includes(stem(t))) score += 9.5 - Math.min(stems.indexOf(stem(t)), 5)
      // BLS schreibt Komposita getrennt ("Hafer Flocken"), Nutzer suchen "Haferflocken"
      else if (words.some((w, k) => k + 1 < words.length && w + words[k + 1] === t)) score += 10
      else {
        const j = words.findIndex(w => w.startsWith(t))
        if (j >= 0) score += 5 - Math.min(j, 3) * 0.5
        else if (t.length > 2 && text.includes(t)) score += 1
        else { score = -1; break }
      }
    }
    if (score > 0) hits.push([score - words.length * 0.35 - malus + Math.min(food.used ?? 0, 5), food])
  }
  return hits.sort((a, b) => b[0] - a[0]).slice(0, limit).map(h => h[1])
}
let cache: Promise<{ foods: Food[]; index: Indexed[] }> | undefined
export const loadFoods = () => cache ??= (async () => {
  const sources: string[] = await (await fetch(`${import.meta.env.BASE_URL}data/index.json`)).json()
  const foods = (await Promise.all(sources.map(async s => unpack(await (await fetch(`${import.meta.env.BASE_URL}data/${s}.json`)).json())))).flat()
  return { foods, index: buildIndex(foods) }
})().catch(e => { cache = undefined; throw e })
/** Ergänzt nur fehlende Mikronährstoffe und kennzeichnet sie als Schätzung. Aufruf nur nach Bestätigung durch den Nutzer. */
export function enrich(target: Food, generic: Food, micro: (id: string) => boolean): Food {
  const per100 = { ...target.per100 }, estimated: string[] = []
  for (const [id, v] of Object.entries(generic.per100)) if (per100[id] == null && micro(id)) { per100[id] = v; estimated.push(id) }
  return { ...target, per100, estimated, estimatedFrom: generic.name }
}
/** Entfernt alle geschätzten Werte wieder. */
export function strip(food: Food): Food {
  const per100 = Object.fromEntries(Object.entries(food.per100).filter(([k]) => !food.estimated?.includes(k)))
  return { ...food, per100, estimated: undefined, estimatedFrom: undefined }
}
