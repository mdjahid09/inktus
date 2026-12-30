import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import "./globals.css";
import { BRAND } from "@/config/brand";
import { Providers } from "./providers";
import { Header } from "@/components/Header";
import { KortexLogo } from "@/components/InktusLogo";
import { NetworkBanner } from "@/components/NetworkBanner";

const manrope = Manrope({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-manrope",
  display: "swap",
});

const SITE_URL = "https://kortex.ink";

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
    site: "@kortexxyz",
    creator: "@kortexxyz",
    title: `${BRAND.name} (${BRAND.ticker}) — ${BRAND.tagline}`,
    description: BRAND.description,
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F8F9FB" },
    { media: "(prefers-color-scheme: dark)", color: "#06060A" },
  ],
};

// Synchronously restore stored theme before first paint (defaults to dark, zero flash on reload)
const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(BRAND.themeStorageKey)});if(t==="light"){document.documentElement.classList.remove("dark");}else{document.documentElement.classList.add("dark");}}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${manrope.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="relative bg-transparent font-sans text-fg antialiased selection:bg-[#8B2CF5]/25 selection:text-fg">
        {/* Base obsidian canvas + editorial hairline grid + faint flowing Kortex contour wave backdrop */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-surface"
        >
          <div className="ink-grid-bg absolute inset-0" />
          <svg
            viewBox="0 0 1440 900"
            preserveAspectRatio="xMidYMid slice"
            fill="none"
            className="ink-contour-bg absolute inset-0 h-full w-full"
          >
            {/* Top-right flowing contour ribbon */}
            <g strokeWidth="1.25" strokeLinecap="round" vectorEffect="non-scaling-stroke">
              <path d="M 690 -40 C 835 115, 1005 160, 1175 125 C 1305 98, 1390 155, 1500 265" />
              <path d="M 745 -50 C 885 100, 1045 142, 1210 106 C 1335 78, 1412 135, 1515 235" />
              <path d="M 800 -60 C 935 84, 1085 124, 1245 86 C 1365 58, 1435 114, 1530 205" />
              <path d="M 855 -70 C 985 68, 1125 106, 1280 66 C 1395 38, 1458 92, 1545 175" />
              <path d="M 910 -80 C 1035 52, 1165 88, 1315 46 C 1425 18, 1480 70, 1560 145" />
              <path d="M 980 260 C 1110 215, 1250 250, 1365 340 C 1430 392, 1475 450, 1520 515" />
              <path d="M 1035 225 C 1155 185, 1285 218, 1395 305 C 1452 350, 1492 405, 1535 465" />
            </g>

            {/* Outer bottom-left balancing contour arc */}
            <g strokeWidth="1.25" strokeLinecap="round" vectorEffect="non-scaling-stroke">
              <path d="M -70 555 C 85 580, 195 665, 295 775 C 355 840, 425 892, 525 935" />
              <path d="M -70 598 C 75 622, 178 702, 270 802 C 326 862, 390 910, 480 950" />
              <path d="M -70 640 C 65 664, 160 738, 244 828 C 296 884, 355 928, 435 964" />
              <path d="M -70 682 C 55 706, 142 774, 218 854 C 266 906, 320 946, 390 978" />
            </g>
          </svg>
        </div>

        <div className="relative z-10 flex min-h-screen flex-col bg-transparent">
          <Providers>
            <Header />
            <NetworkBanner />
            <main className="mx-auto w-full max-w-7xl 2xl:max-w-[1440px] flex-1 overflow-x-clip px-4 pb-20 pt-4 sm:px-6">
              {children}
            </main>
            <footer className="border-t border-line bg-surface/80 py-8 px-4 text-center text-xs sm:text-sm text-fg-subtle backdrop-blur-sm">
              <div>
                <span className="inline-flex items-center justify-center gap-1.5 align-middle">
                  <KortexLogo size={18} />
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
        </div>
      </body>
    </html>
  );
}
