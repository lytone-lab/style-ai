import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));

          supabaseResponse = NextResponse.next({ request });

          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Verify the user and refresh auth cookies when necessary.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;

  // API routes must return API responses, not onboarding HTML redirects.
  if (pathname.startsWith("/api/")) {
    return supabaseResponse;
  }

  // Unauthenticated visitors cannot access onboarding.
  if (!user) {
    if (pathname === "/onboarding") {
      return NextResponse.redirect(new URL("/login", request.url));
    }

    return supabaseResponse;
  }

  // Check onboarding completion against the database.
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("profile_metadata")
    .eq("id", user.id)
    .maybeSingle();

  // Do not redirect on database errors. This avoids redirect loops during
  // temporary Supabase outages. The onboarding page will report save errors.
  if (error) {
    console.error("[middleware] Profile lookup failed:", error.message);
    return supabaseResponse;
  }

  const onboardingComplete = profile?.profile_metadata != null;

  if (!onboardingComplete && pathname !== "/onboarding") {
    return NextResponse.redirect(new URL("/onboarding", request.url));
  }

  if (onboardingComplete && pathname === "/onboarding") {
    return NextResponse.redirect(new URL("/scan", request.url));
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};