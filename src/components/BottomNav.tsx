'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

type Tab = { href: string; label: string; icon: ReactNode }

const svg = {
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2.25,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}

const LEFT: Tab[] = [
  {
    href: '/dashboard',
    label: 'Home',
    icon: (
      <svg {...svg}>
        <path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1V11z" />
      </svg>
    ),
  },
  {
    href: '/closet',
    label: 'Closet',
    icon: (
      <svg {...svg}>
        <rect x="3" y="3" width="7" height="7" />
        <rect x="14" y="3" width="7" height="7" />
        <rect x="3" y="14" width="7" height="7" />
        <rect x="14" y="14" width="7" height="7" />
      </svg>
    ),
  },
]

const RIGHT: Tab[] = [
  {
    href: '/analytics',
    label: 'Analytics',
    icon: (
      <svg {...svg}>
        <path d="M4 20V10M12 20V4M20 20v-7" />
      </svg>
    ),
  },
  {
    href: '/profile',
    label: 'Profile',
    icon: (
      <svg {...svg}>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
      </svg>
    ),
  },
]

// TEMPORARY: points at the existing scan page. Becomes "/scan" in the scan phase.
const SCAN_HREF = '/analyze/outfit'

function TabLink({ tab, active }: { tab: Tab; active: boolean }) {
  return (
    <Link
      href={tab.href}
      className={`flex h-full flex-col items-center justify-center gap-1 ${
        active ? 'text-ink' : 'text-muted'
      }`}
    >
      {tab.icon}
      <span className="text-[10px] font-black uppercase tracking-wider">{tab.label}</span>
    </Link>
  )
}

export default function BottomNav() {
  const pathname = usePathname()
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + '/')

  return (
    <nav
      className="relative z-40 shrink-0 border-t border-line bg-canvas"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="grid h-16 grid-cols-5 items-center">
        {LEFT.map((t) => (
          <TabLink key={t.href} tab={t} active={isActive(t.href)} />
        ))}

        <div className="relative flex h-full items-start justify-center">
          <Link
            href={SCAN_HREF}
            aria-label="Scan an outfit"
            className="-mt-7 flex h-16 w-16 items-center justify-center rounded-full border-4 border-canvas bg-ink text-canvas shadow-[0_0_0_1px_var(--color-line)] active:scale-95"
          >
            <svg {...svg} width={30} height={30} strokeWidth={3}>
              <path d="M12 5v14M5 12h14" />
            </svg>
          </Link>
        </div>

        {RIGHT.map((t) => (
          <TabLink key={t.href} tab={t} active={isActive(t.href)} />
        ))}
      </div>
    </nav>
  )
}
