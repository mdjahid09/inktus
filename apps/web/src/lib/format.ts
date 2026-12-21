import { formatEther, formatUnits } from "viem";
import { isStableQuoteSymbol } from "./v4";

const SUBSCRIPTS = ["₀", "₁", "₂", "₃", "₄", "₅", "₆", "₇", "₈", "₉"];

function toSubscript(n: number): string {
  return String(n)
    .split("")
    .map((d) => SUBSCRIPTS[Number(d)] ?? d)
    .join("");
}

/**
 * Format arbitrary-decimal quote amounts (6-decimal USDC/USDT0/USDG or 18-decimal ETH/xStocks) cleanly.
 * Tiny dust amounts display as `< 0.0001`.
 */
export function formatQuoteUnits(amount: bigint, decimals = 18, maxDecimals = 4): string {
  if (amount === 0n) return "0";
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const n = Number(formatUnits(abs, decimals));
  if (!Number.isFinite(n) || n === 0) return "0";
  if (n < 0.0001) return negative ? "> -0.0001" : "< 0.0001";
  const formatted = n.toLocaleString("en-US", { maximumFractionDigits: maxDecimals });
  return negative ? `-${formatted}` : formatted;
}

/**
 * Format 18-decimal ETH / WAD amounts cleanly.
 * Tiny dust amounts display as `< 0.0001`.
 */
export function formatEthAmount(wei: bigint, maxDecimals = 4): string {
  return formatQuoteUnits(wei, 18, maxDecimals);
}

/** Format quote-denominated amount with symbol (e.g. `0.05 ETH`, `100 USDC`, or `5 wNVDAx`). */
export function formatQuoteAmount(amount: bigint, quoteSymbol: string, maxDecimals = 4, decimals = 18): string {
  return `${formatQuoteUnits(amount, decimals, maxDecimals)} ${quoteSymbol}`;
}

/**
 * Format market cap headline value (stored as 18-decimal quote WAD):
 * - Native ETH -> USD via `ethUsdPrice`
 * - USD stablecoins (USDC / USDT0 / USDG) -> USD at $1
 * - Other ERC-20 quotes (e.g. wNVDAx) -> compact quote units
 */
export function formatQuoteHeadline(
  wadAmount: bigint,
  quoteIsNative: boolean,
  quoteSymbol: string,
  ethUsdPrice: number,
  decimals = 18,
): string {
  if (quoteIsNative) return formatUsd(wadAmount, ethUsdPrice, decimals);
  if (isStableQuoteSymbol(quoteSymbol)) return formatUsd(wadAmount, 1, decimals);
  const n = Number(formatUnits(wadAmount, decimals));
  if (!Number.isFinite(n) || n === 0) return `0 ${quoteSymbol}`;
  if (Math.abs(n) >= 1_000) return `${compact(n)} ${quoteSymbol}`;
  return `${formatQuoteUnits(wadAmount, decimals, 2)} ${quoteSymbol}`;
}

/**
 * Format spot price per token (stored as 18-decimal quote WAD) using compact subscript notation
 * for small values (e.g. `0.000000000469` -> `0.0₉469`).
 */
export function formatPrice(priceWei: bigint): string {
  if (priceWei === 0n) return "0";
  const n = Number(formatEther(priceWei));
  if (!Number.isFinite(n) || n === 0) return "0";
  return formatSmall(n, 3);
}

/** Format small positive decimals with compact subscript notation when `< 0.001` (e.g. `0.0₉469`). */
export function formatSmall(value: number, sig = 3): string {
  if (!Number.isFinite(value) || value === 0) return "0";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1) return `${sign}${abs.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
  if (abs >= 0.001) return `${sign}${Number(abs.toPrecision(Math.max(sig, 3))).toString()}`;
  const exp = Math.floor(Math.log10(abs)); // e.g. -10 for 4.69e-10
  const zeros = -exp - 1; // e.g. 9
  const scaled = Math.round(abs * Math.pow(10, -exp + sig - 1));
  const digits = String(scaled).slice(0, sig).replace(/0+$/, "") || String(scaled).slice(0, 1);
  return `${sign}0.0${toSubscript(zeros)}${digits}`;
}

export function formatUsd(amount: bigint, usdPrice: number, decimals = 18): string {
  const units = Number(formatUnits(amount, decimals));
  const usd = units * usdPrice;
  if (!Number.isFinite(usd) || usd === 0) return "$0.00";
  const abs = Math.abs(usd);
  const sign = usd < 0 ? "-" : "";
  if (abs < 0.01) return `${sign}< $0.01`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatTokenAmount(amount: bigint, decimals = 18): string {
  const n = Number(formatUnits(amount, decimals));
  return compact(n);
}

export function compact(n: number): string {
  if (!Number.isFinite(n) || n === 0) return "0";
  if (Math.abs(n) < 0.0001) return "< 0.0001";
  if (Math.abs(n) < 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(n);
}

export function shortAddress(addr: string, size = 4): string {
  if (!addr || addr.length < 2 + size * 2) return addr;
  return `${addr.slice(0, 2 + size)}…${addr.slice(-size)}`;
}

export function timeAgo(tsSeconds: number, now = Date.now() / 1000): string {
  const d = Math.max(0, Math.floor(now - tsSeconds));
  if (d < 60) return `${d}s ago`;
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  return `${Math.floor(d / 86400)}d ago`;
}

export function bpsToPercent(bps: bigint | number): number {
  return Number(bps) / 100;
}

export function formatTaxBps(taxBps: number): string {
  const pct = taxBps / 100;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}%`;
}
