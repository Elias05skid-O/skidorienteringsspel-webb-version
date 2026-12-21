// The game speeds to choose between in a room and with game controllers, as factors on the speed of the other
// modes (SPEED_FACTOR in race.js). Slow is that speed, normal 9.5 % faster (what was fast before) and fast another
// 15 % faster than normal.
export const GAME_SPEEDS = {
  slow: { key: 'slow', name: 'Långsam', factor: 1 },
  normal: { key: 'normal', name: 'Normal', factor: 1.15 / 1.05 },
  fast: { key: 'fast', name: 'Snabb', factor: 1.15 / 1.05 * 1.15 },
};

/** The game speed with this key, or normal. */
export function gameSpeed(key) {
  return GAME_SPEEDS[key] ?? GAME_SPEEDS.normal;
}
