"use client";

import { OFFICIAL_TOKENS } from "@/lib/officialTokens";

interface Props {
  address: string;
  size?: "xs" | "sm" | "md";
}

const SIZE_CLASSES: Record<NonNullable<Props["size"]>, { pill: string; icon: number }> = {
  xs: { pill: "px-1.5 py-0.5 text-[10px] gap-1", icon: 10 },
  sm: { pill: "px-2 py-0.5 text-[11px] gap-1", icon: 11 },
  md: { pill: "px-2.5 py-0.5 text-xs gap-1.5", icon: 12 },
};

/**
 * Renders an address-verified `✓ Official` purple pill strictly when
 * `address.toLowerCase()` is present in `OFFICIAL_TOKENS` (`src/lib/officialTokens.ts`).
 */
export function TokenStatusBadge({ address, size = "sm" }: Props) {
  if (!address || !OFFICIAL_TOKENS.has(address.trim().toLowerCase())) return null;

  const { pill, icon } = SIZE_CLASSES[size];

  return (
    <span
      title="Verified official token contract"
      className={`inline-flex shrink-0 items-center rounded-full border border-[#BC8AFF]/40 bg-gradient-to-r from-[#8F3BFF] to-[#6D28D9] font-bold leading-none text-white shadow-[0_0_12px_rgba(143,59,255,0.45)] ${pill}`}
    >
      <svg
        width={icon}
        height={icon}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <polyline points="20 6 9 17 4 12" />
      </svg>
      <span>Official</span>
    </span>
  );
}
