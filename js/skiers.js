// The skiers to choose between in "Välj spelare". Each is the standard skier with some abilities changed: a
// factor on the speed, 1.1 = 10 % faster and 0.9 = 10 % slower (see profile.js for the abilities). Add a skier
// by adding a line here; nothing else needs to change.
import { makeProfile, STANDARD_PROFILE } from './profile.js';

export const SKIERS = [
  makeProfile({ id: 'elias', name: 'Elias' }),
  makeProfile({ id: 'albin', name: 'Albin' }),
  makeProfile({ id: 'ulf', name: 'Ulf' }),
  makeProfile({ id: 'sofia', name: 'Sofia' }),
];

/** The abilities in the order and with the words shown to the players. */
const ABILITIES = [['wide', 'brett spår'], ['narrow', 'smalt spår'], ['offTrail', 'utanför spår'],
  ['uphill', 'uppför'], ['downhill', 'nedför']];

/** What a skier is better or worse at, such as ["+10 % uppför", "−5 % nedför"]; empty for the standard skier. */
export function describeSkier(profile) {
  return ABILITIES.filter(([key]) => profile[key] !== STANDARD_PROFILE[key]).map(([key, words]) => {
    const percent = Math.round((profile[key] - 1) * 100);
    return `${percent > 0 ? '+' : '−'}${Math.abs(percent)} % ${words}`;
  });
}

/** The name shown for a player: the chosen skier's, or the player's own without a chosen skier. */
export function displayName(player) {
  return player.profile && player.profile.id !== STANDARD_PROFILE.id ? player.profile.name : player.name;
}
