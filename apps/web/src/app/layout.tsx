import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import "./globals.css";
import { BRAND } from "@/config/brand";
import { Providers } from "./providers";
import { Header } from "@/components/Header";
import { InktusLogo } from "@/components/InktusLogo";
import { LiveActivityTicker } from "@/components/LiveActivityTicker";
import { NetworkBanner } from "@/components/NetworkBanner";

const nunito = Nunito({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-nunito",
  display: "swap",
});

export const metadata: Metadata = {
  title: `${BRAND.name} (${BRAND.ticker}) — ${BRAND.tagline}`,
  description: BRAND.description,
};

export const viewport: Viewport = {
  themeColor: "#0A0414",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${nunito.variable}`} suppressHydrationWarning>
      <body className="relative bg-[#0A0414] font-sans text-white antialiased selection:bg-[#8F3BFF]/35 selection:text-white">
        {/* Ambient poster backdrop: subtle geometric micro-grid + corner violet/indigo light glows */}
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
          <div className="ink-micro-grid absolute inset-0" />
          <div className="absolute -left-40 -top-40 h-[520px] w-[520px] rounded-full bg-[#8F3BFF]/[0.11] blur-[130px]" />
          <div className="absolute -right-40 top-12 h-[460px] w-[460px] rounded-full bg-[#5A189A]/[0.14] blur-[140px]" />
          <div className="absolute bottom-[-180px] left-1/3 h-[420px] w-[620px] rounded-full bg-[#1B0B30]/75 blur-[130px]" />
        </div>

        <Providers>
          <Header />
          <LiveActivityTicker />
          <NetworkBanner />
          <main className="mx-auto w-full max-w-7xl 2xl:max-w-[1440px] overflow-x-clip px-4 pb-20 pt-4 sm:px-6">
            {children}
          </main>
          <footer className="border-t border-[#23143B] bg-[#0D061A]/50 py-8 text-center text-xs sm:text-sm text-[#64557A] backdrop-blur-sm">
            <span className="inline-flex items-center justify-center gap-1.5 align-middle">
              <InktusLogo size={18} />
              <span className="font-display font-extrabold tracking-tight text-[#9D8BB5]">
                {BRAND.name}
              </span>
            </span>{" "}
            · {BRAND.tagline} · Built on Ink L2 (1s blocks)
          </footer>
        </Providers>
      </body>
    </html>
  );
}
