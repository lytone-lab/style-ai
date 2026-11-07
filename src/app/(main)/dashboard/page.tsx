"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/errors";
import { ensureHydrated } from "@/lib/items";
import { hasPending } from "@/lib/outbox";
import { newId, useStore, type Item } from "@/lib/store";
import EmptyState from "@/components/EmptyState";

const DISMISS_KEY = "style-ai:dismissed-gaps";
const GAP_KEY = "style-ai:gap:profile-aware-v1";

type Gap = { item: string; reason: string };

type ScanRow = {
  id: string;
  image_url: string | null;
  harmony_score: number | null;
  detected_items: unknown[] | null;
  vibe: string | null;
  style_archetype: string | null;
  created_at: string;
};

type DashboardScan = Omit<ScanRow, "image_url"> & { image_url: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveImageUrl(raw: string | null | undefined, supabase: ReturnType<typeof createClient>): string {
  if (!raw) return "";
  if (raw.startsWith("http")) return raw;
  return supabase.storage.from("outfits").getPublicUrl(raw).data.publicUrl ?? "";
}

function readDismissed(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(DISMISS_KEY) || "[]");
    return Array.isArray(v) ? v.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}

function addDismissed(name: string) {
  try {
    const list = readDismissed();
    list.push(name.toLowerCase());
    localStorage.setItem(DISMISS_KEY, JSON.stringify(list.slice(-50)));
  } catch {
    /* storage unavailable */
  }
}

export default function DashboardPage() {
  const router = useRouter();
  const [scans, setScans] = useState<DashboardScan[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [online, setOnline] = useState(true);
  const [gap, setGap] = useState<Gap | null>(null);
  const [gapState, setGapState] = useState<"idle" | "saving" | "saved">("idle");
  const [gapError, setGapError] = useState<string | null>(null);
  const [gapImageState, setGapImageState] = useState<"idle" | "generating" | "ready" | "failed">("idle");

  useEffect(() => {
    const fetchScans = async () => {
      // CACHE FIX: Only fetch scans if we don't have them locally
      if (scans.length > 0) return;
      
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession(); const user = session?.user;
      if (!user) { router.push("/login"); return; }

      const { data } = await supabase
        .from("scans")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(10);

      const scanRows = (data ?? []) as unknown as ScanRow[];
      setScans(scanRows.map((scan) => ({
        ...scan,
        image_url: resolveImageUrl(scan.image_url, supabase),
      })));
      setIsLoading(false);
    };
    fetchScans();
  }, [router]);

  // Offline scan waiting?
  useEffect(() => {
    const check = () => { hasPending().then(setPending); };
    setOnline(navigator.onLine);
    check();
    const goOnline = () => { setOnline(true); check(); };
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  // Gap suggestion (cached per closet size so Groq is not called on every visit)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await ensureHydrated();
        const st = useStore.getState();
        const ready = st.order.map((id) => st.byId[id]).filter((i) => i && i.status === "ready");
        if (ready.length < 3) return;
        const key = String(ready.length);

        try {
          const c = JSON.parse(localStorage.getItem(GAP_KEY) || "null");
          if (c && c.n === key && c.item) {
            if (!cancelled && !readDismissed().includes(String(c.item).toLowerCase())) setGap({ item: c.item, reason: c.reason || "" });
            return;
          }
        } catch { /* ignore a bad cache */ }

        const res = await fetch("/api/arbitrage");
        if (!res.ok) return;
        const data = await res.json();
        if (!data?.item) return;
        try { localStorage.setItem(GAP_KEY, JSON.stringify({ n: key, item: data.item, reason: data.reason || "" })); } catch { /* ignore */ }
        if (cancelled || readDismissed().includes(String(data.item).toLowerCase())) return;
        setGap({ item: data.item, reason: data.reason || "" });
      } catch {
        /* no card is better than a broken card */
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const harmony = useMemo(() => {
    const nums = scans.map((s) => s.harmony_score).filter((n): n is number => typeof n === "number");
    return nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : null;
  }, [scans]);

  const saveToWishlist = async () => {
    if (!gap || gapState === "saving" || gapState === "saved") return;

    setGapState("saving");
    setGapError(null);
    setGapImageState("idle");

    try {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;

      if (!user) throw new Error("Please log in again.");

      const name = gap.item.charAt(0).toUpperCase() + gap.item.slice(1);

      const item: Item = {
        id: newId(),
        clientId: newId(),
        name,
        category: "",
        priceCents: null,
        currency: "USD",
        status: "wishlist",
        source: "gap",
        imageUrl: null,
        cutoutUrl: null,
        attrs: {},
        aiSnapshot: { name, category: "", attrs: {} },
        version: 1,
        wears: 0,
        createdAt: new Date().toISOString(),
      };

      const { error } = await supabase.from("items").insert({
        id: item.id,
        user_id: user.id,
        client_id: item.clientId,
        name,
        status: "wishlist",
        source: "gap",
        attrs: {},
        ai_snapshot: item.aiSnapshot,
      });

      if (error) throw new Error(error.message);

      // Save the wishlist item immediately.
      useStore.getState().addItems([item]);
      addDismissed(gap.item);
      setGapState("saved");
      setGapImageState("generating");

      // Generate the image separately so the wishlist save is not blocked.
      void (async () => {
        try {
          const response = await fetch("/api/wishlist-image", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ itemId: item.id }),
          });

          const payload = await response.json().catch(() => null) as {
            imageUrl?: unknown;
            error?: unknown;
          } | null;

          if (!response.ok) {
            const message =
              typeof payload?.error === "string"
                ? payload.error
                : "Image generation failed.";

            throw new Error(message);
          }

          if (!payload || typeof payload.imageUrl !== "string" || !payload.imageUrl) {
            throw new Error("The generated image was not returned.");
          }

          // Update Zustand immediately. Supabase already stores the image path.
          useStore.getState().updateItem(item.id, {
            imageUrl: payload.imageUrl,
          });

          setGapImageState("ready");
        } catch (imageError) {
          console.error("Wishlist image generation failed:", imageError);
          setGapImageState("failed");
        }
      })();

    } catch (e: unknown) {
      setGapError(getErrorMessage(e, "Couldn't save to your wishlist."));
      setGapState("idle");
      setGapImageState("idle");
    }
  };
  const dismissGap = () => {
    if (gap) addDismissed(gap.item);
    setGap(null);
  };

  return (
    <main className="flex flex-col h-full bg-canvas text-ink overflow-hidden relative">
      <header className="flex justify-between items-center px-6 py-6 border-b border-line shrink-0">
        <h1 className="font-serif text-[28px] tracking-tight">Style.AI</h1>
      </header>

      <div className="flex-1 overflow-y-auto px-6 py-8 pb-10">
      <Link
        href="/outfits"
        className="mb-7 flex items-center justify-between rounded-card border border-line bg-card p-5 active:scale-[0.99]"
      >
        <div>
          <p className="text-[10px] font-black uppercase tracking-widest text-accent">
            Your wardrobe, styled
          </p>
          <h3 className="mt-1 font-serif text-[23px]">Build an outfit.</h3>
          <p className="mt-1 text-[11px] text-muted">
            Discover combinations using pieces you own.
          </p>
        </div>
        <span className="text-xl text-accent" aria-hidden="true">&rarr;</span>
      </Link>
        <div className="mb-8 flex items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-accent mb-2">Your Feed</p>
            <h2 className="font-serif text-[36px] leading-[1.1]">Recent<br/>Looks.</h2>
          </div>
          {harmony !== null && (
            <div className="shrink-0 rounded-card border border-line bg-card px-4 py-3 text-right">
              <p className="text-[9px] font-black uppercase tracking-widest text-muted">Avg harmony</p>
              <p className="text-[24px] font-black leading-none">
                {harmony}
                <span className="text-[11px] font-bold text-muted">/100</span>
              </p>
            </div>
          )}
        </div>

        {pending && (
          <Link href="/scan" className="mb-6 block rounded-card border border-line bg-card p-5 active:scale-[0.99]">
            <p className="text-[10px] font-black uppercase tracking-widest text-accent">
              {online ? "Finish your scan" : "Scan waiting for connection"}
            </p>
            <p className="mt-1 text-[13px] text-muted">
              {online
                ? "Your saved photo is ready to analyze."
                : "Your photo is saved and will be analyzed when you are back online."}
            </p>
            <p className="mt-3 text-[11px] font-black uppercase tracking-widest">Open &rarr;</p>
          </Link>
        )}

        {gap && (
          <section className="mb-6 rounded-card border border-line bg-card p-5">
            <p className="text-[10px] font-black uppercase tracking-widest text-accent">A gap in your closet</p>
            <h3 className="mt-1 font-serif text-[24px] leading-tight capitalize">{gap.item}</h3>
            {gap.reason && <p className="mt-2 text-[13px] text-muted">{gap.reason}</p>}
            {gapState === "saved" ? (
              <div className="mt-4 text-[12px] font-bold">
                <p>
                  Saved to your wishlist.{" "}
                  <Link href="/closet" className="underline underline-offset-4">
                    View closet
                  </Link>
                </p>

                {gapImageState === "generating" && (
                  <p className="mt-2 text-[11px] font-medium text-muted">
                    Creating your item preview...
                  </p>
                )}

                {gapImageState === "ready" && (
                  <p className="mt-2 text-[11px] font-medium text-muted">
                    Product image added to your wishlist.
                  </p>
                )}

                {gapImageState === "failed" && (
                  <p className="mt-2 text-[11px] font-medium text-accent">
                    The item is saved, but its preview couldn&apos;t be generated.
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-4 flex gap-3">
                <button
                  onClick={dismissGap}
                  className="h-12 flex-1 rounded-full border border-line text-[12px] font-black uppercase tracking-widest text-muted active:scale-95"
                >
                  Not for me
                </button>
                <button
                  onClick={saveToWishlist}
                  disabled={gapState === "saving"}
                  className="h-12 flex-1 rounded-full bg-ink text-[12px] font-black uppercase tracking-widest text-canvas active:scale-95 disabled:opacity-50"
                >
                  {gapState === "saving" ? "Saving..." : "Save to wishlist"}
                </button>
              </div>
            )}
            {gapError && <p className="mt-3 text-[12px] font-bold text-accent">{gapError}</p>}
          </section>
        )}

        {isLoading ? (
          <div className="flex flex-col gap-6">
            {[1, 2].map((i) => (
              <div key={i} className="bg-card border border-line rounded-card overflow-hidden flex flex-col relative">
                <div className="relative aspect-[4/5] w-full bg-line overflow-hidden">
                  <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/70 to-transparent" />
                </div>
                <div className="p-5 flex flex-col gap-3">
                  <div className="h-3 w-20 bg-line rounded-full overflow-hidden relative">
                    <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/70 to-transparent" />
                  </div>
                  <div className="h-6 w-3/4 bg-line rounded-lg overflow-hidden relative">
                    <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/70 to-transparent" />
                  </div>
                  <div className="flex gap-2 mt-2">
                    <div className="h-7 w-24 bg-line rounded-full" />
                    <div className="h-7 w-20 bg-line rounded-full" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : scans.length === 0 ? (
          <EmptyState
            title="No outfit scans yet"
            body="Scan an outfit photo to get styling feedback and save its pieces to your closet."
            actionHref="/scan"
            actionLabel="Scan an outfit"
          />
        ) : (
          <div className="flex flex-col gap-6">
            {scans.map((scan) => (
              <div key={scan.id} className="bg-card border border-line rounded-card overflow-hidden flex flex-col">
                <div className="relative aspect-[4/5] w-full bg-line">
                  {scan.image_url ? (
                    <Image src={scan.image_url} alt="Scan result" fill className="object-cover opacity-95" unoptimized />
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-line to-card flex items-center justify-center">
                      <span className="text-[10px] font-black uppercase tracking-widest text-muted">Image Unavailable</span>
                    </div>
                  )}
                  <div className="absolute top-4 right-4 bg-white text-black px-3 py-1 rounded-full shadow-lg">
                    <span className="text-[12px] font-black">{scan.harmony_score}/100</span>
                  </div>
                </div>

                <div className="p-5">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-accent mb-1">{scan.vibe}</p>
                  <h3 className="font-serif text-[22px] mb-3">{scan.style_archetype}</h3>
                  <div className="flex flex-wrap gap-2">
                    {scan.detected_items?.slice(0, 3).map((item, i) => {
                      const itemName = typeof item === "string" ? item : isRecord(item) && typeof item.name === "string" ? item.name : "Unknown";
                      return (
                        <span key={i} className="text-[11px] bg-canvas text-ink px-3 py-1 rounded-full border border-line">
                          {itemName}
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}