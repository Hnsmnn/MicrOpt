import { liveQuery } from 'dexie'
import { useEffect, useState } from 'react'
import { analyse } from './lib/analysis'
import { db, isoDate, type Entry, type Profile } from './lib/db'
import { AddFood } from './ui/AddFood'
import { Analysis, DateNav, Day, Nutrients, ProfileView } from './ui/Views'
import { DEFAULT } from './ui/defaults'

type Tab = 'day' | 'nutrients' | 'analysis' | 'profile'
export default function App() {
  const [data, setData] = useState<{ entries: Entry[]; profile?: Profile }>(), [tab, setTab] = useState<Tab>('day'), [date, setDate] = useState(isoDate()), [adding, setAdding] = useState(false), [err, setErr] = useState('')
  useEffect(() => {
    const s = liveQuery(async () => ({ entries: await db.entries.toArray(), profile: await db.profile.get('me') })).subscribe({ next: setData, error: e => setErr(String(e)) })
    navigator.storage?.persist?.()
    return () => s.unsubscribe()
  }, [])
  if (err) return <main><p className="note">Der lokale Speicher ist nicht verfügbar: {err}</p></main>
  if (!data) return null
  const p = data.profile
  if (!p) return <main><h1>MicrOpt</h1><ProfileView p={DEFAULT} first /></main>
  const today = data.entries.filter(e => e.date === date)
  return <><main>
    {tab === 'day' && <><DateNav date={date} set={setDate} /><Day entries={today} p={p} /></>}
    {tab === 'nutrients' && <><DateNav date={date} set={setDate} />{today.length ? <Nutrients rows={analyse(today, p)} /> : <p className="muted center">Für diesen Tag ist noch nichts eingetragen.</p>}</>}
    {tab === 'analysis' && <Analysis entries={data.entries} p={p} today={isoDate()} />}
    {tab === 'profile' && <ProfileView p={p} first={false} />}
  </main>
    {(tab === 'day' || tab === 'nutrients') && <button className="fab" onClick={() => setAdding(true)}>+ Hinzufügen</button>}
    <nav>{([['day', 'Tagebuch'], ['nutrients', 'Nährstoffe'], ['analysis', 'Analyse'], ['profile', 'Profil']] as [Tab, string][]).map(([t, l]) => <button key={t} aria-current={tab === t ? 'page' : undefined} onClick={() => { setTab(t); scrollTo(0, 0) }}>{l}</button>)}</nav>
    {adding && <AddFood date={date} close={() => setAdding(false)} />}</>
}
