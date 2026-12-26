/* eslint-disable @next/next/no-img-element */
"use client";

import { PairLogo } from "@/components/PairLogo";

interface ChainIconProps {
  chainId: number;
  size?: number;
  className?: string;
}

/**
 * Crisp circular chain logo badges for Ink (57073), Ethereum (1), Base (8453),
 * Arbitrum (42161), and Optimism (10), reusing `PairLogo` where matching icons already exist.
 */
export function ChainIcon({ chainId, size = 18, className = "" }: ChainIconProps) {
  if (chainId === 1) {
    return <PairLogo symbol="ETH" size={size} className={className} />;
  }
  if (chainId === 42161) {
    return <PairLogo symbol="ARB" size={size} className={className} />;
  }
  if (chainId === 10) {
    return <PairLogo symbol="OP" size={size} className={className} />;
  }
  if (chainId === 8453) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-label="Base"
        className={`shrink-0 rounded-full ${className}`}
      >
        <circle cx="16" cy="16" r="16" fill="#0052FF" />
        <path
          d="M15.97 24.4c4.64 0 8.4-3.76 8.4-8.4s-3.76-8.4-8.4-8.4c-4.4 0-8.01 3.38-8.37 7.69h11.12v1.42H7.6c.36 4.31 3.97 7.69 8.37 7.69Z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }
  // Ink Mainnet (57073) / default
  return (
    <span
      style={{ width: size, height: size }}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-line/60 bg-[#7132F5] ${className}`}
      title="Ink"
    >
      <img
        src="/favicon-dark.png"
        alt="Ink"
        width={size}
        height={size}
        className="h-full w-full object-cover"
      />
    </span>
  );
}
