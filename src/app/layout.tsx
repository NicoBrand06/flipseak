import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Nav } from "@/components/Nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "FlipSeak",
  description: "Check Marketplace deals against real sold prices.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#047857",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-stone-50 text-stone-900">
        <Suspense>
          <Nav />
        </Suspense>
        <main className="mx-auto max-w-2xl px-4 pb-32 pt-4 has-[[data-wide]]:max-w-[1600px] has-[[data-wide]]:px-3 sm:has-[[data-wide]]:px-6">{children}</main>
      </body>
    </html>
  );
}
