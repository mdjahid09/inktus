import React from "react";
import { Audio, Sequence, interpolate, staticFile, useVideoConfig } from "remotion";
import { VIDEO_DURATION_IN_FRAMES } from "../theme";

export interface AudioLayerProps {
  /** Toggle audio tracks on/off (default true). Replace files in public/audio/ to customize. */
  enableAudio?: boolean;
  /** Ambient bed base gain (0..1). */
  ambientVolume?: number;
  /** Subtle UI click SFX gain (0..1). */
  sfxVolume?: number;
}

/**
 * Timed UI interaction click cues aligned to exact visual beats (60fps):
 * - Frame 186 (3.1s): Timeframe / leverage focus in Terminal preview
 * - Frame 390 (6.5s): Single-popup wallet connect confirmation
 * - Frame 488 (8.13s): Ink DEX swap confirmation click
 */
const UI_CLICK_FRAMES = [186, 390, 488] as const;

/**
 * Placeholder audio hooks for low ambient bed + subtle UI click SFX.
 * Swap `public/audio/ambient-bed.wav` and `public/audio/ui-click.wav` with your final mastered tracks anytime.
 */
export const AudioLayer: React.FC<AudioLayerProps> = ({
  enableAudio = true,
  ambientVolume = 0.42,
  sfxVolume = 0.55,
}) => {
  const { fps } = useVideoConfig();

  if (!enableAudio) return null;

  return (
    <>
      {/* Low ambient midnight obsidian bed with smooth fade-in and fade-out */}
      <Audio
        src={staticFile("audio/ambient-bed.wav")}
        volume={(f) => {
          const fadeIn = interpolate(f, [0, fps * 1.2], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          const fadeOut = interpolate(
            f,
            [VIDEO_DURATION_IN_FRAMES - fps * 1.5, VIDEO_DURATION_IN_FRAMES],
            [1, 0],
            { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
          );
          return ambientVolume * fadeIn * fadeOut;
        }}
      />

      {/* Subtle UI click SFX cues */}
      {UI_CLICK_FRAMES.map((frame) => (
        <Sequence key={frame} from={frame} durationInFrames={18}>
          <Audio src={staticFile("audio/ui-click.wav")} volume={sfxVolume} />
        </Sequence>
      ))}
    </>
  );
};
