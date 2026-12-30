/* eslint-disable @next/next/no-img-element */

interface Props {
  size?: number;
  className?: string;
  /**
   * "auto" adapts to the active theme (crisp white on dark mode, obsidian #06060A on light mode).
   * Use "light" (white mark) or "dark" (obsidian mark) for fixed-tone surfaces.
   */
  tone?: "auto" | "light" | "dark";
}

/**
 * Official Kortex minimal flat 2D eye-octopus mark rendered from uncropped transparent PNGs.
 * Swaps cleanly between white (dark mode) and obsidian #06060A (light mode) via CSS
 * with zero hydration flash or edge clipping.
 */
export function KortexLogo({ size = 30, className = "", tone = "auto" }: Props) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-visible ${className}`}
      style={{ height: size }}
    >
      {tone === "light" ? (
        <img
          src="/kortex-mark.png"
          alt="Kortex"
          height={size}
          className="h-full w-auto object-contain"
        />
      ) : tone === "dark" ? (
        <img
          src="/kortex-mark-ink.png"
          alt="Kortex"
          height={size}
          className="h-full w-auto object-contain"
        />
      ) : (
        <>
          <img
            src="/kortex-mark.png"
            alt="Kortex"
            height={size}
            className="hidden h-full w-auto object-contain dark:block"
          />
          <img
            src="/kortex-mark-ink.png"
            alt="Kortex"
            height={size}
            className="block h-full w-auto object-contain dark:hidden"
          />
        </>
      )}
    </span>
  );
}

/** Backwards-compatible alias for existing imports. */
export const InktusLogo = KortexLogo;
