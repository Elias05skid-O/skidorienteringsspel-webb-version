// The game speeds a room's leader chooses between, as factors on the normal speed. Normal is how fast everyone
// skis in the other modes too (SPEED_FACTOR in race.js). Slow is 5 % slower and fast 15 % faster than the
// game was before normal was made 5 % faster.
export const GAME_SPEEDS = {
  slow: { key: 'slow', name: 'Långsam', factor: 0.95 / 1.05 },
  normal: { key: 'normal', name: 'Normal', factor: 1 },
  fast: { key: 'fast', name: 'Snabb', factor: 1.15 / 1.05 },
};

/** The game speed with this key, or normal. */
export function gameSpeed(key) {
  return GAME_SPEEDS[key] ?? GAME_SPEEDS.normal;
}
