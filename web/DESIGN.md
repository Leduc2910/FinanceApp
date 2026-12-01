# Design

## Design direction

<!-- uiux-orchestrator: style=warm-humanist+native-clean; scope=app; confirmed=2026-12-01 -->
Style: Warm Humanist + Native Clean · confident · color light and dark (teal accent, system default) · motion quiet with playful micro-bounce. Chosen by the user; ask for a new style to change it.

## Tokens (see src/styles.scss)
- Light: `--bg` #fbf7f1 cream → `--card` white → `--card-2` #f5efe6 tinted wells; soft warm shadows.
- Dark (`[data-theme='dark']`): warm night — `--bg` #15110e → `--card` #1f1a15 → `--card-2` #2a231c; lighter accent/semantic colors.
- Text ≥ 4.5:1 in both themes; income green / expense red keep fixed meanings and are paired with +/− signs.
- Accent teal (light #0b7f74, dark #5eddcf). Radii 10 / 14 / 22px, pill buttons and chips.
- Font Nunito (rounded, Vietnamese support). Numbers use tabular figures.
- Icons: duotone (soft fill on closed shapes, 2.1 stroke) in pastel bubbles that tilt on hover; bubble tint is theme-aware (`--ico-*`).
- Theme: Light / Dark / System in Settings → Giao diện, the top-bar toggle and Ctrl+K.
