import { Suspense } from "react";
import { FlipDetail } from "@/components/FlipDetail";

export default function FlipPage() {
  return (
    <Suspense fallback={<p className="animate-pulse text-stone-500">Loading…</p>}>
      <FlipDetail />
    </Suspense>
  );
}
