import React from "react";
import { Composition } from "remotion";
import { InktusLaunch, type InktusLaunchProps } from "./InktusLaunch";
import {
  VIDEO_DURATION_IN_FRAMES,
  VIDEO_FPS,
  VIDEO_HEIGHT,
  VIDEO_WIDTH,
} from "./theme";

export const RemotionRoot: React.FC = () => {
  const defaultProps: InktusLaunchProps = {
    enableAudio: true,
    ambientVolume: 0.42,
    sfxVolume: 0.55,
  };

  return (
    <Composition
      id="InktusLaunch"
      component={InktusLaunch}
      durationInFrames={VIDEO_DURATION_IN_FRAMES}
      fps={VIDEO_FPS}
      width={VIDEO_WIDTH}
      height={VIDEO_HEIGHT}
      defaultProps={defaultProps}
    />
  );
};
