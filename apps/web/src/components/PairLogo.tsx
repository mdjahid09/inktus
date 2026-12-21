/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useState } from "react";

interface Props {
  logo?: string;
  symbol: string;
  size?: number;
  padded?: boolean;
  className?: string;
}

/**
 * Crisp circular logo badge for native ETH, stablecoins, and tokenized xStocks.
 * Uses exact pixel padding (never percentage padding, which CSS resolves against parent width).
 */
export function PairLogo({ logo, symbol, size = 32, padded = false, className = "" }: Props) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logo]);

  if (!logo || failed) {
    return (
      <span
        style={{ width: size, height: size }}
        className={`inline-grid shrink-0 place-items-center rounded-full border border-line bg-panel-2 font-mono text-[10px] font-black text-fg ${className}`}
      >
        {symbol.slice(0, 2).toUpperCase()}
      </span>
    );
  }

  const padPx = padded ? Math.max(2, Math.round(size * 0.13)) : 0;

  return (
    <span
      style={{ width: size, height: size, padding: padPx }}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-black/10 dark:border-white/15 ${
        padded ? "bg-[#EEF1FB] dark:bg-[#EAEBFB]" : "bg-panel"
      } ${className}`}
    >
      <img
        src={logo}
        alt={`${symbol} logo`}
        onError={() => setFailed(true)}
        className={`h-full w-full ${padded ? "object-contain" : "object-cover"}`}
      />
    </span>
  );
}
