export const VIDEO_FPS = 60;
export const VIDEO_WIDTH = 1920;
export const VIDEO_HEIGHT = 1080;
export const VIDEO_DURATION_IN_FRAMES = 720; // 12 seconds @ 60fps

export const SCENE = {
  introStart: 0,
  introDuration: 120, // 0–2s

  terminalStart: 120,
  terminalDuration: 240, // 2–6s

  walletSwapStart: 360,
  walletSwapDuration: 180, // 6–9s

  outroStart: 540,
  outroDuration: 180, // 9–12s
} as const;

export const COLORS = {
  bgBase: "#07070B",
  bgSurface: "#0B0C11",
  bgElevated: "#11131B",
  bgWell: "#161924",
  bone: "#F4F4F6",
  white: "#FFFFFF",
  silver: "#CBD2DF",
  slate: "#8E95A5",
  muted: "#5A6172",
  border: "rgba(212, 218, 230, 0.11)",
  borderStrong: "rgba(212, 218, 230, 0.24)",
  silverHairline:
    "linear-gradient(90deg, rgba(212,218,230,0) 0%, rgba(212,218,230,0.48) 50%, rgba(212,218,230,0) 100%)",
  up: "#34D399",
  upSoft: "rgba(52, 211, 153, 0.12)",
  down: "#F87171",
  downSoft: "rgba(248, 113, 113, 0.12)",
} as const;

export const FONTS = {
  sans: '"Inter", "SF Pro Display", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif',
  mono: '"JetBrains Mono", "SF Mono", "Cascadia Code", Consolas, monospace',
} as const;
