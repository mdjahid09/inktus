"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { getAddress, isAddress, type Address } from "viem";
import { useAccount, useBalance, useReadContracts, useTransactionCount } from "wagmi";
import { inktusTokenAbi } from "@/contracts/v4/InktusTokenAbi";
import { useTokens, type V4TokenInfo } from "@/hooks/useTokens";
import { useTradeLogs } from "@/hooks/useTradeLogs";
import { useEthPrice } from "@/hooks/useEthPrice";
import { useWalletTelemetry } from "@/hooks/useWalletTelemetry";
import { ActivityFeed } from "@/components/ActivityFeed";
import { QuickBuyModal } from "@/components/QuickBuyModal";
import { TokenAvatar } from "@/components/TokenAvatar";
import { TokenStatusBadge } from "@/components/TokenStatusBadge";
import { explorerAddress, getChain } from "@/lib/chains";
import { decodeMetadata } from "@/lib/metadata";
import {
  formatEthAmount,
  formatPrice,
  formatQuoteHeadline,
  formatQuoteUnits,
  formatTaxBps,
  formatTokenAmount,
  formatUsd,
  shortAddress,
  timeAgo,
} from "@/lib/format";
import { isStableQuoteSymbol } from "@/lib/v4";

type ProfileTab = "launched" | "held" | "activity";

function parseTab(raw: string | null): ProfileTab {
  if (raw === "held" || raw === "activity" || raw === "launched") return raw;
  return "launched";
}

interface PublicHolding {
  info: V4TokenInfo;
  balance: bigint;
  valueRaw: bigint;
}

export function PublicProfileView({ address }: { address: string }) {
  if (!isAddress(address)) {
    return (
      <div className="card mx-auto max-w-lg px-6 py-16 text-center">
        <div className="text-lg font-bold text-fg">Invalid wallet address</div>
        <div className="mt-2 break-all font-mono text-sm text-fg-muted">{address}</div>
        <Link href="/" className="btn-ghost mt-6">
          Back to explore
        </Link>
      </div>
    );
  }
  return <PublicProfileInner target={getAddress(address)} />;
}

function PublicProfileInner({ target }: { target: Address }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlTab = parseTab(searchParams.get("tab"));

  const { address: connectedAddress } = useAccount();
  const { tokens, isLoading: tokensLoading, chainId, v4, refetch: refetchTokens } = useTokens();
  const ethUsd = useEthPrice();

  const [activeTab, setActiveTab] = useState<ProfileTab>(urlTab);
  const [copied, setCopied] = useState(false);
  const [quickBuyToken, setQuickBuyToken] = useState<V4TokenInfo | null>(null);

  useEffect(() => {
    setActiveTab(urlTab);
  }, [urlTab]);

  const selectTab = (tab: ProfileTab) => {
    setActiveTab(tab);
    const nextUrl = tab === "launched" ? `/profile/${target}` : `/profile/${target}?tab=${tab}`;
    router.replace(nextUrl, { scroll: false });
  };

  // Live native ETH balance & tx count
  const { data: ethBalance } = useBalance({
    address: target,
    chainId,
    query: { refetchInterval: 8_000 },
  });

  const { data: txNonce } = useTransactionCount({
    address: target,
    chainId,
    query: { refetchInterval: 10_000 },
  });

  // Public Blockscout wallet telemetry (tx counters & non-Inktus ERC-20s)
  const telemetry = useWalletTelemetry(target, chainId);

  // Batch read ERC-20 balances across all launched Inktus v4 tokens for this address
  const balanceCalls = useMemo(
    () =>
      tokens.map((t) => ({
        address: t.token,
        abi: inktusTokenAbi,
        functionName: "balanceOf" as const,
        args: [target] as const,
        chainId,
      })),
    [tokens, target, chainId],
  );

  const {
    data: balanceResults,
    isLoading: balancesLoading,
    refetch: refetchBalances,
  } = useReadContracts({
    contracts: balanceCalls,
    query: { enabled: balanceCalls.length > 0, refetchInterval: 8_000 },
  });

  // Public on-chain swap + hook activity logs
  const {
    data: tradesData,
    isLoading: tradesLoading,
    refetch: refetchTrades,
  } = useTradeLogs({
    chainId,
    v4,
    tokens,
    refetchInterval: 6_000,
  });

  const tradeList = useMemo(() => tradesData?.trades ?? [], [tradesData]);

  const { launchedTokens, holdings, buyCount, sellCount, activityCount } = useMemo(() => {
    const me = target.toLowerCase();

    const launched = tokens.filter((t) => t.creator.toLowerCase() === me);

    const held: PublicHolding[] = [];
    tokens.forEach((t, idx) => {
      const res = balanceResults?.[idx];
      const bal = res?.status === "success" && typeof res.result === "bigint" ? res.result : 0n;
      if (bal === 0n) return;
      const valueRaw = (bal * t.price) / (10n ** BigInt(Math.max(0, 36 - t.quoteDecimals)));
      held.push({ info: t, balance: bal, valueRaw });
    });
    held.sort((a, b) => (b.valueRaw > a.valueRaw ? 1 : b.valueRaw < a.valueRaw ? -1 : 0));

    let buys = 0;
    let sells = 0;
    for (const tr of tradeList) {
      if (tr.trader.toLowerCase() !== me) continue;
      if (tr.isBuy) buys += 1;
      else sells += 1;
    }

    const claimCount = (tradesData?.feeClaims ?? []).filter((c) => c.account.toLowerCase() === me).length;
    const totalActivity = buys + sells + launched.length + claimCount;

    return {
      launchedTokens: launched,
      holdings: held,
      buyCount: buys,
      sellCount: sells,
      activityCount: totalActivity,
    };
  }, [target, tokens, balanceResults, tradeList, tradesData?.feeClaims]);

  const otherTokens = useMemo(() => {
    const knownSet = new Set(tokens.map((t) => t.token.toLowerCase()));
    return (telemetry.data?.tokens ?? []).filter((tk) => !knownSet.has(tk.address.toLowerCase()));
  }, [telemetry.data, tokens]);

  const walletEthWei =
    ethBalance?.value ?? (telemetry.data?.coinBalanceWei ? BigInt(telemetry.data.coinBalanceWei) : 0n);
  const totalTxCount = Math.max(txNonce ?? 0, telemetry.data?.transactionsCount ?? 0);
  const isOwnWallet = !!connectedAddress && connectedAddress.toLowerCase() === target.toLowerCase();
  const chainName = getChain(chainId).name;

  const tabs: { id: ProfileTab; label: string; count?: number }[] = [
    { id: "launched", label: "Launched Tokens", count: launchedTokens.length },
    { id: "held", label: "Held Tokens", count: holdings.length + otherTokens.length },
    { id: "activity", label: "Recent Activity", count: activityCount },
  ];

  return (
    <div className="space-y-6">
      {/* Top breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/" className="text-sm font-medium text-fg-muted hover:text-fg">
          ← Back to explore
        </Link>
        {isOwnWallet && (
          <Link href="/portfolio" className="text-xs sm:text-sm font-semibold text-ink-600 hover:underline dark:text-ink-300">
            Manage in Portfolio →
          </Link>
        )}
      </div>

      {/* Header */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-2xl sm:text-3xl font-extrabold tracking-tight text-fg">
              {shortAddress(target, 6)}
            </h1>
            {isOwnWallet && (
              <span className="rounded-full border border-ink-500/30 bg-ink-500/12 px-2.5 py-0.5 text-xs font-bold text-ink-600 dark:border-ink-400/35 dark:bg-ink-400/18 dark:text-ink-200">
                Your Wallet
              </span>
            )}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs sm:text-sm">
            <span className="inline-flex items-center gap-2 rounded-xl border border-line bg-panel px-3 py-1.5 font-mono font-semibold text-fg">
              <span className="h-2 w-2 rounded-full bg-gradient-to-tr from-ink-500 to-ink-400" />
              {shortAddress(target, 4)}
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(target);
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              }}
              className="chip"
            >
              {copied ? "✓ Copied" : "Copy Address"}
            </button>
            <a
              href={explorerAddress(chainId, target)}
              target="_blank"
              rel="noopener noreferrer"
              className="chip"
            >
              Explorer ↗
            </a>
            <span className="rounded-xl border border-line bg-panel-2 px-3 py-1.5 text-xs font-semibold text-fg-muted">
              {chainName}
            </span>
          </div>
        </div>
      </section>

      {/* Summary Stats */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Tokens Launched"
          value={launchedTokens.length.toString()}
          sub={launchedTokens.length === 1 ? "1 Inktus v4 pool" : `${launchedTokens.length} Inktus v4 pools`}
          accent
        />
        <StatCard
          label="Tokens Held"
          value={holdings.length.toString()}
          sub={
            otherTokens.length > 0
              ? `${holdings.length} Inktus · ${otherTokens.length} other ${chainName}`
              : `${holdings.length} Inktus v4 holdings`
          }
        />
        <StatCard
          label="Inktus Trades"
          value={(buyCount + sellCount).toString()}
          sub={`${buyCount} buys · ${sellCount} sells`}
        />
        <StatCard
          label="On-Chain Activity"
          value={`${totalTxCount} Txs`}
          sub={`${formatEthAmount(walletEthWei, 4)} ETH (${formatUsd(walletEthWei, ethUsd)})`}
        />
      </section>

      {/* Underline Tab Bar */}
      <section className="border-b border-line">
        <div
          role="tablist"
          aria-label="Wallet profile sections"
          className="no-scrollbar -mb-px flex items-center gap-6 overflow-x-auto"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => selectTab(tab.id)}
                className={`relative inline-flex shrink-0 items-center gap-2 pb-3 text-sm transition cursor-pointer ${
                  active ? "font-bold text-fg" : "font-medium text-fg-muted hover:text-fg"
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span className="rounded-full bg-panel-2 px-2 py-0.5 font-mono text-xs text-fg-subtle">
                    {tab.count}
                  </span>
                )}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-ink-500 dark:bg-ink-400"
                  />
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Tab Content */}
      {activeTab === "launched" ? (
        tokensLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="card h-44 animate-pulse" />
            ))}
          </div>
        ) : launchedTokens.length === 0 ? (
          <div className="card flex flex-col items-center gap-2 px-6 py-14 text-center">
            <div className="font-semibold text-fg">No tokens launched</div>
            <p className="max-w-sm text-sm text-fg-muted">
              <span className="font-mono">{shortAddress(target, 4)}</span> has not launched any Uniswap v4 tokens on
              Inktus yet.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {launchedTokens.map((t) => {
              const meta = decodeMetadata(t.metadataURI) ?? {};
              return (
                <Link
                  key={t.token}
                  href={`/token/${t.token}`}
                  className="card flex flex-col gap-3.5 p-4 transition hover:-translate-y-0.5 hover:border-ink-500/60"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <TokenAvatar image={meta.image} symbol={t.symbol} size={44} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate font-bold text-fg">{t.name}</span>
                          <TokenStatusBadge address={t.token} size="xs" />
                        </div>
                        <div className="text-xs font-semibold text-ink-600 dark:text-ink-300">${t.symbol}</div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-fg">
                        {t.quoteSymbol}
                      </span>
                      {t.taxBps > 0 && (
                        <span className="rounded-full bg-ink-500/12 px-2 py-0.5 text-[11px] font-bold text-ink-600 dark:bg-ink-400/18 dark:text-ink-200">
                          Tax {formatTaxBps(t.taxBps)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-line/70 bg-panel-2/50 px-3 py-2 text-xs">
                    <span className="font-medium text-fg-muted">Uniswap v4 · LP Locked</span>
                    <span className="font-mono font-semibold text-fg">
                      {formatPrice(t.price)} {t.quoteSymbol}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs text-fg-subtle">
                    <span>MCap {formatQuoteHeadline(t.marketCap, t.quoteIsNative, t.quoteSymbol, ethUsd)}</span>
                    <span>{timeAgo(t.launchedAt)}</span>
                  </div>
                </Link>
              );
            })}
          </div>
        )
      ) : activeTab === "held" ? (
        tokensLoading || balancesLoading ? (
          <div className="card h-48 animate-pulse" />
        ) : holdings.length === 0 && otherTokens.length === 0 ? (
          <div className="card flex flex-col items-center gap-2 px-6 py-14 text-center">
            <div className="font-semibold text-fg">No token holdings found</div>
            <p className="max-w-sm text-sm text-fg-muted">
              <span className="font-mono">{shortAddress(target, 4)}</span> currently holds{" "}
              <b className="font-mono text-fg">{formatEthAmount(walletEthWei, 4)} ETH</b> and no Inktus tokens on{" "}
              {chainName}.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {holdings.length > 0 && (
              <div className="card overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm sm:text-base">
                    <thead className="bg-panel-2/75 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                      <tr>
                        <th className="px-4 py-3">Token</th>
                        <th className="px-4 py-3">Balance</th>
                        <th className="hidden px-4 py-3 sm:table-cell">Price</th>
                        <th className="px-4 py-3">Value</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {holdings.map((h) => {
                        const meta = decodeMetadata(h.info.metadataURI) ?? {};
                        return (
                          <tr key={h.info.token} className="border-t border-line/70 transition hover:bg-panel-2/50">
                            <td className="px-4 py-3.5">
                              <Link href={`/token/${h.info.token}`} className="flex items-center gap-3">
                                <TokenAvatar image={meta.image} symbol={h.info.symbol} size={40} />
                                <div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-bold text-fg">{h.info.name}</span>
                                    <TokenStatusBadge address={h.info.token} size="xs" />
                                    <span className="rounded-full border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-fg-subtle">
                                      {h.info.quoteSymbol}
                                    </span>
                                  </div>
                                  <div className="text-xs font-semibold text-ink-600 dark:text-ink-300">
                                    ${h.info.symbol}
                                  </div>
                                </div>
                              </Link>
                            </td>
                            <td className="px-4 py-3.5 font-mono text-xs sm:text-sm font-semibold text-fg">
                              {formatTokenAmount(h.balance)}
                            </td>
                            <td className="hidden px-4 py-3.5 font-mono text-xs sm:text-sm text-fg-muted sm:table-cell">
                              {formatPrice(h.info.price)} {h.info.quoteSymbol}
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="font-mono text-xs sm:text-sm font-bold text-fg">
                                {formatQuoteUnits(h.valueRaw, h.info.quoteDecimals, 4)} {h.info.quoteSymbol}
                              </div>
                              {h.info.quoteIsNative ? (
                                <div className="font-mono text-xs text-fg-subtle">
                                  {formatUsd(h.valueRaw, ethUsd)}
                                </div>
                              ) : isStableQuoteSymbol(h.info.quoteSymbol) ? (
                                <div className="font-mono text-xs text-fg-subtle">
                                  {formatUsd(h.valueRaw, 1, h.info.quoteDecimals)}
                                </div>
                              ) : null}
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setQuickBuyToken(h.info)}
                                  className="btn-primary px-3 py-1.5 text-xs"
                                >
                                  Buy
                                </button>
                                <Link href={`/token/${h.info.token}`} className="btn-ghost px-3 py-1.5 text-xs">
                                  View →
                                </Link>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {otherTokens.length > 0 && (
              <div className="card overflow-hidden">
                <div className="border-b border-line px-4 py-3 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                  Other {chainName} Tokens
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <tbody>
                      {otherTokens.map((tk) => (
                        <tr key={tk.address} className="border-t border-line/70 hover:bg-panel-2/50">
                          <td className="px-4 py-3 font-semibold text-fg">
                            {tk.name} <span className="text-xs text-fg-muted">${tk.symbol}</span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs sm:text-sm text-fg">
                            {formatTokenAmount(BigInt(tk.balanceRaw), tk.decimals)} {tk.symbol}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <a
                              href={explorerAddress(chainId, tk.address)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-ink-600 hover:underline dark:text-ink-300"
                            >
                              Explorer ↗
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )
      ) : (
        <ActivityFeed
          tokens={tokens}
          trades={tradeList}
          taxDecreases={tradesData?.taxDecreases}
          feeClaims={tradesData?.feeClaims}
          v4={v4}
          chainId={chainId}
          ethUsd={ethUsd}
          lockedWallet={target}
          loading={tokensLoading || (tradesLoading && tradeList.length === 0)}
        />
      )}

      {quickBuyToken && v4 && (
        <QuickBuyModal
          info={quickBuyToken}
          v4={v4}
          chainId={chainId}
          onClose={() => setQuickBuyToken(null)}
          onSuccess={() => {
            void refetchTokens();
            void refetchBalances();
            void refetchTrades();
          }}
        />
      )}
    </div>
  );
}

function StatCard({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div
      className={`card flex flex-col justify-between p-5 ${
        accent ? "border-ink-500/40 bg-gradient-to-br from-ink-500/10 via-panel to-panel" : ""
      }`}
    >
      <div className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">{label}</div>
      <div className="mt-2 font-mono text-xl sm:text-2xl font-extrabold text-fg">{value}</div>
      <div className="mt-1.5 truncate font-mono text-xs text-fg-muted">{sub}</div>
    </div>
  );
}
