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

const WALLETS = [
  { name: "MetaMask", tag: "Detected", active: true },
  { name: "Coinbase Wallet", tag: "Smart Wallet", active: false },
  { name: "Rainbow", tag: "Browser", active: false },
  { name: "WalletConnect", tag: "QR Code", active: false },
];

/**
 * Scene 3 (6–9s, 180 frames @ 60fps):
 * Phase A (frames 0–84): Single-popup style mock Wallet Connect modal -> instant connect (0xE9a4...A226).
 * Phase B (frames 76–180): Smooth transition into Ink DEX Swap card (0.50 ETH -> 765.10 USDC) + confirmed state.
 * Audio click beats: local frame 30 (global 390) wallet connect, local frame 128 (global 488) swap confirm.
 */
export const WalletSwapScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Overall scene entrance/exit
  const sceneEnter = interpolate(frame, [0, 18], [0, 1], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const sceneExit = interpolate(frame, [160, 180], [1, 0], {
    easing: Easing.in(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Phase A (Wallet Connect modal)
  const walletEnterSpring = spring({
    frame,
    fps,
    config: { damping: 22, stiffness: 100, mass: 0.9 },
    durationInFrames: 34,
  });
  const walletClickPress =
    frame >= 28 && frame <= 36
      ? interpolate(frame, [28, 31, 36], [1, 0.975, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;
  const isConnected = frame >= 34;

  const walletPhaseOut = interpolate(frame, [66, 86], [1, 0], {
    easing: Easing.inOut(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const walletSlideX = interpolate(frame, [66, 86], [0, -64], {
    easing: Easing.inOut(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Phase B (Ink DEX Swap card)
  const swapPhaseIn = interpolate(frame, [74, 96], [0, 1], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const swapSlideX = interpolate(frame, [74, 98], [64, 0], {
    easing: Easing.out(Easing.poly(4)),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Output quote rolling smoothly from 0 -> 765.10 USDC across frames 84..116
  const quoteRoll = interpolate(frame, [84, 116], [0, 1], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const usdcQuote = (765.1 * quoteRoll).toFixed(2);

  // Swap button press at local frame 128 (global frame 488 = UI click SFX)
  const swapBtnScale =
    frame >= 126 && frame <= 134
      ? interpolate(frame, [126, 129, 134], [1, 0.972, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;
  const swapConfirmed = frame >= 134;
  const confirmPop = spring({
    frame: Math.max(0, frame - 134),
    fps,
    config: { damping: 20, stiffness: 120 },
    durationInFrames: 26,
  });

  const stepLabel = frame < 76 ? "02 / SINGLE-POPUP CONNECT" : "03 / DIRECT INK DEX SWAP";

  return (
    <AbsoluteFill
      style={{
        alignItems: "center",
        justifyContent: "center",
        opacity: sceneEnter * sceneExit,
      }}
    >
      {/* Top Centered Header Strip */}
      <div
        style={{
          position: "absolute",
          top: 98,
          left: 0,
          right: 0,
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          gap: 18,
          fontFamily: FONTS.mono,
          fontSize: 14,
          letterSpacing: "0.2em",
          color: COLORS.silver,
        }}
      >
        <span>{stepLabel}</span>
        <span style={{ color: COLORS.muted }}>·</span>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: "5px 14px",
            borderRadius: 999,
            border: `1px solid ${isConnected ? COLORS.borderStrong : COLORS.border}`,
            backgroundColor: COLORS.bgElevated,
            color: isConnected ? COLORS.bone : COLORS.slate,
            letterSpacing: "0.06em",
            fontSize: 13,
          }}
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              backgroundColor: isConnected ? COLORS.up : COLORS.muted,
            }}
          />
          {isConnected ? "0xE9a4...A226" : "Connect wallet"}
        </span>
      </div>

      {/* Phase A: Single-Popup Wallet Connect Modal */}
      {walletPhaseOut > 0.01 && (
        <div
          style={{
            position: "absolute",
            width: 560,
            borderRadius: 20,
            border: `1px solid ${COLORS.borderStrong}`,
            backgroundColor: COLORS.bgSurface,
            boxShadow: "0 32px 84px rgba(0, 0, 0, 0.72)",
            overflow: "hidden",
            opacity: walletPhaseOut,
            transform: `translateX(${walletSlideX}px) scale(${interpolate(walletEnterSpring, [0, 1], [0.95, 1])})`,
          }}
        >
          {/* Cool silver top specular edge */}
          <div
            style={{
              position: "absolute",
              top: 0,
              left: "15%",
              right: "15%",
              height: 1,
              background: COLORS.silverHairline,
              opacity: 0.75,
            }}
          />

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "22px 26px",
              borderBottom: `1px solid ${COLORS.border}`,
              backgroundColor: COLORS.bgElevated,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <Img
                src={staticFile("inktus-mark.png")}
                style={{ height: 26, width: "auto", objectFit: "contain" }}
              />
              <div>
                <div
                  style={{
                    fontFamily: FONTS.sans,
                    fontSize: 18,
                    fontWeight: 700,
                    color: COLORS.bone,
                  }}
                >
                  Connect Wallet
                </div>
                <div style={{ fontFamily: FONTS.mono, fontSize: 12, color: COLORS.slate, marginTop: 2 }}>
                  Single-popup · Zero redundant sign prompts
                </div>
              </div>
            </div>
            <span
              style={{
                padding: "4px 10px",
                borderRadius: 999,
                border: `1px solid ${COLORS.border}`,
                fontFamily: FONTS.mono,
                fontSize: 11,
                color: COLORS.slate,
              }}
            >
              Ink 57073
            </span>
          </div>

          <div style={{ padding: 24 }}>
            {!isConnected ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {WALLETS.map((w) => (
                  <div
                    key={w.name}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "16px 18px",
                      borderRadius: 12,
                      border: `1px solid ${w.active ? COLORS.borderStrong : COLORS.border}`,
                      backgroundColor: w.active ? COLORS.bgWell : COLORS.bgElevated,
                      transform: w.active ? `scale(${walletClickPress})` : "none",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 9,
                          border: `1px solid ${COLORS.borderStrong}`,
                          backgroundColor: COLORS.bgSurface,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontFamily: FONTS.mono,
                          fontSize: 13,
                          fontWeight: 700,
                          color: w.active ? COLORS.bone : COLORS.slate,
                        }}
                      >
                        {w.name.slice(0, 2).toUpperCase()}
                      </div>
                      <span
                        style={{
                          fontFamily: FONTS.sans,
                          fontSize: 16,
                          fontWeight: 600,
                          color: w.active ? COLORS.bone : COLORS.silver,
                        }}
                      >
                        {w.name}
                      </span>
                    </div>
                    <span
                      style={{
                        fontFamily: FONTS.mono,
                        fontSize: 12,
                        color: w.active ? COLORS.silver : COLORS.muted,
                      }}
                    >
                      {w.tag}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div
                style={{
                  padding: "36px 20px",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  textAlign: "center",
                  gap: 14,
                }}
              >
                <div
                  style={{
                    width: 54,
                    height: 54,
                    borderRadius: "50%",
                    border: `1px solid rgba(52, 211, 153, 0.35)`,
                    backgroundColor: COLORS.upSoft,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: FONTS.mono,
                    fontSize: 22,
                    fontWeight: 700,
                    color: COLORS.up,
                  }}
                >
                  ✓
                </div>
                <div
                  style={{
                    fontFamily: FONTS.sans,
                    fontSize: 22,
                    fontWeight: 700,
                    color: COLORS.bone,
                  }}
                >
                  Wallet Connected
                </div>
                <div
                  style={{
                    padding: "8px 16px",
                    borderRadius: 999,
                    border: `1px solid ${COLORS.borderStrong}`,
                    backgroundColor: COLORS.bgElevated,
                    fontFamily: FONTS.mono,
                    fontSize: 15,
                    color: COLORS.silver,
                  }}
                >
                  0xE9a4...A226 · 0.842 ETH
                </div>
                <div style={{ fontFamily: FONTS.mono, fontSize: 12, color: COLORS.muted }}>
                  Ink Mainnet (Chain ID 57073) · Ready to trade
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Phase B: Clean Ink DEX Swap Transition Card */}
      {swapPhaseIn > 0.01 && (
        <div
          style={{
            position: "absolute",
            width: 620,
            borderRadius: 22,
            border: `1px solid ${COLORS.borderStrong}`,
            backgroundColor: COLORS.bgSurface,
            boxShadow: "0 36px 90px rgba(0, 0, 0, 0.75)",
            overflow: "hidden",
            opacity: swapPhaseIn,
            transform: `translateX(${swapSlideX}px)`,
          }}
        >
          {/* Silver top highlight */}
          <div
            style={{
              position: "absolute",
              top: 0,
              left: "14%",
              right: "14%",
              height: 1,
              background: COLORS.silverHairline,
              opacity: 0.8,
            }}
          />

          {/* Swap Card Header */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "22px 28px",
              borderBottom: `1px solid ${COLORS.border}`,
              backgroundColor: COLORS.bgElevated,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span
                style={{
                  fontFamily: FONTS.sans,
                  fontSize: 20,
                  fontWeight: 700,
                  color: COLORS.bone,
                }}
              >
                Ink DEX Swap
              </span>
              <span
                style={{
                  padding: "4px 10px",
                  borderRadius: 999,
                  border: `1px solid ${COLORS.border}`,
                  backgroundColor: COLORS.bgSurface,
                  fontFamily: FONTS.mono,
                  fontSize: 11,
                  color: COLORS.silver,
                }}
              >
                Uniswap v4
              </span>
            </div>
            <span style={{ fontFamily: FONTS.mono, fontSize: 12, color: COLORS.slate }}>
              Slippage 0.5%
            </span>
          </div>

          <div style={{ padding: 26, display: "flex", flexDirection: "column", gap: 14 }}>
            {/* You Pay */}
            <div
              style={{
                padding: "18px 20px",
                borderRadius: 14,
                border: `1px solid ${COLORS.border}`,
                backgroundColor: COLORS.bgElevated,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontFamily: FONTS.sans,
                  fontSize: 13,
                  color: COLORS.slate,
                  marginBottom: 10,
                }}
              >
                <span>You pay</span>
                <span style={{ fontFamily: FONTS.mono }}>Bal: 0.842 ETH</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 36,
                    fontWeight: 700,
                    color: COLORS.bone,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  0.50
                </span>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 14px",
                    borderRadius: 999,
                    border: `1px solid ${COLORS.borderStrong}`,
                    backgroundColor: COLORS.bgSurface,
                    fontFamily: FONTS.sans,
                    fontSize: 16,
                    fontWeight: 700,
                    color: COLORS.bone,
                  }}
                >
                  <span
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: "50%",
                      backgroundColor: "#627EEA",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 11,
                      color: "#FFFFFF",
                      fontWeight: 700,
                    }}
                  >
                    Ξ
                  </span>
                  ETH
                </div>
              </div>
            </div>

            {/* Clean center direction divider */}
            <div style={{ display: "flex", justifyContent: "center", margin: "-8px 0" }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: "50%",
                  border: `1px solid ${COLORS.borderStrong}`,
                  backgroundColor: COLORS.bgSurface,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontFamily: FONTS.mono,
                  fontSize: 15,
                  color: COLORS.silver,
                  zIndex: 2,
                }}
              >
                ↓
              </div>
            </div>

            {/* You Receive */}
            <div
              style={{
                padding: "18px 20px",
                borderRadius: 14,
                border: `1px solid ${COLORS.border}`,
                backgroundColor: COLORS.bgElevated,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontFamily: FONTS.sans,
                  fontSize: 13,
                  color: COLORS.slate,
                  marginBottom: 10,
                }}
              >
                <span>You receive</span>
                <span style={{ fontFamily: FONTS.mono }}>1 ETH = 1,530.20 USDC</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 36,
                    fontWeight: 700,
                    color: COLORS.bone,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {usdcQuote}
                </span>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 14px",
                    borderRadius: 999,
                    border: `1px solid ${COLORS.borderStrong}`,
                    backgroundColor: COLORS.bgSurface,
                    fontFamily: FONTS.sans,
                    fontSize: 16,
                    fontWeight: 700,
                    color: COLORS.bone,
                  }}
                >
                  <span
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: "50%",
                      backgroundColor: "#2775CA",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 12,
                      color: "#FFFFFF",
                      fontWeight: 700,
                    }}
                  >
                    $
                  </span>
                  USDC
                </div>
              </div>
            </div>

            {/* Route Metadata Row */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                padding: "10px 14px",
                borderRadius: 10,
                border: `1px solid ${COLORS.border}`,
                backgroundColor: "rgba(17, 19, 27, 0.45)",
                fontFamily: FONTS.mono,
                fontSize: 12,
                color: COLORS.slate,
              }}
            >
              <span>Route · Direct Ink Mainnet Pool</span>
              <span style={{ color: COLORS.silver }}>Finality ~0.4s</span>
            </div>

            {/* Action CTA / Confirmed State */}
            {!swapConfirmed ? (
              <div
                style={{
                  marginTop: 4,
                  padding: "16px 0",
                  borderRadius: 12,
                  backgroundColor: COLORS.bone,
                  color: COLORS.bgBase,
                  textAlign: "center",
                  fontFamily: FONTS.sans,
                  fontSize: 16,
                  fontWeight: 700,
                  transform: `scale(${swapBtnScale})`,
                }}
              >
                Swap 0.50 ETH → USDC
              </div>
            ) : (
              <div
                style={{
                  marginTop: 4,
                  padding: "16px 20px",
                  borderRadius: 12,
                  border: "1px solid rgba(52, 211, 153, 0.38)",
                  backgroundColor: COLORS.upSoft,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 10,
                  fontFamily: FONTS.mono,
                  fontSize: 15,
                  fontWeight: 600,
                  color: COLORS.up,
                  transform: `scale(${interpolate(confirmPop, [0, 1], [0.96, 1])})`,
                }}
              >
                <span>✓</span>
                <span>Confirmed on Ink L2 · 0.50 ETH → 765.10 USDC</span>
              </div>
            )}
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
};
