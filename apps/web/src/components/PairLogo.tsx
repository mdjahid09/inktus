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
 * Reliable inline SVG icons for core crypto symbols that don't have local PNG assets
 * (prevents blank icons across BTC, HYPE, ZEC, SOL, kBTC, WBTC everywhere).
 */
function BuiltinSymbolLogo({ symbol, size, className = "" }: { symbol: string; size: number; className?: string }) {
  const key = symbol.trim().toUpperCase().replace(/-PERP$/, "");

  if (key === "BTC" || key === "KBTC" || key === "WBTC" || key === "CBBTC") {
    return (
      <span
        style={{ width: size, height: size }}
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-[#F7931A] ${className}`}
        aria-label={`${symbol} logo`}
      >
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#F7931A" />
          <path
            fill="#FFFFFF"
            d="M22.58 14.07c.31-2.09-1.28-3.22-3.46-3.97l.71-2.83-1.72-.43-.69 2.75c-.45-.11-.92-.22-1.38-.32l.69-2.77-1.72-.43-.71 2.83c-.38-.09-.74-.17-1.1-.26l-2.37-.59-.46 1.84s1.28.29 1.25.31c.7.17.82.64.8 1l-.8 3.22c.05.01.11.03.18.06l-.18-.05-1.13 4.52c-.09.21-.3.53-.79.41.02.02-1.25-.31-1.25-.31l-.86 1.97 2.24.56c.42.1.82.21 1.22.31l-.71 2.86 1.72.43.71-2.83c.47.13.93.25 1.37.36l-.7 2.82 1.72.43.71-2.86c2.94.56 5.15.33 6.08-2.33.75-2.14-.04-3.38-1.58-4.18 1.13-.26 1.97-1 2.2-2.53zm-3.94 5.52c-.53 2.14-4.14.98-5.31.69l.95-3.8c1.17.29 4.92.87 4.36 3.11zm.53-5.55c-.49 1.95-3.49.96-4.46.72l.86-3.44c.97.24 4.11.69 3.6 2.72z"
          />
        </svg>
      </span>
    );
  }

  if (key === "HYPE") {
    return (
      <span
        style={{ width: size, height: size }}
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#97FCE4]/25 bg-[#072723] ${className}`}
        aria-label="HYPE logo"
      >
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#072723" />
          <path
            fill="#97FCE4"
            d="M11.6 10.6c-2.9 0-5.1 2.4-5.1 5.4s2.2 5.4 5.1 5.4c2.5 0 3.7-1.6 4.7-3.3 1 1.7 2.1 3.3 4.5 3.3 2.9 0 4.8-2.4 4.8-5.4s-1.9-5.4-4.8-5.4c-2.4 0-3.5 1.6-4.5 3.3-1-1.7-2.2-3.3-4.7-3.3zm.2 2.9c1.4 0 2.3 1.1 2.9 2.5-.6 1.4-1.5 2.5-2.9 2.5-1.3 0-2.3-1.1-2.3-2.5s1-2.5 2.3-2.5zm8.7 0c1.3 0 2.1 1.1 2.1 2.5s-.8 2.5-2.1 2.5c-1.3 0-2.1-1.1-2.7-2.5.6-1.4 1.4-2.5 2.7-2.5z"
          />
        </svg>
      </span>
    );
  }

  if (key === "ZEC") {
    return (
      <span
        style={{ width: size, height: size }}
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-[#F4B728] ${className}`}
        aria-label="ZEC logo"
      >
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#F4B728" />
          <path
            fill="#141416"
            d="M14.7 6.5h2.6v2.6h4.2v2.4l-6.6 8.4h6.7v2.9h-4.3v2.7h-2.6v-2.7h-4.3v-2.4l6.6-8.4h-6.4V9.1h4.1V6.5z"
          />
        </svg>
      </span>
    );
  }

  if (key === "SOL") {
    return (
      <span
        style={{ width: size, height: size }}
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-[#101018] ${className}`}
        aria-label="SOL logo"
      >
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="solMarkGrad" x1="6" y1="24" x2="26" y2="8" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#9945FF" />
              <stop offset="100%" stopColor="#14F195" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="16" fill="#101018" />
          <path
            fill="url(#solMarkGrad)"
            d="M10.4 19.8c.2-.2.5-.3.8-.3h13.1c.5 0 .7.6.4.9l-2.6 2.6c-.2.2-.5.3-.8.3H8.2c-.5 0-.7-.6-.4-.9l2.6-2.6zm0-10.7c.2-.2.5-.3.8-.3h13.1c.5 0 .7.6.4.9l-2.6 2.6c-.2.2-.5.3-.8.3H8.2c-.5 0-.7-.6-.4-.9l2.6-2.6zm11.7 5.3c-.2-.2-.5-.3-.8-.3H8.2c-.5 0-.7.6-.4.9l2.6 2.6c.2.2.5.3.8.3h13.1c.5 0 .7-.6.4-.9l-2.6-2.6z"
          />
        </svg>
      </span>
    );
  }

  return null;
}

/**
 * Crisp circular logo badge for native ETH, crypto perps (BTC, HYPE, ZEC, SOL),
 * stablecoins, and tokenized xStocks.
 */
export function PairLogo({ logo, symbol, size = 32, padded = false, className = "" }: Props) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logo]);

  if (!logo || failed) {
    const builtin = BuiltinSymbolLogo({ symbol, size, className });
    if (builtin) return builtin;

    return (
      <span
        style={{ width: size, height: size }}
        className={`inline-grid shrink-0 place-items-center rounded-full border border-white/[0.12] bg-[#16161F] font-mono text-[10px] font-bold text-white ${className}`}
      >
        {symbol.slice(0, 2).toUpperCase()}
      </span>
    );
  }

  const padPx = padded ? Math.max(2, Math.round(size * 0.13)) : 0;

  return (
    <span
      style={{ width: size, height: size, padding: padPx }}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/15 ${
        padded ? "bg-[#EAEBFB]" : "bg-[#0B0B0F]"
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
