import { create, type StateCreator } from 'zustand'
import { useShallow } from 'zustand/react/shallow'

/* ============================ Types ============================ */

export type ItemStatus = 'processing' | 'ready' | 'failed' | 'wishlist'
export type ItemSource = 'scan' | 'manual' | 'gap'
export type UserEditKey = 'name' | 'price' | 'crop'

export type ColorSwatch = { hex: string; name: string; pct: number }

export type ItemAttrs = {
  colors?: ColorSwatch[]
  material?: string | null
  season?: string[]
  tags?: string[]
  user_edits?: Partial<Record<UserEditKey, boolean>>
}

// The AI's original output. Never mutated, so "Revert to AI" always works.
export type AiSnapshot = { name: string; category: string; attrs: ItemAttrs }

export type Item = {
  id: string
  clientId: string
  name: string
  category: string
  priceCents: number | null
  currency: string
  status: ItemStatus
  source: ItemSource
  imageUrl: string | null
  cutoutUrl: string | null
  attrs: ItemAttrs
  aiSnapshot: AiSnapshot | null
  version: number // server-owned; the store never bumps it
  wears: number // counted from wear_logs
  createdAt: string
}

export type ItemPatch = Partial<
  Pick<Item, 'name' | 'category' | 'priceCents' | 'status' | 'imageUrl' | 'cutoutUrl' | 'wears' | 'attrs' | 'version'>
>

export type Detection = {
  id: string
  label: string
  confidence: number
  altLabels: string[]
  category: string
  bbox: { x: number; y: number; w: number; h: number } // normalized 0..1
  colors: ColorSwatch[]
}

export type Harmony = { score: number; notes: string }

export type ScanStatus =
  | 'idle'
  | 'capturing'
  | 'compressing'
  | 'analyzing'
  | 'review'
  | 'saving'
  | 'saved'
  | 'error'

/* ============================ Helpers ============================ */

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
}

/* ============================ Closet slice ============================ */

type ClosetSlice = {
  byId: Record<string, Item>
  order: string[] // newest first
  hydrated: boolean
  setItems: (items: Item[]) => void // replace from server (keeps local in-flight items)
  addItems: (items: Item[]) => void // optimistic insert, newest first
  updateItem: (id: string, patch: ItemPatch, userEdit?: UserEditKey) => void
  revertToAi: (id: string) => void
  removeItem: (id: string) => void
}

const createClosetSlice: StateCreator<Store, [], [], ClosetSlice> = (set) => ({
  byId: {},
  order: [],
  hydrated: false,

  setItems: (items) =>
    set((s) => {
      const byId: Record<string, Item> = {}
      const order: string[] = []
      for (const it of items) {
        byId[it.id] = it
        order.push(it.id)
        // a stale server copy must not undo a save that already finished locally
        const local = s.byId[it.id]
        if (local && local.status !== 'processing' && it.status === 'processing') byId[it.id] = local
      }
      // Keep items that are still processing locally but not on the server yet.
      for (const id of s.order) {
        const local = s.byId[id]
        if (local && local.status === 'processing' && !byId[id]) {
          byId[id] = local
          order.unshift(id)
        }
      }
      return { byId, order, hydrated: true }
    }),

  addItems: (items) =>
    set((s) => {
      const byId = { ...s.byId }
      const fresh: string[] = []
      for (const it of items) {
        if (!byId[it.id]) fresh.push(it.id)
        byId[it.id] = it
      }
      return { byId, order: [...fresh, ...s.order] }
    }),

  updateItem: (id, patch, userEdit) =>
    set((s) => {
      const cur = s.byId[id]
      if (!cur) return s
      const attrs: ItemAttrs = userEdit
        ? { ...(patch.attrs ?? cur.attrs), user_edits: { ...(patch.attrs ?? cur.attrs).user_edits, [userEdit]: true } }
        : (patch.attrs ?? cur.attrs)
      return { byId: { ...s.byId, [id]: { ...cur, ...patch, attrs } } }
    }),

  revertToAi: (id) =>
    set((s) => {
      const cur = s.byId[id]
      if (!cur || !cur.aiSnapshot) return s
      const snap = cur.aiSnapshot
      return {
        byId: {
          ...s.byId,
          [id]: { ...cur, name: snap.name, category: snap.category, attrs: { ...snap.attrs, user_edits: { crop: cur.attrs.user_edits?.crop, price: cur.attrs.user_edits?.price } } },
        },
      }
    }),

  removeItem: (id) =>
    set((s) => {
      if (!s.byId[id]) return s
      const byId = { ...s.byId }
      delete byId[id]
      return { byId, order: s.order.filter((x) => x !== id) }
    }),
})

/* ============================ Scan slice ============================ */

// Legal moves only. Anything else is ignored, so the flow can never get into a broken state.
const NEXT: Record<ScanStatus, ScanStatus[]> = {
  idle: ['capturing', 'compressing'],
  capturing: ['compressing', 'idle'],
  compressing: ['analyzing', 'error', 'idle'],
  analyzing: ['review', 'error', 'idle'],
  review: ['saving', 'analyzing', 'idle'],
  saving: ['saved', 'error'],
  saved: ['idle'],
  error: ['compressing', 'analyzing', 'saving', 'idle'],
}

type ScanSlice = {
  status: ScanStatus
  clientId: string | null // idempotency key for retries
  imageUrl: string | null // local preview (blob URL)
  detections: Detection[]
  harmony: Harmony | null
  error: string | null
  failedAt: ScanStatus | null // which step to retry after an error
  begin: () => void
  go: (next: ScanStatus) => boolean
  setImage: (url: string) => void
  setResult: (detections: Detection[], harmony: Harmony | null) => void
  fail: (message: string) => void
  resetScan: () => void
}

const scanInitial = {
  status: 'idle' as ScanStatus,
  clientId: null,
  imageUrl: null,
  detections: [] as Detection[],
  harmony: null,
  error: null,
  failedAt: null,
}

const createScanSlice: StateCreator<Store, [], [], ScanSlice> = (set, get) => ({
  ...scanInitial,

  begin: () => {
    const prev = get().imageUrl
    if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev)
    set({ ...scanInitial, status: 'capturing', clientId: newId() })
  },

  go: (next) => {
    const cur = get().status
    if (!NEXT[cur].includes(next)) {
      if (process.env.NODE_ENV !== 'production') {
        console.warn('[scan] blocked illegal transition ' + cur + ' -> ' + next)
      }
      return false
    }
    set({ status: next, error: null, failedAt: next === 'error' ? cur : null })
    return true
  },

  setImage: (url) => set({ imageUrl: url }),

  setResult: (detections, harmony) => set({ detections, harmony }),

  fail: (message) => {
    const cur = get().status
    if (cur === 'idle' || cur === 'error') return
    set({ status: 'error', error: message, failedAt: cur })
  },

  resetScan: () => {
    const prev = get().imageUrl
    if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev)
    set({ ...scanInitial })
  },
})

/* ============================ Profile slice ============================ */

export type ProfileMetadata = {
  aesthetic: 'minimalist' | 'streetwear' | 'old_money' | 'avant_garde'
  wardrobe_goal: 'capsule_wardrobe' | 'cost_per_wear' | 'stop_repeating'
  shopping_budget: 'budget' | 'mid_range' | 'luxury'
}

type ProfileSlice = {
  profileMetadata: ProfileMetadata | null
  setProfileMetadata: (metadata: ProfileMetadata | null) => void
}

const createProfileSlice: StateCreator<Store, [], [], ProfileSlice> = (set) => ({
  profileMetadata: null,
  setProfileMetadata: (metadata) => set({ profileMetadata: metadata }),
})
/* ============================ Store ============================ */

type Store = ClosetSlice & ScanSlice & ProfileSlice

export const useStore = create<Store>()((...a) => ({
  ...createClosetSlice(...a),
  ...createScanSlice(...a),
  ...createProfileSlice(...a),
}))

/* ============================ Selector hooks ============================ */

// Zustand v5: a selector that builds a new array must go through useShallow,
// otherwise React re-renders forever.
export const useClosetItems = () =>
  useStore(useShallow((s) => s.order.map((id) => s.byId[id])))

export const useItem = (id: string) => useStore((s) => s.byId[id])
