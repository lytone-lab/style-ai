'use client'

import { useRef, useState } from 'react'

type OrtTensorLike = { data: ArrayLike<number>; dims: readonly number[] }
type OrtSession = {
  inputNames: readonly string[]
  outputNames: readonly string[]
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensorLike>>
}
type OrtGlobal = {
  env: { wasm: { wasmPaths: string; numThreads: number } }
  InferenceSession: { create(path: string, opts?: { executionProviders?: string[] }): Promise<OrtSession> }
  Tensor: new (type: string, data: Float32Array, dims: number[]) => unknown
}
type Cutout = { name: string; url: string; pct: number }

const MODEL_URL = '/models/segformer_b2_clothes_q.onnx'
const LABELS = ['Background', 'Hat', 'Hair', 'Sunglasses', 'Upper-clothes', 'Skirt', 'Pants', 'Dress', 'Belt', 'Left-shoe', 'Right-shoe', 'Face', 'Left-leg', 'Right-leg', 'Left-arm', 'Right-arm', 'Bag', 'Scarf']
const MEAN = [0.485, 0.456, 0.406]
const STD = [0.229, 0.224, 0.225]
const SIZE = 512
const MAX_SIDE = 768
const GARMENTS: { name: string; ids: number[] }[] = [
  { name: 'Hat', ids: [1] },
  { name: 'Upper-clothes', ids: [4] },
  { name: 'Skirt', ids: [5] },
  { name: 'Pants', ids: [6] },
  { name: 'Dress', ids: [7] },
  { name: 'Belt', ids: [8] },
  { name: 'Shoes', ids: [9, 10] },
  { name: 'Bag', ids: [16] },
  { name: 'Scarf', ids: [17] },
]
const PALETTE: [number, number, number][] = [
  [0, 0, 0], [255, 99, 71], [139, 69, 19], [255, 215, 0], [30, 144, 255], [255, 105, 180],
  [50, 205, 50], [148, 0, 211], [255, 140, 0], [0, 206, 209], [0, 139, 139], [255, 182, 193],
  [210, 180, 140], [222, 184, 135], [240, 200, 160], [245, 210, 175], [128, 128, 0], [220, 20, 60],
]

function loadOrt(): Promise<OrtGlobal> {
  const w = window as unknown as { ort?: OrtGlobal }
  if (w.ort) return Promise.resolve(w.ort)
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = '/ort/ort.wasm.min.js'
    s.onload = () => (w.ort ? resolve(w.ort) : reject(new Error('ort global missing after script load')))
    s.onerror = () => reject(new Error('could not load /ort/ort.wasm.min.js'))
    document.head.appendChild(s)
  })
}

const PERSON_IDS = [2, 11, 12, 13, 14, 15]

function personShare(labels: Uint8Array): number {
  let n = 0
  for (let i = 0; i < labels.length; i++) if (PERSON_IDS.includes(labels[i])) n++
  return n / labels.length
}

// Majority vote in a (2r+1) square: smooths ragged edges and fills pinholes.
function modeFilter(labels: Uint8Array, W: number, H: number, r: number): Uint8Array {
  const out = new Uint8Array(labels.length)
  const counts = new Int32Array(18)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      counts.fill(0)
      const y0 = Math.max(0, y - r)
      const y1 = Math.min(H - 1, y + r)
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(W - 1, x + r)
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) counts[labels[yy * W + xx]]++
      }
      let best = labels[y * W + x]
      let bc = counts[best]
      for (let c = 0; c < 18; c++) {
        if (counts[c] > bc) { bc = counts[c]; best = c }
      }
      out[y * W + x] = best
    }
  }
  return out
}

// Per garment group: keep the biggest piece and any piece at least 20% of its size.
function keepMainParts(labels: Uint8Array, W: number, H: number): number {
  let removed = 0
  const seen = new Uint8Array(W * H)
  const queue = new Int32Array(W * H)
  for (const g of GARMENTS) {
    const inGroup = (i: number) => g.ids.includes(labels[i])
    const comps: number[][] = []
    seen.fill(0)
    for (let s = 0; s < W * H; s++) {
      if (seen[s] || !inGroup(s)) continue
      let head = 0
      let tail = 0
      queue[tail++] = s
      seen[s] = 1
      const px: number[] = []
      while (head < tail) {
        const i = queue[head++]
        px.push(i)
        const x = i % W
        if (x > 0 && !seen[i - 1] && inGroup(i - 1)) { seen[i - 1] = 1; queue[tail++] = i - 1 }
        if (x < W - 1 && !seen[i + 1] && inGroup(i + 1)) { seen[i + 1] = 1; queue[tail++] = i + 1 }
        if (i >= W && !seen[i - W] && inGroup(i - W)) { seen[i - W] = 1; queue[tail++] = i - W }
        if (i < W * H - W && !seen[i + W] && inGroup(i + W)) { seen[i + W] = 1; queue[tail++] = i + W }
      }
      comps.push(px)
    }
    if (comps.length === 0) continue
    const biggest = Math.max(...comps.map((c) => c.length))
    for (const c of comps) {
      if (c.length < biggest * 0.2) {
        for (const i of c) labels[i] = 0
        removed += c.length
      }
    }
  }
  return removed
}

export default function SegTest() {
  const sessionRef = useRef<OrtSession | null>(null)
  const [status, setStatus] = useState('Pick a photo to run the model.')
  const [busy, setBusy] = useState(false)
  const [stats, setStats] = useState('')
  const [overlay, setOverlay] = useState<string | null>(null)
  const [cutouts, setCutouts] = useState<Cutout[]>([])
  const [found, setFound] = useState<string[]>([])
  const [clean, setClean] = useState(true)
  const [note, setNote] = useState('')

  const onFile = async (file: File | undefined) => {
    if (!file || busy) return
    setBusy(true)
    setOverlay(null)
    setCutouts([])
    setFound([])
    setStats('')
    setNote('')
    try {
      setStatus('Loading runtime...')
      const ort = await loadOrt()
      ort.env.wasm.wasmPaths = '/ort/'
      ort.env.wasm.numThreads = 1

      let loadMs = 0
      if (!sessionRef.current) {
        setStatus('Loading model (27 MB)...')
        const t0 = performance.now()
        sessionRef.current = await ort.InferenceSession.create(MODEL_URL, { executionProviders: ['wasm'] })
        loadMs = performance.now() - t0
      }
      const session = sessionRef.current
      if (!session) throw new Error('model session missing')

      setStatus('Running model...')
      await new Promise((r) => setTimeout(r, 30))

      const bmp = await createImageBitmap(file)
      const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
      const W = Math.max(1, Math.round(bmp.width * scale))
      const H = Math.max(1, Math.round(bmp.height * scale))

      const src = document.createElement('canvas')
      src.width = W
      src.height = H
      const sctx = src.getContext('2d')
      if (!sctx) throw new Error('no canvas context')
      sctx.drawImage(bmp, 0, 0, W, H)

      const inC = document.createElement('canvas')
      inC.width = SIZE
      inC.height = SIZE
      const ictx = inC.getContext('2d')
      if (!ictx) throw new Error('no canvas context')
      ictx.drawImage(bmp, 0, 0, SIZE, SIZE)
      const px = ictx.getImageData(0, 0, SIZE, SIZE).data
      const plane = SIZE * SIZE
      const input = new Float32Array(3 * plane)
      for (let i = 0; i < plane; i++) {
        for (let c = 0; c < 3; c++) input[c * plane + i] = (px[i * 4 + c] / 255 - MEAN[c]) / STD[c]
      }

      const t1 = performance.now()
      const tensor = new ort.Tensor('float32', input, [1, 3, SIZE, SIZE])
      const out = await session.run({ [session.inputNames[0]]: tensor })
      const inferMs = performance.now() - t1

      const logits = out[session.outputNames[0]]
      const C = Number(logits.dims[1])
      const LH = Number(logits.dims[2])
      const LW = Number(logits.dims[3])
      const data = logits.data

      const labels = new Uint8Array(W * H)
      for (let y = 0; y < H; y++) {
        const fy = Math.min(LH - 1, Math.max(0, ((y + 0.5) * LH) / H - 0.5))
        const y0 = Math.floor(fy)
        const y1 = Math.min(LH - 1, y0 + 1)
        const wy = fy - y0
        for (let x = 0; x < W; x++) {
          const fx = Math.min(LW - 1, Math.max(0, ((x + 0.5) * LW) / W - 0.5))
          const x0 = Math.floor(fx)
          const x1 = Math.min(LW - 1, x0 + 1)
          const wx = fx - x0
          let best = -Infinity
          let bi = 0
          for (let c = 0; c < C; c++) {
            const b = c * LH * LW
            const v =
              (data[b + y0 * LW + x0] * (1 - wx) + data[b + y0 * LW + x1] * wx) * (1 - wy) +
              (data[b + y1 * LW + x0] * (1 - wx) + data[b + y1 * LW + x1] * wx) * wy
            if (v > best) { best = v; bi = c }
          }
          labels[y * W + x] = bi
        }
      }

      const person = personShare(labels)
      let removedPx = 0
      if (clean) {
        labels.set(modeFilter(labels, W, H, 2))
        removedPx = keepMainParts(labels, W, H)
      }
      const notes: string[] = []
      if (person < 0.005) notes.push('No person detected: this looks like a flat-lay or product photo. The model was trained on worn clothes, so its garment names are unreliable here.')
      if (clean) notes.push('Mask cleanup on: removed ' + removedPx + ' stray pixels.')
      setNote(notes.join(' '))

      // class map on top of the photo
      const mapC = document.createElement('canvas')
      mapC.width = W
      mapC.height = H
      const mctx = mapC.getContext('2d')
      if (!mctx) throw new Error('no canvas context')
      mctx.drawImage(src, 0, 0)
      const mapData = mctx.getImageData(0, 0, W, H)
      for (let i = 0; i < W * H; i++) {
        const l = labels[i]
        if (l === 0) continue
        const [r, g, b] = PALETTE[l] ?? [255, 255, 255]
        mapData.data[i * 4] = mapData.data[i * 4] * 0.4 + r * 0.6
        mapData.data[i * 4 + 1] = mapData.data[i * 4 + 1] * 0.4 + g * 0.6
        mapData.data[i * 4 + 2] = mapData.data[i * 4 + 2] * 0.4 + b * 0.6
      }
      mctx.putImageData(mapData, 0, 0)
      setOverlay(mapC.toDataURL('image/jpeg', 0.85))

      // class share summary
      const counts = new Array<number>(LABELS.length).fill(0)
      for (let i = 0; i < W * H; i++) counts[labels[i]]++
      setFound(
        counts
          .map((n, id) => ({ id, pct: (n / (W * H)) * 100 }))
          .filter((e) => e.pct >= 0.5)
          .sort((a, b) => b.pct - a.pct)
          .map((e) => LABELS[e.id] + ' ' + e.pct.toFixed(1) + '%')
      )

      // one cutout per garment: only that garment's pixels survive
      const srcData = sctx.getImageData(0, 0, W, H)
      const made: Cutout[] = []
      for (const g of GARMENTS) {
        let n = 0
        let minX = W, minY = H, maxX = -1, maxY = -1
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            if (g.ids.includes(labels[y * W + x])) {
              n++
              if (x < minX) minX = x
              if (x > maxX) maxX = x
              if (y < minY) minY = y
              if (y > maxY) maxY = y
            }
          }
        }
        if (n < W * H * 0.003) continue
        const cw = maxX - minX + 1
        const ch = maxY - minY + 1
        const cc = document.createElement('canvas')
        cc.width = cw
        cc.height = ch
        const cctx = cc.getContext('2d')
        if (!cctx) continue
        const img = cctx.createImageData(cw, ch)
        for (let y = 0; y < ch; y++) {
          for (let x = 0; x < cw; x++) {
            const si = ((y + minY) * W + (x + minX)) * 4
            const di = (y * cw + x) * 4
            if (g.ids.includes(labels[(y + minY) * W + (x + minX)])) {
              img.data[di] = srcData.data[si]
              img.data[di + 1] = srcData.data[si + 1]
              img.data[di + 2] = srcData.data[si + 2]
              img.data[di + 3] = 255
            }
          }
        }
        cctx.putImageData(img, 0, 0)
        made.push({ name: g.name, url: cc.toDataURL('image/png'), pct: (n / (W * H)) * 100 })
      }
      setCutouts(made)

      setStats(
        'image ' + W + 'x' + H + ' | model load ' + (loadMs / 1000).toFixed(1) + 's' +
          (loadMs === 0 ? ' (cached)' : '') + ' | inference ' + (inferMs / 1000).toFixed(1) + 's' +
          ' | input "' + session.inputNames[0] + '" output "' + session.outputNames[0] + '" dims ' + logits.dims.join('x')
      )
      setStatus('Done. Pick another photo to compare.')
    } catch (e: unknown) {
      setStatus('Failed: ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-md bg-canvas px-5 py-6 text-ink">
      <p className="text-[10px] font-black uppercase tracking-widest text-accent">Dev only</p>
      <h1 className="mt-1 font-serif text-[30px] leading-tight">Segmentation test.</h1>
      <p className="mt-2 text-[12px] leading-relaxed text-muted">
        Runs the clothes-parsing model in your browser and cuts out each garment on its own.
      </p>

      <label className="mt-5 flex h-12 cursor-pointer items-center justify-center rounded-card bg-accent text-[11px] font-black uppercase tracking-widest text-white">
        {busy ? 'Working...' : 'Choose a photo'}
        <input
          type="file"
          accept="image/*"
          className="hidden"
          disabled={busy}
          onChange={(e) => {
            void onFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </label>

      <label className="mt-3 flex items-center gap-2 text-[11px] text-muted">
        <input type="checkbox" checked={clean} disabled={busy} onChange={(e) => setClean(e.target.checked)} />
        Clean masks (smooth edges, drop stray fragments)
      </label>

      <p className="mt-3 text-[12px] text-muted">{status}</p>
      {stats && <p className="mt-1 break-words text-[10px] text-muted">{stats}</p>}
      {note && <p className="mt-1 text-[11px] leading-relaxed text-accent">{note}</p>}

      {overlay && (
        <section className="mt-5">
          <p className="mb-2 text-[10px] font-black uppercase tracking-widest text-accent">Class map</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={overlay} alt="Class map" className="w-full rounded-card border border-line" />
          {found.length > 0 && <p className="mt-2 text-[11px] leading-relaxed text-muted">{found.join(' · ')}</p>}
        </section>
      )}

      {cutouts.length > 0 && (
        <section className="mt-6">
          <p className="mb-2 text-[10px] font-black uppercase tracking-widest text-accent">Garments found</p>
          <div className="grid grid-cols-2 gap-3">
            {cutouts.map((c) => (
              <div key={c.name} className="rounded-card border border-line bg-card p-2">
                <div className="flex aspect-square items-center justify-center rounded-lg bg-[#F0EDE7]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={c.url} alt={c.name} className="max-h-full max-w-full object-contain" />
                </div>
                <p className="mt-2 text-[11px] font-semibold">{c.name}</p>
                <p className="text-[10px] text-muted">{c.pct.toFixed(1)}% of image</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  )
}
