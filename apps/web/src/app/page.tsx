"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatEther } from "viem";
import { useTokens, type V4TokenInfo } from "@/hooks/useTokens";
import { useTradeLogs } from "@/hooks/useTradeLogs";
import { useWatchlist } from "@/hooks/useWatchlist";
import { useEthPrice } from "@/hooks/useEthPrice";
import { TrendingCarousel, type TrendingItem } from "@/components/TrendingCarousel";
import { TokenCard, TokenListRow, type TokenBadge } from "@/components/TokenCard";
import { PairLogo } from "@/components/PairLogo";
import { QuickBuyModal } from "@/components/QuickBuyModal";
import { isHiddenToken } from "@/config/tokenBadges";
import { getPairLogoMeta } from "@/contracts/v4Config";
import { DEFAULT_CHAIN_ID, getChain } from "@/lib/chains";

type ExploreTab = "mcap" | "volume" | "new" | "active" | "taxfree" | "live";

const TABS: { id: ExploreTab; label: string }[] = [
  { id: "mcap", label: "Market cap" },
  { id: "volume", label: "Volume" },
  { id: "new", label: "New" },
  { id: "active", label: "Active" },
  { id: "taxfree", label: "Tax-free" },
  { id: "live", label: "Live" },
];

export default function ExplorePage() {
  const { tokens, isLoading, v4, chainId, error, refetch } = useTokens();
  const { isWatched, toggleWatchlist } = useWatchlist();
  const ethUsd = useEthPrice();

  const [activeTab, setActiveTab] = useState<ExploreTab>("mcap");
  const [search, setSearch] = useState("");
  const [pair, setPair] = useState<string>("any");
  const [pairOpen, setPairOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [quickBuyToken, setQuickBuyToken] = useState<V4TokenInfo | null>(null);
  const pairMenuRef = useRef<HTMLDivElement>(null);

  const pairOptions = useMemo(
    () => [
      { id: "any", label: "Any pair" },
      ...(v4?.quoteCurrencies.map((q) => ({ id: q.id, label: q.symbol })) ?? [
        { id: "ETH", label: "ETH" },
        { id: "wNVDAx", label: "wNVDAx" },
      ]),
    ],
    [v4],
  );

  useEffect(() => {
    if (!pairOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (pairMenuRef.current && !pairMenuRef.current.contains(e.target as Node)) setPairOpen(false);
    };
    window.addEventListener("mousedown", onOutside);
    return () => window.removeEventListener("mousedown", onOutside);
  }, [pairOpen]);

  // 24h Uniswap v4 swap logs for volume, activity timestamps, 24h % change, and real sparklines
  const { data: tradesData, refetch: refetchTrades } = useTradeLogs({
    chainId,
    v4,
    tokens,
    lookbackSeconds: 86_400,
    refetchInterval: 5_000,
  });

  const { volume, tradeCounts, lastTradeAt, sparklines, change24h } = useMemo(() => {
    const volMap = new Map<string, bigint>();
    const countMap = new Map<string, number>();
    const lastMap = new Map<string, number>();
    const priceMap = new Map<string, number[]>();
    const firstPriceMap = new Map<string, bigint>();

    for (const t of tradesData?.trades ?? []) {
      const k = t.token.toLowerCase();
      volMap.set(k, (volMap.get(k) ?? 0n) + t.quoteAmount);
      countMap.set(k, (countMap.get(k) ?? 0) + 1);
      lastMap.set(k, Math.max(lastMap.get(k) ?? 0, t.timestamp));
      if (!firstPriceMap.has(k)) firstPriceMap.set(k, t.price);
      const arr = priceMap.get(k) ?? [];
      arr.push(Number(formatEther(t.price)));
      priceMap.set(k, arr);
    }

    const changeMap = new Map<string, number>();
    for (const tok of tokens) {
      const k = tok.token.toLowerCase();
      const first = firstPriceMap.get(k);
      if (first && first > 0n) {
        const pct = Number(((tok.price - first) * 10_000n) / first) / 100;
        changeMap.set(k, pct);
      } else if (tok.initialPrice > 0 && tok.price > 0n) {
        const cur = Number(formatEther(tok.price));
        const pct = ((cur - tok.initialPrice) / tok.initialPrice) * 100;
        changeMap.set(k, Number.isFinite(pct) && Math.abs(pct) < 100_000 ? pct : 0);
      } else {
        changeMap.set(k, 0);
      }
    }

    return {
      volume: volMap,
      tradeCounts: countMap,
      lastTradeAt: lastMap,
      sparklines: priceMap,
      change24h: changeMap,
    };
  }, [tradesData, tokens]);

  // Filter out addresses listed in HIDDEN_TOKENS (strictly by lowercase contract address)
  const visibleTokens = useMemo(
    () => tokens.filter((t) => !isHiddenToken(t.token)),
    [tokens],
  );

  // Trending carousel items strictly from live v4 chain data
  const trendingItems = useMemo<TrendingItem[]>(() => {
    const ranked = [...visibleTokens].sort((a, b) => {
      const ca = tradeCounts.get(a.token.toLowerCase()) ?? 0;
      const cb = tradeCounts.get(b.token.toLowerCase()) ?? 0;
      if (cb !== ca) return cb - ca;
      const va = volume.get(a.token.toLowerCase()) ?? 0n;
      const vb = volume.get(b.token.toLowerCase()) ?? 0n;
      if (vb !== va) return vb > va ? 1 : -1;
      if (b.marketCap !== a.marketCap) return b.marketCap > a.marketCap ? 1 : -1;
      return b.launchedAt - a.launchedAt;
    });

    return ranked.slice(0, 12).map((info, idx) => ({
      info,
      rank: idx + 1,
      change24h: change24h.get(info.token.toLowerCase()) ?? 0,
    }));
  }, [visibleTokens, volume, tradeCounts, change24h]);

  const topTrendingAddr = trendingItems[0]?.info.token.toLowerCase() ?? "";
  const nowSec = Math.floor(Date.now() / 1000);

  const getBadges = (t: V4TokenInfo): TokenBadge[] => {
    const out: TokenBadge[] = [];
    const k = t.token.toLowerCase();
    const vol = volume.get(k) ?? 0n;

    if (k === topTrendingAddr) out.push({ label: "🔥 Top #1", tone: "top" });
    else if (vol > 0n && (tradeCounts.get(k) ?? 0) >= 2) {
      out.push({ label: "📈 Trending", tone: "trending" });
    } else if (nowSec - t.launchedAt < 86_400) {
      out.push({ label: "New", tone: "new" });
    }
    return out;
  };

  const getSparkline = (t: V4TokenInfo): number[] => {
    const pts = sparklines.get(t.token.toLowerCase());
    if (!pts || pts.length < 2) return [];
    return pts.slice(-24);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = visibleTokens.filter((t) => {
      const matchesPair = pair === "any" || t.quoteSymbol.toLowerCase() === pair.toLowerCase();
      if (!matchesPair) return false;
      if (activeTab === "taxfree" && t.taxBps > 0) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.symbol.toLowerCase().includes(q) ||
        t.token.toLowerCase() === q ||
        t.quoteSymbol.toLowerCase().includes(q)
      );
    });

    const vol = (t: V4TokenInfo) => volume.get(t.token.toLowerCase()) ?? 0n;
    const last = (t: V4TokenInfo) => lastTradeAt.get(t.token.toLowerCase()) ?? 0;
    const count = (t: V4TokenInfo) => tradeCounts.get(t.token.toLowerCase()) ?? 0;
    const sorted = [...list];

    if (activeTab === "mcap") {
      sorted.sort((a, b) => (b.marketCap === a.marketCap ? b.launchedAt - a.launchedAt : b.marketCap > a.marketCap ? 1 : -1));
    } else if (activeTab === "volume") {
      sorted.sort((a, b) => (vol(b) === vol(a) ? (b.marketCap > a.marketCap ? 1 : -1) : vol(b) > vol(a) ? 1 : -1));
    } else if (activeTab === "new" || activeTab === "taxfree") {
      sorted.sort((a, b) => b.launchedAt - a.launchedAt);
    } else if (activeTab === "active" || activeTab === "live") {
      sorted.sort((a, b) => {
        const diff = last(b) - last(a);
        if (diff !== 0) return diff;
        const cDiff = count(b) - count(a);
        if (cDiff !== 0) return cDiff;
        return b.launchedAt - a.launchedAt;
      });
    }
    return sorted;
  }, [visibleTokens, search, pair, activeTab, volume, lastTradeAt, tradeCounts]);

  const currentPairLabel = pairOptions.find((p) => p.id === pair)?.label ?? "Any pair";

  return (
    <div className="space-y-6">
      {/* Minimal Trending Horizontal Carousel */}
      <TrendingCarousel items={trendingItems} ethUsd={ethUsd} loading={isLoading} />

      {/* Clean Underline Tab Bar & Right-Side Controls */}
      <section className="flex flex-col gap-3 border-b border-line lg:flex-row lg:items-end lg:justify-between">
        <div
          role="tablist"
          aria-label="Token discovery tabs"
          className="no-scrollbar -mx-4 -mb-px flex flex-nowrap items-center gap-5 overflow-x-auto scroll-px-3 snap-x snap-proximity px-3 sm:mx-0 sm:px-0 sm:scroll-px-0 sm:gap-7"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`relative shrink-0 snap-start whitespace-nowrap pb-3.5 text-[15px] sm:text-base transition cursor-pointer ${
                  active ? "font-bold text-fg" : "font-medium text-fg-muted hover:text-fg"
                }`}
              >
                {tab.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2.5px] rounded-full bg-ink-500 dark:bg-ink-400"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Right controls: Search + Any pair dropdown + List/Grid toggle */}
        <div className="flex flex-wrap items-center gap-2.5 pb-2.5 lg:flex-nowrap">
          <div className="relative min-w-0 flex-1 sm:min-w-[180px] sm:w-64 sm:flex-none">
            <input
              className="input h-10 rounded-full pl-10 pr-3.5 text-sm"
              placeholder="Search tokens..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <svg
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
          </div>

          {/* Any pair dropdown pill (All / ETH / wNVDAx) */}
          <div ref={pairMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setPairOpen((v) => !v)}
              aria-haspopup="listbox"
              aria-expanded={pairOpen}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-panel px-4 text-sm font-medium text-fg transition hover:border-ink-500/60 cursor-pointer"
            >
              {pair !== "any" && (() => {
                const m = getPairLogoMeta(currentPairLabel);
                return m.logo ? <PairLogo logo={m.logo} symbol={currentPairLabel} padded={m.padded} size={18} /> : null;
              })()}
              <span>{currentPairLabel}</span>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                className={`text-fg-subtle transition-transform ${pairOpen ? "rotate-180" : ""}`}
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>

            {pairOpen && (
              <div
                role="listbox"
                className="absolute right-0 z-30 mt-1.5 w-44 overflow-hidden rounded-xl border border-line bg-panel p-1 shadow-xl"
              >
                {pairOptions.map((opt) => {
                  const m = opt.id !== "any" ? getPairLogoMeta(opt.label) : {};
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="option"
                      aria-selected={pair === opt.id}
                      onClick={() => {
                        setPair(opt.id);
                        setPairOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition cursor-pointer ${
                        pair === opt.id
                          ? "bg-ink-500/12 font-semibold text-ink-600 dark:bg-ink-400/18 dark:text-ink-200"
                          : "text-fg-muted hover:bg-panel-2 hover:text-fg"
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        {m.logo && <PairLogo logo={m.logo} symbol={opt.label} padded={m.padded} size={18} />}
                        <span>{opt.label}</span>
                      </span>
                      {pair === opt.id && <span className="text-ink-500 dark:text-ink-400">✓</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* List / Grid view toggle */}
          <div className="flex h-10 items-center rounded-full border border-line bg-panel p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              aria-label="List view"
              title="List view"
              className={`grid h-8 w-9 place-items-center rounded-full transition cursor-pointer ${
                viewMode === "list"
                  ? "bg-ink-500 text-white dark:bg-ink-400"
                  : "text-fg-subtle hover:text-fg"
              }`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <line x1="4" y1="6" x2="20" y2="6" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="4" y1="18" x2="20" y2="18" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              aria-label="Grid view"
              title="Grid view"
              className={`grid h-8 w-9 place-items-center rounded-full transition cursor-pointer ${
                viewMode === "grid"
                  ? "bg-ink-500 text-white dark:bg-ink-400"
                  : "text-fg-subtle hover:text-fg"
              }`}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <rect x="3" y="3" width="7" height="7" rx="1.2" />
                <rect x="14" y="3" width="7" height="7" rx="1.2" />
                <rect x="3" y="14" width="7" height="7" rx="1.2" />
                <rect x="14" y="14" width="7" height="7" rx="1.2" />
              </svg>
            </button>
          </div>
        </div>
      </section>

      {/* Token Grid or List */}
      {!v4 ? (
        <Empty
          title="Uniswap v4 not configured on this network"
          body={`Switch your wallet to ${getChain(DEFAULT_CHAIN_ID).name} to explore live v4 pools.`}
        />
      ) : error ? (
        <Empty title="Could not load pools" body={(error as { shortMessage?: string }).shortMessage ?? error.message} />
      ) : isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="card h-64 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Empty
          title={tokens.length === 0 ? "No tokens launched yet" : "No tokens match your filter"}
          body={
            tokens.length === 0
              ? "Be the first to launch a Direct Uniswap v4 token on Inktus."
              : "Try a different tab, quote pair, name, ticker, or contract address."
          }
          cta={tokens.length === 0 ? { href: "/launch", label: "Launch First Token" } : undefined}
        />
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((t) => (
            <TokenCard
              key={t.token}
              info={t}
              volume24h={volume.get(t.token.toLowerCase()) ?? 0n}
              sparklinePoints={getSparkline(t)}
              badges={getBadges(t)}
              ethUsd={ethUsd}
              watched={isWatched(t.token)}
              onToggleWatch={() => toggleWatchlist(t.token, { label: `$${t.symbol}` })}
              onQuickBuy={() => setQuickBuyToken(t)}
            />
          ))}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm sm:text-base">
              <thead className="bg-panel-2/70 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                <tr>
                  <th className="px-4 py-3">Token</th>
                  <th className="px-4 py-3">Price</th>
                  <th className="hidden px-4 py-3 sm:table-cell">Market Cap</th>
                  <th className="hidden px-4 py-3 md:table-cell">24h Volume</th>
                  <th className="hidden px-4 py-3 lg:table-cell">Trend</th>
                  <th className="px-4 py-3">Pool</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t) => (
                  <TokenListRow
                    key={t.token}
                    info={t}
                    volume24h={volume.get(t.token.toLowerCase()) ?? 0n}
                    sparklinePoints={getSparkline(t)}
                    badges={getBadges(t)}
                    ethUsd={ethUsd}
                    watched={isWatched(t.token)}
                    onToggleWatch={() => toggleWatchlist(t.token, { label: `$${t.symbol}` })}
                    onQuickBuy={() => setQuickBuyToken(t)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Quick Buy Modal */}
      {quickBuyToken && v4 && (
        <QuickBuyModal
          info={quickBuyToken}
          v4={v4}
          chainId={chainId}
          onClose={() => setQuickBuyToken(null)}
          onSuccess={() => {
            void refetch();
            void refetchTrades();
          }}
        />
      )}
    </div>
  );
}

function Empty({ title, body, cta }: { title: string; body: string; cta?: { href: string; label: string } }) {
  return (
    <div className="card flex flex-col items-center gap-2.5 px-6 py-16 text-center">
      <div className="text-lg font-bold text-fg">{title}</div>
      <div className="max-w-md text-sm text-fg-muted">{body}</div>
      {cta && (
        <Link href={cta.href} className="btn-primary mt-2">
          {cta.label}
        </Link>
      )}
    </div>
  );
}
