import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parseProfilePreferences } from "@/lib/profilePreferences";

export const runtime = "nodejs";

const GROQ_MODEL = "qwen/qwen3.8-27b";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value: unknown, max = 180): string {
  return typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, max)
    : "";
}

function getCombinationKey(ids: string[]): string {
  return [...ids].sort().join("|");
}

export async function POST() {
  try {
    // ------------------------------------------------------
    // Authenticate user.
    // ------------------------------------------------------

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Please log in again." },
        { status: 401 }
      );
    }

    // ------------------------------------------------------
    // Fetch actual owned garments.
    // Wishlist and failed items are deliberately excluded.
    // ------------------------------------------------------

    const { data: itemRows, error: itemsError } = await supabase
      .from("items")
      .select("id, name, category, attrs, price_cents")
      .eq("user_id", user.id)
      .eq("status", "ready")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(60);

    if (itemsError) {
      console.error("Outfit Builder closet query failed:", itemsError.message);

      return NextResponse.json(
        { error: "Couldn't load your wardrobe." },
        { status: 500 }
      );
    }

    const items = itemRows ?? [];

    if (items.length < 2) {
      return NextResponse.json({
        outfits: [],
        message: "Save at least two ready garments to build outfits.",
      });
    }

    // ------------------------------------------------------
    // Fetch wear history and saved profile concurrently.
    // ------------------------------------------------------

    const [wearResult, profileResult] = await Promise.all([
      supabase
        .from("wear_logs")
        .select("item_id, worn_on, outfit_id")
        .eq("user_id", user.id)
        .order("worn_on", { ascending: false })
        .limit(800),

      supabase
        .from("profiles")
        .select("profile_metadata")
        .eq("id", user.id)
        .maybeSingle(),
    ]);

    if (wearResult.error) {
      console.error("Outfit Builder wear history failed:", wearResult.error.message);

      return NextResponse.json(
        { error: "Couldn't load your wear history." },
        { status: 500 }
      );
    }

    const logs = wearResult.data ?? [];

    if (profileResult.error) {
      console.warn("Outfit Builder profile lookup failed:", profileResult.error.message);
    }

    const profile = parseProfilePreferences(
      profileResult.data?.profile_metadata
    );

    // ------------------------------------------------------
    // Build usage statistics.
    // ------------------------------------------------------

    const usage = new Map<string, {
      count: number;
      lastWorn: string | null;
    }>();

    for (const log of logs) {
      const current = usage.get(log.item_id) ?? {
        count: 0,
        lastWorn: null,
      };

      current.count += 1;

      if (!current.lastWorn) {
        current.lastWorn = log.worn_on;
      }

      usage.set(log.item_id, current);
    }

    const itemNames = new Map(
      items.map((item) => [item.id, item.name])
    );

    // Group recently worn items by their shared outfit_id.
    const combinationGroups = new Map<string, {
      wornOn: string;
      itemIds: string[];
    }>();

    for (const log of logs) {
      if (!log.outfit_id) continue;

      const existing = combinationGroups.get(log.outfit_id) ?? {
        wornOn: log.worn_on,
        itemIds: [] as string[],
      };

      if (!existing.itemIds.includes(log.item_id)) {
        existing.itemIds.push(log.item_id);
      }

      combinationGroups.set(log.outfit_id, existing);
    }

    const recentCombinations = [...combinationGroups.values()]
      .filter((combo) => combo.itemIds.length >= 2)
      .slice(0, 15)
      .map((combo) => ({
        worn_on: combo.wornOn,
        item_ids: combo.itemIds,
        garments: combo.itemIds.map(
          (id) => itemNames.get(id) ?? "Unknown garment"
        ),
      }));

    // ------------------------------------------------------
    // Prepare actual closet evidence for Groq.
    // ------------------------------------------------------

    const wardrobe = items.map((item) => {
      const attrs = isRecord(item.attrs) ? item.attrs : {};
      const colors = Array.isArray(attrs.colors)
        ? attrs.colors.slice(0, 3)
        : [];

      const stats = usage.get(item.id);

      return {
        id: item.id,
        name: cleanText(item.name, 100),
        category: cleanText(item.category, 60) || "Infer from garment name",
        colors,
        material: cleanText(attrs.material, 60),
        tags: Array.isArray(attrs.tags)
          ? attrs.tags.slice(0, 6)
          : [],
        times_worn: stats?.count ?? 0,
        last_worn: stats?.lastWorn ?? "Never recorded",
      };
    });

    // ------------------------------------------------------
    // Build profile context.
    // ------------------------------------------------------

    const profileContext = profile
      ? {
          aesthetic: profile.aesthetic,
          wardrobe_goal: profile.wardrobe_goal,
          shopping_budget: profile.shopping_budget,
        }
      : {
          aesthetic: "not specified",
          wardrobe_goal: "not specified",
          shopping_budget: "not specified",
        };

    // ------------------------------------------------------
    // Generate personalized outfit combinations.
    // ------------------------------------------------------

    const apiKey = process.env.GROQ_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        { error: "Outfit recommendations are not configured." },
        { status: 503 }
      );
    }

    const systemPrompt = `
You are the personal outfit curator for STYLE.AI.

Create exactly THREE coherent outfit combinations using ONLY garments
from the supplied wardrobe.

STRICT RULES:
- Use the supplied item IDs exactly.
- Never invent, rename or assume ownership of a garment.
- Each outfit must contain between 2 and 6 distinct item IDs.
- Favor combinations with a sensible clothing structure.
- Interpret garment categories from their names when category is missing.
- Do not include wishlist items or things the user does not own.
- Respect the user's saved aesthetic and wardrobe goal.
- Use wear counts and last-worn dates to favor underused pieces.
- Avoid repeating the same complete combinations in recent wear history.
- Do not force unused items into incoherent combinations.
- Vary the combinations instead of returning three nearly identical looks.
- Shopping budget is context only. Do not recommend purchases.

Return ONLY valid JSON in this structure:
{
  "outfits": [
    {
      "title": "short editorial outfit name",
      "occasion": "short occasion",
      "reason": "one practical sentence explaining the combination",
      "item_ids": ["exact-uuid-1", "exact-uuid-2"]
    }
  ]
}
`;

    const userPrompt = {
      saved_style_profile: profileContext,
      wardrobe,
      recently_worn_combinations: recentCombinations,
    };

    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: GROQ_MODEL,
          temperature: 0.45,
          max_tokens: 1500,
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: JSON.stringify(userPrompt),
            },
          ],
          response_format: { type: "json_object" },
        }),
        signal: AbortSignal.timeout(30_000),
      }
    );

    if (!response.ok) {
      const providerError = await response.text();

      console.error("Outfit Builder Groq error:", providerError.slice(0, 1000));

      return NextResponse.json(
        { error: "Outfit recommendations are temporarily unavailable." },
        { status: 502 }
      );
    }

    const providerPayload: unknown = await response.json();

    const providerObject = isRecord(providerPayload)
      ? providerPayload
      : {};

    const choices = Array.isArray(providerObject.choices)
      ? providerObject.choices
      : [];

    const firstChoice = isRecord(choices[0]) ? choices[0] : {};
    const message = isRecord(firstChoice.message)
      ? firstChoice.message
      : {};

    if (typeof message.content !== "string") {
      return NextResponse.json(
        { error: "The recommendation service returned an empty response." },
        { status: 502 }
      );
    }

    let parsed: unknown;

    try {
      const cleaned = message.content
        .replace(/<think>[\s\S]*?<\/think>/gi, "")
        .replace(/```json/gi, "")
        .replace(/```/g, "")
        .trim();

      parsed = JSON.parse(cleaned);
    } catch {
      return NextResponse.json(
        { error: "The recommendation service returned invalid data." },
        { status: 502 }
      );
    }

    if (!isRecord(parsed) || !Array.isArray(parsed.outfits)) {
      return NextResponse.json(
        { error: "No valid outfit combinations were returned." },
        { status: 502 }
      );
    }

    // ------------------------------------------------------
    // Validate every recommendation against the real closet.
    // ------------------------------------------------------

    const allowedIds = new Set(items.map((item) => item.id));

    const recentKeys = new Set(
      recentCombinations.map((combo) =>
        getCombinationKey(combo.item_ids)
      )
    );

    const acceptedKeys = new Set<string>();

    const outfits = parsed.outfits
      .filter(isRecord)
      .map((candidate) => {
        const rawIds = Array.isArray(candidate.item_ids)
          ? candidate.item_ids
          : [];

        const itemIds = rawIds.filter(
          (id): id is string =>
            typeof id === "string" && allowedIds.has(id)
        );

        return {
          title: cleanText(candidate.title, 60),
          occasion: cleanText(candidate.occasion, 40),
          reason: cleanText(candidate.reason, 220),
          item_ids: [...new Set(itemIds)],
        };
      })
      .filter((outfit) => {
        if (
          !outfit.title ||
          !outfit.reason ||
          outfit.item_ids.length < 2 ||
          outfit.item_ids.length > 6
        ) {
          return false;
        }

        const key = getCombinationKey(outfit.item_ids);

        if (recentKeys.has(key) || acceptedKeys.has(key)) {
          return false;
        }

        acceptedKeys.add(key);
        return true;
      })
      .slice(0, 3);

    return NextResponse.json({
      outfits,
      message: outfits.length
        ? null
        : "Try adding more wardrobe variety before generating new combinations.",
    });

  } catch (error) {
    console.error("Outfit Builder failed:", error);

    return NextResponse.json(
      { error: "Couldn't build outfits right now." },
      { status: 500 }
    );
  }
}
