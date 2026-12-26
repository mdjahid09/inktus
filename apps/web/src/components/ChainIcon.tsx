"use client";

import { PairLogo } from "@/components/PairLogo";

interface ChainIconProps {
  chainId: number;
  size?: number;
  className?: string;
}

/**
 * Crisp circular chain logo badges for Ink (57073) and supported EVM bridge source chains:
 * Ethereum (1), Base (8453), Arbitrum (42161), Optimism (10), Polygon (137), BNB Chain (56),
 * Avalanche (43114), Linea (59144), Scroll (534352), and Blast (81457).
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
  if (chainId === 56) {
    return <PairLogo symbol="BNB" size={size} className={className} />;
  }
  if (chainId === 43114) {
    return <PairLogo symbol="AVAX" size={size} className={className} />;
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
  if (chainId === 137) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-label="Polygon"
        className={`shrink-0 rounded-full ${className}`}
      >
        <circle cx="16" cy="16" r="16" fill="#8247E5" />
        <path
          d="M21.1 12.6c-.4-.2-.9-.2-1.3 0l-2.9 1.7-2 1.1-2.9 1.7c-.4.2-.9.2-1.3 0l-2.3-1.3c-.4-.2-.6-.6-.6-1.1v-2.6c0-.5.2-.9.6-1.1l2.3-1.3c.4-.2.9-.2 1.3 0l2.3 1.3c.4.2.6.6.6 1.1v1.7l2-1.1v-1.7c0-.5-.2-.9-.6-1.1l-4.2-2.4c-.4-.2-.9-.2-1.3 0L6.5 9.8c-.4.2-.6.6-.6 1.1v4.8c0 .5.2.9.6 1.1l4.2 2.4c.4.2.9.2 1.3 0l2.9-1.7 2-1.1 2.9-1.7c.4-.2.9-.2 1.3 0l2.3 1.3c.4.2.6.6.6 1.1v2.6c0 .5-.2.9-.6 1.1l-2.3 1.3c-.4.2-.9.2-1.3 0l-2.3-1.3c-.4-.2-.6-.6-.6-1.1v-1.7l-2 1.1v1.7c0 .5.2.9.6 1.1l4.2 2.4c.4.2.9.2 1.3 0l4.2-2.4c.4-.2.6-.6.6-1.1v-4.8c0-.5-.2-.9-.6-1.1l-4.2-2.4Z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }
  if (chainId === 59144) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-label="Linea"
        className={`shrink-0 rounded-full border border-black/15 dark:border-white/15 ${className}`}
      >
        <circle cx="16" cy="16" r="16" fill="#121212" />
        <path d="M11.2 10.5h3.1v10.2h7.2v2.8H11.2V10.5Z" fill="#FFFFFF" />
        <circle cx="20.4" cy="10.9" r="2.2" fill="#61DFFF" />
      </svg>
    );
  }
  if (chainId === 534352) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-label="Scroll"
        className={`shrink-0 rounded-full border border-black/15 dark:border-white/15 ${className}`}
      >
        <circle cx="16" cy="16" r="16" fill="#FFEEDA" />
        <path
          d="M11.6 9.5h8.8c1.6 0 2.9 1.3 2.9 2.9v1.4h-2.4v-1.1c0-.5-.4-.9-.9-.9h-6.6v9.1c0 1.4-1.1 2.6-2.6 2.6H9.2v-2.3h1.3c.3 0 .6-.3.6-.6V11.8c0-1.3.2-2.3.5-2.3Zm7.9 6.6h2.7v4.4c0 1.6-1.3 3-3 3H13v-2.4h5.8c.4 0 .7-.3.7-.7v-4.3Z"
          fill="#101010"
        />
      </svg>
    );
  }
  if (chainId === 81457) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-label="Blast"
        className={`shrink-0 rounded-full border border-black/15 dark:border-white/15 ${className}`}
      >
        <circle cx="16" cy="16" r="16" fill="#11140C" />
        <path
          d="M10.4 9.6h9.6l2.2 2.2-1.1 3.5-1.5 1 1.2 1.2-1.3 4.1-2.4 1.6H8.5l1.9-13.6Zm2.5 2.7-.5 3h5.3l.6-1.9-.9-1.1h-4.5Zm-.8 5.4-.5 3.1h5.1l.9-.7.6-1.9-.8-.5h-5.3Z"
          fill="#FCFC03"
        />
      </svg>
    );
  }
  // Official Ink L2 (57073) chain mark (#7132F5 purple badge + white Ink emblem)
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-label="Ink"
      className={`shrink-0 rounded-full ${className}`}
    >
      <circle cx="16" cy="16" r="16" fill="#7132F5" />
      <path
        fill="#FFFFFF"
        d="M28 16c0-6.627-5.373-12-12-12S4 9.373 4 16s5.373 12 12 12 12-5.373 12-12Zm-10.287 8.981c0 .814-.668 1.476-1.617 1.495h-.113C10.205 26.466 5.523 21.78 5.523 16c0-5.786 4.691-10.476 10.477-10.476h.093c1.07.02 1.62.681 1.62 1.495 0 .829-.733 1.438-1.509 1.438-.776 0-.814 0-1.556.06-.743.06-1.511.669-1.511 1.495 0 .83.675 1.5 1.51 1.5h6.588c.833 0 1.508.67 1.508 1.495 0 .826-.675 1.495-1.508 1.495H11.089c-.836 0-1.51.672-1.51 1.5 0 .826.674 1.496 1.51 1.496h5.115c.834 0 1.509.669 1.509 1.497 0 .826-.675 1.495-1.509 1.495h-1.556c-.836 0-1.511.67-1.511 1.496 0 .828.692 1.433 1.51 1.495l.179.013c.288.022.445.034.603.041.19.008.38.008.8.008.833 0 1.484.612 1.484 1.438Z"
      />
    </svg>
  );
}
