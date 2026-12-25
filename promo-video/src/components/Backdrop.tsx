import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { COLORS, VIDEO_DURATION_IN_FRAMES } from "../theme";

/**
 * Midnight Obsidian studio canvas with understated deep-slate lighting,
 * subtle silver architectural framing, and zero loud neon glow.
 */
export const Backdrop: React.FC = () => {
  const frame = useCurrentFrame();

  // Gentle, slow atmospheric light drift across the 12-second runtime
  const lightX = interpolate(frame, [0, VIDEO_DURATION_IN_FRAMES], [46, 54]);
  const lightY = interpolate(frame, [0, VIDEO_DURATION_IN_FRAMES], [22, 30]);

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bgBase, overflow: "hidden" }}>
      {/* Soft top-center cool slate key light (strictly restrained) */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `radial-gradient(ellipse 68% 48% at ${lightX}% ${lightY}%, rgba(148, 163, 196, 0.085) 0%, rgba(20, 24, 36, 0.22) 48%, rgba(7, 7, 11, 0) 78%)`,
        }}
      />

      {/* Deep obsidian corner vignette for institutional depth */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(circle at 50% 50%, rgba(7, 7, 11, 0) 52%, rgba(2, 3, 6, 0.72) 100%)",
        }}
      />

      {/* Ultra-subtle architectural hairline inner frame (1px cool silver) */}
      <div
        style={{
          position: "absolute",
          inset: 38,
          borderRadius: 20,
          border: "1px solid rgba(212, 218, 230, 0.055)",
          pointerEvents: "none",
        }}
      />

      {/* Subtle top-edge specular silver accent */}
      <div
        style={{
          position: "absolute",
          top: 38,
          left: "24%",
          right: "24%",
          height: 1,
          background: COLORS.silverHairline,
          opacity: 0.45,
          pointerEvents: "none",
        }}
      />
    </AbsoluteFill>
  );
};
