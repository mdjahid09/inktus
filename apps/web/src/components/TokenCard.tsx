"use client";

import Link from "next/link";
import { useMemo } from "react";
import type { V4TokenInfo } from "@/hooks/useTokens";
import { getPairLogoMeta } from "@/contracts/v4Config";
import { decodeMetadata } from "@/lib/metadata";
import {
  formatEthAmount,
  formatPrice,
  formatQuoteHeadline,
  formatQuoteUnits,
  formatTaxBps,
  shortAddress,
  timeAgo,
} from "@/lib/format";
import { PairLogo } from "./PairLogo";
import { Sparkline } from "./Sparkline";
import { TokenAvatar } from "./TokenAvatar";
import { TokenStatusBadge } from "./TokenStatusBadge";
import { WatchlistStarButton } from "./WatchlistStar";

export interface TokenBadge {
  label: string;
  tone: "top" | "trending" | "new" | "pair" | "tax";
}

interface CardProps {
  info: V4TokenInfo;
  volume24h: bigint;
  sparklinePoints: number[];
  badges: TokenBadge[];
  ethUsd: number;
  watched: boolean;
  onToggleWatch: () => void;
  onQuickBuy: () => void;
}

const BADGE_CLASS: Record<TokenBadge["tone"], string> = {
  top: "border border-[#BC8AFF]/40 bg-gradient-to-r from-[#8F3BFF] to-[#5A189A] text-white shadow-[0_0_14px_rgba(143,59,255,0.45)]",
  trending: "border border-[#10B981]/35 bg-[#10B981]/15 text-[#34D399] shadow-[0_0_10px_rgba(16,185,129,0.2)]",
  new: "border border-[#8F3BFF]/30 bg-[#1B0B30]/80 text-[#D4B3FF]",
  pair: "border border-[#2D194E] bg-[#150A27]/90 text-white font-mono",
  tax: "border border-[#8F3BFF]/40 bg-[#8F3BFF]/20 text-[#E8D9FF] shadow-[0_0_12px_rgba(143,59,255,0.2)]",
};

export function TokenCard({
  info,
  volume24h,
  sparklinePoints,
  badges,
  ethUsd,
  watched,
  onToggleWatch,
  onQuickBuy,
}: CardProps) {
  const meta = useMemo(() => decodeMetadata(info.metadataURI) ?? {}, [info.metadataURI]);
  const pairLogo = getPairLogoMeta(info.quoteSymbol);

  return (
    <div className="group flex flex-col justify-between gap-4 rounded-2xl border border-[#261542] bg-[#120722]/60 p-5 backdrop-blur-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[#8F3BFF]/50 hover:shadow-[0_4px_25px_rgba(143,59,255,0.12)]">
      {/* Top row: Pair + Optional Tax badge + Discovery badges + Watchlist star */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`inline-flex items-center gap-1.5 rounded-full py-0.5 pl-1 pr-2.5 text-xs sm:text-[13px] font-semibold ${BADGE_CLASS.pair}`}>
            <PairLogo logo={pairLogo.logo} symbol={info.quoteSymbol} padded={pairLogo.padded} size={18} />
            {info.quoteSymbol}
          </span>
          {info.taxBps > 0 && (
            <span className={`rounded-full px-2.5 py-0.5 text-xs sm:text-[13px] font-semibold ${BADGE_CLASS.tax}`}>
              Tax {formatTaxBps(info.taxBps)}
            </span>
          )}
          {badges.slice(0, 1).map((b) => (
            <span key={b.label} className={`rounded-full px-2.5 py-0.5 text-xs sm:text-[13px] font-semibold ${BADGE_CLASS[b.tone]}`}>
              {b.label}
            </span>
          ))}
        </div>
        <WatchlistStarButton size="sm" watched={watched} onToggle={onToggleWatch} />
      </div>

      {/* Identity */}
      <div className="flex items-start gap-3.5">
        <Link href={`/token/${info.token}`} className="shrink-0">
          <TokenAvatar image={meta.image} symbol={info.symbol} size={58} />
        </Link>
        <div className="min-w-0 flex-1">
          <Link href={`/token/${info.token}`} className="flex items-center gap-1.5 min-w-0">
            <h3 className="truncate text-lg sm:text-[1.15rem] font-bold text-white transition group-hover:text-[#D4B3FF]">
              {info.name}
            </h3>
            <TokenStatusBadge address={info.token} size="xs" />
          </Link>
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <Link href={`/token/${info.token}`} className="text-[15px] font-bold text-[#BC8AFF]">
              ${info.symbol}
            </Link>
            <Link
              href={`/profile/${info.creator}`}
              className="font-mono text-xs sm:text-[13px] text-[#64557A] transition hover:text-[#BC8AFF] hover:underline"
            >
              by {shortAddress(info.creator)}
            </Link>
          </div>
          {meta.description && (
            <Link href={`/token/${info.token}`} className="mt-1.5 block line-clamp-1 text-sm text-[#9D8BB5]">
              {meta.description}
            </Link>
          )}
        </div>
      </div>

      {/* Price / Market Cap + real-trade Sparkline */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-[#261542] bg-[#150A27]/75 px-4 py-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#64557A]">Price</div>
          <div className="truncate font-mono text-base font-bold text-white">
            {formatPrice(info.price)} {info.quoteSymbol}
          </div>
          <div className="mt-0.5 truncate text-sm text-[#9D8BB5]">
            MCap{" "}
            <span className="font-mono font-semibold text-white">
              {formatQuoteHeadline(info.marketCap, info.quoteIsNative, info.quoteSymbol, ethUsd)}
            </span>
            {info.quoteIsNative && (
              <span className="text-[#64557A]"> ({formatEthAmount(info.marketCap, 2)} ETH)</span>
            )}
          </div>
        </div>
        <Sparkline points={sparklinePoints} width={96} height={36} />
      </div>

      {/* Direct Uniswap v4 Liquidity Pill */}
      <div className="flex items-center justify-between rounded-xl border border-[#261542]/80 bg-[#150A27]/50 px-3.5 py-2.5 text-[13px] sm:text-sm">
        <span className="inline-flex items-center gap-1.5 font-medium text-[#9D8BB5]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#10B981] shadow-[0_0_8px_rgba(16,185,129,0.85)]" />
          Uniswap v4 · LP Locked
        </span>
        <span className="font-mono text-[#64557A]">
          {info.taxBps > 0
            ? info.protocolBaseFeeBps > 0
              ? `${formatTaxBps(info.totalFeeBps)} swap fee`
              : `${formatTaxBps(info.taxBps)} hook tax`
            : info.protocolBaseFeeBps > 0
              ? `${formatTaxBps(info.protocolBaseFeeBps)} base fee`
              : "0% tax"}
        </span>
      </div>

      {/* Footer: timestamp · Vol + Quick Buy */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <div className="min-w-0 truncate text-sm text-[#64557A]">
          {timeAgo(info.launchedAt)} ·{" "}
          <span className="font-mono text-[#9D8BB5]">
            Vol {formatQuoteUnits(volume24h, info.quoteDecimals, 3)} {info.quoteSymbol}
          </span>
        </div>
        <button type="button" onClick={onQuickBuy} className="btn-primary px-5 py-2 text-sm">
          Buy
        </button>
      </div>
    </div>
  );
}

export function TokenListRow({
  info,
  volume24h,
  sparklinePoints,
  ethUsd,
  watched,
  onToggleWatch,
  onQuickBuy,
}: CardProps) {
  const meta = useMemo(() => decodeMetadata(info.metadataURI) ?? {}, [info.metadataURI]);
  const pairLogo = getPairLogoMeta(info.quoteSymbol);

  return (
    <tr className="border-t border-[#261542]/80 transition hover:bg-[#150A27]/70">
      <td className="px-4 py-3.5">
        <div className="flex items-center gap-3">
          <WatchlistStarButton size="sm" watched={watched} onToggle={onToggleWatch} />
          <div className="flex items-center gap-3">
            <Link href={`/token/${info.token}`} className="shrink-0">
              <TokenAvatar image={meta.image} symbol={info.symbol} size={40} />
            </Link>
            <div>
              <Link href={`/token/${info.token}`} className="flex flex-wrap items-center gap-2">
                <span className="text-sm sm:text-base font-bold text-white hover:text-[#D4B3FF]">
                  {info.name}
                </span>
                <TokenStatusBadge address={info.token} size="xs" />
                <span className="text-xs sm:text-sm font-bold text-[#BC8AFF]">${info.symbol}</span>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#2D194E] bg-[#150A27] py-0.5 pl-1 pr-2 font-mono text-[11px] font-semibold text-[#9D8BB5]">
                  <PairLogo logo={pairLogo.logo} symbol={info.quoteSymbol} padded={pairLogo.padded} size={14} />
                  {info.quoteSymbol}
                </span>
                {info.taxBps > 0 && (
                  <span className="rounded-full border border-[#8F3BFF]/40 bg-[#8F3BFF]/20 px-2 py-0.5 text-[11px] font-semibold text-[#E8D9FF]">
                    Tax {formatTaxBps(info.taxBps)}
                  </span>
                )}
              </Link>
              <div className="font-mono text-xs text-[#64557A]">
                <Link
                  href={`/profile/${info.creator}`}
                  className="transition hover:text-[#BC8AFF] hover:underline"
                >
                  by {shortAddress(info.creator)}
                </Link>{" "}
                · {timeAgo(info.launchedAt)}
              </div>
            </div>
          </div>
        </div>
      </td>
      <td className="px-4 py-3.5 font-mono text-xs sm:text-sm font-semibold text-white">
        {formatPrice(info.price)} {info.quoteSymbol}
      </td>
      <td className="hidden px-4 py-3.5 font-mono text-xs sm:text-sm sm:table-cell">
        <div className="font-semibold text-white">
          {formatQuoteHeadline(info.marketCap, info.quoteIsNative, info.quoteSymbol, ethUsd)}
        </div>
        {info.quoteIsNative && <div className="text-xs text-[#64557A]">{formatEthAmount(info.marketCap, 2)} ETH</div>}
      </td>
      <td className="hidden px-4 py-3.5 font-mono text-xs sm:text-sm text-[#9D8BB5] md:table-cell">
        {formatQuoteUnits(volume24h, info.quoteDecimals, 3)} {info.quoteSymbol}
      </td>
      <td className="hidden px-4 py-3.5 lg:table-cell">
        <Sparkline points={sparklinePoints} width={88} height={28} />
      </td>
      <td className="px-4 py-3.5">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2D194E] bg-[#150A27] px-2.5 py-0.5 text-xs font-semibold text-[#9D8BB5]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#10B981] shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
          v4 Locked
        </span>
      </td>
      <td className="px-4 py-3.5 text-right">
        <button type="button" onClick={onQuickBuy} className="btn-primary px-4 py-1.5 text-xs sm:text-sm">
          Buy
        </button>
      </td>
    </tr>
  );
}
