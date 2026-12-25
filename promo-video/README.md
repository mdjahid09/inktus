# Inktus Launch Video (`promo-video/`)

Clean, minimal 12-second animated launch video built with **Remotion** (`1920x1080`, `60fps`, `720` frames).

## Scenes
- **0–2s (`0–120f`):** Fade + scale-in of the white droplet-swirl Inktus mark and bone-white wordmark, with a thin cool-silver divider drawing symmetrically outward.
- **2–6s (`120–360f`):** Midnight Obsidian Perps / Spot terminal preview with progressively drawn candlesticks, gentle live mark pulse, orderbook depth, and animated `10x` leverage ticket.
- **6–9s (`360–540f`):** Single-popup wallet connect confirmation (`0xE9a4...A226`) transitioning smoothly into a direct Ink DEX Uniswap v4 swap (`0.50 ETH → 765.10 USDC`).
- **9–12s (`540–720f`):** Institutional outro lockup: `INKTUS — PERPS · SPOT · SWAP · AI AGENT`.

## Commands
Run inside `promo-video/`:

```powershell
# Interactive Studio preview
npx.cmd remotion studio src/index.ts

# Render 1080p60 H.264 MP4
npm.cmd run render

# Render muted variant (disables audio layer)
npm.cmd run render:muted

# Render a single preview still
npm.cmd run still

# TypeScript check
npm.cmd run typecheck
```

## Replacing Placeholder Audio
Placeholder WAV files are wired in `src/audio/AudioLayer.tsx`:
- `public/audio/ambient-bed.wav` — low ambient bed (auto fade-in / fade-out).
- `public/audio/ui-click.wav` — subtle tactile UI click SFX triggered at frames `186`, `390`, and `488`.

Drop your own mastered audio files at those paths (or toggle `enableAudio: false` via `--props`) without changing any scene timing.
