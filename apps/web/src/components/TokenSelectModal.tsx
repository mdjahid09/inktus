"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getAddress, isAddress, parseAbi, type Address } from "viem";
import { useReadContract } from "wagmi";
import type { V4TokenInfo } from "@/hooks/useTokens";
import { inkMainnet } from "@/lib/chains";
import {
  lookupInkTokenByAddress,
  type DexTokenSourceTag,
  type DexTokenVenueTag,
  type TokenLookupResult,
} from "@/lib/dexTokens";
import {
  formatQuoteUnits,
  formatSmall,
  formatTaxBps,
  formatTokenAmount,
  shortAddress,
} from "@/lib/format";
import { fmtCompactUsd } from "@/lib/showcaseMarkets";
import { PairLogo } from "./PairLogo";
import { TokenAvatar } from "./TokenAvatar";

const ERC20_BAL_ABI = parseAbi(["function balanceOf(address owner) view returns (uint256)"]);

export interface SwapAsset {
  /** Lowercased address (`zeroAddress` for native ETH). */
  id: string;
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  kind: "quote" | "external" | "token";
  isNative: boolean;
  /** Local pair logo path or verified remote logo URL. */
  logo?: string;
  logoPadded?: boolean;
  /** Metadata image URL (for launched Inktus tokens). */
  image?: string;
  /** Underlying v4 token record when `kind === "token"`. */
  tokenInfo?: V4TokenInfo;
  /** Origin tag for external Ink Mainnet DEX tokens (`Sentry`, `Hookit`, `Krakt`, `Ink DEX`). */
  sourceTag?: DexTokenSourceTag;
  /** Optional settlement/graduation venue tag (`Uniswap`, `InkyPump`). */
  venueTag?: DexTokenVenueTag;
  /** Live USD price when known from DEX discovery. */
  priceUsd?: number | null;
  /** Pool liquidity USD when known from DEX discovery. */
  liquidityUsd?: number | null;
  /** Active DEX name (e.g. `Uniswap v4`, `Aero Slipstream`). */
  dexName?: string;
  /** False when a pasted ERC-20 token has no graduated DEX liquidity pool yet. */
  hasDexPool?: boolean;
}

export interface TokenSelectOption {
  asset: SwapAsset;
  balance?: bigint;
  disabled?: boolean;
  disabledReason?: string;
  routeHint?: string;
}

interface Props {
  open: boolean;
  title: string;
  selectedId?: string;
  options: TokenSelectOption[];
  walletAddress?: Address;
  chainId?: number;
  onImportAsset?: (asset: SwapAsset) => void;
  onSelect: (asset: SwapAsset) => void;
  onClose: () => void;
}

export function TokenSelectModal({
  open,
  title,
  selectedId,
  options,
  walletAddress,
  chainId = inkMainnet.id,
  onImportAsset,
  onSelect,
  onClose,
}: Props) {
  const [query, setQuery] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<TokenLookupResult | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setLookupLoading(false);
      setLookupResult(null);
      setLookupError(null);
      return;
    }
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const trimmedQuery = query.trim();
  const isPastedAddress = isAddress(trimmedQuery);
  const pastedLower = isPastedAddress ? trimmedQuery.toLowerCase() : "";

  const alreadyInOptions = useMemo(
    () => (isPastedAddress ? options.some((o) => o.asset.id === pastedLower) : false),
    [isPastedAddress, pastedLower, options],
  );

  // Automatic paste-address lookup on Ink Mainnet (57073) when pasted address isn't already listed
  useEffect(() => {
    if (!open || !isPastedAddress || alreadyInOptions || chainId !== inkMainnet.id) {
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
      void lookupInkTokenByAddress(trimmedQuery, controller.signal).then(({ token, error }) => {
        if (controller.signal.aborted) return;
        setLookupLoading(false);
        if (token) {
          setLookupResult(token);
          setLookupError(null);
        } else {
          setLookupResult(null);
          setLookupError(error ?? "Token not found on Ink Mainnet (57073).");
        }
      });
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, isPastedAddress, alreadyInOptions, chainId, trimmedQuery]);

  // Read live connected wallet balance for a pasted token lookup result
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
      enabled: Boolean(open && walletAddress && lookupResult && isAddress(lookupResult.address)),
    },
  });

  const { quotes, externals, tokens } = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    const matched = options.filter((opt) => {
      if (!q) return true;
      return (
        opt.asset.symbol.toLowerCase().includes(q) ||
        opt.asset.name.toLowerCase().includes(q) ||
        opt.asset.address.toLowerCase().includes(q) ||
        (opt.asset.sourceTag?.toLowerCase().includes(q) ?? false) ||
        (opt.asset.venueTag?.toLowerCase().includes(q) ?? false) ||
        (opt.asset.dexName?.toLowerCase().includes(q) ?? false) ||
        (opt.asset.tokenInfo?.quoteSymbol.toLowerCase().includes(q) ?? false)
      );
    });

    const sortOptions = (arr: TokenSelectOption[], preserveOrder = false) =>
      arr
        .map((opt, idx) => ({ opt, idx }))
        .sort((x, y) => {
          const a = x.opt;
          const b = y.opt;
          if (!!a.disabled !== !!b.disabled) return a.disabled ? 1 : -1;
          const ba = a.balance ?? 0n;
          const bb = b.balance ?? 0n;
          if (ba > 0n !== bb > 0n) return ba > 0n ? -1 : 1;
          if (!preserveOrder) {
            if (ba !== bb) return bb > ba ? 1 : -1;
            return a.asset.symbol.localeCompare(b.asset.symbol);
          }
          return x.idx - y.idx;
        })
        .map((x) => x.opt);

    return {
      quotes: sortOptions(matched.filter((o) => o.asset.kind === "quote"), true),
      externals: sortOptions(matched.filter((o) => o.asset.kind === "external"), true),
      tokens: sortOptions(matched.filter((o) => o.asset.kind === "token"), false),
    };
  }, [options, trimmedQuery]);

  if (!open) return null;

  const handleSelectLookup = (res: TokenLookupResult) => {
    const checksum = getAddress(res.address);
    const imported: SwapAsset = {
      id: checksum.toLowerCase(),
      address: checksum,
      symbol: res.symbol,
      name: res.name,
      decimals: res.decimals,
      kind: "external",
      isNative: false,
      logo: res.logo,
      logoPadded: res.logoPadded,
      sourceTag: res.sourceTag,
      venueTag: res.venueTag,
      priceUsd: res.priceUsd,
      liquidityUsd: res.liquidityUsd,
      dexName: res.dexName,
      hasDexPool: res.hasDexPool,
    };
    onImportAsset?.(imported);
    onSelect(imported);
    onClose();
  };

  const hasAnyListItems = quotes.length > 0 || externals.length > 0 || tokens.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[82vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-base font-bold text-fg">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close token selector"
            className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-panel-2 text-fg-muted transition hover:text-fg cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Search / Paste Contract Address */}
        <div className="border-b border-line/70 px-4 py-3">
          <div className="relative">
            <input
              ref={inputRef}
              className="input h-10 rounded-xl pl-10 pr-3 text-sm"
              placeholder="Search name, ticker, or paste 0x address…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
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
        </div>

        {/* Token list */}
        <div className="flex-1 overflow-y-auto px-2 py-2">
          {/* Pasted 0x Address Lookup Result */}
          {isPastedAddress && !alreadyInOptions && chainId === inkMainnet.id && (
            <div className="mb-3 px-1">
              <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                Ink Mainnet Contract Lookup
              </div>
              {lookupLoading ? (
                <div className="flex items-center gap-3 rounded-xl border border-line bg-panel-2/60 px-3 py-3 text-xs text-fg-muted">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-fg" />
                  <span>Looking up {shortAddress(trimmedQuery, 4)} on Ink Mainnet…</span>
                </div>
              ) : lookupResult ? (
                <div className="rounded-xl border border-line bg-panel-2/70 p-3">
                  <button
                    type="button"
                    onClick={() => handleSelectLookup(lookupResult)}
                    className="flex w-full items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <PairLogo
                        logo={lookupResult.logo}
                        symbol={lookupResult.symbol}
                        padded={lookupResult.logoPadded}
                        size={36}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-bold text-fg">
                            {lookupResult.symbol}
                          </span>
                          <SourceTagBadge tag={lookupResult.sourceTag} />
                          <VenueTagBadge venue={lookupResult.venueTag} />
                        </div>
                        <div className="flex items-center gap-1.5 truncate text-xs text-fg-muted">
                          <span className="truncate">{lookupResult.name}</span>
                          <span className="font-mono text-[11px] text-fg-subtle">
                            · {shortAddress(lookupResult.address, 4)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-mono tabular-nums">
                      {pastedBalance !== undefined && (
                        <div className="text-xs font-semibold text-fg">
                          {formatQuoteUnits(pastedBalance, lookupResult.decimals, 4)}
                        </div>
                      )}
                      {lookupResult.hasDexPool && lookupResult.priceUsd ? (
                        <div className="text-[11px] text-fg-muted">
                          ${formatSmall(lookupResult.priceUsd, 4)}
                          {lookupResult.liquidityUsd
                            ? ` · Liq ${fmtCompactUsd(lookupResult.liquidityUsd)}`
                            : ""}
                        </div>
                      ) : (
                        <div className="text-[10px] font-sans text-fg-subtle">
                          {lookupResult.decimals} dec
                        </div>
                      )}
                    </div>
                  </button>

                  {!lookupResult.hasDexPool && (
                    <div className="mt-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                      No DEX pool yet (bonding curve / ungraduated)
                    </div>
                  )}
                </div>
              ) : lookupError ? (
                <div className="rounded-xl border border-line bg-panel-2/60 px-3 py-3 text-xs text-fg-muted">
                  {lookupError}
                </div>
              ) : null}
            </div>
          )}

          {!hasAnyListItems && !(isPastedAddress && !alreadyInOptions && chainId === inkMainnet.id) ? (
            <div className="px-4 py-12 text-center text-sm text-fg-subtle">
              No matching tokens found. Paste any Ink Mainnet <span className="font-mono">0x…</span> token address to look it up.
            </div>
          ) : (
            <div className="space-y-3">
              {quotes.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                    Core Ink &amp; xStocks
                  </div>
                  <div className="space-y-0.5">
                    {quotes.map((opt) => (
                      <AssetRow
                        key={opt.asset.id}
                        opt={opt}
                        selected={selectedId === opt.asset.id}
                        onPick={() => {
                          onSelect(opt.asset);
                          onClose();
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}

              {externals.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                    Graduated Ink DEX Tokens
                  </div>
                  <div className="space-y-0.5">
                    {externals.map((opt) => (
                      <AssetRow
                        key={opt.asset.id}
                        opt={opt}
                        selected={selectedId === opt.asset.id}
                        onPick={() => {
                          onSelect(opt.asset);
                          onClose();
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}

              {tokens.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                    Inktus v4 Pools
                  </div>
                  <div className="space-y-0.5">
                    {tokens.map((opt) => (
                      <AssetRow
                        key={opt.asset.id}
                        opt={opt}
                        selected={selectedId === opt.asset.id}
                        onPick={() => {
                          onSelect(opt.asset);
                          onClose();
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SourceTagBadge({ tag }: { tag?: DexTokenSourceTag }) {
  if (!tag) return null;
  const tone =
    tag === "Sentry"
      ? "border-[#6D5CE7]/35 bg-[#6D5CE7]/10 text-[#6D5CE7] dark:border-[#9B8CFF]/35 dark:bg-[#9B8CFF]/12 dark:text-[#9B8CFF]"
      : tag === "Hookit"
        ? "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300"
        : tag === "Krakt"
          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : "border-line bg-panel text-fg-muted";
  return (
    <span className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${tone}`}>
      {tag}
    </span>
  );
}

function VenueTagBadge({ venue }: { venue?: DexTokenVenueTag }) {
  if (!venue) return null;
  return (
    <span className="shrink-0 rounded border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[9px] font-medium text-fg-subtle">
      {venue}
    </span>
  );
}

function AssetRow({
  opt,
  selected,
  onPick,
}: {
  opt: TokenSelectOption;
  selected: boolean;
  onPick: () => void;
}) {
  const { asset, balance, disabled, disabledReason, routeHint } = opt;

  const formattedBal =
    balance === undefined
      ? null
      : asset.kind === "token"
        ? formatTokenAmount(balance, asset.decimals)
        : formatQuoteUnits(balance, asset.decimals, 4);

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onPick}
      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition ${
        disabled
          ? "cursor-not-allowed opacity-45"
          : selected
            ? "bg-slate-900/[0.08] dark:bg-white/[0.08] cursor-pointer"
            : "hover:bg-panel-2 cursor-pointer"
      }`}
    >
      <div className="flex min-w-0 items-center gap-3">
        {asset.kind === "token" ? (
          <TokenAvatar image={asset.image} symbol={asset.symbol} size={36} />
        ) : (
          <PairLogo logo={asset.logo} symbol={asset.symbol} padded={asset.logoPadded} size={36} />
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-bold text-fg">
              {asset.kind === "token" ? `$${asset.symbol}` : asset.symbol}
            </span>
            {asset.kind === "external" && (
              <>
                <SourceTagBadge tag={asset.sourceTag ?? "Ink DEX"} />
                <VenueTagBadge venue={asset.venueTag} />
              </>
            )}
            {asset.tokenInfo && (
              <span className="rounded-full border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-fg-subtle">
                {asset.tokenInfo.quoteSymbol}
              </span>
            )}
            {asset.tokenInfo && asset.tokenInfo.taxBps > 0 && (
              <span className="rounded-full bg-ink-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-ink-600 dark:bg-ink-400/18 dark:text-ink-300">
                {formatTaxBps(asset.tokenInfo.taxBps)}
              </span>
            )}
            {selected && <span className="text-xs font-bold text-[#6D5CE7] dark:text-[#9B8CFF]">✓</span>}
          </div>
          <div className="flex items-center gap-1.5 truncate text-xs text-fg-muted">
            <span className="truncate">{asset.name}</span>
            {!asset.isNative && (
              <span className="font-mono text-[11px] text-fg-subtle">
                · {shortAddress(asset.address, 3)}
              </span>
            )}
          </div>
          {asset.hasDexPool === false && (
            <div className="mt-0.5 text-[10.5px] font-medium text-amber-700 dark:text-amber-300">
              No DEX pool yet (bonding curve / ungraduated)
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 text-right">
        {disabledReason ? (
          <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 text-[10px] font-medium text-fg-subtle">
            {disabledReason}
          </span>
        ) : (
          <>
            {formattedBal !== null && (
              <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-fg">
                {formattedBal}
              </div>
            )}
            {asset.kind === "external" && asset.priceUsd && asset.priceUsd > 0 ? (
              <div className="font-mono tabular-nums text-[11px] text-fg-subtle">
                ${formatSmall(asset.priceUsd, 4)}
                {asset.liquidityUsd && asset.liquidityUsd > 0
                  ? ` · ${fmtCompactUsd(asset.liquidityUsd)}`
                  : ""}
              </div>
            ) : (
              routeHint && <div className="text-[11px] text-fg-subtle">{routeHint}</div>
            )}
          </>
        )}
      </div>
    </button>
  );
}
