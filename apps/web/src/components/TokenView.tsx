"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { getAddress, isAddress, type Address } from "viem";
import { useAccount, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import { BRAND } from "@/config/brand";
import { isUnofficialToken } from "@/config/tokenBadges";
import { getPairLogoMeta } from "@/contracts/v4Config";
import { inktusTaxHookAbi } from "@/contracts/v4/InktusTaxHookAbi";
import { useActiveChain } from "@/hooks/useActiveChain";
import { useTokenLaunchTx, useV4Token } from "@/hooks/useTokens";
import { useTradeLogs } from "@/hooks/useTradeLogs";
import { useWatchlist } from "@/hooks/useWatchlist";
import { useEthPrice } from "@/hooks/useEthPrice";
import { useTxToast } from "@/hooks/useTxToast";
import { decodeMetadata } from "@/lib/metadata";
import { DEFAULT_CHAIN_ID, explorerAddress, explorerTx, getChain } from "@/lib/chains";
import {
  formatEthAmount,
  formatPrice,
  formatQuoteHeadline,
  formatQuoteUnits,
  formatTaxBps,
  formatUsd,
  shortAddress,
  timeAgo,
} from "@/lib/format";
import { isStableQuoteSymbol } from "@/lib/v4";
import { PairLogo } from "./PairLogo";
import { PriceChart } from "./PriceChart";
import { SwapPanel } from "./SwapPanel";
import { TokenAvatar } from "./TokenAvatar";
import { TokenStatusBadge } from "./TokenStatusBadge";
import { TradesTable } from "./TradesTable";
import { WatchlistStarButton } from "./WatchlistStar";

export function TokenView({ address }: { address: string }) {
  if (!isAddress(address)) {
    return <Notice title="Invalid token address" body={address} />;
  }
  return <TokenViewInner token={getAddress(address)} />;
}

function TokenViewInner({ token }: { token: Address }) {
  const searchParams = useSearchParams();
  const initialSide = searchParams.get("side") === "sell" ? "sell" : "buy";

  const { address: walletAddress, chainId: walletChainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { chainId, v4 } = useActiveChain();
  const { isWatched, toggleWatchlist } = useWatchlist();
  const ethUsd = useEthPrice();
  const runTx = useTxToast(chainId);

  const tokenQuery = useV4Token(token);
  const data = tokenQuery.data;
  const launchTxQuery = useTokenLaunchTx(token, data?.launchedAt);
  const creationTxHash = data?.launchTxHash ?? launchTxQuery.data ?? undefined;

  const singleTokenArr = useMemo(() => (data ? [data] : []), [data]);

  const trades = useTradeLogs({
    chainId,
    v4: data ? v4 : undefined,
    tokens: singleTokenArr,
    poolId: data?.poolId,
    sinceTimestamp: data?.launchedAt,
    refetchInterval: 2_000,
  });
  const tradeList = useMemo(() => trades.data?.trades ?? [], [trades.data]);

  const { refetch } = tokenQuery;
  useEffect(() => {
    if (tradeList.length) void refetch();
  }, [tradeList.length, refetch]);

  // Read InktusTaxHook platformFeeRecipient & accrued claimable fees for connected wallet
  const { data: platformFeeRecipient } = useReadContract({
    address: v4?.taxHook,
    abi: inktusTaxHookAbi,
    functionName: "platformFeeRecipient",
    chainId,
    query: { enabled: !!v4 },
  });

  const isTaxRecipient =
    !!walletAddress && !!data && walletAddress.toLowerCase() === data.taxRecipient.toLowerCase();
  const isPlatformRecipient =
    !!walletAddress &&
    !!platformFeeRecipient &&
    walletAddress.toLowerCase() === platformFeeRecipient.toLowerCase();
  const canManageOrClaim = isTaxRecipient || isPlatformRecipient;

  const { data: accruedFeesWei, refetch: refetchAccrued } = useReadContract({
    address: v4?.taxHook,
    abi: inktusTaxHookAbi,
    functionName: "accruedFees",
    args: walletAddress && data ? [walletAddress, data.quoteCurrency] : undefined,
    chainId,
    query: { enabled: !!v4 && !!data && canManageOrClaim, refetchInterval: 4_000 },
  });

  const [claiming, setClaiming] = useState(false);
  const [decreasing, setDecreasing] = useState(false);
  const [newTaxBps, setNewTaxBps] = useState<number>(0);

  useEffect(() => {
    if (data && data.taxBps > 0) {
      setNewTaxBps((cur) => (cur >= data.taxBps ? Math.max(0, data.taxBps - 100) : cur));
    }
  }, [data]);

  const meta = useMemo(() => decodeMetadata(data?.metadataURI) ?? {}, [data?.metadataURI]);

  const stats24h = useMemo(() => {
    const cutoff = Date.now() / 1000 - 86_400;
    let vol = 0n;
    let first: bigint | undefined;
    for (const t of tradeList) {
      if (t.timestamp < cutoff) continue;
      vol += t.quoteAmount;
      first ??= t.price;
    }
    return { vol, first };
  }, [tradeList]);

  if (!v4) {
    return (
      <Notice
        title="Uniswap v4 not configured"
        body={`Switch your wallet to ${getChain(DEFAULT_CHAIN_ID).name} to view live Inktus v4 pools.`}
      />
    );
  }
  if (tokenQuery.isLoading) return <div className="card h-96 animate-pulse" />;
  if (tokenQuery.error || !data) {
    return <Notice title="Token not found" body={`${token} is not a token launched on Inktus v4 on this network.`} />;
  }

  const change =
    stats24h.first && stats24h.first > 0n
      ? Number(((data.price - stats24h.first) * 10_000n) / stats24h.first) / 100
      : undefined;
  const watched = isWatched(token);

  const handleShareX = () => {
    const url = typeof window !== "undefined" ? window.location.href : "";
    const taxNote = data.taxBps > 0 ? ` (${formatTaxBps(data.taxBps)} creator tax)` : " (0% creator tax)";
    const text = `Trade ${data.name} ($${data.symbol} / ${data.quoteSymbol}) directly on Uniswap v4 via ${BRAND.name}${taxNote}!`;
    const shareUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
    window.open(shareUrl, "_blank", "noopener,noreferrer");
  };

  const handleClaimFees = async () => {
    if (!v4 || !walletAddress || !accruedFeesWei || accruedFeesWei === 0n) return;
    setClaiming(true);
    try {
      if (walletChainId !== chainId) await switchChainAsync({ chainId });
      const receipt = await runTx(`Claim ${data.quoteSymbol} fees`, () =>
        writeContractAsync({
          address: v4.taxHook,
          abi: inktusTaxHookAbi,
          functionName: "claimFees",
          args: [data.quoteCurrency],
          chainId,
        }),
      );
      if (receipt?.status === "success") {
        void refetchAccrued();
        void trades.refetch();
      }
    } catch {
      /* toast / reject */
    } finally {
      setClaiming(false);
    }
  };

  const handleDecreaseTax = async () => {
    if (!v4 || !isTaxRecipient || newTaxBps >= data.taxBps || newTaxBps < 0) return;
    setDecreasing(true);
    try {
      if (walletChainId !== chainId) await switchChainAsync({ chainId });
      const receipt = await runTx(`Lower tax to ${formatTaxBps(newTaxBps)}`, () =>
        writeContractAsync({
          address: v4.taxHook,
          abi: inktusTaxHookAbi,
          functionName: "decreaseTax",
          args: [data.poolId, newTaxBps],
          chainId,
        }),
      );
      if (receipt?.status === "success") {
        void tokenQuery.refetch();
        void trades.refetch();
      }
    } catch {
      /* toast / reject */
    } finally {
      setDecreasing(false);
    }
  };

  const decreasePresets = [0, 50, 100, 200, 300].filter((b) => b < data.taxBps);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/" className="text-sm font-medium text-fg-muted hover:text-fg">
          ← Back to explore
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <CopyCAButton value={token} />
          <button type="button" onClick={handleShareX} className="chip h-9">
            <XIcon /> Share on X
          </button>
        </div>
      </div>

      {/* Token Header */}
      <div className="card flex flex-col gap-5 p-5 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-4">
          <TokenAvatar image={meta.image} symbol={data.symbol} size={72} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl sm:text-3xl font-extrabold text-fg">{data.name}</h1>
              <TokenStatusBadge address={token} size="md" />
              <span className="text-lg sm:text-xl font-bold text-ink-600 dark:text-ink-300">${data.symbol}</span>
              <WatchlistStarButton
                size="sm"
                watched={watched}
                onToggle={() => toggleWatchlist(token, { label: `$${data.symbol}` })}
              />
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 py-0.5 pl-1.5 pr-2.5 font-mono text-xs font-bold text-fg">
                <PairLogo
                  logo={getPairLogoMeta(data.quoteSymbol).logo}
                  symbol={data.quoteSymbol}
                  padded={getPairLogoMeta(data.quoteSymbol).padded}
                  size={16}
                />
                {data.quoteSymbol} Pair
              </span>
              {data.taxBps > 0 ? (
                <span className="rounded-full border border-ink-500/30 bg-ink-500/12 px-2.5 py-0.5 text-xs font-bold text-ink-600 dark:bg-ink-400/18 dark:text-ink-200">
                  Tax {formatTaxBps(data.taxBps)}
                </span>
              ) : (
                <span className="rounded-full border border-line bg-panel-2 px-2.5 py-0.5 text-xs font-semibold text-fg-muted">
                  0% Tax
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-fg-muted">
              <span className="font-mono text-fg-subtle">{shortAddress(token, 6)}</span>
              <a
                href={explorerAddress(chainId, token)}
                target="_blank"
                rel="noreferrer"
                className="font-medium hover:text-fg"
              >
                Explorer ↗
              </a>
              <span>
                Creator{" "}
                <Link
                  href={`/profile/${data.creator}`}
                  className="font-mono font-semibold text-ink-600 hover:underline dark:text-ink-300"
                >
                  {shortAddress(data.creator)}
                </Link>
              </span>
              <span>Launched {timeAgo(data.launchedAt)}</span>
              {meta.website && <Social href={meta.website} label="Website" />}
              {meta.twitter && <Social href={meta.twitter} label="X" />}
              {meta.telegram && <Social href={meta.telegram} label="Telegram" />}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Stat
            label="Price"
            value={`${formatPrice(data.price)} ${data.quoteSymbol}`}
            sub={change !== undefined ? `${change >= 0 ? "+" : ""}${change.toFixed(2)}% 24h` : undefined}
            tone={change === undefined ? undefined : change >= 0 ? "up" : "down"}
          />
          <Stat
            label="Market cap"
            value={formatQuoteHeadline(data.marketCap, data.quoteIsNative, data.quoteSymbol, ethUsd)}
            sub={data.quoteIsNative ? `${formatEthAmount(data.marketCap, 2)} ETH` : "1B FDV"}
          />
          <Stat
            label="24h volume"
            value={`${formatQuoteUnits(stats24h.vol, data.quoteDecimals, 3)} ${data.quoteSymbol}`}
            sub={
              data.quoteIsNative
                ? formatUsd(stats24h.vol, ethUsd)
                : isStableQuoteSymbol(data.quoteSymbol)
                  ? formatUsd(stats24h.vol, 1, data.quoteDecimals)
                  : undefined
            }
          />
          <Stat label="Swaps" value={tradeList.length.toString()} />
        </div>
      </div>

      {isUnofficialToken(token) && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-amber-500/12 px-4 py-3 text-xs sm:text-sm text-amber-900 dark:border-rose-400/35 dark:bg-rose-500/12 dark:text-amber-200">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-300"
            aria-hidden="true"
          >
            <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
            <path d="M12 9v4" />
            <path d="M12 17h.01" />
          </svg>
          <span>
            <strong className="font-bold">Unofficial token:</strong> This contract address has been flagged as
            unofficial and is not affiliated with Inktus. Always verify contract addresses before trading.
          </span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-6">
          <PriceChart trades={tradeList} initialPrice={data.initialPrice} quoteSymbol={data.quoteSymbol} />
          <TradesTable
            trades={tradeList}
            chainId={chainId}
            symbol={data.symbol}
            quoteSymbol={data.quoteSymbol}
            loading={trades.isLoading}
          />
        </div>

        <div className="space-y-5">
          <SwapPanel
            info={data}
            v4={v4}
            chainId={chainId}
            initialMode={initialSide}
            onTraded={() => {
              void tokenQuery.refetch();
              void trades.refetch();
              void refetchAccrued();
            }}
          />

          {/* Creator / Platform Fee-Claim & Tax Control Panel */}
          {canManageOrClaim && (
            <div className="card space-y-4 border-ink-500/35 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-fg">Hook Fee Controls</span>
                <span className="rounded-full bg-ink-500/12 px-2.5 py-0.5 text-[11px] font-bold text-ink-600 dark:bg-ink-400/18 dark:text-ink-200">
                  {isTaxRecipient && isPlatformRecipient
                    ? "Creator + Platform"
                    : isTaxRecipient
                      ? "Tax Recipient (80%)"
                      : "Platform (20%)"}
                </span>
              </div>

              {/* Claimable Fees */}
              <div className="rounded-xl border border-line bg-panel-2 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-fg-muted">Claimable {data.quoteSymbol} fees</span>
                  <span className="font-mono font-bold text-fg">
                    {accruedFeesWei !== undefined
                      ? `${formatQuoteUnits(accruedFeesWei, data.quoteDecimals, 6)} ${data.quoteSymbol}`
                      : "…"}
                  </span>
                </div>
                {(data.quoteIsNative || isStableQuoteSymbol(data.quoteSymbol)) &&
                  accruedFeesWei !== undefined &&
                  accruedFeesWei > 0n && (
                    <div className="text-right font-mono text-[11px] text-fg-subtle">
                      ≈{" "}
                      {data.quoteIsNative
                        ? formatUsd(accruedFeesWei, ethUsd)
                        : formatUsd(accruedFeesWei, 1, data.quoteDecimals)}
                    </div>
                  )}
                <button
                  type="button"
                  onClick={handleClaimFees}
                  disabled={claiming || !accruedFeesWei || accruedFeesWei === 0n}
                  className="btn-primary w-full py-2 text-xs sm:text-sm"
                >
                  {claiming
                    ? "Claiming…"
                    : accruedFeesWei && accruedFeesWei > 0n
                      ? `Claim ${formatQuoteUnits(accruedFeesWei, data.quoteDecimals, 5)} ${data.quoteSymbol}`
                      : `No ${data.quoteSymbol} fees to claim`}
                </button>
              </div>

              {/* Decrease Tax (strictly for taxRecipient when taxBps > 0) */}
              {isTaxRecipient && data.taxBps > 0 && (
                <div className="rounded-xl border border-line bg-panel-2 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-fg">Decrease Swap Tax</span>
                    <span className="font-mono text-fg-muted">
                      Current: <b className="text-fg">{formatTaxBps(data.taxBps)}</b>
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, data.taxBps - 1)}
                    step={1}
                    value={newTaxBps}
                    onChange={(e) => setNewTaxBps(Number(e.target.value))}
                    className="w-full accent-[#7C3AED] dark:accent-[#9D4EDD] cursor-pointer"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap gap-1">
                      {decreasePresets.map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => setNewTaxBps(b)}
                          className={`chip px-2 py-0.5 text-[11px] ${newTaxBps === b ? "chip-active" : ""}`}
                        >
                          {formatTaxBps(b)}
                        </button>
                      ))}
                    </div>
                    <span className="font-mono text-xs font-bold text-ink-600 dark:text-ink-300">
                      New: {formatTaxBps(newTaxBps)}
                    </span>
                  </div>
                  <p className="text-[11px] text-fg-subtle">
                    Tax can only be lowered — never raised back up.
                  </p>
                  <button
                    type="button"
                    onClick={handleDecreaseTax}
                    disabled={decreasing || newTaxBps >= data.taxBps}
                    className="btn-ghost w-full py-2 text-xs sm:text-sm font-semibold"
                  >
                    {decreasing ? "Updating tax…" : `Lower tax to ${formatTaxBps(newTaxBps)}`}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Uniswap v4 Pool Details */}
          <div className="card space-y-2.5 p-4 text-xs sm:text-sm">
            <div className="flex items-center justify-between gap-2 pb-0.5">
              <span className="font-bold text-fg">Uniswap v4 Pool</span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-ink-500/12 px-2.5 py-0.5 text-xs font-semibold text-ink-600 dark:bg-ink-400/18 dark:text-ink-200">
                <span className="h-1.5 w-1.5 rounded-full bg-ink-500 dark:bg-ink-400" />
                LP Permanently Locked
              </span>
            </div>
            <InfoRow label="Quote Pair" value={`${data.symbol} / ${data.quoteSymbol}`} />
            <InfoRow label="Supply" value="1B fixed" />
            {data.protocolBaseFeeBps > 0 && (
              <InfoRow
                label="Protocol Fee"
                value={`${formatTaxBps(data.protocolBaseFeeBps)} (100% Inktus)`}
              />
            )}
            <InfoRow
              label={data.protocolBaseFeeBps > 0 ? "Creator Tax" : "Swap Tax"}
              value={
                data.taxBps > 0
                  ? `${formatTaxBps(data.taxBps)} (80% creator / 20% Inktus)`
                  : data.protocolBaseFeeBps > 0
                    ? "0%"
                    : "0% (Tax-free)"
              }
            />
            <InfoRow
              label="Tax Recipient"
              value={shortAddress(data.taxRecipient, 4)}
              internalHref={`/profile/${data.taxRecipient}`}
            />
            <InfoRow
              label="Hook Contract"
              value={shortAddress(v4.taxHook, 4)}
              href={explorerAddress(chainId, v4.taxHook)}
            />
            <InfoRow
              label="Factory"
              value={shortAddress(v4.factory, 4)}
              href={explorerAddress(chainId, v4.factory)}
            />
            <InfoRow
              label="Token"
              value={shortAddress(token, 4)}
              href={explorerAddress(chainId, token)}
            />
            {creationTxHash && (
              <InfoRow
                label="Creation Tx"
                value={shortAddress(creationTxHash, 4)}
                href={explorerTx(chainId, creationTxHash)}
              />
            )}
            <PoolIdRow poolId={data.poolId} />
          </div>

          {(meta.description || meta.website || meta.twitter || meta.telegram) && (
            <div className="card space-y-3 p-4">
              <div className="text-sm font-bold text-fg">About</div>
              {meta.description && (
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-fg-muted">
                  {meta.description}
                </p>
              )}
              {(meta.website || meta.twitter || meta.telegram) && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {meta.website && <AboutLink href={meta.website} label="Website" kind="website" />}
                  {meta.twitter && <AboutLink href={meta.twitter} label="X" kind="x" />}
                  {meta.telegram && <AboutLink href={meta.telegram} label="Telegram" kind="telegram" />}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function InfoRow({
  label,
  value,
  href,
  internalHref,
}: {
  label: string;
  value: string;
  href?: string;
  internalHref?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-fg-muted">{label}</span>
      {internalHref ? (
        <Link href={internalHref} className="font-mono font-semibold text-ink-600 hover:underline dark:text-ink-300">
          {value}
        </Link>
      ) : href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="font-mono font-semibold text-ink-600 hover:underline dark:text-ink-300"
        >
          {value} ↗
        </a>
      ) : (
        <span className="font-mono font-medium text-fg">{value}</span>
      )}
    </div>
  );
}

function PoolIdRow({ poolId }: { poolId: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-fg-muted">Pool ID</span>
      <div className="inline-flex items-center gap-1.5">
        <span className="font-mono font-medium text-fg" title={poolId}>
          {poolId.slice(0, 10)}…{poolId.slice(-6)}
        </span>
        <button
          type="button"
          aria-label={copied ? "Pool ID copied" : "Copy Pool ID"}
          title={copied ? "Copied!" : "Copy Pool ID"}
          onClick={() => {
            void navigator.clipboard.writeText(poolId);
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          }}
          className="grid h-6 w-6 place-items-center rounded-md border border-line bg-panel-2 text-fg-muted transition hover:border-ink-500/60 hover:text-fg cursor-pointer"
        >
          {copied ? (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-ink-600 dark:text-ink-300">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="9" width="13" height="13" rx="2" />
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
            </svg>
          )}
        </button>
      </div>
    </div>
  );
}

function normalizeExternalUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function AboutLink({ href, label, kind }: { href: string; label: string; kind: "website" | "x" | "telegram" }) {
  return (
    <a
      href={normalizeExternalUrl(href)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-panel-2 px-3 py-1.5 text-xs font-semibold text-fg transition hover:border-ink-500/60 hover:text-ink-600 dark:hover:text-ink-300"
    >
      {kind === "website" && (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M2 12h20" />
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
        </svg>
      )}
      {kind === "x" && <XIcon />}
      {kind === "telegram" && (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m22 2-7 20-4-9-9-4Z" />
          <path d="M22 2 11 13" />
        </svg>
      )}
      <span>{label}</span>
      <span className="text-fg-subtle">↗</span>
    </a>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "up" | "down" }) {
  return (
    <div className="rounded-xl border border-line/70 bg-panel-2/70 px-3.5 py-2.5">
      <div className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">{label}</div>
      <div className="truncate font-mono text-sm sm:text-base font-bold text-fg">{value}</div>
      {sub && (
        <div className={`font-mono text-xs ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-fg-muted"}`}>
          {sub}
        </div>
      )}
    </div>
  );
}

function Social({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="rounded-md border border-line bg-panel-2 px-2 py-0.5 font-medium text-fg-muted hover:border-ink-500 hover:text-fg"
    >
      {label}
    </a>
  );
}

function CopyCAButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="chip"
      onClick={() => {
        void navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      }}
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="9" y="9" width="13" height="13" rx="2" />
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
      </svg>
      {copied ? "Copied CA!" : "Copy CA"}
    </button>
  );
}

function XIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="card mx-auto max-w-lg px-6 py-16 text-center">
      <div className="text-lg font-bold text-fg">{title}</div>
      <div className="mt-2 break-all text-sm text-fg-muted">{body}</div>
      <Link href="/" className="btn-ghost mt-6">
        Back to explore
      </Link>
    </div>
  );
}
