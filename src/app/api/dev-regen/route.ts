import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'

const MODEL = '@cf/runwayml/stable-diffusion-v1-5-inpainting'
const MAX_BYTES = 2 * 1024 * 1024

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stripDataUrl(s: string): string {
  return s.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/i, '').replace(/\s/g, '')
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n))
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
    if (
      !isRecord(body) ||
      typeof body.image !== 'string' ||
      typeof body.mask !== 'string' ||
      typeof body.prompt !== 'string'
    ) {
      return NextResponse.json({ error: 'image, mask and prompt are required.' }, { status: 400 })
    }

    const prompt = body.prompt.replace(/\s+/g, ' ').trim().slice(0, 400)
    if (!prompt) return NextResponse.json({ error: 'Prompt is empty.' }, { status: 400 })
    const negative = typeof body.negativePrompt === 'string'
      ? body.negativePrompt.replace(/\s+/g, ' ').trim().slice(0, 300)
      : ''
    const rawStrength = typeof body.strength === 'number' ? body.strength : 0.9
    const strength = clamp(rawStrength, 0.1, 1)

    const imageBytes = Buffer.from(stripDataUrl(body.image), 'base64')
    const maskBytes = Buffer.from(stripDataUrl(body.mask), 'base64')
    if (!imageBytes.length || !maskBytes.length) {
      return NextResponse.json({ error: 'Image or mask is empty.' }, { status: 400 })
    }
    if (imageBytes.length > MAX_BYTES || maskBytes.length > MAX_BYTES) {
      return NextResponse.json({ error: 'Image or mask is too large.' }, { status: 413 })
    }

    const input: Record<string, unknown> = {
      prompt,
      image: Array.from(imageBytes),
      mask: Array.from(maskBytes),
      height: 512,
      width: 512,
      strength,
      num_steps: 20,
    }
    if (negative) input.negative_prompt = negative

    const endpoint = 'https://api.cloudflare.com/client/v4/accounts/' + accountId + '/ai/run/' + MODEL
    let res: Response
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + apiToken, 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(120_000),
      })
    } catch (e) {
      console.error('dev-regen request failed:', e)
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
    console.error('dev-regen failed:', e)
    return NextResponse.json({ error: 'dev-regen failed.' }, { status: 500 })
  }
}
