"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useReadContract } from "wagmi";
import { formatUnits, getAddress, isAddress, parseAbi, type Address } from "viem";
import { PairLogo } from "@/components/PairLogo";
import { inkMainnet } from "@/lib/chains";
import {
  HOOKIT_TOKEN_ADDRESS,
  KRAKT_TOKEN_ADDRESS,
  lookupInkTokenByAddress,
  SENTRY_TOKEN_ADDRESS,
  type DexFeedSource,
  type DexTokenSourceTag,
  type DexTokenVenueTag,
  type ExtendedSpotMarket,
  type TokenLookupResult,
} from "@/lib/dexTokens";
import { formatSmall, shortAddress } from "@/lib/format";
import { fmtCompactUsd, fmtPrice } from "@/lib/showcaseMarkets";

type ExplorerTab =
  | "ALL"
  | "NEW"
  | "GRADUATED"
  | "SENTRY"
  | "HOOKIT"
  | "KRAKT"
  | "XSTOCKS"
  | "EQUITIES"
  | "INDICES";

const EXPLORER_TABS: readonly { id: ExplorerTab; label: string }[] = [
  { id: "ALL", label: "ALL" },
  { id: "NEW", label: "NEW" },
  { id: "GRADUATED", label: "GRADUATED (DEX)" },
  { id: "SENTRY", label: "SENTRY" },
  { id: "HOOKIT", label: "HOOKIT" },
  { id: "KRAKT", label: "KRAKT" },
  { id: "XSTOCKS", label: "XSTOCKS" },
  { id: "EQUITIES", label: "EQUITIES" },
  { id: "INDICES", label: "INDICES" },
] as const;

const ERC20_BALANCE_ABI = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
]);

const INDEX_SYMBOL_RE = /^(W?SPYX?|SP500|W?QQQX?|W?DIAX?|W?IWMX?)$/i;

function isIndexMarket(m: ExtendedSpotMarket): boolean {
  return (
    INDEX_SYMBOL_RE.test(m.base.trim()) ||
    INDEX_SYMBOL_RE.test(m.priceKey.trim()) ||
    /\b(s&p\s*500|nasdaq|index|etf)\b/i.test(m.name)
  );
}

function isEquityMarket(m: ExtendedSpotMarket): boolean {
  return m.category === "xStocks" && !isIndexMarket(m);
}

function formatWalletBal(raw: bigint | undefined, decimals: number): string {
  if (raw === undefined) return "—";
  if (raw === 0n) return "0";
  const n = Number(formatUnits(raw, decimals));
  if (!Number.isFinite(n) || n === 0) return "0";
  if (n >= 10_000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return formatSmall(n, 4);
}

function marketHaystack(m: ExtendedSpotMarket): string {
  return [
    m.base,
    m.name,
    m.sourceTag ?? "",
    m.venueTag ?? "",
    m.dexPair?.dexName ?? "",
    m.dexPair?.baseName ?? "",
    m.dexPair?.dexUrl ?? "",
    m.dexPair?.sourceTag ?? "",
    m.dexPair?.venueTag ?? "",
  ]
    .join(" ")
    .toLowerCase();
}

function matchesSourceTab(m: ExtendedSpotMarket, target: "Sentry" | "Hookit" | "Krakt"): boolean {
  const tag = m.sourceTag ?? m.dexPair?.sourceTag;
  if (tag === target) return true;
  const baseAddr = m.dexPair?.baseAddress?.toLowerCase();
  if (target === "Sentry" && baseAddr === SENTRY_TOKEN_ADDRESS.toLowerCase()) return true;
  if (target === "Hookit" && baseAddr === HOOKIT_TOKEN_ADDRESS.toLowerCase()) return true;
  if (target === "Krakt" && baseAddr === KRAKT_TOKEN_ADDRESS.toLowerCase()) return true;
  const hay = marketHaystack(m);
  if (target === "Sentry") return /\bsentry\b|sentrylauncher|calamari/.test(hay);
  if (target === "Hookit") return /\bhookit\b|hookitfun/.test(hay);
  return /\bkrakt\b/.test(hay);
}

export function SpotSourceBadge({ tag }: { tag?: DexTokenSourceTag | "xStocks" }) {
  if (!tag) return null;
  const tone =
    tag === "Sentry"
      ? "border-[#6D5CE7]/35 bg-[#6D5CE7]/10 text-[#6D5CE7] dark:border-[#9B8CFF]/35 dark:bg-[#9B8CFF]/12 dark:text-[#9B8CFF]"
      : tag === "Hookit"
        ? "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300"
        : tag === "Krakt"
          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : "border-line bg-panel-2 text-fg-muted";
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none ${tone}`}
    >
      {tag}
    </span>
  );
}

export function SpotVenueBadge({ venue }: { venue?: DexTokenVenueTag }) {
  if (!venue) return null;
  return (
    <span className="inline-flex shrink-0 items-center rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[9.5px] font-medium leading-none text-fg-subtle">
      {venue}
    </span>
  );
}

interface SpotMarketExplorerModalProps {
  open: boolean;
  onClose: () => void;
  selectedMarketId: string;
  allMarkets: ExtendedSpotMarket[];
  coreAddressByMarketId: Record<string, Address>;
  walletAddress?: Address;
  dexLoading: boolean;
  dexFetching: boolean;
  dexIsLive: boolean;
  dexSource: DexFeedSource;
  onRefreshDex: () => void;
  onSelectMarket: (marketId: string) => void;
  onImportLookup: (lookup: TokenLookupResult) => void;
}

export function SpotMarketExplorerModal({
  open,
  onClose,
  selectedMarketId,
  allMarkets,
  coreAddressByMarketId,
  walletAddress,
  dexLoading,
  dexFetching,
  dexIsLive,
  dexSource,
  onRefreshDex,
  onSelectMarket,
  onImportLookup,
}: SpotMarketExplorerModalProps) {
  const [activeTab, setActiveTab] = useState<ExplorerTab>("ALL");
  const [search, setSearch] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<TokenLookupResult | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setLookupError(null);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(t);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  const trimmedSearch = search.trim();

  const pastedAddress = useMemo<Address | null>(() => {
    if (!open || !isAddress(trimmedSearch)) return null;
    const low = trimmedSearch.toLowerCase();
    const alreadyExists = allMarkets.some(
      (m) =>
        m.dexPair?.baseAddress.toLowerCase() === low ||
        m.dexPair?.pairAddress.toLowerCase() === low ||
        coreAddressByMarketId[m.id]?.toLowerCase() === low,
    );
    if (alreadyExists) return null;
    try {
      return getAddress(trimmedSearch);
    } catch {
      return null;
    }
  }, [open, trimmedSearch, allMarkets, coreAddressByMarketId]);

  useEffect(() => {
    if (!pastedAddress) {
      setLookupLoading(false);
      setLookupResult(null);
      setLookupError(null);
      return;
    }

    const controller = new AbortController();
    setLookupLoading(true);
    setLookupResult(null);
    setLookupError(null);

    const timer = window.setTimeout(() => {
      void lookupInkTokenByAddress(pastedAddress, controller.signal).then((res) => {
        if (controller.signal.aborted) return;
        setLookupLoading(false);
        if (res.token) {
          setLookupResult(res.token);
          setLookupError(null);
        } else if (res.error) {
          setLookupResult(null);
          setLookupError(res.error);
        }
      });
    }, 240);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [pastedAddress]);

  const { data: pastedBalance } = useReadContract({
    address:
      lookupResult && isAddress(lookupResult.address)
        ? getAddress(lookupResult.address)
        : undefined,
    abi: ERC20_BALANCE_ABI,
    functionName: "balanceOf",
    args: walletAddress ? [walletAddress] : undefined,
    chainId: inkMainnet.id,
    query: {
      enabled:
        open && !!walletAddress && !!lookupResult && isAddress(lookupResult.address),
      staleTime: 10_000,
    },
  });

  const filteredMarkets = useMemo<ExtendedSpotMarket[]>(() => {
    let list = allMarkets.filter((m) => {
      switch (activeTab) {
        case "ALL":
          return true;
        case "NEW":
          return Boolean(m.isNewPool || m.dexPair?.isNewPool);
        case "GRADUATED":
          return Boolean(m.isExternalDex && m.hasDexPool !== false);
        case "SENTRY":
          return matchesSourceTab(m, "Sentry");
        case "HOOKIT":
          return matchesSourceTab(m, "Hookit");
        case "KRAKT":
          return matchesSourceTab(m, "Krakt");
        case "XSTOCKS":
          return m.category === "xStocks";
        case "EQUITIES":
          return isEquityMarket(m);
        case "INDICES":
          return isIndexMarket(m);
      }
    });

    if (activeTab === "NEW") {
      list = [...list].sort((a, b) => {
        const aTs = a.dexPair?.poolCreatedAt ? Date.parse(a.dexPair.poolCreatedAt) : 0;
        const bTs = b.dexPair?.poolCreatedAt ? Date.parse(b.dexPair.poolCreatedAt) : 0;
        if (bTs !== aTs) return bTs - aTs;
        return (
          (b.dexPair?.volume24hUsd ?? b.volume24hUsd ?? 0) -
          (a.dexPair?.volume24hUsd ?? a.volume24hUsd ?? 0)
        );
      });
    } else if (
      activeTab === "GRADUATED" ||
      activeTab === "SENTRY" ||
      activeTab === "HOOKIT" ||
      activeTab === "KRAKT"
    ) {
      list = [...list].sort(
        (a, b) =>
          (b.dexPair?.volume24hUsd ?? b.volume24hUsd ?? 0) -
          (a.dexPair?.volume24hUsd ?? a.volume24hUsd ?? 0),
      );
    }

    const q = trimmedSearch.toLowerCase();
    if (!q) return list;

    return list.filter(
      (m) =>
        m.pair.toLowerCase().includes(q) ||
        m.base.toLowerCase().includes(q) ||
        m.quote.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        (m.sourceTag?.toLowerCase().includes(q) ?? false) ||
        (m.venueTag?.toLowerCase().includes(q) ?? false) ||
        (coreAddressByMarketId[m.id]?.toLowerCase().includes(q) ?? false) ||
        (m.dexPair?.dexName.toLowerCase().includes(q) ?? false) ||
        (m.dexPair?.venueTag?.toLowerCase().includes(q) ?? false) ||
        (m.dexPair?.baseName.toLowerCase().includes(q) ?? false) ||
        (m.dexPair?.baseAddress.toLowerCase().includes(q) ?? false) ||
        (m.dexPair?.pairAddress.toLowerCase().includes(q) ?? false),
    );
  }, [allMarkets, activeTab, trimmedSearch, coreAddressByMarketId]);

  if (!open) return null;

  const pickMarket = (id: string) => {
    onSelectMarket(id);
    setSearch("");
    onClose();
  };

  const pickLookup = (lookup: TokenLookupResult) => {
    onImportLookup(lookup);
    setSearch("");
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Market Explorer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0B0E]/70 p-3 sm:p-6 backdrop-blur-sm dark:bg-[#161619]/82"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[86vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <h2 className="font-display text-base sm:text-lg font-extrabold tracking-tight text-fg">
              Market Explorer
            </h2>
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2.5 py-0.5 font-mono text-[11px] font-medium text-fg-muted">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  dexIsLive ? "bg-emerald-500 dark:bg-emerald-400" : "bg-amber-500"
                }`}
              />
              {dexSource === "geckoterminal"
                ? "GeckoTerminal"
                : dexSource === "dexscreener"
                  ? "DexScreener"
                  : "Delayed"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefreshDex}
              disabled={dexFetching}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-panel-2 px-2.5 text-xs font-semibold text-fg-muted transition hover:text-fg disabled:opacity-50 cursor-pointer"
            >
              {dexFetching ? "Syncing…" : "Refresh"}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Market Explorer"
              className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-panel-2 text-fg-muted transition hover:text-fg cursor-pointer"
            >
              <CloseIcon />
            </button>
          </div>
        </div>

        {/* Search Input + Ink Mainnet (57073) Badge */}
        <div className="border-b border-line px-4 py-3 sm:px-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
              <input
                ref={inputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Paste contract address (0x...) or search name, symbol..."
                className="input h-10 w-full rounded-xl pl-10 pr-9 text-xs sm:text-sm"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 grid h-5 w-5 place-items-center rounded-md text-fg-subtle hover:text-fg cursor-pointer"
                >
                  <CloseIcon size={12} />
                </button>
              )}
            </div>

            <div className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-line bg-panel-2 px-3.5 font-mono text-xs font-semibold text-fg-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
              <span>Ink Mainnet (57073)</span>
            </div>
          </div>

          {/* Automatic Debounced 0x... On-Chain Lookup Card */}
          {pastedAddress && (
            <div className="mt-3 rounded-xl border border-line bg-panel-2/70 p-3">
              <div className="mb-1.5 flex items-center justify-between text-[10px] font-mono font-semibold uppercase tracking-wider text-fg-subtle">
                <span>On-Chain Contract Lookup</span>
                <span>{shortAddress(pastedAddress, 6)}</span>
              </div>

              {lookupLoading ? (
                <div className="flex items-center gap-2.5 py-2 text-xs text-fg-muted">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-fg" />
                  <span>
                    Resolving metadata &amp; graduated Ink DEX pools for{" "}
                    <span className="font-mono">{shortAddress(pastedAddress, 4)}</span>…
                  </span>
                </div>
              ) : lookupResult ? (
                <div className="space-y-2.5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3">
                      <PairLogo
                        logo={lookupResult.logo}
                        symbol={lookupResult.symbol}
                        padded={lookupResult.logoPadded}
                        size={32}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-bold text-fg">
                            {lookupResult.symbol}
                            {lookupResult.quoteSymbol ? ` / ${lookupResult.quoteSymbol}` : ""}
                          </span>
                          <SpotSourceBadge tag={lookupResult.sourceTag} />
                          <SpotVenueBadge venue={lookupResult.venueTag} />
                          {!lookupResult.hasDexPool && (
                            <span className="rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                              Ungraduated
                            </span>
                          )}
                        </div>
                        <div className="truncate text-xs text-fg-subtle">
                          {lookupResult.name} ·{" "}
                          <span className="font-mono">{shortAddress(lookupResult.address, 4)}</span>
                          {walletAddress && pastedBalance !== undefined && (
                            <span className="ml-2 font-mono text-fg-muted">
                              · Bal: {formatWalletBal(pastedBalance, lookupResult.decimals)}{" "}
                              {lookupResult.symbol}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 sm:justify-end">
                      <div className="text-left sm:text-right font-mono tabular-nums text-xs">
                        {lookupResult.hasDexPool && lookupResult.priceUsd ? (
                          <>
                            <div className="font-bold text-fg">
                              $
                              {fmtPrice(
                                lookupResult.priceUsd,
                                lookupResult.priceUsd < 0.01 ? 6 : 4,
                              )}
                            </div>
                            <div className="text-[11px] text-fg-subtle">
                              Liq {fmtCompactUsd(lookupResult.liquidityUsd)}
                            </div>
                          </>
                        ) : (
                          <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                            No DEX pool
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => pickLookup(lookupResult)}
                        className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg bg-[#0F172A] px-3.5 text-xs font-semibold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#161619] dark:hover:bg-white/90 cursor-pointer"
                      >
                        {lookupResult.hasDexPool ? "Trade" : "Inspect"}
                      </button>
                    </div>
                  </div>

                  {!lookupResult.hasDexPool && (
                    <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200">
                      No DEX pool yet (bonding curve / ungraduated)
                    </div>
                  )}
                </div>
              ) : lookupError ? (
                <div className="py-1 text-xs text-fg-muted">{lookupError}</div>
              ) : null}
            </div>
          )}
        </div>

        {/* Filter Tabs + Live Visible-Market Count */}
        <div className="flex flex-col gap-2 border-b border-line bg-panel-2/40 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto">
            {EXPLORER_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 font-mono text-[11px] font-semibold tracking-wide transition cursor-pointer ${
                    active
                      ? "bg-[#0F172A] text-white dark:bg-white dark:text-[#161619]"
                      : "text-fg-muted hover:bg-panel hover:text-fg"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="shrink-0 font-mono tabular-nums text-[11px] font-medium text-fg-subtle">
            {filteredMarkets.length} {filteredMarkets.length === 1 ? "market" : "markets"} visible
          </div>
        </div>

        {/* Wide Market Table */}
        <div className="flex-1 overflow-y-auto">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 border-b border-line bg-panel text-[10.5px] font-mono font-semibold uppercase tracking-wider text-fg-subtle">
              <tr>
                <th className="py-2.5 pl-4 pr-3 sm:pl-6">Market</th>
                <th className="px-3 py-2.5 text-right">Mark Price</th>
                <th className="px-3 py-2.5 text-right">24h Change</th>
                <th className="hidden px-3 py-2.5 text-right md:table-cell">24h Volume</th>
                <th className="py-2.5 pl-3 pr-4 text-right sm:pr-6">Trade</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60 text-sm">
              {dexLoading && (activeTab === "GRADUATED" || activeTab === "NEW" || activeTab === "SENTRY" || activeTab === "HOOKIT" || activeTab === "KRAKT") ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={`skel-${idx}`}>
                    <td colSpan={5} className="px-4 py-3 sm:px-6">
                      <div className="h-9 animate-pulse rounded-xl bg-panel-2/70" />
                    </td>
                  </tr>
                ))
              ) : filteredMarkets.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-14 text-center text-xs sm:text-sm text-fg-subtle">
                    {activeTab === "SENTRY" || activeTab === "HOOKIT" || activeTab === "KRAKT"
                      ? `No graduated ${activeTab.charAt(0) + activeTab.slice(1).toLowerCase()} pools matched yet. Paste any Ink Mainnet 0x contract address above to look up a token directly.`
                      : "No matching markets found. Paste any Ink Mainnet 0x contract address above to inspect it."}
                  </td>
                </tr>
              ) : (
                filteredMarkets.map((m) => {
                  const isSelected = m.id === selectedMarketId;
                  const volUsd = m.isExternalDex && m.dexPair
                    ? m.dexPair.volume24hUsd > 0
                      ? m.dexPair.volume24hUsd
                      : null
                    : m.volume24hUsd;
                  const liqUsd =
                    m.isExternalDex && m.dexPair && m.dexPair.liquidityUsd > 0
                      ? m.dexPair.liquidityUsd
                      : null;
                  const badgeTag: DexTokenSourceTag | "xStocks" | undefined = m.isExternalDex
                    ? m.sourceTag ?? m.dexPair?.sourceTag ?? "Ink DEX"
                    : m.category === "xStocks"
                      ? "xStocks"
                      : undefined;
                  const venueTag = m.venueTag ?? m.dexPair?.venueTag;
                  const subtitle = m.isExternalDex && m.dexPair
                    ? `${m.dexPair.baseName} · ${m.dexPair.dexName}`
                    : m.name;

                  return (
                    <tr
                      key={m.id}
                      onClick={() => pickMarket(m.id)}
                      className={`group transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-slate-900/[0.05] dark:bg-white/[0.045]"
                          : "hover:bg-panel-2/65"
                      }`}
                    >
                      {/* MARKET */}
                      <td className="py-3 pl-4 pr-3 sm:pl-6">
                        <div className="flex min-w-0 items-center gap-3">
                          <PairLogo
                            logo={m.logo}
                            symbol={m.base}
                            padded={m.logoPadded}
                            size={28}
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate font-bold text-fg">{m.pair}</span>
                              {badgeTag && <SpotSourceBadge tag={badgeTag} />}
                              {venueTag && <SpotVenueBadge venue={venueTag} />}
                              {m.hasDexPool === false && (
                                <span className="rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                  No pool
                                </span>
                              )}
                            </div>
                            <div className="truncate text-xs text-fg-subtle">{subtitle}</div>
                          </div>
                        </div>
                      </td>

                      {/* MARK PRICE */}
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-xs sm:text-sm font-semibold text-fg">
                        {m.price !== null ? `$${fmtPrice(m.price, m.priceDecimals)}` : "—"}
                      </td>

                      {/* 24H CHANGE */}
                      <td
                        className={`px-3 py-3 text-right font-mono tabular-nums text-xs sm:text-sm font-semibold ${
                          m.change24h === null
                            ? "text-fg-subtle"
                            : m.change24h >= 0
                              ? "text-up"
                              : "text-down"
                        }`}
                      >
                        {m.change24h !== null
                          ? `${m.change24h >= 0 ? "+" : ""}${m.change24h.toFixed(2)}%`
                          : "—"}
                      </td>

                      {/* 24H VOLUME */}
                      <td className="hidden px-3 py-3 text-right font-mono tabular-nums md:table-cell">
                        <div className="text-xs sm:text-sm font-medium text-fg">
                          {fmtCompactUsd(volUsd)}
                        </div>
                        {liqUsd !== null && (
                          <div className="text-[11px] text-fg-subtle">
                            Liq {fmtCompactUsd(liqUsd)}
                          </div>
                        )}
                      </td>

                      {/* TRADE */}
                      <td className="py-3 pl-3 pr-4 text-right sm:pr-6">
                        <div className="inline-flex items-center justify-end gap-2">
                          <span className="hidden sm:inline-flex items-center rounded-md border border-line bg-panel-2 px-2 py-1 font-mono text-[10.5px] font-semibold text-fg-muted">
                            {m.isExternalDex ? "Ink DEX" : "Spot"}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              pickMarket(m.id);
                            }}
                            className="inline-flex h-8 items-center justify-center rounded-lg bg-[#0F172A] px-3.5 text-xs font-semibold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#161619] dark:hover:bg-white/90 cursor-pointer"
                          >
                            Trade
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer Bar */}
        <div className="flex items-center justify-between gap-2 border-t border-line bg-panel-2/50 px-4 py-2 text-[11px] text-fg-subtle sm:px-6">
          <span>Graduated Ink Mainnet pools · Sentry · Hookit · Krakt · InkyPump · Uniswap</span>
          <span className="hidden font-mono sm:inline">Press Esc to close</span>
        </div>
      </div>
    </div>
  );
}

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

function CloseIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}
