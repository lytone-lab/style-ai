import { createClient } from '@/lib/supabase/client'
import { useStore, newId, type Item } from '@/lib/store'
import { downscaleToJpeg } from '@/lib/image'
import { ensureHydrated } from '@/lib/items'
import { dominantColor } from '@/lib/color'
import type { ScanPiece } from '@/lib/pieces'

export type CropBox = { x: number; y: number; w: number; h: number }
export type Point = { x: number; y: number }

export type SaveOutfitInput = {
  file: File
  harmony: number
  vibe: string
  styleArchetype: string
  items: { name: string; cropBox: CropBox | null; lasso?: Point[] | null; piece?: ScanPiece | null }[]
  crop: (file: File, box: CropBox, lasso?: Point[]) => Promise<Blob>
}

const DEFAULT_BOX: CropBox = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }
const BUCKET = 'outfits'

// Synchronous part: the items exist in the store (as shimmer cards) before this returns.
let busy = false

function norm(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim()
}

// Garments already in the closet get a wear logged instead of a duplicate item.
async function splitKnown(input: SaveOutfitInput, outfitId: string): Promise<SaveOutfitInput> {
  try { await ensureHydrated() } catch (e) { console.warn('closet not loaded, skipping match', e) }
  const state = useStore.getState()
  const known = new Map<string, Item>()
  for (const id of state.order) {
    const it = state.byId[id]
    if (it && it.status === 'ready' && !known.has(norm(it.name))) known.set(norm(it.name), it)
  }
  const used = new Set<string>()
  const fresh: SaveOutfitInput['items'] = []
  const worn: Item[] = []
  for (const it of input.items) {
    const hit = known.get(norm(it.name))
    if (hit && !used.has(hit.id)) { used.add(hit.id); worn.push(hit) } else fresh.push(it)
  }
  if (worn.length > 0) void logWears(worn, outfitId)
  return { ...input, items: fresh }
}

async function logWears(items: Item[], outfitId: string) {
  try {
    const supabase = createClient()
    const { error } = await supabase.from('wear_logs').insert(items.map((it) => ({ item_id: it.id, outfit_id: outfitId })))
    if (error) throw error
    for (const it of items) {
      const cur = useStore.getState().byId[it.id]
      if (cur) useStore.getState().updateItem(it.id, { wears: cur.wears + 1 })
    }
  } catch (e) {
    console.warn('wear log failed', e)
  }
}

export async function saveOutfit(original: SaveOutfitInput): Promise<void> {
  if (busy || original.items.length === 0) return
  busy = true
  try {
    const outfitId = newId()
    saveInner(await splitKnown(original, outfitId), outfitId)
  } finally {
    busy = false
  }
}

function saveInner(input: SaveOutfitInput, outfitId: string): void {
  if (input.items.length === 0) return
  const now = new Date().toISOString()
  const rows: Item[] = input.items.map((it) => ({
    id: newId(),
    clientId: newId(),
    name: it.name,
    category: '',
    priceCents: null,
    currency: 'USD',
    status: 'processing',
    source: 'scan',
    imageUrl: null,
    cutoutUrl: null,
    attrs: ({ user_edits: { crop: it.cropBox !== null }, ...(it.piece ? { piece: it.piece } : {}) } as Item['attrs']),
    aiSnapshot: { name: it.name, category: '', attrs: {} },
    version: 1,
    wears: 0,
    createdAt: now,
  }))
  useStore.getState().addItems(rows)
  void run(input, rows, outfitId)
}

async function run(input: SaveOutfitInput, rows: Item[], outfitId: string) {
  const supabase = createClient()
  const store = useStore.getState()

  const failPending = () => {
    for (const r of rows) {
      const cur = useStore.getState().byId[r.id]
      if (cur && cur.status === 'processing') store.updateItem(r.id, { status: 'failed' })
    }
  }

  try {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { failPending(); return }

    // 1. Persist the rows right away as "processing"
    const { error: insErr } = await supabase.from('items').insert(
      rows.map((r) => ({
        id: r.id,
        user_id: user.id,
        client_id: r.clientId,
        name: r.name,
        status: 'processing',
        source: 'scan',
        attrs: r.attrs,
        ai_snapshot: r.aiSnapshot,
      }))
    )
    if (insErr) { console.error('items insert failed', insErr); failPending(); return }

    // 2. Original photo + scan row (feeds the dashboard). Items continue even if this fails.
    let photoPath: string | null = null
    let scanId: string | null = null
    try {
      const photo = await downscaleToJpeg(input.file, 1024)
      photoPath = user.id + '/scan-' + rows[0].clientId + '.jpg'
      const up = await supabase.storage.from(BUCKET).upload(photoPath, photo, { contentType: 'image/jpeg', upsert: true })
      if (up.error) throw up.error
      const photoUrl = supabase.storage.from(BUCKET).getPublicUrl(photoPath).data.publicUrl
      const { data: scan, error: scanErr } = await supabase
        .from('scans')
        .insert({
          user_id: user.id,
          image_url: photoUrl,
          harmony_score: input.harmony,
          detected_items: rows.map((r) => ({ name: r.name })),
          vibe: input.vibe,
          style_archetype: input.styleArchetype,
        })
        .select('id')
        .single()
      if (scanErr) throw scanErr
      scanId = scan.id
    } catch (e) {
      console.warn('scan photo/row failed (items continue)', e)
    }

    // 3. Cutouts, one at a time (the WASM model is heavy)
    let mod: typeof import('@imgly/background-removal') | null = null
    try {
      mod = await import('@imgly/background-removal')
    } catch (e) {
      console.warn('background removal unavailable', e)
    }

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      const src = input.items[i]
      try {
        const cropped = await input.crop(input.file, src.cropBox ?? DEFAULT_BOX, src.lasso ?? undefined)
        const small = await downscaleToJpeg(cropped, 1024)
        let out: Blob = small
        let ext = 'jpg'
        if (mod) {
          try {
            out = await mod.removeBackground(small)
            ext = 'png'
          } catch (e) {
            console.warn('background removal failed', e)
          }
        }
        let finalAttrs = row.attrs
        if (ext === 'png') {
          const dom = await dominantColor(out)
          if (dom) finalAttrs = { ...row.attrs, colors: [{ hex: dom.hex, name: dom.name, pct: 1 }] }
        }
        const path = user.id + '/' + row.id + '.' + ext
        const up = await supabase.storage.from(BUCKET).upload(path, out, {
          contentType: ext === 'png' ? 'image/png' : 'image/jpeg',
          upsert: true,
        })
        if (up.error) throw up.error
        const url = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl

        const { error: updErr } = await supabase
          .from('items')
          .update({ status: 'ready', cutout_path: path, image_path: photoPath, scan_id: scanId, attrs: finalAttrs })
          .eq('id', row.id)
        if (updErr) throw updErr

        // Scanning an outfit counts as wearing it
        const { error: wearErr } = await supabase.from('wear_logs').insert({ user_id: user.id, item_id: row.id, outfit_id: outfitId })
        if (wearErr) console.warn('wear log failed', wearErr)

        store.updateItem(row.id, { status: 'ready', cutoutUrl: url, wears: wearErr ? 0 : 1, attrs: finalAttrs })
      } catch (e) {
        console.error('item save failed', e)
        await supabase.from('items').update({ status: 'failed' }).eq('id', row.id)
        store.updateItem(row.id, { status: 'failed' })
      }
    }
  } catch (e) {
    console.error('saveOutfit failed', e)
    failPending()
  }
}
