"use client";

import type { MouseEvent } from "react";

interface StarIconProps {
  filled?: boolean;
  size?: number;
  className?: string;
}

/** Crisp 5-point Star SVG (outlined when unwatched, solid fill when watched). */
export function StarIcon({ filled = false, size = 18, className = "" }: StarIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={filled ? "1.6" : "1.9"}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

interface WatchlistStarButtonProps {
  watched: boolean;
  onToggle: () => void;
  size?: "sm" | "md";
  className?: string;
}

/**
 * Accessible Star icon toggle (>= 36px tap target).
 * - Unwatched: outlined muted slate with subtle violet hover tint
 * - Watched: solid Inktus violet (#7C3AED light / #9D4EDD dark) with subtle active border & fill tint
 */
export function WatchlistStarButton({
  watched,
  onToggle,
  size = "md",
  className = "",
}: WatchlistStarButtonProps) {
  const label = watched ? "Remove from Watchlist" : "Add to Watchlist";
  const boxCls = size === "sm" ? "h-9 w-9" : "h-9 w-9 sm:h-10 sm:w-10";
  const iconPx = size === "sm" ? 16 : 18;

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onToggle();
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={label}
      aria-pressed={watched}
      title={label}
      className={`grid shrink-0 place-items-center rounded-xl border transition cursor-pointer ${boxCls} ${
        watched
          ? "border-ink-500/45 bg-ink-500/12 text-ink-500 hover:bg-ink-500/18 dark:border-ink-400/50 dark:bg-ink-400/18 dark:text-ink-400 dark:hover:bg-ink-400/25"
          : "border-line bg-panel text-fg-subtle hover:border-ink-500/50 hover:bg-ink-500/8 hover:text-ink-600 dark:hover:border-ink-400/50 dark:hover:bg-ink-400/12 dark:hover:text-ink-300"
      } ${className}`}
    >
      <StarIcon filled={watched} size={iconPx} />
    </button>
  );
}
