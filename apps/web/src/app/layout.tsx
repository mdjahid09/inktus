import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import "./globals.css";
import { BRAND } from "@/config/brand";
import { Providers } from "./providers";
import { Header } from "@/components/Header";
import { InktusLogo } from "@/components/InktusLogo";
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
    { media: "(prefers-color-scheme: dark)", color: "#161619" },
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
      <body className="relative bg-surface font-sans text-fg antialiased selection:bg-[#8B7CFF]/25 selection:text-fg">
        {/* Subtle low-opacity architectural ruled grid backdrop */}
        <div aria-hidden="true" className="ink-grid-bg pointer-events-none fixed inset-0 -z-10" />

        <Providers>
          <Header />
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
