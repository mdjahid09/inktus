"use client";

import { useQuery } from "@tanstack/react-query";
import {
  FALLBACK_INK_DEX_PAIRS,
  fetchInkDexTokens,
  type DexTokensResponse,
} from "@/lib/dexTokens";

const INITIAL_FALLBACK: DexTokensResponse = {
  chain: "ink",
  chainId: 57073,
  source: "fallback",
  stale: true,
  updatedAt: 0,
  pairs: FALLBACK_INK_DEX_PAIRS,
};

/** Read-only React Query hook returning live Ink DEX pools with instant deterministic fallback. */
export function useDexTokens() {
  const query = useQuery<DexTokensResponse>({
    queryKey: ["ink-dex-tokens-57073"],
    queryFn: () => fetchInkDexTokens(false),
    staleTime: 45_000,
    refetchInterval: 60_000,
    placeholderData: INITIAL_FALLBACK,
    retry: 1,
  });

  const data = query.data ?? INITIAL_FALLBACK;
  return {
    pairs: data.pairs,
    source: data.source,
    stale: data.stale,
    updatedAt: data.updatedAt,
    isLive: data.source !== "fallback",
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    refetch: query.refetch,
  };
}
