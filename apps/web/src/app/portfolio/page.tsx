"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import {
  useAccount,
  useBalance,
  useBlockNumber,
  useReadContracts,
  useSwitchChain,
  useTransactionCount,
  useWatchContractEvent,
  useWriteContract,
} from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import type { Address } from "viem";
import { inktusTaxHookAbi } from "@/contracts/v4/InktusTaxHookAbi";
import { inktusTokenAbi } from "@/contracts/v4/InktusTokenAbi";
import { mockXStockAbi } from "@/contracts/v4/MockXStockAbi";
import { poolManagerAbi } from "@/contracts/v4/UniswapV4Abis";
import { useTokens, type V4TokenInfo } from "@/hooks/useTokens";
import { useTradeLogs } from "@/hooks/useTradeLogs";
import { useEthPrice } from "@/hooks/useEthPrice";
import { useWalletTelemetry } from "@/hooks/useWalletTelemetry";
import { useTxToast } from "@/hooks/useTxToast";
import { ActivityFeed } from "@/components/ActivityFeed";
import { InktusLogo } from "@/components/InktusLogo";
import { PairLogo } from "@/components/PairLogo";
import { QuickBuyModal } from "@/components/QuickBuyModal";
import { TokenAvatar } from "@/components/TokenAvatar";
import { explorerAddress, explorerTx, getChain } from "@/lib/chains";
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

type PortfolioTab = "holdings" | "created" | "activity" | "transactions";

interface HoldingRow {
  info: V4TokenInfo;
  balance: bigint;
  valueWei: bigint;
  costBasisWei: bigint;
  pnlWei: bigint;
  pnlPct: number | null;
}

function parseTab(raw: string | null): PortfolioTab {
  if (raw === "created" || raw === "activity" || raw === "transactions" || raw === "holdings") return raw;
  return "holdings";
}

function PortfolioContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlTab = parseTab(searchParams.get("tab"));

  const { address, isConnected, chainId: walletChainId } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { tokens, isLoading: tokensLoading, chainId, v4, refetch: refetchTokens } = useTokens();
  const ethUsd = useEthPrice();
  const runTx = useTxToast(chainId);

  const [activeTab, setActiveTab] = useState<PortfolioTab>(urlTab);
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [claimingCurrency, setClaimingCurrency] = useState<Address | null>(null);
  const [quickBuyToken, setQuickBuyToken] = useState<V4TokenInfo | null>(null);

  useEffect(() => {
    setActiveTab(urlTab);
  }, [urlTab]);

  const selectTab = (tab: PortfolioTab) => {
    setActiveTab(tab);
    const nextUrl = tab === "holdings" ? "/portfolio" : `/portfolio?tab=${tab}`;
    router.replace(nextUrl, { scroll: false });
  };

  // Real-time Ink block height
  const { data: blockNumber } = useBlockNumber({
    chainId,
    watch: true,
    query: { refetchInterval: 2_000 },
  });

  // Live native ETH balance & nonce
  const { data: ethBalance, refetch: refetchEth } = useBalance({
    address,
    chainId,
    query: { enabled: !!address, refetchInterval: 3_000 },
  });

  const { data: txNonce, refetch: refetchNonce } = useTransactionCount({
    address,
    chainId,
    query: { enabled: !!address, refetchInterval: 5_000 },
  });

  // Live Blockscout wallet telemetry (tx history, counters, non-Inktus ERC-20s)
  const telemetry = useWalletTelemetry(address, chainId);

  // Batch read ERC-20 balances for all launched v4 tokens
  const balanceCalls = useMemo(
    () =>
      address
        ? tokens.map((t) => ({
            address: t.token,
            abi: inktusTokenAbi,
            functionName: "balanceOf" as const,
            args: [address] as const,
            chainId,
          }))
        : [],
    [tokens, address, chainId],
  );

  const {
    data: balanceResults,
    isLoading: balancesLoading,
    refetch: refetchBalances,
  } = useReadContracts({
    contracts: balanceCalls,
    query: { enabled: !!address && balanceCalls.length > 0, refetchInterval: 3_000 },
  });

  // Batch read claimable hook fees from InktusTaxHook for every configured quote currency (ETH & wNVDAx)
  const feeClaimCalls = useMemo(
    () =>
      address && v4
        ? v4.quoteCurrencies.map((q) => ({
            address: v4.taxHook,
            abi: inktusTaxHookAbi,
            functionName: "accruedFees" as const,
            args: [address, q.address] as const,
            chainId,
          }))
        : [],
    [address, v4, chainId],
  );

  const { data: feeClaimResults, refetch: refetchAccruedFees } = useReadContracts({
    contracts: feeClaimCalls,
    query: { enabled: !!address && feeClaimCalls.length > 0, refetchInterval: 4_000 },
  });

  // Read ERC-20 quote balances (e.g. wNVDAx) directly from RPC
  const erc20Quotes = useMemo(() => (v4?.quoteCurrencies ?? []).filter((q) => !q.isNative), [v4]);
  const quoteBalanceCalls = useMemo(
    () =>
      address
        ? erc20Quotes.map((q) => ({
            address: q.address,
            abi: mockXStockAbi,
            functionName: "balanceOf" as const,
            args: [address] as const,
            chainId,
          }))
        : [],
    [address, erc20Quotes, chainId],
  );

  const { data: quoteBalanceResults, refetch: refetchQuoteBalances } = useReadContracts({
    contracts: quoteBalanceCalls,
    query: { enabled: !!address && quoteBalanceCalls.length > 0, refetchInterval: 4_000 },
  });

  // Live Uniswap v4 swap + hook event stream
  const {
    data: tradesData,
    isLoading: tradesLoading,
    refetch: refetchTrades,
  } = useTradeLogs({
    chainId,
    v4,
    tokens,
    refetchInterval: 3_000,
  });

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        refetchEth(),
        refetchNonce(),
        refetchTokens(),
        refetchBalances(),
        refetchAccruedFees(),
        refetchQuoteBalances(),
        refetchTrades(),
        address
          ? fetch(`/api/wallet?address=${address}&chainId=${chainId}&refresh=1`).then(() => telemetry.refetch())
          : Promise.resolve(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [
    address,
    chainId,
    refetchAccruedFees,
    refetchBalances,
    refetchEth,
    refetchNonce,
    refetchQuoteBalances,
    refetchTokens,
    refetchTrades,
    telemetry,
  ]);

  // Auto-refresh on live PoolManager Swaps or TaxHook FeesClaimed
  useWatchContractEvent({
    address: v4?.taxHook,
    abi: inktusTaxHookAbi,
    eventName: "FeesClaimed",
    args: address ? { account: address } : undefined,
    chainId,
    enabled: !!v4 && !!address,
    poll: true,
    pollingInterval: 2_500,
    onLogs: () => {
      void refetchEth();
      void refetchQuoteBalances();
      void refetchAccruedFees();
      void refetchTrades();
    },
  });

  useWatchContractEvent({
    address: v4?.poolManager,
    abi: poolManagerAbi,
    eventName: "Swap",
    chainId,
    enabled: !!v4 && !!address && tokens.length > 0,
    poll: true,
    pollingInterval: 3_000,
    onLogs: () => {
      void refetchBalances();
      void refetchTokens();
      void refetchAccruedFees();
      void refetchTrades();
    },
  });

  const tradeList = useMemo(() => tradesData?.trades ?? [], [tradesData]);

  const claimableFees = useMemo(() => {
    if (!v4) return [];
    return v4.quoteCurrencies.map((q, i) => {
      const res = feeClaimResults?.[i];
      const amount = res?.status === "success" && typeof res.result === "bigint" ? res.result : 0n;
      return { quote: q, amount };
    });
  }, [v4, feeClaimResults]);

  const hasAnyClaimable = claimableFees.some((f) => f.amount > 0n);

  const erc20QuoteSummary = useMemo(() => {
    return erc20Quotes.map((q, i) => {
      const res = quoteBalanceResults?.[i];
      const balance = res?.status === "success" && typeof res.result === "bigint" ? res.result : 0n;
      return { quote: q, balance };
    });
  }, [erc20Quotes, quoteBalanceResults]);

  const {
    holdings,
    createdTokens,
    ethHoldingsValueWei,
    ethPnlWei,
    ethPnlPct,
    buyCount,
    sellCount,
    walletEthVolumeWei,
  } = useMemo(() => {
    const empty = {
      holdings: [] as HoldingRow[],
      createdTokens: [] as V4TokenInfo[],
      ethHoldingsValueWei: 0n,
      ethPnlWei: 0n,
      ethPnlPct: null as number | null,
      buyCount: 0,
      sellCount: 0,
      walletEthVolumeWei: 0n,
    };
    if (!address) return empty;
    const me = address.toLowerCase();

    const spentMap = new Map<string, bigint>();
    const receivedMap = new Map<string, bigint>();
    let buys = 0;
    let sells = 0;
    let ethVol = 0n;

    for (const tr of tradeList) {
      if (tr.trader.toLowerCase() !== me) continue;
      const k = tr.token.toLowerCase();
      if (tr.quoteIsNative) ethVol += tr.quoteAmount;
      if (tr.isBuy) {
        buys += 1;
        spentMap.set(k, (spentMap.get(k) ?? 0n) + tr.quoteAmount);
      } else {
        sells += 1;
        receivedMap.set(k, (receivedMap.get(k) ?? 0n) + tr.quoteAmount);
      }
    }

    const rows: HoldingRow[] = [];
    const openEthValByToken = new Map<string, bigint>();
    let sumEthVal = 0n;

    tokens.forEach((t, idx) => {
      const res = balanceResults?.[idx];
      const bal = res?.status === "success" && typeof res.result === "bigint" ? res.result : 0n;
      if (bal === 0n) return;

      const valueWei = (bal * t.price) / (10n ** BigInt(Math.max(0, 36 - t.quoteDecimals)));
      const k = t.token.toLowerCase();
      if (t.quoteIsNative) {
        openEthValByToken.set(k, valueWei);
        sumEthVal += valueWei;
      }

      const spent = spentMap.get(k) ?? 0n;
      const received = receivedMap.get(k) ?? 0n;
      const netCost = spent > received ? spent - received : 0n;
      const pnlWei = valueWei + received - spent;
      const pnlPct = spent > 0n ? Number((pnlWei * 10_000n) / spent) / 100 : null;

      rows.push({ info: t, balance: bal, valueWei, costBasisWei: netCost, pnlWei, pnlPct });
    });

    rows.sort((a, b) => (b.valueWei > a.valueWei ? 1 : b.valueWei < a.valueWei ? -1 : 0));

    // Aggregate ETH-denominated PnL across open + closed ETH-paired pools
    const ethTokenSet = new Set(tokens.filter((t) => t.quoteIsNative).map((t) => t.token.toLowerCase()));
    let sumEthSpent = 0n;
    let sumEthPnl = 0n;
    for (const tk of ethTokenSet) {
      const spent = spentMap.get(tk) ?? 0n;
      const received = receivedMap.get(tk) ?? 0n;
      const openVal = openEthValByToken.get(tk) ?? 0n;
      if (spent === 0n && received === 0n && openVal === 0n) continue;
      sumEthSpent += spent;
      sumEthPnl += openVal + received - spent;
    }

    const created = tokens.filter((t) => t.creator.toLowerCase() === me);
    const aggPct = sumEthSpent > 0n ? Number((sumEthPnl * 10_000n) / sumEthSpent) / 100 : null;

    return {
      holdings: rows,
      createdTokens: created,
      ethHoldingsValueWei: sumEthVal,
      ethPnlWei: sumEthPnl,
      ethPnlPct: aggPct,
      buyCount: buys,
      sellCount: sells,
      walletEthVolumeWei: ethVol,
    };
  }, [address, tokens, balanceResults, tradeList]);

  const otherTokens = useMemo(() => {
    const knownSet = new Set(tokens.map((t) => t.token.toLowerCase()));
    return (telemetry.data?.tokens ?? []).filter((tk) => !knownSet.has(tk.address.toLowerCase()));
  }, [telemetry.data, tokens]);

  const walletEthWei = ethBalance?.value ?? (telemetry.data?.coinBalanceWei ? BigInt(telemetry.data.coinBalanceWei) : 0n);
  const netWorthEthWei = walletEthWei + ethHoldingsValueWei;
  const totalTxCount = Math.max(txNonce ?? 0, telemetry.data?.transactionsCount ?? 0);
  const pnlPositive = ethPnlWei >= 0n;
  const chainName = getChain(chainId).name;

  async function handleClaimHookFee(currency: Address, symbol: string) {
    if (!v4 || !address) return;
    setClaimingCurrency(currency);
    try {
      if (walletChainId !== chainId) await switchChainAsync({ chainId });
      const receipt = await runTx(`Claim ${symbol} hook fees`, () =>
        writeContractAsync({
          address: v4.taxHook,
          abi: inktusTaxHookAbi,
          functionName: "claimFees",
          args: [currency],
          chainId,
        }),
      );
      if (receipt?.status === "success") {
        void refreshAll();
      }
    } catch {
      /* toast / reject */
    } finally {
      setClaimingCurrency(null);
    }
  }

  function labelKnownContract(to: string): string {
    const low = to.toLowerCase();
    if (v4?.factory.toLowerCase() === low) return "InktusFactory";
    if (v4?.swapRouter.toLowerCase() === low) return "InktusSwapRouter";
    if (v4?.taxHook.toLowerCase() === low) return "InktusTaxHook";
    if (v4?.poolManager.toLowerCase() === low) return "PoolManager";
    const q = v4?.quoteCurrencies.find((x) => !x.isNative && x.address.toLowerCase() === low);
    if (q) return q.symbol;
    return shortAddress(to, 4);
  }

  const tabs: { id: PortfolioTab; label: string; count?: number }[] = [
    { id: "holdings", label: "Holdings", count: isConnected ? holdings.length + otherTokens.length : undefined },
    { id: "created", label: "Created", count: isConnected ? createdTokens.length : undefined },
    { id: "activity", label: "Activity" },
    { id: "transactions", label: "Transactions", count: isConnected ? telemetry.data?.recentTxs.length : undefined },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-fg">Your Portfolio</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-2.5 py-0.5 text-xs font-semibold text-fg-muted">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
              Live
              {blockNumber !== undefined && (
                <span className="font-mono text-fg-subtle">· #{blockNumber.toLocaleString()}</span>
              )}
            </span>
          </div>

          {isConnected && address ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs sm:text-sm">
              <span className="inline-flex items-center gap-2 rounded-xl border border-line bg-panel px-3 py-1.5 font-mono font-semibold text-fg">
                <span className="h-2 w-2 rounded-full bg-gradient-to-tr from-ink-500 to-ink-400" />
                {shortAddress(address, 4)}
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(address);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1400);
                }}
                className="chip"
              >
                {copied ? "✓ Copied" : "Copy Address"}
              </button>
              <a href={explorerAddress(chainId, address)} target="_blank" rel="noopener noreferrer" className="chip">
                Explorer ↗
              </a>
              <span className="rounded-xl border border-line bg-panel-2 px-3 py-1.5 text-xs font-semibold text-fg-muted">
                {chainName}
              </span>
            </div>
          ) : (
            <p className="mt-1 text-sm text-fg-muted">
              Track real-time balances, Uniswap v4 holdings, claimable hook fees, PnL, and on-chain activity.
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {isConnected && (
            <button
              type="button"
              onClick={refreshAll}
              disabled={refreshing}
              title="Refresh live wallet data"
              className="btn-ghost h-10 px-3 text-xs sm:text-sm"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                className={refreshing ? "animate-spin" : ""}
              >
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <path d="M21 3v6h-6" />
              </svg>
              Refresh
            </button>
          )}
          {isConnected ? (
            <Link href="/perp" className="btn-primary h-10 px-4">
              Trade Perps
            </Link>
          ) : (
            <button type="button" onClick={openConnectModal} className="btn-primary h-10 px-4">
              Connect Wallet
            </button>
          )}
        </div>
      </section>

      {/* Real-Time Wallet KPI Cards */}
      {isConnected && address && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="ETH Net Worth"
            value={formatUsd(netWorthEthWei, ethUsd)}
            sub={`${formatEthAmount(netWorthEthWei, 4)} ETH · Tokens ${formatEthAmount(ethHoldingsValueWei, 4)} ETH`}
            accent
          />
          <MetricCard
            label="Quote Balances"
            value={`${formatEthAmount(walletEthWei, 5)} ETH`}
            sub={
              erc20QuoteSummary.length > 0
                ? erc20QuoteSummary
                    .map((q) => `${formatQuoteUnits(q.balance, q.quote.decimals, 2)} ${q.quote.symbol}`)
                    .join(" · ")
                : formatUsd(walletEthWei, ethUsd)
            }
          />
          <div className="card flex flex-col justify-between p-5">
            <div className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">
              ETH Pair PnL <span className="font-normal normal-case text-fg-subtle">(Realized + Open)</span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span
                className={`font-mono text-xl sm:text-2xl font-extrabold ${
                  pnlPositive ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {ethPnlWei > 0n ? "+" : ""}
                {formatEthAmount(ethPnlWei, 4)} ETH
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {ethPnlPct !== null && (
                <span
                  className={`inline-flex items-center rounded-full px-2 py-0.5 font-mono text-xs font-bold ${
                    pnlPositive
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {pnlPositive ? "▲" : "▼"} {pnlPositive ? "+" : ""}
                  {ethPnlPct.toFixed(1)}%
                </span>
              )}
              <span className="font-mono text-xs text-fg-muted">
                {buyCount}B / {sellCount}S · Vol {formatEthAmount(walletEthVolumeWei, 3)} ETH
              </span>
            </div>
          </div>
          <MetricCard
            label="Wallet Activity"
            value={`${totalTxCount} Txs`}
            sub={`${holdings.length} held · ${createdTokens.length} launched · ${telemetry.data?.tokenTransfersCount ?? 0} transfers`}
          />
        </section>
      )}

      {/* Claimable Accrued Hook Fees Panel (ETH & wNVDAx) */}
      {isConnected && address && v4 && (
        <section className="card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-fg">Claimable Hook Fees</h2>
                {hasAnyClaimable && (
                  <span className="rounded-full bg-ink-500/12 px-2 py-0.5 text-[11px] font-bold text-ink-600 dark:bg-ink-400/18 dark:text-ink-200">
                    Ready to claim
                  </span>
                )}
              </div>
              <p className="text-xs text-fg-muted">
                Accrued creator (80%) &amp; platform (20%) swap taxes held in <span className="font-mono">InktusTaxHook</span>.
              </p>
            </div>
            <a
              href={explorerAddress(chainId, v4.taxHook)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-xs text-ink-600 hover:underline dark:text-ink-300"
            >
              Hook {shortAddress(v4.taxHook, 4)} ↗
            </a>
          </div>

          <div className="mt-3.5 grid gap-3 sm:grid-cols-2">
            {claimableFees.map(({ quote, amount }) => {
              const isClaimingThis = claimingCurrency?.toLowerCase() === quote.address.toLowerCase();
              return (
                <div
                  key={quote.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-line bg-panel-2/70 px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <PairLogo logo={quote.logo} symbol={quote.symbol} padded={quote.logoPadded} size={34} />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">
                        {quote.symbol} Fees
                      </div>
                      <div className="font-mono text-sm sm:text-base font-bold text-fg">
                        {formatQuoteUnits(amount, quote.decimals, 6)} {quote.symbol}
                      </div>
                      {amount > 0n && (quote.isNative || isStableQuoteSymbol(quote.symbol)) && (
                        <div className="font-mono text-xs text-fg-subtle">
                          {quote.isNative ? formatUsd(amount, ethUsd) : formatUsd(amount, 1, quote.decimals)}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={amount === 0n || claimingCurrency !== null}
                    onClick={() => handleClaimHookFee(quote.address, quote.symbol)}
                    className="btn-primary shrink-0 px-3.5 py-2 text-xs sm:text-sm"
                  >
                    {isClaimingThis ? "Claiming…" : `Claim ${quote.symbol}`}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Clean Underline Tab Bar */}
      <section className="border-b border-line">
        <div role="tablist" aria-label="Portfolio sections" className="no-scrollbar -mb-px flex items-center gap-6 overflow-x-auto">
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
      {!isConnected || !address ? (
        <div className="mx-auto max-w-xl py-8">
          <div className="ink-fluid-shell">
            <div className="flex flex-col items-center gap-4 rounded-[22px] bg-panel px-6 py-12 text-center">
              <InktusLogo size={52} />
              <div className="space-y-1.5">
                <h2 className="text-xl font-extrabold text-fg">
                  {activeTab === "activity"
                    ? "Connect wallet to view your activity"
                    : "Connect your wallet"}
                </h2>
                <p className="max-w-md text-sm text-fg-muted">
                  {activeTab === "activity"
                    ? "Connect your wallet to see your own on-chain swaps, token activity, and fee claims on Ink Mainnet."
                    : "Connect your wallet to view your real-time ETH & token balances, Uniswap v4 holdings, claimable hook fees, and transaction history."}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button type="button" onClick={openConnectModal} className="btn-primary px-6 py-2.5">
                  Connect Wallet
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : activeTab === "activity" ? (
        <ActivityFeed
          tokens={tokens}
          trades={tradeList}
          taxDecreases={tradesData?.taxDecreases}
          feeClaims={tradesData?.feeClaims}
          v4={v4}
          chainId={chainId}
          ethUsd={ethUsd}
          walletAddress={address}
          lockedWallet={address}
          loading={tokensLoading || (tradesLoading && tradeList.length === 0)}
        />
      ) : activeTab === "transactions" ? (
        telemetry.isLoading ? (
          <div className="card h-56 animate-pulse" />
        ) : !telemetry.data || telemetry.data.recentTxs.length === 0 ? (
          <div className="card flex flex-col items-center gap-2 px-6 py-14 text-center">
            <div className="font-semibold text-fg">No on-chain transactions found</div>
            <p className="max-w-sm text-sm text-fg-muted">
              Transactions sent from or to your wallet on {chainName} will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-panel-2/75 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                  <tr>
                    <th className="px-4 py-3">Method</th>
                    <th className="px-4 py-3">Value</th>
                    <th className="hidden px-4 py-3 sm:table-cell">To / Contract</th>
                    <th className="hidden px-4 py-3 md:table-cell">Gas Fee</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Time</th>
                    <th className="px-4 py-3 text-right">Tx</th>
                  </tr>
                </thead>
                <tbody>
                  {telemetry.data.recentTxs.map((tx) => {
                    const valWei = BigInt(tx.valueWei || "0");
                    const feeWei = BigInt(tx.feeWei || "0");
                    const isOutgoing = tx.from.toLowerCase() === address.toLowerCase();
                    const methodLower = tx.method.toLowerCase();
                    const badgeCls =
                      methodLower.includes("swap") || methodLower === "buy"
                        ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                        : methodLower === "sell"
                          ? "bg-rose-500/12 text-rose-600 dark:text-rose-400 border border-rose-500/20"
                          : methodLower.includes("launch") || methodLower.includes("claim") || methodLower === "deploy"
                            ? "bg-ink-500/12 text-ink-600 dark:text-ink-300 border border-ink-500/25"
                            : "bg-panel-2 text-fg-muted border border-line";

                    return (
                      <tr key={tx.hash} className="border-t border-line/70 transition hover:bg-panel-2/50">
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeCls}`}>
                            {tx.method}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono">
                          <div className="text-xs sm:text-sm font-semibold text-fg">
                            {valWei > 0n ? `${isOutgoing ? "-" : "+"}${formatEthAmount(valWei, 4)} ETH` : "0 ETH"}
                          </div>
                          {valWei > 0n && <div className="text-xs text-fg-subtle">{formatUsd(valWei, ethUsd)}</div>}
                        </td>
                        <td className="hidden px-4 py-3 font-mono text-xs sm:table-cell">
                          {tx.to ? (
                            <a
                              href={explorerAddress(chainId, tx.to)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-fg-muted hover:text-ink-600 dark:hover:text-ink-300"
                            >
                              {labelKnownContract(tx.to)}
                            </a>
                          ) : (
                            <span className="text-fg-subtle">Contract Deploy</span>
                          )}
                        </td>
                        <td className="hidden px-4 py-3 font-mono text-xs text-fg-subtle md:table-cell">
                          {formatEthAmount(feeWei, 6)} ETH
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-semibold ${
                              tx.status === "ok"
                                ? "text-emerald-600 dark:text-emerald-400"
                                : tx.status === "error"
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-amber-600 dark:text-amber-400"
                            }`}
                          >
                            {tx.status === "ok" ? "Success" : tx.status === "error" ? "Failed" : "Pending"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-xs text-fg-muted whitespace-nowrap">
                          {timeAgo(tx.timestamp)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <a
                            href={explorerTx(chainId, tx.hash)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel-2 px-2.5 py-1 text-xs font-medium text-fg-muted transition hover:border-ink-500/60 hover:text-fg"
                          >
                            Tx ↗
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : activeTab === "holdings" ? (
        tokensLoading || balancesLoading ? (
          <div className="card h-48 animate-pulse" />
        ) : holdings.length === 0 && otherTokens.length === 0 ? (
          <div className="card flex flex-col items-center gap-2 px-6 py-14 text-center">
            <div className="font-semibold text-fg">No token holdings right now</div>
            <p className="max-w-sm text-sm text-fg-muted">
              You hold <b className="font-mono text-fg">{formatEthAmount(walletEthWei, 4)} ETH</b> on {chainName}. Explore
              live Uniswap v4 pools to trade, or check your Transactions / Activity tabs.
            </p>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <Link href="/" className="btn-primary">
                Explore Tokens
              </Link>
              <button type="button" onClick={() => selectTab("transactions")} className="btn-ghost">
                View Transactions ({totalTxCount})
              </button>
            </div>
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
                        <th className="px-4 py-3">Total Value</th>
                        <th className="px-4 py-3">PnL</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {holdings.map((h) => {
                        const meta = decodeMetadata(h.info.metadataURI) ?? {};
                        const isUp = h.pnlWei >= 0n;
                        return (
                          <tr key={h.info.token} className="border-t border-line/70 transition hover:bg-panel-2/50">
                            <td className="px-4 py-3.5">
                              <Link href={`/token/${h.info.token}`} className="flex items-center gap-3">
                                <TokenAvatar image={meta.image} symbol={h.info.symbol} size={40} />
                                <div>
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-bold text-fg">{h.info.name}</span>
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
                                {formatQuoteUnits(h.valueWei, h.info.quoteDecimals, 4)} {h.info.quoteSymbol}
                              </div>
                              {h.info.quoteIsNative ? (
                                <div className="font-mono text-xs text-fg-subtle">{formatUsd(h.valueWei, ethUsd)}</div>
                              ) : isStableQuoteSymbol(h.info.quoteSymbol) ? (
                                <div className="font-mono text-xs text-fg-subtle">
                                  {formatUsd(h.valueWei, 1, h.info.quoteDecimals)}
                                </div>
                              ) : null}
                            </td>
                            <td className="px-4 py-3.5">
                              {h.pnlPct !== null ? (
                                <span
                                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-mono text-xs font-bold ${
                                    isUp
                                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                      : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                                  }`}
                                >
                                  {isUp ? "+" : ""}
                                  {h.pnlPct.toFixed(1)}%
                                </span>
                              ) : (
                                <span className="font-mono text-xs text-fg-subtle">—</span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setQuickBuyToken(h.info)}
                                  className="btn bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-600 hover:bg-emerald-500/25 dark:text-emerald-400"
                                >
                                  Buy
                                </button>
                                <Link
                                  href={`/token/${h.info.token}?side=sell`}
                                  className="btn bg-rose-500/15 px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-500/25 dark:text-rose-400"
                                >
                                  Sell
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

            {/* Other ERC-20 tokens held in the wallet (including wNVDAx) */}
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
      ) : createdTokens.length === 0 ? (
        <div className="card flex flex-col items-center gap-2 px-6 py-14 text-center">
          <div className="font-semibold text-fg">No created pools found for this wallet</div>
          <p className="max-w-sm text-sm text-fg-muted">
            Trade perpetuals, spot pairs, and live Ink DEX tokens directly inside the Inktus terminal.
          </p>
          <Link href="/perp" className="btn-primary mt-2">
            Open Perp Terminal
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {createdTokens.map((t) => {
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
                      <div className="truncate font-bold text-fg">{t.name}</div>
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
      )}

      {quickBuyToken && v4 && (
        <QuickBuyModal
          info={quickBuyToken}
          v4={v4}
          chainId={chainId}
          onClose={() => setQuickBuyToken(null)}
          onSuccess={() => {
            void refreshAll();
          }}
        />
      )}
    </div>
  );
}

export default function PortfolioPage() {
  return (
    <Suspense fallback={<div className="card h-64 animate-pulse" />}>
      <PortfolioContent />
    </Suspense>
  );
}

function MetricCard({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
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
