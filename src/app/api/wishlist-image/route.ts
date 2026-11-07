import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parseProfilePreferences } from "@/lib/profilePreferences";

export const runtime = "nodejs";

const BUCKET = "outfits";
const IMAGE_MODEL = "gpt-image-2.5-flare";
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getAestheticDirection(aesthetic: string | undefined): string {
  switch (aesthetic) {
    case "minimalist":
      return "Clean lines, restrained visual styling, and a quiet minimal product-photography direction.";
    case "streetwear":
      return "Contemporary streetwear proportions and details, presented as a clean premium catalog product.";
    case "old_money":
      return "Classic refined styling, understated details, and timeless product presentation.";
    case "avant_garde":
      return "Distinctive sculptural design details and a modern editorial product-photography direction.";
    default:
      return "A clean, timeless premium product-photography direction.";
  }
}

export async function POST(request: Request) {
  try {
    // Authenticate the request using the current Supabase session.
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

    // Only accept the wishlist item ID. Never accept an arbitrary image prompt.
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

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(itemId)) {
      return NextResponse.json(
        { error: "Invalid wishlist item ID." },
        { status: 400 }
      );
    }

    // Confirm the item belongs to this user.
    const { data: item, error: itemError } = await supabase
      .from("items")
      .select("id, name, status, source, image_path")
      .eq("id", itemId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (itemError) {
      console.error("Wishlist image: item lookup failed:", itemError.message);

      return NextResponse.json(
        { error: "Couldn't find your wishlist item." },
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
        { error: "Images can only be generated for saved wardrobe recommendations." },
        { status: 409 }
      );
    }

    // Idempotency: don't pay to regenerate an image that already exists.
    if (typeof item.image_path === "string" && item.image_path.trim()) {
      const imageUrl = supabase.storage.from(BUCKET)
        .getPublicUrl(item.image_path).data.publicUrl;

      return NextResponse.json({
        imagePath: item.image_path,
        imageUrl,
        alreadyGenerated: true,
      });
    }

    const apiKey = process.env.OPENAI_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        { error: "Image generation is not configured. Add OPENAI_API_KEY to the server environment." },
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
        { error: "This wishlist item has no usable name." },
        { status: 422 }
      );
    }

    // Load the user's aesthetic for visual direction.
    const { data: profileRow, error: profileError } = await supabase
      .from("profiles")
      .select("profile_metadata")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.warn("Wishlist image: profile lookup failed:", profileError.message);
    }

    const profile = parseProfilePreferences(profileRow?.profile_metadata);

    const prompt = [
      "Create one photorealistic premium e-commerce product photograph for a digital personal wardrobe.",
      `The exact product to show is: ${safeName}.`,
      getAestheticDirection(profile?.aesthetic),
      "Show the entire garment or accessory clearly, centered, with its full silhouette visible.",
      "Use a warm light ivory studio background, soft natural product lighting, subtle realistic shadow, and accurate fabric texture, stitching, shape, and construction.",
      "Present only the requested product, not an outfit or a collection.",
      "No people, no body parts, no visible mannequin, no hanger, no additional garments, no props, no labels, no brand logos, no text, no watermark, no collage, and no decorative border.",
      "Square composition, realistic premium retail catalog photography, clean and easy to recognize at thumbnail size.",
    ].join(" ");

    // Generate a compact image. The OpenAI key stays on the server.
    let imageResponse: Response;

    try {
      imageResponse = await fetch(
        "https://api.openai.com/v1/images/generations",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: IMAGE_MODEL,
            prompt,
            n: 1,
            size: "1024x1024",
            quality: "low",
            output_format: "webp",
            output_compression: 82,
            background: "opaque",
          }),
          signal: AbortSignal.timeout(120_000),
        }
      );
    } catch (error) {
      console.error("OpenAI image request failed:", error);

      return NextResponse.json(
        { error: "Image generation is temporarily unavailable." },
        { status: 502 }
      );
    }

    if (!imageResponse.ok) {
      const providerError = await imageResponse.text();

      console.error(
        "OpenAI image generation error:",
        imageResponse.status,
        providerError.slice(0, 1200)
      );

      return NextResponse.json(
        { error: "The image provider couldn't generate this item preview." },
        { status: 502 }
      );
    }

    let providerPayload: unknown;

    try {
      providerPayload = await imageResponse.json();
    } catch {
      return NextResponse.json(
        { error: "The image provider returned an invalid response." },
        { status: 502 }
      );
    }

    const imageList =
      isRecord(providerPayload) && Array.isArray(providerPayload.data)
        ? providerPayload.data
        : [];

    const firstImage = imageList[0];

    const encodedImage =
      isRecord(firstImage) && typeof firstImage.b64_json === "string"
        ? firstImage.b64_json
        : null;

    if (!encodedImage) {
      return NextResponse.json(
        { error: "The image provider returned no image data." },
        { status: 502 }
      );
    }

    const imageBytes = Buffer.from(encodedImage, "base64");

    if (imageBytes.length === 0 || imageBytes.length > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        { error: "The generated image has an invalid file size." },
        { status: 502 }
      );
    }

    // Store the generated image using the existing user-folder convention.
    const imagePath = `${user.id}/${item.id}-wishlist.webp`;

    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(imagePath, imageBytes, {
        contentType: "image/webp",
        cacheControl: "31536000",
        upsert: true,
      });

    if (uploadError) {
      console.error("Wishlist image upload failed:", uploadError.message);

      return NextResponse.json(
        { error: "The image was generated but couldn't be saved to your closet." },
        { status: 500 }
      );
    }

    // Attach the image to the existing wishlist row.
    const { error: updateError } = await supabase
      .from("items")
      .update({ image_path: imagePath })
      .eq("id", item.id)
      .eq("user_id", user.id);

    if (updateError) {
      console.error("Wishlist image database update failed:", updateError.message);

      // Avoid leaving an unreferenced image in storage.
      await supabase.storage.from(BUCKET).remove([imagePath]);

      return NextResponse.json(
        { error: "The image was generated but couldn't be attached to your wishlist item." },
        { status: 500 }
      );
    }

    const imageUrl = supabase.storage.from(BUCKET)
      .getPublicUrl(imagePath).data.publicUrl;

    return NextResponse.json({
      imagePath,
      imageUrl,
      alreadyGenerated: false,
    });
  } catch (error) {
    console.error("Wishlist image route failed:", error);

    return NextResponse.json(
      { error: "Couldn't create the wishlist image. Your saved item is unaffected." },
      { status: 500 }
    );
  }
}
