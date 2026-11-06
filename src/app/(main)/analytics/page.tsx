"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, LabelList, ResponsiveContainer, XAxis } from "recharts";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/errors";
import { ensureHydrated } from "@/lib/items";
import { useClosetItems, useStore } from "@/lib/store";
import EmptyState from "@/components/EmptyState";

const INK = "#121212";
const MUTED = "#8A857B";
const WEEKS = 8;

function money(cents: number, currency = "USD"): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
  } catch {
    return "$" + (cents / 100).toFixed(2);
  }
}

function weekStart(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay() + 6) % 7; // Monday = 0
  x.setDate(x.getDate() - dow);
  return x;
}

function parseDay(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-card border border-line bg-card p-5">
      <p className="mb-3 text-[10px] font-black uppercase tracking-widest text-muted">{title}</p>
      {children}
    </section>
  );
}

function Locked({ title, note }: { title: string; note: string }) {
  return (
    <section className="rounded-card border border-dashed border-line p-5">
      <p className="text-[10px] font-black uppercase tracking-widest text-muted">{title}</p>
      <p className="mt-2 text-[13px] text-muted">{note}</p>
    </section>
  );
}

export default function AnalyticsPage() {
  const items = useClosetItems();
  const hydrated = useStore((s) => s.hydrated);
  const [logs, setLogs] = useState<{ worn_on: string; item_id: string; outfit_id: string | null }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await ensureHydrated();
        const supabase = createClient();
        const since = new Date();
        since.setDate(since.getDate() - 7 * WEEKS);
        const { data, error: err } = await supabase
          .from("wear_logs")
          .select("worn_on, item_id, outfit_id")
          .order("worn_on", { ascending: false }).limit(5000);
        if (cancelled) return;
        if (err) throw new Error(err.message);
        setLogs((data ?? []) as { worn_on: string; item_id: string; outfit_id: string | null }[]);
      } catch (e: unknown) {
        if (!cancelled) setError(getErrorMessage(e, "Couldn't load analytics."));
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const m = useMemo(() => {
    const ready = items.filter((i) => i.status === "ready");
    const priced = ready.filter((i) => i.priceCents !== null && i.priceCents > 0);
    const value = priced.reduce((sum, i) => sum + (i.priceCents as number), 0);
    const totalWears = ready.reduce((sum, i) => sum + i.wears, 0);
    const ranked = priced
      .filter((i) => i.wears > 0)
      .map((i) => ({ item: i, cpw: Math.round((i.priceCents as number) / i.wears) }))
      .sort((a, b) => a.cpw - b.cpw)
      .slice(0, 5);
    const maxCpw = ranked.reduce((mx, r) => Math.max(mx, r.cpw), 1);
    const mostWorn = [...ready].filter((i) => i.wears > 0).sort((a, b) => b.wears - a.wears).slice(0, 3);

    const thisWeek = weekStart(new Date());
    const buckets = Array.from({ length: WEEKS }, (_, k) => {
      const d = new Date(thisWeek);
      d.setDate(d.getDate() - 7 * (WEEKS - 1 - k));
      return { start: d, label: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }), wears: 0 };
    });
    for (const lg of logs ?? []) {
      const s = lg.worn_on;
      const ws = weekStart(parseDay(s)).getTime();
      const b = buckets.find((x) => x.start.getTime() === ws);
      if (b) b.wears += 1;
    }
    // versatility: distinct outfits per piece
    const outfitsByItem = new Map<string, Set<string>>();
    const allOutfits = new Set<string>();
    for (const lg of logs ?? []) {
      if (!lg.outfit_id) continue;
      allOutfits.add(lg.outfit_id);
      const set = outfitsByItem.get(lg.item_id) ?? new Set<string>();
      set.add(lg.outfit_id);
      outfitsByItem.set(lg.item_id, set);
    }
    const versatile = ready
      .map((i) => ({ item: i, outfits: outfitsByItem.get(i.id)?.size ?? 0 }))
      .filter((x) => x.outfits > 0)
      .sort((a, b) => b.outfits - a.outfits);
    const flexible = ready.filter((i) => (outfitsByItem.get(i.id)?.size ?? 0) >= 3).length;
    const versatility = ready.length > 0 ? Math.round((flexible / ready.length) * 100) : 0;
    const outfitCount = allOutfits.size;

    // colors, weighted by wears
    const colorMap = new Map<string, { name: string; hex: string; wears: number }>();
    let colored = 0;
    for (const i of ready) {
      const c = i.attrs.colors?.[0];
      if (!c) continue;
      colored += 1;
      const cur = colorMap.get(c.name) ?? { name: c.name, hex: c.hex, wears: 0 };
      cur.wears += Math.max(i.wears, 1);
      colorMap.set(c.name, cur);
    }
    const colors = [...colorMap.values()].sort((a, b) => b.wears - a.wears).slice(0, 6);
    const colorTotal = colors.reduce((s, c) => s + c.wears, 0);
    return { versatile, versatility, outfitCount, colors, colorTotal, colored, ready, priced, value, totalWears, ranked, maxCpw, mostWorn, weekly: buckets.map((b) => ({ label: b.label, wears: b.wears })) };
  }, [items, logs]);

  const loading = !hydrated && items.length === 0 && !error;

  return (
    <main className="flex h-full flex-col bg-canvas text-ink">
      <header className="shrink-0 border-b border-line px-6 py-6">
        <h1 className="font-serif text-[28px] tracking-tight">Analytics.</h1>
      </header>

      {loading && <div className="flex-1 p-6 text-[12px] font-bold uppercase tracking-widest text-muted">Loading...</div>}

      {error && items.length === 0 && (
        <div className="flex-1 p-6 text-[13px] text-muted">Couldn&apos;t load analytics: {error}</div>
      )}

      {hydrated && m.ready.length === 0 && (
        <EmptyState
          title="Nothing to analyze yet"
          body="Save a few outfits and your wardrobe numbers show up here."
          actionHref="/scan"
          actionLabel="Scan an outfit"
        />
      )}

      {m.ready.length > 0 && (
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-6 pb-10">
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-3 rounded-card border border-line bg-card p-5">
              <p className="text-[10px] font-black uppercase tracking-widest text-muted">Wardrobe value</p>
              <p className="mt-1 font-serif text-[40px] leading-none">{money(m.value)}</p>
              <p className="mt-2 text-[11px] font-bold text-muted">
                {m.priced.length} of {m.ready.length} pieces priced
              </p>
            </div>
            <div className="rounded-card border border-line bg-card p-4">
              <p className="text-[9px] font-black uppercase tracking-widest text-muted">Pieces</p>
              <p className="mt-1 text-[24px] font-black">{m.ready.length}</p>
            </div>
            <div className="rounded-card border border-line bg-card p-4">
              <p className="text-[9px] font-black uppercase tracking-widest text-muted">Wears</p>
              <p className="mt-1 text-[24px] font-black">{m.totalWears}</p>
            </div>
            <div className="rounded-card border border-line bg-card p-4">
              <p className="text-[9px] font-black uppercase tracking-widest text-muted">Avg / piece</p>
              <p className="mt-1 text-[24px] font-black">{(m.totalWears / m.ready.length).toFixed(1)}</p>
            </div>
          </div>

          <Card title="Best cost per wear">
            {m.ranked.length === 0 ? (
              <p className="text-[13px] text-muted">
                {m.priced.length === 0
                  ? "Add prices in the item sheet to see what each piece really costs per wear."
                  : "Log a wear on a priced piece to see its cost per wear."}
              </p>
            ) : (
              <ul className="space-y-3">
                {m.ranked.map(({ item, cpw }) => (
                  <li key={item.id}>
                    <div className="mb-1 flex items-baseline justify-between gap-3">
                      <span className="truncate text-[13px] font-bold">{item.name}</span>
                      <span className="shrink-0 text-[12px] font-black text-accent">{money(cpw, item.currency)}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
                      <div className="h-full rounded-full bg-ink" style={{ width: Math.max(6, Math.round((cpw / m.maxCpw) * 100)) + "%" }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {m.priced.length > 0 && m.priced.length < m.ready.length && (
              <p className="mt-4 text-[11px] text-muted">{m.ready.length - m.priced.length} pieces have no price yet.</p>
            )}
          </Card>

          <Card title={"Wears per week (last " + WEEKS + " weeks)"}>
            <div className="h-[170px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={m.weekly} margin={{ top: 16, right: 4, left: 4, bottom: 0 }}>
                  <XAxis dataKey="label" tick={{ fontSize: 9, fill: MUTED }} tickLine={false} axisLine={false} interval={0} />
                  <Bar dataKey="wears" fill={INK} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                    <LabelList dataKey="wears" position="top" fontSize={10} fill={INK} formatter={(v) => (Number(v) > 0 ? String(v) : "")} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          {m.mostWorn.length > 0 && (
            <Card title="Most worn">
              <ul className="grid grid-cols-3 gap-3">
                {m.mostWorn.map((item) => (
                  <li key={item.id}>
                    <div className="relative aspect-square w-full overflow-hidden rounded-card border border-line bg-line">
                      {(item.cutoutUrl || item.imageUrl) && (
                        <Image src={(item.cutoutUrl || item.imageUrl) as string} alt={item.name} fill unoptimized sizes="120px" className="object-contain p-1" />
                      )}
                    </div>
                    <p className="mt-1 truncate text-[11px] font-bold">{item.name}</p>
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted">
                      {item.wears} {item.wears === 1 ? "wear" : "wears"}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {m.outfitCount >= 3 ? (
            <Card title="Versatility index">
              <div className="flex items-baseline gap-2">
                <span className="font-serif text-[40px] leading-none">{m.versatility}</span>
                <span className="text-[12px] font-bold text-muted">/ 100</span>
              </div>
              <p className="mt-2 text-[11px] text-muted">Share of your pieces worn in 3 or more different outfits.</p>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-line">
                <div className="h-full rounded-full bg-ink" style={{ width: Math.max(2, m.versatility) + "%" }} />
              </div>
              <ul className="mt-4 space-y-2">
                {m.versatile.slice(0, 3).map(({ item, outfits }) => (
                  <li key={item.id} className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-[13px] font-bold">{item.name}</span>
                    <span className="shrink-0 text-[11px] font-black uppercase tracking-wider text-muted">
                      {outfits} {outfits === 1 ? "outfit" : "outfits"}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : (
            <Locked
              title="Versatility index"
              note={"Scan " + (3 - m.outfitCount) + " more " + (3 - m.outfitCount === 1 ? "outfit" : "outfits") + " to unlock. Each piece is scored by how many different outfits it appears in."}
            />
          )}
          {m.colors.length > 0 ? (
            <Card title="Most worn colors">
              <ul className="space-y-3">
                {m.colors.map((c) => (
                  <li key={c.name}>
                    <div className="mb-1 flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2 text-[13px] font-bold capitalize">
                        <span className="inline-block h-4 w-4 rounded-full border border-line" style={{ backgroundColor: c.hex }} />
                        {c.name}
                      </span>
                      <span className="text-[11px] font-black text-muted">{Math.round((c.wears / m.colorTotal) * 100)}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
                      <div
                        className="h-full rounded-full border border-line"
                        style={{ width: Math.max(4, Math.round((c.wears / m.colorTotal) * 100)) + "%", backgroundColor: c.hex }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
              {m.colored < m.ready.length && (
                <p className="mt-4 text-[11px] text-muted">
                  Colors are detected from new scans. {m.ready.length - m.colored} older pieces have none yet.
                </p>
              )}
            </Card>
          ) : (
            <Locked title="Most worn colors" note="Colors are detected from new scans. Save an outfit to see them here." />
          )}
        </div>
      )}
    </main>
  );
}
