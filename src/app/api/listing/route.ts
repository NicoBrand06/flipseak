import { z } from "zod";
import { friendlyError, writeListing } from "@/lib/claude";
import { fitTitle } from "@/lib/listing";
import { SIZES } from "@/lib/types";

const ItemBody = z.object({
  id: z.string(),
  label: z.string().max(300),
  item_type: z.string().max(200),
  size_tier: z.enum(SIZES),
  brand: z.string().max(200).nullable(),
  model: z.string().max(200).nullable(),
  year: z.string().max(50).nullable(),
  attributes: z.array(z.object({ name: z.string().max(100), value: z.string().max(300) })).max(40),
  condition: z.string().max(500).nullable(),
  uncertain_fields: z.array(z.string().max(100)).max(40),
  notes: z.string().max(2000).nullable(),
  search_query: z.string().max(300),
});

const Body = z.object({
  item: ItemBody,
  images: z
    .array(
      z.object({
        media_type: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]),
        data: z.string().min(1),
      }),
    )
    .max(4)
    .default([]),
  notes: z.string().max(2000).default(""),
});

export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send an item and up to 4 photos." }, { status: 400 });

  try {
    const listing = await writeListing(body.data.item, body.data.images, body.data.notes);
    // Enforce eBay's 80-character limit even if the model runs over.
    return Response.json({ ...listing, title: fitTitle(listing.title) });
  } catch (err) {
    const { message, status } = friendlyError(err, "Writing the listing");
    return Response.json({ error: message }, { status });
  }
}
