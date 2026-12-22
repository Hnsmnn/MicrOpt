import Dexie, { type EntityTable } from 'dexie'
import type { Values } from './nutrients'

export type Source = 'bls' | 'usda' | 'off' | 'eigen' | 'supplement'
export interface Food {
  id: string; name: string; brand?: string; source: Source; barcode?: string
  /** je 100 g bzw. 100 ml; bei Supplementen je 100 Portionen */
  per100: Values
  /** Nährstoffe, die der Nutzer aus einem generischen Lebensmittel übernommen hat */
  categories?: string[]
  estimated?: string[]; estimatedFrom?: string
  /** verworfene Rohwerte mit Grund (Scheinnullen, unplausibel) */
  excluded?: { id: string; reason: string }[]
  portion?: number; portionLabel?: string; unit?: 'g' | 'ml' | 'Portion'; fetchedAt?: number; used?: number
}
export type Meal = 'Frühstück' | 'Mittag' | 'Abend' | 'Snacks'
export const MEALS: Meal[] = ['Frühstück', 'Mittag', 'Abend', 'Snacks']
/** Einträge speichern eine Kopie des Lebensmittels, damit spätere Datenänderungen die Historie nicht verfälschen. */
export interface Entry { id: number; date: string; meal: Meal; amount: number; food: Food }
export interface Profile {
  id: 'me'; sex: 'm' | 'w'; age: number; weight: number; height: number; pal: number; goal: number; kcalOverride?: number
  diet: 'mixed' | 'vegetarian' | 'vegan'; state: 'none' | 'planning' | 'preg1' | 'preg2' | 'preg3' | 'lact'
  menses: boolean; smoker: boolean; anticoagulant: boolean; kidney: boolean; phytate: 'low' | 'mid' | 'high'
}
/** Vom Nutzer gewähltes Vergleichslebensmittel je Produkt, gilt für alle künftigen Einträge. */
export interface GenericRef { id: string; genericId: string }
export const db = new Dexie('micropt') as Dexie & {
  entries: EntityTable<Entry, 'id'>; foods: EntityTable<Food, 'id'>; profile: EntityTable<Profile, 'id'>; refs: EntityTable<GenericRef, 'id'>
}
db.version(1).stores({ entries: '++id,date', foods: 'id,barcode,source,used', profile: 'id' })
db.version(2).stores({ refs: 'id' })

export const isoDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export function shiftDate(iso: string, days: number) {
  const [y, m, d] = iso.split('-').map(Number)
  return isoDate(new Date(y, m - 1, d + days))
}
export async function exportAll() {
  return JSON.stringify({ app: 'micropt', version: 1, entries: await db.entries.toArray(), foods: await db.foods.toArray(), profile: await db.profile.toArray(), refs: await db.refs.toArray() })
}
export async function importAll(text: string) {
  const d = JSON.parse(text)
  if (d?.app !== 'micropt' || !Array.isArray(d.entries) || !Array.isArray(d.foods) || !Array.isArray(d.profile)) throw new Error('Keine gültige MicrOpt-Sicherung.')
  await db.transaction('rw', db.entries, db.foods, db.profile, db.refs, async () => {
    await Promise.all([db.entries.clear(), db.foods.clear(), db.profile.clear(), db.refs.clear()])
    await db.entries.bulkAdd(d.entries); await db.foods.bulkAdd(d.foods); await db.profile.bulkAdd(d.profile)
    if (Array.isArray(d.refs)) await db.refs.bulkAdd(d.refs) // ältere Sicherungen haben keine
  })
}
