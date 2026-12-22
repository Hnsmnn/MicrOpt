import type { Entry, Food, Profile } from './db'
import { fmt, isMicro, NUTRIENT, NUTRIENTS } from './nutrients'
import { LIMITS, reference, type Limit, type Ref } from './references'

export interface Sum { total: number; estimated: number; supplement: number; missing: string[]; coverage: number; top: { name: string; v: number }[] }
const isSup = (e: Entry) => e.food.source === 'supplement'
const label = (f: Food) => f.brand ? `${f.name} (${f.brand})` : f.name

/** coverage = Anteil der Energie, für die ein Messwert vorliegt (ohne Energieangabe: Anteil der Einträge). */
export function sum(entries: Entry[], id: string): Sum {
  const foods = entries.filter(e => !isSup(e))
  const weightOf = (e: Entry) => (e.food.per100.kcal ?? 0) * e.amount / 100
  const totalW = foods.reduce((s, e) => s + weightOf(e), 0)
  let total = 0, estimated = 0, supplement = 0, known = 0
  const missing = new Set<string>(), by = new Map<string, number>()
  for (const e of entries) {
    const v = e.food.per100[id]
    // Auf Supplementen ist alles Zugesetzte deklariert, ein fehlender Wert ist dort keine Datenlücke.
    if (v == null) { if (!isSup(e)) missing.add(label(e.food)); continue }
    const x = v * e.amount / 100
    total += x
    by.set(label(e.food), (by.get(label(e.food)) ?? 0) + x)
    if (isSup(e)) supplement += x
    else known += totalW > 0 ? weightOf(e) : 1
    if (e.food.estimated?.includes(id)) estimated += x
  }
  const den = totalW > 0 ? totalW : foods.length
  return {
    total, estimated, supplement, missing: [...missing], coverage: den ? Math.min(1, known / den) : 1,
    top: [...by].map(([name, v]) => ({ name, v })).filter(t => t.v > 0).sort((a, b) => b.v - a.v).slice(0, 5),
  }
}
export type Status = 'over' | 'ok' | 'near' | 'low' | 'unknown' | 'info'
export interface Row { id: string; name: string; unit: string; sum: Sum; ref?: Ref; pct?: number; limit?: Limit; limitUsed?: number; limitMissing: number; limitTop: string[]; status: Status }

const MIN_COVERAGE = 0.8
export function analyse(entries: Entry[], p: Profile, days = 1): Row[] {
  return NUTRIENTS.filter(n => !n.hidden).map(n => {
    const s = scale(sum(entries, n.id), days), ref = reference(n.id, p)
    // Kupfer: für Schwangere und Stillende hat die EFSA keinen UL festgelegt
    const limit = n.id === 'cu' && (p.state === 'lact' || p.state.startsWith('preg')) ? undefined : LIMITS[n.id]
    let limitUsed: number | undefined, limitMissing = 0, limitTop: string[] = []
    if (limit) {
      const c = limit.counts === n.id ? s : scale(sum(entries, limit.counts), days)
      limitUsed = limit.scope === 'supplement' ? c.supplement : c.total
      limitTop = c.top.slice(0, 2).map(t => t.name)
      limitMissing = limit.scope === 'supplement' ? 0 : c.missing.length
    }
    const pct = ref ? s.total / ref.value : undefined
    let status: Status = 'info'
    if (limit && limitUsed! > limit.value) status = 'over'
    else if (pct != null && isScored(n.id)) {
      if (pct >= 1) status = 'ok'
      // Summe ist bei Datenlücken nur eine Untergrenze, dann kein "zu wenig" behaupten.
      else if (s.coverage < MIN_COVERAGE) status = 'unknown'
      else status = pct >= 0.8 ? 'near' : 'low'
    }
    return { id: n.id, name: n.name, unit: n.unit, sum: s, ref, pct, limit, limitUsed, limitMissing, limitTop, status }
  })
}
/** Natrium/Chlorid: hier zählt die Obergrenze. Fluorid: Zahnpasta und Trinkwasser fehlen im Protokoll, "zu wenig" wäre irreführend. */
const isScored = (id: string) => (isMicro(id) && !['na', 'cl', 'f'].includes(id)) || ['fiber', 'protein', 'la', 'ala', 'epaDha'].includes(id)
const scale = (s: Sum, d: number): Sum => d === 1 ? s : { ...s, total: s.total / d, estimated: s.estimated / d, supplement: s.supplement / d, top: s.top.map(t => ({ ...t, v: t.v / d })) }

export interface Advice { level: 'warn' | 'supp' | 'food' | 'info'; id: string; title: string; text: string; foods?: boolean }
export const SALT_LIMIT_MG_NA = 2400 // 6 g Speisesalz / 2,5

export function overages(rows: Row[], daily: boolean, p: Profile): Advice[] {
  const out: Advice[] = []
  for (const r of rows) {
    if (r.status === 'over' && r.limit) {
      const l = r.limit, what = NUTRIENT[l.counts].name
      out.push({
        level: 'warn', id: r.id,
        title: `${what}: ${l.type === 'UL' ? 'UL' : l.type === 'sicher' ? 'sichere Zufuhr' : 'Orientierungswert'} überschritten (${fmt(r.limitUsed)} von ${fmt(l.value)} ${r.unit}${l.scope === 'supplement' ? ' aus Supplementen' : ''})`,
        text: `${daily ? 'Die Grenze gilt für die dauerhafte tägliche Zufuhr, ein einzelner Tag ist meist unkritisch.' : 'Der Mittelwert liegt darüber, das sollte nicht so bleiben.'} Mögliche Folge auf Dauer: ${l.risk}.${l.type === 'sicher' ? ' Hier gibt es keinen UL, sondern nur eine als sicher eingeschätzte Zufuhr; Werte darüber bedeuten laut EFSA nicht zwingend ein Risiko.' : ''}${r.limitTop.length ? ` Hauptquellen: ${r.limitTop.join(', ')}.` : ''}${r.sum.supplement > 0 ? ' Zuerst das Supplement reduzieren oder pausieren.' : ''}`,
      })
    }
    if (r.id === 'na' && r.sum.total > SALT_LIMIT_MG_NA) out.push({
      level: 'warn', id: 'na', title: `Salz: ${fmt(r.sum.total * 2.5 / 1000)} g, empfohlen sind höchstens 6 g`,
      text: `Dauerhaft viel Salz begünstigt Bluthochdruck. Hauptquellen: ${r.sum.top.slice(0, 3).map(t => t.name).join(', ')}.`,
    })
    if (r.id === 'kcal' && r.ref && r.sum.total > r.ref.value * 1.1) out.push({
      level: 'info', id: 'kcal', title: `Energie: ${fmt(r.sum.total - r.ref.value)} kcal über dem Ziel`, text: `Hauptquellen: ${r.sum.top.slice(0, 3).map(t => t.name).join(', ')}.`,
    })
  }
  const vitA = rows.find(r => r.id === 'vitA')
  if (p.state !== 'none' && p.state !== 'lact' && vitA?.sum.top.some(t => /leber(?!käse|kas)|\bliver/i.test(t.name))) out.push({
    level: 'warn', id: 'vitA', title: 'Leber in Schwangerschaft oder bei Kinderwunsch meiden', text: 'Die EFSA rät in dieser Zeit wegen des hohen Retinolgehalts von Leberprodukten ab.',
  })
  return out
}

export const MIN_DAYS = 5
export interface Period { rows: Row[]; days: number; from: string; to: string }
/** Mittel über protokollierte Tage. Tage unter 50 % des Energieziels gelten als unvollständig und werden mit Angabe ausgeschlossen. */
export function period(entries: Entry[], p: Profile, target: number) {
  const byDay = Map.groupBy(entries, e => e.date)
  const included: string[] = [], excluded: string[] = []
  for (const [d, es] of byDay) (sum(es, 'kcal').total >= target * 0.5 ? included : excluded).push(d)
  const used = entries.filter(e => included.includes(e.date))
  return { rows: analyse(used, p, Math.max(1, included.length)), included: included.sort(), excluded: excluded.sort(), byDay }
}

/** Supplement-Empfehlungen: bewusst zurückhaltend, Lebensmittel zuerst, nie über die Obergrenze. */
export function recommendations(rows: Row[], days: number, p: Profile): Advice[] {
  const out: Advice[] = [], row = (id: string) => rows.find(r => r.id === id)!
  const preg = p.state.startsWith('preg')
  const add = (level: Advice['level'], id: string, title: string, text: string, foods = false) => out.push({ level, id, title, text, foods })
  const handled = new Set<string>()

  // 1. Situationen mit etablierter Supplement-Empfehlung, unabhängig vom Protokoll
  if (p.diet === 'vegan') {
    handled.add('b12')
    const has = row('b12').sum.supplement > 0
    add(has ? 'info' : 'supp', 'b12', has ? 'Vitamin B12: Supplement ist eingetragen, bitte beibehalten' : 'Vitamin B12 dauerhaft supplementieren',
      'Laut DGE ist bei rein pflanzlicher Ernährung ein B12-Präparat notwendig. Den Status ärztlich kontrollieren lassen (Holo-TC, MMA).')
  }
  if (p.state === 'planning' || p.state === 'preg1') {
    handled.add('folate')
    add('supp', 'folate', 'Folsäure: 400 µg pro Tag zusätzlich', 'Empfohlen ab mindestens 4 Wochen vor der Schwangerschaft bis Ende des ersten Drittels, zur Vorbeugung von Neuralrohrdefekten. Dosierung mit der gynäkologischen Praxis abstimmen.')
  }
  if (preg || p.state === 'lact') {
    handled.add('i')
    add('supp', 'i', 'Jod supplementieren', 'Die DGE empfiehlt Schwangeren 100 (bis 150) µg und Stillenden 100 µg pro Tag, zusätzlich zu jodiertem Speisesalz. Bei Schilddrüsenerkrankungen vorher ärztlich klären.')
  }
  if (days < MIN_DAYS) return out

  // 2. Aus dem Protokoll
  for (const r of rows) {
    if (handled.has(r.id) || r.status !== 'low' || !isMicro(r.id) || !r.ref) continue
    const pct = Math.round(r.pct! * 100), gap = r.ref.value - r.sum.total
    const base = `Im Mittel ${pct} % des Referenzwerts (${days} Tage). `
    if (r.id === 'vitD') {
      add(r.pct! < 0.5 ? 'supp' : 'info', 'vitD', 'Vitamin D: über das Essen allein kaum erreichbar',
        base + 'Der größte Teil entsteht normalerweise durch Sonne auf der Haut. Bei fehlender Eigenproduktion (Winterhalbjahr, wenig Aufenthalt im Freien) nennt die DGE ein Präparat in Höhe von 20 µg (800 IE) pro Tag. Aussagekräftig ist der 25(OH)D-Blutwert.')
    } else if (r.id === 'fe') {
      add('food', 'fe', 'Eisen: zu wenig, aber nicht auf Verdacht supplementieren', base + 'Zuerst Ferritin und Blutbild prüfen lassen. Vitamin C zur Mahlzeit verbessert die Aufnahme, Kaffee und Tee hemmen sie.', true)
    } else if (r.id === 'k') {
      add('food', 'k', 'Kalium: über Lebensmittel erhöhen', base + `Kaliumpräparate nur auf ärztliche Anweisung.${p.kidney ? ' Bei Nierenerkrankung die Kaliumzufuhr nicht eigenständig steigern.' : ''}`, !p.kidney)
    } else if (r.id === 'choline' || r.id === 'cr' || r.id === 'mo' || r.id === 'mn' || r.id === 'cu') {
      add('info', r.id, `${r.name}: unter dem Schätzwert`, base + 'Ein Mangel ist bei üblicher Ernährung selten, ein Supplement ist daraus nicht abzuleiten.', true)
    } else {
      const room = r.limit ? r.limit.value - (r.limitUsed ?? 0) : undefined
      const supp = r.pct! < 0.6 && (room == null || room > gap)
      add(supp ? 'supp' : 'food', r.id, supp ? `${r.name}: Lebensmittel zuerst, sonst Supplement erwägen` : `${r.name}: über Lebensmittel erhöhen`,
        base + `Es fehlen etwa ${fmt(gap)} ${r.unit} pro Tag.` + (supp ? ` Gelingt das über das Essen nicht, genügt ein Präparat etwa in dieser Höhe${r.limit ? ` (Obergrenze ${fmt(r.limit.value)} ${r.unit}${r.limit.scope === 'supplement' ? ' aus Supplementen' : ''})` : ''}. Hohe Dosen bringen keinen Zusatznutzen.` : '')
        + (r.id === 'i' ? ' Jodiertes Speisesalz ist oft nicht erfasst.' : '') + (p.kidney && r.id === 'mg' ? ' Bei Nierenerkrankung Magnesium nur nach Rücksprache.' : '')
        + (p.anticoagulant && ['vitK', 'vitE'].includes(r.id) ? ' Bei Gerinnungshemmern Zufuhr nicht ohne Rücksprache ändern.' : ''), true)
    }
  }
  const order = { warn: 0, supp: 1, food: 2, info: 3 }
  return out.sort((a, b) => order[a.level] - order[b.level])
}
