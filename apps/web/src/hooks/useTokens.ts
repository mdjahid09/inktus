"use client";

import { useQuery } from "@tanstack/react-query";
import { usePublicClient, useWatchContractEvent } from "wagmi";
import { zeroAddress, type Address, type Hash, type Hex } from "viem";
import { inktusFactoryAbi } from "@/contracts/v4/InktusFactoryAbi";
import { inktusTaxHookAbi } from "@/contracts/v4/InktusTaxHookAbi";
import { inktusTokenAbi } from "@/contracts/v4/InktusTokenAbi";
import { stateViewAbi } from "@/contracts/v4/UniswapV4Abis";
import { findQuoteCurrency } from "@/contracts/v4Config";
import {
  computeMarketCapQuoteWei,
  computePoolId,
  sqrtPriceX96ToQuotePerTokenWei,
  type V4PoolKey,
} from "@/lib/v4";
import { useActiveChain } from "./useActiveChain";

export interface V4TokenInfo {
  token: Address;
  poolId: Hex;
  poolKey: V4PoolKey;
  tokenIsCurrency0: boolean;
  quoteCurrency: Address;
  quoteSymbol: string;
  quoteDecimals: number;
  quoteIsNative: boolean;
  name: string;
  symbol: string;
  metadataURI: string;
  creator: Address;
  /** Optional creator swap tax in bps (`0..500`, split 80% creator / 20% Inktus). */
  taxBps: number;
  /** Mandatory protocol base swap fee in bps (`0..100`, 100% Inktus; 0 on legacy v1 hooks). */
  protocolBaseFeeBps: number;
  /** Combined total swap fee in bps (`protocolBaseFeeBps + taxBps`). */
  totalFeeBps: number;
  taxRecipient: Address;
  tickLower: number;
  tickUpper: number;
  launchedAt: number;
  launchTxHash?: Hash;
  initialLiquidity: bigint;
  liquidity: bigint;
  sqrtPriceX96: bigint;
  tick: number;
  /** Spot price normalized to 18-decimal quote WAD (`humanQuotePerToken * 1e18`). */
  price: bigint;
  /** Fully diluted market cap normalized to 18-decimal quote WAD (`price * 1B`). */
  marketCap: bigint;
  /** Canonical starting price in human quote units per token (from initial tick, decimal-adjusted). */
  initialPrice: number;
}

export type TokenInfo = V4TokenInfo;

interface LaunchedPoolTuple {
  token: Address;
  creator: Address;
  poolKey: V4PoolKey;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  launchedAt: bigint;
}

/**
 * Loads all launched v4 tokens directly from `InktusFactory.allTokens` via multicall
 * (avoiding Ink Sepolia's 1,000-block `eth_getLogs` cap) and hydrates live Uniswap v4
 * pool state (`StateView`) + live hook tax config (`InktusTaxHook`).
 */
export function useTokens() {
  const { chainId, v4 } = useActiveChain();
  const client = usePublicClient({ chainId });

  const query = useQuery<V4TokenInfo[]>({
    queryKey: ["v4-tokens", chainId, v4?.factory ?? ""],
    enabled: !!client && !!v4,
    refetchInterval: 6_000,
    structuralSharing: false,
    queryFn: async () => {
      if (!client || !v4) return [];

      const countBig = (await client.readContract({
        address: v4.factory,
        abi: inktusFactoryAbi,
        functionName: "allTokensLength",
      })) as bigint;

      const count = Number(countBig);
      if (count === 0) return [];

      // Fetch up to latest 200 tokens (newest first)
      const start = Math.max(0, count - 200);
      const indices: bigint[] = [];
      for (let i = count - 1; i >= start; i--) indices.push(BigInt(i));

      const addrResults = await client.multicall({
        allowFailure: true,
        contracts: indices.map((idx) => ({
          address: v4.factory,
          abi: inktusFactoryAbi,
          functionName: "allTokens" as const,
          args: [idx] as const,
        })),
      });

      const tokenAddrs = addrResults
        .filter((r): r is { status: "success"; result: Address } => r.status === "success" && !!r.result)
        .map((r) => r.result);

      if (tokenAddrs.length === 0) return [];

      // Batch 1: factory pool record + token ERC-20 metadata
      const metaResults = await client.multicall({
        allowFailure: true,
        contracts: tokenAddrs.flatMap((token) => [
          {
            address: v4.factory,
            abi: inktusFactoryAbi,
            functionName: "getPoolByToken" as const,
            args: [token] as const,
          },
          { address: token, abi: inktusTokenAbi, functionName: "name" as const },
          { address: token, abi: inktusTokenAbi, functionName: "symbol" as const },
          { address: token, abi: inktusTokenAbi, functionName: "metadataURI" as const },
        ]),
      });

      const hydratedBase: {
        token: Address;
        poolId: Hex;
        lp: LaunchedPoolTuple;
        name: string;
        symbol: string;
        metadataURI: string;
      }[] = [];

      for (let i = 0; i < tokenAddrs.length; i++) {
        const base = i * 4;
        const lpRes = metaResults[base];
        if (lpRes?.status !== "success") continue;
        const lp = lpRes.result as LaunchedPoolTuple;
        if (!lp.token || lp.token.toLowerCase() === zeroAddress) continue;

        const name = metaResults[base + 1]?.status === "success" ? String(metaResults[base + 1].result) : "Token";
        const symbol = metaResults[base + 2]?.status === "success" ? String(metaResults[base + 2].result) : "TKN";
        const metadataURI =
          metaResults[base + 3]?.status === "success" ? String(metaResults[base + 3].result) : "";

        hydratedBase.push({
          token: tokenAddrs[i],
          poolId: computePoolId(lp.poolKey),
          lp,
          name,
          symbol,
          metadataURI,
        });
      }

      if (hydratedBase.length === 0) return [];

      // Batch 2: live hook config + live Uniswap v4 StateView slot0 & liquidity + hook protocolBaseFeeBps
      const [stateResults, baseFeeRaw] = await Promise.all([
        client.multicall({
          allowFailure: true,
          contracts: hydratedBase.flatMap((item) => [
            {
              address: v4.taxHook,
              abi: inktusTaxHookAbi,
              functionName: "getPoolConfig" as const,
              args: [item.poolId] as const,
            },
            {
              address: v4.stateView,
              abi: stateViewAbi,
              functionName: "getSlot0" as const,
              args: [item.poolId] as const,
            },
            {
              address: v4.stateView,
              abi: stateViewAbi,
              functionName: "getLiquidity" as const,
              args: [item.poolId] as const,
            },
          ]),
        }),
        client
          .readContract({
            address: v4.taxHook,
            abi: inktusTaxHookAbi,
            functionName: "protocolBaseFeeBps",
          })
          .catch(() => 0),
      ]);

      const protocolBaseFeeBps = Number(baseFeeRaw ?? 0);

      return hydratedBase.map((item, i) => {
        const base = i * 3;
        const cfgRes = stateResults[base];
        const slot0Res = stateResults[base + 1];
        const liqRes = stateResults[base + 2];

        const poolKey = item.lp.poolKey;
        const tokenIsCurrency0 = poolKey.currency0.toLowerCase() === item.token.toLowerCase();
        const quoteCurrency = tokenIsCurrency0 ? poolKey.currency1 : poolKey.currency0;
        const quoteOpt = findQuoteCurrency(v4, quoteCurrency);

        const cfg =
          cfgRes?.status === "success"
            ? (cfgRes.result as { taxBps: number; taxRecipient: Address })
            : undefined;

        const slot0 =
          slot0Res?.status === "success"
            ? (slot0Res.result as readonly [bigint, number, number, number])
            : undefined;

        const liveLiquidity =
          liqRes?.status === "success" && typeof liqRes.result === "bigint"
            ? liqRes.result
            : item.lp.liquidity;

        const sqrtPriceX96 = slot0?.[0] ?? 0n;
        const tick = slot0?.[1] ?? 0;
        const price = sqrtPriceX96ToQuotePerTokenWei(sqrtPriceX96, tokenIsCurrency0, quoteOpt.decimals);
        const marketCap = computeMarketCapQuoteWei(price);
        const canonicalInitialTick = tokenIsCurrency0 ? item.lp.tickLower : -item.lp.tickUpper;
        const initialPrice = Math.pow(1.0001, canonicalInitialTick) * Math.pow(10, 18 - quoteOpt.decimals);

        const taxBps = Number(cfg?.taxBps ?? 0);

        return {
          token: item.token,
          poolId: item.poolId,
          poolKey,
          tokenIsCurrency0,
          quoteCurrency,
          quoteSymbol: quoteOpt.symbol,
          quoteDecimals: quoteOpt.decimals,
          quoteIsNative: quoteOpt.isNative,
          name: item.name,
          symbol: item.symbol,
          metadataURI: item.metadataURI,
          creator: item.lp.creator,
          taxBps,
          protocolBaseFeeBps,
          totalFeeBps: protocolBaseFeeBps + taxBps,
          taxRecipient: cfg?.taxRecipient ?? item.lp.creator,
          tickLower: item.lp.tickLower,
          tickUpper: item.lp.tickUpper,
          launchedAt: Number(item.lp.launchedAt),
          initialLiquidity: item.lp.liquidity,
          liquidity: liveLiquidity,
          sqrtPriceX96,
          tick,
          price,
          marketCap,
          initialPrice,
        };
      });
    },
  });

  useWatchContractEvent({
    address: v4?.factory,
    abi: inktusFactoryAbi,
    eventName: "TokenLaunched",
    chainId,
    enabled: !!v4,
    poll: true,
    pollingInterval: 2_500,
    onLogs: () => void query.refetch(),
  });

  useWatchContractEvent({
    address: v4?.taxHook,
    abi: inktusTaxHookAbi,
    eventName: "TaxDecreased",
    chainId,
    enabled: !!v4,
    poll: true,
    pollingInterval: 3_500,
    onLogs: () => void query.refetch(),
  });

  useWatchContractEvent({
    address: v4?.taxHook,
    abi: inktusTaxHookAbi,
    eventName: "ProtocolBaseFeeUpdated",
    chainId,
    enabled: !!v4,
    poll: true,
    pollingInterval: 5_000,
    onLogs: () => void query.refetch(),
  });

  return { ...query, tokens: query.data ?? [], v4, chainId };
}

/**
 * Direct single-token loader for `/token/[address]` so newly launched pools render immediately
 * while staying synced with live StateView + TaxHook state.
 */
export function useV4Token(token: Address | undefined) {
  const { chainId, v4 } = useActiveChain();
  const client = usePublicClient({ chainId });

  return useQuery<V4TokenInfo | null>({
    queryKey: ["v4-token", chainId, v4?.factory ?? "", token?.toLowerCase() ?? ""],
    enabled: !!client && !!v4 && !!token,
    refetchInterval: 3_000,
    structuralSharing: false,
    queryFn: async () => {
      if (!client || !v4 || !token) return null;

      const launchedPool = (await client.readContract({
        address: v4.factory,
        abi: inktusFactoryAbi,
        functionName: "getPoolByToken",
        args: [token],
      })) as LaunchedPoolTuple;

      if (!launchedPool.token || launchedPool.token.toLowerCase() === zeroAddress) {
        return null;
      }

      const poolKey = launchedPool.poolKey;
      const poolId = computePoolId(poolKey);
      const tokenIsCurrency0 = poolKey.currency0.toLowerCase() === token.toLowerCase();
      const quoteCurrency = tokenIsCurrency0 ? poolKey.currency1 : poolKey.currency0;
      const quoteOpt = findQuoteCurrency(v4, quoteCurrency);

      const [results, baseFeeRaw] = await Promise.all([
        client.multicall({
          allowFailure: true,
          contracts: [
            { address: token, abi: inktusTokenAbi, functionName: "name" },
            { address: token, abi: inktusTokenAbi, functionName: "symbol" },
            { address: token, abi: inktusTokenAbi, functionName: "metadataURI" },
            { address: v4.taxHook, abi: inktusTaxHookAbi, functionName: "getPoolConfig", args: [poolId] },
            { address: v4.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [poolId] },
            { address: v4.stateView, abi: stateViewAbi, functionName: "getLiquidity", args: [poolId] },
          ],
        }),
        client
          .readContract({
            address: v4.taxHook,
            abi: inktusTaxHookAbi,
            functionName: "protocolBaseFeeBps",
          })
          .catch(() => 0),
      ]);

      const name = results[0]?.status === "success" ? String(results[0].result) : "Token";
      const symbol = results[1]?.status === "success" ? String(results[1].result) : "TKN";
      const metadataURI = results[2]?.status === "success" ? String(results[2].result) : "";
      const cfg =
        results[3]?.status === "success"
          ? (results[3].result as { taxBps: number; taxRecipient: Address })
          : undefined;
      const slot0 =
        results[4]?.status === "success"
          ? (results[4].result as readonly [bigint, number, number, number])
          : undefined;
      const liveLiq =
        results[5]?.status === "success" && typeof results[5].result === "bigint"
          ? results[5].result
          : launchedPool.liquidity;
      const protocolBaseFeeBps = Number(baseFeeRaw ?? 0);
      const taxBps = Number(cfg?.taxBps ?? 0);

      const sqrtPriceX96 = slot0?.[0] ?? 0n;
      const tick = slot0?.[1] ?? 0;
      const price = sqrtPriceX96ToQuotePerTokenWei(sqrtPriceX96, tokenIsCurrency0, quoteOpt.decimals);
      const marketCap = computeMarketCapQuoteWei(price);
      const canonicalInitialTick = tokenIsCurrency0 ? launchedPool.tickLower : -launchedPool.tickUpper;
      const initialPrice = Math.pow(1.0001, canonicalInitialTick) * Math.pow(10, 18 - quoteOpt.decimals);

      return {
        token,
        poolId,
        poolKey,
        tokenIsCurrency0,
        quoteCurrency,
        quoteSymbol: quoteOpt.symbol,
        quoteDecimals: quoteOpt.decimals,
        quoteIsNative: quoteOpt.isNative,
        name,
        symbol,
        metadataURI,
        creator: launchedPool.creator,
        taxBps,
        protocolBaseFeeBps,
        totalFeeBps: protocolBaseFeeBps + taxBps,
        taxRecipient: cfg?.taxRecipient ?? launchedPool.creator,
        tickLower: launchedPool.tickLower,
        tickUpper: launchedPool.tickUpper,
        launchedAt: Number(launchedPool.launchedAt),
        initialLiquidity: launchedPool.liquidity,
        liquidity: liveLiq,
        sqrtPriceX96,
        tick,
        price,
        marketCap,
        initialPrice,
      };
    },
  });
}

/**
 * Resolves the immutable `TokenLaunched` creation transaction hash for a single token
 * using Ink's 1-second block timestamp math to query a tight window (< 900 blocks),
 * cached permanently (`staleTime: Infinity`).
 */
export function useTokenLaunchTx(token: Address | undefined, launchedAt: number | undefined) {
  const { chainId, v4 } = useActiveChain();
  const client = usePublicClient({ chainId });

  return useQuery<Hash | null>({
    queryKey: ["v4-token-launch-tx", chainId, v4?.factory ?? "", token?.toLowerCase() ?? "", launchedAt ?? 0],
    enabled: !!client && !!v4 && !!token && !!launchedAt && launchedAt > 0,
    staleTime: Infinity,
    gcTime: 60 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      if (!client || !v4 || !token || !launchedAt) return null;

      const latestBlock = await client.getBlock({ blockTag: "latest" });
      const latestNum = latestBlock.number;
      const latestTs = Number(latestBlock.timestamp);
      const deltaSec = Math.max(0, latestTs - launchedAt);
      const estBlock = latestNum > BigInt(deltaSec) ? latestNum - BigInt(deltaSec) : v4.deployBlock;

      const clampFrom = (b: bigint) => (b < v4.deployBlock ? v4.deployBlock : b);
      const clampTo = (b: bigint) => (b > latestNum ? latestNum : b);

      // Fast window: +/- 400 blocks around estimated launch block (<= 801 blocks total)
      const from1 = clampFrom(estBlock > 400n ? estBlock - 400n : 0n);
      const to1 = clampTo(estBlock + 400n);
      if (to1 >= from1) {
        const logs = await client.getContractEvents({
          address: v4.factory,
          abi: inktusFactoryAbi,
          eventName: "TokenLaunched",
          args: { token },
          fromBlock: from1,
          toBlock: to1,
        });
        if (logs[0]?.transactionHash) return logs[0].transactionHash;
      }

      // Wider fallback windows if chain clock drifted slightly (each <= 900 blocks)
      const probes: [bigint, bigint][] = [
        [clampFrom(from1 > 900n ? from1 - 900n : 0n), from1 > 0n ? from1 - 1n : 0n],
        [to1 + 1n, clampTo(to1 + 900n)],
      ];
      for (const [fb, tb] of probes) {
        if (tb < fb || tb < v4.deployBlock) continue;
        const logs = await client.getContractEvents({
          address: v4.factory,
          abi: inktusFactoryAbi,
          eventName: "TokenLaunched",
          args: { token },
          fromBlock: fb,
          toBlock: tb,
        });
        if (logs[0]?.transactionHash) return logs[0].transactionHash;
      }

      return null;
    },
  });
}
