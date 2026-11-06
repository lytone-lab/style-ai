import { NextRequest, NextResponse } from "next/server";
import type { TryOnResult } from "@/lib/tryon/types";

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const garmentId = form.get("garmentId") as string;
    


    const body: TryOnResult = {
      status: "preview_only",
      provider: null,
      garmentId: garmentId || "unknown",
      renderUrl: null,
      message: "No garment is fitted to your photo. Image rendering is not available yet.",
    };

    return NextResponse.json(body, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
