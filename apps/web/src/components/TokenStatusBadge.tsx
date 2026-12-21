"use client";

import { getTokenBadgeStatus } from "@/config/tokenBadges";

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
 * Renders an address-verified `✓ Official` purple pill or `Unofficial` amber/red warning pill.
 * Strictly keyed by lowercase token contract address via `tokenBadges.ts` (never name/symbol).
 */
export function TokenStatusBadge({ address, size = "sm" }: Props) {
  const status = getTokenBadgeStatus(address);
  if (!status) return null;

  const { pill, icon } = SIZE_CLASSES[size];

  if (status === "official") {
    return (
      <span
        title="Verified official token contract"
        className={`inline-flex shrink-0 items-center rounded-full border border-ink-500/30 bg-[#7C3AED] font-bold leading-none text-white shadow-xs dark:border-ink-400/40 dark:bg-[#9D4EDD] ${pill}`}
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

  return (
    <span
      title="Flagged unofficial token — not affiliated with Inktus"
      className={`inline-flex shrink-0 items-center rounded-full border border-rose-500/35 bg-amber-500/15 font-bold leading-none text-amber-800 dark:border-rose-400/40 dark:bg-rose-500/15 dark:text-amber-300 ${pill}`}
    >
      <svg
        width={icon}
        height={icon}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
        <path d="M12 9v4" />
        <path d="M12 17h.01" />
      </svg>
      <span>Unofficial</span>
    </span>
  );
}
