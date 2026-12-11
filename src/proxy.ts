import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, authToken } from "@/lib/auth";

// Protects every page and API route with APP_PASSWORD so strangers can't spend
// your API credits. If APP_PASSWORD is unset (local dev), the app is open.
export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  // eBay calls this to verify the app; it holds no data.
  if (path === "/api/ebay/account-deletion") return NextResponse.next();
  // Muse connector: its own bearer token, separate from the app password.
  if (path.startsWith("/api/agent/")) {
    if (path === "/api/agent/openapi.json") return NextResponse.next(); // the API description is public
    const token = process.env.FLIPSEAK_API_TOKEN?.trim();
    if (!token || token.length < 20)
      return NextResponse.json({ error: "Automatic deal finding is off. Set FLIPSEAK_API_TOKEN (20+ characters)." }, { status: 503 });
    const sent = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
    if (sent !== token) return NextResponse.json({ error: "Wrong or missing API token." }, { status: 401 });
    return NextResponse.next();
  }

  const password = process.env.APP_PASSWORD;
  if (!password) {
    // Open only for local dev. On Vercel, fail closed so a missing password
    // never exposes the app (and your API credits) to the internet.
    if (process.env.VERCEL) return new NextResponse("Set APP_PASSWORD in Vercel → Settings → Environment Variables, then redeploy.", { status: 503 });
    return NextResponse.next();
  }

  const cookie = request.cookies.get(AUTH_COOKIE)?.value;
  if (cookie && cookie === (await authToken(password))) return NextResponse.next();

  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  const url = new URL("/login", request.url);
  url.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!login|api/login|_next/static|_next/image|favicon.ico|icon|manifest).*)"],
};
