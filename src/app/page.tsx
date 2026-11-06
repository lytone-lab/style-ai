import Link from "next/link";
import { WaitlistForm } from "@/components/waitlist-form";

export default function LandingPage() {
  return (
    <main className="min-h-[100dvh] bg-canvas text-ink">
      <div className="mx-auto flex min-h-[100dvh] max-w-6xl flex-col px-6 sm:px-8">
        <header className="flex items-center justify-between border-b border-line py-5">
          <span className="font-serif text-[24px] tracking-tight">STYLE.AI</span>
          <Link href="/login" className="text-sm font-medium text-muted hover:text-ink">
            Sign in
          </Link>
        </header>

        <section className="grid gap-12 py-14 md:grid-cols-[1.05fr_0.95fr] md:items-center md:py-20">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.12em] text-accent">
              A MORE CONSIDERED WARDROBE
            </p>

            <h1 className="mt-5 max-w-xl font-serif text-[46px] leading-[1.02] tracking-tight sm:text-[64px]">
              Get more from the clothes you already own.
            </h1>

            <p className="mt-6 max-w-lg text-[15px] leading-7 text-muted">
              Style AI helps you understand your outfits, organise the pieces
              you wear and make more intentional wardrobe decisions.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-5">
              <a href="#early-access" className="rounded-card bg-accent px-6 py-3.5 text-sm font-semibold text-white hover:opacity-90">
                Get early access
              </a>
              <a href="#how-it-works" className="text-sm font-medium text-ink underline underline-offset-4">
                How it works
              </a>
            </div>

            <p className="mt-8 text-xs leading-relaxed text-muted">
              Start with one outfit photo. Build a more useful wardrobe over time.
            </p>
          </div>

          <div className="border-y border-line py-6 md:border-l md:border-y-0 md:py-4 md:pl-9">
            <p className="mb-5 text-[11px] font-semibold tracking-[0.12em] text-muted">
              WHAT A SCAN GIVES YOU
            </p>

            <article className="border-b border-line py-5">
              <p className="text-xs text-accent">01 / OUTFIT FEEDBACK</p>
              <h2 className="mt-2 font-serif text-[23px]">Harmony with context</h2>
              <p className="mt-2 text-sm leading-6 text-muted">
                Understand how your colours and pieces work together, with a score and an explanation.
              </p>
            </article>

            <article className="border-b border-line py-5">
              <p className="text-xs text-accent">02 / GARMENT ORGANISATION</p>
              <h2 className="mt-2 font-serif text-[23px]">A closet that remembers</h2>
              <p className="mt-2 text-sm leading-6 text-muted">
                Save detected garments, correct their details and keep track of what you wear.
              </p>
            </article>

            <article className="py-5">
              <p className="text-xs text-accent">03 / WARDROBE INSIGHTS</p>
              <h2 className="mt-2 font-serif text-[23px]">Buy with more intention</h2>
              <p className="mt-2 text-sm leading-6 text-muted">
                See cost per wear, versatility and potential gaps in your existing wardrobe.
              </p>
            </article>
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-8 border-t border-line py-12 sm:py-16">
          <p className="text-[11px] font-semibold tracking-[0.12em] text-accent">
            THE PROCESS
          </p>
          <h2 className="mt-3 max-w-lg font-serif text-[32px] leading-tight sm:text-[40px]">
            From one outfit photo to a more organised closet.
          </h2>

          <div className="mt-9 grid gap-8 sm:grid-cols-3">
            <div>
              <p className="text-sm text-accent">01</p>
              <h3 className="mt-3 text-base font-semibold">Scan an outfit</h3>
              <p className="mt-2 text-sm leading-6 text-muted">
                Upload a photo and let Style AI identify visible garments and review the outfit.
              </p>
            </div>
            <div>
              <p className="text-sm text-accent">02</p>
              <h3 className="mt-3 text-base font-semibold">Review and save</h3>
              <p className="mt-2 text-sm leading-6 text-muted">
                Correct garment names and crops, then save the pieces to your digital closet.
              </p>
            </div>
            <div>
              <p className="text-sm text-accent">03</p>
              <h3 className="mt-3 text-base font-semibold">Understand your wardrobe</h3>
              <p className="mt-2 text-sm leading-6 text-muted">
                Track wears, cost per wear and versatility as your closet grows.
              </p>
            </div>
          </div>
        </section>

        <section id="early-access" className="scroll-mt-8 border-t border-line py-12 sm:py-16">
          <div className="grid gap-7 md:grid-cols-2 md:items-center">
            <div>
              <p className="text-[11px] font-semibold tracking-[0.12em] text-accent">
                EARLY ACCESS
              </p>
              <h2 className="mt-3 max-w-md font-serif text-[34px] leading-tight">
                Make your wardrobe work harder.
              </h2>
              <p className="mt-3 max-w-md text-sm leading-6 text-muted">
                Join the waitlist for updates as Style AI develops.
              </p>
            </div>
            <WaitlistForm />
          </div>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-line py-6 text-xs text-muted">
          <span className="font-serif text-base text-ink">STYLE.AI</span>
          <div className="flex gap-5">
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
          </div>
        </footer>
      </div>
    </main>
  );
}