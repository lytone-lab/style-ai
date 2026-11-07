"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ensureHydrated } from "@/lib/items";
import { clearPending } from "@/lib/outbox";
import { getErrorMessage } from "@/lib/errors";
import { useStore } from "@/lib/store";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-4">
      <span className="text-[10px] font-black uppercase tracking-widest text-muted">{label}</span>
      <span className="truncate text-[13px] font-bold">{value}</span>
    </div>
  );
}

function LinkRow({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="flex items-center justify-between px-5 py-4 active:bg-line">
      <span className="text-[13px] font-bold">{label}</span>
      <span className="text-muted">&rarr;</span>
    </Link>
  );
}

export default function ProfilePage() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [since, setSince] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pieces = useStore((s) => s.order.filter((id) => s.byId[id]?.status !== "wishlist").length);
  const hydrated = useStore((s) => s.hydrated);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession(); const user = session?.user;
      if (cancelled) return;
      if (!user) { router.push("/login"); return; }
      setEmail(user.email ?? null);
      setSince(user.created_at ? new Date(user.created_at).toLocaleDateString("en-US", { month: "long", year: "numeric" }) : null);
      try { await ensureHydrated(); } catch { /* piece count just stays hidden */ }
    })();
    return () => { cancelled = true; };
  }, [router]);

  const signOut = async () => {
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: outErr } = await supabase.auth.signOut();
      if (outErr) throw outErr;
      await clearPending();
      useStore.setState({ byId: {}, order: [], hydrated: false });
      useStore.getState().resetScan();
      router.push("/login");
      router.refresh();
    } catch (e: unknown) {
      setError(getErrorMessage(e, "Couldn't sign out. Check your connection and try again."));
      setBusy(false);
    }
  };

  return (
    <main className="flex h-full flex-col bg-canvas text-ink">
      <header className="shrink-0 border-b border-line px-6 py-6">
        <h1 className="font-serif text-[28px] tracking-tight">Profile.</h1>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-6 pb-10">
        <section className="divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
          <Row label="Email" value={email ?? "..."} />
          {since && <Row label="Member since" value={since} />}
          {hydrated && <Row label="Pieces in closet" value={String(pieces)} />}
        </section>

        <section className="divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
          <LinkRow href="/privacy" label="Privacy policy" />
          <LinkRow href="/terms" label="Terms of service" />
        </section>

        {error && <p className="text-[12px] font-bold text-accent">{error}</p>}

        <button
          onClick={signOut}
          disabled={busy}
          className="h-12 w-full rounded-full bg-ink text-[12px] font-black uppercase tracking-widest text-canvas active:scale-95 disabled:opacity-50"
        >
          {busy ? "Signing out..." : "Sign out"}
        </button>

        <p className="pt-2 text-center text-[10px] font-bold uppercase tracking-widest text-muted">Style.AI</p>
      </div>
    </main>
  );
}
