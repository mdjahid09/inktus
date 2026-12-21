/* eslint-disable @next/next/no-img-element */
"use client";

import { useState } from "react";

const PALETTE = ["from-ink-400 to-ink-700", "from-fuchsia-400 to-ink-600", "from-sky-400 to-ink-600", "from-emerald-400 to-ink-600", "from-amber-400 to-ink-600"];

export function TokenAvatar({ image, symbol, size = 48 }: { image?: string; symbol: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const hue = PALETTE[(symbol.charCodeAt(0) || 0) % PALETTE.length];
  if (image && !failed) {
    return (
      <img
        src={image}
        alt={symbol}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className="shrink-0 rounded-xl object-cover ring-1 ring-line"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className={`grid shrink-0 place-items-center rounded-xl bg-gradient-to-br ${hue} font-bold text-white ring-1 ring-line`}
      style={{ width: size, height: size, fontSize: size / 3 }}
    >
      {symbol.slice(0, 2).toUpperCase()}
    </div>
  );
}
