"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { useStore, type ProfileMetadata } from "@/lib/store"

type Aesthetic = ProfileMetadata["aesthetic"]
type WardrobeGoal = ProfileMetadata["wardrobe_goal"]
type ShoppingBudget = ProfileMetadata["shopping_budget"]

const aesthetics: {
  value: Aesthetic
  label: string
  description: string
  image: string
}[] = [
  {
    value: "minimalist",
    label: "Minimalist",
    description: "Clean lines. Less, but better.",
    image: "https://images.unsplash.com/photo-1539109136881-3be0616acf4b?w=900&auto=format&fit=crop&q=85",
  },
  {
    value: "streetwear",
    label: "Streetwear",
    description: "Relaxed fits. Bold identity.",
    image: "https://images.unsplash.com/photo-1523398002811-999ca8dec234?w=900&auto=format&fit=crop&q=85",
  },
  {
    value: "old_money",
    label: "Old Money",
    description: "Timeless pieces. Quiet luxury.",
    image: "https://images.unsplash.com/photo-1617127365659-c47fa864d8bc?w=900&auto=format&fit=crop&q=85",
  },
  {
    value: "avant_garde",
    label: "Avant-Garde",
    description: "Experimental shapes. Stand apart.",
    image: "https://images.unsplash.com/photo-1539533018447-63fcce2678e3?w=900&auto=format&fit=crop&q=85",
  },
]

const goals: {
  value: WardrobeGoal
  label: string
  description: string
  symbol: string
}[] = [
  {
    value: "capsule_wardrobe",
    label: "Build a capsule wardrobe",
    description: "Make more outfits with fewer pieces.",
    symbol: "◫",
  },
  {
    value: "cost_per_wear",
    label: "Track cost-per-wear",
    description: "Understand the value of every purchase.",
    symbol: "↗",
  },
  {
    value: "stop_repeating",
    label: "Stop repeating outfits",
    description: "Discover new combinations from your closet.",
    symbol: "✳",
  },
]

const budgets: {
  value: ShoppingBudget
  label: string
  description: string
}[] = [
  {
    value: "budget",
    label: "Budget",
    description: "Affordable finds and smart spending.",
  },
  {
    value: "mid_range",
    label: "Mid-Range",
    description: "A balance of quality and price.",
  },
  {
    value: "luxury",
    label: "Luxury",
    description: "Premium pieces and investment buys.",
  },
]

export default function OnboardingPage() {
  const router = useRouter()
  const setProfileMetadata = useStore((state) => state.setProfileMetadata)

  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [aesthetic, setAesthetic] = useState<Aesthetic | null>(null)
  const [goal, setGoal] = useState<WardrobeGoal | null>(null)
  const [budget, setBudget] = useState<ShoppingBudget | null>(null)
  const [building, setBuilding] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const finishOnboarding = async (selectedBudget: ShoppingBudget) => {
    if (!aesthetic || !goal || saving) return

    setBudget(selectedBudget)
    setSaving(true)
    setErrorMessage(null)

    const metadata: ProfileMetadata = {
      aesthetic,
      wardrobe_goal: goal,
      shopping_budget: selectedBudget,
    }

    try {
      const supabase = createClient()
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession()

      if (sessionError) throw sessionError

      if (!session?.user) {
        router.replace("/login")
        return
      }

      const { error } = await supabase
        .from("profiles")
        .upsert(
          {
            id: session.user.id,
            profile_metadata: metadata,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" }
        )

      if (error) throw error

      setProfileMetadata(metadata)
      setBuilding(true)

      await new Promise((resolve) => setTimeout(resolve, 2000))

      router.replace("/scan")
      router.refresh()
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "We couldn't save your style profile. Please try again."
      )
      setSaving(false)
      setBuilding(false)
    }
  }

  const goBack = () => {
    setErrorMessage(null)
    if (step === 3) setStep(2)
    else if (step === 2) setStep(1)
  }

  const progress = step === 1 ? "33%" : step === 2 ? "66%" : "100%"

  if (building) {
    return (
      <main className="flex h-[100dvh] min-h-[100dvh] w-full items-center justify-center overflow-hidden bg-[#FAF8F5] px-7 text-[#1A1714]">
        <div className="w-full max-w-sm space-y-8 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#6B1D2C]/10">
            <span className="h-7 w-7 animate-spin rounded-full border-[3px] border-[#6B1D2C]/20 border-t-[#6B1D2C]" />
          </div>

          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-[#8A8178]">
              STYLE.AI
            </p>
            <h1 className="font-serif text-3xl tracking-tight">
              Building your Style Profile
            </h1>
            <p className="text-sm text-[#8A8178]">
              Personalising your wardrobe experience.
            </p>
          </div>

          <div className="space-y-3 text-left">
            <div className="h-3 w-full animate-pulse rounded-full bg-[#E8E1D8]" />
            <div className="h-3 w-4/5 animate-pulse rounded-full bg-[#E8E1D8]" />
            <div className="h-3 w-3/5 animate-pulse rounded-full bg-[#E8E1D8]" />
          </div>
        </div>
      </main>
    )
  }

  return (
    <main className="mx-auto flex h-[100dvh] min-h-[100dvh] w-full max-w-md flex-col overflow-hidden bg-[#FAF8F5] px-5 pb-7 pt-5 text-[#1A1714] sm:px-7">
      <header className="flex shrink-0 items-center justify-between">
        <span className="text-xs font-bold tracking-[0.22em]">STYLE.AI</span>
        <span className="text-xs font-medium text-[#8A8178]">
          {step} / 3
        </span>
      </header>

      <div className="mt-6 h-[3px] w-full overflow-hidden rounded-full bg-[#E8E1D8]">
        <div
          className="h-full rounded-full bg-[#6B1D2C] transition-all duration-500"
          style={{ width: progress }}
        />
      </div>

      <section className="flex min-h-0 flex-1 flex-col pt-8">
        <div className="mb-6 shrink-0">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#8A8178]">
            {step === 1 ? "Your personal style" : step === 2 ? "Your wardrobe" : "Your spending"}
          </p>

          <h1 className="font-serif text-[32px] leading-tight tracking-tight">
            {step === 1
              ? "Pick your aesthetic"
              : step === 2
                ? "What is your wardrobe goal?"
                : "What is your shopping budget?"}
          </h1>

          <p className="mt-2 text-sm leading-relaxed text-[#817970]">
            {step === 1
              ? "Choose the look that feels most like you."
              : step === 2
                ? "What would you like STYLE.AI to help you achieve?"
                : "Choose the range that best reflects your shopping habits."}
          </p>
        </div>

        {step === 1 && (
          <div className="grid min-h-0 flex-1 grid-cols-2 gap-3">
            {aesthetics.map((option) => {
              const selected = aesthetic === option.value

              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setAesthetic(option.value)
                    setErrorMessage(null)
                    setStep(2)
                  }}
                  className={`group relative min-h-0 overflow-hidden rounded-xl text-left transition-all duration-200 ${
                    selected
                      ? "ring-[3px] ring-[#6B1D2C] ring-offset-2 ring-offset-[#FAF8F5]"
                      : "ring-1 ring-[#E2DDD3]"
                  }`}
                  style={{
                    backgroundImage: `linear-gradient(0deg, rgba(15,12,10,.78), rgba(15,12,10,.04) 75%), url("${option.image}")`,
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                  }}
                >
                  <span className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full border border-white/70 bg-black/20 text-xs text-white">
                    {selected ? "✓" : ""}
                  </span>
                  <span className="absolute inset-x-0 bottom-0 p-3 text-white">
                    <span className="block font-serif text-xl">{option.label}</span>
                    <span className="mt-1 block text-[10px] leading-relaxed text-white/80">
                      {option.description}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-1 flex-col gap-3">
            {goals.map((option) => {
              const selected = goal === option.value

              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setGoal(option.value)
                    setErrorMessage(null)
                    setStep(3)
                  }}
                  className={`flex min-h-[105px] items-center gap-4 rounded-xl border p-4 text-left transition-all ${
                    selected
                      ? "border-[#6B1D2C] bg-[#6B1D2C]/[0.05]"
                      : "border-[#E2DDD3] bg-white"
                  }`}
                >
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[#F1ECE5] font-serif text-2xl text-[#6B1D2C]">
                    {option.symbol}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{option.label}</span>
                    <span className="mt-1 block text-xs leading-relaxed text-[#8A8178]">
                      {option.description}
                    </span>
                  </span>
                  <span className="text-lg text-[#6B1D2C]">
                    {selected ? "✓" : "›"}
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-1 flex-col gap-3">
            {budgets.map((option) => {
              const selected = budget === option.value

              return (
                <button
                  key={option.value}
                  type="button"
                  disabled={saving}
                  aria-pressed={selected}
                  onClick={() => finishOnboarding(option.value)}
                  className={`flex min-h-[100px] items-center justify-between rounded-xl border bg-white p-5 text-left transition-all disabled:opacity-60 ${
                    selected
                      ? "border-[#6B1D2C] bg-[#6B1D2C]/[0.05]"
                      : "border-[#E2DDD3] hover:border-[#6B1D2C]/50"
                  }`}
                >
                  <span>
                    <span className="block font-serif text-2xl">{option.label}</span>
                    <span className="mt-1 block text-xs text-[#8A8178]">
                      {option.description}
                    </span>
                  </span>
                  <span className="ml-3 text-xl text-[#6B1D2C]">
                    {selected ? "✓" : "→"}
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-[#6B1D2C]/25 bg-[#6B1D2C]/[0.05] p-3 text-sm text-[#6B1D2C]"
          >
            {errorMessage}
          </div>
        )}

        {saving && !building && (
          <p className="mt-4 text-center text-xs text-[#8A8178]">
            Saving your selections...
          </p>
        )}
      </section>

      <footer className="flex shrink-0 items-center justify-between pt-5">
        <button
          type="button"
          onClick={goBack}
          disabled={step === 1 || saving}
          className="text-sm font-medium text-[#817970] disabled:invisible"
        >
          ← Back
        </button>

        <span className="text-[10px] uppercase tracking-[0.16em] text-[#A0988E]">
          {step === 3 ? "One last choice" : "Takes less than a minute"}
        </span>
      </footer>
    </main>
  )
}