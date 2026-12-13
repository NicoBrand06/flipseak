// Confirm a single public listing page is still for sale by reading the
// structured data the site publishes for search engines (schema.org Product:
// name, price, image, availability). Used as a second check for listings the
// AI search found but couldn't open. Respects each site's robots.txt, never
// logs in, never touches Facebook, and only reads one item page at a time.

export interface PageFacts {
  title: string | null;
  price: number | null; // USD
  image: string | null;
  availability: "in_stock" | "sold" | "unknown";
}

const IN_STOCK = /(InStock|LimitedAvailability|OnlineOnly|InStoreOnly|PreSale|PreOrder)$/i;
const SOLD = /(SoldOut|OutOfStock|Discontinued|BackOrder)$/i;

/** Find a schema.org Product in the page's JSON-LD blocks. */
export function parseProductJsonLd(html: string): PageFacts | null {
  const blocks = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const nodes: Record<string, unknown>[] = [];
  const collect = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      nodes.push(o);
      if (o["@graph"]) collect(o["@graph"]);
    }
  };
  for (const b of blocks) {
    try {
      collect(JSON.parse(b.trim()));
    } catch {
      /* skip malformed block */
    }
  }
  const isProduct = (o: Record<string, unknown>) => {
    const t = o["@type"];
    return Array.isArray(t) ? t.includes("Product") : t === "Product";
  };
  const product = nodes.find(isProduct);
  if (!product) return null;

  const offersRaw = product.offers;
  const offers = (Array.isArray(offersRaw) ? offersRaw : offersRaw ? [offersRaw] : []) as Record<string, unknown>[];
  const offer = offers[0] ?? {};
  const currency = String(offer.priceCurrency ?? "USD").toUpperCase();
  const priceNum = Number(offer.price ?? offer.lowPrice);
  const price = currency === "USD" && Number.isFinite(priceNum) && priceNum > 0 ? priceNum : null;
  const avail = String(offer.availability ?? "");
  const availability = IN_STOCK.test(avail) ? "in_stock" : SOLD.test(avail) ? "sold" : "unknown";

  const img = product.image;
  const first = Array.isArray(img) ? img[0] : img;
  const imageUrl = typeof first === "string" ? first : first && typeof first === "object" ? (first as Record<string, unknown>).url : null;
  const image = typeof imageUrl === "string" && /^https:\/\//.test(imageUrl) ? imageUrl : null;

  return { title: typeof product.name === "string" ? product.name : null, price, image, availability };
}

/** Disallow rules that apply to every crawler ("User-agent: *"). */
export function parseRobots(txt: string): string[] {
  const rules: string[] = [];
  let applies = false;
  let inGroupHeader = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const [, key, value] = m;
    if (key.toLowerCase() === "user-agent") {
      applies = inGroupHeader ? applies || value === "*" : value === "*";
      inGroupHeader = true;
    } else {
      inGroupHeader = false;
      if (applies && key.toLowerCase() === "disallow" && value) rules.push(value);
    }
  }
  return rules;
}

/** True if no "User-agent: *" Disallow rule matches the path. */
export function robotsAllows(rules: string[], path: string): boolean {
  return !rules.some((rule) => {
    const re = new RegExp("^" + rule.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
    return re.test(path);
  });
}

const robotsCache = new Map<string, { at: number; rules: string[] | null }>();
const UA = "FlipSeak/1.0 (personal deal checker; reads single public listing pages)";

async function robotsRules(origin: string): Promise<string[] | null> {
  const hit = robotsCache.get(origin);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.rules;
  let rules: string[] | null = null; // null = couldn't read robots.txt, so don't fetch
  try {
    const res = await fetch(`${origin}/robots.txt`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(5000) });
    if (res.ok) rules = parseRobots(await res.text());
    else if (res.status === 404) rules = [];
  } catch {
    rules = null;
  }
  robotsCache.set(origin, { at: Date.now(), rules });
  return rules;
}

/** Open one listing page (if robots.txt allows) and read its product data. */
export async function checkListingPage(url: string): Promise<PageFacts | null> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || /facebook\.com$/i.test(u.hostname)) return null;
  const rules = await robotsRules(u.origin);
  if (!rules || !robotsAllows(rules, u.pathname)) return null;
  try {
    const res = await fetch(u, {
      headers: { "User-Agent": UA, Accept: "text/html" },
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404 || res.status === 410) return { title: null, price: null, image: null, availability: "sold" };
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 1_500_000);
    return parseProductJsonLd(html);
  } catch {
    return null;
  }
}
