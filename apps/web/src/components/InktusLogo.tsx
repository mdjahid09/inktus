/* eslint-disable @next/next/no-img-element */

interface Props {
  size?: number;
  className?: string;
}

/**
 * Official Inktus emblem rendered from the uncropped, naturally proportioned transparent PNG.
 * Uses auto width and object-contain so it locks tightly next to the Inktus wordmark with zero clipping.
 */
export function InktusLogo({ size = 30, className = "" }: Props) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-visible ${className}`}
      style={{ height: size }}
    >
      <img
        src="/inktus-mark.png"
        alt="Inktus"
        height={size}
        className="h-full w-auto object-contain"
      />
    </span>
  );
}
