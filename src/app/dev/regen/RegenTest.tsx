'use client'

import { useState } from 'react'

const SIZE = 512
const DEFAULT_PROMPT =
  'a complete pair of trousers, full garment visible, product photograph, plain warm ivory background, soft studio light, no person'
const DEFAULT_NEGATIVE =
  'person, body, legs, hands, mannequin, text, watermark, logo, collage, extra garments'

function makeCanvas(): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const c = document.createElement('canvas')
  c.width = SIZE
  c.height = SIZE
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('no canvas context')
  return { c, ctx }
}

export default function RegenTest() {
  const [file, setFile] = useState<File | null>(null)
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT)
  const [negative, setNegative] = useState(DEFAULT_NEGATIVE)
  const [strength, setStrength] = useState(0.9)
  const [invert, setInvert] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('Choose a garment cutout (PNG with a transparent background).')
  const [inputUrl, setInputUrl] = useState<string | null>(null)
  const [maskUrl, setMaskUrl] = useState<string | null>(null)
  const [outUrl, setOutUrl] = useState<string | null>(null)

  const run = async () => {
    if (!file || busy) return
    setBusy(true)
    setOutUrl(null)
    try {
      setStatus('Preparing images...')
      const bmp = await createImageBitmap(file)
      const scale = Math.min((SIZE * 0.8) / bmp.width, (SIZE * 0.8) / bmp.height)
      const w = Math.max(1, Math.round(bmp.width * scale))
      const h = Math.max(1, Math.round(bmp.height * scale))
      const x0 = Math.round((SIZE - w) / 2)
      const y0 = Math.round((SIZE - h) / 2)

      const layer = makeCanvas()
      layer.ctx.drawImage(bmp, x0, y0, w, h)
      const alpha = layer.ctx.getImageData(0, 0, SIZE, SIZE).data

      let opaque = 0
      for (let y = y0; y < y0 + h; y++) {
        for (let x = x0; x < x0 + w; x++) {
          if (alpha[(y * SIZE + x) * 4 + 3] >= 128) opaque++
        }
      }
      if (opaque / (w * h) > 0.98) {
        throw new Error('This image has no transparent background. Use a cutout PNG saved from /dev/seg.')
      }

      const inp = makeCanvas()
      inp.ctx.fillStyle = '#F0EDE7'
      inp.ctx.fillRect(0, 0, SIZE, SIZE)
      inp.ctx.drawImage(layer.c, 0, 0)

      const msk = makeCanvas()
      const md = msk.ctx.createImageData(SIZE, SIZE)
      for (let i = 0; i < SIZE * SIZE; i++) {
        const garment = alpha[i * 4 + 3] >= 128
        const paint = invert ? garment : !garment
        const v = paint ? 255 : 0
        md.data[i * 4] = v
        md.data[i * 4 + 1] = v
        md.data[i * 4 + 2] = v
        md.data[i * 4 + 3] = 255
      }
      msk.ctx.putImageData(md, 0, 0)

      const imageUrl = inp.c.toDataURL('image/png')
      const maskDataUrl = msk.c.toDataURL('image/png')
      setInputUrl(imageUrl)
      setMaskUrl(maskDataUrl)

      setStatus('Asking Cloudflare...')
      const t0 = performance.now()
      const res = await fetch('/api/dev-regen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: imageUrl, mask: maskDataUrl, prompt, negativePrompt: negative, strength }),
      })
      const data = (await res.json().catch(() => null)) as {
        image?: unknown
        contentType?: unknown
        via?: unknown
        error?: unknown
      } | null
      const secs = ((performance.now() - t0) / 1000).toFixed(1)

      if (!res.ok || !data || typeof data.image !== 'string') {
        throw new Error(typeof data?.error === 'string' ? data.error : 'Request failed (' + res.status + ')')
      }
      const ct = typeof data.contentType === 'string' ? data.contentType : 'image/png'
      setOutUrl('data:' + ct + ';base64,' + data.image)
      setStatus('Done in ' + secs + 's (response type: ' + String(data.via) + '). Adjust the prompt or settings and run again.')
    } catch (e: unknown) {
      setStatus('Failed: ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-md bg-canvas px-5 py-6 text-ink">
      <p className="text-[10px] font-black uppercase tracking-widest text-accent">Dev only</p>
      <h1 className="mt-1 font-serif text-[30px] leading-tight">Regeneration test.</h1>
      <p className="mt-2 text-[12px] leading-relaxed text-muted">
        Sends a garment cutout to Cloudflare inpainting to see if it can redraw missing parts. Uses your free daily allowance.
      </p>

      <label className="mt-5 flex h-12 cursor-pointer items-center justify-center rounded-card border border-line bg-card text-[11px] font-black uppercase tracking-widest">
        {file ? file.name : 'Choose a cutout'}
        <input
          type="file"
          accept="image/png"
          className="hidden"
          disabled={busy}
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null)
            e.target.value = ''
          }}
        />
      </label>

      <p className="mt-4 text-[10px] font-black uppercase tracking-widest text-muted">Prompt</p>
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={3}
        className="mt-1 w-full rounded-card border border-line bg-card p-3 text-[12px]"
      />

      <p className="mt-3 text-[10px] font-black uppercase tracking-widest text-muted">Avoid</p>
      <textarea
        value={negative}
        onChange={(e) => setNegative(e.target.value)}
        rows={2}
        className="mt-1 w-full rounded-card border border-line bg-card p-3 text-[12px]"
      />

      <label className="mt-3 block text-[11px] text-muted">
        Strength {strength.toFixed(2)}
        <input
          type="range"
          min={0.3}
          max={1}
          step={0.05}
          value={strength}
          onChange={(e) => setStrength(Number(e.target.value))}
          className="mt-1 w-full"
        />
      </label>

      <label className="mt-2 flex items-center gap-2 text-[11px] text-muted">
        <input type="checkbox" checked={invert} onChange={(e) => setInvert(e.target.checked)} />
        Invert mask (try this if the garment itself gets repainted)
      </label>

      <button
        type="button"
        onClick={() => void run()}
        disabled={!file || busy}
        className="mt-4 h-12 w-full rounded-card bg-accent text-[11px] font-black uppercase tracking-widest text-white disabled:opacity-40"
      >
        {busy ? 'Working...' : 'Run regeneration'}
      </button>

      <p className="mt-3 break-words text-[12px] leading-relaxed text-muted">{status}</p>

      <div className="mt-4 grid grid-cols-2 gap-3">
        {inputUrl && (
          <div>
            <p className="mb-1 text-[10px] font-black uppercase tracking-widest text-accent">Input</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={inputUrl} alt="Input" className="w-full rounded-card border border-line" />
          </div>
        )}
        {maskUrl && (
          <div>
            <p className="mb-1 text-[10px] font-black uppercase tracking-widest text-accent">Mask (white = repaint)</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={maskUrl} alt="Mask" className="w-full rounded-card border border-line" />
          </div>
        )}
      </div>

      {outUrl && (
        <section className="mt-4">
          <p className="mb-1 text-[10px] font-black uppercase tracking-widest text-accent">Result</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={outUrl} alt="Result" className="w-full rounded-card border border-line" />
        </section>
      )}
    </main>
  )
}
