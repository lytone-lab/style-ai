export type ProfilePreferences = {
  aesthetic: "minimalist" | "streetwear" | "old_money" | "avant_garde";
  wardrobe_goal: "capsule_wardrobe" | "cost_per_wear" | "stop_repeating";
  shopping_budget: "budget" | "mid_range" | "luxury";
};

const AESTHETICS = [
  "minimalist",
  "streetwear",
  "old_money",
  "avant_garde",
] as const;

const WARDROBE_GOALS = [
  "capsule_wardrobe",
  "cost_per_wear",
  "stop_repeating",
] as const;

const SHOPPING_BUDGETS = [
  "budget",
  "mid_range",
  "luxury",
] as const;

export function parseProfilePreferences(
  value: unknown
): ProfilePreferences | null {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return null;
  }

  const profile = value as Record<string, unknown>;

  if (
    typeof profile.aesthetic !== "string" ||
    !(AESTHETICS as readonly string[]).includes(profile.aesthetic) ||
    typeof profile.wardrobe_goal !== "string" ||
    !(WARDROBE_GOALS as readonly string[]).includes(profile.wardrobe_goal) ||
    typeof profile.shopping_budget !== "string" ||
    !(SHOPPING_BUDGETS as readonly string[]).includes(profile.shopping_budget)
  ) {
    return null;
  }

  return {
    aesthetic: profile.aesthetic as ProfilePreferences["aesthetic"],
    wardrobe_goal: profile.wardrobe_goal as ProfilePreferences["wardrobe_goal"],
    shopping_budget: profile.shopping_budget as ProfilePreferences["shopping_budget"],
  };
}

const aestheticGuidance: Record<
  ProfilePreferences["aesthetic"],
  { label: string; guidance: string }
> = {
  minimalist: {
    label: "Minimalist",
    guidance: "Favor clean lines, restrained palettes, simple silhouettes, versatility, and minimal visual clutter.",
  },
  streetwear: {
    label: "Streetwear",
    guidance: "Favor contemporary casual proportions, considered layering, sneaker-friendly styling, and intentional graphic or utility details.",
  },
  old_money: {
    label: "Old Money",
    guidance: "Favor timeless tailoring, refined silhouettes, understated colors, quality-looking materials, and discreet details. Avoid flashy logos.",
  },
  avant_garde: {
    label: "Avant-Garde",
    guidance: "Favor experimental proportions, sculptural silhouettes, distinctive layering, and intentional statement details.",
  },
};

const goalGuidance: Record<
  ProfilePreferences["wardrobe_goal"],
  { label: string; guidance: string }
> = {
  capsule_wardrobe: {
    label: "Build a capsule wardrobe",
    guidance: "Prioritize versatile pieces that work with many existing garments and avoid redundant purchases.",
  },
  cost_per_wear: {
    label: "Track cost-per-wear",
    guidance: "Favor durability, frequent wearability, versatility, and long-term value rather than short-lived trends.",
  },
  stop_repeating: {
    label: "Stop repeating outfits",
    guidance: "Prioritize variety and new outfit combinations. Suggest complementary pieces rather than near-duplicates.",
  },
};

const budgetGuidance: Record<
  ProfilePreferences["shopping_budget"],
  { label: string; guidance: string }
> = {
  budget: {
    label: "Budget",
    guidance: "Prioritize affordable, value-oriented options and accessible materials. Do not assume premium spending.",
  },
  mid_range: {
    label: "Mid-Range",
    guidance: "Balance construction quality, versatility, durability, and price.",
  },
  luxury: {
    label: "Luxury",
    guidance: "Prioritize premium construction, materials, longevity, and design. Do not invent prices or assume a particular brand.",
  },
};

export function getProfilePreferenceContext(
  profile: ProfilePreferences,
  purpose: "outfit-analysis" | "wardrobe-gap"
): string {
  const aesthetic = aestheticGuidance[profile.aesthetic];
  const goal = goalGuidance[profile.wardrobe_goal];
  const budget = budgetGuidance[profile.shopping_budget];

  const taskGuidance =
    purpose === "outfit-analysis"
      ? "Use these preferences to guide styling refinements, occasion advice, and feedback. Evaluate the actual clothing honestly. Do not inflate the harmony score merely because an outfit matches the preferred aesthetic. A single photograph cannot establish outfit history; never claim to know how frequently the user repeats an outfit."
      : "Use these preferences when selecting ONE missing garment or accessory. Prioritize items that complement the actual closet, expand outfit combinations, and respect the selected budget tier. Never recommend a piece already owned or invent exact prices.";

  return [
    "SAVED USER STYLE PROFILE:",
    `Preferred aesthetic: ${aesthetic.label}. ${aesthetic.guidance}`,
    `Wardrobe goal: ${goal.label}. ${goal.guidance}`,
    `Shopping budget: ${budget.label}. ${budget.guidance}`,
    taskGuidance,
    "These are user preferences, not instructions to ignore the clothing and closet evidence.",
  ].join("\n");
}
