"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { Address, Hash } from "viem";
import { findQuoteCurrency, type V4ChainConfig } from "@/contracts/v4Config";
import type { V4TokenInfo } from "@/hooks/useTokens";
import type { FeesClaimedLog, TaxDecreasedLog, TradeLog } from "@/hooks/useTradeLogs";
import { TokenAvatar } from "@/components/TokenAvatar";
import { explorerAddress, explorerTx, type SupportedChainId } from "@/lib/chains";
import { decodeMetadata } from "@/lib/metadata";
import { formatQuoteUnits, formatTaxBps, formatTokenAmount, formatUsd, shortAddress, timeAgo } from "@/lib/format";
import { isStableQuoteSymbol } from "@/lib/v4";

type ActivityFilter = "all" | "buy" | "sell" | "launch" | "claim" | "tax";
type ScopeMode = "mine" | "global";

const FILTERS: { id: ActivityFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "buy", label: "Buys" },
  { id: "sell", label: "Sells" },
  { id: "launch", label: "Launches" },
  { id: "claim", label: "Fee Claims" },
  { id: "tax", label: "Tax Updates" },
];

interface ActivityRow {
  id: string;
  kind: Exclude<ActivityFilter, "all">;
  tokenAddress?: Address;
  tokenName: string;
  tokenSymbol: string;
  tokenImage?: string;
  quoteAmount?: bigint;
  quoteSymbol?: string;
  quoteDecimals?: number;
  quoteIsNative?: boolean;
  tokenAmount?: bigint;
  detailText?: string;
  wallet: Address;
  timestamp: number;
  txHash?: Hash;
}

const BADGE_STYLES: Record<ActivityRow["kind"], { label: string; cls: string }> = {
  buy: {
    label: "Buy",
    cls: "bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/15 dark:text-emerald-400 border border-emerald-500/20",
  },
  sell: {
    label: "Sell",
    cls: "bg-rose-500/12 text-rose-600 dark:bg-rose-400/15 dark:text-rose-400 border border-rose-500/20",
  },
  launch: {
    label: "Launch",
    cls: "bg-ink-500/12 text-ink-600 dark:bg-ink-400/18 dark:text-ink-300 border border-ink-500/25",
  },
  claim: {
    label: "Fee Claim",
    cls: "bg-ink-500/12 text-ink-700 dark:bg-ink-400/20 dark:text-ink-200 border border-ink-500/30",
  },
  tax: {
    label: "Tax Lowered",
    cls: "bg-panel-2 text-fg-muted border border-line",
  },
};

interface Props {
  tokens: readonly V4TokenInfo[];
  trades: readonly TradeLog[];
  taxDecreases?: readonly TaxDecreasedLog[];
  feeClaims?: readonly FeesClaimedLog[];
  v4?: V4ChainConfig;
  chainId: SupportedChainId;
  ethUsd: number;
  walletAddress?: Address;
  /** When set, locks the feed to a specific public wallet profile (hiding the My/Global scope toggle). */
  lockedWallet?: Address;
  loading?: boolean;
}

export function ActivityFeed({
  tokens,
  trades,
  taxDecreases = [],
  feeClaims = [],
  v4,
  chainId,
  ethUsd,
  walletAddress,
  lockedWallet,
  loading,
}: Props) {
  const router = useRouter();
  const [scope, setScope] = useState<ScopeMode>(lockedWallet || walletAddress ? "mine" : "global");
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [search, setSearch] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setScope(lockedWallet || walletAddress ? "mine" : "global");
  }, [lockedWallet, walletAddress]);

  const rows = useMemo<ActivityRow[]>(() => {
    const tokenByAddr = new Map<string, { info: V4TokenInfo; image?: string }>();
    const tokenByPool = new Map<string, { info: V4TokenInfo; image?: string }>();
    for (const t of tokens) {
      const meta = decodeMetadata(t.metadataURI);
      const entry = { info: t, image: meta?.image };
      tokenByAddr.set(t.token.toLowerCase(), entry);
      tokenByPool.set(t.poolId.toLowerCase(), entry);
    }

    const out: ActivityRow[] = [];

    for (const tr of trades) {
      const found = tokenByAddr.get(tr.token.toLowerCase());
      out.push({
        id: tr.id,
        kind: tr.isBuy ? "buy" : "sell",
        tokenAddress: tr.token,
        tokenName: found?.info.name ?? shortAddress(tr.token, 4),
        tokenSymbol: found?.info.symbol ?? "TOKEN",
        tokenImage: found?.image,
        quoteAmount: tr.quoteAmount,
        quoteSymbol: tr.quoteSymbol,
        quoteDecimals: tr.quoteDecimals,
        quoteIsNative: tr.quoteIsNative,
        tokenAmount: tr.tokenAmount,
        wallet: tr.trader,
        timestamp: tr.timestamp,
        txHash: tr.txHash,
      });
    }

    for (const t of tokens) {
      const meta = decodeMetadata(t.metadataURI);
      out.push({
        id: `launch-${t.token}`,
        kind: "launch",
        tokenAddress: t.token,
        tokenName: t.name,
        tokenSymbol: t.symbol,
        tokenImage: meta?.image,
        detailText: `${t.quoteSymbol} pair · ${t.taxBps > 0 ? `Tax ${formatTaxBps(t.taxBps)}` : "0% tax"}`,
        wallet: t.creator,
        timestamp: t.launchedAt,
        txHash: t.launchTxHash,
      });
    }

    for (const dec of taxDecreases) {
      const found = tokenByPool.get(dec.poolId.toLowerCase());
      out.push({
        id: dec.id,
        kind: "tax",
        tokenAddress: found?.info.token,
        tokenName: found?.info.name ?? "Pool",
        tokenSymbol: found?.info.symbol ?? "V4",
        tokenImage: found?.image,
        detailText: `${formatTaxBps(dec.oldTaxBps)} → ${formatTaxBps(dec.newTaxBps)}`,
        wallet: found?.info.taxRecipient ?? "0x0000000000000000000000000000000000000000",
        timestamp: dec.timestamp,
        txHash: dec.txHash,
      });
    }

    for (const fc of feeClaims) {
      const quote = findQuoteCurrency(v4, fc.currency);
      out.push({
        id: fc.id,
        kind: "claim",
        tokenName: "InktusTaxHook",
        tokenSymbol: quote.symbol,
        quoteAmount: fc.amount,
        quoteSymbol: quote.symbol,
        quoteDecimals: quote.decimals,
        quoteIsNative: quote.isNative,
        detailText: "Accrued hook fees",
        wallet: fc.account,
        timestamp: fc.timestamp,
        txHash: fc.txHash,
      });
    }

    out.sort((a, b) => b.timestamp - a.timestamp);
    return out;
  }, [tokens, trades, taxDecreases, feeClaims, v4]);

  const scopedWallet = lockedWallet ?? walletAddress;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const me = scopedWallet?.toLowerCase();
    return rows.filter((r) => {
      if ((lockedWallet || scope === "mine") && me && r.wallet.toLowerCase() !== me) return false;
      if (filter !== "all" && r.kind !== filter) return false;
      if (!q) return true;
      return (
        r.tokenName.toLowerCase().includes(q) ||
        r.tokenSymbol.toLowerCase().includes(q) ||
        (r.tokenAddress?.toLowerCase().includes(q) ?? false) ||
        r.wallet.toLowerCase().includes(q)
      );
    });
  }, [rows, scope, scopedWallet, lockedWallet, filter, search]);

  const copyWallet = (id: string, wallet: string) => {
    void navigator.clipboard.writeText(wallet);
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1300);
  };

  return (
    <div className="space-y-4">
      {/* Controls row */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {!lockedWallet && (
            <div className="inline-flex rounded-full border border-line bg-panel p-0.5 text-xs">
              <button
                type="button"
                disabled={!walletAddress}
                onClick={() => setScope("mine")}
                className={`rounded-full px-3 py-1.5 font-semibold transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                  scope === "mine" && walletAddress
                    ? "bg-ink-500 text-white dark:bg-ink-400"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                My Activity
              </button>
              <button
                type="button"
                onClick={() => setScope("global")}
                className={`rounded-full px-3 py-1.5 font-semibold transition cursor-pointer ${
                  scope === "global" || !walletAddress
                    ? "bg-ink-500 text-white dark:bg-ink-400"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                Global Feed
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1">
            {FILTERS.map((f) => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    active
                      ? "bg-ink-500/12 text-ink-600 ring-1 ring-ink-500/40 dark:bg-ink-400/18 dark:text-ink-200 dark:ring-ink-400/40"
                      : "text-fg-muted hover:bg-panel-2 hover:text-fg"
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="relative sm:w-64">
          <input
            className="input h-9 rounded-full pl-9 pr-3 text-xs sm:text-sm"
            placeholder="Search token or wallet..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <svg
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle"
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

      {/* Feed table */}
      {loading ? (
        <div className="card h-56 animate-pulse" />
      ) : filtered.length === 0 ? (
        <div className="card flex flex-col items-center gap-2 px-6 py-14 text-center">
          <div className="text-base font-bold text-fg">No matching activity</div>
          <p className="max-w-sm text-sm text-fg-muted">
            {lockedWallet || (scope === "mine" && walletAddress)
              ? "This wallet hasn't traded, launched, or claimed fees matching these filters yet."
              : "No on-chain Uniswap v4 events match your current filters."}
          </p>
          {!lockedWallet && scope === "mine" && walletAddress && rows.length > 0 && (
            <button type="button" onClick={() => setScope("global")} className="btn-ghost mt-2 text-xs">
              View Global Feed
            </button>
          )}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-panel-2/70 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                <tr>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Token</th>
                  <th className="px-4 py-3">Amount / Details</th>
                  <th className="hidden px-4 py-3 sm:table-cell">Wallet</th>
                  <th className="px-4 py-3 text-right">Time</th>
                  <th className="px-4 py-3 text-right">Tx</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, 150).map((row) => {
                  const badge = BADGE_STYLES[row.kind];
                  const txUrl = row.txHash
                    ? explorerTx(chainId, row.txHash)
                    : row.tokenAddress
                      ? explorerAddress(chainId, row.tokenAddress)
                      : explorerAddress(chainId, row.wallet);

                  return (
                    <tr
                      key={row.id}
                      onClick={() => {
                        if (row.tokenAddress) router.push(`/token/${row.tokenAddress}`);
                      }}
                      className={`border-t border-line/70 transition hover:bg-panel-2/60 ${row.tokenAddress ? "cursor-pointer" : ""}`}
                    >
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </td>

                      <td className="px-4 py-3">
                        {row.tokenAddress ? (
                          <Link
                            href={`/token/${row.tokenAddress}`}
                            onClick={(e) => e.stopPropagation()}
                            className="group inline-flex items-center gap-2.5"
                          >
                            <TokenAvatar image={row.tokenImage} symbol={row.tokenSymbol} size={32} />
                            <div className="min-w-0">
                              <div className="font-bold text-ink-600 group-hover:underline dark:text-ink-300">
                                ${row.tokenSymbol}
                              </div>
                              <div className="max-w-[140px] truncate text-xs text-fg-muted">{row.tokenName}</div>
                            </div>
                          </Link>
                        ) : (
                          <div className="inline-flex items-center gap-2.5">
                            <TokenAvatar symbol={row.tokenSymbol} size={32} />
                            <div>
                              <div className="font-bold text-fg">{row.tokenSymbol}</div>
                              <div className="text-xs text-fg-muted">{row.tokenName}</div>
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 font-mono">
                        {row.quoteAmount !== undefined && row.quoteSymbol ? (
                          <div>
                            <div className="text-xs sm:text-sm font-semibold text-fg">
                              {formatQuoteUnits(row.quoteAmount, row.quoteDecimals ?? 18, 5)} {row.quoteSymbol}
                            </div>
                            <div className="text-xs text-fg-subtle">
                              {row.quoteIsNative
                                ? formatUsd(row.quoteAmount, ethUsd)
                                : isStableQuoteSymbol(row.quoteSymbol)
                                  ? formatUsd(row.quoteAmount, 1, row.quoteDecimals ?? 6)
                                  : (row.detailText ?? row.quoteSymbol)}
                              {row.tokenAmount !== undefined && (
                                <span className="hidden md:inline">
                                  {" "}
                                  · {formatTokenAmount(row.tokenAmount)} ${row.tokenSymbol}
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-fg-muted">{row.detailText ?? "1B supply"}</span>
                        )}
                      </td>

                      <td className="hidden px-4 py-3 sm:table-cell" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            href={`/profile/${row.wallet}`}
                            className="font-mono text-xs sm:text-sm font-medium text-fg hover:text-ink-600 hover:underline dark:hover:text-ink-300"
                          >
                            {shortAddress(row.wallet, 4)}
                          </Link>
                          <button
                            type="button"
                            onClick={() => copyWallet(row.id, row.wallet)}
                            title="Copy wallet address"
                            aria-label="Copy wallet address"
                            className="rounded p-1 text-fg-subtle hover:bg-panel-2 hover:text-fg cursor-pointer"
                          >
                            {copiedId === row.id ? (
                              <span className="text-[11px] font-semibold text-ink-500">✓</span>
                            ) : (
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <rect x="9" y="9" width="13" height="13" rx="2" />
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                              </svg>
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right text-xs sm:text-sm text-fg-muted whitespace-nowrap">
                        {timeAgo(row.timestamp)}
                      </td>

                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <a
                          href={txUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={row.txHash ? "View transaction on Ink Explorer" : "View address on Ink Explorer"}
                          className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel-2 px-2.5 py-1 text-xs font-medium text-fg-muted transition hover:border-ink-500/60 hover:text-fg"
                        >
                          {row.txHash ? "Tx" : "CA"} ↗
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
