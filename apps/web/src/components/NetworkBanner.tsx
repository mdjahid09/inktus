"use client";

import { useSwitchChain } from "wagmi";
import { getV4Config } from "@/contracts/v4Config";
import { useActiveChain } from "@/hooks/useActiveChain";
import { DEFAULT_CHAIN_ID, getChain, inkMainnet, inkSepolia } from "@/lib/chains";

/** Prompts users on non-Ink networks to switch, and warns when v4 contracts are not configured for the active chain. */
export function NetworkBanner() {
  const { wrongNetwork, v4, chainId } = useActiveChain();
  const { switchChain, isPending } = useSwitchChain();

  const defaultChain = getChain(DEFAULT_CHAIN_ID);
  const liveFallbackChain = getV4Config(DEFAULT_CHAIN_ID)
    ? defaultChain
    : getV4Config(inkMainnet.id)
      ? inkMainnet
      : getV4Config(inkSepolia.id)
        ? inkSepolia
        : defaultChain;

  if (wrongNetwork) {
    return (
      <div className="border-b border-amber-500/30 bg-amber-500/10">
        <div className="mx-auto flex max-w-7xl 2xl:max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm sm:px-6">
          <span className="text-amber-800 dark:text-amber-200">
            Your wallet is on an unsupported network. Switch to {defaultChain.name} to trade on Inktus v4.
          </span>
          <button
            className="btn-primary py-1.5"
            disabled={isPending}
            onClick={() => switchChain({ chainId: defaultChain.id })}
          >
            {isPending ? "Switching…" : `Switch to ${defaultChain.name}`}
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
            No Inktus v4 deployment is configured for <b>{getChain(chainId).name}</b> yet.
            {liveFallbackChain.id !== chainId && (
              <>
                {" "}
                Live v4 pools are currently available on <b>{liveFallbackChain.name}</b>.
              </>
            )}
          </span>
          {liveFallbackChain.id !== chainId && (
            <button
              className="btn-primary py-1.5"
              disabled={isPending}
              onClick={() => switchChain({ chainId: liveFallbackChain.id })}
            >
              {isPending ? "Switching…" : `Switch to ${liveFallbackChain.name}`}
            </button>
          )}
        </div>
      </div>
    );
  }
  return null;
}
