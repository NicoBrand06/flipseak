import { dbError, requireDb } from "@/lib/flipsDb";
import { toCsv, type Flip } from "@/lib/flips";

export async function GET() {
  try {
    const { data, error } = await requireDb().from("flips").select("*").order("created_at", { ascending: true });
    if (error) throw error;
    const csv = toCsv(data as Flip[]);
    const date = new Date().toISOString().slice(0, 10);
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="flipseak-${date}.csv"`,
      },
    });
  } catch (err) {
    return dbError(err);
  }
}
