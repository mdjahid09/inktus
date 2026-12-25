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

/**
 * Scene 4 (9–12s, 180 frames @ 60fps):
 * Clean institutional outro lockup:
 * White droplet-swirl Inktus mark (zero glow) + "INKTUS — PERPS · SPOT · SWAP · AI AGENT".
 */
export const OutroScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 24, stiffness: 86, mass: 0.95 },
    durationInFrames: 50,
  });

  const markOpacity = interpolate(frame, [0, 30], [0, 1], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const markScale = interpolate(enter, [0, 1], [0.94, 1]);
  const markY = interpolate(enter, [0, 1], [16, 0]);

  // Silver hairline drawing outward symmetrically
  const lineProgress = interpolate(frame, [24, 72], [0, 1], {
    easing: Easing.out(Easing.poly(4)),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const lineWidth = lineProgress * 640;

  // Lockup text entrance
  const lockupOpacity = interpolate(frame, [30, 68], [0, 1], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const lockupY = interpolate(frame, [30, 68], [10, 0], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Domain footer fade
  const footerOpacity = interpolate(frame, [62, 102], [0, 1], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Gentle closing dim in final 12 frames (keeps end frame crisp and composed)
  const holdOpacity = interpolate(frame, [166, 180], [1, 0.96], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        alignItems: "center",
        justifyContent: "center",
        opacity: holdOpacity,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
        }}
      >
        {/* Clean white droplet-swirl mark (zero glow) */}
        <div
          style={{
            opacity: markOpacity,
            transform: `translateY(${markY}px) scale(${markScale})`,
          }}
        >
          <Img
            src={staticFile("inktus-mark.png")}
            style={{
              height: 108,
              width: "auto",
              objectFit: "contain",
              display: "block",
            }}
          />
        </div>

        {/* Crisp bone-white outro lockup (zero glow, single non-redundant lockup) */}
        <div
          style={{
            marginTop: 34,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            opacity: lockupOpacity,
            transform: `translateY(${lockupY}px)`,
          }}
        >
          {/* Thin cool-silver divider line */}
          <div
            style={{
              marginBottom: 30,
              height: 1,
              width: lineWidth,
              background:
                "linear-gradient(90deg, rgba(203,210,223,0) 0%, rgba(203,210,223,0.68) 50%, rgba(203,210,223,0) 100%)",
              opacity: lineProgress,
            }}
          />

          {/* Exact lockup: "INKTUS — PERPS · SPOT · SWAP · AI AGENT" */}
          <div
            style={{
              display: "flex",
              alignItems: "baseline",
              gap: 18,
              textShadow: "none",
              lineHeight: 1.1,
            }}
          >
            <span
              style={{
                fontFamily: FONTS.sans,
                fontSize: 34,
                fontWeight: 700,
                letterSpacing: "0.14em",
                color: COLORS.bone,
              }}
            >
              INKTUS
            </span>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 24,
                fontWeight: 400,
                color: COLORS.muted,
              }}
            >
              —
            </span>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 22,
                fontWeight: 500,
                letterSpacing: "0.2em",
                color: COLORS.silver,
              }}
            >
              PERPS · SPOT · SWAP · AI AGENT
            </span>
          </div>
        </div>

        {/* Understated domain & chain anchor */}
        <div
          style={{
            marginTop: 48,
            display: "flex",
            alignItems: "center",
            gap: 14,
            padding: "10px 22px",
            borderRadius: 999,
            border: `1px solid ${COLORS.border}`,
            backgroundColor: "rgba(17, 19, 27, 0.72)",
            fontFamily: FONTS.mono,
            fontSize: 15,
            letterSpacing: "0.08em",
            color: COLORS.slate,
            opacity: footerOpacity,
          }}
        >
          <span style={{ color: COLORS.bone, fontWeight: 600 }}>inktus.xyz</span>
          <span style={{ color: COLORS.muted }}>·</span>
          <span>Ink L2</span>
        </div>
      </div>
    </AbsoluteFill>
  );
};
