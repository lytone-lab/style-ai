import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parseProfilePreferences } from "@/lib/profilePreferences";

export const runtime = "nodejs";

const BUCKET = "outfits";
const CLOUDFLARE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getImageFormat(bytes: Buffer): {
  extension: string;
  contentType: string;
} | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return { extension: "jpg", contentType: "image/jpeg" };
  }

  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { extension: "png", contentType: "image/png" };
  }

  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { extension: "webp", contentType: "image/webp" };
  }

  return null;
}

function getProviderError(payload: unknown): string {
  if (!isRecord(payload)) return "The provider returned an invalid response.";

  if (Array.isArray(payload.errors)) {
    const messages = payload.errors.map((entry) => {
      if (!isRecord(entry)) return String(entry);

      const code = entry.code;
      const message =
        typeof entry.message === "string"
          ? entry.message
          : "Unknown provider error";

      return code ? `${code}: ${message}` : message;
    });

    if (messages.length) return messages.join("; ").slice(0, 350);
  }

  if (typeof payload.message === "string") {
    return payload.message.slice(0, 350);
  }

  return "Cloudflare could not generate the image.";
}

function getAestheticDirection(aesthetic: string | undefined): string {
  switch (aesthetic) {
    case "minimalist":
      return "Minimalist visual direction, clean lines, restrained details and understated elegance.";

    case "streetwear":
      return "Contemporary streetwear visual direction, distinctive proportions and considered garment details.";

    case "old_money":
      return "Classic refined visual direction, timeless design and understated luxury.";

    case "avant_garde":
      return "Avant-garde visual direction, experimental but wearable design details and sculptural silhouettes.";

    default:
      return "Timeless, clean and refined visual direction.";
  }
}

export async function POST(request: Request) {
  try {
    // 1. Authenticate the existing signed-in user.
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

    // 2. Accept only a wishlist item ID.
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    if (!isRecord(body) || typeof body.itemId !== "string") {
      return NextResponse.json(
        { error: "A wishlist item ID is required." },
        { status: 400 }
      );
    }

    const itemId = body.itemId.trim();

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(itemId)
    ) {
      return NextResponse.json(
        { error: "Invalid wishlist item ID." },
        { status: 400 }
      );
    }

    // 3. Verify ownership and wishlist status.
    const { data: item, error: itemError } = await supabase
      .from("items")
      .select("id, name, status, source, image_path")
      .eq("id", itemId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (itemError) {
      console.error("Wishlist item lookup failed:", itemError.message);

      return NextResponse.json(
        { error: "Couldn't read your wishlist item." },
        { status: 500 }
      );
    }

    if (!item) {
      return NextResponse.json(
        { error: "Wishlist item not found." },
        { status: 404 }
      );
    }

    if (item.status !== "wishlist" || item.source !== "gap") {
      return NextResponse.json(
        { error: "This item is not an eligible wardrobe recommendation." },
        { status: 409 }
      );
    }

    // 4. Avoid generating an image that already exists.
    if (typeof item.image_path === "string" && item.image_path.trim()) {
      const imageUrl = supabase.storage
        .from(BUCKET)
        .getPublicUrl(item.image_path).data.publicUrl;

      return NextResponse.json({
        imagePath: item.image_path,
        imageUrl,
        alreadyGenerated: true,
      });
    }

    // 5. Load Cloudflare credentials.
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
    const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();

    if (!accountId || !apiToken) {
      return NextResponse.json(
        { error: "Cloudflare image generation is not configured." },
        { status: 503 }
      );
    }

    const safeName = String(item.name ?? "")
      .replace(/[\r\n\t]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100);

    if (!safeName) {
      return NextResponse.json(
        { error: "The wishlist item has no usable name." },
        { status: 422 }
      );
    }

    // 6. Read the user's saved visual preference.
    const { data: profileRow, error: profileError } = await supabase
      .from("profiles")
      .select("profile_metadata")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.warn("Could not load image style preference:", profileError.message);
    }

    const profile = parseProfilePreferences(profileRow?.profile_metadata);

    const prompt = [
      "Create a photorealistic premium e-commerce product photograph.",
      `The exact product is: ${safeName}.`,
      getAestheticDirection(profile?.aesthetic),
      "Show the entire garment or accessory, centered, with the complete silhouette visible.",
      "Use a warm ivory studio background, soft natural lighting, realistic fabric texture, stitching and subtle shadows.",
      "Present one product only, not a complete outfit.",
      "No person, no body parts, no mannequin, no hanger, no additional garments, no logos, no labels, no text, no watermark and no collage.",
      "Square composition suitable for a premium digital wardrobe thumbnail.",
    ].join(" ");

    // 7. Generate through Cloudflare Workers AI.
    const endpoint =
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${CLOUDFLARE_MODEL}`;

    let providerResponse: Response;

    try {
      providerResponse = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          prompt,
          steps: 4,
        }),
        signal: AbortSignal.timeout(120_000),
      });
    } catch (error) {
      console.error("Cloudflare request failed:", error);

      return NextResponse.json(
        { error: "Cloudflare image generation is temporarily unavailable." },
        { status: 502 }
      );
    }

    const responseText = await providerResponse.text();

    let providerPayload: unknown;

    try {
      providerPayload = JSON.parse(responseText);
    } catch {
      console.error(
        "Cloudflare returned a non-JSON response:",
        providerResponse.status,
        responseText.slice(0, 500)
      );

      return NextResponse.json(
        { error: "Cloudflare returned an unreadable image response." },
        { status: 502 }
      );
    }

    if (
      !providerResponse.ok ||
      !isRecord(providerPayload) ||
      providerPayload.success === false
    ) {
      const providerMessage = getProviderError(providerPayload);

      console.error(
        "Cloudflare image generation failed:",
        providerResponse.status,
        providerMessage
      );

      return NextResponse.json(
        {
          error: `Cloudflare image generation failed (${providerResponse.status}): ${providerMessage}`,
        },
        { status: 502 }
      );
    }

    // 8. Extract the Base64 image from Cloudflare's result.
    const result = isRecord(providerPayload) && isRecord(providerPayload.result)
      ? providerPayload.result
      : providerPayload;

    const encodedImage =
      isRecord(result) && typeof result.image === "string"
        ? result.image
        : null;

    if (!encodedImage) {
      console.error(
        "Cloudflare image response did not contain result.image."
      );

      return NextResponse.json(
        { error: "Cloudflare returned no image data." },
        { status: 502 }
      );
    }

    const cleanBase64 = encodedImage
      .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/i, "")
      .replace(/\s/g, "");

    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
      return NextResponse.json(
        { error: "Cloudflare returned invalid image encoding." },
        { status: 502 }
      );
    }

    const imageBytes = Buffer.from(cleanBase64, "base64");

    if (
      imageBytes.length === 0 ||
      imageBytes.length > MAX_IMAGE_BYTES
    ) {
      return NextResponse.json(
        { error: "The generated image has an invalid file size." },
        { status: 502 }
      );
    }

    const format = getImageFormat(imageBytes);

    if (!format) {
      return NextResponse.json(
        { error: "The generated image format was not recognized." },
        { status: 502 }
      );
    }

    // 9. Upload the generated image to the existing Supabase bucket.
    const imagePath =
      `${user.id}/${item.id}-wishlist.${format.extension}`;

    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(imagePath, imageBytes, {
        contentType: format.contentType,
        cacheControl: "31536000",
        upsert: true,
      });

    if (uploadError) {
      console.error("Wishlist image upload failed:", uploadError.message);

      return NextResponse.json(
        { error: "The image was generated but could not be saved to your closet." },
        { status: 500 }
      );
    }

    // 10. Attach the image to the existing wishlist record.
    const { error: updateError } = await supabase
      .from("items")
      .update({ image_path: imagePath })
      .eq("id", item.id)
      .eq("user_id", user.id);

    if (updateError) {
      console.error("Wishlist image database update failed:", updateError.message);

      await supabase.storage.from(BUCKET).remove([imagePath]);

      return NextResponse.json(
        { error: "The image was uploaded but could not be attached to the wishlist item." },
        { status: 500 }
      );
    }

    const imageUrl = supabase.storage
      .from(BUCKET)
      .getPublicUrl(imagePath).data.publicUrl;

    return NextResponse.json({
      imagePath,
      imageUrl,
      alreadyGenerated: false,
    });

  } catch (error) {
    console.error("Wishlist image route failed:", error);

    return NextResponse.json(
      { error: "Couldn't create the wishlist image." },
      { status: 500 }
    );
  }
}
