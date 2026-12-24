/* eslint-disable @next/next/no-img-element */

interface Props {
  size?: number;
  className?: string;
  /**
   * "auto" adapts to the active theme (crisp white on dark mode, deep ink #0F172A on light mode).
   * Use "light" (white mark) or "dark" (deep ink mark) for fixed-tone surfaces.
   */
  tone?: "auto" | "light" | "dark";
}

/**
 * Official Inktus swirl-droplet mark rendered from uncropped transparent PNGs.
 * Swaps cleanly between white (dark mode) and deep ink #0F172A (light mode) via CSS
 * with zero hydration flash or edge clipping.
 */
export function InktusLogo({ size = 30, className = "", tone = "auto" }: Props) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-visible ${className}`}
      style={{ height: size }}
    >
      {tone === "light" ? (
        <img
          src="/inktus-mark.png"
          alt="Inktus"
          height={size}
          className="h-full w-auto object-contain"
        />
      ) : tone === "dark" ? (
        <img
          src="/inktus-mark-ink.png"
          alt="Inktus"
          height={size}
          className="h-full w-auto object-contain"
        />
      ) : (
        <>
          <img
            src="/inktus-mark.png"
            alt="Inktus"
            height={size}
            className="hidden h-full w-auto object-contain dark:block"
          />
          <img
            src="/inktus-mark-ink.png"
            alt="Inktus"
            height={size}
            className="block h-full w-auto object-contain dark:hidden"
          />
        </>
      )}
    </span>
  );
}
