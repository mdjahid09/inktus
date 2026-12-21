"use client";

import Link from "next/link";
import { useMemo } from "react";
import { findQuoteCurrency } from "@/contracts/v4Config";
import { useTokens } from "@/hooks/useTokens";
import { useTradeLogs } from "@/hooks/useTradeLogs";
import { formatQuoteUnits, shortAddress } from "@/lib/format";

interface TickerItem {
  id: string;
  href: string;
  actor: string;
  actorAddress: string;
  action: "bought" | "sold" | "launched" | "claimed";
  amountText?: string;
  symbol: string;
  delta?: string;
}

export function LiveActivityTicker() {
  const { tokens, chainId, v4 } = useTokens();
  const { data: tradesData } = useTradeLogs({
    chainId,
    v4,
    tokens,
    lookbackSeconds: 86_400,
    refetchInterval: 4_000,
  });

  const items = useMemo<TickerItem[]>(() => {
    const symbolMap = new Map<string, string>();
    for (const t of tokens) symbolMap.set(t.token.toLowerCase(), `$${t.symbol}`);

    const live: { ts: number; item: TickerItem }[] = [];

    const lastPrice = new Map<string, bigint>();
    for (const tr of tradesData?.trades ?? []) {
      const key = tr.token.toLowerCase();
      const prev = lastPrice.get(key);
      let delta: string | undefined;
      if (prev && prev > 0n && tr.isBuy) {
        const pct = Number(((tr.price - prev) * 1000n) / prev) / 10;
        if (pct > 0.1) delta = `+${pct.toFixed(pct >= 10 ? 0 : 1)}%`;
      }
      lastPrice.set(key, tr.price);

      live.push({
        ts: tr.timestamp,
        item: {
          id: tr.id,
          href: `/token/${tr.token}`,
          actor: shortAddress(tr.trader, 4),
          actorAddress: tr.trader,
          action: tr.isBuy ? "bought" : "sold",
          amountText: `${formatQuoteUnits(tr.quoteAmount, tr.quoteDecimals, 4)} ${tr.quoteSymbol}`,
          symbol: symbolMap.get(key) ?? shortAddress(tr.token, 3),
          delta,
        },
      });
    }

    for (const t of tokens.slice(0, 12)) {
      live.push({
        ts: t.launchedAt,
        item: {
          id: `launch-${t.token}`,
          href: `/token/${t.token}`,
          actor: shortAddress(t.creator, 4),
          actorAddress: t.creator,
          action: "launched",
          amountText: `${t.quoteSymbol} v4`,
          symbol: `$${t.symbol}`,
        },
      });
    }

    for (const fc of (tradesData?.feeClaims ?? []).slice(-6)) {
      const quote = findQuoteCurrency(v4, fc.currency);
      live.push({
        ts: fc.timestamp,
        item: {
          id: fc.id,
          href: `/profile/${fc.account}?tab=activity`,
          actor: shortAddress(fc.account, 4),
          actorAddress: fc.account,
          action: "claimed",
          amountText: `${formatQuoteUnits(fc.amount, quote.decimals, 5)} ${quote.symbol}`,
          symbol: "fees",
        },
      });
    }

    live.sort((a, b) => b.ts - a.ts);
    return live.slice(0, 18).map((x) => x.item);
  }, [tokens, tradesData, v4]);

  const base = useMemo(() => {
    if (items.length === 0) return [];
    const repeat = items.length < 6 ? Math.ceil(6 / items.length) : 1;
    const out: TickerItem[] = [];
    for (let r = 0; r < repeat; r++) {
      for (const it of items) out.push({ ...it, id: `${it.id}-r${r}` });
    }
    return out;
  }, [items]);

  const track = base.length > 0 ? [...base, ...base] : [];

  return (
    <div className="border-b border-line bg-panel-2">
      <div className="mx-auto flex h-10 max-w-7xl 2xl:max-w-[1440px] items-center px-4 sm:px-6">
        {/* Fixed non-scrolling Live badge with solid right-edge fade */}
        <div className="relative z-10 flex h-full shrink-0 items-center bg-panel-2 pr-4">
          <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-ink-600 dark:text-ink-300">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
            Live
          </span>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -right-6 top-0 h-full w-6 bg-gradient-to-r from-panel-2 to-transparent"
          />
        </div>

        {/* Dedicated flex-1 scrolling viewport with soft left & right gradient masks */}
        <div className="min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_28px,black_calc(100%-28px),transparent)]">
          {track.length === 0 ? (
            <div className="truncate pl-2 text-sm text-fg-subtle">
              Listening for live Uniswap v4 trades &amp; launches on Ink…
            </div>
          ) : (
            <div className="animate-marquee items-center gap-6 pl-4 text-sm whitespace-nowrap">
              {track.map((it, idx) => (
                <span key={`${it.id}-${idx}`} className="inline-flex items-center gap-1.5 text-fg-muted">
                  <Link
                    href={`/profile/${it.actorAddress}`}
                    className="font-mono font-medium text-fg transition hover:text-ink-600 hover:underline dark:hover:text-ink-300"
                  >
                    {it.actor}
                  </Link>
                  <Link href={it.href} className="inline-flex items-center gap-1.5 transition hover:text-fg">
                    {it.action === "bought" && (
                      <>
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">bought</span>
                        <span className="font-mono text-fg">{it.amountText}</span>
                        <span>of</span>
                        <span className="font-bold text-ink-600 dark:text-ink-300">{it.symbol}</span>
                        {it.delta && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                            {it.delta}
                          </span>
                        )}
                      </>
                    )}
                    {it.action === "sold" && (
                      <>
                        <span className="font-semibold text-rose-600 dark:text-rose-400">sold</span>
                        <span className="font-mono text-fg">{it.amountText}</span>
                        <span>of</span>
                        <span className="font-bold text-ink-600 dark:text-ink-300">{it.symbol}</span>
                      </>
                    )}
                    {it.action === "launched" && (
                      <>
                        <span className="font-semibold text-ink-600 dark:text-ink-300">launched</span>
                        <span className="font-bold text-fg">{it.symbol}</span>
                        {it.amountText && <span className="text-xs text-fg-subtle">({it.amountText})</span>}
                      </>
                    )}
                    {it.action === "claimed" && (
                      <>
                        <span className="font-semibold text-ink-600 dark:text-ink-300">claimed</span>
                        <span className="font-mono text-fg">{it.amountText}</span>
                        <span>in {it.symbol}</span>
                      </>
                    )}
                  </Link>
                  <span className="ml-3 text-fg-subtle/50">•</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
