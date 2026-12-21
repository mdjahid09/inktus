"use client";

import type { TradeLog } from "@/hooks/useTradeLogs";
import { explorerAddress, explorerTx, type SupportedChainId } from "@/lib/chains";
import { formatPrice, formatQuoteUnits, formatTokenAmount, shortAddress, timeAgo } from "@/lib/format";

export function TradesTable({
  trades,
  chainId,
  symbol,
  quoteSymbol = "ETH",
  loading,
}: {
  trades: TradeLog[];
  chainId: SupportedChainId;
  symbol: string;
  quoteSymbol?: string;
  loading?: boolean;
}) {
  const rows = [...trades].reverse().slice(0, 100);
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="text-sm sm:text-base font-bold text-fg">Recent v4 swaps</div>
        <div className="flex items-center gap-1.5 text-xs sm:text-sm font-medium text-fg-subtle">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> live
        </div>
      </div>
      <div className="max-h-[420px] overflow-auto">
        <table className="w-full text-sm sm:text-base">
          <thead className="sticky top-0 bg-panel-2/90 text-left text-xs uppercase tracking-wide text-fg-subtle backdrop-blur">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Type</th>
              <th className="px-4 py-2.5 font-semibold">{quoteSymbol}</th>
              <th className="px-4 py-2.5 font-semibold">{symbol}</th>
              <th className="hidden px-4 py-2.5 font-semibold md:table-cell">Price</th>
              <th className="px-4 py-2.5 font-semibold">Trader</th>
              <th className="px-4 py-2.5 text-right font-semibold">Time</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} className="border-t border-line/70 hover:bg-panel-2/50">
                <td className={`px-4 py-2.5 font-bold ${t.isBuy ? "text-up" : "text-down"}`}>{t.isBuy ? "Buy" : "Sell"}</td>
                <td className="px-4 py-2.5 font-mono text-fg">
                  <div>{formatQuoteUnits(t.quoteAmount, t.quoteDecimals, 5)}</div>
                  {t.taxAmount > 0n && (
                    <div className="text-[11px] text-fg-subtle">tax {formatQuoteUnits(t.taxAmount, t.quoteDecimals, 6)}</div>
                  )}
                </td>
                <td className="px-4 py-2.5 font-mono text-fg">{formatTokenAmount(t.tokenAmount)}</td>
                <td className="hidden px-4 py-2.5 font-mono text-fg-muted md:table-cell">{formatPrice(t.price)}</td>
                <td className="px-4 py-2.5">
                  <a
                    href={explorerAddress(chainId, t.trader)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono font-medium text-ink-600 hover:underline dark:text-ink-300"
                  >
                    {shortAddress(t.trader)}
                  </a>
                </td>
                <td className="px-4 py-2.5 text-right">
                  <a
                    href={explorerTx(chainId, t.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-fg-muted hover:text-fg"
                  >
                    {timeAgo(t.timestamp)} ↗
                  </a>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-fg-subtle">
                  {loading ? "Loading swaps…" : "No swaps yet"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
