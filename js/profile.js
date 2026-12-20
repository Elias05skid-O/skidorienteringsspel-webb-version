// What a skier is good at. Every ability is a factor on the standard skier's speed: 1 is the standard skier,
// 1.1 is 10 % faster and 0.9 is 10 % slower. Later the players can choose a skier who is better at some things
// and worse at others; the race only ever asks profileFactor().

/** The standard skier: as fast as the course's speeds say everywhere. */
export const STANDARD_PROFILE = Object.freeze({
  id: 'standard',
  name: 'Standard',
  /** On wide trails. */
  wide: 1,
  /** On narrow trails. */
  narrow: 1,
  /** Off the trails. */
  offTrail: 1,
  /** Uphill, scaled in with the slope up to FULL_SLOPE. */
  uphill: 1,
  /** Downhill, the same way. */
  downhill: 1,
});

/** At this slope in percent, uphill or downhill counts fully. */
const FULL_SLOPE = 8;

/**
 * Makes a profile from the standard one, with some abilities changed.
 * @param changes such as { id: 'climber', name: 'Klättraren', uphill: 1.1, downhill: 0.95 }
 */
export function makeProfile(changes) {
  return Object.freeze({ ...STANDARD_PROFILE, ...changes });
}

/**
 * How much faster than the standard skier this skier is here.
 * @param profile the skier's profile
 * @param trailKey 'wide', 'narrow' or 'none' (see TrailType in course.js)
 * @param grade the slope in percent in the direction of travel (NaN if unknown)
 * @returns the factor on the speed
 */
export function profileFactor(profile, trailKey, grade) {
  const ground = trailKey === 'wide' ? profile.wide : trailKey === 'narrow' ? profile.narrow : profile.offTrail;
  if (Number.isNaN(grade) || grade === 0) return ground;
  const share = Math.min(1, Math.abs(grade) / FULL_SLOPE);
  const slope = grade > 0 ? profile.uphill : profile.downhill;
  return ground * (1 + (slope - 1) * share);
}

/** A profile as plain data to send to the others, and back. */
export function profileToData(profile) {
  return { ...profile };
}

export function profileFromData(data) {
  return data && typeof data === 'object' ? makeProfile(sanitize(data)) : STANDARD_PROFILE;
}

/** Only known abilities, as numbers within reason: data from others is not trusted. */
function sanitize(data) {
  const clean = {};
  for (const key of Object.keys(STANDARD_PROFILE)) {
    const value = data[key];
    if (typeof STANDARD_PROFILE[key] === 'number' && Number.isFinite(value)) clean[key] = Math.min(2, Math.max(0.5, value));
    else if (typeof STANDARD_PROFILE[key] === 'string' && typeof value === 'string') clean[key] = value.slice(0, 40);
  }
  return clean;
}
