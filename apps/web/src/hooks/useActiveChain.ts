"use client";

import { useAccount } from "wagmi";
import { DEFAULT_CHAIN_ID, isSupportedChain, type SupportedChainId } from "@/lib/chains";
import { getV4Config } from "@/contracts/v4Config";

/** Chain used for reads: the wallet's chain if it's an Ink network, otherwise the default (Ink Sepolia). */
export function useActiveChain() {
  const { chainId, isConnected } = useAccount();
  const activeChainId: SupportedChainId = isSupportedChain(chainId) ? chainId : DEFAULT_CHAIN_ID;
  const wrongNetwork = isConnected && !isSupportedChain(chainId);
  const v4 = getV4Config(activeChainId);
  return { chainId: activeChainId, v4, wrongNetwork, isConnected };
}
