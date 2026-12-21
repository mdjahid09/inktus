"use client";

import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import type { Address } from "viem";
import { v4QuoterAbi } from "@/contracts/v4/UniswapV4Abis";
import type { SupportedChainId } from "@/lib/chains";
import type { V4PoolKey } from "@/lib/v4";

const MAX_UINT128 = (1n << 128n) - 1n;

interface Options {
  chainId: SupportedChainId;
  quoter?: Address;
  poolKey?: V4PoolKey;
  zeroForOne: boolean;
  amountIn: bigint;
  enabled?: boolean;
}

export interface V4QuoteResult {
  amountOut: bigint;
  gasEstimate: bigint;
}

/**
 * Live Uniswap v4 quote via Calamari `V4Quoter.quoteExactInputSingle` (simulated via eth_call).
 * Automatically reflects `InktusTaxHook`'s exact `beforeSwap` / `afterSwap` tax deductions.
 */
export function useV4Quote({ chainId, quoter, poolKey, zeroForOne, amountIn, enabled = true }: Options) {
  const client = usePublicClient({ chainId });
  const validAmount = amountIn > 0n && amountIn <= MAX_UINT128;

  return useQuery<V4QuoteResult>({
    queryKey: [
      "v4-quote",
      chainId,
      quoter ?? "",
      poolKey?.currency0 ?? "",
      poolKey?.currency1 ?? "",
      poolKey?.fee ?? 0,
      poolKey?.tickSpacing ?? 0,
      poolKey?.hooks ?? "",
      zeroForOne,
      amountIn.toString(),
    ],
    enabled: enabled && !!client && !!quoter && !!poolKey && validAmount,
    refetchInterval: 3_000,
    retry: 0,
    structuralSharing: false,
    queryFn: async () => {
      if (!client || !quoter || !poolKey) throw new Error("Quoter not ready");
      const { result } = await client.simulateContract({
        address: quoter,
        abi: v4QuoterAbi,
        functionName: "quoteExactInputSingle",
        args: [
          {
            poolKey: {
              currency0: poolKey.currency0,
              currency1: poolKey.currency1,
              fee: poolKey.fee,
              tickSpacing: poolKey.tickSpacing,
              hooks: poolKey.hooks,
            },
            zeroForOne,
            exactAmount: amountIn,
            hookData: "0x",
          },
        ],
      });
      const [amountOut, gasEstimate] = result;
      return { amountOut, gasEstimate };
    },
  });
}
