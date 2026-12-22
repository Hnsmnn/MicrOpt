import { useEffect, useMemo, useState } from 'react'
import { analyse, MIN_DAYS, overages, period, recommendations, type Advice, type Row } from '../lib/analysis'
import { db, exportAll, importAll, isoDate, MEALS, shiftDate, type Entry, type Food, type Profile } from '../lib/db'
import { loadFoods } from '../lib/foods'
import { fmt, NUTRIENT } from '../lib/nutrients'
import { kcalTarget, NO_LIMIT } from '../lib/references'
import { sources } from '../lib/sources'

const deDate = (iso: string, long = false) => new Date(iso + 'T12:00').toLocaleDateString('de-DE', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'numeric' })
export function DateNav({ date, set }: { date: string; set: (d: string) => void }) {
  return <div className="datenav"><button className="ghost" aria-label="Vorheriger Tag" onClick={() => set(shiftDate(date, -1))}>‹</button>
    <b>{date === isoDate() ? 'Heute' : deDate(date, true)}</b><button className="ghost" aria-label="Nächster Tag" onClick={() => set(shiftDate(date, 1))}>›</button></div>
}
export function Day({ entries, p }: { entries: Entry[]; p: Profile }) {
  const rows = analyse(entries, p), get = (id: string) => rows.find(r => r.id === id)!, k = get('kcal'), left = k.ref!.value - k.sum.total
  return <>
    <section className="card"><div className="hero"><div><span className="big">{fmt(k.sum.total)}</span> <span className="muted">von {fmt(k.ref!.value)} kcal</span></div><span>{left >= 0 ? `noch ${fmt(left)}` : `${fmt(-left)} darüber`}</span></div>
      <Bar pct={k.pct!} cls={left < 0 ? 'near' : 'ok'} />
      <div className="macros">{['protein', 'carbs', 'fat', 'fiber'].map(id => { const r = get(id); return <div key={id}><small>{r.name}</small><b>{fmt(r.sum.total)} g</b><Bar pct={r.pct!} cls="ok" /><small className="muted">Ziel {fmt(r.ref!.value)} g</small></div> })}</div></section>
    <AdviceList items={overages(rows, true, p)} />
    {MEALS.map(m => { const es = entries.filter(e => e.meal === m); return <section className="card" key={m}><h3>{m}<span className="muted">{fmt(es.reduce((s, e) => s + (e.food.per100.kcal ?? 0) * e.amount / 100, 0))} kcal</span></h3>
      {es.length ? <ul className="list">{es.map(e => <li key={e.id} className="entry"><span><b>{e.food.name}</b><small>{fmt(e.food.per100.kcal == null ? null : e.food.per100.kcal * e.amount / 100)} kcal</small></span>
        <input inputMode="decimal" aria-label={`Menge ${e.food.name}`} defaultValue={String(e.amount).replace('.', ',')} onBlur={ev => { const n = Number(ev.target.value.replace(',', '.')); if (n > 0 && n <= 10000) db.entries.update(e.id, { amount: n }); else ev.target.value = String(e.amount) }} /><small>{e.food.unit ?? 'g'}</small>
        <button className="ghost" aria-label={`${e.food.name} löschen`} onClick={() => db.entries.delete(e.id)}>×</button></li>)}</ul> : <p className="muted">Noch nichts eingetragen</p>}</section> })}
  </>
}
const Bar = ({ pct, cls }: { pct: number; cls: string }) => <div className="bar"><i className={cls} style={{ width: `${Math.min(100, Math.max(0, pct * 100))}%` }} /></div>
const STATUS = { over: 'über Obergrenze', ok: 'erreicht', near: 'fast erreicht', low: 'zu wenig', unknown: 'Daten lückenhaft', info: '' }

export function Nutrients({ rows }: { rows: Row[] }) {
  return <>{([['vitamin', 'Vitamine'], ['mineral', 'Mineralstoffe'], ['makro', 'Makronährstoffe und Fettsäuren']] as const).map(([g, title]) => <section className="card" key={g}><h3>{title}</h3>
    {rows.filter(r => NUTRIENT[r.id].group === g).map(r => <details className="nutrient" key={r.id}><summary>
      <span className="nname">{r.name}</span><span className="nval">{r.sum.total === 0 && r.sum.missing.length ? 'k. A.' : <>{r.sum.missing.length ? '≥ ' : ''}{fmt(r.sum.total)}{r.ref ? ` / ${fmt(r.ref.value)}` : ''} {r.unit}</>}</span>
      {r.pct != null && !(r.sum.total === 0 && r.sum.missing.length > 0) && <div className="track"><Bar pct={r.pct} cls={r.status} /><b>{Math.round(r.pct * 100)} %</b></div>}
      <small className={`st ${r.status}`}>{STATUS[r.status]}{r.limit ? `${STATUS[r.status] ? ' · ' : ''}${r.limit.type === 'UL' ? 'UL' : r.limit.type === 'sicher' ? 'sichere Zufuhr' : 'Orientierung'}: ${fmt(r.limitUsed)} von ${fmt(r.limit.value)} ${r.unit}${r.limit.counts !== r.id ? ` (${NUTRIENT[r.limit.counts].name})` : ''}${r.limit.scope === 'supplement' ? ' aus Supplementen' : ''}` : [STATUS[r.status] && NO_LIMIT[r.id] && ' · ', NO_LIMIT[r.id]].filter(Boolean).join('')}</small></summary>
      <div className="more">
        {r.sum.top.length > 0 && <p><b>Quellen:</b> {r.sum.top.map(t => `${t.name} (${fmt(t.v)} ${r.unit})`).join(', ')}</p>}
        {r.sum.missing.length > 0 && <p><b>Ohne Angabe:</b> {r.sum.missing.join(', ')}. Werte vorhanden für {Math.round(r.sum.coverage * 100)} % der Energie.</p>}
        {r.sum.estimated > 0 && <p><b>Geschätzt:</b> ≈ {fmt(r.sum.estimated)} {r.unit} aus vergleichbaren Lebensmitteln.</p>}
        {r.ref && <p><b>Referenz:</b> {fmt(r.ref.value)} {r.unit}, {r.ref.url ? <a href={r.ref.url} target="_blank" rel="noreferrer">{r.ref.source}</a> : r.ref.source} ({r.ref.kind}){r.ref.note ? `, ${r.ref.note}` : ''}{!r.ref.checked && ' [ungeprüft]'}</p>}
        {r.limit && <p><b>Obergrenze:</b> {r.limit.url ? <a href={r.limit.url} target="_blank" rel="noreferrer">{r.limit.source}</a> : r.limit.source}{!r.limit.checked && ' [ungeprüft]'}. {r.limit.type === 'sicher' && 'Kein UL ableitbar, stattdessen „safe level of intake“. '}Risiko: {r.limit.risk}.{r.limitMissing > 0 && ` Für ${r.limitMissing} Lebensmittel fehlt die Angabe, die Prüfung ist unvollständig.`}</p>}
      </div></details>)}</section>)}</>
}
function AdviceList({ items, foods, p }: { items: Advice[]; foods?: Food[]; p?: Profile }) {
  const tag = { warn: 'Zu viel', supp: 'Supplement', food: 'Ernährung', info: 'Hinweis' }
  return <>{items.map((a, i) => <section className={`card advice ${a.level}`} key={a.id + i}><small className="tag">{tag[a.level]}</small><h3>{a.title}</h3><p>{a.text}</p>
    {a.foods && foods && p && <p className="muted"><b>Gute Quellen je Portion:</b> {sources(foods, a.id, p).map(h => `${h.food.name}, ${h.portion} g (${fmt(h.value)} ${NUTRIENT[a.id].unit})`).join('; ')}</p>}</section>)}</>
}
export function Analysis({ entries, p, today }: { entries: Entry[]; p: Profile; today: string }) {
  const [span, setSpan] = useState(7), [foods, setFoods] = useState<Food[]>()
  useEffect(() => { loadFoods().then(d => setFoods(d.foods), () => {}) }, [])
  const from = shiftDate(today, -span + 1)
  const r = useMemo(() => period(entries.filter(e => e.date >= from && e.date <= today), p, kcalTarget(p)), [entries, from, today, p])
  const days = r.included.length
  const history = [...r.byDay].sort((a, b) => b[0].localeCompare(a[0])).map(([d, es]) => [d, overages(analyse(es, p), true, p)] as const).filter(x => x[1].length)
  return <>
    <div className="tabs">{[7, 14, 30].map(s => <button key={s} aria-selected={s === span} onClick={() => setSpan(s)}>{s} Tage</button>)}</div>
    <p className="muted">Mittel aus {days} vollständig protokollierten Tagen.{r.excluded.length > 0 && ` Nicht einbezogen (unter 50 % des Energieziels): ${r.excluded.map(d => deDate(d)).join(', ')}.`}</p>
    {days < MIN_DAYS && <p className="note">Für Empfehlungen aus dem Protokoll braucht es mindestens {MIN_DAYS} vollständige Tage, sonst wäre die Schwankung zu groß.</p>}
    {days > 0 && <AdviceList items={overages(r.rows, false, p)} />}
    <AdviceList items={recommendations(r.rows, days, p)} foods={foods} p={p} />
    {days >= MIN_DAYS && r.rows.some(x => x.status === 'unknown') && <p className="note"><b>Nicht beurteilbar wegen Datenlücken:</b> {r.rows.filter(x => x.status === 'unknown').map(x => x.name).join(', ')}.</p>}
    {history.length > 0 && <section className="card"><h3>Wann es zu viel war</h3><ul className="plain">{history.map(([d, a]) => <li key={d}><b>{deDate(d)}</b>: {a.map(x => x.title).join('; ')}</li>)}</ul></section>}
    {days > 0 && <Nutrients rows={r.rows} />}
  </>
}

export function ProfileView({ p, first }: { p: Profile; first: boolean }) {
  const [f, setF] = useState(p), [msg, setMsg] = useState('')
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setF({ ...f, [k]: v, ...(k === 'sex' && v === 'm' ? { state: 'none' as const } : {}) })
  const num = (k: 'age' | 'weight' | 'height', l: string, min: number, max: number) => <label>{l}<input type="number" required min={min} max={max} step={k === 'weight' ? 0.1 : 1} value={f[k] || ''} onChange={e => set(k, +e.target.value)} /></label>
  const check = (k: 'menses' | 'smoker' | 'anticoagulant' | 'kidney', l: string) => <label className="check"><input type="checkbox" checked={f[k]} onChange={e => set(k, e.target.checked)} />{l}</label>
  return <form className="card stack" onSubmit={async e => { e.preventDefault(); await db.profile.put(f); setMsg('Gespeichert.') }}>
    <h3>{first ? 'Willkommen, bitte Profil anlegen' : 'Profil'}</h3>
    <p className="muted">Daraus ergeben sich die Referenzwerte. Alles bleibt auf diesem Gerät. Nur für Erwachsene ab 19 Jahren.</p>
    <div className="grid"><label>Geschlecht (für Referenzwerte)<select value={f.sex} onChange={e => set('sex', e.target.value as 'm' | 'w')}><option value="w">weiblich</option><option value="m">männlich</option></select></label>
      {num('age', 'Alter', 19, 110)}{num('weight', 'Gewicht (kg)', 35, 300)}{num('height', 'Größe (cm)', 130, 230)}
      <label>Aktivität<select value={f.pal} onChange={e => set('pal', +e.target.value)}><option value={1.4}>überwiegend sitzend</option><option value={1.6}>sitzend, etwas Bewegung</option><option value={1.8}>überwiegend stehend/gehend</option><option value={2.0}>körperlich anstrengend</option></select></label>
      <label>Ziel<select value={f.goal} onChange={e => set('goal', +e.target.value)}><option value={-500}>abnehmen (−500 kcal)</option><option value={0}>Gewicht halten</option><option value={300}>zunehmen (+300 kcal)</option></select></label>
      <label>Eigenes Energieziel (optional)<input type="number" min={1000} max={8000} value={f.kcalOverride ?? ''} onChange={e => set('kcalOverride', +e.target.value || undefined)} /></label>
      <label>Ernährung<select value={f.diet} onChange={e => set('diet', e.target.value as Profile['diet'])}><option value="mixed">Mischkost</option><option value="vegetarian">vegetarisch</option><option value="vegan">vegan</option></select></label>
      <label>Phytat (für Zink)<select value={f.phytate} onChange={e => set('phytate', e.target.value as Profile['phytate'])}><option value="low">wenig Vollkorn/Hülsenfrüchte</option><option value="mid">mittel</option><option value="high">viel, v. a. pflanzlich</option></select></label>
      {f.sex === 'w' && <label>Lebenssituation<select value={f.state} onChange={e => set('state', e.target.value as Profile['state'])}><option value="none">keine Besonderheit</option><option value="planning">Kinderwunsch</option><option value="preg1">schwanger, 1. Drittel</option><option value="preg2">schwanger, 2. Drittel</option><option value="preg3">schwanger, 3. Drittel</option><option value="lact">stillend</option></select></label>}</div>
    {f.sex === 'w' && check('menses', 'menstruierend (Eisenbedarf)')}{check('smoker', 'Raucher/in')}{check('anticoagulant', 'nehme Gerinnungshemmer')}{check('kidney', 'Nierenerkrankung')}
    {(f.anticoagulant || f.kidney || f.state.startsWith('preg')) && <p className="note">Die Referenz- und Höchstwerte gelten für Gesunde. In deiner Situation bitte Supplemente vorher ärztlich abklären.</p>}
    {f.smoker && <p className="note">Rauchende sollten keine β-Carotin-Supplemente nehmen (EFSA 2024, Lungenkrebsrisiko).</p>}
    <button className="wide">Speichern</button>
    {!first && <><h3>Daten sichern</h3><div className="row"><button type="button" className="ghost" onClick={async () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([await exportAll()], { type: 'application/json' })); a.download = `micropt-${isoDate()}.json`; a.click() }}>Exportieren</button>
      <label className="btn ghost">Importieren<input hidden type="file" accept=".json" onChange={async e => { const file = e.target.files?.[0]; if (!file || !confirm('Der Import ersetzt alle vorhandenen Daten. Fortfahren?')) return; try { await importAll(await file.text()); location.reload() } catch (x) { setMsg((x as Error).message) } }} /></label></div></>}
    {msg && <p role="status">{msg}</p>}
    <details><summary>Quellen und Grenzen</summary><p className="muted">Lebensmittel: Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0, DOI 10.25826/Data20251217-134202-0, CC BY 4.0, Einheiten umgerechnet; USDA FoodData Central SR Legacy; Markenprodukte: Open Food Facts (ODbL). Referenzwerte: D-A-CH (DGE/ÖGE), abgeglichen im Dezember 2026; Obergrenzen: EFSA. Der BLS enthält weder Selen noch Cholin, dort bleibt die Bilanz lückenhaft. Nährstoffgehalte schwanken natürlich, z. B. bei Selen und Jod je nach Boden. MicrOpt ersetzt keine Diagnose, ein Mangel lässt sich nur ärztlich feststellen.</p></details>
  </form>
}
