/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useId, useState } from "react";

interface Props {
  logo?: string;
  symbol: string;
  size?: number;
  padded?: boolean;
  className?: string;
}

const BUILTIN_SYMBOLS = new Set([
  "ETH",
  "WETH",
  "BTC",
  "KBTC",
  "WBTC",
  "CBBTC",
  "SOL",
  "WSOL",
  "HYPE",
  "KHYPE",
  "ZEC",
  "SUI",
  "BNB",
  "WBNB",
  "AVAX",
  "WAVAX",
  "DOGE",
  "ARB",
  "OP",
  "USDC",
  "USDC.E",
  "USDT",
  "USDT0",
  "USDG",
  "NVDA",
  "WNVDAX",
  "TSLA",
  "WTSLAX",
  "SPY",
  "WSPYX",
  "AAPL",
  "WAAPLX",
  "PLTR",
  "WPLTRX",
  "SPCX",
  "WSPCXX",
  "NFLX",
  "WNFLXX",
]);

function normalizeSymbolKey(symbol: string): string {
  return symbol
    .trim()
    .replace(/₮/g, "T")
    .toUpperCase()
    .replace(/-(PERP|USDC)$/, "");
}

const FALLBACK_PALETTE: Array<{ bg: string; fg: string; ring: string }> = [
  { bg: "#1E1B4B", fg: "#C7D2FE", ring: "#4338CA" },
  { bg: "#0F2F2E", fg: "#99F6E4", ring: "#0D9488" },
  { bg: "#2E1065", fg: "#DDD6FE", ring: "#7C3AED" },
  { bg: "#172554", fg: "#BFDBFE", ring: "#2563EB" },
  { bg: "#3B1D0A", fg: "#FDE68A", ring: "#D97706" },
  { bg: "#064E3B", fg: "#A7F3D0", ring: "#059669" },
  { bg: "#3F1028", fg: "#FBCFE8", ring: "#DB2777" },
  { bg: "#164E63", fg: "#A5F3FC", ring: "#0891B2" },
];

function hashSymbolTone(symbol: string) {
  let h = 2166136261;
  const key = normalizeSymbolKey(symbol);
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return FALLBACK_PALETTE[Math.abs(h) % FALLBACK_PALETTE.length];
}

/**
 * Reliable inline SVG brand logos for all major perpetual, spot, stablecoin, and bridged markets:
 * ETH, BTC/kBTC, SOL, HYPE/kHYPE, ZEC, SUI, BNB, AVAX, DOGE, ARB, OP, USDC, USDT0, USDG, and xStocks.
 * Uses React `useId()` for every SVG gradient so multiple/hidden instances
 * (e.g. mobile + desktop tickers) never collide and render blank.
 */
function BuiltinSymbolLogo({
  symbol,
  size,
  className = "",
}: {
  symbol: string;
  size: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const key = normalizeSymbolKey(symbol);

  const frame =
    "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-black/10 dark:border-white/15";

  // ETH / WETH (native gas & settlement asset on Ink)
  if (key === "ETH" || key === "WETH") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#627EEA] ${className}`} aria-label={`${symbol} logo`}>
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#627EEA" />
          <path fill="#FFFFFF" fillOpacity="0.65" d="M16 5.5v7.9l6.6 2.95L16 5.5z" />
          <path fill="#FFFFFF" d="M16 5.5L9.4 16.35 16 13.4V5.5z" />
          <path fill="#FFFFFF" fillOpacity="0.65" d="M16 21.35v5.15l6.6-9.15L16 21.35z" />
          <path fill="#FFFFFF" d="M16 26.5v-5.15l-6.6-4 6.6 9.15z" />
          <path fill="#FFFFFF" fillOpacity="0.3" d="M16 20.1l6.6-3.75L16 13.4v6.7z" />
          <path fill="#FFFFFF" fillOpacity="0.8" d="M9.4 16.35L16 20.1v-6.7l-6.6 2.95z" />
        </svg>
      </span>
    );
  }

  // BTC / kBTC / WBTC / cbBTC
  if (key === "BTC" || key === "KBTC" || key === "WBTC" || key === "CBBTC") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#F7931A] ${className}`} aria-label={`${symbol} logo`}>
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

  // SOL / WSOL (unique gradient id via useId so hidden/duplicate nodes never render blank)
  if (key === "SOL" || key === "WSOL") {
    const gradId = `sol-${uid}`;
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#111118] ${className}`} aria-label="SOL logo">
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="6" y1="24" x2="26" y2="8" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#9945FF" />
              <stop offset="50%" stopColor="#43B4CA" />
              <stop offset="100%" stopColor="#14F195" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="16" fill="#111118" />
          <path
            fill={`url(#${gradId})`}
            d="M10.4 19.9c.2-.2.5-.3.8-.3h13.1c.5 0 .7.6.4.9l-2.5 2.5c-.2.2-.5.3-.8.3H8.3c-.5 0-.7-.6-.4-.9l2.5-2.5zm0-10.9c.2-.2.5-.3.8-.3h13.1c.5 0 .7.6.4.9l-2.5 2.5c-.2.2-.5.3-.8.3H8.3c-.5 0-.7-.6-.4-.9l2.5-2.5zm11.8 5.5c-.2-.2-.5-.3-.8-.3H8.3c-.5 0-.7.6-.4.9l2.5 2.5c.2.2.5.3.8.3h13.1c.5 0 .7-.6.4-.9l-2.5-2.5z"
          />
        </svg>
      </span>
    );
  }

  // HYPE / kHYPE (Hyperliquid official mint/teal asymmetric blob mark on #0F3933 slate-green base)
  if (key === "HYPE" || key === "KHYPE") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#0F3933] ${className}`} aria-label={`${symbol} logo`}>
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#0F3933" />
          <path
            fill="#97FCE4"
            d="M27.05 15.85c0 4.35-2.1 8.2-5.15 8.2-2.25 0-3.45-2.05-4.7-4.05-.95-1.5-1.8-2.45-3.15-2.45-1.45 0-2.3 1.05-3.25 2.4-.95 1.35-1.95 2.2-3.35 2.2-1.85 0-2.85-2.6-2.85-5.8 0-3.3 1.05-5.6 2.95-5.6 1.55 0 2.55 1.05 3.5 2.3.85 1.15 1.7 1.7 3.05 1.7 1.5 0 2.45-.85 3.45-2.65 1.25-2.2 2.4-4.55 4.55-4.55 2.95 0 4.95 3.9 4.95 8.3z"
          />
        </svg>
      </span>
    );
  }

  // ZEC (Zcash)
  if (key === "ZEC") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#F4B728] ${className}`} aria-label="ZEC logo">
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

  // SUI (Sui water droplet)
  if (key === "SUI") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#4DA2FF] ${className}`} aria-label="SUI logo">
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#4DA2FF" />
          <path
            fill="#FFFFFF"
            d="M16 6.2c-.3 0-.6.1-.8.4-2.1 2.6-6.2 7.8-6.2 11.4a7 7 0 1 0 14 0c0-3.6-4.1-8.8-6.2-11.4-.2-.3-.5-.4-.8-.4zm0 2.9c1.9 2.5 4.9 6.6 4.9 8.9 0 1.3-.5 2.5-1.3 3.4-.3-1.4-1.3-2.6-2.9-3.4-1.8-.9-2.8-1.9-2.8-3.2 0-.6.2-1.3.7-2l1.4-3.7zm-4.1 6.7c.2 1.5 1.3 2.6 3.1 3.5 1.5.8 2.4 1.7 2.5 2.9-.5.3-1 .5-1.6.5-2.7 0-4.9-2.2-4.9-4.9 0-.7.3-1.4.9-2z"
          />
        </svg>
      </span>
    );
  }

  // BNB (BNB Chain diamond)
  if (key === "BNB" || key === "WBNB") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#F3BA2F] ${className}`} aria-label="BNB logo">
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#F3BA2F" />
          <path
            fill="#FFFFFF"
            d="M16 7.5l3.1 3.1-1.8 1.8L16 11.1l-1.3 1.3-1.8-1.8L16 7.5zm6.7 6.7L24.5 16l-1.8 1.8-1.8-1.8 1.8-1.8zm-13.4 0L11.1 16l-1.8 1.8L7.5 16l1.8-1.8zm6.7-.5l2.3 2.3-2.3 2.3-2.3-2.3 2.3-2.3zm1.3 6.2l1.8 1.8L16 24.5l-3.1-3.1 1.8-1.8 1.3 1.3 1.3-1.3z"
          />
        </svg>
      </span>
    );
  }

  // AVAX (Avalanche red A peak)
  if (key === "AVAX" || key === "WAVAX") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#E84142] ${className}`} aria-label="AVAX logo">
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#E84142" />
          <path
            fill="#FFFFFF"
            d="M15.1 9.1c.4-.7 1.4-.7 1.8 0l2.4 4.2c.2.4.2.9 0 1.3l-3.8 6.6c-.2.4-.6.6-1.1.6H9.8c-.8 0-1.3-.9-.9-1.6l6.2-11.1zm5 6.9c.4-.7 1.4-.7 1.8 0l2.1 3.7c.4.7-.1 1.6-.9 1.6h-4.2c-.8 0-1.3-.9-.9-1.6l2.1-3.7z"
          />
        </svg>
      </span>
    );
  }

  // DOGE (Dogecoin gold Ð)
  if (key === "DOGE") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#C2A633] ${className}`} aria-label="DOGE logo">
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#C2A633" />
          <path
            fill="#FFFFFF"
            d="M11.5 9.2h5.2c4.4 0 7.3 2.7 7.3 6.8s-2.9 6.8-7.3 6.8h-5.2v-5.6H9.2v-2.4h2.3V9.2zm3 2.7v2.9h3.8v2.4h-3.8v2.9h2.2c2.6 0 4.2-1.5 4.2-4.1s-1.6-4.1-4.2-4.1h-2.2z"
          />
        </svg>
      </span>
    );
  }

  // ARB (Arbitrum shield & stylized A)
  if (key === "ARB") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#213147] ${className}`} aria-label="ARB logo">
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#213147" />
          <path
            fill="none"
            stroke="#96BEDC"
            strokeWidth="1.6"
            d="M16 6.2l8.4 4.8v10L16 25.8 7.6 21V11L16 6.2z"
          />
          <path fill="#FFFFFF" d="M14.8 10.6h2.2l-3.8 10.2h-2.3l3.9-10.2z" />
          <path fill="#28A0F0" d="M18.1 13.4l3 7.4h-2.3l-1.9-4.8 1.2-2.6zm-2.3 3.7l1.6 3.7h-2.3l-.5-1.3 1.2-2.4z" />
        </svg>
      </span>
    );
  }

  // OP (Optimism red italic OP)
  if (key === "OP") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#FF0420] ${className}`} aria-label="OP logo">
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#FF0420" />
          <text
            x="15.6"
            y="20.4"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
            fontWeight="900"
            fontStyle="italic"
            fontSize="12.5"
            letterSpacing="-0.5"
          >
            OP
          </text>
        </svg>
      </span>
    );
  }

  // USDC / USDC.e
  if (key === "USDC" || key === "USDC.E") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#2775CA] ${className}`} aria-label={`${symbol} logo`}>
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#2775CA" />
          <path
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.1"
            strokeLinecap="round"
            d="M12.2 8.2a8.6 8.6 0 0 0 0 15.6m7.6-15.6a8.6 8.6 0 0 1 0 15.6"
          />
          <path
            fill="#FFFFFF"
            d="M16.9 10.2v1.3c1.5.2 2.5 1 2.7 2.4h-1.8c-.2-.7-.7-1.1-1.7-1.1s-1.6.4-1.6 1.1c0 .6.4 1 1.6 1.2l1.1.2c2 .4 2.9 1.2 2.9 2.7 0 1.6-1.1 2.6-2.9 2.8v1.4h-1.6v-1.4c-1.7-.2-2.8-1.1-3-2.6h1.9c.2.8.8 1.3 1.9 1.3 1.1 0 1.8-.5 1.8-1.2 0-.6-.4-1-1.6-1.2l-1.1-.2c-1.9-.3-2.9-1.2-2.9-2.6 0-1.5 1.1-2.5 2.7-2.7v-1.3h1.6z"
          />
        </svg>
      </span>
    );
  }

  // USDT / USDT0 / USD₮0
  if (key === "USDT" || key === "USDT0") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#26A17B] ${className}`} aria-label={`${symbol} logo`}>
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#26A17B" />
          <path
            fill="#FFFFFF"
            d="M9.5 9.2h13v3h-4.7v2.4c3 .1 5.2.8 5.2 1.7s-2.2 1.6-5.2 1.7v5.3h-3.6V18c-3-.1-5.2-.8-5.2-1.7s2.2-1.6 5.2-1.7v-2.4H9.5v-3zm6.5 6.4c-2.6 0-4.7.4-4.7.9s2.1.9 4.7.9 4.7-.4 4.7-.9-2.1-.9-4.7-.9z"
          />
        </svg>
      </span>
    );
  }

  // USDG (Global Dollar)
  if (key === "USDG") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#2B3B13] ${className}`} aria-label="USDG logo">
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#2B3B13" />
          <circle cx="16" cy="16" r="11.4" fill="#C4EB68" />
          <path
            fill="#2B3B13"
            d="M18.6 10.2c2.1 0 3.2 1.4 2.4 3.9-.4 1.2-1 2.2-1.8 3.2h5.2v2.1h-6.6l1.7 1.4c-2.2 2.2-5.4 3.3-7.4 2.3-2.1-1-2.2-4.5-.2-8 1.8-3.1 4.6-4.9 6.7-4.9z"
          />
        </svg>
      </span>
    );
  }

  // NVDA / wNVDAx fallback SVG
  if (key === "NVDA" || key === "WNVDAX") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#76B900] ${className}`} aria-label={`${symbol} logo`}>
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#76B900" />
          <path
            fill="#FFFFFF"
            d="M16 9.5c-5.2 0-9.3 4.3-10.3 6.5 1 2.2 5.1 6.5 10.3 6.5s9.3-4.3 10.3-6.5c-1-2.2-5.1-6.5-10.3-6.5zm0 10.2a3.7 3.7 0 1 1 0-7.4 3.7 3.7 0 0 1 0 7.4zm0-5.4a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z"
          />
        </svg>
      </span>
    );
  }

  // TSLA / wTSLAx fallback SVG
  if (key === "TSLA" || key === "WTSLAX") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#CC0000] ${className}`} aria-label={`${symbol} logo`}>
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#CC0000" />
          <path
            fill="#FFFFFF"
            d="M8 10.8c2.4-1 5.3-1.4 8-1.4s5.6.4 8 1.4l-.8 1.7c-2-.7-4.4-1-6.2-1l-1 1.6-1-1.6c-1.8 0-4.2.3-6.2 1L8 10.8zm3 2.5h3.5l1.5 10.5 1.5-10.5H21c-.8.8-2 1.2-3.2 1.3L16 25.2l-1.8-10.6c-1.2-.1-2.4-.5-3.2-1.3z"
          />
        </svg>
      </span>
    );
  }

  // SPY / wSPYx fallback SVG
  if (key === "SPY" || key === "WSPYX") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#1D4ED8] ${className}`} aria-label={`${symbol} logo`}>
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#1D4ED8" />
          <text
            x="16"
            y="19.5"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
            fontWeight="800"
            fontSize="9.5"
            letterSpacing="0.2"
          >
            SPY
          </text>
        </svg>
      </span>
    );
  }

  // AAPL / wAAPLx fallback SVG
  if (key === "AAPL" || key === "WAAPLX") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#374151] ${className}`} aria-label={`${symbol} logo`}>
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#374151" />
          <path
            fill="#FFFFFF"
            d="M19.4 7.5c.2 1.3-.4 2.6-1.2 3.4-.8.8-2 1.4-3.2 1.3-.2-1.3.4-2.5 1.2-3.3.8-.9 2.1-1.4 3.2-1.4zm3.2 12.1c-.4.9-.8 1.7-1.4 2.5-.8 1-1.7 2.2-3 2.2-1.2 0-1.6-.7-3-.7s-1.9.7-3 .7c-1.3 0-2.2-1.1-3-2.1-1.6-2.1-2.8-5.9-1.2-8.5.8-1.3 2.2-2.1 3.7-2.1 1.2 0 2.3.8 3 .8s2-.9 3.4-.8c.6 0 2.2.2 3.3 1.7-.1.1-2 1.1-2 3.4 0 2.7 2.3 3.6 2.4 3.7z"
          />
        </svg>
      </span>
    );
  }

  // PLTR / wPLTRx fallback SVG
  if (key === "PLTR" || key === "WPLTRX") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#27272A] ${className}`} aria-label={`${symbol} logo`}>
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#27272A" />
          <circle cx="16" cy="13.5" r="5.3" fill="none" stroke="#FFFFFF" strokeWidth="2.3" />
          <path fill="none" stroke="#FFFFFF" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" d="M10.4 21.6L16 24.4l5.6-2.8" />
        </svg>
      </span>
    );
  }

  // SPCX / wSPCXx fallback SVG
  if (key === "SPCX" || key === "WSPCXX") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#111827] ${className}`} aria-label={`${symbol} logo`}>
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#111827" />
          <path fill="#FFFFFF" d="M9.5 11.2h3.1l3.4 4.2 3.4-4.2h3.1l-4.9 5.8 5.2 6.2h-3.1l-3.7-4.5-3.7 4.5H9.2l5.2-6.2-4.9-5.8z" />
        </svg>
      </span>
    );
  }

  // NFLX / wNFLXx fallback SVG
  if (key === "NFLX" || key === "WNFLXX") {
    return (
      <span style={{ width: size, height: size }} className={`${frame} bg-[#E50914] ${className}`} aria-label={`${symbol} logo`}>
        <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="#E50914" />
          <path fill="#FFFFFF" d="M11 8.5h3.2l3.6 10.1V8.5H21v15h-3.1l-3.7-10.3v10.3H11v-15z" />
        </svg>
      </span>
    );
  }

  return null;
}

/**
 * Crisp circular logo badge for native ETH, crypto perps (BTC, SOL, HYPE, ZEC, SUI,
 * BNB, AVAX, DOGE, ARB, OP), stablecoins (USDC, USDT0, USDG), xStocks, and live Ink DEX assets.
 */
export function PairLogo({ logo, symbol, size = 32, padded = false, className = "" }: Props) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logo]);

  if (!logo || failed) {
    if (BUILTIN_SYMBOLS.has(normalizeSymbolKey(symbol))) {
      return <BuiltinSymbolLogo symbol={symbol} size={size} className={className} />;
    }

    const tone = hashSymbolTone(symbol);
    const label = normalizeSymbolKey(symbol).replace(/[^A-Z0-9]/g, "").slice(0, 3) || "?";
    const fontSize = label.length >= 3 ? Math.max(8, Math.round(size * 0.28)) : Math.max(9, Math.round(size * 0.34));

    return (
      <span
        style={{
          width: size,
          height: size,
          backgroundColor: tone.bg,
          color: tone.fg,
          borderColor: tone.ring,
          fontSize,
        }}
        className={`inline-grid shrink-0 place-items-center rounded-full border font-mono font-bold tracking-tight ${className}`}
        aria-label={`${symbol} logo`}
      >
        {label}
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
