"use client";

import Image from "next/image";
import { useEffect, useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { rowToItem, type ItemRow } from "@/lib/items";
import { getErrorMessage } from "@/lib/errors";
import { useClosetItems, useStore, type Item } from "@/lib/store";
import EmptyState from "@/components/EmptyState";
import ItemSheet from "@/components/ItemSheet";

function money(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD" }).format(cents / 100);
  } catch {
    return "$" + (cents / 100).toFixed(2);
  }
}

function Shimmer({ label }: { label?: string }) {
  return (
    <div className="absolute inset-0 overflow-hidden bg-line">
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/70 to-transparent" />
      {label && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-[9px] font-black uppercase tracking-widest text-muted">{label}</span>
        </div>
      )}
    </div>
  );
}

function SafeImage({ src, alt }: { src: string; alt: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-line to-card">
        <span className="text-[10px] font-bold uppercase tracking-widest text-muted">No Image</span>
      </div>
    );
  }
  return (
    <Image
      src={src}
      alt={alt}
      fill
      unoptimized
      sizes="(max-width: 448px) 45vw, 220px"
      className="object-contain p-2"
      onError={() => setBroken(true)}
    />
  );
}

function Tile({ item, hero = false, onOpen }: { item: Item; hero?: boolean; onOpen: (id: string) => void }) {
  const src = item.cutoutUrl || item.imageUrl || "";
  const [imageState, setImageState] = useState<"idle" | "generating" | "failed">("idle");

  const generateImage = async (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();

    if (imageState === "generating") return;

    setImageState("generating");

    try {
      const response = await fetch("/api/wishlist-image", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ itemId: item.id }),
      });

      const payload = await response.json().catch(() => null) as {
        imageUrl?: unknown;
        error?: unknown;
      } | null;

      if (!response.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Image generation failed."
        );
      }

      if (
        !payload ||
        typeof payload.imageUrl !== "string" ||
        !payload.imageUrl
      ) {
        throw new Error("No image URL was returned.");
      }

      useStore.getState().updateItem(item.id, {
        imageUrl: payload.imageUrl,
      });

      setImageState("idle");
    } catch (error) {
      console.error("Wishlist preview failed:", error);
      setImageState("failed");
    }
  };
  const hasPrice = item.priceCents !== null && item.priceCents > 0;
  const cpw = hasPrice && item.wears > 0 ? Math.round((item.priceCents as number) / item.wears) : null;
  const wearsLabel =
    item.status === "processing"
      ? "Saving"
      : item.status === "wishlist"
        ? "Wishlist"
      : item.status === "failed"
        ? "Save failed"
        : item.wears + (item.wears === 1 ? " Wear" : " Wears");

  return (
    <div
      onClick={() => { if (item.status !== "processing") onOpen(item.id); }}
      role="button"
      tabIndex={0}
      className={
        "flex flex-col bg-card border border-line rounded-card overflow-hidden " +
        (hero ? "col-span-1 row-span-2 h-full" : "col-span-1")
      }
    >
      <div className={"relative w-full bg-line " + (hero ? "flex-1 min-h-[220px]" : "aspect-square")}>
        {item.status === "processing" ? (
          <Shimmer label="Isolating" />
        ) : item.status === "failed" ? (
          <div className="absolute inset-0 flex items-center justify-center bg-line">
            <span className="text-[9px] font-black uppercase tracking-widest text-accent">Save failed</span>
          </div>
        ) : (
          <SafeImage src={src} alt={item.name} />
        )}
        {hero && item.status === "ready" && (
          <div className="absolute top-3 left-3 bg-accent text-white px-2 py-1 rounded-md">
            <span className="text-[9px] font-black uppercase tracking-wider">Latest</span>
          </div>
        )}
      </div>
      <div className={"relative z-10 flex flex-col gap-1 bg-card " + (hero ? "p-4" : "p-3")}>
        <h3 className={hero ? "text-[14px] font-bold text-ink leading-tight line-clamp-2" : "text-[12px] font-bold text-ink line-clamp-1"}>
          {item.name}
        </h3>
        <div className="mt-1 flex w-full items-center justify-between">
          <span className="text-[9px] font-black uppercase tracking-wider text-muted">{wearsLabel}</span>
          {cpw !== null ? (
            <span className="text-[10px] font-bold text-accent">
              {money(cpw, item.currency)}
              {hero ? "/wear" : ""}
            </span>
          ) : (
            <span className="text-[9px] font-bold uppercase text-muted">No price</span>
          )}
        </div>

        {item.status === "wishlist" && item.source === "gap" && (
          <button
            type="button"
            onClick={generateImage}
            disabled={imageState === "generating" || Boolean(src)}
            className="mt-3 h-10 w-full rounded-full border border-line text-[10px] font-bold uppercase tracking-widest text-accent disabled:opacity-50"
          >
            {imageState === "generating"
              ? "Generating preview..."
              : src
                ? "Preview ready"
                : imageState === "failed"
                  ? "Retry image"
                  : "Generate preview"}
          </button>
        )}
      </div>
    </div>
  );
}

export default function ClosetPage() {
  const router = useRouter();
  const items = useClosetItems();
  const hydrated = useStore((s) => s.hydrated);
  const setItems = useStore((s) => s.setItems);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // CACHE FIX: If store is already hydrated, don't refetch from Supabase
    if (useStore.getState().hydrated) {
      return;
    }
    (async () => {
      try {
        const supabase = createClient();
        const { data: { session } } = await supabase.auth.getSession(); const user = session?.user;
        if (cancelled) return;
        if (!user) { router.push("/login"); return; }
        const { data, error } = await supabase
          .from("items")
          .select("*, wear_logs(count)")
          .is("deleted_at", null)
          .order("created_at", { ascending: false });
        if (cancelled) return;
        if (error) { setLoadError(error.message); return; }
        setLoadError(null);
        const rows = (data ?? []) as unknown as ItemRow[];
        setItems(rows.map((row) => rowToItem(row, supabase)));
      } catch (e: unknown) {
        if (!cancelled) setLoadError(getErrorMessage(e, "Network error"));
      }
    })();
    return () => { cancelled = true; };
  }, [router, setItems, attempt]);

  const showSkeleton = !hydrated && items.length === 0 && !loadError;
  const showError = !hydrated && items.length === 0 && !!loadError;
  const showEmpty = hydrated && items.length === 0;
  const [hero, ...rest] = items;

  return (
    <main className="flex flex-col h-full bg-canvas text-ink overflow-hidden">
      <header className="flex justify-between items-center px-6 py-6 shrink-0 border-b border-line">
        <h1 className="font-serif text-[28px] tracking-tight">Closet.</h1>
        {items.length > 0 && (
          <span className="text-[11px] font-bold uppercase tracking-widest text-muted">
            {items.length} {items.length === 1 ? "piece" : "pieces"}
          </span>
        )}
      </header>

      {showSkeleton && (
        <div className="flex-1 px-5 py-8">
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-1 row-span-2 aspect-[3/4] bg-card border border-line rounded-card relative overflow-hidden">
              <Shimmer />
            </div>
            <div className="aspect-square bg-card border border-line rounded-card relative overflow-hidden">
              <Shimmer />
            </div>
            <div className="aspect-square bg-card border border-line rounded-card relative overflow-hidden">
              <Shimmer />
            </div>
          </div>
        </div>
      )}

      {showError && (
        <EmptyStateRetry message={loadError as string} onRetry={() => setAttempt((n) => n + 1)} />
      )}

      {showEmpty && (
        <EmptyState
          title="Your closet is empty"
          body="Scan an outfit and every piece lands here, ready to track."
          actionHref="/scan"
          actionLabel="Scan your first outfit"
        />
      )}

      {items.length > 0 && (
        <div className="flex-1 overflow-y-auto px-5 py-8 pb-10">
          <div className="grid grid-cols-2 gap-4">
            <Tile item={hero} hero onOpen={setOpenId} />
            {rest.map((it) => (
              <Tile key={it.id} item={it} onOpen={setOpenId} />
            ))}
          </div>
        </div>
      )}
    {openId && <ItemSheet id={openId} onClose={() => setOpenId(null)} />}
    </main>
  );
}

function EmptyStateRetry({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8 text-center">
      <div className="flex max-w-[280px] flex-col items-center gap-3">
        <h2 className="font-serif text-[24px] leading-tight">Couldn&apos;t load your closet</h2>
        <p className="text-[12px] text-muted break-words">{message}</p>
        <button
          onClick={onRetry}
          className="mt-2 inline-flex h-12 items-center justify-center rounded-full bg-ink px-6 text-[12px] font-black uppercase tracking-widest text-canvas active:scale-95"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
