"use client";

import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import { zeroAddress, type Address, type Hash, type Hex, type PublicClient } from "viem";
import { inktusTaxHookAbi } from "@/contracts/v4/InktusTaxHookAbi";
import { poolManagerAbi } from "@/contracts/v4/UniswapV4Abis";
import type { V4ChainConfig } from "@/contracts/v4Config";
import type { V4TokenInfo } from "@/hooks/useTokens";
import { fetchLogsChunked } from "@/lib/logs";
import type { SupportedChainId } from "@/lib/chains";
import { sqrtPriceX96ToQuotePerTokenWei } from "@/lib/v4";

export interface TradeLog {
  id: string;
  txHash: Hash;
  blockNumber: bigint;
  logIndex: number;
  poolId: Hex;
  token: Address;
  quoteCurrency: Address;
  quoteSymbol: string;
  quoteDecimals: number;
  quoteIsNative: boolean;
  trader: Address;
  isBuy: boolean;
  /** User-facing quote amount in raw quote base units (gross quote spent on Buy, net quote received on Sell). */
  quoteAmount: bigint;
  /** Back-compat alias equal to `quoteAmount` in raw quote base units. */
  ethAmount: bigint;
  tokenAmount: bigint;
  /** Hook tax paid in raw quote base units (0 if taxBps == 0). */
  taxAmount: bigint;
  /** Post-swap spot price normalized to 18-decimal quote WAD (`humanQuotePerToken * 1e18`). */
  price: bigint;
  timestamp: number;
}

export interface TaxCollectedLog {
  id: string;
  txHash: Hash;
  blockNumber: bigint;
  logIndex: number;
  poolId: Hex;
  quoteCurrency: Address;
  totalTax: bigint;
  creatorShare: bigint;
  platformShare: bigint;
  timestamp: number;
}

export interface TaxDecreasedLog {
  id: string;
  txHash: Hash;
  blockNumber: bigint;
  logIndex: number;
  poolId: Hex;
  oldTaxBps: number;
  newTaxBps: number;
  timestamp: number;
}

export interface FeesClaimedLog {
  id: string;
  txHash: Hash;
  blockNumber: bigint;
  logIndex: number;
  account: Address;
  to: Address;
  currency: Address;
  amount: bigint;
  timestamp: number;
}

interface TradeCache {
  trades: TradeLog[];
  taxEvents: TaxCollectedLog[];
  taxDecreases: TaxDecreasedLog[];
  feeClaims: FeesClaimedLog[];
  toBlock: string;
}

// Module-level caches so we never re-fetch immutable tx senders or block timestamps
const txSenderCache = new Map<string, Address>();
const blockTimestampCache = new Map<string, number>();

async function resolveBlockTimestamps(
  client: PublicClient,
  chainId: number,
  blocks: bigint[],
): Promise<Map<string, number>> {
  const unique = [...new Set(blocks.map((b) => b.toString()))];
  const missing = unique.filter((b) => !blockTimestampCache.has(`${chainId}:${b}`));

  for (let i = 0; i < missing.length; i += 8) {
    const batch = missing.slice(i, i + 8);
    await Promise.all(
      batch.map(async (bn) => {
        try {
          const blk = await client.getBlock({ blockNumber: BigInt(bn) });
          blockTimestampCache.set(`${chainId}:${bn}`, Number(blk.timestamp));
        } catch {
          blockTimestampCache.set(`${chainId}:${bn}`, Math.floor(Date.now() / 1000));
        }
      }),
    );
  }
  return blockTimestampCache;
}

async function resolveTxSenders(client: PublicClient, chainId: number, hashes: Hash[]): Promise<Map<string, Address>> {
  const unique = [...new Set(hashes.map((h) => h.toLowerCase()))];
  const missing = unique.filter((h) => !txSenderCache.has(`${chainId}:${h}`));

  for (let i = 0; i < missing.length; i += 8) {
    const batch = missing.slice(i, i + 8);
    await Promise.all(
      batch.map(async (h) => {
        try {
          const tx = await client.getTransaction({ hash: h as Hash });
          txSenderCache.set(`${chainId}:${h}`, tx.from);
        } catch {
          txSenderCache.set(`${chainId}:${h}`, zeroAddress);
        }
      }),
    );
  }
  return txSenderCache;
}

interface Options {
  chainId: SupportedChainId;
  v4?: V4ChainConfig;
  /** Known Inktus v4 pools to index swaps for. */
  tokens?: readonly V4TokenInfo[];
  /** Optional single poolId filter (e.g. Token detail page). */
  poolId?: Hex;
  /** Scan only last N seconds (approx blocks on Ink's 1s block time). */
  lookbackSeconds?: number;
  /** Pool launch timestamp; used to skip scanning blocks before pool existed. */
  sinceTimestamp?: number;
  refetchInterval?: number;
}

/**
 * Incrementally indexes Uniswap v4 `PoolManager.Swap` events for Inktus pools plus
 * `InktusTaxHook` events (`TaxCollected`, `TaxDecreased`, `FeesClaimed`).
 */
export function useTradeLogs({
  chainId,
  v4,
  tokens = [],
  poolId,
  lookbackSeconds,
  sinceTimestamp,
  refetchInterval = 3_000,
}: Options) {
  const client = usePublicClient({ chainId });
  const queryClient = useQueryClient();

  const poolKeySignature = useMemo(() => {
    if (poolId) return poolId.toLowerCase();
    return tokens
      .map((t) => t.poolId.toLowerCase())
      .sort()
      .join(",");
  }, [poolId, tokens]);

  const queryKey = [
    "v4-trades",
    chainId,
    v4?.poolManager ?? "",
    v4?.taxHook ?? "",
    poolKeySignature,
    lookbackSeconds ?? 0,
    sinceTimestamp ?? 0,
  ];

  const hasTargets = !!poolId || tokens.length > 0;

  return useQuery<TradeCache>({
    queryKey,
    enabled: !!client && !!v4 && hasTargets,
    refetchInterval,
    structuralSharing: false,
    queryFn: async (): Promise<TradeCache> => {
      if (!client || !v4 || !hasTargets) {
        return { trades: [], taxEvents: [], taxDecreases: [], feeClaims: [], toBlock: "0" };
      }

      const prev = queryClient.getQueryData<TradeCache>(queryKey);
      const latest = await client.getBlockNumber();

      let from: bigint;
      if (prev && BigInt(prev.toBlock) > 0n) {
        from = BigInt(prev.toBlock) + 1n;
      } else {
        from = v4.deployBlock;
        // Cap initial scan window to <= 20,000 blocks (~5.5h on Ink 1s blocks) so chunked eth_getLogs stays fast
        const maxInitialWindow = latest > 20_000n ? latest - 20_000n : 0n;
        if (maxInitialWindow > from) from = maxInitialWindow;

        const now = Math.floor(Date.now() / 1000);
        const seconds = lookbackSeconds ?? (sinceTimestamp ? now - sinceTimestamp + 600 : undefined);
        if (seconds !== undefined) {
          const est = latest - BigInt(Math.max(0, seconds));
          if (est > from) from = est;
        }
      }

      if (from > latest) {
        return prev ?? { trades: [], taxEvents: [], taxDecreases: [], feeClaims: [], toBlock: latest.toString() };
      }

      const tokenByPool = new Map<string, V4TokenInfo>();
      for (const t of tokens) tokenByPool.set(t.poolId.toLowerCase(), t);

      const targetPoolIds: Hex[] = poolId ? [poolId] : tokens.map((t) => t.poolId);

      // Fetch PoolManager.Swap logs scoped strictly to Inktus poolIds (chunked in batches of 40 poolIds)
      const fetchSwaps = async () => {
        const allSwaps = [];
        for (let i = 0; i < targetPoolIds.length; i += 40) {
          const idBatch = targetPoolIds.slice(i, i + 40);
          const batchLogs = await fetchLogsChunked(
            (fromBlock, toBlock) =>
              client.getContractEvents({
                address: v4.poolManager,
                abi: poolManagerAbi,
                eventName: "Swap",
                args: { id: idBatch.length === 1 ? idBatch[0] : idBatch },
                fromBlock,
                toBlock,
              }),
            from,
            latest,
          );
          allSwaps.push(...batchLogs);
        }
        return allSwaps;
      };

      const [swapLogs, taxLogs, decLogs, claimLogs] = await Promise.all([
        fetchSwaps(),
        fetchLogsChunked(
          (fromBlock, toBlock) =>
            client.getContractEvents({
              address: v4.taxHook,
              abi: inktusTaxHookAbi,
              eventName: "TaxCollected",
              args: poolId ? { poolId } : undefined,
              fromBlock,
              toBlock,
            }),
          from,
          latest,
        ),
        fetchLogsChunked(
          (fromBlock, toBlock) =>
            client.getContractEvents({
              address: v4.taxHook,
              abi: inktusTaxHookAbi,
              eventName: "TaxDecreased",
              args: poolId ? { poolId } : undefined,
              fromBlock,
              toBlock,
            }),
          from,
          latest,
        ),
        fetchLogsChunked(
          (fromBlock, toBlock) =>
            client.getContractEvents({
              address: v4.taxHook,
              abi: inktusTaxHookAbi,
              eventName: "FeesClaimed",
              fromBlock,
              toBlock,
            }),
          from,
          latest,
        ),
      ]);

      const allBlocks: bigint[] = [
        ...swapLogs.map((l) => l.blockNumber),
        ...taxLogs.map((l) => l.blockNumber),
        ...decLogs.map((l) => l.blockNumber),
        ...claimLogs.map((l) => l.blockNumber),
      ];
      const swapTxHashes: Hash[] = swapLogs.map((l) => l.transactionHash);

      await Promise.all([
        resolveBlockTimestamps(client, chainId, allBlocks),
        resolveTxSenders(client, chainId, swapTxHashes),
      ]);

      // Group TaxCollected logs by `${txHash}:${poolId}` to pair with Swap logs cleanly
      const taxQueueByKey = new Map<string, bigint[]>();
      const sortedTaxLogs = [...taxLogs].sort((a, b) =>
        a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : Number(a.blockNumber - b.blockNumber),
      );
      for (const tl of sortedTaxLogs) {
        const key = `${tl.transactionHash.toLowerCase()}:${(tl.args.poolId ?? "").toLowerCase()}`;
        const arr = taxQueueByKey.get(key) ?? [];
        arr.push(tl.args.totalTax ?? 0n);
        taxQueueByKey.set(key, arr);
      }

      const sortedSwaps = [...swapLogs].sort((a, b) =>
        a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : Number(a.blockNumber - b.blockNumber),
      );

      const freshTrades: TradeLog[] = [];
      for (const l of sortedSwaps) {
        const pid = l.args.id!;
        const info = tokenByPool.get(pid.toLowerCase());
        if (!info) continue;

        const amount0 = l.args.amount0 ?? 0n;
        const amount1 = l.args.amount1 ?? 0n;
        const sqrtPriceX96 = l.args.sqrtPriceX96 ?? 0n;

        const quoteDelta = info.tokenIsCurrency0 ? amount1 : amount0;
        const tokenDelta = info.tokenIsCurrency0 ? amount0 : amount1;
        const isBuy = quoteDelta < 0n;
        const rawQuote = quoteDelta < 0n ? -quoteDelta : quoteDelta;
        const tokenAmount = tokenDelta < 0n ? -tokenDelta : tokenDelta;

        const taxKey = `${l.transactionHash.toLowerCase()}:${pid.toLowerCase()}`;
        const taxQueue = taxQueueByKey.get(taxKey);
        const taxAmount = taxQueue && taxQueue.length > 0 ? taxQueue.shift()! : 0n;

        // On Buy: beforeSwap takes tax before pool swap => user paid rawQuote + taxAmount.
        // On Sell: afterSwap takes tax from pool quote output => user received rawQuote - taxAmount.
        const quoteAmount = isBuy
          ? rawQuote + taxAmount
          : rawQuote > taxAmount
            ? rawQuote - taxAmount
            : rawQuote;

        const price = sqrtPriceX96ToQuotePerTokenWei(sqrtPriceX96, info.tokenIsCurrency0, info.quoteDecimals);
        const trader =
          txSenderCache.get(`${chainId}:${l.transactionHash.toLowerCase()}`) ?? l.args.sender ?? zeroAddress;
        const timestamp =
          blockTimestampCache.get(`${chainId}:${l.blockNumber.toString()}`) ?? Math.floor(Date.now() / 1000);

        freshTrades.push({
          id: `${l.transactionHash}-${l.logIndex}`,
          txHash: l.transactionHash,
          blockNumber: l.blockNumber,
          logIndex: l.logIndex,
          poolId: pid,
          token: info.token,
          quoteCurrency: info.quoteCurrency,
          quoteSymbol: info.quoteSymbol,
          quoteDecimals: info.quoteDecimals,
          quoteIsNative: info.quoteIsNative,
          trader,
          isBuy,
          quoteAmount,
          ethAmount: quoteAmount,
          tokenAmount,
          taxAmount,
          price,
          timestamp,
        });
      }

      const freshTaxEvents: TaxCollectedLog[] = sortedTaxLogs.map((l) => ({
        id: `tax-${l.transactionHash}-${l.logIndex}`,
        txHash: l.transactionHash,
        blockNumber: l.blockNumber,
        logIndex: l.logIndex,
        poolId: l.args.poolId!,
        quoteCurrency: l.args.quoteCurrency!,
        totalTax: l.args.totalTax ?? 0n,
        creatorShare: l.args.creatorShare ?? 0n,
        platformShare: l.args.platformShare ?? 0n,
        timestamp: blockTimestampCache.get(`${chainId}:${l.blockNumber.toString()}`) ?? Math.floor(Date.now() / 1000),
      }));

      const freshDecs: TaxDecreasedLog[] = decLogs.map((l) => ({
        id: `dec-${l.transactionHash}-${l.logIndex}`,
        txHash: l.transactionHash,
        blockNumber: l.blockNumber,
        logIndex: l.logIndex,
        poolId: l.args.poolId!,
        oldTaxBps: Number(l.args.oldTaxBps ?? 0),
        newTaxBps: Number(l.args.newTaxBps ?? 0),
        timestamp: blockTimestampCache.get(`${chainId}:${l.blockNumber.toString()}`) ?? Math.floor(Date.now() / 1000),
      }));

      const freshClaims: FeesClaimedLog[] = claimLogs.map((l) => ({
        id: `claim-${l.transactionHash}-${l.logIndex}`,
        txHash: l.transactionHash,
        blockNumber: l.blockNumber,
        logIndex: l.logIndex,
        account: l.args.account!,
        to: l.args.to!,
        currency: l.args.currency!,
        amount: l.args.amount ?? 0n,
        timestamp: blockTimestampCache.get(`${chainId}:${l.blockNumber.toString()}`) ?? Math.floor(Date.now() / 1000),
      }));

      const mergeUnique = <T extends { id: string; blockNumber: bigint; logIndex: number }>(
        existing: T[] | undefined,
        added: T[],
      ) => {
        const seen = new Set(existing?.map((x) => x.id));
        const merged = [...(existing ?? []), ...added.filter((x) => !seen.has(x.id))];
        merged.sort((a, b) =>
          a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : Number(a.blockNumber - b.blockNumber),
        );
        return merged;
      };

      let trades = mergeUnique(prev?.trades, freshTrades);
      const taxEvents = mergeUnique(prev?.taxEvents, freshTaxEvents);
      const taxDecreases = mergeUnique(prev?.taxDecreases, freshDecs);
      const feeClaims = mergeUnique(prev?.feeClaims, freshClaims);

      if (lookbackSeconds) {
        const cutoff = Date.now() / 1000 - lookbackSeconds;
        trades = trades.filter((t) => t.timestamp >= cutoff);
      }

      return { trades, taxEvents, taxDecreases, feeClaims, toBlock: latest.toString() };
    },
  });
}
