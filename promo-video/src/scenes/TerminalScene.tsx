import React from "react";
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { COLORS, FONTS } from "../theme";

interface Candle {
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

// Clean deterministic institutional candlestick series (ETH-PERP around $1,510 -> $1,534)
const BASE_CANDLES: Candle[] = [
  { o: 1511.2, h: 1514.8, l: 1509.4, c: 1513.6, v: 42 },
  { o: 1513.6, h: 1516.2, l: 1511.8, c: 1512.4, v: 36 },
  { o: 1512.4, h: 1515.1, l: 1510.2, c: 1514.5, v: 48 },
  { o: 1514.5, h: 1518.9, l: 1513.9, c: 1517.8, v: 64 },
  { o: 1517.8, h: 1519.4, l: 1515.2, c: 1516.1, v: 38 },
  { o: 1516.1, h: 1517.6, l: 1513.4, c: 1514.8, v: 44 },
  { o: 1514.8, h: 1518.4, l: 1514.0, c: 1517.9, v: 52 },
  { o: 1517.9, h: 1521.6, l: 1517.1, c: 1520.8, v: 74 },
  { o: 1520.8, h: 1523.4, l: 1519.6, c: 1522.1, v: 68 },
  { o: 1522.1, h: 1523.0, l: 1518.8, c: 1519.7, v: 50 },
  { o: 1519.7, h: 1521.2, l: 1517.5, c: 1518.9, v: 41 },
  { o: 1518.9, h: 1522.8, l: 1518.2, c: 1521.9, v: 59 },
  { o: 1521.9, h: 1525.6, l: 1521.1, c: 1524.8, v: 78 },
  { o: 1524.8, h: 1526.2, l: 1522.4, c: 1523.5, v: 47 },
  { o: 1523.5, h: 1525.1, l: 1520.9, c: 1521.6, v: 43 },
  { o: 1521.6, h: 1524.2, l: 1520.8, c: 1523.9, v: 55 },
  { o: 1523.9, h: 1527.8, l: 1523.4, c: 1526.9, v: 82 },
  { o: 1526.9, h: 1529.4, l: 1525.6, c: 1528.2, v: 71 },
  { o: 1528.2, h: 1529.0, l: 1524.8, c: 1525.7, v: 54 },
  { o: 1525.7, h: 1527.4, l: 1523.9, c: 1526.8, v: 46 },
  { o: 1526.8, h: 1530.5, l: 1526.1, c: 1529.6, v: 79 },
  { o: 1529.6, h: 1532.1, l: 1528.4, c: 1531.2, v: 86 },
  { o: 1531.2, h: 1531.9, l: 1527.9, c: 1528.8, v: 58 },
  { o: 1528.8, h: 1530.8, l: 1527.6, c: 1530.1, v: 51 },
  { o: 1530.1, h: 1533.4, l: 1529.5, c: 1532.5, v: 84 },
  { o: 1532.5, h: 1534.6, l: 1531.2, c: 1533.1, v: 72 },
  { o: 1533.1, h: 1533.8, l: 1530.4, c: 1531.4, v: 49 },
  { o: 1531.4, h: 1534.9, l: 1530.9, c: 1534.2, v: 92 },
];

const ASKS = [
  { p: 1535.4, s: 12.4, d: 86 },
  { p: 1535.1, s: 8.9, d: 68 },
  { p: 1534.9, s: 6.2, d: 52 },
  { p: 1534.7, s: 4.8, d: 38 },
  { p: 1534.5, s: 3.1, d: 24 },
];

const BIDS = [
  { p: 1534.1, s: 4.2, d: 28 },
  { p: 1533.9, s: 6.7, d: 46 },
  { p: 1533.7, s: 9.1, d: 64 },
  { p: 1533.4, s: 11.8, d: 78 },
  { p: 1533.1, s: 14.5, d: 92 },
];

const SPOT_STRIP = [
  { pair: "ETH / USDC", price: "$1,534.20", chg: "+1.24%", up: true },
  { pair: "kBTC / USDC", price: "$48,358.0", chg: "+2.70%", up: true },
  { pair: "HYPE / USDC", price: "$68.40", chg: "+0.82%", up: true },
  { pair: "wNVDAx / USDC", price: "$140.48", chg: "+0.54%", up: true },
  { pair: "wSPYx / USDC", price: "$741.55", chg: "+0.70%", up: true },
];

/**
 * Scene 2 (2–6s, 240 frames @ 60fps):
 * Smooth animated Perps / Spot terminal preview card with progressive candlestick chart,
 * gentle live candle pulse, subtle orderbook breathing, and animated 10x leverage ticket.
 */
export const TerminalScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Entrance & exit transitions
  const enterSpring = spring({
    frame,
    fps,
    config: { damping: 24, stiffness: 88, mass: 0.95 },
    durationInFrames: 42,
  });
  const enterOpacity = interpolate(frame, [0, 24], [0, 1], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const exitOpacity = interpolate(frame, [218, 240], [1, 0], {
    easing: Easing.in(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const yOffset =
    interpolate(enterSpring, [0, 1], [26, 0]) +
    interpolate(frame, [218, 240], [0, -16], {
      easing: Easing.in(Easing.cubic),
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  const cardScale = interpolate(enterSpring, [0, 1], [0.972, 1]);

  // Progressive candlestick reveal (frames 14..102)
  const revealCount = interpolate(frame, [14, 102], [4, BASE_CANDLES.length], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Gentle live pulse on latest candle & mark price
  const pulseWave = Math.sin((frame - 90) * 0.085);
  const liveDelta = frame > 96 ? pulseWave * 1.15 : 0;
  const liveMark = 1534.2 + liveDelta;
  const liveChange = 1.24 + liveDelta * 0.06;

  // Leverage bar glides cleanly from 1x -> 10x across frames 52..106 (beats at frame 66 = global 186)
  const levProgress = interpolate(frame, [52, 106], [0, 1], {
    easing: Easing.out(Easing.poly(4)),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const displayLev = Math.max(1, Math.round(1 + levProgress * 9));
  const sliderPct = 2 + levProgress * 18; // 10x out of 50x = 20%

  // Chart SVG dimensions
  const CW = 820;
  const CH = 430;
  const PL = 14;
  const PR = 78;
  const PT = 22;
  const PB = 30;
  const VH = 64;
  const plotW = CW - PL - PR;
  const priceH = CH - PT - PB - VH - 14;
  const volTop = PT + priceH + 14;

  const minP = 1506;
  const maxP = 1542;
  const stepW = plotW / BASE_CANDLES.length;
  const bodyW = Math.floor(stepW * 0.56);
  const xAt = (i: number) => PL + i * stepW + stepW / 2;
  const yAt = (p: number) => PT + ((maxP - p) / (maxP - minP)) * priceH;

  // Gentle breathing multiplier for orderbook depth bars
  const depthWave = (idx: number) => 1 + 0.07 * Math.sin(frame * 0.07 + idx * 1.15);

  return (
    <AbsoluteFill
      style={{
        alignItems: "center",
        justifyContent: "center",
        opacity: enterOpacity * exitOpacity,
        transform: `translateY(${yOffset}px) scale(${cardScale})`,
        padding: "0 96px",
      }}
    >
      <div style={{ width: 1560, display: "flex", flexDirection: "column", gap: 18 }}>
        {/* Minimal eyebrow strip above terminal frame */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 6px",
            fontFamily: FONTS.mono,
            fontSize: 14,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            color: COLORS.slate,
          }}
        >
          <span style={{ color: COLORS.silver }}>01 / PERPS &amp; SPOT TERMINAL</span>
          <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                backgroundColor: COLORS.up,
                opacity: 0.75 + 0.25 * Math.sin(frame * 0.12),
              }}
            />
            <span>LIVE MARK FEED · INK MAINNET</span>
          </span>
        </div>

        {/* Main Midnight Obsidian Terminal Card */}
        <div
          style={{
            position: "relative",
            borderRadius: 20,
            border: `1px solid ${COLORS.borderStrong}`,
            backgroundColor: COLORS.bgSurface,
            boxShadow: "0 36px 90px rgba(0, 0, 0, 0.72)",
            overflow: "hidden",
          }}
        >
          {/* Understated cool silver specular top highlight */}
          <div
            style={{
              position: "absolute",
              top: 0,
              left: "12%",
              right: "12%",
              height: 1,
              background: COLORS.silverHairline,
              opacity: 0.75,
            }}
          />

          {/* Top Navigation & Market Stats Chrome */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "18px 26px",
              borderBottom: `1px solid ${COLORS.border}`,
              backgroundColor: COLORS.bgElevated,
            }}
          >
            {/* Left: Mark + Pair + Live Price */}
            <div style={{ display: "flex", alignItems: "center", gap: 26 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Img
                  src={staticFile("inktus-mark.png")}
                  style={{ height: 26, width: "auto", objectFit: "contain" }}
                />
                <span
                  style={{
                    fontFamily: FONTS.sans,
                    fontSize: 19,
                    fontWeight: 700,
                    letterSpacing: "-0.02em",
                    color: COLORS.bone,
                  }}
                >
                  Inktus
                </span>
              </div>

              <div style={{ width: 1, height: 22, backgroundColor: COLORS.border }} />

              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <span
                  style={{
                    fontFamily: FONTS.sans,
                    fontSize: 21,
                    fontWeight: 700,
                    color: COLORS.bone,
                    letterSpacing: "-0.015em",
                  }}
                >
                  ETH-PERP
                </span>
                <span
                  style={{
                    padding: "3px 9px",
                    borderRadius: 6,
                    border: `1px solid ${COLORS.borderStrong}`,
                    backgroundColor: COLORS.bgWell,
                    fontFamily: FONTS.mono,
                    fontSize: 12,
                    fontWeight: 600,
                    color: COLORS.silver,
                  }}
                >
                  50x
                </span>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: 10,
                  fontFamily: FONTS.mono,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                <span style={{ fontSize: 22, fontWeight: 700, color: COLORS.bone }}>
                  ${liveMark.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span style={{ fontSize: 14, fontWeight: 600, color: COLORS.up }}>
                  +{liveChange.toFixed(2)}%
                </span>
              </div>
            </div>

            {/* Right: Institutional Metrics */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 30,
                fontFamily: FONTS.mono,
                fontVariantNumeric: "tabular-nums",
                fontSize: 13,
              }}
            >
              <div>
                <div style={{ fontSize: 11, color: COLORS.muted, marginBottom: 2 }}>24H VOL</div>
                <div style={{ color: COLORS.bone, fontWeight: 600 }}>$787.5M</div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: COLORS.muted, marginBottom: 2 }}>OPEN INT</div>
                <div style={{ color: COLORS.bone, fontWeight: 600 }}>$1.03B</div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: COLORS.muted, marginBottom: 2 }}>8H FUNDING</div>
                <div style={{ color: COLORS.up, fontWeight: 600 }}>+0.0059%</div>
              </div>
            </div>
          </div>

          {/* 3-Column Terminal Workspace */}
          <div style={{ display: "grid", gridTemplateColumns: "860px 310px 1fr" }}>
            {/* Column 1: Clean Candlestick Chart */}
            <div style={{ padding: "20px 22px", borderRight: `1px solid ${COLORS.border}` }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 14,
                  fontFamily: FONTS.mono,
                  fontSize: 12,
                }}
              >
                <div style={{ display: "flex", gap: 6 }}>
                  {["5m", "15m", "1H", "4H", "1D"].map((tf) => {
                    const active = tf === "15m";
                    return (
                      <span
                        key={tf}
                        style={{
                          padding: "4px 10px",
                          borderRadius: 6,
                          backgroundColor: active ? "rgba(212, 218, 230, 0.12)" : "transparent",
                          color: active ? COLORS.bone : COLORS.muted,
                          fontWeight: active ? 600 : 500,
                        }}
                      >
                        {tf}
                      </span>
                    );
                  })}
                </div>
                <div style={{ display: "flex", gap: 16, color: COLORS.slate, fontVariantNumeric: "tabular-nums" }}>
                  <span>O <strong style={{ color: COLORS.bone }}>1,531.40</strong></span>
                  <span>H <strong style={{ color: COLORS.up }}>1,535.20</strong></span>
                  <span>L <strong style={{ color: COLORS.down }}>1,530.90</strong></span>
                  <span>C <strong style={{ color: COLORS.bone }}>{liveMark.toFixed(2)}</strong></span>
                </div>
              </div>

              <svg width={CW} height={CH} viewBox={`0 0 ${CW} ${CH}`} style={{ display: "block" }}>
                {/* Subtle horizontal silver hairlines */}
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const p = minP + (maxP - minP) * frac;
                  const y = yAt(p);
                  return (
                    <g key={frac}>
                      <line
                        x1={PL}
                        x2={CW - PR}
                        y1={y}
                        y2={y}
                        stroke="rgba(212, 218, 230, 0.07)"
                        strokeWidth={1}
                      />
                      <text
                        x={CW - PR + 10}
                        y={y + 4}
                        fill={COLORS.muted}
                        fontFamily={FONTS.mono}
                        fontSize={11}
                      >
                        {p.toFixed(1)}
                      </text>
                    </g>
                  );
                })}

                {/* Volume baseline */}
                <line
                  x1={PL}
                  x2={CW - PR}
                  y1={volTop}
                  y2={volTop}
                  stroke="rgba(212, 218, 230, 0.08)"
                  strokeWidth={1}
                />

                {/* Candlesticks + Volume Bars */}
                {BASE_CANDLES.map((raw, i) => {
                  const visibleProgress = Math.max(0, Math.min(1, revealCount - i));
                  if (visibleProgress <= 0) return null;

                  const isLast = i === BASE_CANDLES.length - 1;
                  const c = isLast ? raw.c + liveDelta : raw.c;
                  const h = isLast ? Math.max(raw.h, c + 0.6) : raw.h;
                  const l = isLast ? Math.min(raw.l, c - 0.5) : raw.l;
                  const up = c >= raw.o;
                  const color = up ? COLORS.up : COLORS.down;

                  const cx = xAt(i);
                  const yOpen = yAt(raw.o);
                  const yClose = yAt(c);
                  const yHigh = yAt(h);
                  const yLow = yAt(l);
                  const top = Math.min(yOpen, yClose);
                  const height = Math.max(3, Math.abs(yClose - yOpen)) * visibleProgress;
                  const volH = ((raw.v / 100) * (VH - 6)) * visibleProgress;

                  return (
                    <g key={i} opacity={0.3 + 0.7 * visibleProgress}>
                      {/* Volume bar */}
                      <rect
                        x={cx - bodyW / 2}
                        y={volTop + VH - volH}
                        width={bodyW}
                        height={Math.max(2, volH)}
                        rx={2}
                        fill={color}
                        opacity={0.22}
                      />
                      {/* Wick */}
                      <line
                        x1={cx}
                        x2={cx}
                        y1={yHigh}
                        y2={yLow}
                        stroke={color}
                        strokeWidth={1.6}
                        opacity={0.9}
                      />
                      {/* Candle body */}
                      <rect
                        x={cx - bodyW / 2}
                        y={top}
                        width={bodyW}
                        height={height}
                        rx={2}
                        fill={color}
                      />
                    </g>
                  );
                })}

                {/* Live Mark Dashed Hairline + Crisp Price Tag */}
                {revealCount >= BASE_CANDLES.length - 1 && (
                  <g>
                    <line
                      x1={PL}
                      x2={CW - PR}
                      y1={yAt(liveMark)}
                      y2={yAt(liveMark)}
                      stroke="rgba(203, 210, 223, 0.45)"
                      strokeWidth={1.2}
                      strokeDasharray="4 4"
                    />
                    {/* Subtle pulsing live dot on latest candle close */}
                    <circle
                      cx={xAt(BASE_CANDLES.length - 1)}
                      cy={yAt(liveMark)}
                      r={3.5 + 1.2 * Math.abs(pulseWave)}
                      fill={COLORS.bone}
                      opacity={0.92}
                    />
                    <rect
                      x={CW - PR + 4}
                      y={yAt(liveMark) - 11}
                      width={68}
                      height={22}
                      rx={5}
                      fill={COLORS.bone}
                    />
                    <text
                      x={CW - PR + 38}
                      y={yAt(liveMark) + 4}
                      textAnchor="middle"
                      fill={COLORS.bgBase}
                      fontFamily={FONTS.mono}
                      fontSize={11}
                      fontWeight={700}
                    >
                      {liveMark.toFixed(2)}
                    </text>
                  </g>
                )}
              </svg>
            </div>

            {/* Column 2: Clean Orderbook Ladder */}
            <div
              style={{
                padding: "20px 18px",
                borderRight: `1px solid ${COLORS.border}`,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                fontFamily: FONTS.mono,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 11,
                    letterSpacing: "0.08em",
                    color: COLORS.muted,
                    marginBottom: 14,
                  }}
                >
                  <span>ORDERBOOK</span>
                  <span>SIZE (ETH)</span>
                </div>

                {/* Asks */}
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {ASKS.map((a, idx) => (
                    <div
                      key={a.p}
                      style={{
                        position: "relative",
                        display: "flex",
                        justifyContent: "space-between",
                        padding: "5px 8px",
                        borderRadius: 5,
                        fontSize: 13,
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          position: "absolute",
                          top: 0,
                          bottom: 0,
                          right: 0,
                          width: `${Math.min(100, a.d * depthWave(idx))}%`,
                          backgroundColor: COLORS.downSoft,
                        }}
                      />
                      <span style={{ position: "relative", color: COLORS.down, fontWeight: 600 }}>
                        {a.p.toFixed(2)}
                      </span>
                      <span style={{ position: "relative", color: COLORS.silver }}>
                        {a.s.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Mid Mark Bar */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "10px 10px",
                  borderRadius: 8,
                  border: `1px solid ${COLORS.border}`,
                  backgroundColor: COLORS.bgElevated,
                  margin: "10px 0",
                }}
              >
                <span style={{ fontSize: 16, fontWeight: 700, color: COLORS.bone }}>
                  ${liveMark.toFixed(2)}
                </span>
                <span style={{ fontSize: 11, color: COLORS.muted }}>MARK</span>
              </div>

              {/* Bids */}
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {BIDS.map((b, idx) => (
                  <div
                    key={b.p}
                    style={{
                      position: "relative",
                      display: "flex",
                      justifyContent: "space-between",
                      padding: "5px 8px",
                      borderRadius: 5,
                      fontSize: 13,
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        position: "absolute",
                        top: 0,
                        bottom: 0,
                        right: 0,
                        width: `${Math.min(100, b.d * depthWave(idx + 5))}%`,
                        backgroundColor: COLORS.upSoft,
                      }}
                    />
                    <span style={{ position: "relative", color: COLORS.up, fontWeight: 600 }}>
                      {b.p.toFixed(2)}
                    </span>
                    <span style={{ position: "relative", color: COLORS.silver }}>
                      {b.s.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Column 3: Perps / Spot Order Ticket */}
            <div
              style={{
                padding: "20px 22px",
                backgroundColor: "rgba(17, 19, 27, 0.55)",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                {/* Long / Short */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 6,
                    padding: 4,
                    borderRadius: 10,
                    border: `1px solid ${COLORS.border}`,
                    backgroundColor: COLORS.bgSurface,
                    fontFamily: FONTS.sans,
                    fontSize: 14,
                    fontWeight: 600,
                  }}
                >
                  <div
                    style={{
                      textAlign: "center",
                      padding: "9px 0",
                      borderRadius: 7,
                      backgroundColor: COLORS.up,
                      color: COLORS.bgBase,
                      fontWeight: 700,
                    }}
                  >
                    Long
                  </div>
                  <div style={{ textAlign: "center", padding: "9px 0", color: COLORS.slate }}>
                    Short
                  </div>
                </div>

                {/* Margin mode + Order type */}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    fontFamily: FONTS.mono,
                    fontSize: 12,
                    color: COLORS.slate,
                  }}
                >
                  <span
                    style={{
                      padding: "4px 10px",
                      borderRadius: 6,
                      border: `1px solid ${COLORS.border}`,
                      backgroundColor: COLORS.bgSurface,
                    }}
                  >
                    Cross · Market
                  </span>
                  <span style={{ color: COLORS.bone, fontWeight: 600 }}>{displayLev}x</span>
                </div>

                {/* Animated Leverage Bar */}
                <div
                  style={{
                    padding: "14px 14px",
                    borderRadius: 10,
                    border: `1px solid ${COLORS.border}`,
                    backgroundColor: COLORS.bgSurface,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontFamily: FONTS.mono,
                      fontSize: 12,
                      marginBottom: 10,
                    }}
                  >
                    <span style={{ color: COLORS.slate }}>LEVERAGE</span>
                    <span style={{ color: COLORS.bone, fontWeight: 700 }}>{displayLev}x</span>
                  </div>
                  <div
                    style={{
                      position: "relative",
                      height: 4,
                      borderRadius: 99,
                      backgroundColor: "rgba(212, 218, 230, 0.14)",
                    }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width: `${sliderPct}%`,
                        borderRadius: 99,
                        backgroundColor: COLORS.bone,
                      }}
                    />
                    <div
                      style={{
                        position: "absolute",
                        left: `${sliderPct}%`,
                        top: "50%",
                        width: 14,
                        height: 14,
                        borderRadius: "50%",
                        transform: "translate(-50%, -50%)",
                        backgroundColor: COLORS.bone,
                        border: `2px solid ${COLORS.bgSurface}`,
                      }}
                    />
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      marginTop: 8,
                      fontFamily: FONTS.mono,
                      fontSize: 11,
                      color: COLORS.muted,
                    }}
                  >
                    <span>1x</span>
                    <span style={{ color: COLORS.silver }}>10x</span>
                    <span>25x</span>
                    <span>50x</span>
                  </div>
                </div>

                {/* Margin & Size boxes */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div
                    style={{
                      padding: "11px 12px",
                      borderRadius: 10,
                      border: `1px solid ${COLORS.border}`,
                      backgroundColor: COLORS.bgSurface,
                    }}
                  >
                    <div style={{ fontFamily: FONTS.sans, fontSize: 11, color: COLORS.muted }}>
                      Margin (USDC)
                    </div>
                    <div
                      style={{
                        marginTop: 4,
                        fontFamily: FONTS.mono,
                        fontSize: 15,
                        fontWeight: 600,
                        color: COLORS.bone,
                      }}
                    >
                      1,000.00
                    </div>
                  </div>
                  <div
                    style={{
                      padding: "11px 12px",
                      borderRadius: 10,
                      border: `1px solid ${COLORS.border}`,
                      backgroundColor: COLORS.bgSurface,
                    }}
                  >
                    <div style={{ fontFamily: FONTS.sans, fontSize: 11, color: COLORS.muted }}>
                      Size (USD)
                    </div>
                    <div
                      style={{
                        marginTop: 4,
                        fontFamily: FONTS.mono,
                        fontSize: 15,
                        fontWeight: 600,
                        color: COLORS.bone,
                      }}
                    >
                      {(1000 * displayLev).toLocaleString("en-US")}
                    </div>
                  </div>
                </div>

                {/* Risk Breakdown */}
                <div
                  style={{
                    padding: "12px 14px",
                    borderRadius: 10,
                    border: `1px solid ${COLORS.border}`,
                    backgroundColor: COLORS.bgSurface,
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    fontFamily: FONTS.mono,
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: COLORS.muted }}>Est. Liq. Price</span>
                    <span style={{ color: COLORS.silver }}>${(liveMark * 0.905).toFixed(2)}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: COLORS.muted }}>Settlement</span>
                    <span style={{ color: COLORS.bone }}>Ink L2</span>
                  </div>
                </div>
              </div>

              {/* Clean bone-white CTA */}
              <div
                style={{
                  marginTop: 18,
                  padding: "13px 0",
                  borderRadius: 10,
                  backgroundColor: COLORS.bone,
                  color: COLORS.bgBase,
                  textAlign: "center",
                  fontFamily: FONTS.sans,
                  fontSize: 14,
                  fontWeight: 700,
                  letterSpacing: "-0.01em",
                }}
              >
                Open Long ETH-PERP · {displayLev}x
              </div>
            </div>
          </div>

          {/* Bottom Spot Sync Strip */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "13px 26px",
              borderTop: `1px solid ${COLORS.border}`,
              backgroundColor: COLORS.bgElevated,
              fontFamily: FONTS.mono,
              fontSize: 12,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            <span style={{ color: COLORS.muted, letterSpacing: "0.1em" }}>SPOT MARKETS</span>
            <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
              {SPOT_STRIP.map((s) => (
                <div key={s.pair} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ color: COLORS.bone, fontWeight: 600 }}>{s.pair}</span>
                  <span style={{ color: COLORS.slate }}>{s.price}</span>
                  <span style={{ color: s.up ? COLORS.up : COLORS.down, fontWeight: 600 }}>
                    {s.chg}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
