"use client";

import Link from "next/link";
import Image from "next/image";
import { ChangeEvent, DragEvent, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { saveOutfit } from "@/lib/saveOutfit";
import { ensureHydrated } from "@/lib/items";
import { useClosetItems } from "@/lib/store";
import { describeMatch, matchPiece, suggestAddOn, type ScanPiece } from "@/lib/pieces";
import { downscaleToJpeg } from "@/lib/image";
import { putPending, takePending, clearPending } from "@/lib/outbox";
import { getErrorMessage, isAbortError } from "@/lib/errors";
import ScanStatus from "@/components/ScanStatus";

type CropBox = { x: number; y: number; w: number; h: number };
type Point = { x: number; y: number };
type DetectedItem = { name: string; cropBox: CropBox | null; lasso?: Point[] | null; previewUrl?: string; piece?: ScanPiece };
type OutfitCheckResult = {
  detected_items: string[]; 
  dominant_colors: string[];
  harmony_score: number;
  occasion_fit: string;
  three_fixes: [string, string, string];
  pieces?: ScanPiece[];
  vibe: string;
  style_archetype: string;
};

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

const LOADING_STEPS = [
  "Preparing your photo",
  "Identifying visible garments",
  "Reviewing colour harmony",
  "Preparing your outfit feedback",
];


export default function OutfitAnalysisPage() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [result, setResult] = useState<OutfitCheckResult | null>(null);
  
  const [editedItems, setEditedItems] = useState<DetectedItem[]>([]);
  const closet = useClosetItems();
  useEffect(() => { void ensureHydrated().catch(() => undefined); }, []);
  const pieceMatches = editedItems.map((it) => (it.piece ? matchPiece(it.piece, closet) : null));
  const matchedIds = new Set(pieceMatches.flatMap((m) => (m && m.best && m.decision !== "new" ? [m.best.item.id] : [])));
  const scanPieces = editedItems.flatMap((it) => (it.piece ? [it.piece] : []));
  const addOn = scanPieces.length > 0 ? suggestAddOn(scanPieces, closet, matchedIds) : null;
  const [isEditingItems, setIsEditingItems] = useState(false);
  const [activeEditIndex, setActiveEditIndex] = useState(0);
  
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [slow, setSlow] = useState(false);
  const [stuck, setStuck] = useState(false);
  const [queued, setQueued] = useState(false);
  const [autoRun, setAutoRun] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const cancelledRef = useRef(false);
  const retryRef = useRef(false);
  const restoredRef = useRef(false);

  const cancelAnalysis = () => { cancelledRef.current = true; abortRef.current?.abort(); };
  const retryAnalysis = () => { retryRef.current = true; cancelledRef.current = true; abortRef.current?.abort(); };

  // "Still working..." at 8s, Retry/Cancel at 25s
  useEffect(() => {
    if (!isLoading) { setSlow(false); setStuck(false); return; }
    const t1 = setTimeout(() => setSlow(true), 8000);
    const t2 = setTimeout(() => setStuck(true), 25000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [isLoading]);

  // Sequential visual checklist while the analysis request runs.
  useEffect(() => {
    if (!isLoading) {
      setLoadingStep(0);
      return;
    }

    setLoadingStep(0);

    const interval = window.setInterval(() => {
      setLoadingStep((current) =>
        Math.min(current + 1, LOADING_STEPS.length)
      );
    }, 900);

    return () => window.clearInterval(interval);
  }, [isLoading]);

  // Resume a scan that was saved while offline
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    (async () => {
      const blob = await takePending();
      if (!blob) return;
      setFile(new File([blob], "saved-scan.jpg", { type: blob.type || "image/jpeg" }));
      if (navigator.onLine) setAutoRun(true); else setQueued(true);
    })();
  }, []);

  // Back online: analyze the saved photo automatically
  useEffect(() => {
    if (!queued) return;
    const onOnline = () => { setQueued(false); setAutoRun(true); };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [queued]);



  useEffect(() => {
    if (!file) { setPreviewUrl(null); return; }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);



  const selectFile = (selectedFile: File | undefined) => {
    if (!selectedFile) return;
    setErrorMessage(null); setResult(null); setEditedItems([]); setIsEditingItems(false);
    if (!ACCEPTED_TYPES.includes(selectedFile.type)) { setFile(null); setErrorMessage("Choose a JPEG, PNG, or WebP image."); return; }
    if (selectedFile.size > MAX_FILE_BYTES) { setFile(null); setErrorMessage("Choose an image smaller than 15 MB."); return; }
    setFile(selectedFile); void clearPending();
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => { selectFile(event.target.files?.[0]); event.target.value = ""; };
  const handleDrop = (event: DragEvent<HTMLDivElement>) => { event.preventDefault(); event.stopPropagation(); setIsDragging(false); selectFile(event.dataTransfer.files[0]); };
  const handleDragOver = (event: DragEvent<HTMLDivElement>) => { event.preventDefault(); event.stopPropagation(); setIsDragging(true); };

  const cropImage = async (sourceFile: File, box: CropBox, lasso?: Point[]): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const img = new window.Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject("No canvas context");
        
        const cropWidth = img.width * box.w;
        const cropHeight = img.height * box.h;
        const xmin = img.width * box.x;
        const ymin = img.height * box.y;

        canvas.width = cropWidth;
        canvas.height = cropHeight;
        if (lasso && lasso.length >= 3) {
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, cropWidth, cropHeight);
          ctx.beginPath();
          lasso.forEach((pt, k) => {
            const px = pt.x * img.width - xmin;
            const py = pt.y * img.height - ymin;
            if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          });
          ctx.closePath();
          ctx.clip();
        }
        ctx.drawImage(img, xmin, ymin, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
        
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject("Crop failed");
        }, "image/png");
      };
      img.src = URL.createObjectURL(sourceFile);
    });
  };

  const analyzeOutfit = useCallback(async () => {
    if (!file || isLoading) return;
    setIsLoading(true); setErrorMessage(null); setResult(null);
    const startedAt = Date.now();
    cancelledRef.current = false;
    let uploadBlob: Blob = file;
    try { uploadBlob = await downscaleToJpeg(file, 1024); } catch { /* fall back to the original */ }
    const formData = new FormData();
    formData.append("image", new File([uploadBlob], "scan.jpg", { type: uploadBlob.type || "image/jpeg" }));
    const controller = new AbortController();
    abortRef.current = controller;
    const hardTimeout = setTimeout(() => controller.abort(), 45000);
    
    try {
      const response = await fetch("/api/outfit-check", { method: "POST", body: formData, signal: controller.signal });
      const payload = (await response.json()) as OutfitCheckResult & { error?: string };
      
      { const wait = 4000 - (Date.now() - startedAt); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); } 

      if (!response.ok) throw new Error(payload.error || "Analysis failed.");

      if (
        !Array.isArray(payload.detected_items) ||
        !payload.detected_items.every((item: unknown) => typeof item === "string")
      ) {
        throw new Error("The outfit analysis returned an invalid item list.");
      }
      
      const parsedItems: DetectedItem[] = payload.detected_items.map((item) => ({
        piece: (payload.pieces ?? []).find((pc) => pc.name === item),
        name: item || "Unknown Item",
        cropBox: null,
        previewUrl: undefined,
      }));

      setResult(payload);
      setEditedItems(parsedItems); void clearPending();
      
    } catch (error: unknown) {
      const msg = getErrorMessage(error, "");
      const looksOffline = (typeof navigator !== "undefined" && !navigator.onLine) || /failed to fetch|networkerror|load failed|network request failed/i.test(msg);
      if (isAbortError(error)) {
        if (!cancelledRef.current) setErrorMessage("That took too long. Please try again.");
      } else if (looksOffline) {
        if (file) void putPending(file);
        setQueued(true);
        setErrorMessage("You're offline. Your photo is saved and will be analyzed when you're back online.");
      } else {
        setErrorMessage(msg || "Analysis failed.");
      }
    } finally { clearTimeout(hardTimeout); setIsLoading(false); if (retryRef.current) { retryRef.current = false; setTimeout(() => setAutoRun(true), 0); } }
  }, [file, isLoading]);

  // Runs analysis for resumed scans and for Retry
  useEffect(() => {
    if (!autoRun || !file) return;
    setAutoRun(false);
    analyzeOutfit();
  }, [autoRun, file, analyzeOutfit]);

  const commitCropBox = async (index: number, newBox: CropBox) => {
    if (!file) return;
    setEditedItems(prev => {
      const newItems = [...prev];
      newItems[index].cropBox = newBox; newItems[index].lasso = null;
      return newItems;
    });
    try {
      const blob = await cropImage(file, newBox);
      setEditedItems(prev => {
        const newItems = [...prev];
        if (newItems[index].previewUrl) URL.revokeObjectURL(newItems[index].previewUrl!);
        newItems[index].previewUrl = URL.createObjectURL(blob);
        return newItems;
      });
    } catch (e) { console.warn("Preview failed", e); }
  };

  const commitLasso = async (index: number, points: Point[]) => {
    if (!file) return;
    const xs = points.map((q) => q.x);
    const ys = points.map((q) => q.y);
    const bx = Math.min(...xs);
    const by = Math.min(...ys);
    const bbox: CropBox = { x: bx, y: by, w: Math.max(...xs) - bx, h: Math.max(...ys) - by };
    setEditedItems(prev => {
      const newItems = [...prev];
      newItems[index].cropBox = bbox;
      newItems[index].lasso = points;
      return newItems;
    });
    try {
      const blob = await cropImage(file, bbox, points);
      setEditedItems(prev => {
        const newItems = [...prev];
        if (newItems[index].previewUrl) URL.revokeObjectURL(newItems[index].previewUrl!);
        newItems[index].previewUrl = URL.createObjectURL(blob);
        return newItems;
      });
    } catch (e) { console.warn("Lasso preview failed", e); }
  };

  // --- OPTIMISTIC SAVE ---
  // Items go into the store instantly (shimmer cards); cutouts happen in the background.
  const saveToCloset = async () => {
    if (!file || !result || editedItems.length === 0) return;
    await saveOutfit({
      file,
      harmony: result.harmony_score,
      vibe: result.vibe,
      styleArchetype: result.style_archetype,
      items: editedItems.map((it) => ({ name: it.name, cropBox: it.cropBox, lasso: it.lasso ?? null, piece: it.piece ?? null })),
      crop: cropImage,
    });
    router.push("/closet");
  };

  if (isLoading) {
    return (
      <main className="relative isolate mx-auto flex min-h-[100dvh] w-full max-w-md items-center justify-center overflow-hidden bg-[#FAF8F5] p-6 text-[#1A1714]">
        {previewUrl && (
          <div
            className="absolute inset-0 z-0 scale-110 bg-cover bg-center opacity-60 blur-2xl"
            style={{ backgroundImage: `url(${previewUrl})` }}
          />
        )}

        <div
          aria-hidden="true"
          className="absolute inset-0 z-0 bg-[#FAF8F5]/60"
        />

        <ScanStatus slow={slow} stuck={stuck} onRetry={retryAnalysis} onCancel={cancelAnalysis} />

        <div className="relative z-10 flex w-full max-w-[300px] flex-col gap-7">
          <div className="text-center">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#6B1D2C]">
              STYLE.AI / OUTFIT CHECK
            </p>

            <h2 className="mt-3 font-serif text-[30px] leading-tight text-[#1A1714]">
              Looking closer.
            </h2>

            <p className="mt-2 text-[13px] leading-6 text-[#716A61]">
              Your outfit photo stays softly in view while we review the details.
            </p>
          </div>

          <ol aria-label="Outfit review steps" className="space-y-4">
            {LOADING_STEPS.map((step, index) => {
              const isCompleted = index < loadingStep;
              const isActive = index === loadingStep;

              return (
                <li
                  key={step}
                  className={`flex items-center gap-3 transition-opacity duration-500 ${
                    isCompleted || isActive ? "opacity-100" : "opacity-45"
                  }`}
                >
                  <div
                    className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border text-sm font-semibold transition-colors duration-500 ${
                      isCompleted
                        ? "border-[#6B1D2C] bg-[#6B1D2C] text-[#FAF8F5]"
                        : isActive
                          ? "border-[#6B1D2C] bg-[#FAF8F5] text-[#6B1D2C]"
                          : "border-[#D9D0C5] bg-[#FAF8F5]/80 text-[#9A9187]"
                    }`}
                  >
                    {isCompleted ? (
                      "✓"
                    ) : isActive ? (
                      <span className="h-2 w-2 animate-pulse rounded-full bg-[#6B1D2C]" />
                    ) : (
                      index + 1
                    )}
                  </div>

                  <span
                    className={`text-[13px] transition-colors ${
                      isCompleted || isActive
                        ? "text-[#27211D]"
                        : "text-[#92897F]"
                    }`}
                  >
                    {step}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </main>
    );
  }

  return (
    <main className="flex flex-col h-[100dvh] max-w-md mx-auto w-full overflow-hidden bg-canvas text-ink">
      <header className="flex items-center justify-between px-6 py-5 shrink-0 border-b border-line z-10 bg-canvas">
        <Link href="/dashboard" className="text-sm font-medium text-muted">← Back</Link>
        <span className="font-serif text-base">Outfit check</span>
        <div className="w-10"></div>
      </header>

      <div className="flex-1 flex flex-col px-6 py-8 overflow-y-auto overflow-x-hidden w-full">
        {!result ? (
          <div className="flex flex-col h-full">
            <h1 className="font-serif text-[36px] leading-[1.05] mb-3">Scan your <br />fit.</h1>
            <p className="text-sm text-muted mb-8 leading-relaxed">Upload an outfit photo. Style AI identifies visible garments and returns a harmony score, style direction and three practical refinements.</p>
            <div className={`relative flex-1 w-full overflow-hidden rounded-card bg-card border transition-all ${isDragging ? "border-accent" : "border-line border-dashed"} flex flex-col items-center justify-center`} onDragOver={handleDragOver} onDragEnter={handleDragOver} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsDragging(false); }} onDrop={handleDrop}>
              {previewUrl ? <Image className="object-cover w-full h-full absolute inset-0" src={previewUrl} alt="Preview" width={720} height={900} unoptimized /> : <div className="flex flex-col items-center gap-3 text-center p-6"><span className="text-4xl text-accent mb-2">+</span><span className="text-sm font-semibold text-ink">Choose a photo</span></div>}
              <input className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-50" type="file" accept="image/*" onChange={handleFileInput} />
            </div>
            {errorMessage && <p className="mt-4 text-sm text-red-700 text-center bg-red-50 p-3 rounded-card border border-red-200">{errorMessage}</p>}
          </div>
        ) : (
          <div className="flex flex-col gap-5 animate-slide-up w-full">
            <h1 className="font-serif text-[36px] leading-[1.05]">Analysis <br />complete.</h1>
            
            <div className="bg-card border border-line rounded-card p-5 flex flex-col shrink-0 w-full overflow-hidden">
              <p className="text-xs font-medium text-accent mb-2">{result.vibe}</p>
              <h2 className="font-serif text-[24px] mb-3 leading-tight truncate">{result.style_archetype}</h2>
              <p className="text-sm text-muted leading-relaxed">{result.occasion_fit}</p>
            </div>

            <div className="bg-card border border-line rounded-card p-5 flex items-center justify-between gap-4 shrink-0 w-full overflow-hidden">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-ink">Harmony score</p>
                <p className="text-xs text-muted mt-1">How well the pieces work together</p>
              </div>
              <div className="shrink-0 flex items-baseline gap-1">
                <span className="text-[36px] font-semibold leading-none text-accent">{result.harmony_score}</span>
                <span className="text-[14px] text-[#555] font-bold">/100</span>
              </div>
            </div>

            <div className="shrink-0 w-full mt-2">
              <div className="mb-3 px-1 flex justify-between items-center">
                <p className="text-sm font-semibold text-ink">Pieces identified</p>
                {process.env.NODE_ENV !== "production" && addOn && (
                  <span className="ml-3 max-w-[60%] text-right text-[10px] leading-snug text-accent">Add-on: {addOn.item.name}</span>
                )}
              </div>
              
              <div className="flex overflow-x-auto gap-4 pb-4 snap-x snap-mandatory scrollbar-hide w-full overscroll-x-contain">
                {editedItems.map((item, i) => (
                  <div key={i} role="button" onClick={() => { setIsEditingItems(true); setActiveEditIndex(i); }} className="flex flex-col shrink-0 w-[130px] snap-center cursor-pointer">
                    <div className="relative w-full aspect-square bg-card border border-line rounded-card overflow-hidden mb-2 flex items-center justify-center">
                       {item.previewUrl ? (
                         <Image src={item.previewUrl} alt={item.name} fill className="object-cover opacity-90" unoptimized />
                       ) : (
                         <span className="text-[9px] font-black uppercase tracking-widest text-accent text-center px-2">Tap to crop</span>
                       )}
                    </div>
                    <p className="text-sm font-medium text-ink line-clamp-2 leading-tight">{item.name}</p>
                    {process.env.NODE_ENV !== "production" && describeMatch(pieceMatches[i]) && (
                      <p className="mt-1 text-[10px] leading-snug text-accent">{describeMatch(pieceMatches[i])}</p>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between mt-1 px-1">
                {editedItems.some((it) => !it.cropBox) ? (
                  <button
                    type="button"
                    onClick={() => { setIsEditingItems(true); setActiveEditIndex(Math.max(0, editedItems.findIndex((it) => !it.cropBox))); }}
                    className="text-[10px] font-black uppercase tracking-widest text-accent"
                  >
                    {editedItems.filter((it) => !it.cropBox).length} of {editedItems.length} need a crop
                  </button>
                ) : (
                  <span className="text-[10px] font-bold uppercase tracking-widest text-muted">All pieces cropped</span>
                )}
                <button 
                  onClick={() => { setIsEditingItems(true); setActiveEditIndex(0); }} 
                  className="flex items-center justify-center bg-card border border-line rounded-card p-2.5 active:scale-95 transition-transform"
                  aria-label="Edit crops"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#121212" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"></path>
                  </svg>
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-3 shrink-0 mt-2 w-full">
              <p className="text-sm font-semibold text-ink px-1">Ways to refine</p>
              {result.three_fixes.map((fix, i) => (
                <div key={i} className="bg-card border border-line rounded-card p-5 flex gap-4 w-full overflow-hidden">
                  <span className="text-sm font-semibold text-accent mt-0.5 shrink-0">0{i+1}</span>
                  <p className="text-sm text-ink leading-relaxed min-w-0">{fix}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="w-full px-6 pb-8 pt-4 shrink-0 bg-canvas z-20 border-t border-line">
        {!result ? (
          <button onClick={analyzeOutfit} disabled={!file} className="w-full flex items-center justify-center bg-accent text-white h-14 rounded-card active:scale-[0.98] transition-transform font-semibold text-sm disabled:opacity-50">Analyze outfit</button>
        ) : (
          <button onClick={saveToCloset} className="w-full flex items-center justify-center bg-accent text-white h-14 rounded-card active:scale-[0.98] transition-transform font-semibold text-sm">
            Save pieces to closet
          </button>
        )}
      </div>

      {isEditingItems && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/90 backdrop-blur-md w-full overflow-hidden">
          <div className="bg-[#111111] rounded-t-xl p-6 border-t border-[#222222] w-full max-w-md mx-auto max-h-[90vh] flex flex-col animate-slide-up">
            <div className="flex justify-between items-center mb-4 shrink-0">
              <h3 className="font-serif text-[24px] tracking-tight">Manual Crop</h3>
              <button onClick={() => setIsEditingItems(false)} className="text-[#888888] bg-[#222222] rounded-full w-10 h-10 flex items-center justify-center text-lg">&times;</button>
            </div>
            
            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col mb-4 scrollbar-hide">
              
              <div className="relative w-full h-[320px] bg-[#050505] rounded-lg overflow-hidden border border-[#333] mb-6 shrink-0">
                 {previewUrl && (
                   <CropBoxEditor 
                     imageUrl={previewUrl} 
                     box={editedItems[activeEditIndex].cropBox || { x: 0, y: 0, w: 0, h: 0 }} 
                     onChange={(newBox) => {
                        const newItems = [...editedItems];
                        newItems[activeEditIndex].cropBox = newBox;
                        setEditedItems(newItems);
                     }} 
                     onComplete={(newBox) => commitCropBox(activeEditIndex, newBox)} lasso={editedItems[activeEditIndex].lasso ?? null} onLasso={(pts) => commitLasso(activeEditIndex, pts)}
                   />
                 )}
              </div>

              <div className="mb-6">
                <p className="mb-4 text-[12px] leading-relaxed text-[#AAAAAA]">Drag on the photo to draw a box around &ldquo;{editedItems[activeEditIndex].name}&rdquo;. Lift your finger to set the crop.</p>
                <p className="text-[10px] font-bold text-[#888888] uppercase mb-2">Select Item</p>
                <div className="flex overflow-x-auto gap-3 pb-2 scrollbar-hide">
                  {editedItems.map((item, i) => (
                    <button 
                      key={i} 
                      onClick={() => setActiveEditIndex(i)}
                      className={`flex flex-col items-center p-2 rounded-lg border shrink-0 w-[90px] transition-colors ${
                        activeEditIndex === i ? 'border-canvas bg-[#1A1A1A]' : 'border-[#222] bg-[#0B0B0B]'
                      }`}
                    >
                       <div className="relative w-14 h-14 mb-2 rounded-md overflow-hidden bg-black flex items-center justify-center">
                          {item.previewUrl ? (
                            <Image src={item.previewUrl} alt="" fill className="object-cover" unoptimized />
                          ) : (
                            <span className="text-[8px] text-[#555] font-bold">NO CROP</span>
                          )}
                       </div>
                       <span className="text-[10px] font-bold text-white truncate w-full text-center px-1">{item.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[10px] font-bold text-[#888888] uppercase mb-2">Item Name</p>
                <input 
                  type="text" 
                  value={editedItems[activeEditIndex].name} 
                  onChange={(e) => { 
                    const newItems = [...editedItems]; 
                    newItems[activeEditIndex].name = e.target.value; 
                    setEditedItems(newItems); 
                  }} 
                  className="w-full bg-[#000000] border border-[#333333] text-[#FFFFFF] text-[15px] px-4 py-3 rounded-lg focus:outline-none focus:border-[#FFFFFF]" 
                />
              </div>

            </div>
            <button onClick={() => setIsEditingItems(false)} className="w-full shrink-0 bg-[#FFFFFF] text-[#000000] h-[64px] rounded-full font-black uppercase tracking-widest text-[15px]">Save Crops</button>
          </div>
        </div>
      )}
    </main>
  );
}

function CropBoxEditor({ imageUrl, box, lasso, onComplete, onLasso }: { imageUrl: string; box: CropBox; lasso?: Point[] | null; onChange?: (b: CropBox) => void; onComplete: (b: CropBox) => void; onLasso?: (pts: Point[]) => void }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const pathRef = useRef<Point[] | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [frame, setFrame] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [draft, setDraft] = useState<CropBox | null>(null);
  const [draftPath, setDraftPath] = useState<Point[] | null>(null);
  const [mode, setMode] = useState<"box" | "lasso">("box");
  

  useEffect(() => {
    const im = new window.Image();
    im.onload = () => setNatural({ w: im.naturalWidth, h: im.naturalHeight });
    im.src = imageUrl;
  }, [imageUrl]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !natural) return;
    const measure = () => {
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      if (!cw || !ch) return;
      const scale = Math.min(cw / natural.w, ch / natural.h);
      const width = natural.w * scale;
      const height = natural.h * scale;
      setFrame({ left: (cw - width) / 2, top: (ch - height) / 2, width, height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [natural]);

  const toFrac = (e: React.PointerEvent) => {
    const el = wrapRef.current;
    if (!el || !frame) return null;
    const r = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left - frame.left) / frame.width)),
      y: Math.max(0, Math.min(1, (e.clientY - r.top - frame.top) / frame.height)),
    };
  };

  const chooseMode = (m: "box" | "lasso") => {
    setMode(m);
  };

  const thin = (path: Point[]): Point[] => {
    if (path.length <= 240) return path;
    const step = Math.ceil(path.length / 240);
    const out = path.filter((_, k) => k % step === 0);
    const last = path[path.length - 1];
    if (out[out.length - 1] !== last) out.push(last);
    return out;
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const pt = toFrac(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (mode === "lasso") {
      pathRef.current = [pt];
      setDraftPath([pt]);
      return;
    }
    startRef.current = pt;
    setDraft({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (mode === "lasso") {
      const path = pathRef.current;
      if (!path) return;
      const pt = toFrac(e);
      if (!pt) return;
      const last = path[path.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) < 0.004) return;
      path.push(pt);
      setDraftPath([...path]);
      return;
    }
    const st = startRef.current;
    if (!st) return;
    const pt = toFrac(e);
    if (!pt) return;
    setDraft({
      x: Math.min(st.x, pt.x),
      y: Math.min(st.y, pt.y),
      w: Math.abs(pt.x - st.x),
      h: Math.abs(pt.y - st.y),
    });
  };

  const handlePointerUp = () => {
    if (mode === "lasso") {
      const path = pathRef.current;
      pathRef.current = null;
      setDraftPath(null);
      if (path && path.length >= 8) {
        const xs = path.map((q) => q.x);
        const ys = path.map((q) => q.y);
        const w = Math.max(...xs) - Math.min(...xs);
        const h = Math.max(...ys) - Math.min(...ys);
        if (w > 0.05 && h > 0.05) onLasso?.(thin(path));
      }
      return;
    }
    const d = draft;
    startRef.current = null;
    setDraft(null);
    if (d && d.w > 0.05 && d.h > 0.05) onComplete(d);
  };

  const hasLasso = !!lasso && lasso.length >= 3;
  const boxShown = draft ?? (!hasLasso && box.w > 0 && box.h > 0 ? box : null);
  const livePath = draftPath ?? (hasLasso ? lasso : null);
  const pts = (arr: Point[]) => arr.map((q) => q.x + "," + q.y).join(" ");
  const dim = (arr: Point[]) => "M0 0H1V1H0Z M" + arr.map((q) => q.x + " " + q.y).join(" L") + " Z";

  const pill = (active: boolean) =>
    "h-8 rounded-full px-3 text-[10px] font-black uppercase tracking-widest " +
    (active ? "bg-white text-black" : "bg-black/60 text-white");

  return (
    <div
      ref={wrapRef}
      className="absolute inset-0 cursor-crosshair touch-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {frame && (
        <div
          className="absolute"
          style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }}
        >
          <Image src={imageUrl} alt="Crop base" fill unoptimized sizes="100vw" className="pointer-events-none select-none object-fill" />

          {boxShown && (
            <div
              className="absolute border border-canvas shadow-[0_0_0_9999px_rgba(0,0,0,0.6)] pointer-events-none"
              style={{
                left: `${boxShown.x * 100}%`,
                top: `${boxShown.y * 100}%`,
                width: `${boxShown.w * 100}%`,
                height: `${boxShown.h * 100}%`,
              }}
            >
              <div className="absolute top-0 left-0 w-2 h-2 bg-canvas -translate-x-1/2 -translate-y-1/2" />
              <div className="absolute top-0 right-0 w-2 h-2 bg-canvas translate-x-1/2 -translate-y-1/2" />
              <div className="absolute bottom-0 left-0 w-2 h-2 bg-canvas -translate-x-1/2 translate-y-1/2" />
              <div className="absolute bottom-0 right-0 w-2 h-2 bg-canvas translate-x-1/2 translate-y-1/2" />
            </div>
          )}

          {livePath && (
            <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1 1" preserveAspectRatio="none">
              {draftPath ? (
                <polyline points={pts(draftPath)} fill="none" stroke="#F5F2EC" strokeWidth={2} vectorEffect="non-scaling-stroke" />
              ) : (
                <>
                  <path d={dim(livePath)} fill="rgba(0,0,0,0.6)" fillRule="evenodd" />
                  <polygon points={pts(livePath)} fill="none" stroke="#F5F2EC" strokeWidth={2} vectorEffect="non-scaling-stroke" />
                </>
              )}
            </svg>
          )}
        </div>
      )}

      <div className="absolute left-2 top-2 z-10 flex gap-2" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" onClick={() => chooseMode("box")} className={pill(mode === "box")}>Box</button>
        <button type="button" onClick={() => chooseMode("lasso")} className={pill(mode === "lasso")}>
          Lasso
        </button>
      </div>

    </div>
  );
}
