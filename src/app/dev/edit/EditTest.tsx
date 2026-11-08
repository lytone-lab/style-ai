'use client'

import { useState } from 'react'

const MAX_SIDE = 448
const DEFAULT_PROMPT =
  'Image 0 is the original photo of a person wearing an outfit. [CUTOUT_LINE]Create a clean e-commerce flat-lay product photo of the complete [GARMENT] worn in image 0. Keep exactly the same color, fabric, pattern, cut and details as in image 0. Where the garment was hidden or cut off, complete it logically from the visible parts. Plain warm ivory background, no person, no body parts, no other garments, no text.'

async function prepare(file: File, onIvory: boolean): Promise<string> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  const w = Math.max(1, Math.round(bmp.width * scale))
  const h = Math.max(1, Math.round(bmp.height * scale))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('no canvas context')
  if (onIvory) {
    ctx.fillStyle = '#F0EDE7'
    ctx.fillRect(0, 0, w, h)
  }
  ctx.drawImage(bmp, 0, 0, w, h)
  return c.toDataURL('image/png')
}

export default function EditTest() {
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [cutoutFile, setCutoutFile] = useState<File | null>(null)
  const [garment, setGarment] = useState('')
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT)
  const [size, setSize] = useState<512 | 1024>(512)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('Choose the original photo and type the garment word.')
  const [photoUrl, setPhotoUrl] = useState<string | null>(null)
  const [cutoutUrl, setCutoutUrl] = useState<string | null>(null)
  const [outUrl, setOutUrl] = useState<string | null>(null)
  const [used, setUsed] = useState('')

  const run = async () => {
    if (!photoFile || busy) return
    const word = garment.trim()
    if (!word) {
      setStatus('Type the garment word first (for example: trousers, skirt, t-shirt).')
      return
    }
    setBusy(true)
    setOutUrl(null)
    try {
      setStatus('Preparing images...')
      const photoData = await prepare(photoFile, false)
      setPhotoUrl(photoData)
      const images = [photoData]
      let cutoutLine = ''
      if (cutoutFile) {
        const cutoutData = await prepare(cutoutFile, true)
        setCutoutUrl(cutoutData)
        images.push(cutoutData)
        cutoutLine = 'Image 1 shows only the visible part of the ' + word + ', already cut out. '
      } else {
        setCutoutUrl(null)
      }
      const finalPrompt = prompt.split('[CUTOUT_LINE]').join(cutoutLine).split('[GARMENT]').join(word)
      setUsed(finalPrompt)

      setStatus('Asking Cloudflare (FLUX.2 klein)...')
      const t0 = performance.now()
      const res = await fetch('/api/dev-edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images, prompt: finalPrompt, size }),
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
      setStatus('Done in ' + secs + 's with ' + images.length + ' image(s). Change something and run again to compare.')
    } catch (e: unknown) {
      setStatus('Failed: ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setBusy(false)
    }
  }

  const picker = (label: string, file: File | null, set: (f: File | null) => void) => (
    <label className="mt-3 flex h-11 cursor-pointer items-center justify-center rounded-card border border-line bg-card px-3 text-center text-[10px] font-black uppercase tracking-widest">
      {file ? label + ': ' + file.name : label}
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        disabled={busy}
        onChange={(e) => {
          set(e.target.files?.[0] ?? null)
          e.target.value = ''
        }}
      />
    </label>
  )

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-md bg-canvas px-5 py-6 text-ink">
      <p className="text-[10px] font-black uppercase tracking-widest text-accent">Dev only</p>
      <h1 className="mt-1 font-serif text-[30px] leading-tight">Edit test.</h1>
      <p className="mt-2 text-[12px] leading-relaxed text-muted">
        Gives the model the full original photo (and optionally the cutout) so it knows what the garment really looks like.
      </p>

      {picker('Original photo (required)', photoFile, setPhotoFile)}
      {picker('Cutout (optional)', cutoutFile, setCutoutFile)}

      <p className="mt-4 text-[10px] font-black uppercase tracking-widest text-muted">Garment word</p>
      <input
        value={garment}
        onChange={(e) => setGarment(e.target.value)}
        placeholder="trousers, skirt, t-shirt..."
        className="mt-1 h-11 w-full rounded-card border border-line bg-card px-3 text-[13px]"
      />

      <p className="mt-4 text-[10px] font-black uppercase tracking-widest text-muted">Instruction template</p>
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={6}
        className="mt-1 w-full rounded-card border border-line bg-card p-3 text-[12px]"
      />

      <label className="mt-3 block text-[11px] text-muted">
        Output size
        <select
          value={size}
          onChange={(e) => setSize(e.target.value === '1024' ? 1024 : 512)}
          className="ml-2 rounded-card border border-line bg-card px-2 py-1"
        >
          <option value={512}>512 (cheaper)</option>
          <option value={1024}>1024 (sharper)</option>
        </select>
      </label>

      <button
        type="button"
        onClick={() => void run()}
        disabled={!photoFile || busy}
        className="mt-4 h-12 w-full rounded-card bg-accent text-[11px] font-black uppercase tracking-widest text-white disabled:opacity-40"
      >
        {busy ? 'Working...' : 'Run edit'}
      </button>

      <p className="mt-3 break-words text-[12px] leading-relaxed text-muted">{status}</p>

      <div className="mt-4 grid grid-cols-2 gap-3">
        {photoUrl && (
          <div>
            <p className="mb-1 text-[10px] font-black uppercase tracking-widest text-accent">Photo (image 0)</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photoUrl} alt="Photo" className="w-full rounded-card border border-line" />
          </div>
        )}
        {cutoutUrl && (
          <div>
            <p className="mb-1 text-[10px] font-black uppercase tracking-widest text-accent">Cutout (image 1)</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cutoutUrl} alt="Cutout" className="w-full rounded-card border border-line" />
          </div>
        )}
      </div>

      {outUrl && (
        <section className="mt-4">
          <p className="mb-1 text-[10px] font-black uppercase tracking-widest text-accent">Result</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={outUrl} alt="Result" className="w-full rounded-card border border-line" />
          <p className="mt-2 break-words text-[10px] leading-relaxed text-muted">Prompt sent: {used}</p>
        </section>
      )}
    </main>
  )
}
