"use client";

import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  FALLBACK_INK_DEX_PAIRS,
  fetchInkDexTokens,
  type DexTokensResponse,
} from "@/lib/dexTokens";

const QUERY_KEY = ["ink-dex-tokens-57073"] as const;

const EMPTY_FALLBACK: DexTokensResponse = {
  chain: "ink",
  chainId: 57073,
  source: "fallback",
  stale: true,
  updatedAt: 0,
  pairs: FALLBACK_INK_DEX_PAIRS,
};

/** Read-only React Query hook returning live Ink Mainnet DEX pools (20–30 active pools). */
export function useDexTokens() {
  const queryClient = useQueryClient();

  const query = useQuery<DexTokensResponse>({
    queryKey: QUERY_KEY,
    queryFn: () => fetchInkDexTokens(false),
    staleTime: 45_000,
    refetchInterval: 60_000,
    retry: 1,
  });

  const refetch = useCallback(async () => {
    const fresh = await fetchInkDexTokens(true);
    queryClient.setQueryData(QUERY_KEY, fresh);
    return fresh;
  }, [queryClient]);

  const data = query.data ?? (query.isLoading ? undefined : EMPTY_FALLBACK);
  return {
    pairs: data?.pairs ?? [],
    source: data?.source ?? "fallback",
    stale: data?.stale ?? true,
    updatedAt: data?.updatedAt ?? 0,
    isLive: Boolean(data && data.source !== "fallback"),
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    refetch,
  };
}
