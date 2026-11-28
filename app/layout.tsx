import type { Metadata } from "next";
import { Instrument_Sans, Noto_Sans_Devanagari } from "next/font/google";
import { AnalysisProvider } from "@/components/AnalysisProvider";
import "./globals.css";

// Primary UI face.
const instrument = Instrument_Sans({
  variable: "--font-instrument",
  subsets: ["latin", "latin-ext"],
});

// Fallback so Hindi (Devanagari) comments render cleanly next to Latin text.
const devanagari = Noto_Sans_Devanagari({
  variable: "--font-devanagari",
  subsets: ["devanagari"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "Comment Intelligence",
  description: "Turn YouTube comments into a clear report of what your audience wants.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${instrument.variable} ${devanagari.variable} antialiased`}>
      <body className="min-h-dvh">
        <AnalysisProvider>{children}</AnalysisProvider>
      </body>
    </html>
  );
}
