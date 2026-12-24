"use client";

import Link from "next/link";
import { useMemo } from "react";
import { PairLogo } from "@/components/PairLogo";
import { useLiveMarkets } from "@/components/LiveMarketProvider";
import { useDexTokens } from "@/hooks/useDexTokens";
import { computePricePrecision } from "@/lib/dexTokens";
import { fmtPrice } from "@/lib/showcaseMarkets";

interface MarketTickerItem {
  id: string;
  href: string;
  label: string;
  symbol: string;
  logo?: string;
  logoPadded?: boolean;
  tag: "PERP" | "SPOT" | "DEX";
  priceText: string | null;
  change24h: number | null;
  subLabel?: string;
}

export function LiveActivityTicker() {
  const { perps, spots, status, isLoading } = useLiveMarkets();
  const { pairs: dexPairs, isLive: dexIsLive } = useDexTokens();

  const items = useMemo<MarketTickerItem[]>(() => {
    const out: MarketTickerItem[] = [];

    for (const p of perps) {
      out.push({
        id: `perp-${p.id}`,
        href: `/perp?market=${encodeURIComponent(p.pair)}`,
        label: p.pair,
        symbol: p.base,
        logo: p.logo,
        logoPadded: p.logoPadded,
        tag: "PERP",
        priceText: p.markPrice !== null ? `$${fmtPrice(p.markPrice, p.priceDecimals)}` : null,
        change24h: p.change24h,
        subLabel: `${p.maxLeverage}x`,
      });
    }

    for (const s of spots.slice(0, 4)) {
      out.push({
        id: `spot-${s.id}`,
        href: `/spot?market=${encodeURIComponent(s.id)}`,
        label: s.pair,
        symbol: s.base,
        logo: s.logo,
        logoPadded: s.logoPadded,
        tag: "SPOT",
        priceText: s.price !== null ? `$${fmtPrice(s.price, s.priceDecimals)}` : null,
        change24h: s.change24h,
      });
    }

    if (dexIsLive) {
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
    }

    return out;
  }, [perps, spots, dexPairs, dexIsLive]);

  const track = useMemo(() => [...items, ...items], [items]);

  const badgeMeta =
    status === "offline"
      ? { label: "Offline", dot: "bg-rose-500 dark:bg-rose-400", text: "text-down" }
      : status === "delayed"
        ? { label: "Delayed", dot: "bg-amber-500 dark:bg-amber-400", text: "text-amber-600 dark:text-amber-300" }
        : status === "loading"
          ? { label: "Syncing", dot: "bg-fg-subtle animate-pulse", text: "text-fg-subtle" }
          : { label: "Live", dot: "bg-emerald-500 dark:bg-emerald-400", text: "text-fg-muted" };

  return (
    <div className="overflow-x-clip border-b border-line bg-surface/80 backdrop-blur-sm">
      <div className="mx-auto flex h-9 max-w-7xl 2xl:max-w-[1440px] flex-nowrap items-center px-3 sm:px-6">
        {/* Fixed Feed Status badge */}
        <div className="relative z-10 flex h-full shrink-0 items-center bg-surface pr-2.5 sm:pr-4">
          <span className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold ${badgeMeta.text}`}>
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${badgeMeta.dot}`} />
            {badgeMeta.label}
          </span>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -right-6 top-0 hidden h-full w-6 bg-gradient-to-r from-surface to-transparent sm:block"
          />
        </div>

        {/* Mobile (<= 640px): horizontal snap strip */}
        <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-3 overflow-x-auto scroll-px-3 snap-x snap-proximity px-3 sm:hidden">
          {items.map((it, idx) => {
            const up = (it.change24h ?? 0) >= 0;
            return (
              <span key={it.id} className="inline-flex shrink-0 snap-start items-center gap-1.5 text-xs">
                <Link
                  href={it.href}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-fg-muted transition hover:text-fg"
                >
                  <PairLogo logo={it.logo} symbol={it.symbol} padded={it.logoPadded} size={15} />
                  <span className="font-semibold text-fg">{it.label}</span>
                  {it.priceText !== null ? (
                    <span className="font-mono tabular-nums text-fg-muted">{it.priceText}</span>
                  ) : isLoading ? (
                    <span className="inline-block h-3 w-12 animate-pulse rounded bg-panel-2" />
                  ) : (
                    <span className="font-mono text-fg-subtle">—</span>
                  )}
                  {it.change24h !== null && (
                    <span className={`font-mono tabular-nums text-[11px] font-semibold ${up ? "text-up" : "text-down"}`}>
                      {up ? "+" : ""}
                      {it.change24h.toFixed(2)}%
                    </span>
                  )}
                </Link>
                {idx < items.length - 1 && <span className="pl-1 text-fg-subtle/40">•</span>}
              </span>
            );
          })}
        </div>

        {/* Desktop (>= 640px): infinite marquee with edge masks */}
        <div className="hidden min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_28px,black_calc(100%-28px),transparent)] sm:block">
          <div className="animate-marquee items-center gap-6 pl-4 text-xs whitespace-nowrap">
            {track.map((it, idx) => {
              const up = (it.change24h ?? 0) >= 0;
              return (
                <span key={`${it.id}-${idx}`} className="inline-flex items-center gap-2 text-fg-muted">
                  <Link href={it.href} className="inline-flex items-center gap-2 transition hover:text-fg">
                    <PairLogo logo={it.logo} symbol={it.symbol} padded={it.logoPadded} size={16} />
                    <span className="font-semibold text-fg">{it.label}</span>
                    {it.priceText !== null ? (
                      <span className="font-mono tabular-nums text-fg-muted">{it.priceText}</span>
                    ) : isLoading ? (
                      <span className="inline-block h-3 w-12 animate-pulse rounded bg-panel-2" />
                    ) : (
                      <span className="font-mono text-fg-subtle">—</span>
                    )}
                    {it.change24h !== null && (
                      <span className={`font-mono tabular-nums font-semibold ${up ? "text-up" : "text-down"}`}>
                        {up ? "+" : ""}
                        {it.change24h.toFixed(2)}%
                      </span>
                    )}
                    {it.subLabel && <span className="font-mono text-[11px] text-fg-subtle">{it.subLabel}</span>}
                  </Link>
                  <span className="ml-2 text-fg-subtle/40">•</span>
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
