"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useLiveMarkets } from "@/components/LiveMarketProvider";
import { PairLogo } from "@/components/PairLogo";
import { fmtCompactUsd, fmtPrice, type PerpMarket, type SpotMarket } from "@/lib/showcaseMarkets";

type ScannerView = "featured" | "perps" | "spot";

const FEATURED_SCANNER_IDS = [
  "eth-perp",
  "btc-perp",
  "hype-perp",
  "spy-perp",
  "nvda-perp",
] as const;

const PERP_TO_SPOT_ID: Record<string, string> = {
  "eth-perp": "eth-usdc",
  "btc-perp": "kbtc-usdc",
  "hype-perp": "khype-usdc",
  "spy-perp": "wspyx-usdc",
  "nvda-perp": "wnvdax-usdc",
  "tsla-perp": "wtslax-usdc",
};

const MINI_TICKER_IDS = ["btc-perp", "sol-perp", "hype-perp"] as const;

const FEATURE_PILLARS = [
  {
    index: "01",
    title: "Perpetual Trading",
    description:
      "Hyperliquid L1 execution with EIP-712 wallet signing, live L2 orderbook depth, and up to 50x cross or isolated leverage.",
    meta: "Hyperliquid L1 · Up to 50x",
    href: "/perp",
    cta: "Open Perps",
  },
  {
    index: "02",
    title: "Spot & Ink DEX",
    description:
      "Direct on-chain market execution routed across Uniswap v4 pools and LI.FI liquidity on Ink Mainnet (57073).",
    meta: "Uniswap v4 · LI.FI · Ink 57073",
    href: "/spot",
    cta: "Open Spot",
  },
  {
    index: "03",
    title: "Tokenized xStocks",
    description:
      "24/7 synthetic exposure to SPY, NVDA, TSLA, AAPL, PLTR, and more—traded alongside crypto in one unified terminal.",
    meta: "24/7 Equity Exposure",
    href: "/spot?market=wspyx-usdc",
    cta: "Explore xStocks",
  },
] as const;

export default function HomePage() {
  const {
    perps,
    spots,
    ticks,
    status: priceStatus,
    isLoading: pricesLoading,
    refetch: refetchPrices,
  } = useLiveMarkets();

  const [scannerView, setScannerView] = useState<ScannerView>("featured");

  const ethPerp = useMemo(
    () => perps.find((m) => m.id === "eth-perp") ?? perps[0],
    [perps],
  );

  const miniTickerPerps = useMemo(() => {
    const byId = new Map(perps.map((m) => [m.id, m]));
    return MINI_TICKER_IDS.map((id) => byId.get(id)).filter((m): m is PerpMarket => Boolean(m));
  }, [perps]);

  const featuredPerps = useMemo(() => {
    const byId = new Map(perps.map((m) => [m.id, m]));
    return FEATURED_SCANNER_IDS.map((id) => byId.get(id)).filter(
      (m): m is PerpMarket => Boolean(m),
    );
  }, [perps]);

  const statusMeta =
    priceStatus === "live"
      ? { label: "Live", dot: "bg-emerald-500 dark:bg-emerald-400" }
      : priceStatus === "partial" || priceStatus === "delayed"
        ? { label: "Delayed", dot: "bg-amber-500 dark:bg-amber-400" }
        : priceStatus === "offline"
          ? { label: "Offline", dot: "bg-rose-500 dark:bg-rose-400" }
          : { label: "Syncing", dot: "bg-slate-400 animate-pulse" };

  return (
    <div className="relative space-y-16 sm:space-y-24 pb-12">
      {/* Pure Midnight Obsidian (#0B0D11) flat canvas backdrop in Dark Mode (zero glow/neon) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 hidden bg-[#0B0D11] dark:block"
      />

      {/* =================================================================
          SECTION 1: HERO & READ-ONLY MIDNIGHT OBSIDIAN TERMINAL PREVIEW
         ================================================================= */}
      <section className="mx-auto max-w-6xl pt-8 sm:pt-14">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left: Institutional Copy & CTAs */}
          <div className="lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 font-mono text-[11px] font-medium tracking-wide text-slate-600 dark:border-[#242936] dark:bg-[#11141B] dark:text-[#9AA3B5]">
              <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
              <span>INK MAINNET · 57073</span>
            </div>

            <h1 className="mt-5 font-display text-4xl font-extrabold leading-[1.06] tracking-[-0.035em] text-slate-900 sm:text-5xl lg:text-[3.35rem] dark:text-[#F4F6FA]">
              Trade Perps, Spot &amp; xStocks on Ink L2.
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-[17px] dark:text-[#9AA3B5]">
              Deep liquidity, sub-second execution, and non-custodial perpetuals up to 50x leverage.
              Direct on Ink Mainnet.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/perp"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-slate-900 px-6 text-sm font-semibold text-white transition hover:bg-slate-800 dark:bg-[#F4F6FA] dark:text-[#0B0D11] dark:hover:bg-white"
              >
                <span>Launch App</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link
                href="#markets"
                className="inline-flex h-11 items-center justify-center rounded-full border border-slate-300 bg-white px-6 text-sm font-semibold text-slate-900 transition hover:border-slate-400 hover:bg-slate-50 dark:border-[#2A3040] dark:bg-[#11141B] dark:text-[#F4F6FA] dark:hover:border-[#414A60] dark:hover:bg-[#151923]"
              >
                Explore Markets
              </Link>
            </div>

            {/* Quiet institutional metric strip */}
            <div className="mt-10 grid grid-cols-3 gap-4 border-t border-slate-200 pt-6 dark:border-[#202532]">
              <div>
                <div className="font-mono tabular-nums text-base sm:text-lg font-bold text-slate-900 dark:text-[#F4F6FA]">
                  50x
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-[#6B7487]">Max leverage</div>
              </div>
              <div>
                <div className="font-mono tabular-nums text-base sm:text-lg font-bold text-slate-900 dark:text-[#F4F6FA]">
                  24/7
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-[#6B7487]">Crypto &amp; xStocks</div>
              </div>
              <div>
                <div className="font-mono tabular-nums text-base sm:text-lg font-bold text-slate-900 dark:text-[#F4F6FA]">
                  Non-Custodial
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-[#6B7487]">Wallet-signed</div>
              </div>
            </div>
          </div>

          {/* Right: Crisp Read-Only Midnight Obsidian Live Terminal Preview Card */}
          <div className="lg:col-span-6">
            <HeroMarketPreviewCard
              ethPerp={ethPerp}
              miniTickers={miniTickerPerps}
              ethDirection={ticks[ethPerp.id]?.direction ?? "flat"}
              statusLabel={statusMeta.label}
              statusDot={statusMeta.dot}
              isLoading={pricesLoading}
            />
          </div>
        </div>
      </section>

      {/* =================================================================
          SECTION 2: THREE FEATURE PILLARS + LIVE MARKET SCANNER (#markets)
         ================================================================= */}
      <section className="mx-auto max-w-6xl space-y-14">
        {/* 3 Minimal Institutional Feature Pillars */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {FEATURE_PILLARS.map((pillar) => (
            <Link
              key={pillar.title}
              href={pillar.href}
              className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 transition-colors hover:border-slate-300 dark:border-[#242936] dark:bg-[#11141B] dark:hover:border-[#3A4254]"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-slate-400 dark:text-[#667085]">
                    {pillar.index}
                  </span>
                  <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600 dark:border-[#242936] dark:bg-[#0B0D11] dark:text-[#9AA3B5]">
                    {pillar.meta}
                  </span>
                </div>

                <h2 className="mt-5 font-display text-lg font-bold tracking-tight text-slate-900 dark:text-[#F4F6FA]">
                  {pillar.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#9AA3B5]">
                  {pillar.description}
                </p>
              </div>

              <div className="mt-6 flex items-center gap-1.5 border-t border-slate-100 pt-4 text-xs font-semibold text-slate-900 transition-colors group-hover:text-slate-600 dark:border-[#1D222E] dark:text-[#E2E7F0] dark:group-hover:text-white">
                <span>{pillar.cta}</span>
                <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">
                  →
                </span>
              </div>
            </Link>
          ))}
        </div>

        {/* Live Market Scanner (#markets) */}
        <div id="markets" className="scroll-mt-24 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-[#F4F6FA]">
                  Live Market Scanner
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 font-mono text-[11px] font-medium text-slate-600 dark:border-[#242936] dark:bg-[#11141B] dark:text-[#9AA3B5]">
                  <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
                  {statusMeta.label}
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-600 dark:text-[#9AA3B5]">
                Real-time mark pricing hydrated from Hyperliquid &amp; Pyth feeds.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="tablist"
                aria-label="Market scanner view"
                className="inline-flex items-center rounded-full border border-slate-200 bg-white p-0.5 text-xs font-semibold dark:border-[#242936] dark:bg-[#11141B]"
              >
                {(
                  [
                    { id: "featured", label: "Featured" },
                    { id: "perps", label: `All Perps (${perps.length})` },
                    { id: "spot", label: `Spot (${spots.length})` },
                  ] as const
                ).map((t) => {
                  const active = scannerView === t.id;
                  return (
                    <button
                      key={t.id}
                      role="tab"
                      type="button"
                      aria-selected={active}
                      onClick={() => setScannerView(t.id)}
                      className={`rounded-full px-3 py-1.5 transition cursor-pointer ${
                        active
                          ? "bg-slate-900 text-white dark:bg-[#F4F6FA] dark:text-[#0B0D11]"
                          : "text-slate-600 hover:text-slate-900 dark:text-[#9AA3B5] dark:hover:text-[#F4F6FA]"
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => void refetchPrices()}
                disabled={pricesLoading}
                className="inline-flex h-8 items-center rounded-full border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:text-slate-900 disabled:opacity-50 dark:border-[#242936] dark:bg-[#11141B] dark:text-[#9AA3B5] dark:hover:border-[#3A4254] dark:hover:text-[#F4F6FA] cursor-pointer"
              >
                Refresh
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-[#242936] dark:bg-[#11141B]">
            <div className="overflow-x-auto">
              {scannerView === "spot" ? (
                <SpotScannerTable
                  markets={spots}
                  ticks={ticks}
                  isLoading={pricesLoading}
                />
              ) : (
                <PerpScannerTable
                  markets={scannerView === "featured" ? featuredPerps : perps}
                  ticks={ticks}
                  isLoading={pricesLoading}
                />
              )}
            </div>
          </div>
        </div>
      </section>

      {/* =================================================================
          SECTION 3: AI AGENT TEASER ("Prepares, never signs")
         ================================================================= */}
      <section className="mx-auto max-w-6xl">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-10 dark:border-[#242936] dark:bg-[#11141B]">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
            {/* Left: Custody-first message & CTA */}
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-700 dark:border-[#2C3344] dark:bg-[#0B0D11] dark:text-[#CBD5E1]">
                <KeyShieldIcon />
                <span>Prepares, never signs</span>
              </div>

              <h2 className="mt-4 font-display text-2xl sm:text-3xl lg:text-[2.1rem] font-extrabold leading-[1.12] tracking-[-0.03em] text-slate-900 dark:text-[#F4F6FA]">
                Your AI agent reads the market. You hold the keys.
              </h2>

              <p className="mt-3.5 max-w-xl text-sm sm:text-base leading-relaxed text-slate-600 dark:text-[#9AA3B5]">
                Inktus Agent monitors live perpetual funding, Ink Mainnet DEX liquidity, and
                liquidation geometry to prepare structured entry, take-profit, and stop-loss setups.
                Every EIP-712 signature and on-chain swap stays strictly inside your wallet.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link
                  href="/agent"
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-slate-900 px-5 text-sm font-semibold text-white transition hover:bg-slate-800 dark:bg-[#F4F6FA] dark:text-[#0B0D11] dark:hover:bg-white"
                >
                  <span>Open Inktus Agent</span>
                  <span aria-hidden="true">→</span>
                </Link>
                <span className="font-mono text-xs text-slate-500 dark:text-[#6B7487]">
                  Zero custody · Read-only telemetry
                </span>
              </div>
            </div>

            {/* Right: Minimalist Read-Only Execution Boundary Card + Optional MCP Coming Soon */}
            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-[#242936] dark:bg-[#0B0D11]">
                <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 dark:border-[#1E2330]">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8A94A6]">
                    Execution Boundary
                  </span>
                  <span className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:border-[#2A3040] dark:bg-[#11141B] dark:text-[#9AA3B5]">
                    MCP Coming Soon
                  </span>
                </div>

                <div className="space-y-3 p-4 font-mono text-xs">
                  <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5 dark:border-[#1E2330] dark:bg-[#11141B]">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-[#F4F6FA]">
                        1. Agent reads live feeds
                      </div>
                      <div className="mt-0.5 font-sans text-[11px] text-slate-500 dark:text-[#8A94A6]">
                        Funding rates, Ink DEX pools, and risk sizing
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                      READ
                    </span>
                  </div>

                  <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5 dark:border-[#1E2330] dark:bg-[#11141B]">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-[#F4F6FA]">
                        2. Agent prepares order ticket
                      </div>
                      <div className="mt-0.5 font-sans text-[11px] text-slate-500 dark:text-[#8A94A6]">
                        Entry zone, TP/SL levels, and liquidation buffer
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] font-semibold text-slate-500 dark:text-[#9AA3B5]">
                      DRAFT
                    </span>
                  </div>

                  <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5 dark:border-[#1E2330] dark:bg-[#11141B]">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-[#F4F6FA]">
                        3. Your wallet signs &amp; settles
                      </div>
                      <div className="mt-0.5 font-sans text-[11px] text-slate-500 dark:text-[#8A94A6]">
                        Explicit EIP-712 or on-chain approval only
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] font-semibold text-slate-900 dark:text-[#F4F6FA]">
                      USER KEY
                    </span>
                  </div>

                  {/* Optional MCP CLI preview clearly marked Coming Soon */}
                  <div className="rounded-lg border border-dashed border-slate-300 bg-white/70 px-3 py-2 text-[11px] text-slate-500 dark:border-[#262C3B] dark:bg-[#0E1118] dark:text-[#6B7487]">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-[#5C6476]">
                      # MCP CLI Integration (Coming Soon)
                    </div>
                    <div className="mt-1 truncate text-slate-700 dark:text-[#9AA3B5]">
                      inktus-mcp --read-only --network ink-mainnet
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function HeroMarketPreviewCard({
  ethPerp,
  miniTickers,
  ethDirection,
  statusLabel,
  statusDot,
  isLoading,
}: {
  ethPerp: PerpMarket;
  miniTickers: PerpMarket[];
  ethDirection: "up" | "down" | "flat";
  statusLabel: string;
  statusDot: string;
  isLoading: boolean;
}) {
  const isUp = (ethPerp.change24h ?? 0) >= 0;

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-[#242936] dark:bg-[#11141B]">
      {/* Card Top Chrome */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-[#202532]">
        <div className="flex items-center gap-2.5">
          <PairLogo
            logo={ethPerp.logo}
            symbol={ethPerp.base}
            padded={ethPerp.logoPadded}
            size={28}
          />
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display text-sm font-bold text-slate-900 dark:text-[#F4F6FA]">
                {ethPerp.pair}
              </span>
              <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:border-[#2A3040] dark:bg-[#0B0D11] dark:text-[#9AA3B5]">
                {ethPerp.maxLeverage}x
              </span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-[#6B7487]">{ethPerp.name}</div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-[#8A94A6]">
            <span className={`h-1.5 w-1.5 rounded-full ${statusDot}`} />
            {statusLabel}
          </span>
          <Link
            href={`/perp?market=${encodeURIComponent(ethPerp.pair)}`}
            className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-100 dark:border-[#2A3040] dark:bg-[#0B0D11] dark:text-[#E2E7F0] dark:hover:border-[#414A60]"
          >
            Trade ↗
          </Link>
        </div>
      </div>

      {/* Live ETH-USDC Price & Telemetry Grid */}
      <div className="p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-wider text-slate-500 dark:text-[#6B7487]">
              Mark Price
            </div>
            <div
              className={`mt-1 font-mono tabular-nums text-3xl sm:text-4xl font-bold tracking-tight transition-colors duration-300 ${
                ethPerp.markPrice === null
                  ? "text-slate-400 dark:text-[#6B7487]"
                  : ethDirection === "up"
                    ? "text-up"
                    : ethDirection === "down"
                      ? "text-down"
                      : "text-slate-900 dark:text-[#F4F6FA]"
              }`}
            >
              {ethPerp.markPrice !== null ? (
                `$${fmtPrice(ethPerp.markPrice, ethPerp.priceDecimals)}`
              ) : isLoading ? (
                <span className="inline-block h-9 w-40 animate-pulse rounded-lg bg-slate-200 dark:bg-[#1A1F2B]" />
              ) : (
                "—"
              )}
            </div>
          </div>

          <div className="text-right">
            <div className="font-mono text-[11px] uppercase tracking-wider text-slate-500 dark:text-[#6B7487]">
              24h Change
            </div>
            <div className="mt-1.5">
              {ethPerp.change24h !== null ? (
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono tabular-nums text-xs font-semibold ${
                    isUp
                      ? "border-emerald-500/25 bg-emerald-500/10 text-up"
                      : "border-rose-500/25 bg-rose-500/10 text-down"
                  }`}
                >
                  {isUp ? "+" : ""}
                  {ethPerp.change24h.toFixed(2)}%
                </span>
              ) : isLoading ? (
                <span className="inline-block h-5 w-16 animate-pulse rounded bg-slate-200 dark:bg-[#1A1F2B]" />
              ) : (
                <span className="font-mono text-xs text-slate-400 dark:text-[#6B7487]">—</span>
              )}
            </div>
          </div>
        </div>

        {/* Hairline 3-column Live Telemetry Matrix */}
        <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 sm:grid-cols-3 dark:border-[#202532] dark:bg-[#202532]">
          <TelemetryCell
            label="24h Volume"
            value={fmtCompactUsd(ethPerp.volume24hUsd)}
            loading={isLoading && ethPerp.volume24hUsd === null}
          />
          <TelemetryCell
            label="Open Interest"
            value={fmtCompactUsd(ethPerp.openInterestUsd)}
            loading={isLoading && ethPerp.openInterestUsd === null}
          />
          <TelemetryCell
            label="8h Funding"
            value={
              ethPerp.fundingRate8h !== null
                ? `${ethPerp.fundingRate8h >= 0 ? "+" : ""}${ethPerp.fundingRate8h.toFixed(4)}%`
                : "—"
            }
            tone={
              ethPerp.fundingRate8h === null
                ? undefined
                : ethPerp.fundingRate8h >= 0
                  ? "up"
                  : "down"
            }
            loading={isLoading && ethPerp.fundingRate8h === null}
          />
          <TelemetryCell
            label="24h High"
            value={
              ethPerp.high24h !== null ? `$${fmtPrice(ethPerp.high24h, ethPerp.priceDecimals)}` : "—"
            }
            loading={isLoading && ethPerp.high24h === null}
          />
          <TelemetryCell
            label="24h Low"
            value={
              ethPerp.low24h !== null ? `$${fmtPrice(ethPerp.low24h, ethPerp.priceDecimals)}` : "—"
            }
            loading={isLoading && ethPerp.low24h === null}
          />
          <TelemetryCell label="Execution" value="Hyperliquid L1" />
        </div>
      </div>

      {/* Bottom Mini Ticker Strip: BTC-USDC · SOL-USDC · HYPE-USDC */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 border-t border-slate-200 bg-slate-50/80 sm:grid-cols-3 sm:divide-x sm:divide-y-0 dark:divide-[#202532] dark:border-[#202532] dark:bg-[#0D1016]">
        {miniTickers.map((m) => {
          const up = (m.change24h ?? 0) >= 0;
          return (
            <Link
              key={m.id}
              href={`/perp?market=${encodeURIComponent(m.pair)}`}
              className="flex items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-slate-100 sm:flex-col sm:items-start sm:gap-1 dark:hover:bg-[#141822]"
            >
              <div className="flex items-center gap-2">
                <PairLogo logo={m.logo} symbol={m.base} padded={m.logoPadded} size={18} />
                <span className="font-mono text-xs font-semibold text-slate-800 dark:text-[#E2E7F0]">
                  {m.pair}
                </span>
              </div>
              <div className="flex items-baseline gap-2 font-mono tabular-nums">
                <span className="text-xs font-bold text-slate-900 dark:text-[#F4F6FA]">
                  {m.markPrice !== null ? `$${fmtPrice(m.markPrice, m.priceDecimals)}` : "—"}
                </span>
                {m.change24h !== null && (
                  <span className={`text-[11px] font-semibold ${up ? "text-up" : "text-down"}`}>
                    {up ? "+" : ""}
                    {m.change24h.toFixed(2)}%
                  </span>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function TelemetryCell({
  label,
  value,
  tone,
  loading = false,
}: {
  label: string;
  value: string;
  tone?: "up" | "down";
  loading?: boolean;
}) {
  return (
    <div className="bg-white px-3.5 py-2.5 dark:bg-[#0D1016]">
      <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-[#6B7487]">
        {label}
      </div>
      <div
        className={`mt-1 font-mono tabular-nums text-xs font-semibold ${
          tone === "up"
            ? "text-up"
            : tone === "down"
              ? "text-down"
              : "text-slate-900 dark:text-[#E2E7F0]"
        }`}
      >
        {loading ? (
          <span className="inline-block h-3.5 w-14 animate-pulse rounded bg-slate-200 dark:bg-[#1A1F2B]" />
        ) : (
          value
        )}
      </div>
    </div>
  );
}

function PerpScannerTable({
  markets,
  ticks,
  isLoading,
}: {
  markets: PerpMarket[];
  ticks: Record<string, { direction: "up" | "down" | "flat" }>;
  isLoading: boolean;
}) {
  return (
    <table className="w-full min-w-[600px] text-left text-sm">
      <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-[#202532] dark:bg-[#0D1016] dark:text-[#6B7487]">
        <tr>
          <th className="px-5 py-3">Market</th>
          <th className="px-4 py-3 text-right">Price</th>
          <th className="px-4 py-3 text-right">24h Change</th>
          <th className="hidden px-4 py-3 text-right sm:table-cell">24h Volume</th>
          <th className="px-5 py-3 text-right">Trade</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200 font-mono tabular-nums dark:divide-[#1D222E]">
        {markets.map((m) => {
          const up = (m.change24h ?? 0) >= 0;
          const dir = ticks[m.id]?.direction ?? "flat";
          const perpHref = `/perp?market=${encodeURIComponent(m.pair)}`;
          const spotId = PERP_TO_SPOT_ID[m.id];

          return (
            <tr
              key={m.id}
              className="transition-colors hover:bg-slate-50 dark:hover:bg-[#151923]"
            >
              <td className="px-5 py-3.5 font-sans">
                <Link href={perpHref} className="flex items-center gap-3">
                  <PairLogo logo={m.logo} symbol={m.base} padded={m.logoPadded} size={28} />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-[#F4F6FA]">
                        {m.pair}
                      </span>
                      <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600 dark:border-[#242936] dark:bg-[#0B0D11] dark:text-[#9AA3B5]">
                        {m.maxLeverage}x
                      </span>
                      {m.category === "xStocks" && (
                        <span className="hidden rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 sm:inline dark:border-[#242936] dark:text-[#8A94A6]">
                          xStocks
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-[#6B7487]">{m.name}</div>
                  </div>
                </Link>
              </td>
              <td
                className={`px-4 py-3.5 text-right font-semibold transition-colors duration-300 ${
                  dir === "up"
                    ? "text-up"
                    : dir === "down"
                      ? "text-down"
                      : "text-slate-900 dark:text-[#F4F6FA]"
                }`}
              >
                {m.markPrice !== null ? (
                  `$${fmtPrice(m.markPrice, m.priceDecimals)}`
                ) : isLoading ? (
                  <span className="inline-block h-4 w-16 animate-pulse rounded bg-slate-200 dark:bg-[#1A1F2B]" />
                ) : (
                  <span className="text-slate-400 dark:text-[#6B7487]">—</span>
                )}
              </td>
              <td
                className={`px-4 py-3.5 text-right font-semibold ${
                  m.change24h === null
                    ? "text-slate-400 dark:text-[#6B7487]"
                    : up
                      ? "text-up"
                      : "text-down"
                }`}
              >
                {m.change24h !== null ? (
                  `${up ? "+" : ""}${m.change24h.toFixed(2)}%`
                ) : isLoading ? (
                  <span className="inline-block h-4 w-12 animate-pulse rounded bg-slate-200 dark:bg-[#1A1F2B]" />
                ) : (
                  "—"
                )}
              </td>
              <td className="hidden px-4 py-3.5 text-right text-slate-600 sm:table-cell dark:text-[#9AA3B5]">
                {m.volume24hUsd !== null ? (
                  fmtCompactUsd(m.volume24hUsd)
                ) : isLoading ? (
                  <span className="inline-block h-4 w-14 animate-pulse rounded bg-slate-200 dark:bg-[#1A1F2B]" />
                ) : (
                  "—"
                )}
              </td>
              <td className="px-5 py-3.5 text-right font-sans">
                <div className="inline-flex items-center justify-end gap-1.5">
                  {spotId && (
                    <Link
                      href={`/spot?market=${encodeURIComponent(spotId)}`}
                      className="inline-flex items-center justify-center rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:text-slate-900 dark:border-[#242936] dark:bg-[#0B0D11] dark:text-[#9AA3B5] dark:hover:border-[#3A4254] dark:hover:text-[#F4F6FA]"
                    >
                      Spot
                    </Link>
                  )}
                  <Link
                    href={perpHref}
                    className="inline-flex items-center justify-center rounded-full border border-slate-300 bg-slate-900 px-3.5 py-1 text-xs font-semibold text-white transition hover:bg-slate-800 dark:border-[#343C4E] dark:bg-[#F4F6FA] dark:text-[#0B0D11] dark:hover:bg-white"
                  >
                    Trade
                  </Link>
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function SpotScannerTable({
  markets,
  ticks,
  isLoading,
}: {
  markets: SpotMarket[];
  ticks: Record<string, { direction: "up" | "down" | "flat" }>;
  isLoading: boolean;
}) {
  return (
    <table className="w-full min-w-[600px] text-left text-sm">
      <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-[#202532] dark:bg-[#0D1016] dark:text-[#6B7487]">
        <tr>
          <th className="px-5 py-3">Market</th>
          <th className="px-4 py-3 text-right">Price</th>
          <th className="px-4 py-3 text-right">24h Change</th>
          <th className="hidden px-4 py-3 text-right sm:table-cell">24h Volume</th>
          <th className="px-5 py-3 text-right">Trade</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200 font-mono tabular-nums dark:divide-[#1D222E]">
        {markets.map((m) => {
          const up = (m.change24h ?? 0) >= 0;
          const dir = ticks[m.id]?.direction ?? "flat";
          const spotHref = `/spot?market=${encodeURIComponent(m.id)}`;

          return (
            <tr
              key={m.id}
              className="transition-colors hover:bg-slate-50 dark:hover:bg-[#151923]"
            >
              <td className="px-5 py-3.5 font-sans">
                <Link href={spotHref} className="flex items-center gap-3">
                  <PairLogo logo={m.logo} symbol={m.base} padded={m.logoPadded} size={28} />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-[#F4F6FA]">
                        {m.pair}
                      </span>
                      <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:border-[#242936] dark:bg-[#0B0D11] dark:text-[#9AA3B5]">
                        {m.category}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-[#6B7487]">{m.name}</div>
                  </div>
                </Link>
              </td>
              <td
                className={`px-4 py-3.5 text-right font-semibold transition-colors duration-300 ${
                  dir === "up"
                    ? "text-up"
                    : dir === "down"
                      ? "text-down"
                      : "text-slate-900 dark:text-[#F4F6FA]"
                }`}
              >
                {m.price !== null ? (
                  `$${fmtPrice(m.price, m.priceDecimals)}`
                ) : isLoading ? (
                  <span className="inline-block h-4 w-16 animate-pulse rounded bg-slate-200 dark:bg-[#1A1F2B]" />
                ) : (
                  <span className="text-slate-400 dark:text-[#6B7487]">—</span>
                )}
              </td>
              <td
                className={`px-4 py-3.5 text-right font-semibold ${
                  m.change24h === null
                    ? "text-slate-400 dark:text-[#6B7487]"
                    : up
                      ? "text-up"
                      : "text-down"
                }`}
              >
                {m.change24h !== null ? (
                  `${up ? "+" : ""}${m.change24h.toFixed(2)}%`
                ) : isLoading ? (
                  <span className="inline-block h-4 w-12 animate-pulse rounded bg-slate-200 dark:bg-[#1A1F2B]" />
                ) : (
                  "—"
                )}
              </td>
              <td className="hidden px-4 py-3.5 text-right text-slate-600 sm:table-cell dark:text-[#9AA3B5]">
                {m.volume24hUsd !== null ? (
                  fmtCompactUsd(m.volume24hUsd)
                ) : isLoading ? (
                  <span className="inline-block h-4 w-14 animate-pulse rounded bg-slate-200 dark:bg-[#1A1F2B]" />
                ) : (
                  "—"
                )}
              </td>
              <td className="px-5 py-3.5 text-right font-sans">
                <Link
                  href={spotHref}
                  className="inline-flex items-center justify-center rounded-full border border-slate-300 bg-slate-900 px-3.5 py-1 text-xs font-semibold text-white transition hover:bg-slate-800 dark:border-[#343C4E] dark:bg-[#F4F6FA] dark:text-[#0B0D11] dark:hover:bg-white"
                >
                  Trade
                </Link>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function KeyShieldIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}
