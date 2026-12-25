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
 * Scene 1 (0–2s, 120 frames @ 60fps):
 * Subtle fade + scale-in of the clean white droplet-swirl Inktus logo and bone-white wordmark
 * (zero glow on wordmark), with a thin cool-silver divider line drawing symmetrically outward.
 */
export const IntroScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Gentle damped spring for logo & wordmark entrance
  const enterProgress = spring({
    frame,
    fps,
    config: { damping: 24, stiffness: 90, mass: 0.9 },
    durationInFrames: 48,
  });

  const logoOpacity = interpolate(frame, [0, 32], [0, 1], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const logoScale = interpolate(enterProgress, [0, 1], [0.93, 1]);
  const logoY = interpolate(enterProgress, [0, 1], [14, 0]);

  // Thin silver divider drawing outward from center (frames 28..76)
  const dividerProgress = interpolate(frame, [28, 76], [0, 1], {
    easing: Easing.out(Easing.poly(4)),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const dividerWidth = dividerProgress * 360;

  // Understated subtitle fading in cleanly below divider (frames 46..82)
  const subOpacity = interpolate(frame, [46, 82], [0, 1], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const subY = interpolate(frame, [46, 82], [8, 0], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Clean fade & slight upward glide exit into Scene 2 (frames 102..120)
  const exitOpacity = interpolate(frame, [102, 120], [1, 0], {
    easing: Easing.in(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const exitY = interpolate(frame, [102, 120], [0, -14], {
    easing: Easing.in(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        alignItems: "center",
        justifyContent: "center",
        opacity: exitOpacity,
        transform: `translateY(${exitY}px)`,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
        }}
      >
        {/* Clean white droplet-swirl Inktus mark + bone-white wordmark (strictly zero glow) */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 28,
            opacity: logoOpacity,
            transform: `translateY(${logoY}px) scale(${logoScale})`,
          }}
        >
          <Img
            src={staticFile("inktus-mark.png")}
            style={{
              height: 92,
              width: "auto",
              objectFit: "contain",
              display: "block",
            }}
          />
          <span
            style={{
              fontFamily: FONTS.sans,
              fontSize: 84,
              fontWeight: 700,
              letterSpacing: "-0.035em",
              lineHeight: 1,
              color: COLORS.bone,
              textShadow: "none",
            }}
          >
            Inktus
          </span>
        </div>

        {/* Thin cool-silver divider line drawing symmetrically outward */}
        <div
          style={{
            marginTop: 34,
            height: 1,
            width: dividerWidth,
            background:
              "linear-gradient(90deg, rgba(203,210,223,0) 0%, rgba(203,210,223,0.72) 50%, rgba(203,210,223,0) 100%)",
            opacity: dividerProgress,
          }}
        />

        {/* Minimal tracked subtitle */}
        <div
          style={{
            marginTop: 22,
            fontFamily: FONTS.mono,
            fontSize: 16,
            fontWeight: 500,
            letterSpacing: "0.28em",
            textTransform: "uppercase",
            color: COLORS.slate,
            opacity: subOpacity,
            transform: `translateY(${subY}px)`,
          }}
        >
          INK L2 TRADING TERMINAL
        </div>
      </div>
    </AbsoluteFill>
  );
};
