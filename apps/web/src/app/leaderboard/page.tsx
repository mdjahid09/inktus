"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useTokens } from "@/hooks/useTokens";
import { useTradeLogs } from "@/hooks/useTradeLogs";
import { useEthPrice } from "@/hooks/useEthPrice";
import { TokenAvatar } from "@/components/TokenAvatar";
import { explorerAddress } from "@/lib/chains";
import { decodeMetadata } from "@/lib/metadata";
import {
  formatEthAmount,
  formatPrice,
  formatQuoteHeadline,
  formatQuoteUnits,
  formatTaxBps,
  formatUsd,
  shortAddress,
} from "@/lib/format";

type Tab = "tokens" | "traders" | "creators";

const MEDALS = ["🥇", "🥈", "🥉"];

export default function LeaderboardPage() {
  const { tokens, isLoading, chainId, v4 } = useTokens();
  const ethUsd = useEthPrice();
  const [tab, setTab] = useState<Tab>("tokens");

  const { data: tradesData } = useTradeLogs({
    chainId,
    v4,
    tokens,
    refetchInterval: 8_000,
  });

  const { tokenRank, traderRank, creatorRank } = useMemo(() => {
    const tokenVol = new Map<string, bigint>();
    const traderMap = new Map<string, { address: string; ethVolume: bigint; buys: number; sells: number }>();

    for (const tr of tradesData?.trades ?? []) {
      const tk = tr.token.toLowerCase();
      tokenVol.set(tk, (tokenVol.get(tk) ?? 0n) + tr.quoteAmount);

      const ad = tr.trader.toLowerCase();
      const cur = traderMap.get(ad) ?? { address: tr.trader, ethVolume: 0n, buys: 0, sells: 0 };
      if (tr.quoteIsNative) cur.ethVolume += tr.quoteAmount;
      if (tr.isBuy) cur.buys += 1;
      else cur.sells += 1;
      traderMap.set(ad, cur);
    }

    const tRank = [...tokens]
      .map((t) => ({ info: t, volume: tokenVol.get(t.token.toLowerCase()) ?? 0n }))
      .sort((a, b) => {
        if (b.volume !== a.volume) return b.volume > a.volume ? 1 : -1;
        return b.info.launchedAt - a.info.launchedAt;
      });

    const trRank = [...traderMap.values()].sort((a, b) => {
      if (b.ethVolume !== a.ethVolume) return b.ethVolume > a.ethVolume ? 1 : -1;
      return b.buys + b.sells - (a.buys + a.sells);
    });

    const creatorMap = new Map<string, { address: string; launched: number; ethPools: number; quotePools: number }>();
    for (const t of tokens) {
      const k = t.creator.toLowerCase();
      const cur = creatorMap.get(k) ?? { address: t.creator, launched: 0, ethPools: 0, quotePools: 0 };
      cur.launched += 1;
      if (t.quoteIsNative) cur.ethPools += 1;
      else cur.quotePools += 1;
      creatorMap.set(k, cur);
    }
    const cRank = [...creatorMap.values()].sort((a, b) => b.launched - a.launched);

    return { tokenRank: tRank, traderRank: trRank, creatorRank: cRank };
  }, [tokens, tradesData]);

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-fg">Leaderboard</h1>
          <p className="mt-1 text-sm sm:text-base text-fg-muted">Top Uniswap v4 pools, active traders, and creators on Inktus.</p>
        </div>

        <div className="flex gap-1.5">
          {(
            [
              { id: "tokens", label: "🏆 Top Pools" },
              { id: "traders", label: "⚡ Top Traders" },
              { id: "creators", label: "🎨 Creators" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`chip ${tab === item.id ? "chip-active" : ""}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {isLoading ? (
        <div className="card h-64 animate-pulse" />
      ) : tab === "tokens" ? (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm sm:text-base">
              <thead className="bg-panel-2/75 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                <tr>
                  <th className="px-4 py-3">Rank</th>
                  <th className="px-4 py-3">Token</th>
                  <th className="px-4 py-3">Price</th>
                  <th className="px-4 py-3">Market Cap</th>
                  <th className="hidden px-4 py-3 md:table-cell">Total Volume</th>
                  <th className="px-4 py-3">Tax</th>
                </tr>
              </thead>
              <tbody>
                {tokenRank.map(({ info, volume }, i) => {
                  const meta = decodeMetadata(info.metadataURI) ?? {};
                  return (
                    <tr key={info.token} className="border-t border-line/70 hover:bg-panel-2/50">
                      <td className="px-4 py-3.5 font-mono font-bold text-fg">{MEDALS[i] ?? `#${i + 1}`}</td>
                      <td className="px-4 py-3.5">
                        <Link href={`/token/${info.token}`} className="flex items-center gap-3">
                          <TokenAvatar image={meta.image} symbol={info.symbol} size={36} />
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-fg">{info.name}</span>
                              <span className="rounded-full border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-subtle">
                                {info.quoteSymbol}
                              </span>
                            </div>
                            <div className="text-xs font-semibold text-ink-600 dark:text-ink-300">${info.symbol}</div>
                          </div>
                        </Link>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs sm:text-sm text-fg">
                        {formatPrice(info.price)} {info.quoteSymbol}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs sm:text-sm">
                        <div className="font-bold text-fg">
                          {formatQuoteHeadline(info.marketCap, info.quoteIsNative, info.quoteSymbol, ethUsd)}
                        </div>
                        {info.quoteIsNative && (
                          <div className="text-xs text-fg-subtle">{formatEthAmount(info.marketCap, 2)} ETH</div>
                        )}
                      </td>
                      <td className="hidden px-4 py-3.5 font-mono text-xs sm:text-sm text-fg-muted md:table-cell">
                        {formatQuoteUnits(volume, info.quoteDecimals, 4)} {info.quoteSymbol}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs font-semibold text-ink-600 dark:text-ink-300">
                        {info.taxBps > 0 ? formatTaxBps(info.taxBps) : "0%"}
                      </td>
                    </tr>
                  );
                })}
                {tokenRank.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-fg-subtle">
                      No pools launched yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === "traders" ? (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm sm:text-base">
              <thead className="bg-panel-2/75 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                <tr>
                  <th className="px-4 py-3">Rank</th>
                  <th className="px-4 py-3">Trader</th>
                  <th className="px-4 py-3">ETH Volume</th>
                  <th className="hidden px-4 py-3 sm:table-cell">USD Value</th>
                  <th className="px-4 py-3 text-right">Buys / Sells</th>
                </tr>
              </thead>
              <tbody>
                {traderRank.map((tr, i) => (
                  <tr key={tr.address} className="border-t border-line/70 hover:bg-panel-2/50">
                    <td className="px-4 py-3.5 font-mono font-bold text-fg">{MEDALS[i] ?? `#${i + 1}`}</td>
                    <td className="px-4 py-3.5">
                      <a
                        href={explorerAddress(chainId, tr.address)}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono font-semibold text-ink-600 hover:underline dark:text-ink-300"
                      >
                        {shortAddress(tr.address, 6)} ↗
                      </a>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs sm:text-sm font-bold text-fg">
                      {formatEthAmount(tr.ethVolume, 4)} ETH
                    </td>
                    <td className="hidden px-4 py-3.5 font-mono text-xs sm:text-sm text-fg-muted sm:table-cell">
                      {formatUsd(tr.ethVolume, ethUsd)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs sm:text-sm">
                      <span className="text-up">{tr.buys}B</span> / <span className="text-down">{tr.sells}S</span>
                    </td>
                  </tr>
                ))}
                {traderRank.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-fg-subtle">
                      No swaps recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm sm:text-base">
              <thead className="bg-panel-2/75 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                <tr>
                  <th className="px-4 py-3">Rank</th>
                  <th className="px-4 py-3">Creator</th>
                  <th className="px-4 py-3">Pools Launched</th>
                  <th className="px-4 py-3">ETH Pairs</th>
                  <th className="px-4 py-3 text-right">ERC-20 Pairs</th>
                </tr>
              </thead>
              <tbody>
                {creatorRank.map((cr, i) => (
                  <tr key={cr.address} className="border-t border-line/70 hover:bg-panel-2/50">
                    <td className="px-4 py-3.5 font-mono font-bold text-fg">{MEDALS[i] ?? `#${i + 1}`}</td>
                    <td className="px-4 py-3.5">
                      <a
                        href={explorerAddress(chainId, cr.address)}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono font-semibold text-ink-600 hover:underline dark:text-ink-300"
                      >
                        {shortAddress(cr.address, 6)} ↗
                      </a>
                    </td>
                    <td className="px-4 py-3.5 font-mono font-bold text-fg">{cr.launched}</td>
                    <td className="px-4 py-3.5 font-mono font-bold text-ink-600 dark:text-ink-300">{cr.ethPools}</td>
                    <td className="px-4 py-3.5 text-right font-mono font-bold text-fg">{cr.quotePools}</td>
                  </tr>
                ))}
                {creatorRank.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-fg-subtle">
                      No creators yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
