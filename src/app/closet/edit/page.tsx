"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type ClosetItem = { id: string; name: string; image: string; price: number };

export default function EditPricesPage() {
  const router = useRouter();
  const [items, setItems] = useState<ClosetItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const fetchItems = async () => {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push("/login"); return; }

      const { data } = await supabase.from("scans").select("detected_items").eq("user_id", user.id);
      
      if (data) {
        const uniqueItems = new Map<string, ClosetItem>();
        
        data.forEach(scan => {
          if (!Array.isArray(scan.detected_items)) return;
          
          scan.detected_items.forEach((item: any) => {
            // Safely extract name
            const name = typeof item === "string" ? item : item?.name;
            if (!name || typeof name !== "string" || !name.trim()) return; // Skip corrupt items

            const img = typeof item === "object" && item?.image_url ? item.image_url : "";
            const price = typeof item === "object" && typeof item.price === "number" ? item.price : 0;
            
            const key = name.replace(/[^a-zA-Z0-9 ]/g, "").trim().toLowerCase();
            if (!key) return;

            if (!uniqueItems.has(key) || (price > 0 && uniqueItems.get(key)!.price === 0)) {
              uniqueItems.set(key, { id: key, name, image: img, price });
            }
          });
        });
        
        setItems(Array.from(uniqueItems.values()));
      }
      setIsLoading(false);
    };
    fetchItems();
  }, [router]);

  const updatePrice = (index: number, newPrice: number) => {
    const newItems = [...items];
    newItems[index].price = newPrice;
    setItems(newItems);
  };

  const savePrices = async () => {
    setIsSaving(true);
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    try {
      const { data: scans } = await supabase.from("scans").select("id, detected_items").eq("user_id", user.id);
      
      if (scans) {
        for (const scan of scans) {
          if (!Array.isArray(scan.detected_items)) continue;
          
          let updated = false;
          const newDetectedItems = scan.detected_items.map((item: any) => {
            const name = typeof item === "string" ? item : item?.name;
            if (!name || typeof name !== "string") return item;

            const key = name.replace(/[^a-zA-Z0-9 ]/g, "").trim().toLowerCase();
            const matchedItem = items.find(i => i.id === key);
            
            if (matchedItem && matchedItem.price !== (item.price || 0)) {
              updated = true;
              return { ...item, name, price: matchedItem.price };
            }
            return item;
          });

          if (updated) {
            await supabase.from("scans").update({ detected_items: newDetectedItems }).eq("id", scan.id);
          }
        }
      }
      
      router.push("/closet");
    } catch (e) {
      console.error("Failed to save prices", e);
    } finally {
      setIsSaving(false);
    }
  };

  // SKELETON LOADER (Doherty Threshold)
  if (isLoading) {
    return (
      <main className="flex flex-col h-[100dvh] max-w-md mx-auto w-full bg-black text-white overflow-hidden">
        <header className="flex justify-between items-center px-6 py-6 shrink-0 border-b border-[#1A1A1A]">
          <h1 className="font-serif text-[28px] tracking-tight">Prices.</h1>
        </header>
        <div className="flex-1 px-6 py-6 space-y-4">
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} className="flex items-center gap-4 bg-[#111] border border-[#222] p-3 rounded-xl relative overflow-hidden">
              <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-[#222] to-transparent" />
              <div className="w-12 h-12 rounded-lg bg-[#222] shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="h-3 w-2/3 bg-[#222] rounded-full" />
              </div>
              <div className="w-24 h-10 bg-[#222] rounded-lg shrink-0" />
            </div>
          ))}
        </div>
      </main>
    );
  }

  return (
    <main className="flex flex-col h-[100dvh] max-w-md mx-auto w-full bg-black text-white overflow-hidden">
      <header className="flex justify-between items-center px-6 py-6 shrink-0 border-b border-[#1A1A1A]">
        <h1 className="font-serif text-[28px] tracking-tight">Prices.</h1>
        <Link href="/closet" className="text-[11px] font-bold uppercase tracking-widest text-[#888] hover:text-white">Cancel</Link>
      </header>

      <div className="flex-1 overflow-y-auto px-6 py-6 space-y-4">
        <p className="text-[13px] text-[#888] leading-relaxed mb-4">
          Enter how much you paid for each item. We&apos;ll calculate your Cost-Per-Wear to show you what&apos;s giving you the best return on investment.
        </p>

        {items.map((item, i) => (
          <div key={item.id} className="flex items-center gap-4 bg-[#111] border border-[#222] p-3 rounded-xl">
            <div className="relative w-12 h-12 rounded-lg overflow-hidden bg-black shrink-0">
              {item.image ? (
                <Image src={item.image} alt={item.name} fill className="object-cover" unoptimized />
              ) : (
                <span className="absolute inset-0 flex items-center justify-center text-[8px] text-[#555] font-bold">N/A</span>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-bold text-white truncate">{item.name}</p>
            </div>
            <div className="relative shrink-0">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#888] font-bold">$</span>
              <input 
                type="number" 
                value={item.price || ""} 
                onChange={(e) => updatePrice(i, parseFloat(e.target.value) || 0)}
                placeholder="0"
                className="w-24 bg-[#000000] border border-[#333333] text-[#FFFFFF] text-[15px] pl-7 pr-3 py-2 rounded-lg focus:outline-none focus:border-[#00FF66] text-right font-mono"
              />
            </div>
          </div>
        ))}

        {items.length === 0 && (
          <div className="text-center py-12">
            <p className="text-[13px] text-[#555]">No items found in your closet.</p>
            <Link href="/analyze/outfit" className="text-[13px] text-[#00FF66] underline underline-offset-4 mt-2 block">Scan your first item</Link>
          </div>
        )}
      </div>

      <div className="w-full px-6 pb-8 pt-4 shrink-0 bg-black border-t border-[#111]">
        <button onClick={savePrices} disabled={isSaving || items.length === 0} className="w-full flex items-center justify-center bg-[#00FF66] text-[#000000] h-[64px] rounded-full active:scale-[0.96] transition-transform font-black uppercase tracking-widest text-[15px] disabled:opacity-50">
          {isSaving ? "Saving..." : "Save Prices"}
        </button>
      </div>
    </main>
  );
}
