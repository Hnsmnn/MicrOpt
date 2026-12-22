import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Food } from './db'
import { enrich, strip, unpack } from './foods'
import { similarFoods } from './matching'
import { isMicro } from './nutrients'

const bls = unpack(JSON.parse(fs.readFileSync('public/data/bls.json', 'utf8')))
const off = (name: string, per100: Food['per100'], categories?: string[]): Food => ({ id: 'off:1', name, source: 'off', per100, unit: 'g', categories })
const names = (f: Food) => similarFoods(f, bls).map(m => m.food.name)
const bread = { kcal: 215, protein: 5.9, carbs: 37.4, sugar: 4.6, fat: 2.3 }

describe('Vergleichslebensmittel', () => {
  it('Vollkornbrot: Brot statt Russisch Brot', () => {
    const n = names(off('Vollkornbrot', bread))
    expect(n[0]).toMatch(/vollkornbrot/i)
    expect(n.join()).not.toMatch(/russisch/i)
  })
  it('Nutella: Nuss-Nougat-Creme statt süßem Teig', () => {
    expect(names(off('Nutella', { kcal: 539, protein: 6.3, carbs: 57.5, sugar: 56.3, fat: 30.9 }, ['Süße Brotaufstriche', 'Haselnusscremes']))[0]).toBe('Nuss-Nougat-Creme')
  })
  it('nutzt die Kategorie, wenn der Name nichts sagt', () => {
    expect(names(off('Isliamo', { kcal: 29, protein: 1.4, carbs: 4.5, fat: 0.2 }, ['Saucen', 'Tomatensaucen', 'Tomatenpüree']))[0]).toMatch(/Tomatenpüree/)
  })
  it('vegan: keine tierischen Vergleichswerte', () => {
    const n = names(off('Vegane Wurst', { kcal: 236, protein: 12, carbs: 6, fat: 18 }))
    expect(n.length).toBeGreaterThan(0)
    for (const x of n) expect(x).toMatch(/vegan|vegetarisch|alternative|tofu/i)
    expect(names(off('Vegane Pizza', { kcal: 192, protein: 5, carbs: 28, fat: 6 }, ['Pizzen'])).join()).not.toMatch(/schinken|mozzarella|salami/i)
  })
  it('Referenz lässt sich wechseln und entfernen, ohne Herstellerwerte zu ändern', () => {
    const p = off('Vollkornbrot', bread), [a, b] = similarFoods(p, bls), one = enrich(p, a.food, isMicro)
    expect(one.estimated!.length).toBeGreaterThan(5)
    expect(strip(one).per100).toEqual(p.per100)
    expect(enrich(strip(one), b.food, isMicro).estimatedFrom).toBe(b.food.name)
  })
})
