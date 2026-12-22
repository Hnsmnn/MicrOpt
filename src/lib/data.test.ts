import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { buildIndex, search, unpack } from './foods'
import { NUTRIENT } from './nutrients'
import { DACH, LIMITS, reference } from './references'
import { curatedCodes, sources } from './sources'
import { DEFAULT } from '../ui/defaults'

const load = (n: string) => unpack(JSON.parse(readFileSync(`public/data/${n}.json`, 'utf8')))
const bls = load('bls'), usda = load('usda'), ix = buildIndex([...bls, ...usda])

it('BLS vollständig, Einheiten stimmen (Stichprobe gegen Originaltabelle)', () => {
  expect(bls).toHaveLength(7140)
  const oats = bls.find(f => f.id === 'bls:C133000')!
  expect(oats).toMatchObject({ name: 'Hafer Flocken', per100: { kcal: 348, protein: 13.22, vitE: 0.8, vitD: 0 } })
  expect(oats.per100.b6).toBeLessThan(1); expect(oats.per100.cu).toBeLessThan(2); expect(oats.per100.mn).toBeGreaterThan(1)
  expect(oats.per100.se).toBeUndefined()
})
it('keine negativen oder unmöglichen Werte', () => {
  const bad: string[] = []
  for (const f of [...bls, ...usda]) for (const [k, v] of Object.entries(f.per100))
    if (!NUTRIENT[k] || !(v >= 0) || (NUTRIENT[k].unit === 'g' && v > 101)) bad.push(`${f.name} ${k} ${v}`)
  expect(bad).toEqual([])
})
it.each(['Apfel', 'Banane', 'Vollmilch', 'Haferflocken', 'Linsen', 'Lachs', 'Hähnchenbrust', 'Grünkohl', 'Kartoffeln gekocht', 'Vollkornbrot', 'Ei gekocht', 'Paranuss', 'Tofu', 'Joghurt', 'Reis'])('Suche findet %s', q => {
  const r = search(ix, q); console.log(q, '->', r.slice(0, 4).map(f => f.name).join(' | ')); expect(r.length).toBeGreaterThan(0)
})
it('zusammengesetzte Wörter: Haferflocken findet Hafer Flocken zuerst', () => expect(search(ix, 'Haferflocken')[0].name).toBe('Hafer Flocken'))
it('Singular und Plural', () => {
  expect(search(ix, 'Linsen')[0].name).toMatch(/^Linse\b/); expect(search(ix, 'Ei gekocht')[0].name).toMatch(/^(Eier|Hühnerei) gekocht/)
})
it('jeder Referenzwert ist definiert und liegt nicht über seiner Obergrenze', () => {
  for (const sex of ['m', 'w'] as const) for (const age of [19, 30, 55, 70]) for (const state of ['none', 'preg1', 'preg2', 'preg3', 'lact'] as const) {
    if (sex === 'm' && state !== 'none') continue
    const p = { ...DEFAULT, sex, age, state }
    for (const id of [...Object.keys(DACH), 'zn']) { const v = reference(id, p)!.value; expect(v).toBeGreaterThan(0); if (id !== 'mg' && id !== 'f' && LIMITS[id]) expect(v, id).toBeLessThan(LIMITS[id].value) }
  }
  expect(reference('vitC', { ...DEFAULT, state: 'preg1' })!.value).toBe(95); expect(reference('vitC', { ...DEFAULT, state: 'preg2' })!.value).toBe(105)
  expect(reference('fe', { ...DEFAULT, state: 'preg2' })!.value).toBe(27); expect(reference('fe', { ...DEFAULT, menses: false })!.value).toBe(14)
})
it('Lebensmittelquellen passen zur Ernährungsform', () => {
  const codes = new Set(bls.map(f => f.id.slice(4)))
  expect(curatedCodes().filter(c => !codes.has(c))).toEqual([])
  expect(sources(bls, 'b12', { ...DEFAULT, diet: 'vegan' }).every(h => /angereichert/.test(h.food.name) || h.value < 0.5)).toBe(true)
  for (const id of ['ca', 'fe', 'zn', 'i', 'folate', 'mg', 'k', 'b2', 'vitA', 'b12']) for (const diet of ['mixed', 'vegan'] as const)
    console.log(diet, id, sources(bls, id, { ...DEFAULT, diet }).map(f => `${f.food.name} ${f.portion}g ${f.value.toFixed(1)}`).join(' | '))
})
