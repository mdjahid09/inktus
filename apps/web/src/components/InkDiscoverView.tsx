"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useReadContract } from "wagmi";
import { formatUnits, getAddress, isAddress, parseAbi, type Address } from "viem";
import { PairLogo } from "@/components/PairLogo";
import { SpotSourceBadge, SpotVenueBadge } from "@/components/SpotMarketExplorerModal";
import { inkMainnet } from "@/lib/chains";
import {
  getSanitizedMarketCapUsd,
  HOOKIT_TOKEN_ADDRESS,
  KRAKT_TOKEN_ADDRESS,
  lookupInkTokenByAddress,
  SENTRY_TOKEN_ADDRESS,
  type DexFeedSource,
  type ExtendedSpotMarket,
  type TokenLookupResult,
} from "@/lib/dexTokens";
import { formatSmall, shortAddress } from "@/lib/format";
import { isOfficialToken } from "@/lib/officialTokens";
import { fmtCompactUsd } from "@/lib/showcaseMarkets";

type DiscoverPreset = "mcap" | "trending" | "new" | "gainers" | "volume";
type SortColumn = "mcap" | "volume" | "change24h" | "price" | "trending" | "new";
type SortDirection = "desc" | "asc";
type SourceFilter = "All" | "Sentry" | "Hookit" | "Krakt" | "InkyPump" | "Uniswap" | "Ink DEX";

const SOURCE_FILTERS: readonly SourceFilter[] = [
  "All",
  "Sentry",
  "Hookit",
  "Krakt",
  "InkyPump",
  "Uniswap",
  "Ink DEX",
] as const;

const PRESET_PILLS: readonly { id: DiscoverPreset; label: string }[] = [
  { id: "mcap", label: "Mcap" },
  { id: "trending", label: "Trending" },
  { id: "new", label: "New" },
  { id: "gainers", label: "Gainers" },
  { id: "volume", label: "Volume" },
] as const;

const ERC20_BAL_ABI = parseAbi(["function balanceOf(address owner) view returns (uint256)"]);

/** Canonical Ink Mainnet (57073) wrapped/bridged major, stablecoin, and xStock addresses. */
const GENERAL_WRAPPER_ADDRESSES = new Set<string>([
  "0x0000000000000000000000000000000000000000", // ETH
  "0x4200000000000000000000000000000000000006", // WETH
  "0x2d270e6886d130d724215a266106e6832161eaed", // USDC
  "0x0200c29006150606b650577bbe7b6248f58470c1", // USDT0
  "0xe343167631d89b6ffc58b88d6b7fb0228795491d", // USDG
  "0x73e0c0d45e048d25fc26fa3159b0aa04bfa4db98", // kBTC
  "0xad09cd20e513e4d8cb78036f77ab9afde8555929", // kHYPE
  "0xe7e553cd128f0011777323a0b44a7b96ea1cb540", // wSPYx
  "0xa8ddb5cd96b5222afe198316e9a57caa642850d5", // wNVDAx
  "0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171", // wTSLAx
  "0x943bf64d566c32a2bcd41ac92fb63c111cc9de8f", // wAAPLx
  "0x8e2eed8b8b5e13ea7bf38e50d7821d2c57309072", // wSPCXx
  "0xb724964f0671bc623338f73f5b1581001c69c842", // wPLTRx
  "0x6010324e4c19a7d6c6d0d508194816ef4f0565d7", // wNFLXx
]);

/** General bridged majors, stablecoins, LSTs/LRTs, and DeFi wrappers ranked below launchpad/meme pools in Mcap view. */
const GENERAL_WRAPPER_SYMBOLS = new Set<string>([
  "ETH",
  "WETH",
  "WETH.E",
  "BTC",
  "WBTC",
  "KBTC",
  "CBBTC",
  "TBTC",
  "SOL",
  "WSOL",
  "HYPE",
  "KHYPE",
  "USDC",
  "USDC.E",
  "USDBC",
  "USDT",
  "USDT0",
  "USDG",
  "DAI",
  "USDE",
  "SUSDE",
  "USDS",
  "SUSDS",
  "FRAX",
  "PYUSD",
  "EURC",
  "GHO",
  "LUSD",
  "CRVUSD",
  "WSTETH",
  "STETH",
  "WEETH",
  "EZETH",
  "RETH",
  "CBETH",
  "RSETH",
  "METH",
  "FRXETH",
  "SFRXETH",
  "SWETH",
  "OETH",
  "BNB",
  "WBNB",
  "AVAX",
  "WAVAX",
  "SUI",
  "ARB",
  "OP",
  "LINK",
  "UNI",
  "AAVE",
  "CRV",
  "MKR",
  "LDO",
  "AERO",
  "VELO",
  "PENDLE",
  "ENA",
  "EIGEN",
  "MORPHO",
  "COMP",
  "SNX",
  "BAL",
  "FXS",
  "RPL",
  "GMX",
  "POL",
  "MATIC",
  "SUPER",
  "SWELL",
  "W",
]);

const LAUNCHPAD_QUOTE_SYMBOLS = new Set<string>(["HKT", "SENTRY", "KRAKT"]);

/**
 * Classifies a market for default `Mcap` ordering:
 * - Tier 0: Ink launchpad & meme pools (Hookit, Sentry, InkyPump, Krakt, ecosystem/meme tokens)
 * - Tier 1: General wrappers, stablecoins, bridged majors, LSTs/LRTs, xStocks, & other tokens
 */
function getDiscoverMcapTier(m: ExtendedSpotMarket): 0 | 1 {
  const baseAddr = m.dexPair?.baseAddress?.toLowerCase() ?? "";
  const baseSym = m.base.trim().replace(/₮/g, "T");
  const baseSymUpper = baseSym.toUpperCase();
  const baseName = (m.dexPair?.baseName || m.name || "").trim();
  const src = m.sourceTag ?? m.dexPair?.sourceTag ?? "Ink DEX";
  const venue = m.venueTag ?? m.dexPair?.venueTag;
  const quoteUpper = (m.quote || m.dexPair?.quoteSymbol || "").trim().toUpperCase();
  const dexMeta = `${m.dexPair?.dexName ?? ""} ${m.dexPair?.dexUrl ?? ""}`.toLowerCase();

  // Explicit wrappers, stablecoins, bridged majors, and tokenized xStocks always belong in Tier 1
  if (
    GENERAL_WRAPPER_ADDRESSES.has(baseAddr) ||
    GENERAL_WRAPPER_SYMBOLS.has(baseSymUpper) ||
    m.category === "xStocks" ||
    /^w[A-Z]{2,6}x$/i.test(baseSym)
  ) {
    return 1;
  }

  // Explicit launchpad / meme origin signals -> Tier 0
  const isExplicitLaunchpad =
    src === "Hookit" ||
    src === "Sentry" ||
    src === "Krakt" ||
    venue === "InkyPump" ||
    Boolean(m.isPinned || m.dexPair?.isPinned) ||
    LAUNCHPAD_QUOTE_SYMBOLS.has(quoteUpper) ||
    /hookit|sentry|krakt|inkypump|inkyswap|calamari/.test(dexMeta);

  if (isExplicitLaunchpad) return 0;

  // Generic bridged/wrapped/staked/stablecoin protocol assets -> Tier 1
  if (
    /\b(wrapped|bridged|staked|restaked|liquid staking|usd coin|tether|global dollar|stablecoin|xstock|synthetic)\b/i.test(
      baseName,
    )
  ) {
    return 1;
  }

  // Remaining non-wrapper Ink native / meme pools -> Tier 0
  return 0;
}

function getMcapValue(m: ExtendedSpotMarket): number | null {
  return getSanitizedMarketCapUsd(m);
}

function getVolumeValue(m: ExtendedSpotMarket): number | null {
  const v = m.dexPair?.volume24hUsd ?? m.volume24hUsd ?? null;
  return v !== null && Number.isFinite(v) && v > 0 ? v : null;
}

function getLiquidityValue(m: ExtendedSpotMarket): number | null {
  const v = m.dexPair?.liquidityUsd ?? null;
  return v !== null && Number.isFinite(v) && v > 0 ? v : null;
}

/** Formats real pool age from an ISO creation timestamp (returns null when missing; never fabricated). */
function formatPoolAge(iso?: string): string | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

/** Formats live token USD prices using clean subscript notation for tiny decimals (e.g. `$0.0₄527`). */
function formatDiscoverPrice(price: number | null): string {
  if (price === null || !Number.isFinite(price) || price <= 0) return "—";
  if (price < 0.001) return `$${formatSmall(price, 4)}`;
  if (price < 1) return `$${price.toFixed(4)}`;
  if (price < 100) return `$${price.toFixed(2)}`;
  return `$${price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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

function marketOriginLabel(m: ExtendedSpotMarket): string {
  const src = m.sourceTag ?? m.dexPair?.sourceTag;
  const venue = m.venueTag ?? m.dexPair?.venueTag;
  if (src && src !== "Ink DEX") return src;
  if (venue) return venue;
  return m.dexPair?.dexName || "Ink DEX";
}

function matchesSourceFilter(m: ExtendedSpotMarket, filter: SourceFilter): boolean {
  if (filter === "All") return true;
  const src = m.sourceTag ?? m.dexPair?.sourceTag ?? "Ink DEX";
  const venue = m.venueTag ?? m.dexPair?.venueTag;
  const baseAddr = m.dexPair?.baseAddress?.toLowerCase();
  const hay = [
    m.base,
    m.name,
    src,
    venue ?? "",
    m.dexPair?.dexName ?? "",
    m.dexPair?.baseName ?? "",
    m.dexPair?.dexUrl ?? "",
  ]
    .join(" ")
    .toLowerCase();

  switch (filter) {
    case "Sentry":
      return src === "Sentry" || baseAddr === SENTRY_TOKEN_ADDRESS.toLowerCase() || /\bsentry\b|calamari/.test(hay);
    case "Hookit":
      return src === "Hookit" || baseAddr === HOOKIT_TOKEN_ADDRESS.toLowerCase() || /\bhookit\b|hookitfun/.test(hay);
    case "Krakt":
      return src === "Krakt" || baseAddr === KRAKT_TOKEN_ADDRESS.toLowerCase() || /\bkrakt\b/.test(hay);
    case "InkyPump":
      return venue === "InkyPump" || /inkypump|inkyswap/.test(hay);
    case "Uniswap":
      return venue === "Uniswap" || /uniswap|calamari/.test(hay);
    case "Ink DEX":
      return src === "Ink DEX";
  }
}

interface InkDiscoverViewProps {
  markets: ExtendedSpotMarket[];
  isLoading: boolean;
  isFetching: boolean;
  isLive: boolean;
  source: DexFeedSource;
  walletAddress?: Address;
  onRefresh: () => void;
  onSelectToken: (market: ExtendedSpotMarket) => void;
  onImportLookup: (lookup: TokenLookupResult) => void;
}

export function InkDiscoverView({
  markets,
  isLoading,
  isFetching,
  isLive,
  source,
  walletAddress,
  onRefresh,
  onSelectToken,
  onImportLookup,
}: InkDiscoverViewProps) {
  const [activePreset, setActivePreset] = useState<DiscoverPreset | null>("mcap");
  const [sortCol, setSortCol] = useState<SortColumn>("mcap");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("All");
  const [search, setSearch] = useState("");

  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<TokenLookupResult | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (filtersOpen) {
      const t = window.setTimeout(() => searchInputRef.current?.focus(), 40);
      return () => window.clearTimeout(t);
    }
  }, [filtersOpen]);

  const trimmedSearch = search.trim();

  const pastedAddress = useMemo<Address | null>(() => {
    if (!isAddress(trimmedSearch)) return null;
    const low = trimmedSearch.toLowerCase();
    const exists = markets.some(
      (m) =>
        m.dexPair?.baseAddress.toLowerCase() === low ||
        m.dexPair?.pairAddress.toLowerCase() === low,
    );
    if (exists) return null;
    try {
      return getAddress(trimmedSearch);
    } catch {
      return null;
    }
  }, [trimmedSearch, markets]);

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
    abi: ERC20_BAL_ABI,
    functionName: "balanceOf",
    args: walletAddress ? [walletAddress] : undefined,
    chainId: inkMainnet.id,
    query: {
      enabled: Boolean(walletAddress && lookupResult && isAddress(lookupResult.address)),
      staleTime: 10_000,
    },
  });

  const handleSelectPreset = (preset: DiscoverPreset) => {
    setActivePreset(preset);
    setSortDir("desc");
    switch (preset) {
      case "mcap":
        setSortCol("mcap");
        break;
      case "trending":
        setSortCol("trending");
        break;
      case "new":
        setSortCol("new");
        break;
      case "gainers":
        setSortCol("change24h");
        break;
      case "volume":
        setSortCol("volume");
        break;
    }
  };

  const handleHeaderSort = (col: "mcap" | "volume" | "change24h" | "price") => {
    if (sortCol === col) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortCol(col);
      setSortDir("desc");
    }
    if (col === "mcap") setActivePreset("mcap");
    else if (col === "volume") setActivePreset("volume");
    else if (col === "change24h") setActivePreset("gainers");
    else setActivePreset(null);
  };

  const visibleMarkets = useMemo<ExtendedSpotMarket[]>(() => {
    let list = markets.filter((m) => matchesSourceFilter(m, sourceFilter));

    if (activePreset === "new") {
      const onlyNew = list.filter((m) => m.isNewPool || m.dexPair?.isNewPool);
      if (onlyNew.length > 0) list = onlyNew;
    }

    const q = trimmedSearch.toLowerCase();
    if (q) {
      list = list.filter(
        (m) =>
          m.base.toLowerCase().includes(q) ||
          m.pair.toLowerCase().includes(q) ||
          m.name.toLowerCase().includes(q) ||
          (m.sourceTag?.toLowerCase().includes(q) ?? false) ||
          (m.venueTag?.toLowerCase().includes(q) ?? false) ||
          (m.dexPair?.dexName.toLowerCase().includes(q) ?? false) ||
          (m.dexPair?.baseName.toLowerCase().includes(q) ?? false) ||
          (m.dexPair?.baseAddress.toLowerCase().includes(q) ?? false) ||
          (m.dexPair?.pairAddress.toLowerCase().includes(q) ?? false),
      );
    }

    const dir = sortDir === "desc" ? -1 : 1;

    return [...list].sort((a, b) => {
      // Pin the official verified Kortex token strictly at the top of Discover
      const aOfficial = isOfficialToken(a.dexPair?.baseAddress) ? 1 : 0;
      const bOfficial = isOfficialToken(b.dexPair?.baseAddress) ? 1 : 0;
      if (aOfficial !== bOfficial) return bOfficial - aOfficial;

      if (sortCol === "mcap") {
        // Prioritize launchpad & meme pools ahead of general wrappers/other tokens,
        // keeping live MCAP ordered within each tier (rows missing MCAP stay at the bottom of their tier).
        const tierA = getDiscoverMcapTier(a);
        const tierB = getDiscoverMcapTier(b);
        if (tierA !== tierB) return tierA - tierB;

        const av = getMcapValue(a);
        const bv = getMcapValue(b);
        if (av === null && bv === null) {
          return (getVolumeValue(b) ?? 0) - (getVolumeValue(a) ?? 0);
        }
        if (av === null) return 1;
        if (bv === null) return -1;
        if (av !== bv) return (av - bv) * dir;
        return (getVolumeValue(b) ?? 0) - (getVolumeValue(a) ?? 0);
      }

      if (sortCol === "volume") {
        const av = getVolumeValue(a);
        const bv = getVolumeValue(b);
        if (av === null && bv === null) return 0;
        if (av === null) return 1;
        if (bv === null) return -1;
        return (av - bv) * dir;
      }

      if (sortCol === "change24h") {
        const av = a.change24h;
        const bv = b.change24h;
        if (av === null && bv === null) return 0;
        if (av === null) return 1;
        if (bv === null) return -1;
        return (av - bv) * dir;
      }

      if (sortCol === "price") {
        const av = a.price !== null && a.price > 0 ? a.price : null;
        const bv = b.price !== null && b.price > 0 ? b.price : null;
        if (av === null && bv === null) return 0;
        if (av === null) return 1;
        if (bv === null) return -1;
        return (av - bv) * dir;
      }

      if (sortCol === "new") {
        const aNew = a.isNewPool || a.dexPair?.isNewPool ? 1 : 0;
        const bNew = b.isNewPool || b.dexPair?.isNewPool ? 1 : 0;
        if (aNew !== bNew) return bNew - aNew;
        const aTs = a.poolCreatedAt ? Date.parse(a.poolCreatedAt) : 0;
        const bTs = b.poolCreatedAt ? Date.parse(b.poolCreatedAt) : 0;
        if (aTs !== bTs) return bTs - aTs;
        return (getVolumeValue(b) ?? 0) - (getVolumeValue(a) ?? 0);
      }

      // Trending: prioritize GeckoTerminal trending pools + active 24h txns & volume
      const aTrend = a.isTrending || a.dexPair?.isTrending ? 1 : 0;
      const bTrend = b.isTrending || b.dexPair?.isTrending ? 1 : 0;
      if (aTrend !== bTrend) return bTrend - aTrend;
      const aTx = a.dexPair?.txns24h ?? 0;
      const bTx = b.dexPair?.txns24h ?? 0;
      if (aTx !== bTx) return bTx - aTx;
      return (getVolumeValue(b) ?? 0) - (getVolumeValue(a) ?? 0);
    });
  }, [markets, sourceFilter, activePreset, trimmedSearch, sortCol, sortDir]);

  const activeFilterCount = (sourceFilter !== "All" ? 1 : 0) + (trimmedSearch ? 1 : 0);

  return (
    <div className="space-y-4 pb-8">
      {/* Top Header & Sort/Filter Controls Row */}
      <div className="flex flex-col gap-3.5 pt-1 lg:flex-row lg:items-center lg:justify-between">
        <h1 className="font-display text-2xl sm:text-[1.75rem] font-extrabold tracking-tight text-fg">
          Discover
        </h1>

        {/* Right: Sort Pills + Filters Trigger */}
        <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 lg:pb-0">
          <div className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-line bg-panel p-1">
            {PRESET_PILLS.map((pill) => {
              const active = activePreset === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => handleSelectPreset(pill.id)}
                  className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    active
                      ? "bg-[#0F172A] text-white dark:bg-white dark:text-[#161619]"
                      : "text-fg-muted hover:text-fg"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            className={`inline-flex h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3.5 text-xs font-semibold transition cursor-pointer ${
              filtersOpen || activeFilterCount > 0
                ? "border-[#6D5CE7]/40 bg-[#6D5CE7]/10 text-[#6D5CE7] dark:border-[#9B8CFF]/40 dark:bg-[#9B8CFF]/12 dark:text-[#9B8CFF]"
                : "border-line bg-panel text-fg-muted hover:text-fg"
            }`}
          >
            <FilterIcon />
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="grid h-4 min-w-4 place-items-center rounded-full bg-[#6D5CE7] px-1 font-mono text-[10px] font-bold text-white dark:bg-[#9B8CFF] dark:text-[#161619]">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Expandable Filters & Paste-Address Lookup Bar */}
      {filtersOpen && (
        <div className="space-y-3 rounded-2xl border border-line bg-panel p-4">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            {/* Source / Venue Filter Pills */}
            <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto">
              {SOURCE_FILTERS.map((sf) => {
                const active = sourceFilter === sf;
                return (
                  <button
                    key={sf}
                    type="button"
                    onClick={() => setSourceFilter(sf)}
                    className={`shrink-0 whitespace-nowrap rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition cursor-pointer ${
                      active
                        ? "border-[#0F172A] bg-[#0F172A] text-white dark:border-white dark:bg-white dark:text-[#161619]"
                        : "border-line bg-panel-2/60 text-fg-muted hover:text-fg"
                    }`}
                  >
                    {sf}
                  </button>
                );
              })}
            </div>

            {/* Search / Paste 0x... Contract Address */}
            <div className="relative w-full lg:max-w-sm">
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Paste 0x... contract address or search symbol..."
                className="input h-9 w-full rounded-xl pl-9 pr-8 text-xs"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-fg-subtle hover:text-fg cursor-pointer"
                >
                  ×
                </button>
              )}
            </div>
          </div>

          {/* Debounced On-Chain 0x... Contract Lookup Result */}
          {pastedAddress && (
            <div className="rounded-xl border border-line bg-panel-2/65 p-3">
              <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                <span>Ink Mainnet Contract Lookup</span>
                <span>{shortAddress(pastedAddress, 6)}</span>
              </div>

              {lookupLoading ? (
                <div className="flex items-center gap-2.5 py-1.5 text-xs text-fg-muted">
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-line border-t-fg" />
                  <span>
                    Resolving metadata &amp; DEX liquidity for{" "}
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
                        size={30}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-bold text-fg">
                            {lookupResult.symbol}
                          </span>
                          <SpotSourceBadge tag={lookupResult.sourceTag} />
                          <SpotVenueBadge venue={lookupResult.venueTag} />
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
                      <div className="text-left font-mono tabular-nums text-xs sm:text-right">
                        {lookupResult.hasDexPool && lookupResult.priceUsd ? (
                          <>
                            <div className="font-bold text-fg">
                              {formatDiscoverPrice(lookupResult.priceUsd)}
                            </div>
                            <div className="text-[11px] text-fg-subtle">
                              Liq {fmtCompactUsd(lookupResult.liquidityUsd)}
                            </div>
                          </>
                        ) : (
                          <div className="font-semibold text-amber-700 dark:text-amber-300">
                            No DEX pool
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => onImportLookup(lookupResult)}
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
      )}

      {/* Full-Width Ink Mainnet Discover Table */}
      <div className="overflow-hidden rounded-2xl border border-line bg-panel">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-line bg-panel-2/45 font-mono text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                <th className="py-3 pl-4 pr-3 sm:pl-5">Token</th>
                <th className="px-3 py-3 text-right">
                  <SortableHeader
                    label="Price"
                    active={sortCol === "price"}
                    dir={sortDir}
                    onClick={() => handleHeaderSort("price")}
                  />
                </th>
                <th className="px-3 py-3 text-right">
                  <SortableHeader
                    label="24h"
                    active={sortCol === "change24h"}
                    dir={sortDir}
                    onClick={() => handleHeaderSort("change24h")}
                  />
                </th>
                <th className="hidden px-3 py-3 text-right sm:table-cell">
                  <SortableHeader
                    label="Volume"
                    active={sortCol === "volume"}
                    dir={sortDir}
                    onClick={() => handleHeaderSort("volume")}
                  />
                </th>
                <th className="hidden px-3 py-3 text-right md:table-cell">
                  <SortableHeader
                    label="Mcap"
                    active={sortCol === "mcap"}
                    dir={sortDir}
                    onClick={() => handleHeaderSort("mcap")}
                  />
                </th>
                <th className="hidden px-3 py-3 text-right lg:table-cell">Liq</th>
                <th className="py-3 pl-3 pr-4 text-right sm:pr-5">Action</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-line/60 text-sm">
              {isLoading ? (
                Array.from({ length: 10 }).map((_, idx) => (
                  <tr key={`discover-skel-${idx}`}>
                    <td colSpan={7} className="px-4 py-3 sm:px-5">
                      <div className="h-10 animate-pulse rounded-xl bg-panel-2/70" />
                    </td>
                  </tr>
                ))
              ) : visibleMarkets.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-14 text-center text-xs sm:text-sm text-fg-subtle">
                    No matching Ink Mainnet tokens found. Open{" "}
                    <button
                      type="button"
                      onClick={() => setFiltersOpen(true)}
                      className="font-semibold text-fg underline underline-offset-2 cursor-pointer"
                    >
                      Filters
                    </button>{" "}
                    to paste any Ink Mainnet <span className="font-mono">0x...</span> contract address.
                  </td>
                </tr>
              ) : (
                visibleMarkets.map((m) => {
                  const isOfficial = isOfficialToken(m.dexPair?.baseAddress);
                  const mcap = getMcapValue(m);
                  const vol = getVolumeValue(m);
                  const liq = getLiquidityValue(m);
                  const age = formatPoolAge(m.poolCreatedAt ?? m.dexPair?.poolCreatedAt);
                  const origin = marketOriginLabel(m);
                  const subtitle = age ? `${origin} · ${age}` : origin;

                  return (
                    <tr
                      key={m.id}
                      onClick={() => onSelectToken(m)}
                      className={`group transition-colors cursor-pointer ${
                        isOfficial
                          ? "bg-[#3B82F6]/[0.04] hover:bg-[#3B82F6]/[0.075] dark:bg-[#3B82F6]/[0.05] dark:hover:bg-[#3B82F6]/[0.09]"
                          : "hover:bg-panel-2/60"
                      }`}
                    >
                      {/* 1. TOKEN */}
                      <td className="py-3 pl-4 pr-3 sm:pl-5">
                        <div className="flex min-w-0 items-center gap-3">
                          <PairLogo
                            logo={m.logo}
                            symbol={m.base}
                            padded={m.logoPadded}
                            size={30}
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate font-bold text-fg">{m.base}</span>
                              {isOfficial && (
                                <>
                                  <VerifiedCheckBadge />
                                  <span className="inline-flex items-center gap-1 rounded-md border border-[#3B82F6]/30 bg-[#3B82F6]/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#2563EB] dark:border-[#60A5FA]/30 dark:bg-[#3B82F6]/12 dark:text-[#60A5FA]">
                                    <PinIcon />
                                    Pinned
                                  </span>
                                </>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 truncate text-xs text-fg-subtle">
                              <span className="truncate">{subtitle}</span>
                              {mcap !== null && (
                                <span className="font-mono tabular-nums md:hidden">
                                  · MC {fmtCompactUsd(mcap)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* 2. PRICE */}
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-xs sm:text-sm font-semibold text-fg">
                        {formatDiscoverPrice(m.price)}
                      </td>

                      {/* 3. 24H */}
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

                      {/* 4. VOLUME */}
                      <td className="hidden px-3 py-3 text-right font-mono tabular-nums text-xs sm:text-sm text-fg sm:table-cell">
                        {vol !== null ? fmtCompactUsd(vol) : "—"}
                      </td>

                      {/* 5. MCAP */}
                      <td className="hidden px-3 py-3 text-right font-mono tabular-nums text-xs sm:text-sm font-semibold text-fg md:table-cell">
                        {mcap !== null ? fmtCompactUsd(mcap) : "—"}
                      </td>

                      {/* 6. LIQ */}
                      <td className="hidden px-3 py-3 text-right font-mono tabular-nums text-xs sm:text-sm text-fg-muted lg:table-cell">
                        {liq !== null ? fmtCompactUsd(liq) : "—"}
                      </td>

                      {/* 7. ACTION */}
                      <td className="py-3 pl-3 pr-4 text-right sm:pr-5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectToken(m);
                          }}
                          className="inline-flex h-8 items-center justify-center rounded-lg bg-[#0F172A] px-3.5 text-xs font-semibold text-white transition hover:bg-[#1E293B] dark:bg-white dark:text-[#161619] dark:hover:bg-white/90 cursor-pointer"
                        >
                          Trade
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function SortableHeader({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: SortDirection;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center justify-end gap-1 uppercase transition cursor-pointer ${
        active ? "text-fg" : "text-fg-subtle hover:text-fg"
      }`}
    >
      <span>{label}</span>
      <span className={`text-[10px] ${active ? "opacity-100" : "opacity-35"}`}>
        {active && dir === "asc" ? "↑" : "↓"}
      </span>
    </button>
  );
}

function FilterIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
    </svg>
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

export function VerifiedCheckBadge({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      role="img"
      aria-label="Official verified Kortex token"
      className="shrink-0 text-[#3B82F6]"
    >
      <title>Official verified Kortex token</title>
      <path
        fill="currentColor"
        d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34Z"
      />
      <path
        d="M9.2 12.4 11.1 14.3 15.2 9.9"
        stroke="#FFFFFF"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </svg>
  );
}
