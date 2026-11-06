import { createClient } from '@/lib/supabase/client'
import { useStore, type AiSnapshot, type Item, type ItemAttrs, type ItemSource, type ItemStatus } from '@/lib/store'

type Client = ReturnType<typeof createClient>

export type ItemRow = {
  id: string
  client_id: string
  name: string
  category: string | null
  price_cents: number | null
  currency: string | null
  status: ItemStatus
  source: ItemSource
  image_path: string | null
  cutout_path: string | null
  attrs: ItemAttrs | null
  ai_snapshot: AiSnapshot | null
  version: number | null
  created_at: string
  wear_logs?: { count: number | null }[] | null
}

// A row stuck on "processing" this long means the tab was closed mid-save.
const STALE_MS = 10 * 60 * 1000

export function rowToItem(row: ItemRow, supabase: Client): Item {
  const url = (p: string | null | undefined) =>
    p ? supabase.storage.from('outfits').getPublicUrl(p).data.publicUrl : null

  const wearsRaw = Array.isArray(row.wear_logs) ? row.wear_logs[0]?.count : 0

  let status = row.status as Item['status']
  if (status === 'processing' && Date.now() - new Date(row.created_at).getTime() > STALE_MS) status = 'failed'

  return {
    id: row.id,
    clientId: row.client_id,
    name: row.name,
    category: row.category ?? '',
    priceCents: row.price_cents ?? null,
    currency: row.currency ?? 'USD',
    status,
    source: row.source,
    imageUrl: url(row.image_path),
    cutoutUrl: url(row.cutout_path),
    attrs: row.attrs ?? {},
    aiSnapshot: row.ai_snapshot ?? null,
    version: row.version ?? 1,
    wears: Number(wearsRaw) || 0,
    createdAt: row.created_at,
  }
}

let inflight: Promise<void> | null = null

// Loads the closet once per session if nothing has loaded it yet.
export function ensureHydrated(): Promise<void> {
  if (useStore.getState().hydrated) return Promise.resolve()
  if (inflight) return inflight
  inflight = (async () => {
    const supabase = createClient()
    const { data, error } = await supabase
      .from('items')
      .select('*, wear_logs(count)')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
    if (error) throw new Error(error.message)
    const rows = (data ?? []) as unknown as ItemRow[]
    useStore.getState().setItems(rows.map((row) => rowToItem(row, supabase)))
  })().finally(() => { inflight = null })
  return inflight
}