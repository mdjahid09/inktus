"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Address } from "viem";
import type { V4TokenInfo } from "@/hooks/useTokens";
import { formatQuoteUnits, formatTaxBps, formatTokenAmount, shortAddress } from "@/lib/format";
import { PairLogo } from "./PairLogo";
import { TokenAvatar } from "./TokenAvatar";

export interface SwapAsset {
  /** Lowercased address (`zeroAddress` for native ETH). */
  id: string;
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  kind: "quote" | "token";
  isNative: boolean;
  /** Local pair logo path (for quote assets). */
  logo?: string;
  logoPadded?: boolean;
  /** Metadata image URL (for launched Inktus tokens). */
  image?: string;
  /** Underlying v4 token record when `kind === "token"`. */
  tokenInfo?: V4TokenInfo;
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
  onSelect: (asset: SwapAsset) => void;
  onClose: () => void;
}

export function TokenSelectModal({ open, title, selectedId, options, onSelect, onClose }: Props) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery("");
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

  const { quotes, tokens } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = options.filter((opt) => {
      if (!q) return true;
      return (
        opt.asset.symbol.toLowerCase().includes(q) ||
        opt.asset.name.toLowerCase().includes(q) ||
        opt.asset.address.toLowerCase().includes(q) ||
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
      tokens: sortOptions(matched.filter((o) => o.asset.kind === "token"), false),
    };
  }, [options, query]);

  if (!open) return null;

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

        {/* Search */}
        <div className="border-b border-line/70 px-4 py-3">
          <div className="relative">
            <input
              ref={inputRef}
              className="input h-10 rounded-xl pl-10 pr-3 text-sm"
              placeholder="Search name, ticker, or address…"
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
          {quotes.length === 0 && tokens.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-fg-subtle">
              No matching tokens found.
            </div>
          ) : (
            <div className="space-y-3">
              {quotes.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                    Quote &amp; Stock Assets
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

              {tokens.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                    Inktus Tokens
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
      : asset.kind === "quote"
        ? formatQuoteUnits(balance, asset.decimals, 4)
        : formatTokenAmount(balance, asset.decimals);

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onPick}
      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition ${
        disabled
          ? "cursor-not-allowed opacity-45"
          : selected
            ? "bg-ink-500/12 dark:bg-ink-400/15 cursor-pointer"
            : "hover:bg-panel-2 cursor-pointer"
      }`}
    >
      <div className="flex min-w-0 items-center gap-3">
        {asset.kind === "quote" ? (
          <PairLogo logo={asset.logo} symbol={asset.symbol} padded={asset.logoPadded} size={36} />
        ) : (
          <TokenAvatar image={asset.image} symbol={asset.symbol} size={36} />
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-bold text-fg">
              {asset.kind === "token" ? `$${asset.symbol}` : asset.symbol}
            </span>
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
            {selected && <span className="text-xs font-bold text-ink-600 dark:text-ink-300">✓</span>}
          </div>
          <div className="flex items-center gap-1.5 truncate text-xs text-fg-muted">
            <span className="truncate">{asset.name}</span>
            {asset.kind === "token" && (
              <span className="font-mono text-[11px] text-fg-subtle">· {shortAddress(asset.address, 3)}</span>
            )}
          </div>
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
              <div className="font-mono text-xs sm:text-sm font-semibold text-fg">{formattedBal}</div>
            )}
            {routeHint && <div className="text-[11px] text-fg-subtle">{routeHint}</div>}
          </>
        )}
      </div>
    </button>
  );
}
