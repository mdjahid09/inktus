import React from "react";
import { AbsoluteFill, Sequence } from "remotion";
import { AudioLayer, type AudioLayerProps } from "./audio/AudioLayer";
import { Backdrop } from "./components/Backdrop";
import { IntroScene } from "./scenes/IntroScene";
import { OutroScene } from "./scenes/OutroScene";
import { TerminalScene } from "./scenes/TerminalScene";
import { WalletSwapScene } from "./scenes/WalletSwapScene";
import { SCENE } from "./theme";

export type InktusLaunchProps = AudioLayerProps;

/**
 * Main 12-second (720f @ 60fps, 1920x1080) Inktus Launch Composition.
 * - 0–2s:   Intro logo + wordmark + silver divider
 * - 2–6s:   Perps & Spot terminal preview with gently pulsing candlesticks
 * - 6–9s:   Single-popup wallet connect -> Ink DEX Swap confirmation
 * - 9–12s:  Clean outro lockup ("INKTUS — PERPS · SPOT · SWAP · AI AGENT")
 */
export const InktusLaunch: React.FC<InktusLaunchProps> = ({
  enableAudio = true,
  ambientVolume = 0.42,
  sfxVolume = 0.55,
}) => {
  return (
    <AbsoluteFill>
      <Backdrop />

      <Sequence from={SCENE.introStart} durationInFrames={SCENE.introDuration} name="01 Intro">
        <IntroScene />
      </Sequence>

      <Sequence
        from={SCENE.terminalStart}
        durationInFrames={SCENE.terminalDuration}
        name="02 Perps & Spot Terminal"
      >
        <TerminalScene />
      </Sequence>

      <Sequence
        from={SCENE.walletSwapStart}
        durationInFrames={SCENE.walletSwapDuration}
        name="03 Wallet Connect & Ink DEX Swap"
      >
        <WalletSwapScene />
      </Sequence>

      <Sequence from={SCENE.outroStart} durationInFrames={SCENE.outroDuration} name="04 Outro Lockup">
        <OutroScene />
      </Sequence>

      <AudioLayer
        enableAudio={enableAudio}
        ambientVolume={ambientVolume}
        sfxVolume={sfxVolume}
      />
    </AbsoluteFill>
  );
};
