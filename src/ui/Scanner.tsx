import { useEffect, useRef, useState } from 'react'
import { prepareZXingModule } from 'zxing-wasm/reader'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'
import { normalizeBarcode } from '../lib/barcode'
import { brightness, confirmer, decodeFrame, decodeStill, toGray, type Reading } from '../lib/scan'

prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => path.endsWith('.wasm') ? wasmUrl : prefix + path } })

interface Detector { detect(v: HTMLVideoElement): Promise<{ rawValue: string; format: string }[]> }
/** Android/Chrome bringt einen eigenen Barcode-Leser mit, iOS nicht. Er läuft zusätzlich zum eigenen Decoder. */
async function nativeDetector(): Promise<Detector | undefined> {
  const D = (globalThis as { BarcodeDetector?: { new(o: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> } }).BarcodeDetector
  try {
    const formats = (await D?.getSupportedFormats())?.filter(f => ['ean_13', 'ean_8', 'upc_a', 'upc_e'].includes(f))
    return D && formats?.length ? new D({ formats }) : undefined
  } catch { return undefined }
}
type Caps = { torch?: boolean; zoom?: { min: number; max: number }; focusMode?: string[] }
const apply = (t: MediaStreamTrack | undefined, c: object) => t?.applyConstraints({ advanced: [c as MediaTrackConstraintSet] }).catch(() => {})

/** skip: gerade eingetragener Code. Er wird ignoriert, solange er noch im Bild ist. */
export function Scanner({ onCode, skip }: { onCode: (code: string) => void; skip?: string }) {
  const video = useRef<HTMLVideoElement>(null), cb = useRef(onCode), skipped = useRef(skip)
  const [msg, setMsg] = useState('Kamera wird gestartet …'), [manual, setManual] = useState(''), [dark, setDark] = useState(false)
  const [track, setTrack] = useState<MediaStreamTrack>(), [torch, setTorch] = useState(false), [zoom, setZoom] = useState(1)
  useEffect(() => { cb.current = onCode })

  useEffect(() => {
    let stop = false, stream: MediaStream | undefined
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })!, confirmed = confirmer()
    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('insecure')
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } })
        if (stop) return stream.getTracks().forEach(t => t.stop())
        const v = video.current!, t = stream.getVideoTracks()[0]
        v.srcObject = stream
        await v.play()
        const caps = (t.getCapabilities?.() ?? {}) as Caps
        if (caps.focusMode?.includes('continuous')) await apply(t, { focusMode: 'continuous' })
        // Viele Handykameras stellen unter 10 bis 15 cm nicht scharf. Mit Zoom passt der Code auch aus größerem Abstand.
        if (caps.zoom && caps.zoom.max >= 2) { await apply(t, { zoom: 2 }); setZoom(2) }
        setTrack(t); setMsg('Barcode in den Rahmen halten, etwa 15 bis 20 cm Abstand')
        const native = await nativeDetector()
        let turn = 0, lastTime = -1, skipSeen = performance.now()
        while (!stop) {
          if (v.videoWidth && v.currentTime !== lastTime) {
            lastTime = v.currentTime
            // Genau den sichtbaren Ausschnitt auswerten (object-fit: cover)
            const k = Math.min(v.videoWidth / v.clientWidth, v.videoHeight / v.clientHeight)
            const w = Math.round(v.clientWidth * k), h = Math.round(v.clientHeight * k)
            canvas.width = w; canvas.height = h
            ctx.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, w, h)
            const img = ctx.getImageData(0, 0, w, h), gray = toGray(img)
            if (turn % 10 === 0) setDark(brightness(gray) < 60)
            let read: Reading | undefined
            const n = (await native?.detect(v).catch(() => []))?.[0]
            if (n) { const p = normalizeBarcode(n.rawValue, n.format.replace('_', '-')); if (p.ok) read = { code: p.code, sure: true } }
            read ??= await decodeFrame(img, turn, gray)
            turn++
            if (stop) return
            const now = performance.now()
            if (read && read.code === skipped.current) skipSeen = now
            else if (read && confirmed(read)) { navigator.vibrate?.(60); return cb.current(read.code) }
            if (skipped.current && now - skipSeen > 2000) skipped.current = undefined
          }
          await new Promise(r => setTimeout(r, 15))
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
      const bmp = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas')
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
      const x = c.getContext('2d')!; x.drawImage(bmp, 0, 0, c.width, c.height)
      const code = await decodeStill(x.getImageData(0, 0, c.width, c.height))
      if (code) onCode(code); else setMsg('Kein Barcode im Bild erkannt.')
    } catch { setMsg('Das Bild konnte nicht gelesen werden.') }
  }
  const caps = track?.getCapabilities?.() as Caps | undefined
  const toggleTorch = () => { apply(track, { torch: !torch }); setTorch(!torch) }
  return <div className="stack">
    <div className="scanner"><video ref={video} playsInline muted /><div className="frame" /></div>
    <p role="status" className="muted center">{dark && !torch ? caps?.torch ? 'Es ist recht dunkel, Licht einschalten hilft.' : 'Es ist recht dunkel, bitte für mehr Licht sorgen.' : msg}</p>
    <div className="row">
      {caps?.torch && <button className={torch || !dark ? 'ghost' : ''} onClick={toggleTorch}>Licht {torch ? 'aus' : 'an'}</button>}
      {caps?.zoom && caps.zoom.max >= 2 && <button className="ghost" onClick={() => { const z = zoom === 1 ? 2 : zoom === 2 && caps.zoom!.max >= 3 ? 3 : 1; apply(track, { zoom: z }); setZoom(z) }}>Zoom {zoom}×</button>}
      <label className="btn ghost">Foto wählen<input type="file" accept="image/*" hidden onChange={e => fromFile(e.target.files?.[0])} /></label>
    </div>
    <form className="row" onSubmit={e => { e.preventDefault(); const p = normalizeBarcode(manual); if (p.ok) onCode(p.code); else setMsg(p.reason) }}>
      <input inputMode="numeric" aria-label="Barcode-Ziffern" placeholder="Ziffern unter dem Barcode" value={manual} onChange={e => setManual(e.target.value)} />
      <button>Suchen</button>
    </form>
  </div>
}
