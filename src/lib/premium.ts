import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

// Dev-only switch: set NEXT_PUBLIC_DEV_PREMIUM=1 in .env.local to test premium UI.
// Ignored in production builds.
const DEV_OVERRIDE =
  process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_DEV_PREMIUM === '1'

export function planIsPremium(plan: string | null | undefined): boolean {
  return plan === 'premium'
}

// UI gate only. Real enforcement must happen server-side when the paywall ships.
export function usePremium(): { premium: boolean; loading: boolean } {
  const [state, setState] = useState({ premium: DEV_OVERRIDE, loading: !DEV_OVERRIDE })

  useEffect(() => {
    if (DEV_OVERRIDE) return
    let cancelled = false

    async function load() {
      try {
        const supabase = createClient()
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) {
          if (!cancelled) setState({ premium: false, loading: false })
          return
        }
        const { data } = await supabase
          .from('user_plans')
          .select('plan')
          .eq('user_id', user.id)
          .maybeSingle()
        if (!cancelled) setState({ premium: planIsPremium(data?.plan), loading: false })
      } catch {
        if (!cancelled) setState({ premium: false, loading: false })
      }
    }

    void load()
    return () => { cancelled = true }
  }, [])

  return state
}
