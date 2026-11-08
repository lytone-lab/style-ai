import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'

const MODEL = '@cf/black-forest-labs/flux-2-klein-4b'
const MAX_BYTES = 2 * 1024 * 1024

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stripDataUrl(s: string): string {
  return s.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/i, '').replace(/\s/g, '')
}

function providerMessage(payload: unknown, raw: string): string {
  if (isRecord(payload) && Array.isArray(payload.errors)) {
    const msgs = payload.errors.map((e) => {
      if (!isRecord(e)) return String(e)
      const code = e.code ? String(e.code) + ': ' : ''
      return code + (typeof e.message === 'string' ? e.message : 'unknown error')
    })
    if (msgs.length) return msgs.join('; ').slice(0, 400)
  }
  return raw.slice(0, 300)
}

export async function POST(request: Request) {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  }

  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Please log in again.' }, { status: 401 })

    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim()
    const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim()
    if (!accountId || !apiToken) {
      return NextResponse.json({ error: 'Cloudflare is not configured.' }, { status: 503 })
    }

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
    }
    if (!isRecord(body) || typeof body.prompt !== 'string') {
      return NextResponse.json({ error: 'prompt and images are required.' }, { status: 400 })
    }
    const rawImages: string[] = Array.isArray(body.images)
      ? body.images.filter((x): x is string => typeof x === 'string')
      : typeof body.image === 'string'
        ? [body.image]
        : []
    if (rawImages.length < 1 || rawImages.length > 2) {
      return NextResponse.json({ error: 'Send 1 or 2 images.' }, { status: 400 })
    }

    const prompt = body.prompt.replace(/\s+/g, ' ').trim().slice(0, 600)
    if (!prompt) return NextResponse.json({ error: 'Prompt is empty.' }, { status: 400 })
    const size = body.size === 1024 ? 1024 : 512

    const files: Buffer[] = []
    for (const raw of rawImages) {
      const buf = Buffer.from(stripDataUrl(raw), 'base64')
      if (!buf.length) return NextResponse.json({ error: 'An image is empty.' }, { status: 400 })
      if (buf.length > MAX_BYTES) return NextResponse.json({ error: 'An image is too large.' }, { status: 413 })
      files.push(buf)
    }

    const form = new FormData()
    form.append('prompt', prompt)
    files.forEach((buf, i) => {
      form.append('input_image_' + i, new Blob([new Uint8Array(buf)], { type: 'image/png' }), 'input' + i + '.png')
    })
    form.append('width', String(size))
    form.append('height', String(size))

    const endpoint = 'https://api.cloudflare.com/client/v4/accounts/' + accountId + '/ai/run/' + MODEL
    let res: Response
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + apiToken },
        body: form,
        signal: AbortSignal.timeout(120_000),
      })
    } catch (e) {
      console.error('dev-edit request failed:', e)
      return NextResponse.json({ error: 'Could not reach Cloudflare.' }, { status: 502 })
    }

    const contentType = res.headers.get('content-type') ?? ''
    if (res.ok && contentType.startsWith('image/')) {
      const buf = Buffer.from(await res.arrayBuffer())
      return NextResponse.json({ image: buf.toString('base64'), contentType, via: 'binary' })
    }

    const text = await res.text()
    let payload: unknown = null
    try {
      payload = JSON.parse(text)
    } catch {
      payload = null
    }

    if (!res.ok || (isRecord(payload) && payload.success === false)) {
      return NextResponse.json(
        { error: 'Cloudflare ' + res.status + ': ' + providerMessage(payload, text) },
        { status: 502 }
      )
    }

    const result = isRecord(payload) && isRecord(payload.result) ? payload.result : payload
    const encoded = isRecord(result) && typeof result.image === 'string' ? result.image : null
    if (!encoded) {
      return NextResponse.json(
        { error: 'Cloudflare answered but no image was found. Content-Type: ' + contentType + ' | ' + text.slice(0, 200) },
        { status: 502 }
      )
    }
    return NextResponse.json({ image: stripDataUrl(encoded), contentType: 'image/png', via: 'json' })
  } catch (e) {
    console.error('dev-edit failed:', e)
    return NextResponse.json({ error: 'dev-edit failed.' }, { status: 500 })
  }
}
