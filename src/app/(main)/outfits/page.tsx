"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ensureHydrated } from "@/lib/items";
import {
  useClosetItems,
  useStore,
  type Item,
} from "@/lib/store";

type Outfit = {
  title: string;
  occasion: string;
  reason: string;
  item_ids: string[];
};

type SavedOutfit = Outfit & {
  id: string;
  created_at: string;
};

function combinationKey(ids: string[]): string {
  return [...ids].sort().join("|");
}

function GarmentPreview({ item }: { item: Item }) {
  const image = item.cutoutUrl || item.imageUrl;

  return (
    <div className="min-w-0">
      <div className="relative aspect-[3/4] overflow-hidden rounded-lg bg-[#F0EDE7]">
        {image ? (
          <Image
            src={image}
            alt={item.name}
            fill
            unoptimized
            sizes="(max-width: 448px) 30vw, 120px"
            className="object-contain p-2"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center p-2 text-center">
            <span className="text-[9px] font-bold uppercase tracking-widest text-muted">
              No photo
            </span>
          </div>
        )}
      </div>

      <p className="mt-2 line-clamp-2 text-[11px] font-semibold leading-snug">
        {item.name}
      </p>
    </div>
  );
}

function LookCard({
  look,
  garments,
  missingCount,
  onSave,
  onWear,
  onDelete,
  saving,
  wearing,
  worn,
  alreadySaved,
  saved,
}: {
  look: Outfit;
  garments: Item[];
  missingCount: number;
  onSave?: () => void;
  onWear: () => void;
  onDelete?: () => void;
  saving?: boolean;
  wearing?: boolean;
  worn?: boolean;
  alreadySaved?: boolean;
  saved?: boolean;
}) {
  return (
    <article className="overflow-hidden rounded-card border border-line bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[9px] font-black uppercase tracking-widest text-accent">
            {saved ? "Saved look" : "STYLE.AI recommendation"}
          </p>
          <h3 className="mt-1 font-serif text-[23px] leading-tight">
            {look.title}
          </h3>
          <p className="mt-1 text-[11px] text-muted">
            {look.occasion || "Everyday"}
          </p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-3">
        {garments.map((item) => (
          <GarmentPreview key={item.id} item={item} />
        ))}
      </div>

      {missingCount > 0 && (
        <p className="mt-3 text-[11px] text-muted">
          {missingCount} item(s) from this saved look are no longer in your closet.
        </p>
      )}

      {look.reason && (
        <p className="mt-4 text-[12px] leading-relaxed text-muted">
          {look.reason}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onWear}
          disabled={wearing || worn || garments.length < 2}
          className="h-11 flex-1 rounded-full bg-ink px-3 text-[10px] font-black uppercase tracking-widest text-canvas disabled:opacity-40"
        >
          {wearing
            ? "Recording..."
            : worn
              ? "Wear recorded"
              : "Wear this"}
        </button>

        {onSave && (
          <button
            type="button"
            onClick={onSave}
            disabled={saving || alreadySaved || garments.length < 2}
            className="h-11 flex-1 rounded-full border border-line px-3 text-[10px] font-black uppercase tracking-widest text-ink disabled:opacity-40"
          >
            {saving
              ? "Saving..."
              : alreadySaved
                ? "Already saved"
                : "Save look"}
          </button>
        )}

        {onDelete && (
          <button
            type="button"
            onClick={onDelete}
            className="h-11 rounded-full border border-line px-4 text-[10px] font-bold uppercase tracking-widest text-muted"
          >
            Remove
          </button>
        )}
      </div>
    </article>
  );
}

export default function OutfitBuilderPage() {
  const router = useRouter();
  const items = useClosetItems();

  const [suggestions, setSuggestions] = useState<Outfit[]>([]);
  const [savedOutfits, setSavedOutfits] = useState<SavedOutfit[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedError, setSavedError] = useState<string | null>(null);

  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [wearingKey, setWearingKey] = useState<string | null>(null);
  const [wornKeys, setWornKeys] = useState<string[]>([]);

  const itemMap = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );

  const readyCount = useMemo(
    () => items.filter((item) => item.status === "ready").length,
    [items]
  );

  const generateLooks = useCallback(async () => {
    setRefreshing(true);
    setError(null);

    try {
      const response = await fetch("/api/outfit-builder", {
        method: "POST",
      });

      const payload = await response.json().catch(() => null) as {
        outfits?: unknown;
        message?: unknown;
        error?: unknown;
      } | null;

      if (!response.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Couldn't generate outfits."
        );
      }

      const results = Array.isArray(payload?.outfits)
        ? payload.outfits as Outfit[]
        : [];

      setSuggestions(results);

      if (results.length === 0 && typeof payload?.message === "string") {
        setError(payload.message);
      }
    } catch (e: unknown) {
      setError(
        e instanceof Error ? e.message : "Couldn't generate outfits."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        await ensureHydrated();

        const supabase = createClient();

        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (!user) {
          router.replace("/login");
          return;
        }

        const { data, error: savedLoadError } = await supabase
          .from("saved_outfits")
          .select("id, title, occasion, reason, item_ids, created_at")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(30);

        if (savedLoadError) throw new Error(savedLoadError.message);

        if (!cancelled) {
          setSavedOutfits((data ?? []) as SavedOutfit[]);
        }

        if (!cancelled) {
          await generateLooks();
        }
      } catch (e: unknown) {
        if (!cancelled) {
          setError(
            e instanceof Error ? e.message : "Couldn't load your outfits."
          );
          setLoading(false);
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [router, generateLooks]);

  const getGarments = (look: Outfit): Item[] =>
    look.item_ids
      .map((id) => itemMap.get(id))
      .filter((item): item is Item => !!item);

  const saveLook = async (look: Outfit) => {
    const key = combinationKey(look.item_ids);

    if (
      savingKey ||
      savedOutfits.some(
        (saved) => combinationKey(saved.item_ids) === key
      )
    ) {
      return;
    }

    setSavingKey(key);
    setSavedError(null);

    try {
      const supabase = createClient();

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) throw new Error("Please log in again.");

      const { data, error: insertError } = await supabase
        .from("saved_outfits")
        .insert({
          user_id: user.id,
          title: look.title,
          occasion: look.occasion || "Everyday",
          reason: look.reason,
          item_ids: look.item_ids,
        })
        .select("id, title, occasion, reason, item_ids, created_at")
        .single();

      if (insertError) throw new Error(insertError.message);

      setSavedOutfits((current) => [
        data as SavedOutfit,
        ...current,
      ]);
    } catch (e: unknown) {
      setSavedError(
        e instanceof Error ? e.message : "Couldn't save this look."
      );
    } finally {
      setSavingKey(null);
    }
  };

  const wearLook = async (look: Outfit, outfitId?: string) => {
    const key = combinationKey(look.item_ids);

    if (wearingKey || wornKeys.includes(key)) return;

    setWearingKey(key);

    try {
      const supabase = createClient();

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) throw new Error("Please log in again.");

      const groupId = outfitId || crypto.randomUUID();
      const wearIds = getGarments(look)
        .filter((g) => g.status === "ready")
        .map((g) => g.id);

      if (wearIds.length < 2) {
        throw new Error("Some pieces in this look are no longer in your closet.");
      }

      const { error: insertError } = await supabase
        .from("wear_logs")
        .insert(
          wearIds.map((itemId) => ({
            user_id: user.id,
            item_id: itemId,
            outfit_id: groupId,
            worn_on: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10),
          }))
        );

      if (insertError) throw new Error(insertError.message);

      // Update the local Zustand wear counters after the database succeeds.
      const store = useStore.getState();

      for (const itemId of wearIds) {
        const current = store.byId[itemId];

        if (current) {
          store.updateItem(itemId, {
            wears: current.wears + 1,
          });
        }
      }

      setWornKeys((current) => [...current, key]);
    } catch (e: unknown) {
      setSavedError(
        e instanceof Error ? e.message : "Couldn't record this outfit."
      );
    } finally {
      setWearingKey(null);
    }
  };

  const deleteSaved = async (id: string) => {
    try {
      const supabase = createClient();

      const { error: deleteError } = await supabase
        .from("saved_outfits")
        .delete()
        .eq("id", id);

      if (deleteError) throw new Error(deleteError.message);

      setSavedOutfits((current) =>
        current.filter((outfit) => outfit.id !== id)
      );
    } catch (e: unknown) {
      setSavedError(
        e instanceof Error ? e.message : "Couldn't remove this look."
      );
    }
  };

  const savedKeys = useMemo(
    () => new Set(savedOutfits.map((look) => combinationKey(look.item_ids))),
    [savedOutfits]
  );

  const renderLook = (
    look: Outfit,
    savedId?: string
  ) => {
    const garments = getGarments(look);
    const key = combinationKey(look.item_ids);
    const missingCount = look.item_ids.length - garments.length;

    return (
      <LookCard
        key={savedId || key}
        look={look}
        garments={garments}
        missingCount={missingCount}
        onWear={() => void wearLook(look, savedId)}
        wearing={wearingKey === key}
        worn={wornKeys.includes(key)}
        onSave={savedId ? undefined : () => void saveLook(look)}
        saving={savingKey === key}
        alreadySaved={savedKeys.has(key)}
        onDelete={savedId ? () => void deleteSaved(savedId) : undefined}
        saved={!!savedId}
      />
    );
  };

  return (
    <main className="min-h-full bg-canvas px-5 py-6 pb-12 text-ink">
      <header className="mb-7">
        <Link
          href="/dashboard"
          className="text-[10px] font-bold uppercase tracking-widest text-muted"
        >
          &larr; Back to dashboard
        </Link>

        <p className="mt-7 text-[10px] font-black uppercase tracking-widest text-accent">
          Your wardrobe, styled
        </p>

        <h1 className="mt-2 font-serif text-[36px] leading-tight">
          Outfit Builder.
        </h1>

        <p className="mt-2 max-w-xs text-[13px] leading-relaxed text-muted">
          Personalised combinations made from clothes you actually own.
        </p>

        <div className="mt-5 flex items-center justify-between border-y border-line py-3">
          <span className="text-[10px] font-bold uppercase tracking-widest text-muted">
            {readyCount} ready pieces
          </span>

          <button
            type="button"
            onClick={() => void generateLooks()}
            disabled={refreshing || readyCount < 2}
            className="text-[10px] font-black uppercase tracking-widest text-accent disabled:opacity-40"
          >
            {refreshing ? "Styling..." : "Generate new looks"}
          </button>
        </div>
      </header>

      {error && (
        <div className="mb-5 rounded-card border border-line bg-card p-4">
          <p className="text-[12px] leading-relaxed text-muted">{error}</p>
        </div>
      )}

      {savedError && (
        <div className="mb-5 rounded-card border border-line bg-card p-4">
          <p className="text-[12px] text-accent">{savedError}</p>
          <button
            type="button"
            onClick={() => setSavedError(null)}
            className="mt-2 text-[10px] font-bold uppercase tracking-widest text-muted"
          >
            Dismiss
          </button>
        </div>
      )}

      <section>
        <div className="mb-4">
          <p className="text-[10px] font-black uppercase tracking-widest text-accent">
            Selected for you
          </p>
          <h2 className="mt-1 font-serif text-[25px]">Your next looks.</h2>
        </div>

        {loading && (
          <div className="space-y-4">
            {[1, 2].map((index) => (
              <div
                key={index}
                className="h-64 animate-pulse rounded-card border border-line bg-card"
              />
            ))}
          </div>
        )}

        {!loading && suggestions.length > 0 && (
          <div className="space-y-4">
            {suggestions.map((look) => renderLook(look))}
          </div>
        )}

        {!loading && readyCount < 2 && (
          <p className="rounded-card border border-line bg-card p-5 text-[12px] text-muted">
            Scan and save at least two garments before building outfits.
          </p>
        )}
      </section>

      <section className="mt-10">
        <div className="mb-4">
          <p className="text-[10px] font-black uppercase tracking-widest text-accent">
            Your collection
          </p>
          <h2 className="mt-1 font-serif text-[25px]">Saved looks.</h2>
        </div>

        {savedOutfits.length === 0 ? (
          <p className="rounded-card border border-dashed border-line p-5 text-[12px] text-muted">
            Your saved outfits will appear here. Save combinations you want to wear later.
          </p>
        ) : (
          <div className="space-y-4">
            {savedOutfits.map((look) => renderLook(look, look.id))}
          </div>
        )}
      </section>
    </main>
  );
}
