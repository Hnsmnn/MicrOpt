import { useEffect, useMemo, useRef, useState } from 'react'
import { db, MEALS, type Food, type Meal } from '../lib/db'
import { buildIndex, enrich, loadFoods, search, strip } from '../lib/foods'
import { similarFoods, type Match as Similar } from '../lib/matching'
import { fmt, isMicro, NUTRIENT, NUTRIENTS, type Values } from '../lib/nutrients'
import { isStoreCode } from '../lib/barcode'
import { fetchProduct, missingMicros, searchProducts } from '../lib/off'
import { Scanner } from './Scanner'

export const SOURCE_LABEL = { bls: 'BLS', usda: 'USDA', off: 'Open Food Facts', eigen: 'Eigenes', supplement: 'Supplement' }
type View = 'search' | 'scan' | 'create' | 'supplement'
const guessMeal = (): Meal => { const h = new Date().getHours(); return h < 11 ? 'Frühstück' : h < 15 ? 'Mittag' : h < 17 ? 'Snacks' : 'Abend' }

function useSearch(q: string, version = 0) {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadFoods>>>(), [own, setOwn] = useState<Food[]>([]), [error, setError] = useState('')
  useEffect(() => { loadFoods().then(setData, () => setError('Lebensmitteldaten konnten nicht geladen werden.')); }, [])
  useEffect(() => { db.foods.toArray().then(setOwn) }, [version])
  const ownIndex = useMemo(() => buildIndex(own), [own])
  const hits = useMemo(() => {
    if (!q.trim()) return own.filter(f => f.used).sort((a, b) => (b.used ?? 0) - (a.used ?? 0)).slice(0, 15)
    const ids = new Set(own.map(f => f.id))
    return [...search(ownIndex, q, 10), ...(data ? search(data.index, q).filter(f => !ids.has(f.id)) : [])]
  }, [q, data, own, ownIndex])
  return { hits, error, ready: !!data }
}

/** Hängt die gespeicherte Referenz an, damit ein Produkt immer dieselben Schätzwerte bekommt. */
async function withRef(food: Food): Promise<Food> {
  const ref = await db.refs.get(food.id)
  if (!ref) return food
  const generic = (await loadFoods()).foods.find(f => f.id === ref.genericId)
  return generic ? enrich(strip(food), generic, isMicro) : food
}
interface Logged { entryId: number; text: string }

export function AddFood({ date, close }: { date: string; close: () => void }) {
  const [view, setView] = useState<View>('search'), [q, setQ] = useState(''), [food, setFood] = useState<Food>(), [barcode, setBarcode] = useState<string>()
  const [remote, setRemote] = useState<Food[]>([]), [busy, setBusy] = useState(false), [msg, setMsg] = useState('')
  const [meal, setMeal] = useState<Meal>(guessMeal), [logged, setLogged] = useState<Logged[]>([]), [skip, setSkip] = useState<string>()
  const { hits, error, ready } = useSearch(q, logged.length)
  const go = (v: View) => { setView(v); setMsg(''); setBarcode(undefined); setSkip(undefined) }
  const open = async (f: Food) => { setMsg(''); setFood(await withRef(f).catch(() => f)) }

  async function onCode(code: string) {
    setBusy(true); setMsg(''); setSkip(code)
    try {
      const known = await db.foods.where('barcode').equals(code).first()
      const legacy = known?.estimated && !(await db.refs.get(known.id))
      const fresh = known && (known.source === 'eigen' || legacy || Date.now() - (known.fetchedAt ?? 0) < 30 * 864e5)
      const f = fresh ? known : await fetchProduct(code).catch(e => { if (known) return known; throw e })
      if (f) await open(f)
      else { setBarcode(code); setView('create'); setMsg(isStoreCode(code) ? 'Das ist ein marktinterner Code (Waage oder Frischetheke), dazu gibt es keine Produktdaten. Am besten über die Suche eintragen.' : `${code} ist nicht in Open Food Facts. Bitte Werte vom Etikett eintragen, beim nächsten Scan ist das Produkt dann da.`) }
    } catch (e) { setMsg(`Produktabfrage für ${code} fehlgeschlagen: ${(e as Error).message}`) } finally { setBusy(false) }
  }
  async function online() {
    setBusy(true); setMsg('')
    try { const r = await searchProducts(q); setRemote(r); if (!r.length) setMsg('Keine Markenprodukte gefunden.') }
    catch (e) { setMsg(`Suche fehlgeschlagen: ${(e as Error).message}`) } finally { setBusy(false) }
  }
  async function log(f: Food, amount: number) {
    const entryId = await db.transaction('rw', db.entries, db.foods, async () => {
      const prev = await db.foods.get(f.id)
      await db.foods.put({ ...f, used: (prev?.used ?? 0) + 1 })
      return await db.entries.add({ date, meal, amount, food: f }) as number
    })
    setLogged(l => [...l, { entryId, text: `${f.name}, ${fmt(amount)} ${f.unit ?? 'g'} (${meal})` }])
    setFood(undefined)
    if (view === 'create' || view === 'supplement') go('search')
    scrollTo(0, 0)
  }
  async function undo() {
    const last = logged[logged.length - 1]
    await db.entries.delete(last.entryId)
    setLogged(l => l.slice(0, -1))
  }
  if (food) return <Sheet key="detail" title={food.name} close={() => setFood(undefined)} back><Detail food={food} setFood={setFood} meal={meal} setMeal={setMeal} log={log} /></Sheet>
  const last = logged[logged.length - 1]
  return <Sheet key="add" title="Hinzufügen" close={close} closeLabel={logged.length ? 'Fertig' : 'Schließen'}>
    {last && <div className="toast" role="status"><span><b>✓ Eingetragen</b><br />{last.text}{logged.length > 1 && <small> · {logged.length} in dieser Runde</small>}</span><button className="ghost" onClick={undo}>Rückgängig</button></div>}
    <div className="tabs" role="tablist">{([['search', 'Suche'], ['scan', 'Barcode'], ['supplement', 'Supplement'], ['create', 'Eigenes']] as [View, string][]).map(([v, l]) =>
      <button role="tab" aria-selected={view === v} key={v} onClick={() => go(v)}>{l}</button>)}</div>
    {(msg || error) && <p className="note" role="alert">{msg || error}</p>}
    {busy && <p className="muted">Lädt …</p>}
    {view === 'scan' && !busy && <Scanner onCode={onCode} skip={skip} />}
    {(view === 'create' || view === 'supplement') && <Create key={view} supplement={view === 'supplement'} barcode={view === 'create' ? barcode : undefined} onSaved={open} />}
    {view === 'search' && <>
      <input autoFocus={!logged.length} type="search" aria-label="Lebensmittel suchen" placeholder="Lebensmittel suchen, z. B. Haferflocken" value={q} onFocus={e => e.target.select()} onChange={e => { setQ(e.target.value); setRemote([]) }} />
      {!ready && !error && <p className="muted">Datenbank wird geladen …</p>}
      {!q && hits.length > 0 && <h3>Häufig verwendet</h3>}
      <FoodList foods={hits} pick={open} />
      {q.length > 2 && <button className="ghost wide" disabled={busy} onClick={online}>Markenprodukte zu „{q}“ suchen</button>}
      <FoodList foods={remote} pick={f => onCode(f.barcode!)} />
      {q && ready && !hits.length && !remote.length && <p className="muted">Kein Treffer in der Lebensmittelliste.</p>}
    </>}
  </Sheet>
}
function FoodList({ foods, pick }: { foods: Food[]; pick: (f: Food) => void }) {
  return <ul className="list">{foods.map(f => <li key={f.id}><button onClick={() => pick(f)}>
    <span><b>{f.name}</b><small>{[f.brand, SOURCE_LABEL[f.source]].filter(Boolean).join(' · ')} · {microCount(f)} Mikronährstoffe</small></span>
    {f.source !== 'supplement' && <span className="num">{fmt(f.per100.kcal)}<small>kcal</small></span>}</button></li>)}</ul>
}
const microCount = (f: Food) => NUTRIENTS.filter(n => n.group !== 'makro' && !n.hidden && f.per100[n.id] != null).length

export function Sheet({ title, close, back, closeLabel = 'Schließen', children }: { title: string; close: () => void; back?: boolean; closeLabel?: string; children: React.ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && close(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) })
  return <div className="sheet" role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button className="ghost" onClick={close}>{back ? 'Zurück' : closeLabel}</button></header><div className="stack">{children}</div></div>
}

function Detail({ food, setFood, meal, setMeal, log }: { food: Food; setFood: (f: Food) => void; meal: Meal; setMeal: (m: Meal) => void; log: (f: Food, amount: number) => Promise<void> }) {
  const portion = food.unit === 'Portion'
  const [amount, setAmount] = useState(String(portion ? 1 : food.portion ?? 100)), [match, setMatch] = useState(false), [saving, setSaving] = useState(false), [err, setErr] = useState('')
  const lock = useRef(false) // sofort wirksam, anders als der State: verhindert Doppeleinträge bei schnellem Tippen
  const n = Number(amount.replace(',', '.')), valid = Number.isFinite(n) && n > 0 && n <= 10000
  const missing = missingMicros(food), canMatch = food.source === 'off' || food.source === 'eigen'
  async function save() {
    if (lock.current) return
    lock.current = true; setSaving(true); setErr('')
    try { await log(food, n) } catch (e) { setErr(`Nicht gespeichert: ${(e as Error).message}`); lock.current = false; setSaving(false) }
  }
  async function choose(g: Food) {
    await db.refs.put({ id: food.id, genericId: g.id })
    setFood(enrich(strip(food), g, isMicro)); setMatch(false)
  }
  async function unlink() {
    const bare = strip(food)
    await db.refs.delete(food.id)
    if (await db.foods.get(food.id)) await db.foods.update(food.id, { per100: bare.per100, estimated: undefined, estimatedFrom: undefined })
    setFood(bare)
  }
  return <>
    <p className="muted">{[food.brand, SOURCE_LABEL[food.source], food.barcode].filter(Boolean).join(' · ')}</p>
    <div className="row"><label>Menge ({food.unit ?? 'g'})<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
      <label>Mahlzeit<select value={meal} onChange={e => setMeal(e.target.value as Meal)}>{MEALS.map(m => <option key={m}>{m}</option>)}</select></label></div>
    {!portion && <div className="chips">{[...new Set([food.portion, 30, 50, 100, 150, 200, 250].filter((x): x is number => !!x))].map(x =>
      <button key={x} className="chip" onClick={() => setAmount(String(x))}>{x === food.portion ? `Portion ${fmt(x)}` : x} {food.unit ?? 'g'}</button>)}</div>}
    {err && <p className="note" role="alert">{err}</p>}
    <button disabled={!valid || saving} onClick={save} className="wide">{saving ? 'Wird eingetragen …' : 'Eintragen'}{!saving && valid && food.per100.kcal != null ? ` (${fmt(food.per100.kcal * n / 100)} kcal)` : ''}</button>

    {canMatch && missing.length > 5 && !food.estimated && <div className="note">
      <b>{missing.length} Mikronährstoffe fehlen.</b> Hersteller müssen sie nicht angeben. Wähle ein vergleichbares Lebensmittel, dessen Werte als Schätzung (≈) übernommen werden. Die Wahl wird für dieses Produkt gespeichert.
      <Match food={food} pick={choose} /></div>}
    {food.estimated && <div className="note"><span>≈ {food.estimated.length} Werte geschätzt nach „{food.estimatedFrom}“. Gilt automatisch bei jedem weiteren Eintrag dieses Produkts.</span>
      <div className="row"><button className="ghost" onClick={() => setMatch(!match)}>Ändern</button><button className="ghost" onClick={unlink}>Entfernen</button></div>
      {match && <Match food={strip(food)} pick={choose} />}</div>}
    {!!food.excluded?.length && <details><summary>{food.excluded.length} Rohwerte verworfen</summary><ul className="plain">{food.excluded.map(x => <li key={x.id}>{NUTRIENT[x.id].name}: {x.reason}</li>)}</ul></details>}

    <table><thead><tr><th>Nährstoff</th><th>{valid ? `${amount} ${food.unit ?? 'g'}` : ''}</th>{!portion && <th>je 100 {food.unit ?? 'g'}</th>}</tr></thead>
      <tbody>{NUTRIENTS.filter(x => !portion || food.per100[x.id] != null).map(x => { const v = food.per100[x.id]; return <tr key={x.id} className={v == null ? 'muted' : ''}>
        <td>{x.name}</td><td>{v == null ? 'k. A.' : `${food.estimated?.includes(x.id) ? '≈ ' : ''}${valid ? fmt(v * n / 100) : ''} ${x.unit}`}</td>{!portion && <td>{v == null ? '' : `${fmt(v)} ${x.unit}`}</td>}</tr> })}</tbody></table>
  </>
}
const likeness = (m: Similar) => m.macro == null ? 'nur nach Name und Kategorie' : m.macro > 0.6 ? 'Nährwerte sehr ähnlich' : m.macro > 0.4 ? 'Nährwerte ähnlich' : 'Nährwerte weichen ab'
function Match({ food, pick }: { food: Food; pick: (f: Food) => void }) {
  const [q, setQ] = useState(''), [best, setBest] = useState<Similar[]>()
  const { hits } = useSearch(q)
  useEffect(() => { loadFoods().then(d => setBest(similarFoods(food, d.foods)), () => setBest([])) }, [food])
  const line = (f: Food) => (['kcal', 'protein', 'carbs', 'fat'] as const).map(k => fmt(f.per100[k])).join(' / ')
  return <>
    {best && best.length > 0 && <><small className="muted">Dieses Produkt: {line(food)} (kcal / Eiweiß / Kohlenhydrate / Fett)</small>
      <ul className="list suggestions">{best.map(m => <li key={m.food.id}><button onClick={() => pick(m.food)}><span><b>{m.food.name}</b><small>{line(m.food)} · {likeness(m)}</small></span></button></li>)}</ul></>}
    {best?.length === 0 && <span>Kein passender Vorschlag, bitte selbst suchen.</span>}
    <input type="search" aria-label="Vergleichbares Lebensmittel suchen" placeholder="Anderes Lebensmittel suchen" value={q} onChange={e => setQ(e.target.value)} />
    {q && <FoodList foods={hits.filter(f => f.source === 'usda' || f.source === 'bls').slice(0, 12)} pick={pick} />}
  </>
}

function Create({ supplement, barcode, onSaved }: { supplement: boolean; barcode?: string; onSaved: (f: Food) => void }) {
  const [name, setName] = useState(''), [brand, setBrand] = useState(''), [vals, setVals] = useState<Record<string, string>>({}), [err, setErr] = useState('')
  // Auf Supplementen werden Retinol und Folsäure als solche deklariert, daraus folgen Vitamin A und Folat-Äquivalente.
  const fields = NUTRIENTS.filter(n => supplement ? (n.group !== 'makro' || n.id === 'epaDha') && !['vitA', 'folate', 'na', 'cl'].includes(n.id) : n.id !== 'water')
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const per100: Values = {}
    for (const [id, s] of Object.entries(vals)) {
      if (!s.trim()) continue
      const v = Number(s.replace(',', '.'))
      if (!Number.isFinite(v) || v < 0) return setErr(`${NUTRIENT[id].name}: „${s}“ ist keine gültige Zahl.`)
      per100[id] = supplement ? v * 100 : v
    }
    if (!Object.keys(per100).length) return setErr('Bitte mindestens einen Wert eintragen.')
    if (supplement) {
      if (per100.retinol != null) per100.vitA = per100.retinol
      if (per100.folicAcid != null) per100.folate = per100.folicAcid * 2 // DGE: 1 µg Folat-Äquivalent = 0,5 µg synthetische Folsäure
    } else if (per100.kcal == null) return setErr('Bitte die Energie (kcal) eintragen.')
    const f: Food = { id: `${supplement ? 'supp' : 'eigen'}:${barcode ?? crypto.randomUUID()}`, name: name.trim(), brand: brand.trim() || undefined, barcode, source: supplement ? 'supplement' : 'eigen', per100, unit: supplement ? 'Portion' : 'g' }
    await db.foods.put(f); onSaved(f)
  }
  return <form className="stack" onSubmit={save}>
    <p className="muted">{supplement ? 'Werte pro Tagesportion laut Etikett. 1 µg Vitamin D = 40 IE.' : 'Werte je 100 g laut Etikett. Unbekanntes leer lassen, nicht 0 eintragen. Salz in Natrium: g Salz × 400 = mg Natrium.'}</p>
    <div className="row"><label>Name<input required value={name} onChange={e => setName(e.target.value)} /></label><label>Marke<input value={brand} onChange={e => setBrand(e.target.value)} /></label></div>
    <div className="grid">{fields.map(n => <label key={n.id}>{supplement && n.id === 'retinol' ? 'Vitamin A (Retinol)' : supplement && n.id === 'folicAcid' ? 'Folsäure / 5-MTHF' : n.name} ({n.unit})
      <input inputMode="decimal" value={vals[n.id] ?? ''} onChange={e => setVals({ ...vals, [n.id]: e.target.value })} /></label>)}</div>
    {err && <p className="note" role="alert">{err}</p>}<button className="wide">Speichern</button>
  </form>
}
