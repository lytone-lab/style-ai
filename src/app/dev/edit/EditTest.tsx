'use client'

import { useState } from 'react'

const IN_SIZE = 448
const DEFAULT_PROMPT =
  'Complete this partially cut-off garment into one full, complete garment as a clean e-commerce product photo. Keep the exact fabric, color, texture and style of the visible part. Show the whole garment laid flat, plain warm ivory background, no person, no body parts, no extra garments, no text.'

export default function EditTest() {
  const [file, setFile] = useState<File | null>(null)
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT)
  const [size, setSize] = useState<512 | 1024>(512)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('Choose a garment cutout (PNG).')
  const [inputUrl, setInputUrl] = useState<string | null>(null)
  const [outUrl, setOutUrl] = useState<string | null>(null)

  const run = async () => {
    if (!file || busy) return
    setBusy(true)
    setOutUrl(null)
    try {
      setStatus('Preparing image...')
      const bmp = await createImageBitmap(file)
      const scale = Math.min((IN_SIZE * 0.9) / bmp.width, (IN_SIZE * 0.9) / bmp.height)
      const w = Math.max(1, Math.round(bmp.width * scale))
      const h = Math.max(1, Math.round(bmp.height * scale))
      const c = document.createElement('canvas')
      c.width = IN_SIZE
      c.height = IN_SIZE
      const ctx = c.getContext('2d')
      if (!ctx) throw new Error('no canvas context')
      ctx.fillStyle = '#F0EDE7'
      ctx.fillRect(0, 0, IN_SIZE, IN_SIZE)
      ctx.drawImage(bmp, Math.round((IN_SIZE - w) / 2), Math.round((IN_SIZE - h) / 2), w, h)
      const imageUrl = c.toDataURL('image/png')
      setInputUrl(imageUrl)

      setStatus('Asking Cloudflare (FLUX.2 klein)...')
      const t0 = performance.now()
      const res = await fetch('/api/dev-edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: imageUrl, prompt, size }),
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
      setStatus('Done in ' + secs + 's (response type: ' + String(data.via) + '). Edit the prompt and run again to compare.')
    } catch (e: unknown) {
      setStatus('Failed: ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-md bg-canvas px-5 py-6 text-ink">
      <p className="text-[10px] font-black uppercase tracking-widest text-accent">Dev only</p>
      <h1 className="mt-1 font-serif text-[30px] leading-tight">Edit test.</h1>
      <p className="mt-2 text-[12px] leading-relaxed text-muted">
        Sends a cutout to FLUX.2 klein on Cloudflare and asks it to complete the garment. No mask needed.
      </p>

      <label className="mt-5 flex h-12 cursor-pointer items-center justify-center rounded-card border border-line bg-card text-[11px] font-black uppercase tracking-widest">
        {file ? file.name : 'Choose a cutout'}
        <input
          type="file"
          accept="image/png,image/jpeg"
          className="hidden"
          disabled={busy}
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null)
            e.target.value = ''
          }}
        />
      </label>

      <p className="mt-4 text-[10px] font-black uppercase tracking-widest text-muted">Instruction</p>
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={5}
        className="mt-1 w-full rounded-card border border-line bg-card p-3 text-[12px]"
      />
      <p className="mt-1 text-[11px] text-muted">Tip: replace &ldquo;garment&rdquo; with the actual word (trousers, skirt, jacket).</p>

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
        disabled={!file || busy}
        className="mt-4 h-12 w-full rounded-card bg-accent text-[11px] font-black uppercase tracking-widest text-white disabled:opacity-40"
      >
        {busy ? 'Working...' : 'Run edit'}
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
        {outUrl && (
          <div>
            <p className="mb-1 text-[10px] font-black uppercase tracking-widest text-accent">Result</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={outUrl} alt="Result" className="w-full rounded-card border border-line" />
          </div>
        )}
      </div>
    </main>
  )
}
