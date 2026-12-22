import { useEffect, useRef, useState } from 'react'
import { prepareZXingModule, readBarcodes, type ReaderOptions } from 'zxing-wasm/reader'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'
import { normalizeBarcode } from '../lib/barcode'

prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => path.endsWith('.wasm') ? wasmUrl : prefix + path } })
const OPTS: ReaderOptions = { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'ITF'], tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 1 }

export function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null), cb = useRef(onCode)
  const [msg, setMsg] = useState('Kamera wird gestartet …'), [manual, setManual] = useState('')
  const [track, setTrack] = useState<MediaStreamTrack>(), [torch, setTorch] = useState(false)
  useEffect(() => { cb.current = onCode })

  useEffect(() => {
    let stop = false, stream: MediaStream | undefined, last = ''
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('insecure')
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } })
        if (stop) return stream.getTracks().forEach(t => t.stop())
        const v = video.current!
        v.srcObject = stream
        await v.play()
        setTrack(stream.getVideoTracks()[0]); setMsg('Barcode in den Rahmen halten')
        while (!stop) {
          if (v.videoWidth) {
            // Nur den mittleren Streifen auswerten: schneller und trifft den Code im Rahmen
            const w = v.videoWidth, h = Math.round(v.videoHeight * 0.6)
            canvas.width = w; canvas.height = h
            ctx.drawImage(v, 0, (v.videoHeight - h) / 2, w, h, 0, 0, w, h)
            const [r] = await readBarcodes(ctx.getImageData(0, 0, w, h), OPTS)
            if (stop) return
            if (r?.isValid) {
              const p = normalizeBarcode(r.text, r.format)
              // Zwei gleiche Lesungen in Folge verlangen, das verhindert Fehllesungen
              if (!p.ok) setMsg(p.reason)
              else if (p.code === last) { navigator.vibrate?.(60); return cb.current(p.code) }
              else last = p.code
            }
          }
          await new Promise(r => setTimeout(r, 80))
        }
      } catch (e) {
        const n = (e as Error).name
        setMsg(n === 'NotAllowedError' ? 'Kamerazugriff wurde abgelehnt. Bitte in den Browser-Einstellungen erlauben oder Ziffern eingeben.'
          : (e as Error).message === 'insecure' ? 'Die Kamera funktioniert nur über HTTPS oder localhost.'
          : n === 'NotFoundError' ? 'Keine Kamera gefunden. Foto wählen oder Ziffern eingeben.' : `Scanner-Fehler: ${(e as Error).message}`)
      }
    })()
    return () => { stop = true; stream?.getTracks().forEach(t => t.stop()) }
  }, [])

  async function fromFile(f?: File) {
    if (!f) return
    try {
      const [r] = await readBarcodes(f, OPTS)
      if (!r?.isValid) return setMsg('Kein Barcode im Bild erkannt.')
      const p = normalizeBarcode(r.text, r.format)
      if (p.ok) onCode(p.code); else setMsg(p.reason)
    } catch { setMsg('Das Bild konnte nicht gelesen werden.') }
  }
  const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined
  return <div className="stack">
    <div className="scanner"><video ref={video} playsInline muted /><div className="frame" /></div>
    <p role="status" className="muted center">{msg}</p>
    <div className="row">
      {caps?.torch && <button className="ghost" onClick={() => { track!.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch) }}>Licht {torch ? 'aus' : 'an'}</button>}
      <label className="btn ghost">Foto wählen<input type="file" accept="image/*" hidden onChange={e => fromFile(e.target.files?.[0])} /></label>
    </div>
    <form className="row" onSubmit={e => { e.preventDefault(); const p = normalizeBarcode(manual); if (p.ok) onCode(p.code); else setMsg(p.reason) }}>
      <input inputMode="numeric" aria-label="Barcode-Ziffern" placeholder="Ziffern unter dem Barcode" value={manual} onChange={e => setManual(e.target.value)} />
      <button>Suchen</button>
    </form>
  </div>
}
