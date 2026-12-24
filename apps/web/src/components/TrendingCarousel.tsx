/* eslint-disable @next/next/no-img-element */
"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { V4TokenInfo } from "@/hooks/useTokens";
import { decodeMetadata } from "@/lib/metadata";
import { formatQuoteHeadline, shortAddress } from "@/lib/format";
import { TokenStatusBadge } from "./TokenStatusBadge";

export interface TrendingItem {
  info: V4TokenInfo;
  rank: number;
  change24h: number;
}

interface Props {
  items: TrendingItem[];
  ethUsd: number;
  loading?: boolean;
}

const FALLBACK_HUES = [
  "from-ink-500 to-ink-700",
  "from-ink-400 to-ink-600",
  "from-violet-500 to-indigo-700",
  "from-fuchsia-500 to-ink-700",
  "from-indigo-500 to-ink-700",
];

export function TrendingCarousel({ items, ethUsd, loading }: Props) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const syncScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(maxScroll - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    syncScroll();
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(syncScroll);
    ro.observe(el);
    return () => ro.disconnect();
  }, [items.length, syncScroll]);

  const scrollByCards = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(200, Math.floor(el.clientWidth * 0.72));
    el.scrollBy({ left: dir * step, behavior: "smooth" });
  };

  if (!loading && items.length === 0) return null;

  return (
    <section aria-label="Trending tokens" className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">Trending</h2>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => scrollByCards(-1)}
            disabled={!canLeft}
            aria-label="Scroll trending left"
            className="grid h-9 w-9 place-items-center rounded-full border border-[#2D194E] bg-[#150A27]/85 text-[#9D8BB5] transition hover:border-[#8F3BFF]/60 hover:text-white hover:shadow-[0_0_15px_rgba(143,59,255,0.25)] disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => scrollByCards(1)}
            disabled={!canRight}
            aria-label="Scroll trending right"
            className="grid h-9 w-9 place-items-center rounded-full border border-[#2D194E] bg-[#150A27]/85 text-[#9D8BB5] transition hover:border-[#8F3BFF]/60 hover:text-white hover:shadow-[0_0_15px_rgba(143,59,255,0.25)] disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>
        </div>
      </div>

      <div className="relative">
        {canLeft && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-10 bg-gradient-to-r from-[#0A0414] to-transparent"
          />
        )}
        {canRight && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-10 bg-gradient-to-l from-[#0A0414] to-transparent"
          />
        )}

        <div
          ref={scrollerRef}
          onScroll={syncScroll}
          className="no-scrollbar flex gap-4 overflow-x-auto scroll-smooth pb-2 pt-0.5"
        >
          {loading
            ? Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="w-[164px] sm:w-[200px] shrink-0 space-y-2.5 rounded-2xl border border-[#261542] bg-[#120722]/60 p-2.5 backdrop-blur-sm"
                >
                  <div className="aspect-square w-full animate-pulse rounded-xl border border-[#261542] bg-[#150A27]" />
                  <div className="h-4 w-3/4 animate-pulse rounded bg-[#150A27]" />
                  <div className="h-3.5 w-1/2 animate-pulse rounded bg-[#150A27]" />
                </div>
              ))
            : items.map((item) => <TrendingCard key={item.info.token} item={item} ethUsd={ethUsd} />)}
        </div>
      </div>
    </section>
  );
}

function TrendingCard({ item, ethUsd }: { item: TrendingItem; ethUsd: number }) {
  const { info, rank, change24h } = item;
  const meta = useMemo(() => decodeMetadata(info.metadataURI) ?? {}, [info.metadataURI]);
  const [imgFailed, setImgFailed] = useState(false);

  const hue = FALLBACK_HUES[(info.symbol.charCodeAt(0) || 0) % FALLBACK_HUES.length];
  const roundedChange = Math.round(change24h * 10) / 10;
  const changeTone =
    roundedChange > 0
      ? "text-[#10B981]"
      : roundedChange < 0
        ? "text-[#F43F5E]"
        : "text-[#64557A]";
  const changeText = `${roundedChange > 0 ? "+" : ""}${roundedChange.toFixed(1)}%`;

  return (
    <div className="group w-[164px] sm:w-[200px] shrink-0 rounded-2xl border border-[#261542] bg-[#120722]/60 p-2.5 backdrop-blur-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[#8F3BFF]/50 hover:shadow-[0_4px_25px_rgba(143,59,255,0.12)]">
      <Link href={`/token/${info.token}`} className="block focus:outline-none">
        {/* Minimal 1:1 square artwork container — zero overlays */}
        <div className="aspect-square w-full overflow-hidden rounded-xl border border-white/10 bg-[#150A27] transition-colors duration-200 group-hover:border-[#8F3BFF]/40">
          {meta.image && !imgFailed ? (
            <img
              src={meta.image}
              alt={info.name}
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <div
              className={`grid h-full w-full place-items-center bg-gradient-to-br ${hue} text-3xl font-black tracking-tight text-white transition-transform duration-300 group-hover:scale-[1.03]`}
            >
              {info.symbol.slice(0, 3).toUpperCase()}
            </div>
          )}
        </div>

        {/* Line 1: Neon Violet Rank Pill + Token Name + Official badge */}
        <div className="mt-2.5 flex items-center gap-1.5 text-[15px] sm:text-base">
          <span className="shrink-0 rounded-md border border-[#8F3BFF]/40 bg-[#8F3BFF]/20 px-1.5 py-0.5 font-mono text-[11px] font-bold leading-none tabular-nums text-[#D4B3FF] shadow-[0_0_10px_rgba(143,59,255,0.22)]">
            #{rank}
          </span>
          <span className="truncate font-semibold text-white transition group-hover:text-[#D4B3FF]">
            {info.name}
          </span>
          <TokenStatusBadge address={info.token} size="xs" />
        </div>

        {/* Line 2: Bold Market Cap + compact 24h % change */}
        <div className="mt-1 flex items-baseline gap-2 text-sm sm:text-[15px]">
          <span className="truncate font-bold tabular-nums text-white">
            {formatQuoteHeadline(info.marketCap, info.quoteIsNative, info.quoteSymbol, ethUsd)}
          </span>
          <span className={`shrink-0 font-semibold tabular-nums ${changeTone}`}>{changeText}</span>
        </div>
      </Link>

      {/* Creator profile link */}
      <Link
        href={`/profile/${info.creator}`}
        className="mt-0.5 inline-block max-w-full truncate font-mono text-[11px] text-[#64557A] transition hover:text-[#BC8AFF] hover:underline"
      >
        by {shortAddress(info.creator)}
      </Link>
    </div>
  );
}
