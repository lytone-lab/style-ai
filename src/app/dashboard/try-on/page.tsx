/* eslint-disable @next/next/no-img-element */
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

import { GARMENTS } from "@/lib/tryon/catalogue";
import type { Garment, TryOnPhase, TryOnResult } from "@/lib/tryon/types";



export default function VirtualStudioPage() {
  const [phase, setPhase] = useState<TryOnPhase>("idle");

  const [selfie, setSelfie] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [garment, setGarment] = useState<Garment | null>(null);
  const [result, setResult] = useState<TryOnResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Canvas interaction state
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    return () => { if (previewUrl) URL.revokeObjectURL(previewUrl); };
  }, [previewUrl]);



  const onPickSelfie = useCallback((file: File | null) => {
    if (!file) return;
    setSelfie(file);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    setOffset({ x: 0, y: 0 });
    setZoom(1);
    setResult(null);
    setError(null);
    setPhase("ready");
  }, []);

  const generate = async () => {
    if (!selfie || !garment) return;
    setPhase("generating");
    setError(null);
    setResult(null);

    try {
      const body = new FormData();
      body.append("selfie", selfie);
      body.append("garmentId", garment.id);

      const res = await fetch("/api/try-on", { method: "POST", body });
      const data = await res.json();
      


      if (!res.ok) throw new Error(data.error || "Failed");

      setResult(data);
      setPhase("result");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setPhase("error");
    }
  };

  if (phase === "generating") {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-canvas p-6 text-ink">
        <div className="flex max-w-xs flex-col items-center gap-5 text-center">
          <span aria-hidden="true" className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent" />
          <h2 className="font-serif text-[26px]">Checking preview status</h2>
          <p className="text-sm leading-relaxed text-muted">
            Checking whether a rendered try-on is available.
          </p>
        </div>
      </main>
    );
  }
  const isReady = Boolean(previewUrl && garment);

  // ================= MAIN PAGE =================
  return (
    <main className="flex flex-col h-[100dvh] bg-canvas text-ink overflow-hidden">
      
      {/* Header */}
      <header className="flex items-center justify-between px-6 py-5 shrink-0 border-b border-line z-10 bg-canvas">
        <Link href="/" className="text-sm font-medium text-muted">
          ← Back
        </Link>
        <span className="font-serif text-base">Virtual Studio</span>
        <div className="w-10"></div>
      </header>

      <div className="flex-1 flex flex-col px-6 py-6 overflow-y-auto">
        <h1 className="font-serif text-[34px] leading-tight mb-3">
          Garment colour preview
        </h1>
        <div className="mb-6 border-l-2 border-accent bg-card px-4 py-3">
          <p className="text-sm font-semibold text-ink">Preview only</p>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            No garment is fitted to your photo. The selected item is shown as a colour reference only; no AI image is generated.
          </p>
        </div>
        
        {/* Canvas Area */}
        <div
          onPointerDown={(e) => { 
            if (!previewUrl) return; 
            e.currentTarget.setPointerCapture(e.pointerId); 
            dragRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }; 
          }}
          onPointerMove={(e) => { if (!dragRef.current) return; setOffset({ x: dragRef.current.ox + (e.clientX - dragRef.current.x), y: dragRef.current.oy + (e.clientY - dragRef.current.y) }); }}
          onPointerUp={() => { dragRef.current = null; }}
          className="relative aspect-[3/4] w-full overflow-hidden rounded-card border border-line bg-card touch-none mb-6 shrink-0 flex items-center justify-center"
        >
          {previewUrl ? (
            <>
              <img
                src={previewUrl} alt="Portrait" draggable={false}
                className="absolute left-1/2 top-1/2 max-h-none origin-center object-cover w-full h-full"
                style={{ transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px)) scale(${zoom})` }}
              />

            </>
          ) : (
            <label className="absolute inset-0 z-50 flex cursor-pointer flex-col items-center justify-center bg-card">
              <input type="file" accept="image/jpeg,image/png,image/webp" className="absolute inset-0 h-full w-full opacity-0 cursor-pointer" onChange={(e) => onPickSelfie(e.target.files?.[0] ?? null)} />
              <span className="text-sm font-medium text-muted mb-2">Choose a portrait photo</span>
            </label>
          )}
        </div>

        {/* Controls */}
        {previewUrl && (
          <div className="flex items-center gap-4 mb-6">
            <span className="text-xs font-medium text-muted">Zoom</span>
            <input type="range" min={1} max={2.2} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-[#222222] accent-accent" />
          </div>
        )}

        {/* Garment Carousel */}
        <div className="mb-8">
          <p className="text-sm font-semibold text-ink mb-3">Choose a garment colour</p>
          <div className="flex gap-3 overflow-x-auto pb-4 snap-x">
            {GARMENTS.map((g) => (
              <button
                key={g.id}
                onClick={() => setGarment(g)}
                className={`snap-start shrink-0 w-36 p-3 rounded-card border text-left transition-colors ${
                  garment?.id === g.id
                    ? "border-accent bg-white"
                    : "border-line bg-card"
                }`}
              >
                <div className="h-12 w-12 rounded-sm mb-3 border border-line" style={{ backgroundColor: g.swatch }} />
                <p className="text-sm font-semibold text-ink leading-tight mb-1">{g.name}</p>
                <p className="text-xs text-muted">{g.brand}</p>
              </button>
            ))}
          </div>
        </div>

        {error && <p className="text-sm text-red-700 text-center mb-4">{error}</p>}
      </div>

      {/* Bottom Action Area */}
      <div className="px-6 pb-8 pt-4 shrink-0 bg-canvas z-10 border-t border-line">
        {phase === "result" ? (
          <div className="flex flex-col gap-3">
            <div className="bg-card border border-line rounded-card p-4 text-center">
              <p className="text-sm font-semibold text-accent mb-1">Demo response</p>
              <p className="text-sm text-muted leading-relaxed">{result?.message}</p>
            </div>
            <button
              onClick={() => { setPhase("ready"); setResult(null); }}
              className="w-full flex items-center justify-center bg-card border border-line text-ink h-14 rounded-card active:scale-[0.98] transition-transform font-semibold text-sm"
            >
              Change selection
            </button>
          </div>
        ) : (
          <button
            onClick={generate}
            disabled={!isReady}
            className="w-full flex items-center justify-center bg-accent text-white h-14 rounded-card active:scale-[0.98] transition-transform font-semibold text-sm disabled:opacity-50"
          >
            {phase === "generating" ? "Checking..." : !previewUrl ? "Upload portrait" : !garment ? "Choose a garment" : "Check preview status"}
          </button>
        )}
      </div>

    </main>
  );
}
