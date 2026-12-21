"use client";

import Link from "next/link";
import { useMemo, useRef, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PairLogo } from "@/components/PairLogo";
import { ProtocolVolumeChart } from "@/components/ProtocolVolumeChart";
import { explorerAddress, inkMainnet } from "@/lib/chains";
import { formatTaxBps, shortAddress, timeAgo } from "@/lib/format";
import {
  buildVolumeBuckets,
  formatQuoteMetric,
  formatStatsUsd,
  getTimeframeCutoff,
  type ProtocolStatsResponse,
  type StatsTimeframe,
} from "@/lib/protocolStats";

const TIMEFRAMES: Array<{ id: StatsTimeframe; label: string }> = [
  { id: "1D", label: "1D" },
  { id: "7D", label: "7D" },
  { id: "30D", label: "30D" },
  { id: "ALL", label: "All" },
];

async function fetchProtocolStats(forceRefresh = false): Promise<ProtocolStatsResponse> {
  const url = forceRefresh ? "/api/protocol-stats?refresh=1" : "/api/protocol-stats";
  const res = await fetch(url, { cache: "no-store" });
  const json = (await res.json().catch(() => null)) as
    | (ProtocolStatsResponse & { error?: undefined })
    | { error?: string }
    | null;
  if (!res.ok || !json || ("error" in json && json.error)) {
    throw new Error((json && "error" in json && json.error) || "Failed to load Ink Mainnet protocol stats.");
  }
  return json as ProtocolStatsResponse;
}

export default function StatsPage() {
  const [timeframe, setTimeframe] = useState<StatsTimeframe>("ALL");
  const [selectedQuote, setSelectedQuote] = useState<string>("all"); // "all" or lowercase quote address
  const [chartUnit, setChartUnit] = useState<"usd" | "quote">("usd");
  const [pairMenuOpen, setPairMenuOpen] = useState(false);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  const pairMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pairMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pairMenuRef.current && !pairMenuRef.current.contains(e.target as Node)) {
        setPairMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPairMenuOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [pairMenuOpen]);

  const { data, isLoading, isError, error, refetch } = useQuery<ProtocolStatsResponse, Error>({
    queryKey: ["inktus-protocol-stats-57073"],
    queryFn: () => fetchProtocolStats(false),
    staleTime: 15_000,
    refetchInterval: 30_000,
    retry: 1,
  });

  const handleManualRefresh = async () => {
    setIsManualRefreshing(true);
    try {
      await fetchProtocolStats(true);
      await refetch();
    } catch {
      // handled by query state
    } finally {
      setIsManualRefreshing(false);
    }
  };

  const activeQuoteObj = useMemo(() => {
    if (!data || selectedQuote === "all") return null;
    return data.quotes.find((q) => q.address.toLowerCase() === selectedQuote) ?? null;
  }, [data, selectedQuote]);

  // Reset chart unit back to USD whenever switching back to "All pairs"
  useEffect(() => {
    if (selectedQuote === "all" && chartUnit !== "usd") {
      setChartUnit("usd");
    }
  }, [selectedQuote, chartUnit]);

  // Compute pair-filtered all-time totals, 24h totals, active timeframe metrics, and chart buckets
  const computed = useMemo(() => {
    if (!data) return null;

    const nowSec = Math.floor(data.meta.updatedAt / 1000);
    const cutoff24h = nowSec - 86_400;
    const tfCutoff = getTimeframeCutoff(timeframe, nowSec);

    const pools =
      selectedQuote === "all"
        ? data.pools
        : data.pools.filter((p) => p.quoteCurrency.toLowerCase() === selectedQuote);

    const swaps =
      selectedQuote === "all"
        ? data.swaps
        : data.swaps.filter((s) => s.quoteCurrency.toLowerCase() === selectedQuote);

    const singleQuotePriceMissing =
      activeQuoteObj !== null && activeQuoteObj.priceUsd === null;

    const sumMetrics = (list: typeof swaps) => {
      let volUsd = 0;
      let buyVolUsd = 0;
      let sellVolUsd = 0;
      let volQuote = 0;
      let buyVolQuote = 0;
      let sellVolQuote = 0;
      let lpUsd = 0;
      let lpQuote = 0;
      let platformUsd = 0;
      let platformQuote = 0;
      let creatorUsd = 0;
      let creatorQuote = 0;
      let buyCount = 0;
      let sellCount = 0;
      let anyMissingUsd = false;
      const activePoolIds = new Set<string>();

      for (const s of list) {
        activePoolIds.add(s.poolId.toLowerCase());
        volQuote += s.volumeQuote;
        lpQuote += s.lpFeeQuote;
        platformQuote += s.platformQuote;
        creatorQuote += s.creatorQuote;
        if (s.isBuy) {
          buyCount += 1;
          buyVolQuote += s.volumeQuote;
        } else {
          sellCount += 1;
          sellVolQuote += s.volumeQuote;
        }

        if (s.volumeUsd !== null) {
          volUsd += s.volumeUsd;
          if (s.isBuy) buyVolUsd += s.volumeUsd;
          else sellVolUsd += s.volumeUsd;
          lpUsd += s.lpFeeUsd ?? 0;
          platformUsd += s.platformUsd ?? 0;
          creatorUsd += s.creatorUsd ?? 0;
        } else {
          anyMissingUsd = true;
        }
      }

      const usdValid = !singleQuotePriceMissing && (!anyMissingUsd || volUsd > 0 || list.length === 0);
      return {
        swaps: list.length,
        buyCount,
        sellCount,
        activePools: activePoolIds.size,
        volQuote,
        buyVolQuote,
        sellVolQuote,
        lpQuote,
        platformQuote,
        creatorQuote,
        hookQuote: platformQuote + creatorQuote,
        volUsd: usdValid ? volUsd : null,
        buyVolUsd: usdValid ? buyVolUsd : null,
        sellVolUsd: usdValid ? sellVolUsd : null,
        lpUsd: usdValid ? lpUsd : null,
        platformUsd: usdValid ? platformUsd : null,
        creatorUsd: usdValid ? creatorUsd : null,
        hookUsd: usdValid ? platformUsd + creatorUsd : null,
      };
    };

    const allAgg = sumMetrics(swaps);
    const h24Agg = sumMetrics(swaps.filter((s) => s.ts >= cutoff24h));
    const tfSwaps = timeframe === "ALL" ? swaps : swaps.filter((s) => s.ts >= tfCutoff);
    const tfAgg = sumMetrics(tfSwaps);

    // Include explicitly collected LP fees if pools had collected > swap estimates
    if (selectedQuote === "all" && data.allTime.lpFeesUsd !== null && allAgg.lpUsd !== null) {
      allAgg.lpUsd = Math.max(allAgg.lpUsd, data.allTime.lpFeesUsd);
    }

    const earliestPoolTs = pools.reduce(
      (min, p) => (p.launchedAt > 0 && p.launchedAt < min ? p.launchedAt : min),
      Infinity,
    );

    const effectiveChartUnit: "usd" | "quote" =
      selectedQuote !== "all" && (chartUnit === "quote" || singleQuotePriceMissing) ? "quote" : "usd";

    const buckets = buildVolumeBuckets(
      tfSwaps,
      timeframe,
      nowSec,
      effectiveChartUnit,
      Number.isFinite(earliestPoolTs) ? earliestPoolTs : undefined,
    );

    const uniqueCreators = new Set(pools.map((p) => p.creator.toLowerCase())).size;
    const tradedPools = pools.filter((p) => p.swapCount > 0).length;

    return {
      pools,
      allAgg,
      h24Agg,
      tfAgg,
      buckets,
      uniqueCreators,
      tradedPools,
      effectiveChartUnit,
      singleQuotePriceMissing,
    };
  }, [data, selectedQuote, activeQuoteObj, timeframe, chartUnit]);

  const activeQuotesWithPools = useMemo(() => {
    if (!data) return [];
    return data.quotes.filter((q) => q.poolCount > 0 || q.swapCount > 0);
  }, [data]);

  const sourceLabel =
    data?.meta.dataSource === "rpc"
      ? "Ink RPC"
      : data?.meta.dataSource === "blockscout"
        ? "Blockscout"
        : "RPC + Blockscout";

  return (
    <div className="space-y-6 pb-8">
      {/* Top Header + Live Meta Strip */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-fg">
              Protocol Stats
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-2.5 py-1 text-xs font-semibold text-fg-muted">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Ink Mainnet · 57073
            </span>
            {data && (
              <span className="rounded-full border border-line bg-panel-2 px-2.5 py-1 font-mono text-xs text-fg-subtle">
                Block #{data.meta.latestBlock.toLocaleString()}
              </span>
            )}
            {data?.meta.partial && (
              <button
                type="button"
                disabled={isManualRefreshing}
                onClick={() => void handleManualRefresh()}
                title="Some historical blocks are still catching up after an upstream RPC/explorer hiccup. Click to retry full sync."
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/8 px-2.5 py-1 text-xs font-medium text-amber-700 transition hover:bg-amber-500/15 disabled:opacity-50 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-300/90 cursor-pointer"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500/80" />
                <span>Partial sync · Retry</span>
              </button>
            )}
          </div>
          <p className="mt-1.5 text-sm text-fg-muted">
            Live on-chain metrics indexed directly from Inktus v4 contracts on Ink Mainnet.
          </p>
        </div>

        {/* Right controls: Pair filter + Timeframe selector + Refresh */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Pair / Quote filter dropdown */}
          <div ref={pairMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setPairMenuOpen((v) => !v)}
              aria-expanded={pairMenuOpen}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-panel px-3.5 text-sm font-semibold text-fg transition hover:border-ink-500/60 cursor-pointer"
            >
              {activeQuoteObj ? (
                <>
                  <PairLogo
                    logo={activeQuoteObj.logo}
                    symbol={activeQuoteObj.symbol}
                    padded={activeQuoteObj.logoPadded}
                    size={20}
                  />
                  <span>{activeQuoteObj.symbol}</span>
                  <span className="font-mono text-xs text-fg-subtle">
                    {activeQuoteObj.priceUsd !== null ? formatStatsUsd(activeQuoteObj.priceUsd) : "N/A"}
                  </span>
                </>
              ) : (
                <span>All pairs · USD</span>
              )}
              <ChevronDownIcon />
            </button>

            {pairMenuOpen && data && (
              <div className="absolute left-0 sm:left-auto sm:right-0 z-30 mt-2 w-72 max-h-96 overflow-y-auto rounded-2xl border border-line bg-panel p-1.5 shadow-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedQuote("all");
                    setPairMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-semibold transition cursor-pointer ${
                    selectedQuote === "all"
                      ? "bg-ink-500/12 text-ink-600 dark:bg-ink-400/18 dark:text-white"
                      : "text-fg hover:bg-panel-2"
                  }`}
                >
                  <span>All pairs · USD</span>
                  <span className="font-mono text-xs text-fg-subtle">
                    {data.allTime.tokensLaunched} pools
                  </span>
                </button>

                <div className="my-1.5 border-t border-line/70" />

                {data.quotes.map((q) => {
                  const lower = q.address.toLowerCase();
                  const active = selectedQuote === lower;
                  return (
                    <button
                      key={lower}
                      type="button"
                      onClick={() => {
                        setSelectedQuote(lower);
                        setPairMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition cursor-pointer ${
                        active
                          ? "bg-ink-500/12 text-ink-600 dark:bg-ink-400/18 dark:text-white"
                          : "text-fg hover:bg-panel-2"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <PairLogo logo={q.logo} symbol={q.symbol} padded={q.logoPadded} size={22} />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold">{q.symbol}</div>
                          <div className="font-mono text-[11px] text-fg-subtle">
                            {q.priceUsd !== null ? formatStatsUsd(q.priceUsd) : "Price N/A"}
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-mono text-[11px] text-fg-subtle">
                        <div>{q.poolCount} {q.poolCount === 1 ? "pool" : "pools"}</div>
                        {q.swapCount > 0 && (
                          <div className="text-ink-600 dark:text-ink-300">{q.swapCount} swaps</div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Timeframe segmented control: 1D | 7D | 30D | All */}
          <div className="inline-flex h-10 items-center rounded-xl border border-line bg-panel p-1 text-xs font-bold">
            {TIMEFRAMES.map((tf) => {
              const active = timeframe === tf.id;
              return (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTimeframe(tf.id)}
                  className={`h-8 rounded-lg px-3 transition cursor-pointer ${
                    active
                      ? "bg-[#7C3AED] text-white dark:bg-[#9D4EDD]"
                      : "text-fg-muted hover:text-fg"
                  }`}
                >
                  {tf.label}
                </button>
              );
            })}
          </div>

          {/* Manual Refresh Button */}
          <button
            type="button"
            disabled={isManualRefreshing || isLoading}
            onClick={() => void handleManualRefresh()}
            title="Sync latest Ink Mainnet blocks"
            aria-label="Refresh stats"
            className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-panel text-fg-muted transition hover:border-ink-500/60 hover:text-fg disabled:opacity-50 cursor-pointer"
          >
            <RefreshIcon spinning={isManualRefreshing} />
          </button>
        </div>
      </div>

      {/* Quick Pair Filter Pills (All + active launched quote pairs) */}
      {activeQuotesWithPools.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedQuote("all")}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition cursor-pointer ${
              selectedQuote === "all"
                ? "border-[#7C3AED] bg-[#7C3AED]/12 text-[#6D28D9] dark:border-[#9D4EDD] dark:bg-[#9D4EDD]/18 dark:text-white"
                : "border-line bg-panel text-fg-muted hover:text-fg"
            }`}
          >
            All pairs · USD
          </button>
          {activeQuotesWithPools.map((q) => {
            const lower = q.address.toLowerCase();
            const active = selectedQuote === lower;
            return (
              <button
                key={lower}
                type="button"
                onClick={() => setSelectedQuote(lower)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                  active
                    ? "border-[#7C3AED] bg-[#7C3AED]/12 text-[#6D28D9] dark:border-[#9D4EDD] dark:bg-[#9D4EDD]/18 dark:text-white"
                    : "border-line bg-panel text-fg-muted hover:text-fg"
                }`}
              >
                <PairLogo logo={q.logo} symbol={q.symbol} padded={q.logoPadded} size={16} />
                <span>{q.symbol}</span>
                <span className="font-mono text-[11px] opacity-75">({q.poolCount})</span>
              </button>
            );
          })}
          {selectedQuote !== "all" && activeQuoteObj && activeQuoteObj.priceUsd !== null && (
            <div className="ml-auto inline-flex items-center rounded-full border border-line bg-panel p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setChartUnit("usd")}
                className={`rounded-full px-2.5 py-0.5 transition cursor-pointer ${
                  chartUnit === "usd"
                    ? "bg-[#7C3AED] text-white dark:bg-[#9D4EDD]"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                USD
              </button>
              <button
                type="button"
                onClick={() => setChartUnit("quote")}
                className={`rounded-full px-2.5 py-0.5 transition cursor-pointer ${
                  chartUnit === "quote"
                    ? "bg-[#7C3AED] text-white dark:bg-[#9D4EDD]"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                {activeQuoteObj.symbol}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Error State */}
      {isError && !data && (
        <div className="rounded-2xl border border-down/40 bg-down/10 p-6 text-center">
          <p className="text-sm font-semibold text-down">
            {error?.message || "Could not load Ink Mainnet protocol stats."}
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-3 rounded-xl bg-[#7C3AED] px-4 py-2 text-xs font-bold text-white hover:bg-[#6D28D9] cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoading && !data && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-20 animate-pulse rounded-2xl border border-line bg-panel" />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-28 animate-pulse rounded-2xl border border-line bg-panel" />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="h-80 animate-pulse rounded-2xl border border-line bg-panel lg:col-span-8" />
            <div className="h-80 animate-pulse rounded-2xl border border-line bg-panel lg:col-span-4" />
          </div>
        </div>
      )}

      {data && computed && (
        <>
          {/* 1. Header Counters Strip (Tokens launched, Creators, Total swaps, Traded pools) */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <CounterCard
              label="Tokens launched"
              value={computed.pools.length.toLocaleString()}
              hint={activeQuoteObj ? `${activeQuoteObj.symbol} pairs` : "All Ink Mainnet pools"}
            />
            <CounterCard
              label="Creators"
              value={computed.uniqueCreators.toLocaleString()}
              hint="Unique launcher wallets"
            />
            <CounterCard
              label="Total swaps"
              value={computed.allAgg.swaps.toLocaleString()}
              hint={`${computed.allAgg.buyCount} buys · ${computed.allAgg.sellCount} sells`}
            />
            <CounterCard
              label="Traded pools"
              value={computed.tradedPools.toLocaleString()}
              hint={
                computed.pools.length > 0
                  ? `${Math.round((computed.tradedPools / computed.pools.length) * 100)}% of launched`
                  : "0% of launched"
              }
            />
          </div>

          {/* 2. All-Time Totals Cards */}
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-fg-subtle">
                All-Time Totals {activeQuoteObj ? `· ${activeQuoteObj.symbol}` : "· All Pairs"}
              </h2>
              <span className="font-mono text-[11px] text-fg-subtle">
                Base fee: {(data.meta.protocolBaseFeeBps / 100).toFixed(2)}% · Source: {sourceLabel} · Updated{" "}
                {timeAgo(Math.floor(data.meta.updatedAt / 1000))}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Trading volume"
                value={formatStatsUsd(computed.allAgg.volUsd)}
                secondary={
                  activeQuoteObj
                    ? formatQuoteMetric(computed.allAgg.volQuote, activeQuoteObj.symbol)
                    : `${computed.allAgg.swaps.toLocaleString()} swaps across ${computed.tradedPools} pools`
                }
                accent
              />
              <MetricCard
                label="LP fees collected"
                value={formatStatsUsd(computed.allAgg.lpUsd)}
                secondary={
                  data.meta.defaultLpFee === 0
                    ? `0% LP tier · Hook fees ${formatStatsUsd(computed.allAgg.hookUsd)}`
                    : `${(data.meta.defaultLpFee / 10_000).toFixed(2)}% LP tier · Hook ${formatStatsUsd(computed.allAgg.hookUsd)}`
                }
              />
              <MetricCard
                label="Platform earnings"
                value={formatStatsUsd(computed.allAgg.platformUsd)}
                secondary={
                  activeQuoteObj
                    ? `${formatQuoteMetric(computed.allAgg.platformQuote, activeQuoteObj.symbol)} · 0.30% base + 20% tax`
                    : `${(data.meta.protocolBaseFeeBps / 100).toFixed(2)}% base fee + 20% creator tax`
                }
              />
              <MetricCard
                label="Creator earnings"
                value={formatStatsUsd(computed.allAgg.creatorUsd)}
                secondary={
                  activeQuoteObj
                    ? `${formatQuoteMetric(computed.allAgg.creatorQuote, activeQuoteObj.symbol)} · 80% creator split`
                    : "80% share of optional creator tax"
                }
              />
            </div>
          </div>

          {/* 3. 24h / 1D Summary Strip */}
          <div className="rounded-2xl border border-line bg-panel px-4 py-3.5 sm:px-5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#9D4EDD]" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-fg-muted">
                  Last 24 Hours (1D Summary)
                </h2>
              </div>
              <span className="font-mono text-[11px] text-fg-subtle">
                {computed.h24Agg.activePools} active {computed.h24Agg.activePools === 1 ? "pool" : "pools"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <MiniStat
                label="24h Volume"
                value={formatStatsUsd(computed.h24Agg.volUsd)}
                sub={
                  activeQuoteObj
                    ? formatQuoteMetric(computed.h24Agg.volQuote, activeQuoteObj.symbol)
                    : computed.allAgg.volUsd && computed.allAgg.volUsd > 0 && computed.h24Agg.volUsd !== null
                      ? `${((computed.h24Agg.volUsd / computed.allAgg.volUsd) * 100).toFixed(1)}% of all-time`
                      : "Rolling 24h"
                }
              />
              <MiniStat
                label="24h Swaps"
                value={computed.h24Agg.swaps.toLocaleString()}
                sub={`${computed.h24Agg.buyCount} buys · ${computed.h24Agg.sellCount} sells`}
              />
              <MiniStat
                label="24h Platform Fees"
                value={formatStatsUsd(computed.h24Agg.platformUsd)}
                sub={
                  activeQuoteObj
                    ? formatQuoteMetric(computed.h24Agg.platformQuote, activeQuoteObj.symbol)
                    : "Protocol base + 20% split"
                }
              />
              <MiniStat
                label="24h Creator Earnings"
                value={formatStatsUsd(computed.h24Agg.creatorUsd)}
                sub={
                  activeQuoteObj
                    ? formatQuoteMetric(computed.h24Agg.creatorQuote, activeQuoteObj.symbol)
                    : "80% creator split"
                }
              />
            </div>
          </div>

          {/* 4. Volume Chart (8 cols) + Buy/Sell Swap Breakdown (4 cols) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <ProtocolVolumeChart
                buckets={computed.buckets}
                timeframe={timeframe}
                unitMode={computed.effectiveChartUnit}
                quoteSymbol={activeQuoteObj?.symbol}
                priceUnavailable={computed.singleQuotePriceMissing}
              />
            </div>

            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-line bg-panel p-4 sm:p-5 lg:col-span-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-fg">Swap Breakdown</h2>
                  <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-fg-muted">
                    {timeframe === "ALL" ? "All time" : timeframe}
                  </span>
                </div>
                <p className="mt-1 text-xs text-fg-muted">
                  Buys vs sells count, volume, and share across{" "}
                  <span className="font-semibold text-fg">
                    {activeQuoteObj ? activeQuoteObj.symbol : "all pairs"}
                  </span>
                  .
                </p>

                {/* Buy vs Sell horizontal split bar */}
                {(() => {
                  const totalCount = computed.tfAgg.swaps;
                  const buyPct = totalCount > 0 ? (computed.tfAgg.buyCount / totalCount) * 100 : 50;
                  const sellPct = totalCount > 0 ? 100 - buyPct : 50;

                  const totalVol =
                    computed.effectiveChartUnit === "quote"
                      ? computed.tfAgg.volQuote
                      : computed.tfAgg.volUsd ?? 0;
                  const buyVol =
                    computed.effectiveChartUnit === "quote"
                      ? computed.tfAgg.buyVolQuote
                      : computed.tfAgg.buyVolUsd ?? 0;
                  const sellVol =
                    computed.effectiveChartUnit === "quote"
                      ? computed.tfAgg.sellVolQuote
                      : computed.tfAgg.sellVolUsd ?? 0;

                  const buyVolPct = totalVol > 0 ? (buyVol / totalVol) * 100 : 0;
                  const sellVolPct = totalVol > 0 ? (sellVol / totalVol) * 100 : 0;

                  return (
                    <div className="mt-4 space-y-4">
                      <div>
                        <div className="mb-1.5 flex items-center justify-between font-mono text-xs font-semibold">
                          <span className="text-up">
                            Buys {totalCount > 0 ? `${buyPct.toFixed(1)}%` : "0.0%"}
                          </span>
                          <span className="text-down">
                            Sells {totalCount > 0 ? `${sellPct.toFixed(1)}%` : "0.0%"}
                          </span>
                        </div>
                        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-panel-2">
                          {totalCount > 0 ? (
                            <>
                              <div
                                className="h-full bg-emerald-500 transition-all duration-300"
                                style={{ width: `${buyPct}%` }}
                              />
                              <div
                                className="h-full bg-rose-500 transition-all duration-300"
                                style={{ width: `${sellPct}%` }}
                              />
                            </>
                          ) : (
                            <div className="h-full w-full bg-line/60" />
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-up">Buys</span>
                            <span className="font-mono text-[11px] text-fg-subtle">
                              {totalVol > 0 ? `${buyVolPct.toFixed(1)}% vol` : "0% vol"}
                            </span>
                          </div>
                          <div className="mt-1.5 font-mono text-lg font-extrabold text-fg">
                            {computed.tfAgg.buyCount.toLocaleString()}
                          </div>
                          <div className="mt-0.5 font-mono text-xs font-semibold text-fg-muted">
                            {formatStatsUsd(computed.tfAgg.buyVolUsd)}
                          </div>
                          {activeQuoteObj && (
                            <div className="font-mono text-[11px] text-fg-subtle">
                              {formatQuoteMetric(computed.tfAgg.buyVolQuote, activeQuoteObj.symbol)}
                            </div>
                          )}
                        </div>

                        <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.06] p-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-down">Sells</span>
                            <span className="font-mono text-[11px] text-fg-subtle">
                              {totalVol > 0 ? `${sellVolPct.toFixed(1)}% vol` : "0% vol"}
                            </span>
                          </div>
                          <div className="mt-1.5 font-mono text-lg font-extrabold text-fg">
                            {computed.tfAgg.sellCount.toLocaleString()}
                          </div>
                          <div className="mt-0.5 font-mono text-xs font-semibold text-fg-muted">
                            {formatStatsUsd(computed.tfAgg.sellVolUsd)}
                          </div>
                          {activeQuoteObj && (
                            <div className="font-mono text-[11px] text-fg-subtle">
                              {formatQuoteMetric(computed.tfAgg.sellVolQuote, activeQuoteObj.symbol)}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Fee Split Summary for active timeframe */}
              {(() => {
                const totalHook =
                  computed.effectiveChartUnit === "quote"
                    ? computed.tfAgg.hookQuote
                    : computed.tfAgg.hookUsd ?? 0;
                const platVal =
                  computed.effectiveChartUnit === "quote"
                    ? computed.tfAgg.platformQuote
                    : computed.tfAgg.platformUsd ?? 0;
                const platPct = totalHook > 0 ? (platVal / totalHook) * 100 : 0;
                const creatorPct = totalHook > 0 ? 100 - platPct : 0;

                return (
                  <div className="rounded-xl border border-line/80 bg-panel-2/60 p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-fg-muted">Fee Split ({timeframe === "ALL" ? "All" : timeframe})</span>
                      <span className="font-mono font-bold text-fg">
                        {formatStatsUsd(computed.tfAgg.hookUsd)}
                      </span>
                    </div>
                    <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-panel">
                      {totalHook > 0 ? (
                        <>
                          <div className="h-full bg-[#7C3AED] dark:bg-[#9D4EDD]" style={{ width: `${platPct}%` }} />
                          <div className="h-full bg-[#C4B5FD] dark:bg-[#6D28D9]/70" style={{ width: `${creatorPct}%` }} />
                        </>
                      ) : (
                        <div className="h-full w-full bg-line/60" />
                      )}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-fg-subtle">
                      <span>Platform {platPct.toFixed(0)}%</span>
                      <span>Creators {creatorPct.toFixed(0)}%</span>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* 5. Quote Assets Breakdown Table */}
          <div className="overflow-hidden rounded-2xl border border-line bg-panel">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="text-base font-bold text-fg">Breakdown by Quote Asset</h2>
                <p className="text-xs text-fg-muted">
                  Click any quote row to filter the entire dashboard to that pair.
                </p>
              </div>
              {selectedQuote !== "all" && (
                <button
                  type="button"
                  onClick={() => setSelectedQuote("all")}
                  className="rounded-lg border border-line bg-panel-2 px-2.5 py-1 text-xs font-semibold text-ink-600 hover:border-ink-500/60 dark:text-ink-300 cursor-pointer"
                >
                  Clear filter
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line/70 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                    <th className="px-4 py-2.5 sm:px-5">Quote Asset</th>
                    <th className="px-3 py-2.5 text-right">Spot Price</th>
                    <th className="px-3 py-2.5 text-right">Pools</th>
                    <th className="px-3 py-2.5 text-right">Swaps</th>
                    <th className="px-3 py-2.5 text-right">Volume</th>
                    <th className="px-3 py-2.5 text-right">Platform</th>
                    <th className="px-4 py-2.5 text-right sm:px-5">Creators</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {data.quotes
                    .slice()
                    .sort(
                      (a, b) =>
                        (b.volumeUsd ?? 0) - (a.volumeUsd ?? 0) ||
                        b.poolCount - a.poolCount ||
                        b.swapCount - a.swapCount,
                    )
                    .map((q) => {
                      const lower = q.address.toLowerCase();
                      const isActive = selectedQuote === lower;
                      return (
                        <tr
                          key={lower}
                          onClick={() => setSelectedQuote(isActive ? "all" : lower)}
                          className={`transition cursor-pointer ${
                            isActive
                              ? "bg-ink-500/10 dark:bg-ink-400/12"
                              : "hover:bg-panel-2/70"
                          }`}
                        >
                          <td className="px-4 py-3 sm:px-5">
                            <div className="flex items-center gap-2.5">
                              <PairLogo logo={q.logo} symbol={q.symbol} padded={q.logoPadded} size={24} />
                              <div>
                                <div className="font-semibold text-fg">{q.symbol}</div>
                                <div className="text-[11px] text-fg-subtle">{q.name}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-xs text-fg-muted">
                            {q.priceUsd !== null ? formatStatsUsd(q.priceUsd) : "N/A"}
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-fg">
                            {q.poolCount}
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-xs text-fg-muted">
                            {q.swapCount}
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-xs">
                            <div className="font-semibold text-fg">{formatStatsUsd(q.volumeUsd)}</div>
                            {q.volumeQuote > 0 && (
                              <div className="text-[11px] text-fg-subtle">
                                {formatQuoteMetric(q.volumeQuote, q.symbol)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-xs text-fg-muted">
                            {formatStatsUsd(q.platformUsd)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-fg-muted sm:px-5">
                            {formatStatsUsd(q.creatorUsd)}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 6. Pools Table */}
          <div className="overflow-hidden rounded-2xl border border-line bg-panel">
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="text-base font-bold text-fg">
                  Launched Pools {activeQuoteObj ? `(${activeQuoteObj.symbol})` : ""}
                </h2>
                <p className="text-xs text-fg-muted">
                  All-time volume, swaps, and hook fee revenue per Uniswap v4 pool.
                </p>
              </div>
              <span className="font-mono text-xs text-fg-subtle">
                {computed.pools.length} {computed.pools.length === 1 ? "pool" : "pools"}
              </span>
            </div>

            {computed.pools.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-fg-subtle">
                No pools launched for this quote asset yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[740px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line/70 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                      <th className="px-4 py-2.5 sm:px-5">Token</th>
                      <th className="px-3 py-2.5">Pair</th>
                      <th className="px-3 py-2.5">Creator</th>
                      <th className="px-3 py-2.5 text-right">Tax</th>
                      <th className="px-3 py-2.5 text-right">Swaps (B/S)</th>
                      <th className="px-3 py-2.5 text-right">Volume</th>
                      <th className="px-3 py-2.5 text-right">Platform</th>
                      <th className="px-4 py-2.5 text-right sm:px-5">Creator</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/60">
                    {computed.pools.map((p) => (
                      <tr key={p.poolId} className="transition hover:bg-panel-2/70">
                        <td className="px-4 py-3 sm:px-5">
                          <Link
                            href={`/token/${p.token}`}
                            className="group inline-flex flex-col"
                          >
                            <span className="font-bold text-fg group-hover:text-ink-600 dark:group-hover:text-ink-300">
                              ${p.symbol}
                            </span>
                            <span className="text-xs text-fg-subtle">{p.name}</span>
                          </Link>
                        </td>
                        <td className="px-3 py-3">
                          <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-fg-muted">
                            {p.quoteSymbol}
                          </span>
                        </td>
                        <td className="px-3 py-3 font-mono text-xs">
                          <Link
                            href={`/profile/${p.creator}`}
                            className="text-fg-muted hover:text-ink-600 hover:underline dark:hover:text-ink-300"
                          >
                            {shortAddress(p.creator, 4)}
                          </Link>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs text-fg-muted">
                          {p.taxBps > 0 ? formatTaxBps(p.taxBps) : "0%"}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs">
                          <span className="font-semibold text-fg">{p.swapCount}</span>
                          <span className="ml-1.5 text-[11px] text-fg-subtle">
                            (<span className="text-up">{p.buyCount}</span>/
                            <span className="text-down">{p.sellCount}</span>)
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs">
                          <div className="font-semibold text-fg">{formatStatsUsd(p.volumeUsd)}</div>
                          {p.volumeQuote > 0 && (
                            <div className="text-[11px] text-fg-subtle">
                              {formatQuoteMetric(p.volumeQuote, p.quoteSymbol)}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs text-fg-muted">
                          {formatStatsUsd(p.platformUsd)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-fg-muted sm:px-5">
                          {formatStatsUsd(p.creatorUsd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* On-chain contract verification footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/70 bg-panel/60 px-4 py-2.5 text-xs text-fg-subtle">
            <span>Indexed from block #{data.meta.deployBlock.toLocaleString()} on Ink Mainnet (57073)</span>
            <div className="flex flex-wrap items-center gap-3 font-mono">
              <a
                href={explorerAddress(inkMainnet.id, data.meta.factory)}
                target="_blank"
                rel="noreferrer"
                className="hover:text-ink-600 hover:underline dark:hover:text-ink-300"
              >
                Factory ↗
              </a>
              <a
                href={explorerAddress(inkMainnet.id, data.meta.taxHook)}
                target="_blank"
                rel="noreferrer"
                className="hover:text-ink-600 hover:underline dark:hover:text-ink-300"
              >
                TaxHook ↗
              </a>
              <a
                href={explorerAddress(inkMainnet.id, data.meta.swapRouter)}
                target="_blank"
                rel="noreferrer"
                className="hover:text-ink-600 hover:underline dark:hover:text-ink-300"
              >
                SwapRouter ↗
              </a>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function CounterCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-2xl border border-line bg-panel px-4 py-3.5">
      <div className="text-xs font-semibold text-fg-muted">{label}</div>
      <div className="mt-1 font-mono text-xl sm:text-2xl font-extrabold tracking-tight text-fg">
        {value}
      </div>
      <div className="mt-0.5 truncate text-[11px] text-fg-subtle">{hint}</div>
    </div>
  );
}

function MetricCard({
  label,
  value,
  secondary,
  accent = false,
}: {
  label: string;
  value: string;
  secondary: string;
  accent?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border p-4 sm:p-5 ${
        accent
          ? "border-[#7C3AED]/35 bg-[#7C3AED]/[0.05] dark:border-[#9D4EDD]/40 dark:bg-[#9D4EDD]/[0.08]"
          : "border-line bg-panel"
      }`}
    >
      <div className="text-xs font-semibold text-fg-muted">{label}</div>
      <div className="mt-1.5 font-mono text-2xl sm:text-[1.65rem] font-extrabold tracking-tight text-fg">
        {value}
      </div>
      <div className="mt-1.5 truncate font-mono text-[11px] text-fg-subtle">{secondary}</div>
    </div>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border border-line/70 bg-panel-2/55 px-3.5 py-2.5">
      <div className="text-[11px] font-semibold text-fg-muted">{label}</div>
      <div className="mt-0.5 font-mono text-base sm:text-lg font-extrabold text-fg">{value}</div>
      <div className="mt-0.5 truncate font-mono text-[11px] text-fg-subtle">{sub}</div>
    </div>
  );
}

function ChevronDownIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-fg-subtle"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={spinning ? "animate-spin text-ink-500" : ""}
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}
