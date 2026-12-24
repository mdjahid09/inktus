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
  themeColor: "#07060A",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${nunito.variable}`} suppressHydrationWarning>
      <body className="relative bg-[#07060A] font-sans text-white antialiased selection:bg-violet-500/25 selection:text-white">
        {/* Soft, blurred abstract dark-violet ink-wash backdrop (no harsh grid lines) */}
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
          <div className="absolute left-1/2 top-[-220px] h-[640px] w-[980px] -translate-x-1/2 rounded-full bg-[#3A1B5C]/[0.26] blur-[160px]" />
          <div className="absolute -left-56 top-[16%] h-[520px] w-[560px] rounded-full bg-[#29133F]/[0.32] blur-[150px]" />
          <div className="absolute -right-56 top-[8%] h-[480px] w-[540px] rounded-full bg-[#341A54]/[0.22] blur-[155px]" />
          <div className="absolute bottom-[-240px] left-1/2 h-[420px] w-[760px] -translate-x-1/2 rounded-full bg-[#1F1033]/[0.24] blur-[150px]" />
        </div>

        <Providers>
          <Header />
          <LiveActivityTicker />
          <NetworkBanner />
          <main className="mx-auto w-full max-w-7xl 2xl:max-w-[1440px] overflow-x-clip px-4 pb-20 pt-4 sm:px-6">
            {children}
          </main>
          <footer className="border-t border-white/[0.06] bg-[#07060A]/70 py-8 text-center text-xs sm:text-sm text-[#686778]">
            <span className="inline-flex items-center justify-center gap-1.5 align-middle">
              <InktusLogo size={18} />
              <span className="font-display font-extrabold tracking-tight text-[#A1A0AE]">
                {BRAND.name}
              </span>
            </span>{" "}
            · {BRAND.tagline} · Built on Ink L2
          </footer>
        </Providers>
      </body>
    </html>
  );
}
