"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useDexTokens } from "@/hooks/useDexTokens";
import { computePricePrecision } from "@/lib/dexTokens";
import { fmtPrice, PERP_MARKETS, SPOT_MARKETS } from "@/lib/showcaseMarkets";

interface MarketTickerItem {
  id: string;
  href: string;
  label: string;
  tag: "PERP" | "SPOT" | "DEX";
  priceText: string;
  change24h: number;
  subLabel?: string;
}

export function LiveActivityTicker() {
  const { pairs: dexPairs } = useDexTokens();

  const items = useMemo<MarketTickerItem[]>(() => {
    const out: MarketTickerItem[] = [];

    for (const p of PERP_MARKETS) {
      out.push({
        id: `perp-${p.id}`,
        href: `/perp?market=${encodeURIComponent(p.id)}`,
        label: p.pair,
        tag: "PERP",
        priceText: `$${fmtPrice(p.markPrice, p.priceDecimals)}`,
        change24h: p.change24h,
        subLabel: `${p.maxLeverage}x`,
      });
    }

    for (const s of SPOT_MARKETS.slice(0, 4)) {
      out.push({
        id: `spot-${s.id}`,
        href: `/spot?market=${encodeURIComponent(s.id)}`,
        label: s.pair,
        tag: "SPOT",
        priceText: `$${fmtPrice(s.price, s.priceDecimals)}`,
        change24h: s.change24h,
      });
    }

    for (const d of dexPairs.slice(0, 4)) {
      const { priceDecimals } = computePricePrecision(d.priceUsd);
      out.push({
        id: `dex-${d.id}`,
        href: `/spot?market=${encodeURIComponent(d.id)}`,
        label: d.pair,
        tag: "DEX",
        priceText: `$${fmtPrice(d.priceUsd, priceDecimals)}`,
        change24h: d.change24h,
        subLabel: d.dexName,
      });
    }

    return out;
  }, [dexPairs]);

  const track = useMemo(() => [...items, ...items], [items]);

  return (
    <div className="overflow-x-clip border-b border-[#23143B] bg-[#0E061B]/60 backdrop-blur-sm">
      <div className="mx-auto flex h-10 max-w-7xl 2xl:max-w-[1440px] flex-nowrap items-center px-3 sm:px-6">
        {/* Fixed non-scrolling Live Markets badge */}
        <div className="relative z-10 flex h-full shrink-0 items-center bg-[#0E061B]/95 pr-2.5 sm:pr-4">
          <span className="inline-flex shrink-0 items-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-bold text-[#10B981]">
            <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[#10B981] shadow-[0_0_10px_rgba(16,185,129,0.9)]" />
            Live
          </span>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -right-6 top-0 hidden h-full w-6 bg-gradient-to-r from-[#0E061B] to-transparent sm:block"
          />
        </div>

        {/* Mobile (<= 640px): horizontal snap strip */}
        <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-3 overflow-x-auto scroll-px-3 snap-x snap-proximity px-3 sm:hidden">
          {items.map((it, idx) => {
            const up = it.change24h >= 0;
            return (
              <span key={it.id} className="inline-flex shrink-0 snap-start items-center gap-1.5 text-xs">
                <Link
                  href={it.href}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[#9D8BB5] transition hover:text-white"
                >
                  <span className="font-bold text-white">{it.label}</span>
                  <span className="font-mono font-semibold text-[#D4B3FF]">{it.priceText}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                      up
                        ? "border border-[#10B981]/30 bg-[#10B981]/15 text-[#10B981]"
                        : "border border-[#F43F5E]/30 bg-[#F43F5E]/15 text-[#F43F5E]"
                    }`}
                  >
                    {up ? "+" : ""}
                    {it.change24h.toFixed(2)}%
                  </span>
                </Link>
                {idx < items.length - 1 && <span className="pl-1 text-[#64557A]/60">•</span>}
              </span>
            );
          })}
        </div>

        {/* Desktop (>= 640px): infinite marquee with edge masks */}
        <div className="hidden min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_28px,black_calc(100%-28px),transparent)] sm:block">
          <div className="animate-marquee items-center gap-6 pl-4 text-sm whitespace-nowrap">
            {track.map((it, idx) => {
              const up = it.change24h >= 0;
              return (
                <span key={`${it.id}-${idx}`} className="inline-flex items-center gap-2 text-[#9D8BB5]">
                  <Link
                    href={it.href}
                    className="inline-flex items-center gap-2 transition hover:text-white"
                  >
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        it.tag === "PERP"
                          ? "border border-[#8F3BFF]/40 bg-[#8F3BFF]/20 text-[#D4B3FF]"
                          : it.tag === "DEX"
                            ? "border border-[#2D194E] bg-[#150A27] text-[#9D8BB5]"
                            : "border border-[#8F3BFF]/25 bg-[#1B0B30]/80 text-[#BC8AFF]"
                      }`}
                    >
                      {it.tag}
                    </span>
                    <span className="font-bold text-white">{it.label}</span>
                    <span className="font-mono font-semibold text-[#E8D9FF]">{it.priceText}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                        up
                          ? "border border-[#10B981]/30 bg-[#10B981]/15 text-[#10B981]"
                          : "border border-[#F43F5E]/30 bg-[#F43F5E]/15 text-[#F43F5E]"
                      }`}
                    >
                      {up ? "+" : ""}
                      {it.change24h.toFixed(2)}%
                    </span>
                    {it.subLabel && (
                      <span className="font-mono text-[11px] text-[#64557A]">{it.subLabel}</span>
                    )}
                  </Link>
                  <span className="ml-2 text-[#64557A]/60">•</span>
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
