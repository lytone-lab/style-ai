import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getProfilePreferenceContext, parseProfilePreferences } from "@/lib/profilePreferences";

export const runtime = "nodejs";

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data: profileRow, error: profileError } = await supabase
    .from("profiles")
    .select("profile_metadata")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    console.error("Wardrobe suggestions: couldn't load profile preferences:", profileError.message);
  }

  const profile = parseProfilePreferences(profileRow?.profile_metadata);

  const { data: rows, error } = await supabase
    .from("items")
    .select("name, status")
    .in("status", ["ready", "wishlist"])
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(80);
  if (error) return NextResponse.json({ error: "Couldn't read your closet." }, { status: 500 });

  const clean = (v: unknown) => String(v ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  const owned = Array.from(new Set((rows ?? []).filter((r) => r.status === "ready").map((r) => clean(r.name)).filter(Boolean)));
  const everything = (rows ?? []).map((r) => clean(r.name)).filter(Boolean);

  if (owned.length < 3) {
    return NextResponse.json({ item: null, reason: "Save at least 3 pieces to get suggestions." });
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "Suggestions are not configured." }, { status: 503 });

  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey },
      body: JSON.stringify({
        model: "qwen/qwen3.8-27b",
        temperature: 0.4,
        max_tokens: 800,
        messages: [
          {
            role: "system",
            content: [
              `You are a fashion stylist. From the user's closet, suggest ONE garment or accessory type they are missing that would unlock many new outfit combinations. It must not already be in the closet. Return only JSON: {"item": "short name", "reason": "one sentence, max 20 words"}.`,
              profile
                ? getProfilePreferenceContext(profile, "wardrobe-gap")
                : "No saved style profile is available. Use the existing closet to identify a versatile missing item.",
            ].join("\n\n"),
          },
          { role: "user", content: "My closet: " + owned.slice(0, 50).join(", ") },
        ],
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error("Groq API failed: " + (await response.text()).slice(0, 300));

    const payload = await response.json();
    const raw = JSON.parse(String(payload.choices[0].message.content).replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```json/gi, "").replace(/```/g, "").trim());
    const item = typeof raw?.item === "string" ? raw.item.trim() : "";
    const reason = typeof raw?.reason === "string" ? raw.reason.trim() : "";
    if (!item || item.length > 60) return NextResponse.json({ item: null, reason: "" });

    const it = clean(item);
    if (everything.some((n) => n.includes(it) || it.includes(n))) return NextResponse.json({ item: null, reason: "" });

    return NextResponse.json({ item, reason });
  } catch (e) {
    console.error("arbitrage failed:", e);
    return NextResponse.json({ error: "Suggestion unavailable." }, { status: 502 });
  }
}