"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatEther } from "viem";
import { isHiddenToken } from "@/config/tokenBadges";
import { useTokens, type V4TokenInfo } from "@/hooks/useTokens";
import { useTradeLogs } from "@/hooks/useTradeLogs";
import { useWatchlist } from "@/hooks/useWatchlist";
import { useEthPrice } from "@/hooks/useEthPrice";
import { TokenCard, TokenListRow, type TokenBadge } from "@/components/TokenCard";
import { QuickBuyModal } from "@/components/QuickBuyModal";
import { StarIcon } from "@/components/WatchlistStar";
import { explorerAddress, getChain } from "@/lib/chains";
import { shortAddress } from "@/lib/format";

type WatchlistSort = "recent" | "mcap" | "volume" | "newest";

const SORT_OPTIONS: { id: WatchlistSort; label: string }[] = [
  { id: "recent", label: "Recently added" },
  { id: "mcap", label: "Market cap" },
  { id: "volume", label: "Volume" },
  { id: "newest", label: "Newest" },
];

export default function WatchlistPage() {
  const { tokens, isLoading: tokensLoading, v4, chainId, refetch } = useTokens();
  const {
    items: watchItems,
    count,
    mounted,
    isWatched,
    getAddedAt,
    toggleWatchlist,
    removeFromWatchlist,
    clearWatchlist,
  } = useWatchlist();
  const ethUsd = useEthPrice();

  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<WatchlistSort>("recent");
  const [sortOpen, setSortOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [quickBuyToken, setQuickBuyToken] = useState<V4TokenInfo | null>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sortOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) setSortOpen(false);
    };
    window.addEventListener("mousedown", onOutside);
    return () => window.removeEventListener("mousedown", onOutside);
  }, [sortOpen]);

  const { data: tradesData, refetch: refetchTrades } = useTradeLogs({
    chainId,
    v4,
    tokens,
    lookbackSeconds: 86_400,
    refetchInterval: 5_000,
  });

  const { volume, tradeCounts, sparklines } = useMemo(() => {
    const volMap = new Map<string, bigint>();
    const countMap = new Map<string, number>();
    const priceMap = new Map<string, number[]>();

    for (const t of tradesData?.trades ?? []) {
      const k = t.token.toLowerCase();
      volMap.set(k, (volMap.get(k) ?? 0n) + t.quoteAmount);
      countMap.set(k, (countMap.get(k) ?? 0) + 1);
      const arr = priceMap.get(k) ?? [];
      arr.push(Number(formatEther(t.price)));
      priceMap.set(k, arr);
    }
    return { volume: volMap, tradeCounts: countMap, sparklines: priceMap };
  }, [tradesData]);

  const { matchedTokens, missingAddresses } = useMemo(() => {
    if (!mounted) return { matchedTokens: [] as V4TokenInfo[], missingAddresses: [] as string[] };
    const tokenByAddr = new Map<string, V4TokenInfo>();
    for (const t of tokens) {
      if (!isHiddenToken(t)) tokenByAddr.set(t.token.toLowerCase(), t);
    }

    const matched: V4TokenInfo[] = [];
    const missing: string[] = [];
    for (const entry of watchItems) {
      if (isHiddenToken(entry.address)) continue;
      const found = tokenByAddr.get(entry.address);
      if (found) matched.push(found);
      else if (!tokensLoading) missing.push(entry.address);
    }
    return { matchedTokens: matched, missingAddresses: missing };
  }, [mounted, watchItems, tokens, tokensLoading]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = matchedTokens.filter(
      (t) =>
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.symbol.toLowerCase().includes(q) ||
        t.token.toLowerCase().includes(q) ||
        t.quoteSymbol.toLowerCase().includes(q),
    );

    const vol = (t: V4TokenInfo) => volume.get(t.token.toLowerCase()) ?? 0n;
    const sorted = [...list];

    if (sort === "recent") {
      sorted.sort((a, b) => getAddedAt(b.token) - getAddedAt(a.token));
    } else if (sort === "mcap") {
      sorted.sort((a, b) =>
        b.marketCap === a.marketCap ? getAddedAt(b.token) - getAddedAt(a.token) : b.marketCap > a.marketCap ? 1 : -1,
      );
    } else if (sort === "volume") {
      sorted.sort((a, b) => (vol(b) === vol(a) ? (b.marketCap > a.marketCap ? 1 : -1) : vol(b) > vol(a) ? 1 : -1));
    } else if (sort === "newest") {
      sorted.sort((a, b) => b.launchedAt - a.launchedAt);
    }
    return sorted;
  }, [matchedTokens, search, sort, volume, getAddedAt]);

  const nowSec = Math.floor(Date.now() / 1000);
  const getBadges = (t: V4TokenInfo): TokenBadge[] => {
    const out: TokenBadge[] = [];
    const k = t.token.toLowerCase();
    const vol = volume.get(k) ?? 0n;
    if (vol > 0n && (tradeCounts.get(k) ?? 0) >= 2) out.push({ label: "📈 Trending", tone: "trending" });
    else if (nowSec - t.launchedAt < 86_400) out.push({ label: "New", tone: "new" });
    return out;
  };

  const getSparkline = (t: V4TokenInfo): number[] => {
    const pts = sparklines.get(t.token.toLowerCase());
    if (!pts || pts.length < 2) return [];
    return pts.slice(-24);
  };

  const sortLabel = SORT_OPTIONS.find((s) => s.id === sort)?.label ?? "Recently added";
  const countLabel = `${count} ${count === 1 ? "token" : "tokens"}`;
  const chainName = getChain(chainId).name;
  const showLoading = !mounted || (tokensLoading && count > 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-fg">Watchlist</h1>
          {mounted && (
            <span className="inline-flex items-center rounded-full border border-ink-500/25 bg-ink-500/10 px-2.5 py-0.5 text-xs font-semibold text-ink-600 dark:border-ink-400/30 dark:bg-ink-400/15 dark:text-ink-200">
              {countLabel}
            </span>
          )}
        </div>

        {mounted && count > 0 && (
          <button
            type="button"
            onClick={clearWatchlist}
            className="text-xs font-medium text-fg-subtle transition hover:text-fg cursor-pointer"
          >
            Clear watchlist
          </button>
        )}
      </section>

      {/* Controls row */}
      {mounted && count > 0 && (
        <section className="flex flex-col gap-2.5 border-b border-line pb-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-xs">
            <input
              className="input h-9 rounded-full pl-9 pr-3 text-xs sm:text-sm"
              placeholder="Search watchlist..."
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

          <div className="flex items-center gap-2">
            <div ref={sortMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setSortOpen((v) => !v)}
                aria-haspopup="listbox"
                aria-expanded={sortOpen}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-panel px-3.5 text-xs sm:text-sm font-medium text-fg transition hover:border-ink-500/60 cursor-pointer"
              >
                <span className="text-fg-subtle">Sort:</span>
                <span>{sortLabel}</span>
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  className={`text-fg-subtle transition-transform ${sortOpen ? "rotate-180" : ""}`}
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>

              {sortOpen && (
                <div
                  role="listbox"
                  className="absolute right-0 z-30 mt-1.5 w-44 overflow-hidden rounded-xl border border-line bg-panel p-1 shadow-xl"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="option"
                      aria-selected={sort === opt.id}
                      onClick={() => {
                        setSort(opt.id);
                        setSortOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left text-xs sm:text-sm transition cursor-pointer ${
                        sort === opt.id
                          ? "bg-ink-500/12 font-semibold text-ink-600 dark:bg-ink-400/18 dark:text-ink-200"
                          : "text-fg-muted hover:bg-panel-2 hover:text-fg"
                      }`}
                    >
                      <span>{opt.label}</span>
                      {sort === opt.id && <span className="text-ink-500 dark:text-ink-400">✓</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex h-9 items-center rounded-full border border-line bg-panel p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                aria-label="List view"
                title="List view"
                className={`grid h-7 w-8 place-items-center rounded-full transition cursor-pointer ${
                  viewMode === "list"
                    ? "bg-ink-500 text-white dark:bg-ink-400"
                    : "text-fg-subtle hover:text-fg"
                }`}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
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
                className={`grid h-7 w-8 place-items-center rounded-full transition cursor-pointer ${
                  viewMode === "grid"
                    ? "bg-ink-500 text-white dark:bg-ink-400"
                    : "text-fg-subtle hover:text-fg"
                }`}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <rect x="3" y="3" width="7" height="7" rx="1.2" />
                  <rect x="14" y="3" width="7" height="7" rx="1.2" />
                  <rect x="3" y="14" width="7" height="7" rx="1.2" />
                  <rect x="14" y="14" width="7" height="7" rx="1.2" />
                </svg>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Body */}
      {showLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="card h-64 animate-pulse" />
          ))}
        </div>
      ) : count === 0 ? (
        <div className="card mx-auto flex max-w-lg flex-col items-center gap-3 px-6 py-16 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-2xl border border-ink-500/25 bg-ink-500/10 text-ink-500 dark:border-ink-400/30 dark:bg-ink-400/15 dark:text-ink-400">
            <StarIcon filled={false} size={26} />
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-fg">No tokens in your watchlist yet</h2>
          <p className="max-w-sm text-sm text-fg-muted">
            Click the star on any token page or card to track it here.
          </p>
          <Link href="/" className="btn-primary mt-2 px-5">
            Explore tokens
          </Link>
        </div>
      ) : (
        <div className="space-y-5">
          {filtered.length > 0 ? (
            viewMode === "grid" ? (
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
            )
          ) : search.trim() ? (
            <div className="card flex flex-col items-center gap-2 px-6 py-12 text-center">
              <div className="font-bold text-fg">No matching watched tokens</div>
              <p className="text-sm text-fg-muted">Try clearing your search filter.</p>
            </div>
          ) : null}

          {missingAddresses.length > 0 && !search.trim() && (
            <div className="card overflow-hidden">
              <div className="border-b border-line px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                Unavailable on {chainName}
              </div>
              <div className="divide-y divide-line/70">
                {missingAddresses.map((addr) => (
                  <div
                    key={addr}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs sm:text-sm"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono font-semibold text-fg">{shortAddress(addr, 6)}</span>
                      <a
                        href={explorerAddress(chainId, addr)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-ink-600 hover:underline dark:text-ink-300"
                      >
                        Explorer ↗
                      </a>
                      <span className="text-xs text-fg-subtle">Not found on current v4 factory</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFromWatchlist(addr)}
                      className="btn-ghost px-3 py-1 text-xs"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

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
