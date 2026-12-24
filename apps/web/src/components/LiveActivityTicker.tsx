"use client";

import Link from "next/link";
import { useMemo } from "react";
import { PairLogo } from "@/components/PairLogo";
import { useDexTokens } from "@/hooks/useDexTokens";
import { computePricePrecision } from "@/lib/dexTokens";
import { fmtPrice, PERP_MARKETS, SPOT_MARKETS } from "@/lib/showcaseMarkets";

interface MarketTickerItem {
  id: string;
  href: string;
  label: string;
  symbol: string;
  logo?: string;
  logoPadded?: boolean;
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
        href: `/perp?market=${encodeURIComponent(p.pair)}`,
        label: p.pair,
        symbol: p.base,
        logo: p.logo,
        logoPadded: p.logoPadded,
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
        symbol: s.base,
        logo: s.logo,
        logoPadded: s.logoPadded,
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
        symbol: d.baseSymbol,
        logo: d.logo,
        logoPadded: d.logoPadded,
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
    <div className="overflow-x-clip border-b border-white/[0.06] bg-[#07060A]/65 backdrop-blur-sm">
      <div className="mx-auto flex h-9 max-w-7xl 2xl:max-w-[1440px] flex-nowrap items-center px-3 sm:px-6">
        {/* Fixed Live badge */}
        <div className="relative z-10 flex h-full shrink-0 items-center bg-[#07060A]/90 pr-2.5 sm:pr-4">
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[#A1A0AE]">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
            Live
          </span>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -right-6 top-0 hidden h-full w-6 bg-gradient-to-r from-[#07060A] to-transparent sm:block"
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
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[#A1A0AE] transition hover:text-white"
                >
                  <PairLogo logo={it.logo} symbol={it.symbol} padded={it.logoPadded} size={15} />
                  <span className="font-semibold text-white">{it.label}</span>
                  <span className="font-mono text-[#D4D3DC]">{it.priceText}</span>
                  <span className={`font-mono text-[11px] font-semibold ${up ? "text-emerald-400" : "text-rose-400"}`}>
                    {up ? "+" : ""}
                    {it.change24h.toFixed(2)}%
                  </span>
                </Link>
                {idx < items.length - 1 && <span className="pl-1 text-white/15">•</span>}
              </span>
            );
          })}
        </div>

        {/* Desktop (>= 640px): infinite marquee with edge masks */}
        <div className="hidden min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_28px,black_calc(100%-28px),transparent)] sm:block">
          <div className="animate-marquee items-center gap-6 pl-4 text-xs whitespace-nowrap">
            {track.map((it, idx) => {
              const up = it.change24h >= 0;
              return (
                <span key={`${it.id}-${idx}`} className="inline-flex items-center gap-2 text-[#A1A0AE]">
                  <Link href={it.href} className="inline-flex items-center gap-2 transition hover:text-white">
                    <PairLogo logo={it.logo} symbol={it.symbol} padded={it.logoPadded} size={16} />
                    <span className="font-semibold text-white">{it.label}</span>
                    <span className="font-mono text-[#D4D3DC]">{it.priceText}</span>
                    <span className={`font-mono font-semibold ${up ? "text-emerald-400" : "text-rose-400"}`}>
                      {up ? "+" : ""}
                      {it.change24h.toFixed(2)}%
                    </span>
                    {it.subLabel && <span className="font-mono text-[11px] text-[#686778]">{it.subLabel}</span>}
                  </Link>
                  <span className="ml-2 text-white/15">•</span>
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
