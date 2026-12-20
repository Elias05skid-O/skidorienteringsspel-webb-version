// Knuffa: close to another player, as when skiing side by side, a player can tap the push button again and
// again. Each tap has a small chance to push the nearest one over. The one pushed falls and lies still for a
// few seconds, and may break a pole or a ski, which makes them slower for the rest of the race.
//
// The one who pushes only sends { type: 'push' }; the one pushed rolls the dice for the fall, so it is decided
// in one place, and tells the pusher how it went with { type: 'fell', seconds, pole, ski }.

export const PUSH_RULES = {
  /** How close the nearest other player must be, in meters. */
  meters: 10,
  /** The chance that one tap pushes them over. */
  chance: 0.15,
  /** Taps closer together than this, in milliseconds, count as one. */
  tapGapMs: 250,
  /** The one pushed lies still for this many whole seconds, from the least to the most. */
  fallSeconds: [1, 5],
  /** The chance to break a pole, and a ski, in one fall. */
  poleChance: 1 / 4,
  skiChance: 1 / 10,
};

/** How fast one skis with what is broken: 7 % slower with a pole, 20 % with a ski, half the speed with both. */
export function brokenFactor(broken) {
  if (broken.pole && broken.ski) return 0.5;
  if (broken.ski) return 0.8;
  if (broken.pole) return 0.93;
  return 1;
}

/** What broke, for messages: such as "staven gick av", or '' for nothing. */
export function brokenText(pole, ski) {
  if (pole && ski) return 'både staven och skidan gick av';
  if (ski) return 'skidan gick av';
  if (pole) return 'staven gick av';
  return '';
}

/** How one fall goes: { seconds, pole, ski }. */
export function rollFall(random = Math.random) {
  const [least, most] = PUSH_RULES.fallSeconds;
  return {
    seconds: least + Math.floor(random() * (most - least + 1)),
    pole: random() < PUSH_RULES.poleChance,
    ski: random() < PUSH_RULES.skiChance,
  };
}

/**
 * The nearest of the others within reach, or null.
 * @param at this player's place, in map pixels
 * @param others [{ id, position }]
 * @param reach the reach in map pixels
 */
export function nearestWithin(at, others, reach) {
  let best = null;
  let bestDistance = reach;
  for (const other of others) {
    const d = Math.hypot(other.position.x - at.x, other.position.y - at.y);
    if (d <= bestDistance) {
      best = other;
      bestDistance = d;
    }
  }
  return best;
}
