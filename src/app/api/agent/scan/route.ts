import { z } from "zod";
import { scanListings } from "@/lib/agent";
import { friendlyError } from "@/lib/claude";

// Full checks can take ~30-60 s each; allow up to 5 minutes on Vercel.
export const maxDuration = 300;

const Listing = z.object({
  title: z.string().min(2).max(300),
  price: z.number().finite().nonnegative().nullable(),
  description: z.string().max(3000).nullish(),
  url: z.string().url().max(1000).nullish(),
  image_url: z.string().url().max(2000).nullish(),
  location: z.string().max(200).nullish(),
});
const Body = z.object({ listings: z.array(Listing).min(1).max(20) });

export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success)
    return Response.json(
      { error: "Send {\"listings\": [{\"title\", \"price\", \"description\"?, \"url\"?, \"image_url\"?, \"location\"?}]}, 1 to 20 listings." },
      { status: 400 },
    );
  try {
    return Response.json(await scanListings(body.data.listings));
  } catch (err) {
    const { message, status } = friendlyError(err, "Scan");
    return Response.json({ error: message }, { status });
  }
}
