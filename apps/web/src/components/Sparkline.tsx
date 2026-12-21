"use client";

import { useId } from "react";

interface Props {
  points: number[];
  width?: number;
  height?: number;
  className?: string;
}

/**
 * Mini price sparkline driven strictly by real trade points.
 * - Emerald when net price moved up
 * - Soft rose when net price moved down
 * - Flat muted line when fewer than 2 price points or zero price change
 */
export function Sparkline({ points, width = 92, height = 34, className = "" }: Props) {
  const uid = useId().replace(/:/g, "");
  const valid = points.filter((p) => Number.isFinite(p) && p > 0);
  const min = valid.length ? Math.min(...valid) : 0;
  const max = valid.length ? Math.max(...valid) : 0;
  const hasMovement = valid.length >= 2 && max > min;

  if (!hasMovement) {
    const mid = height / 2;
    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={`overflow-visible text-fg-subtle/45 ${className}`}
        style={{ width, height }}
        aria-hidden="true"
      >
        <line
          x1="2"
          y1={mid}
          x2={width - 2}
          y2={mid}
          stroke="currentColor"
          strokeWidth="1.75"
          strokeDasharray="3 3"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  const first = valid[0];
  const last = valid[valid.length - 1];
  const stroke = last > first ? "#10b981" : last < first ? "#f43f5e" : "#8b5cf6";
  const range = max - min;
  const padY = 4;
  const innerH = height - padY * 2;

  const coords = valid.map((v, i) => {
    const x = (i / (valid.length - 1)) * width;
    const y = padY + innerH - ((v - min) / range) * innerH;
    return [x, y] as const;
  });

  const linePath = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const areaPath = `${linePath} L${width},${height} L0,${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={`overflow-visible ${className}`}
      style={{ width, height }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`sp-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.22" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#sp-${uid})`} />
      <path d={linePath} fill="none" stroke={stroke} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={coords[coords.length - 1][0]} cy={coords[coords.length - 1][1]} r="2.2" fill={stroke} />
    </svg>
  );
}
