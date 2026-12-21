// Knuffa: close to another player, as when skiing side by side, a player can tap the push button again and
// again. Each tap has a small chance to push the nearest one over. The one pushed falls and lies still for a
// few seconds, and may break a pole or a ski, which makes them slower until they get new ones.
//
// Sno: with something broken the same button steals instead: each tap has a small chance to take the nearest
// one's pole or ski, so the broken one, and the slowness, go over to them. New equipment is also had by passing
// a spare equipment place (spares.js).
//
// The one who taps only sends { type: 'push' } or { type: 'steal', pole, ski } (what is wanted); the other one
// decides what happens, in one place, and answers with { type: 'fell', seconds, pole, ski } or
// { type: 'stolen', pole, ski } (what was taken).

export const PUSH_RULES = {
  /** How close the nearest other player must be, in meters. */
  meters: 10,
  /** The chance that one tap pushes them over. */
  chance: 0.15,
  /** The chance that one tap steals a pole or ski, for one who has a broken one. */
  stealChance: 0.1,
  /** The same from a motionär (trailBots.js), who does not see it coming. */
  botStealChance: 0.25,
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

/** True with a broken pole or ski. */
export function isBroken(broken) {
  return Boolean(broken.pole || broken.ski);
}

/**
 * What a steal takes: what the thief has broken and the other one still has whole.
 * @returns { pole, ski }, both false when there is nothing to take
 */
export function whatToSteal(wanted, broken) {
  return { pole: Boolean(wanted.pole && !broken.pole), ski: Boolean(wanted.ski && !broken.ski) };
}

/** The pole or ski, for messages: such as "staven", or '' for nothing. */
export function gearText(pole, ski) {
  if (pole && ski) return 'staven och skidan';
  if (ski) return 'skidan';
  if (pole) return 'staven';
  return '';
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
