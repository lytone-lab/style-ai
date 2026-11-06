"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { Drawer } from "vaul";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/errors";
import { useItem, useStore } from "@/lib/store";

const MAX_PRICE_CENTS = 99999999;

function money(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD" }).format(cents / 100);
  } catch {
    return "$" + (cents / 100).toFixed(2);
  }
}

// Update only if nobody changed the row since we last saw it (version check).
async function persist(id: string, fields: Record<string, unknown>, version: number): Promise<number> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("items")
    .update(fields)
    .eq("id", id)
    .eq("version", version)
    .select("version");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error("This item changed somewhere else. Close and reopen it.");
  return data[0].version as number;
}

function parsePrice(text: string): { ok: true; cents: number | null } | { ok: false } {
  const t = text.trim().replace(/,/g, "");
  if (t === "") return { ok: true, cents: null };
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return { ok: false };
  const cents = Math.round(parseFloat(t) * 100);
  if (!Number.isFinite(cents) || cents > MAX_PRICE_CENTS) return { ok: false };
  return { ok: true, cents };
}

export default function ItemSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const item = useItem(id);
  const updateItem = useStore((s) => s.updateItem);
  const revertToAi = useStore((s) => s.revertToAi);
  const removeItem = useStore((s) => s.removeItem);
  const addItems = useStore((s) => s.addItems);

  const [nameDraft, setNameDraft] = useState(item ? item.name : "");
  const [priceDraft, setPriceDraft] = useState(item && item.priceCents !== null ? (item.priceCents / 100).toFixed(2) : "");
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Saves run one after another so each one sees the latest version.
  const chain = useRef<Promise<void>>(Promise.resolve());
  const enqueue = (fn: () => Promise<void>) => {
    chain.current = chain.current.then(fn).catch((e) => console.error(e));
  };

  const commitName = () => {
    const cur = useStore.getState().byId[id];
    if (!cur) return;
    const next = nameDraft.trim();
    if (next === "") { setNameDraft(cur.name); return; }
    if (next === cur.name) return;
    enqueue(async () => {
      const before = useStore.getState().byId[id];
      if (!before) return;
      const attrs = { ...before.attrs, user_edits: { ...before.attrs.user_edits, name: true } };
      updateItem(id, { name: next, attrs });
      try {
        const v = await persist(id, { name: next, attrs }, before.version);
        updateItem(id, { version: v });
        setError(null);
      } catch (e: unknown) {
        updateItem(id, { name: before.name, attrs: before.attrs });
        setNameDraft(before.name);
        setError(getErrorMessage(e, "Couldn't save the name."));
      }
    });
  };

  const commitPrice = () => {
    const cur = useStore.getState().byId[id];
    if (!cur) return;
    const parsed = parsePrice(priceDraft);
    if (!parsed.ok) { setError("Enter a price like 45 or 45.50."); return; }
    if (parsed.cents === cur.priceCents) {
      setPriceDraft(cur.priceCents === null ? "" : (cur.priceCents / 100).toFixed(2));
      setError(null);
      return;
    }
    enqueue(async () => {
      const before = useStore.getState().byId[id];
      if (!before) return;
      const attrs =
        parsed.cents === null
          ? before.attrs
          : { ...before.attrs, user_edits: { ...before.attrs.user_edits, price: true } };
      updateItem(id, { priceCents: parsed.cents, attrs });
      try {
        const v = await persist(id, { price_cents: parsed.cents, attrs }, before.version);
        updateItem(id, { version: v });
        setError(null);
      } catch (e: unknown) {
        updateItem(id, { priceCents: before.priceCents, attrs: before.attrs });
        setPriceDraft(before.priceCents === null ? "" : (before.priceCents / 100).toFixed(2));
        setError(getErrorMessage(e, "Couldn't save the price."));
      }
    });
  };

  const revert = () => {
    enqueue(async () => {
      const before = useStore.getState().byId[id];
      if (!before || !before.aiSnapshot) return;
      revertToAi(id);
      const after = useStore.getState().byId[id];
      if (!after) return;
      setNameDraft(after.name);
      try {
        const v = await persist(id, { name: after.name, category: after.category, attrs: after.attrs }, before.version);
        updateItem(id, { version: v });
        setError(null);
      } catch (e: unknown) {
        updateItem(id, { name: before.name, category: before.category, attrs: before.attrs });
        setNameDraft(before.name);
        setError(getErrorMessage(e, "Couldn't revert."));
      }
    });
  };

  const del = () => {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    enqueue(async () => {
      const before = useStore.getState().byId[id];
      if (!before) return;
      removeItem(id);
      onClose();
      try {
        const supabase = createClient();
        const { error: delErr } = await supabase
          .from("items")
          .update({ deleted_at: new Date().toISOString() })
          .eq("id", id);
        if (delErr) throw delErr;
      } catch (e) {
        console.error("delete failed, restoring item", e);
        addItems([before]);
      }
    });
  };

  const wearAgain = () => {
    enqueue(async () => {
      const before = useStore.getState().byId[id];
      if (!before) return;
      updateItem(id, { wears: before.wears + 1 });
      try {
        const supabase = createClient();
        const { error: wearErr } = await supabase.from("wear_logs").insert({ item_id: id });
        if (wearErr) throw wearErr;
        setError(null);
      } catch (e: unknown) {
        updateItem(id, { wears: before.wears });
        setError(getErrorMessage(e, "Couldn't log the wear."));
      }
    });
  };

  const markBought = () => {
    enqueue(async () => {
      const before = useStore.getState().byId[id];
      if (!before) return;
      updateItem(id, { status: "ready" });
      try {
        const v = await persist(id, { status: "ready", acquired_on: new Date().toISOString().slice(0, 10) }, before.version);
        updateItem(id, { version: v });
        setError(null);
      } catch (e: unknown) {
        updateItem(id, { status: before.status });
        setError(getErrorMessage(e, "Couldn't update the item."));
      }
    });
  };

  const close = () => {
    commitName();
    if (parsePrice(priceDraft).ok) commitPrice();
    onClose();
  };

  if (!item) return null;

  const src = item.cutoutUrl || item.imageUrl || "";
  const cpw = item.priceCents && item.priceCents > 0 && item.wears > 0 ? Math.round(item.priceCents / item.wears) : null;
  const canRevert = !!item.aiSnapshot && item.name !== item.aiSnapshot.name;

  return (
    <Drawer.Root open onOpenChange={(o) => { if (!o) close(); }}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Drawer.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-md flex-col rounded-t-sheet border-t border-line bg-canvas text-ink outline-none"
        >
          <Drawer.Title className="sr-only">Edit {item.name}</Drawer.Title>
          <div className="mx-auto mt-3 h-1.5 w-10 shrink-0 rounded-full bg-line" />

          <div className="overflow-y-auto px-6 pt-4" style={{ paddingBottom: "calc(2rem + env(safe-area-inset-bottom))" }}>
            <div className="relative mb-5 aspect-[4/3] w-full overflow-hidden rounded-card border border-line bg-line">
              {src ? (
                <Image src={src} alt={item.name} fill unoptimized sizes="448px" className="object-contain p-4" />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-muted">No image</span>
                </div>
              )}
            </div>

            <label className="text-[10px] font-black uppercase tracking-widest text-muted">Name</label>
            <input
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
              maxLength={80}
              className="mb-1 mt-1 w-full rounded-card border border-line bg-card px-3 py-3 font-serif text-[24px] leading-tight text-ink outline-none focus:border-ink"
            />
            {canRevert && (
              <button onClick={revert} className="mb-3 text-[11px] font-bold uppercase tracking-widest text-accent">
                Revert to AI name
              </button>
            )}

            <label className="mt-4 block text-[10px] font-black uppercase tracking-widest text-muted">
              Price ({item.currency || "USD"})
            </label>
            <input
              value={priceDraft}
              onChange={(e) => setPriceDraft(e.target.value)}
              onBlur={commitPrice}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
              inputMode="decimal"
              placeholder="0.00"
              className="mt-1 w-full rounded-card border border-line bg-card px-3 py-3 text-[16px] font-bold text-ink outline-none focus:border-ink"
            />

            <div className="mt-4 flex items-center justify-between rounded-card border border-line bg-card px-4 py-3">
              <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                {item.wears} {item.wears === 1 ? "wear" : "wears"}
              </span>
              <span className="text-[12px] font-bold text-accent">
                {cpw !== null ? money(cpw, item.currency) + " per wear" : "Add a price to see cost per wear"}
              </span>
            </div>

            <button
              onClick={item.status === "wishlist" ? markBought : wearAgain}
              className="mt-3 h-12 w-full rounded-full bg-ink text-[12px] font-black uppercase tracking-widest text-canvas active:scale-95"
            >
              {item.status === "wishlist" ? "I bought it" : "I wore this today"}
            </button>

            {error && <p className="mt-3 text-[12px] font-bold text-accent">{error}</p>}

            <button
              onClick={del}
              className={
                "mt-6 h-12 w-full rounded-full border text-[12px] font-black uppercase tracking-widest active:scale-95 " +
                (confirmDelete ? "border-accent bg-accent text-white" : "border-line bg-card text-muted")
              }
            >
              {confirmDelete ? "Tap again to delete" : "Delete item"}
            </button>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
