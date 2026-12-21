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
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F8F9FC" },
    { media: "(prefers-color-scheme: dark)", color: "#0B0A12" },
  ],
};

// Prevents flash of wrong theme before hydration
const THEME_INIT_SCRIPT = `(function(){try{var k='${BRAND.themeStorageKey}';var t=localStorage.getItem(k);if(t==='light'){document.documentElement.classList.remove('dark');}else{document.documentElement.classList.add('dark');}}catch(e){document.documentElement.classList.add('dark');}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${nunito.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="font-sans text-fg antialiased selection:bg-ink-500/25">
        <Providers>
          <Header />
          <LiveActivityTicker />
          <NetworkBanner />
          <main className="mx-auto w-full max-w-7xl 2xl:max-w-[1440px] overflow-x-clip px-4 pb-20 pt-4 sm:px-6">{children}</main>
          <footer className="border-t border-line py-8 text-center text-xs sm:text-sm text-fg-subtle">
            <span className="inline-flex items-center justify-center gap-1.5 align-middle">
              <InktusLogo size={18} />
              <span className="font-display font-extrabold tracking-tight text-fg-muted">
                {BRAND.name} ({BRAND.ticker})
              </span>
            </span>{" "}
            · {BRAND.tagline} · Built on Ink L2 (1s blocks)
          </footer>
        </Providers>
      </body>
    </html>
  );
}
