import { describe, expect, it } from 'vitest'
import { analyse, overages, period, recommendations } from './analysis'
import { checkDigitOk, expandUpcE, isStoreCode, normalizeBarcode } from './barcode'
import type { Entry, Food, Profile } from './db'
import { buildIndex, enrich, search } from './foods'
import { isMicro } from './nutrients'
import { parseOff } from './off'

const P: Profile = { id: 'me', sex: 'w', age: 30, weight: 60, height: 170, pal: 1.6, goal: 0, kcalOverride: 2000, diet: 'mixed', state: 'none', menses: true, smoker: false, anticoagulant: false, kidney: false, phytate: 'mid' }
const food = (name: string, per100: Food['per100'], x: Partial<Food> = {}): Food => ({ id: name, name, source: 'usda', per100, unit: 'g', ...x })
const entry = (f: Food, amount = 100, date = '2026-01-01'): Entry => ({ id: 1, date, meal: 'Mittag', amount, food: f })
const row = (es: Entry[], id: string, p = P) => analyse(es, p).find(r => r.id === id)!

describe('Barcode', () => {
  it('prüft und normalisiert', () => {
    expect(checkDigitOk('4006381333931')).toBe(true)
    expect(normalizeBarcode('4006381333932').ok).toBe(false)
    expect(normalizeBarcode('036000291452')).toEqual({ ok: true, code: '0036000291452' })
    expect(expandUpcE('04252614')).toBe('042100005264')
    expect(normalizeBarcode('04252614', 'UPC-E')).toEqual({ ok: true, code: '0042100005264' })
    expect(normalizeBarcode('14006381333938')).toEqual({ ok: true, code: '4006381333931' })
    expect(isStoreCode('2000000000008')).toBe(true)
    expect(normalizeBarcode('20047214').ok).toBe(true) // Lidl-Eigenmarken nutzen EAN-8 mit 20…
  })
})
describe('Open Food Facts', () => {
  it('rechnet Einheiten um (altes Schema)', () => {
    const f = parseOff({ code: '1', product_name: 'X', nutriments: { 'energy-kcal_100g': 100, 'vitamin-d_100g': 0.0000075, iron_100g: 0.0084, salt_100g: 1 } })!
    expect(f.per100).toMatchObject({ kcal: 100, vitD: 7.5, fe: 8.4, na: 400 })
  })
  it('liest das neue Schema, ignoriert Schätzungen und Scheinnullen', () => {
    const f = parseOff({ code: '1', product_name: 'X', nutrition: { aggregated_set: { per: '100g', preparation: 'as_sold', nutrients: {
      'energy-kcal': { value: 527, unit: 'kcal' }, iron: { value: 0, unit: 'g', source: 'packaging' }, zinc: { value: 0.002, unit: 'g', source: 'estimate' }, calcium: { value: 0.12, unit: 'g', source: 'packaging' }, sodium: { value: 0, unit: 'g', source: 'packaging' } } } } })!
    expect(f.per100).toEqual({ kcal: 527, ca: 120, na: 0 })
    expect(f.excluded).toHaveLength(1)
  })
  it('verwirft unplausible Werte und weist sie aus', () => {
    const f = parseOff({ code: '1', product_name: 'X', nutriments: { iron_100g: 14 } })!
    expect(f.per100.fe).toBeUndefined(); expect(f.excluded![0].id).toBe('fe')
  })
  it('energy in kJ', () => expect(parseOff({ code: '1', product_name: 'X', nutriments: { energy_100g: 418.4 } })!.per100.kcal).toBe(100))
})
describe('Auswertung', () => {
  it('fehlender Wert ist unbekannt, nicht 0', () => {
    const es = [entry(food('A', { kcal: 100, fe: 2 })), entry(food('B', { kcal: 300 }))]
    const r = row(es, 'fe')
    expect(r.sum).toMatchObject({ total: 2, coverage: 0.25, missing: ['B'] }); expect(r.status).toBe('unknown')
  })
  it('meldet zu wenig nur bei ausreichender Datenlage', () => expect(row([entry(food('A', { kcal: 100, fe: 2 }))], 'fe').status).toBe('low'))
  it('Vitamin-A-UL zählt nur Retinol (Karotten lösen nichts aus)', () => {
    expect(row([entry(food('Karotte', { kcal: 40, vitA: 9000, retinol: 0 }))], 'vitA').status).toBe('ok')
    expect(row([entry(food('Leber', { kcal: 130, vitA: 9000, retinol: 9000 }))], 'vitA').status).toBe('over')
  })
  it('Folat-UL zählt nur synthetische Folsäure', () => expect(row([entry(food('Linsen', { kcal: 1, folate: 1500, folicAcid: 0 }))], 'folate').status).toBe('ok'))
  it('genau am UL ist keine Überschreitung', () => expect(row([entry(food('A', { kcal: 1, vitD: 100 }))], 'vitD').status).toBe('ok'))
  it('UL-Warnung nennt Supplement', () => {
    const s = food('D3', { vitD: 12500 }, { source: 'supplement', unit: 'Portion' })
    expect(overages(analyse([entry(s, 1)], P), true, P)[0].text).toContain('Supplement')
  })
  it('schließt unvollständige Tage mit Ausweis aus', () => {
    const f = food('A', { kcal: 1000, mg: 50 })
    const r = period([entry(f, 200, '2026-01-01'), entry(f, 20, '2026-01-02')], P, 2000)
    expect(r.included).toEqual(['2026-01-01']); expect(r.excluded).toEqual(['2026-01-02'])
    expect(r.rows.find(x => x.id === 'mg')!.sum.total).toBe(100)
  })
  it('Eisen nie direkt supplementieren, vegan immer B12, unter 5 Tagen nichts aus dem Protokoll', () => {
    const rows = analyse([entry(food('A', { kcal: 2000, fe: 2 }))], P)
    expect(recommendations(rows, 7, P).find(a => a.id === 'fe')!.level).toBe('food')
    expect(recommendations(rows, 2, P)).toEqual([])
    expect(recommendations(rows, 1, { ...P, diet: 'vegan' })[0]).toMatchObject({ id: 'b12', level: 'supp' })
  })
})
describe('Lebensmittel', () => {
  it('Suche: Umlaute, Reihenfolge, alle Wörter', () => {
    const ix = buildIndex([food('Apfelkuchen mit Streuseln', {}), food('Apfel roh', {}), food('Käse', {})])
    expect(search(ix, 'apfel')[0].name).toBe('Apfel roh'); expect(search(ix, 'kaese')).toHaveLength(1); expect(search(ix, 'apfel wurst')).toHaveLength(0)
  })
  it('Ergänzung überschreibt nie Etikettwerte', () => {
    const r = enrich(food('M', { kcal: 50, ca: 120 }), food('G', { kcal: 60, ca: 100, k: 150 }), isMicro)
    expect(r.per100).toEqual({ kcal: 50, ca: 120, k: 150 }); expect(r.estimated).toEqual(['k'])
  })
})
