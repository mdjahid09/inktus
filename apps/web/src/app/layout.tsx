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

const SITE_URL = "https://inktus.xyz";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: `${BRAND.name} (${BRAND.ticker}) — ${BRAND.tagline}`,
  description: BRAND.description,
  icons: {
    icon: [
      {
        url: "/favicon-light.png",
        media: "(prefers-color-scheme: light)",
        type: "image/png",
        sizes: "256x256",
      },
      {
        url: "/favicon-dark.png",
        media: "(prefers-color-scheme: dark)",
        type: "image/png",
        sizes: "256x256",
      },
    ],
    apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: BRAND.name,
    title: `${BRAND.name} (${BRAND.ticker}) — ${BRAND.tagline}`,
    description: BRAND.description,
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: `${BRAND.name} — ${BRAND.tagline}`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    site: "@inktusxyz",
    creator: "@inktusxyz",
    title: `${BRAND.name} (${BRAND.ticker}) — ${BRAND.tagline}`,
    description: BRAND.description,
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F8F9FB" },
    { media: "(prefers-color-scheme: dark)", color: "#07060A" },
  ],
};

// Synchronously restore stored theme before first paint (defaults to dark, zero flash on reload)
const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(BRAND.themeStorageKey)});if(t==="light"){document.documentElement.classList.remove("dark");}else{document.documentElement.classList.add("dark");}}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${nunito.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="relative bg-surface font-sans text-fg antialiased selection:bg-violet-500/25 selection:text-fg">
        {/* Soft, blurred abstract dark-violet ink-wash backdrop (Dark Mode only) */}
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 hidden overflow-hidden dark:block">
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
          <footer className="border-t border-line bg-surface/80 py-8 px-4 text-center text-xs sm:text-sm text-fg-subtle">
            <div>
              <span className="inline-flex items-center justify-center gap-1.5 align-middle">
                <InktusLogo size={18} />
                <span className="font-display font-extrabold tracking-tight text-fg-muted">
                  {BRAND.name}
                </span>
              </span>{" "}
              · {BRAND.tagline} · Built on Ink L2
            </div>
            <p className="mt-2 text-[11px] text-fg-subtle/75">
              Perpetual &amp; orderbook matching operate in terminal sandbox mode; token swaps settle directly on Ink L2.
            </p>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
