import Link from "next/link";
import { WaitlistForm } from "@/components/waitlist-form";

export default function LandingPage() {
  return (
    <main className="relative flex flex-col h-[100dvh] bg-canvas text-ink overflow-hidden selection:bg-ink selection:text-canvas">
      <header className="flex justify-between items-center px-6 py-6 shrink-0 z-10">
        <span className="text-[22px] font-black tracking-tighter">STYLE.AI</span>
        <Link href="/dashboard" className="text-[11px] font-bold uppercase tracking-widest text-muted hover:text-ink transition-colors p-2 -mr-2">
          Dashboard
        </Link>
      </header>

      <div className="flex-1 flex flex-col px-6 pt-4 pb-4 overflow-y-auto z-10">
        <h1 className="text-[50px] font-black leading-[0.95] tracking-tighter mb-4 mt-4">
          Your <br /> personal <br /> AI stylist.
        </h1>
        <p className="text-[15px] text-muted font-medium max-w-[280px] leading-relaxed mb-10">
          Snap a photo to instantly analyze your outfit&apos;s harmony, silhouette, and color profile.
        </p>

        <div className="flex flex-col gap-3 mb-auto">
          <Link href="/analyze/color" className="bg-card border border-line rounded-[2rem] p-6 flex items-center justify-between active:scale-[0.98] transition-transform">
            <p className="text-[17px] font-bold text-ink">Color Profile</p>
            <div className="flex gap-1.5">
              <div className="w-6 h-6 rounded-full bg-[#8B4513]"></div>
              <div className="w-6 h-6 rounded-full bg-[#556B2F]"></div>
              <div className="w-6 h-6 rounded-full bg-[#D2691E]"></div>
              <div className="w-6 h-6 rounded-full bg-[#2F4F4F]"></div>
            </div>
          </Link>

          <Link href="/scan" className="bg-card border border-line rounded-[2rem] p-6 block active:scale-[0.98] transition-transform">
            <div className="flex justify-between items-end mb-4">
              <p className="text-[17px] font-bold text-ink">Outfit Harmony</p>
              <span className="text-[32px] font-black text-accent leading-none tracking-tighter">92<span className="text-[16px] text-muted">%</span></span>
            </div>
            <div className="w-full h-2 bg-line rounded-full overflow-hidden">
              <div className="h-full bg-accent w-[92%] rounded-full"></div>
            </div>
          </Link>

          <Link href="/dashboard/try-on" className="bg-card border border-line rounded-[2rem] p-6 flex items-center justify-between active:scale-[0.98] transition-transform">
            <p className="text-[17px] font-bold text-ink">Virtual Studio</p>
            <span className="text-[10px] font-bold uppercase tracking-widest text-muted border border-line px-3 py-1.5 rounded-full">Preview</span>
          </Link>
        </div>
      </div>

      <div className="px-6 pb-12 pt-4 shrink-0 z-10 bg-gradient-to-t from-black via-black to-transparent">
        <Link href="/scan" className="w-full flex items-center justify-center bg-ink text-canvas h-[76px] rounded-full active:scale-[0.96] transition-transform shadow-[0_0_20px_rgba(255,255,255,0.1)]">
          <span className="text-[18px] font-black uppercase tracking-[0.1em]">Scan Outfit</span>
        </Link>
      </div>
    </main>
  );
}
