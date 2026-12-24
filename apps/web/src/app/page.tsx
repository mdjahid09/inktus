"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useLiveMarkets } from "@/components/LiveMarketProvider";
import { PairLogo } from "@/components/PairLogo";
import { useDexTokens } from "@/hooks/useDexTokens";
import { computePricePrecision } from "@/lib/dexTokens";
import { shortAddress } from "@/lib/format";
import {
  buildMockCandles,
  buildMockOrderbook,
  fmtCompactUsd,
  fmtPrice,
} from "@/lib/showcaseMarkets";

type MarketsTab = "perp" | "spot" | "dex";
type DexSortKey = "volume" | "liquidity" | "change";

export default function MarketsHomePage() {
  const router = useRouter();
  const {
    perps,
    spots,
    ticks,
    status: priceStatus,
    isLoading: pricesLoading,
    getLivePrice,
    refetch: refetchPrices,
  } = useLiveMarkets();
  const [tab, setTab] = useState<MarketsTab>("perp");
  const [dexVenue, setDexVenue] = useState<string>("all");
  const [dexSort, setDexSort] = useState<DexSortKey>("volume");
  const [search, setSearch] = useState("");
  const {
    pairs: dexPairs,
    source: dexSource,
    isLive: dexIsLive,
    isLoading: dexLoading,
    isFetching: dexFetching,
    refetch: refetchDex,
  } = useDexTokens();

  const q = search.trim().toLowerCase();

  const filteredPerps = useMemo(() => {
    if (!q) return perps;
    return perps.filter(
      (m) =>
        m.pair.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q),
    );
  }, [perps, q]);

  const filteredSpot = useMemo(() => {
    if (!q) return spots;
    return spots.filter(
      (m) =>
        m.pair.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q),
    );
  }, [spots, q]);

  const dexVenues = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of dexPairs) {
      counts.set(p.dexName, (counts.get(p.dexName) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);
  }, [dexPairs]);

  const filteredDex = useMemo(() => {
    const list = dexPairs.filter((p) => {
      if (dexVenue !== "all" && p.dexName !== dexVenue) return false;
      if (!q) return true;
      return (
        p.pair.toLowerCase().includes(q) ||
        p.baseSymbol.toLowerCase().includes(q) ||
        p.baseName.toLowerCase().includes(q) ||
        p.dexName.toLowerCase().includes(q) ||
        p.pairAddress.toLowerCase().includes(q) ||
        p.baseAddress.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (dexSort === "liquidity") return b.liquidityUsd - a.liquidityUsd || b.volume24hUsd - a.volume24hUsd;
      if (dexSort === "change") return b.change24h - a.change24h;
      return b.volume24hUsd - a.volume24hUsd || b.liquidityUsd - a.liquidityUsd;
    });
  }, [dexPairs, dexVenue, dexSort, q]);

  const dexSourceLabel =
    dexSource === "geckoterminal"
      ? "GeckoTerminal Live"
      : dexSource === "dexscreener"
        ? "DexScreener Live"
        : "Delayed";

  const priceStatusPill =
    priceStatus === "live"
      ? { label: "Live", dot: "bg-emerald-500 dark:bg-emerald-400" }
      : priceStatus === "partial"
        ? { label: "Partial", dot: "bg-amber-500 dark:bg-amber-400" }
        : priceStatus === "delayed"
          ? { label: "Delayed", dot: "bg-amber-500 dark:bg-amber-400" }
          : priceStatus === "offline"
            ? { label: "Offline", dot: "bg-rose-500 dark:bg-rose-400" }
            : { label: "Syncing…", dot: "bg-fg-subtle animate-pulse" };

  return (
    <div className="space-y-14 pb-10">
      {/* Centered Minimal Institutional Hero */}
      <section className="pt-10 sm:pt-16">
        <div className="mx-auto max-w-3xl text-center">
          <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.6rem] font-extrabold leading-[1.06] tracking-[-0.035em] text-fg">
            Trade Ink markets with AI
          </h1>

          <p className="mx-auto mt-4 max-w-xl text-base sm:text-lg leading-relaxed text-fg-muted">
            Perpetuals, spot liquidity, and an AI trading copilot in one unified terminal on Ink.
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/perp"
              className="inline-flex h-11 items-center justify-center rounded-full bg-[#0F172A] px-6 text-sm font-semibold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#07060A] dark:hover:bg-white/90"
            >
              Start trading
            </Link>
            <Link
              href="/agent"
              className="inline-flex h-11 items-center justify-center rounded-full border border-line bg-panel px-6 text-sm font-semibold text-fg transition hover:border-slate-300 hover:bg-panel-2 dark:border-white/[0.14] dark:bg-white/[0.03] dark:text-white dark:hover:border-white/[0.28] dark:hover:bg-white/[0.07]"
            >
              Chat with Agent
            </Link>
          </div>
        </div>

        {/* Embedded High-Contrast Terminal Preview Frame */}
        <div className="relative mx-auto mt-10 sm:mt-12 max-w-6xl">
          {/* Very subtle restrained atmospheric wash behind frame top (Dark Mode) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-10 left-1/2 -z-10 hidden h-44 w-3/4 -translate-x-1/2 rounded-full bg-[#4A2075]/[0.2] blur-[95px] dark:block"
          />

          <TerminalPreviewFrame />
        </div>
      </section>

      {/* Unified Markets Overview: Perpetuals | Spot | Ink DEX (Live) */}
      <section className="mx-auto max-w-6xl space-y-4">
        <div className="flex flex-col gap-3 border-b border-line lg:flex-row lg:items-end lg:justify-between">
          <div
            role="tablist"
            aria-label="Market categories"
            className="no-scrollbar -mx-4 -mb-px flex flex-nowrap items-center gap-6 overflow-x-auto scroll-px-3 snap-x snap-proximity px-3 sm:mx-0 sm:px-0"
          >
            {(
              [
                { id: "perp", label: "Perpetuals", count: perps.length },
                { id: "spot", label: "Spot", count: spots.length },
                { id: "dex", label: "Ink DEX (Live)", count: dexPairs.length },
              ] as const
            ).map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setTab(t.id)}
                  className={`relative flex shrink-0 snap-start items-center gap-2 whitespace-nowrap pb-3 text-sm sm:text-[15px] transition cursor-pointer ${
                    active ? "font-semibold text-fg" : "font-medium text-fg-muted hover:text-fg"
                  }`}
                >
                  <span>{t.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-medium ${
                      active
                        ? "bg-slate-900/[0.08] text-fg dark:bg-white/[0.1] dark:text-white"
                        : "bg-panel-2 text-fg-subtle dark:bg-white/[0.04]"
                    }`}
                  >
                    {t.count}
                  </span>
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-fg"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pb-2.5">
            {tab === "dex" ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-line bg-panel px-3 py-1.5 text-xs">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    dexIsLive ? "bg-emerald-500 dark:bg-emerald-400" : "bg-amber-500 dark:bg-amber-400"
                  }`}
                />
                <span className="font-medium text-fg">{dexSourceLabel}</span>
                <button
                  type="button"
                  onClick={() => void refetchDex()}
                  disabled={dexFetching}
                  className="ml-1 text-fg-muted transition hover:text-fg disabled:opacity-50 cursor-pointer"
                  title="Refresh Ink DEX feed"
                >
                  {dexFetching ? "Syncing…" : "Refresh"}
                </button>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 rounded-full border border-line bg-panel px-3 py-1.5 text-xs">
                <span className={`h-1.5 w-1.5 rounded-full ${priceStatusPill.dot}`} />
                <span className="font-medium text-fg">{priceStatusPill.label}</span>
                <button
                  type="button"
                  onClick={() => void refetchPrices()}
                  disabled={pricesLoading}
                  className="ml-1 text-fg-muted transition hover:text-fg disabled:opacity-50 cursor-pointer"
                  title="Refresh live market prices"
                >
                  Refresh
                </button>
              </div>
            )}

            <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
              <input
                className="input h-9 rounded-full bg-panel pl-9 pr-3.5 text-xs sm:text-sm"
                placeholder={
                  tab === "dex" ? "Search pair, DEX, or address..." : "Search markets..."
                }
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <svg
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </div>
          </div>
        </div>

        {/* Ink DEX Venue Filter & Sort Strip */}
        {tab === "dex" && (
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto">
              <button
                type="button"
                onClick={() => setDexVenue("all")}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition cursor-pointer ${
                  dexVenue === "all"
                    ? "border-slate-900 bg-slate-900 text-white dark:border-white/[0.2] dark:bg-white/[0.1] dark:text-white"
                    : "border-line bg-panel text-fg-muted hover:text-fg"
                }`}
              >
                All DEXs ({dexPairs.length})
              </button>
              {dexVenues.map((venue) => {
                const active = dexVenue === venue;
                return (
                  <button
                    key={venue}
                    type="button"
                    onClick={() => setDexVenue(venue)}
                    className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition cursor-pointer ${
                      active
                        ? "border-slate-900 bg-slate-900 text-white dark:border-white/[0.2] dark:bg-white/[0.1] dark:text-white"
                        : "border-line bg-panel text-fg-muted hover:text-fg"
                    }`}
                  >
                    {venue}
                  </button>
                );
              })}
            </div>

            <div className="inline-flex items-center gap-1 rounded-full border border-line bg-panel p-0.5 text-xs font-semibold">
              {(
                [
                  { id: "volume", label: "24h Vol" },
                  { id: "liquidity", label: "Liquidity" },
                  { id: "change", label: "24h %" },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setDexSort(s.id)}
                  className={`rounded-full px-2.5 py-1 transition cursor-pointer ${
                    dexSort === s.id
                      ? "bg-slate-900/[0.09] text-fg dark:bg-white/[0.1] dark:text-white"
                      : "text-fg-muted hover:text-fg"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Minimal High-Contrast Markets Table */}
        <div className="overflow-hidden rounded-2xl border border-line bg-panel shadow-[var(--card-shadow)]">
          <div className="overflow-x-auto">
            {tab === "perp" && (
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-line bg-panel-2/60 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle dark:bg-white/[0.02]">
                  <tr>
                    <th className="px-4 py-3">Market</th>
                    <th className="px-4 py-3 text-right">Mark Price</th>
                    <th className="px-4 py-3 text-right">24h Change</th>
                    <th className="px-4 py-3 text-right">8h Funding</th>
                    <th className="px-4 py-3 text-right">Open Interest</th>
                    <th className="px-4 py-3 text-right">24h Volume</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line font-mono tabular-nums">
                  {filteredPerps.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center font-sans text-sm text-fg-subtle">
                        No perpetual markets match &ldquo;{search}&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    filteredPerps.map((m) => {
                      const hasPrice = m.markPrice !== null;
                      const up = (m.change24h ?? 0) >= 0;
                      const dir = ticks[m.id]?.direction ?? "flat";
                      const href = `/perp?market=${encodeURIComponent(m.pair)}`;
                      return (
                        <tr
                          key={m.id}
                          onClick={() => router.push(href)}
                          className="cursor-pointer transition-colors hover:bg-panel-2/75 active:bg-panel-2 dark:hover:bg-white/[0.03] dark:active:bg-white/[0.05]"
                        >
                          <td className="px-4 py-3.5 font-sans">
                            <Link
                              href={href}
                              onClick={(e) => e.stopPropagation()}
                              className="flex items-center gap-3"
                            >
                              <PairLogo logo={m.logo} symbol={m.base} padded={m.logoPadded} size={30} />
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-fg">{m.pair}</span>
                                  <span className="rounded border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] font-medium text-fg-muted dark:bg-white/[0.04]">
                                    {m.maxLeverage}x
                                  </span>
                                </div>
                                <div className="text-xs text-fg-subtle">{m.name}</div>
                              </div>
                            </Link>
                          </td>
                          <td
                            className={`px-4 py-3.5 text-right font-semibold transition-colors duration-300 ${
                              dir === "up"
                                ? "text-up"
                                : dir === "down"
                                  ? "text-down"
                                  : "text-fg"
                            }`}
                          >
                            {hasPrice ? (
                              `$${fmtPrice(m.markPrice, m.priceDecimals)}`
                            ) : pricesLoading ? (
                              <span className="inline-block h-4 w-16 animate-pulse rounded bg-panel-2" />
                            ) : (
                              <span className="text-fg-subtle">—</span>
                            )}
                          </td>
                          <td
                            className={`px-4 py-3.5 text-right font-semibold ${
                              m.change24h === null ? "text-fg-subtle" : up ? "text-up" : "text-down"
                            }`}
                          >
                            {m.change24h !== null ? (
                              `${up ? "+" : ""}${m.change24h.toFixed(2)}%`
                            ) : pricesLoading ? (
                              <span className="inline-block h-4 w-12 animate-pulse rounded bg-panel-2" />
                            ) : (
                              "—"
                            )}
                          </td>
                          <td
                            className={`px-4 py-3.5 text-right text-xs font-medium ${
                              m.fundingRate8h === null
                                ? "text-fg-subtle"
                                : m.fundingRate8h >= 0
                                  ? "text-up"
                                  : "text-down"
                            }`}
                          >
                            {m.fundingRate8h !== null ? (
                              `${m.fundingRate8h >= 0 ? "+" : ""}${m.fundingRate8h.toFixed(4)}%`
                            ) : pricesLoading ? (
                              <span className="inline-block h-3.5 w-14 animate-pulse rounded bg-panel-2" />
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right text-fg-muted">
                            {m.openInterestUsd !== null ? (
                              fmtCompactUsd(m.openInterestUsd)
                            ) : pricesLoading ? (
                              <span className="inline-block h-4 w-14 animate-pulse rounded bg-panel-2" />
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right text-fg-muted">
                            {m.volume24hUsd !== null ? (
                              fmtCompactUsd(m.volume24hUsd)
                            ) : pricesLoading ? (
                              <span className="inline-block h-4 w-14 animate-pulse rounded bg-panel-2" />
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right font-sans">
                            <Link
                              href={href}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center justify-center rounded-full border border-line bg-panel-2 px-3.5 py-1 text-xs font-semibold text-fg transition hover:border-slate-300 hover:bg-slate-200/70 dark:border-white/[0.12] dark:bg-white/[0.04] dark:hover:border-white/[0.26] dark:hover:bg-white/[0.09]"
                            >
                              Trade
                            </Link>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}

            {tab === "spot" && (
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-line bg-panel-2/60 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle dark:bg-white/[0.02]">
                  <tr>
                    <th className="px-4 py-3">Market</th>
                    <th className="px-4 py-3 text-right">Price</th>
                    <th className="px-4 py-3 text-right">24h Change</th>
                    <th className="px-4 py-3 text-right">24h High / Low</th>
                    <th className="px-4 py-3 text-right">24h Volume</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line font-mono tabular-nums">
                  {filteredSpot.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center font-sans text-sm text-fg-subtle">
                        No spot markets match &ldquo;{search}&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    filteredSpot.map((m) => {
                      const hasPrice = m.price !== null;
                      const up = (m.change24h ?? 0) >= 0;
                      const dir = ticks[m.id]?.direction ?? "flat";
                      const href = `/spot?market=${encodeURIComponent(m.id)}`;
                      return (
                        <tr
                          key={m.id}
                          onClick={() => router.push(href)}
                          className="cursor-pointer transition-colors hover:bg-panel-2/75 active:bg-panel-2 dark:hover:bg-white/[0.03] dark:active:bg-white/[0.05]"
                        >
                          <td className="px-4 py-3.5 font-sans">
                            <Link
                              href={href}
                              onClick={(e) => e.stopPropagation()}
                              className="flex items-center gap-3"
                            >
                              <PairLogo logo={m.logo} symbol={m.base} padded={m.logoPadded} size={30} />
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-fg">{m.pair}</span>
                                  <span className="rounded border border-line bg-panel-2 px-1.5 py-0.5 text-[10px] font-medium text-fg-muted dark:bg-white/[0.04]">
                                    {m.category}
                                  </span>
                                </div>
                                <div className="text-xs text-fg-subtle">{m.name}</div>
                              </div>
                            </Link>
                          </td>
                          <td
                            className={`px-4 py-3.5 text-right font-semibold transition-colors duration-300 ${
                              dir === "up"
                                ? "text-up"
                                : dir === "down"
                                  ? "text-down"
                                  : "text-fg"
                            }`}
                          >
                            {hasPrice ? (
                              `$${fmtPrice(m.price, m.priceDecimals)}`
                            ) : pricesLoading ? (
                              <span className="inline-block h-4 w-16 animate-pulse rounded bg-panel-2" />
                            ) : (
                              <span className="text-fg-subtle">—</span>
                            )}
                          </td>
                          <td
                            className={`px-4 py-3.5 text-right font-semibold ${
                              m.change24h === null ? "text-fg-subtle" : up ? "text-up" : "text-down"
                            }`}
                          >
                            {m.change24h !== null ? (
                              `${up ? "+" : ""}${m.change24h.toFixed(2)}%`
                            ) : pricesLoading ? (
                              <span className="inline-block h-4 w-12 animate-pulse rounded bg-panel-2" />
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right text-xs text-fg-muted">
                            {m.high24h !== null && m.low24h !== null ? (
                              `$${fmtPrice(m.high24h, m.priceDecimals)} / $${fmtPrice(m.low24h, m.priceDecimals)}`
                            ) : pricesLoading ? (
                              <span className="inline-block h-3.5 w-24 animate-pulse rounded bg-panel-2" />
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right text-fg-muted">
                            {m.volume24hUsd !== null ? (
                              fmtCompactUsd(m.volume24hUsd)
                            ) : pricesLoading ? (
                              <span className="inline-block h-4 w-14 animate-pulse rounded bg-panel-2" />
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right font-sans">
                            <Link
                              href={href}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center justify-center rounded-full border border-line bg-panel-2 px-3.5 py-1 text-xs font-semibold text-fg transition hover:border-slate-300 hover:bg-slate-200/70 dark:border-white/[0.12] dark:bg-white/[0.04] dark:hover:border-white/[0.26] dark:hover:bg-white/[0.09]"
                            >
                              Trade
                            </Link>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}

            {tab === "dex" && (
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-line bg-panel-2/60 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle dark:bg-white/[0.02]">
                  <tr>
                    <th className="px-4 py-3">Ink DEX Pair (Read-Only)</th>
                    <th className="px-4 py-3">DEX</th>
                    <th className="px-4 py-3 text-right">Price (USD)</th>
                    <th className="px-4 py-3 text-right">24h Change</th>
                    <th className="px-4 py-3 text-right">24h Volume</th>
                    <th className="px-4 py-3 text-right">Liquidity</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line font-mono tabular-nums">
                  {dexLoading ? (
                    Array.from({ length: 8 }).map((_, idx) => (
                      <tr key={`dex-skel-${idx}`}>
                        <td colSpan={7} className="px-4 py-3.5">
                          <div className="h-6 animate-pulse rounded-lg bg-panel-2/70" />
                        </td>
                      </tr>
                    ))
                  ) : filteredDex.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center font-sans text-sm text-fg-subtle">
                        No Ink DEX pairs match &ldquo;{search || dexVenue}&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    filteredDex.map((p) => {
                      const liveOverride = p.source === "fallback" ? getLivePrice(p.baseSymbol) : undefined;
                      const displayPrice = p.priceUsd > 0 ? p.priceUsd : (liveOverride?.price ?? null);
                      const displayChange =
                        p.priceUsd > 0 ? p.change24h : (liveOverride ? liveOverride.change24h : null);
                      const up = (displayChange ?? 0) >= 0;
                      const { priceDecimals } = computePricePrecision(displayPrice ?? 1);
                      const href = `/spot?market=${encodeURIComponent(p.id)}`;
                      return (
                        <tr
                          key={p.id}
                          onClick={() => router.push(href)}
                          className="cursor-pointer transition-colors hover:bg-panel-2/75 active:bg-panel-2 dark:hover:bg-white/[0.03] dark:active:bg-white/[0.05]"
                        >
                          <td className="px-4 py-3.5 font-sans">
                            <div className="flex items-center gap-3">
                              <PairLogo
                                logo={p.logo}
                                symbol={p.baseSymbol}
                                padded={p.logoPadded}
                                size={30}
                              />
                              <div className="min-w-0">
                                <Link
                                  href={href}
                                  onClick={(e) => e.stopPropagation()}
                                  className="font-semibold text-fg hover:underline"
                                >
                                  {p.pair}
                                </Link>
                                <div className="flex items-center gap-2 text-xs text-fg-subtle">
                                  <span className="truncate">{p.baseName}</span>
                                  <span>·</span>
                                  <a
                                    href={p.explorerUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="font-mono hover:text-fg-muted hover:underline"
                                  >
                                    {shortAddress(p.pairAddress, 4)} ↗
                                  </a>
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 font-sans">
                            <span className="inline-flex items-center rounded-full border border-line bg-panel-2 px-2.5 py-0.5 text-xs font-medium text-fg-muted dark:bg-white/[0.04]">
                              {p.dexName}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right font-semibold text-fg">
                            {displayPrice !== null ? `$${fmtPrice(displayPrice, priceDecimals)}` : "—"}
                          </td>
                          <td
                            className={`px-4 py-3.5 text-right font-semibold ${
                              displayChange === null ? "text-fg-subtle" : up ? "text-up" : "text-down"
                            }`}
                          >
                            {displayChange !== null
                              ? `${up ? "+" : ""}${displayChange.toFixed(2)}%`
                              : "—"}
                          </td>
                          <td className="px-4 py-3.5 text-right text-fg-muted">
                            {p.volume24hUsd > 0 ? fmtCompactUsd(p.volume24hUsd) : "—"}
                          </td>
                          <td className="px-4 py-3.5 text-right text-fg-muted">
                            {p.liquidityUsd > 0 ? fmtCompactUsd(p.liquidityUsd) : "—"}
                          </td>
                          <td className="px-4 py-3.5 text-right font-sans">
                            <div className="inline-flex items-center gap-1.5">
                              <Link
                                href={href}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center justify-center rounded-full border border-line bg-panel-2 px-3 py-1 text-xs font-semibold text-fg transition hover:border-slate-300 dark:border-white/[0.12] dark:bg-white/[0.04] dark:hover:border-white/[0.26]"
                              >
                                Chart
                              </Link>
                              <Link
                                href="/swap"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center justify-center rounded-full border border-line px-3 py-1 text-xs font-medium text-fg-muted transition hover:border-slate-300 hover:text-fg dark:hover:border-white/[0.2]"
                              >
                                Swap
                              </Link>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * Framed high-contrast preview window of the Inktus Perp terminal.
 * Adapts cleanly across Light Mode (#FFFFFF / #E2E8F0) and Dark Mode (#0B0B0F / white/8%).
 * Clicking anywhere opens `/perp`.
 */
function TerminalPreviewFrame() {
  const { perps, tickSeq, isLoading, status } = useLiveMarkets();
  const ethPerp = perps[0];
  const liveMark = ethPerp.markPrice;
  const isUp = (ethPerp.change24h ?? 0) >= 0;

  // Derived purely from live ETH mark price (zero hardcoded entry or liquidation values)
  const previewMargin = 1_000;
  const previewNotional = 10_000;
  const previewSizeEth = liveMark !== null && liveMark > 0 ? previewNotional / liveMark : null;
  const previewEstLiq = liveMark !== null && liveMark > 0 ? liveMark * 0.905 : null;
  const livePosEntry = liveMark !== null && liveMark > 0 ? liveMark / Math.max(0.5, 1 + (ethPerp.change24h ?? 0) / 200) : null;
  const livePosSize = livePosEntry !== null && livePosEntry > 0 ? 6_500 / livePosEntry : null;
  const livePosPnl =
    liveMark !== null && livePosEntry !== null && livePosSize !== null
      ? (liveMark - livePosEntry) * livePosSize
      : null;
  const livePosRoe = livePosPnl !== null ? (livePosPnl / 650) * 100 : null;

  const candles = useMemo(
    () => buildMockCandles(ethPerp.seed, ethPerp.markPrice, ethPerp.change24h, "15m", 46),
    [ethPerp.seed, ethPerp.markPrice, ethPerp.change24h],
  );
  const book = useMemo(
    () => buildMockOrderbook(ethPerp.seed, ethPerp.markPrice, ethPerp.tickSize, 6, tickSeq),
    [ethPerp.seed, ethPerp.markPrice, ethPerp.tickSize, tickSeq],
  );

  // Chart geometry
  const W = 640;
  const H = 268;
  const PAD_L = 10;
  const PAD_R = 64;
  const PAD_T = 14;
  const PAD_B = 22;
  const VOL_H = 40;
  const plotW = W - PAD_L - PAD_R;
  const pricePlotH = H - PAD_T - PAD_B - VOL_H - 8;
  const volTopY = PAD_T + pricePlotH + 8;

  const { minPrice, maxPrice, maxVol } = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    let mv = 0;
    for (const c of candles) {
      if (c.low < lo) lo = c.low;
      if (c.high > hi) hi = c.high;
      if (c.volume > mv) mv = c.volume;
    }
    const pad = (hi - lo) * 0.1 || 1;
    return { minPrice: lo - pad, maxPrice: hi + pad, maxVol: mv > 0 ? mv : 1 };
  }, [candles]);

  const n = candles.length;
  const stepW = plotW / Math.max(1, n);
  const candleW = Math.max(4, Math.min(10, stepW * 0.62));
  const xAt = (i: number) => PAD_L + i * stepW + stepW / 2;
  const yPrice = (p: number) =>
    PAD_T + ((maxPrice - p) / Math.max(maxPrice - minPrice, 1e-9)) * pricePlotH;

  const last = candles[n - 1];

  return (
    <Link
      href="/perp"
      aria-label={`Open ${ethPerp.pair} Trading Terminal`}
      className="group block overflow-hidden rounded-t-2xl rounded-b-xl border border-line bg-panel shadow-[0_16px_48px_rgba(15,23,42,0.08)] transition-colors duration-200 hover:border-slate-300 dark:shadow-[0_24px_80px_rgba(0,0,0,0.72)] dark:hover:border-white/[0.18]"
    >
      {/* Top Window Chrome & Live Market Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-panel-2/70 px-4 py-2.5 dark:bg-[#0E0E13]">
        <div className="flex flex-wrap items-center gap-3 sm:gap-5">
          <div className="hidden items-center gap-1.5 sm:flex" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-white/[0.12]" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-white/[0.12]" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-white/[0.12]" />
          </div>

          <div className="flex items-center gap-2">
            <PairLogo logo={ethPerp.logo} symbol={ethPerp.base} padded={ethPerp.logoPadded} size={22} />
            <span className="font-display text-sm font-bold text-fg">{ethPerp.pair}</span>
            <span className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[10px] font-semibold text-fg-muted dark:bg-white/[0.04]">
              {ethPerp.maxLeverage}x
            </span>
          </div>

          <div className="flex items-baseline gap-2 font-mono tabular-nums text-xs sm:text-sm">
            {liveMark !== null ? (
              <>
                <span className={`font-bold ${isUp ? "text-up" : "text-down"}`}>
                  ${fmtPrice(liveMark, ethPerp.priceDecimals)}
                </span>
                {ethPerp.change24h !== null && (
                  <span className={`text-xs font-semibold ${isUp ? "text-up" : "text-down"}`}>
                    {isUp ? "+" : ""}
                    {ethPerp.change24h.toFixed(2)}%
                  </span>
                )}
              </>
            ) : isLoading ? (
              <span className="inline-block h-4 w-24 animate-pulse rounded bg-panel-2" />
            ) : (
              <span className="text-fg-subtle">—</span>
            )}
          </div>

          <div className="hidden items-center gap-4 font-mono text-[11px] text-fg-subtle md:flex">
            <span>
              24h Vol <strong className="font-medium text-fg">{fmtCompactUsd(ethPerp.volume24hUsd)}</strong>
            </span>
            <span>
              OI <strong className="font-medium text-fg">{fmtCompactUsd(ethPerp.openInterestUsd)}</strong>
            </span>
            <span>
              Funding{" "}
              <strong
                className={`font-medium ${
                  ethPerp.fundingRate8h === null
                    ? "text-fg-subtle"
                    : ethPerp.fundingRate8h >= 0
                      ? "text-up"
                      : "text-down"
                }`}
              >
                {ethPerp.fundingRate8h !== null
                  ? `${ethPerp.fundingRate8h >= 0 ? "+" : ""}${ethPerp.fundingRate8h.toFixed(4)}%`
                  : "—"}
              </strong>
            </span>
          </div>
        </div>

        <span className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2.5 py-1 text-[11px] font-medium text-fg-muted transition-colors group-hover:border-slate-300 group-hover:text-fg dark:bg-white/[0.03] dark:group-hover:border-white/[0.2] dark:group-hover:text-white">
          Open terminal
          <span aria-hidden="true">↗</span>
        </span>
      </div>

      {/* Main 3-Pane Terminal Body */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Pane 1: ETH-USDC Candlestick Chart */}
        <div className="border-b border-line p-3.5 sm:p-4 lg:col-span-7 lg:border-b-0 lg:border-r">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1 font-mono">
              {(["5m", "15m", "1H", "4H", "1D"] as const).map((tf) => (
                <span
                  key={tf}
                  className={`rounded px-2 py-0.5 font-medium ${
                    tf === "15m"
                      ? "bg-slate-900/[0.08] text-fg dark:bg-white/[0.1] dark:text-white"
                      : "text-fg-subtle"
                  }`}
                >
                  {tf}
                </span>
              ))}
            </div>
            {last && (
              <div className="hidden items-center gap-2.5 font-mono text-[11px] text-fg-subtle sm:flex">
                <span>
                  O <strong className="text-fg">{fmtPrice(last.open, 2)}</strong>
                </span>
                <span>
                  H <strong className="text-up">{fmtPrice(last.high, 2)}</strong>
                </span>
                <span>
                  L <strong className="text-down">{fmtPrice(last.low, 2)}</strong>
                </span>
                <span>
                  C <strong className="text-fg">{fmtPrice(last.close, 2)}</strong>
                </span>
              </div>
            )}
          </div>

          {n === 0 || liveMark === null ? (
            <div className="grid h-[215px] sm:h-[265px] w-full place-items-center rounded-xl border border-dashed border-line/70 bg-panel-2/40 text-xs text-fg-subtle">
              {status === "offline"
                ? "Live market feed offline — click to open terminal"
                : `Syncing live ${ethPerp.pair} price…`}
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="h-[215px] sm:h-[265px] w-full select-none"
              role="img"
              aria-label={`${ethPerp.pair} 15 minute candlestick chart preview`}
            >
              {/* Horizontal gridlines + price axis */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const p = minPrice + (maxPrice - minPrice) * frac;
                const y = yPrice(p);
                return (
                  <g key={frac}>
                    <line
                      x1={PAD_L}
                      x2={W - PAD_R}
                      y1={y}
                      y2={y}
                      className="stroke-line"
                      strokeWidth="1"
                    />
                    <text
                      x={W - PAD_R + 6}
                      y={y + 3.5}
                      className="fill-fg-subtle font-mono text-[9.5px]"
                    >
                      {fmtPrice(p, 2)}
                    </text>
                  </g>
                );
              })}

              {/* Volume separator */}
              <line
                x1={PAD_L}
                x2={W - PAD_R}
                y1={volTopY}
                y2={volTopY}
                className="stroke-line"
                strokeWidth="1"
              />

              {/* Volume bars */}
              {candles.map((c, i) => {
                const up = c.close >= c.open;
                const vh = (c.volume / maxVol) * (VOL_H - 3);
                return (
                  <rect
                    key={`pv-${c.index}`}
                    x={xAt(i) - candleW / 2}
                    y={volTopY + VOL_H - vh}
                    width={candleW}
                    height={Math.max(1.5, vh)}
                    rx="1"
                    fill={up ? "#10b981" : "#f43f5e"}
                    opacity="0.24"
                  />
                );
              })}

              {/* Candlesticks */}
              {candles.map((c, i) => {
                const up = c.close >= c.open;
                const color = up ? "#10b981" : "#f43f5e";
                const x = xAt(i);
                const yHigh = yPrice(c.high);
                const yLow = yPrice(c.low);
                const yOpen = yPrice(c.open);
                const yClose = yPrice(c.close);
                const bodyTop = Math.min(yOpen, yClose);
                const bodyH = Math.max(2, Math.abs(yClose - yOpen));
                return (
                  <g key={`pc-${c.index}`}>
                    <line x1={x} x2={x} y1={yHigh} y2={yLow} stroke={color} strokeWidth="1.2" />
                    <rect
                      x={x - candleW / 2}
                      y={bodyTop}
                      width={candleW}
                      height={bodyH}
                      rx="1"
                      fill={color}
                    />
                  </g>
                );
              })}

              {/* Mark price dashed line + crisp right label */}
              <g>
                <line
                  x1={PAD_L}
                  x2={W - PAD_R}
                  y1={yPrice(liveMark)}
                  y2={yPrice(liveMark)}
                  stroke="rgba(16,185,129,0.55)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <rect
                  x={W - PAD_R + 2}
                  y={yPrice(liveMark) - 8.5}
                  width={PAD_R - 4}
                  height={17}
                  rx="4"
                  fill="#059669"
                />
                <text
                  x={W - PAD_R + 6}
                  y={yPrice(liveMark) + 3}
                  className="fill-white font-mono text-[9.5px] font-bold"
                >
                  {fmtPrice(liveMark, 2)}
                </text>
              </g>

              {/* Minimal X labels */}
              {[0, 15, 30, n - 1].map((idx) => (
                <text
                  key={`px-${idx}`}
                  x={xAt(idx)}
                  y={H - 6}
                  textAnchor={idx === 0 ? "start" : idx === n - 1 ? "end" : "middle"}
                  className="fill-fg-subtle font-mono text-[9.5px]"
                >
                  {candles[idx]?.label ?? ""}
                </text>
              ))}
            </svg>
          )}
        </div>

        {/* Pane 2: Compact Orderbook Ladder (desktop) */}
        <div className="hidden flex-col justify-between border-r border-line p-3 font-mono tabular-nums text-[11px] lg:col-span-2 lg:flex">
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
            <span>Price</span>
            <span>Size</span>
          </div>

          {book.asks.length === 0 ? (
            <div className="my-auto py-8 text-center font-sans text-xs text-fg-subtle">
              {isLoading ? "Loading book…" : "—"}
            </div>
          ) : (
            <>
              <div className="space-y-0.5">
                {book.asks.map((lvl, i) => (
                  <div key={`pa-${i}`} className="relative flex items-center justify-between px-1 py-0.5">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-0 bg-rose-500/[0.1]"
                      style={{ width: `${lvl.depthPct}%` }}
                    />
                    <span className="relative z-10 text-down">{fmtPrice(lvl.price, 2)}</span>
                    <span className="relative z-10 text-fg-muted">{lvl.size.toFixed(2)}</span>
                  </div>
                ))}
              </div>

              <div className="my-1.5 flex items-center justify-between rounded bg-panel-2 px-1.5 py-1">
                <span className={`font-bold ${isUp ? "text-up" : "text-down"}`}>
                  {liveMark !== null ? `$${fmtPrice(liveMark, 2)}` : "—"}
                </span>
                <span className="text-[10px] text-fg-subtle">Mark</span>
              </div>

              <div className="space-y-0.5">
                {book.bids.map((lvl, i) => (
                  <div key={`pb-${i}`} className="relative flex items-center justify-between px-1 py-0.5">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-0 bg-emerald-500/[0.1]"
                      style={{ width: `${lvl.depthPct}%` }}
                    />
                    <span className="relative z-10 text-up">{fmtPrice(lvl.price, 2)}</span>
                    <span className="relative z-10 text-fg-muted">{lvl.size.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Pane 3: Live Long / Short Ticket Preview */}
        <div className="flex flex-col justify-between bg-panel-2/40 p-4 dark:bg-[#0E0E14] lg:col-span-3">
          <div className="space-y-3">
            {/* Long / Short segmented preview */}
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-panel p-1 text-center text-xs font-semibold">
              <span className="rounded-md bg-emerald-600 py-1.5 font-bold text-white dark:bg-emerald-500 dark:text-[#07060A]">
                Long
              </span>
              <span className="rounded-md py-1.5 text-fg-muted">Short</span>
            </div>

            {/* Mode + Leverage bar */}
            <div className="flex items-center justify-between text-[11px]">
              <span className="rounded border border-line bg-panel px-2 py-0.5 font-medium text-fg-muted">
                Cross · Market
              </span>
              <span className="font-mono font-semibold text-fg">10x</span>
            </div>

            <div className="space-y-1.5">
              <div className="relative h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/[0.08]">
                <div className="h-full w-[22%] rounded-full bg-slate-900 dark:bg-white/80" />
                <span className="absolute left-[22%] top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel bg-slate-900 dark:bg-white" />
              </div>
              <div className="flex justify-between font-mono text-[10px] text-fg-subtle">
                <span>1x</span>
                <span className="font-semibold text-fg">10x</span>
                <span>25x</span>
                <span>50x</span>
              </div>
            </div>

            {/* Margin & Size readouts */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-line bg-panel px-2.5 py-2">
                <div className="text-[10px] text-fg-subtle">Margin (USDC)</div>
                <div className="mt-0.5 font-mono text-xs font-semibold text-fg">
                  {fmtPrice(previewMargin, 2)}
                </div>
              </div>
              <div className="rounded-lg border border-line bg-panel px-2.5 py-2">
                <div className="text-[10px] text-fg-subtle">Size (USD)</div>
                <div className="mt-0.5 font-mono text-xs font-semibold text-fg">
                  {fmtPrice(previewNotional, 0)}
                </div>
              </div>
            </div>

            {/* Compact risk breakdown derived live from ETH mark */}
            <div className="space-y-1 rounded-lg border border-line bg-panel/80 p-2.5 font-mono text-[11px]">
              <div className="flex justify-between">
                <span className="font-sans text-fg-subtle">Size</span>
                <span className="text-fg">
                  {previewSizeEth !== null ? `${previewSizeEth.toFixed(3)} ETH` : "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-fg-subtle">Est. Liq.</span>
                <span className="text-amber-600 dark:text-amber-300">
                  {previewEstLiq !== null ? `$${fmtPrice(previewEstLiq, 2)}` : "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-fg-subtle">Fee (0.035%)</span>
                <span className="text-fg-muted">$3.50</span>
              </div>
            </div>
          </div>

          <div className="mt-3 rounded-lg bg-emerald-600 py-2 text-center text-xs font-bold text-white transition group-hover:bg-emerald-500 dark:bg-emerald-500 dark:text-[#07060A] dark:group-hover:bg-emerald-400">
            Open Long {ethPerp.pair}
          </div>
        </div>
      </div>

      {/* Bottom Compact Position Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-panel-2/70 px-4 py-2 font-mono tabular-nums text-[11px] text-fg-muted dark:bg-[#0D0D12]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-sans font-semibold text-fg">Live Preview</span>
          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-up">
            {ethPerp.pair} LONG 10x
          </span>
          <span className="hidden sm:inline">
            Entry {livePosEntry !== null ? `$${fmtPrice(livePosEntry, 2)}` : "—"}
          </span>
          <span className="hidden md:inline">
            Mark {liveMark !== null ? `$${fmtPrice(liveMark, 2)}` : "—"}
          </span>
        </div>
        <span
          className={`font-semibold ${
            livePosPnl === null ? "text-fg-subtle" : livePosPnl >= 0 ? "text-up" : "text-down"
          }`}
        >
          {livePosPnl !== null && livePosRoe !== null
            ? `Est. PnL ${livePosPnl >= 0 ? "+" : "-"}$${fmtPrice(Math.abs(livePosPnl), 2)} (${livePosRoe >= 0 ? "+" : ""}${livePosRoe.toFixed(1)}%)`
            : "—"}
        </span>
      </div>
    </Link>
  );
}
