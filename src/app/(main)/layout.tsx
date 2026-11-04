import BottomNav from '@/components/BottomNav'

export default function MainLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex h-[100dvh] w-full max-w-md flex-col bg-black text-white">
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</main>
      <BottomNav />
    </div>
  )
}
