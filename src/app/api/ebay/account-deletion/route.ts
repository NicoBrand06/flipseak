import { createHash } from "node:crypto";

// eBay requires every production app to have this endpoint before it enables
// API keys. FlipSeak stores no eBay user accounts, so a deletion notice needs
// no action; we just acknowledge it.
// https://developer.ebay.com/develop/guides/marketplace-user-account-deletion

function endpointUrl(request: Request): string {
  if (process.env.EBAY_DELETION_ENDPOINT) return process.env.EBAY_DELETION_ENDPOINT.trim();
  const u = new URL(request.url);
  return `https://${request.headers.get("x-forwarded-host") ?? u.host}${u.pathname}`;
}

export function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("challenge_code");
  const token = process.env.EBAY_VERIFICATION_TOKEN?.trim();
  if (!code || !token) return Response.json({ error: "missing challenge_code or EBAY_VERIFICATION_TOKEN" }, { status: 400 });
  const challengeResponse = createHash("sha256").update(code).update(token).update(endpointUrl(request)).digest("hex");
  return Response.json({ challengeResponse });
}

export async function POST() {
  return new Response(null, { status: 204 });
}
