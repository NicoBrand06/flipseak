import { z } from "zod";
import { friendlyError, identifyItems } from "@/lib/claude";

const Body = z.object({
  images: z
    .array(
      z.union([
        z.object({
          media_type: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]),
          data: z.string().min(1),
        }),
        z.object({ url: z.string().url().startsWith("https://").max(2000) }),
      ]),
    )
    .max(5),
  text: z.string().max(5000).default(""),
});

export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send up to 4 screenshots and/or listing text." }, { status: 400 });
  if (body.data.images.length === 0 && !body.data.text.trim())
    return Response.json({ error: "Add a screenshot or paste the listing text." }, { status: 400 });

  try {
    let result;
    try {
      result = await identifyItems(body.data.images, body.data.text);
    } catch (err) {
      // A photo link (from the Shop page) can fail to download; retry without it.
      const uploaded = body.data.images.filter((i) => !("url" in i));
      if (uploaded.length === body.data.images.length || (!uploaded.length && !body.data.text.trim())) throw err;
      result = await identifyItems(uploaded, body.data.text);
    }
    return Response.json(result);
  } catch (err) {
    const { message, status } = friendlyError(err, "Identification");
    return Response.json({ error: message }, { status });
  }
}
