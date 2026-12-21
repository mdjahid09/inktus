"use client";

import { useSwitchChain } from "wagmi";
import { useActiveChain } from "@/hooks/useActiveChain";
import { getChain, inkSepolia } from "@/lib/chains";

/** Prompts users on non-Ink networks to switch, and warns when v4 contracts are not configured for the chain. */
export function NetworkBanner() {
  const { wrongNetwork, v4, chainId } = useActiveChain();
  const { switchChain, isPending } = useSwitchChain();

  if (wrongNetwork) {
    return (
      <div className="border-b border-amber-500/30 bg-amber-500/10">
        <div className="mx-auto flex max-w-7xl 2xl:max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm sm:px-6">
          <span className="text-amber-800 dark:text-amber-200">
            Your wallet is on an unsupported network. Switch to Ink Sepolia to trade on Inktus v4.
          </span>
          <button
            className="btn-primary py-1.5"
            disabled={isPending}
            onClick={() => switchChain({ chainId: inkSepolia.id })}
          >
            {isPending ? "Switching…" : "Switch to Ink Sepolia"}
          </button>
        </div>
      </div>
    );
  }

  if (!v4) {
    return (
      <div className="border-b border-ink-500/30 bg-ink-500/10">
        <div className="mx-auto flex max-w-7xl 2xl:max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm text-ink-700 dark:text-ink-200 sm:px-6">
          <span>
            Inktus Direct Uniswap v4 is currently live on <b>Ink Sepolia</b>. No v4 deployment is configured for{" "}
            <b>{getChain(chainId).name}</b> yet.
          </span>
          <button
            className="btn-primary py-1.5"
            disabled={isPending}
            onClick={() => switchChain({ chainId: inkSepolia.id })}
          >
            {isPending ? "Switching…" : "Switch to Ink Sepolia"}
          </button>
        </div>
      </div>
    );
  }
  return null;
}
