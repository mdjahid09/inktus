"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { PairLogo } from "@/components/PairLogo";
import { useDexTokens } from "@/hooks/useDexTokens";
import { computePricePrecision } from "@/lib/dexTokens";
import { shortAddress } from "@/lib/format";
import {
  fmtCompactUsd,
  fmtPrice,
  PERP_MARKETS,
  SPOT_MARKETS,
} from "@/lib/showcaseMarkets";

type MarketsTab = "perp" | "spot" | "dex";

export default function MarketsHomePage() {
  const [tab, setTab] = useState<MarketsTab>("perp");
  const [search, setSearch] = useState("");
  const { pairs: dexPairs, source: dexSource, isLive: dexIsLive, isFetching: dexFetching, refetch: refetchDex } =
    useDexTokens();

  const totalPerpVol = useMemo(
    () => PERP_MARKETS.reduce((acc, m) => acc + m.volume24hUsd, 0),
    [],
  );
  const totalOpenInterest = useMemo(
    () => PERP_MARKETS.reduce((acc, m) => acc + m.openInterestUsd, 0),
    [],
  );
  const totalDexLiquidity = useMemo(
    () => dexPairs.reduce((acc, p) => acc + p.liquidityUsd, 0),
    [dexPairs],
  );

  const q = search.trim().toLowerCase();

  const filteredPerps = useMemo(() => {
    if (!q) return PERP_MARKETS;
    return PERP_MARKETS.filter(
      (m) =>
        m.pair.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q),
    );
  }, [q]);

  const filteredSpot = useMemo(() => {
    if (!q) return SPOT_MARKETS;
    return SPOT_MARKETS.filter(
      (m) =>
        m.pair.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q),
    );
  }, [q]);

  const filteredDex = useMemo(() => {
    if (!q) return dexPairs;
    return dexPairs.filter(
      (p) =>
        p.pair.toLowerCase().includes(q) ||
        p.baseName.toLowerCase().includes(q) ||
        p.dexName.toLowerCase().includes(q) ||
        p.pairAddress.toLowerCase().includes(q) ||
        p.baseAddress.toLowerCase().includes(q),
    );
  }, [dexPairs, q]);

  const dexSourceLabel =
    dexSource === "geckoterminal"
      ? "GeckoTerminal Live"
      : dexSource === "dexscreener"
        ? "DexScreener Live"
        : "Ink DEX Snapshot";

  return (
    <div className="space-y-6 pb-8">
      {/* Cinematic Terminal Hero Spotlight */}
      <section className="relative overflow-hidden rounded-2xl border border-[#261542] bg-[#120722]/65 p-5 sm:p-7 backdrop-blur-md shadow-[0_8px_40px_rgba(4,1,10,0.6)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-[#8F3BFF]/18 blur-[90px]"
        />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#8F3BFF]/35 bg-[#8F3BFF]/15 px-3 py-1 text-xs font-semibold text-[#D4B3FF]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#10B981] shadow-[0_0_8px_rgba(16,185,129,0.9)]" />
              Ink L2 Trading Terminal · Perps · Spot · AI Agent
            </div>
            <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
              Perpetuals, Spot &amp; Live Ink DEX Markets
            </h1>
            <p className="text-sm sm:text-base text-[#9D8BB5]">
              Trade up to 50x perpetuals, tokenized equities, and live Ink DEX liquidity with an integrated AI market copilot.
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Link
                href="/perp"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#7B2CBF] to-[#5A189A] px-5 text-sm font-bold text-white shadow-[0_0_22px_rgba(123,44,191,0.45)] transition hover:brightness-110"
              >
                Trade Perpetuals
              </Link>
              <Link
                href="/spot"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-[#2D194E] bg-[#150A27]/85 px-5 text-sm font-semibold text-white transition hover:border-[#8F3BFF]/60 hover:bg-[#1B0B30]"
              >
                Spot Terminal
              </Link>
              <Link
                href="/agent"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-[#8F3BFF]/35 bg-[#8F3BFF]/15 px-5 text-sm font-semibold text-[#E8D9FF] transition hover:border-[#8F3BFF]/70 hover:bg-[#8F3BFF]/25"
              >
                Ask Inktus Agent →
              </Link>
            </div>
          </div>

          {/* Right KPI Tiles */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3 lg:w-[410px] shrink-0">
            <div className="rounded-xl border border-[#261542] bg-[#150A27]/80 p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64557A]">
                24h Perp Vol
              </div>
              <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-white">
                {fmtCompactUsd(totalPerpVol)}
              </div>
              <div className="mt-0.5 text-[11px] font-semibold text-[#10B981]">Up to 50x</div>
            </div>
            <div className="rounded-xl border border-[#261542] bg-[#150A27]/80 p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64557A]">
                Open Interest
              </div>
              <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-white">
                {fmtCompactUsd(totalOpenInterest)}
              </div>
              <div className="mt-0.5 text-[11px] text-[#9D8BB5]">{PERP_MARKETS.length} markets</div>
            </div>
            <div className="rounded-xl border border-[#261542] bg-[#150A27]/80 p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64557A]">
                Ink DEX TVL
              </div>
              <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-white">
                {fmtCompactUsd(totalDexLiquidity)}
              </div>
              <div className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-[#D4B3FF]">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    dexIsLive ? "bg-[#10B981]" : "bg-[#8F3BFF]"
                  }`}
                />
                {dexPairs.length} pools
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Featured Perpetual Markets Cards (Perp First) */}
      <section aria-label="Featured perpetual markets" className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
            Top Perpetual Markets
          </h2>
          <Link
            href="/perp"
            className="text-xs sm:text-sm font-semibold text-[#BC8AFF] transition hover:text-white"
          >
            Open Perp Terminal →
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {PERP_MARKETS.slice(0, 4).map((m) => {
            const up = m.change24h >= 0;
            return (
              <Link
                key={m.id}
                href={`/perp?market=${encodeURIComponent(m.id)}`}
                className="group flex flex-col justify-between gap-3 rounded-2xl border border-[#261542] bg-[#120722]/60 p-4 backdrop-blur-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[#8F3BFF]/50 hover:shadow-[0_4px_25px_rgba(143,59,255,0.14)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <PairLogo logo={m.logo} symbol={m.base} padded={m.logoPadded} size={30} />
                    <div className="min-w-0">
                      <div className="truncate font-display text-base font-extrabold text-white transition group-hover:text-[#D4B3FF]">
                        {m.pair}
                      </div>
                      <div className="truncate text-[11px] text-[#64557A]">{m.name}</div>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md border border-[#8F3BFF]/40 bg-[#8F3BFF]/20 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#D4B3FF]">
                    {m.maxLeverage}x
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono text-lg font-extrabold text-white">
                    ${fmtPrice(m.markPrice, m.priceDecimals)}
                  </span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono text-xs font-bold ${
                      up
                        ? "border border-[#10B981]/30 bg-[#10B981]/15 text-[#10B981]"
                        : "border border-[#F43F5E]/30 bg-[#F43F5E]/15 text-[#F43F5E]"
                    }`}
                  >
                    {up ? "+" : ""}
                    {m.change24h.toFixed(2)}%
                  </span>
                </div>

                <div className="flex items-center justify-between border-t border-[#261542]/80 pt-2.5 font-mono text-[11px] text-[#9D8BB5]">
                  <span>Vol {fmtCompactUsd(m.volume24hUsd)}</span>
                  <span className={m.fundingRate8h >= 0 ? "text-[#10B981]" : "text-[#F43F5E]"}>
                    FR {m.fundingRate8h >= 0 ? "+" : ""}
                    {m.fundingRate8h.toFixed(4)}%
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Unified Markets Table: Perpetuals | Spot | Ink DEX (Live) */}
      <section className="space-y-3">
        <div className="flex flex-col gap-3 border-b border-[#23143B] lg:flex-row lg:items-end lg:justify-between">
          <div
            role="tablist"
            aria-label="Market categories"
            className="no-scrollbar -mx-4 -mb-px flex flex-nowrap items-center gap-6 overflow-x-auto scroll-px-3 snap-x snap-proximity px-3 sm:mx-0 sm:px-0"
          >
            {(
              [
                { id: "perp", label: "Perpetuals", count: PERP_MARKETS.length },
                { id: "spot", label: "Spot", count: SPOT_MARKETS.length },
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
                  className={`relative flex shrink-0 snap-start items-center gap-2 whitespace-nowrap pb-3.5 text-[15px] sm:text-base transition cursor-pointer ${
                    active ? "font-bold text-white" : "font-medium text-[#9D8BB5] hover:text-white"
                  }`}
                >
                  <span>{t.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                      active
                        ? "border border-[#8F3BFF]/40 bg-[#8F3BFF]/20 text-[#D4B3FF]"
                        : "bg-[#150A27] text-[#64557A]"
                    }`}
                  >
                    {t.count}
                  </span>
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2.5px] rounded-full bg-[#8F3BFF] shadow-[0_0_12px_rgba(143,59,255,0.8)]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pb-2.5">
            {tab === "dex" && (
              <div className="inline-flex items-center gap-2 rounded-full border border-[#2D194E] bg-[#150A27]/90 px-3 py-1.5 text-xs">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    dexIsLive
                      ? "bg-[#10B981] shadow-[0_0_8px_rgba(16,185,129,0.85)]"
                      : "bg-[#8F3BFF]"
                  }`}
                />
                <span className="font-semibold text-[#D4B3FF]">{dexSourceLabel}</span>
                <button
                  type="button"
                  onClick={() => void refetchDex()}
                  disabled={dexFetching}
                  className="ml-1 text-[#9D8BB5] transition hover:text-white disabled:opacity-50 cursor-pointer"
                  title="Refresh Ink DEX feed"
                >
                  {dexFetching ? "Syncing…" : "Refresh"}
                </button>
              </div>
            )}

            <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
              <input
                className="input h-10 rounded-full border-[#2D194E] bg-[#150A27] pl-10 pr-3.5 text-sm text-white placeholder:text-[#64557A] focus:border-[#8F3BFF]"
                placeholder={
                  tab === "dex" ? "Search pair, DEX, or address..." : "Search markets..."
                }
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <svg
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64557A]"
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

        {/* Table Surface */}
        <div className="overflow-hidden rounded-2xl border border-[#261542] bg-[#120722]/60 backdrop-blur-sm">
          <div className="overflow-x-auto">
            {tab === "perp" && (
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-[#261542] bg-[#150A27]/70 text-xs font-semibold uppercase tracking-wider text-[#64557A]">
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
                <tbody className="divide-y divide-[#261542]/70 font-mono">
                  {filteredPerps.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center font-sans text-sm text-[#64557A]">
                        No perpetual markets match &ldquo;{search}&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    filteredPerps.map((m) => {
                      const up = m.change24h >= 0;
                      return (
                        <tr key={m.id} className="transition hover:bg-[#150A27]/70">
                          <td className="px-4 py-3.5 font-sans">
                            <Link
                              href={`/perp?market=${encodeURIComponent(m.id)}`}
                              className="flex items-center gap-3"
                            >
                              <PairLogo logo={m.logo} symbol={m.base} padded={m.logoPadded} size={32} />
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-white hover:text-[#D4B3FF]">{m.pair}</span>
                                  <span className="rounded border border-[#8F3BFF]/40 bg-[#8F3BFF]/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#D4B3FF]">
                                    {m.maxLeverage}x
                                  </span>
                                </div>
                                <div className="text-xs text-[#64557A]">{m.name}</div>
                              </div>
                            </Link>
                          </td>
                          <td className="px-4 py-3.5 text-right font-bold text-white">
                            ${fmtPrice(m.markPrice, m.priceDecimals)}
                          </td>
                          <td
                            className={`px-4 py-3.5 text-right font-bold ${
                              up ? "text-[#10B981]" : "text-[#F43F5E]"
                            }`}
                          >
                            {up ? "+" : ""}
                            {m.change24h.toFixed(2)}%
                          </td>
                          <td
                            className={`px-4 py-3.5 text-right text-xs font-semibold ${
                              m.fundingRate8h >= 0 ? "text-[#10B981]" : "text-[#F43F5E]"
                            }`}
                          >
                            {m.fundingRate8h >= 0 ? "+" : ""}
                            {m.fundingRate8h.toFixed(4)}%
                          </td>
                          <td className="px-4 py-3.5 text-right text-[#9D8BB5]">
                            {fmtCompactUsd(m.openInterestUsd)}
                          </td>
                          <td className="px-4 py-3.5 text-right text-[#9D8BB5]">
                            {fmtCompactUsd(m.volume24hUsd)}
                          </td>
                          <td className="px-4 py-3.5 text-right font-sans">
                            <Link
                              href={`/perp?market=${encodeURIComponent(m.id)}`}
                              className="btn-primary px-4 py-1.5 text-xs"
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
                <thead className="border-b border-[#261542] bg-[#150A27]/70 text-xs font-semibold uppercase tracking-wider text-[#64557A]">
                  <tr>
                    <th className="px-4 py-3">Market</th>
                    <th className="px-4 py-3 text-right">Price</th>
                    <th className="px-4 py-3 text-right">24h Change</th>
                    <th className="px-4 py-3 text-right">24h High / Low</th>
                    <th className="px-4 py-3 text-right">24h Volume</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#261542]/70 font-mono">
                  {filteredSpot.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center font-sans text-sm text-[#64557A]">
                        No spot markets match &ldquo;{search}&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    filteredSpot.map((m) => {
                      const up = m.change24h >= 0;
                      return (
                        <tr key={m.id} className="transition hover:bg-[#150A27]/70">
                          <td className="px-4 py-3.5 font-sans">
                            <Link
                              href={`/spot?market=${encodeURIComponent(m.id)}`}
                              className="flex items-center gap-3"
                            >
                              <PairLogo logo={m.logo} symbol={m.base} padded={m.logoPadded} size={32} />
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-white hover:text-[#D4B3FF]">{m.pair}</span>
                                  <span className="rounded border border-[#2D194E] bg-[#150A27] px-1.5 py-0.5 text-[10px] font-semibold text-[#9D8BB5]">
                                    {m.category}
                                  </span>
                                </div>
                                <div className="text-xs text-[#64557A]">{m.name}</div>
                              </div>
                            </Link>
                          </td>
                          <td className="px-4 py-3.5 text-right font-bold text-white">
                            ${fmtPrice(m.price, m.priceDecimals)}
                          </td>
                          <td
                            className={`px-4 py-3.5 text-right font-bold ${
                              up ? "text-[#10B981]" : "text-[#F43F5E]"
                            }`}
                          >
                            {up ? "+" : ""}
                            {m.change24h.toFixed(2)}%
                          </td>
                          <td className="px-4 py-3.5 text-right text-xs text-[#9D8BB5]">
                            ${fmtPrice(m.high24h, m.priceDecimals)} / ${fmtPrice(m.low24h, m.priceDecimals)}
                          </td>
                          <td className="px-4 py-3.5 text-right text-[#9D8BB5]">
                            {fmtCompactUsd(m.volume24hUsd)}
                          </td>
                          <td className="px-4 py-3.5 text-right font-sans">
                            <Link
                              href={`/spot?market=${encodeURIComponent(m.id)}`}
                              className="btn-primary px-4 py-1.5 text-xs"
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
                <thead className="border-b border-[#261542] bg-[#150A27]/70 text-xs font-semibold uppercase tracking-wider text-[#64557A]">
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
                <tbody className="divide-y divide-[#261542]/70 font-mono">
                  {filteredDex.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center font-sans text-sm text-[#64557A]">
                        No Ink DEX pairs match &ldquo;{search}&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    filteredDex.map((p) => {
                      const up = p.change24h >= 0;
                      const { priceDecimals } = computePricePrecision(p.priceUsd);
                      return (
                        <tr key={p.id} className="transition hover:bg-[#150A27]/70">
                          <td className="px-4 py-3.5 font-sans">
                            <div className="flex items-center gap-3">
                              <PairLogo
                                logo={p.logo}
                                symbol={p.baseSymbol}
                                padded={p.logoPadded}
                                size={32}
                              />
                              <div className="min-w-0">
                                <Link
                                  href={`/spot?market=${encodeURIComponent(p.id)}`}
                                  className="font-bold text-white hover:text-[#D4B3FF]"
                                >
                                  {p.pair}
                                </Link>
                                <div className="flex items-center gap-2 text-xs text-[#64557A]">
                                  <span className="truncate">{p.baseName}</span>
                                  <span>·</span>
                                  <a
                                    href={p.explorerUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-mono hover:text-[#BC8AFF] hover:underline"
                                  >
                                    {shortAddress(p.pairAddress, 4)} ↗
                                  </a>
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 font-sans">
                            <span className="inline-flex items-center rounded-full border border-[#8F3BFF]/35 bg-[#8F3BFF]/15 px-2.5 py-0.5 text-xs font-semibold text-[#D4B3FF]">
                              {p.dexName}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right font-bold text-white">
                            ${fmtPrice(p.priceUsd, priceDecimals)}
                          </td>
                          <td
                            className={`px-4 py-3.5 text-right font-bold ${
                              up ? "text-[#10B981]" : "text-[#F43F5E]"
                            }`}
                          >
                            {up ? "+" : ""}
                            {p.change24h.toFixed(2)}%
                          </td>
                          <td className="px-4 py-3.5 text-right text-[#9D8BB5]">
                            {fmtCompactUsd(p.volume24hUsd)}
                          </td>
                          <td className="px-4 py-3.5 text-right text-[#9D8BB5]">
                            {fmtCompactUsd(p.liquidityUsd)}
                          </td>
                          <td className="px-4 py-3.5 text-right font-sans">
                            <div className="inline-flex items-center gap-1.5">
                              <Link
                                href={`/spot?market=${encodeURIComponent(p.id)}`}
                                className="btn-primary px-3.5 py-1.5 text-xs"
                              >
                                Chart
                              </Link>
                              <Link
                                href="/swap"
                                className="rounded-xl border border-[#2D194E] bg-[#150A27] px-3 py-1.5 text-xs font-semibold text-[#9D8BB5] transition hover:border-[#8F3BFF]/60 hover:text-white"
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
