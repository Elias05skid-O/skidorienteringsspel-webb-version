// The gadgets a player can get at the blinking controls when the race is played with gadgets. Each gadget is
// one entry:
//
//   id           sent to the others, never shown
//   symbol       shown in the gadget field and the list
//   name         shown to the players
//   description  what it does, for the list of gadgets
//   weight(place, players)  how likely it is to be the one given, for a player in this place (1 = in the
//                lead); 0 = never. The chances are the weights against each other.
//   use(game)    what happens when the player uses it
//   hit(game, fromName)  for gadgets that reach other players: what happens on their device
//
// `game` is what the race offers the gadgets (see onlineGame.js):
//   game.addSpeedEffect(factor, seconds, name)  makes this player faster or slower for a while
//   game.addFadingSpeedEffect(factor, s, name)  the same, fading from factor down to nothing over the time
//   game.holdStill(seconds)                     stops this player, who cannot move for a while
//   game.after(seconds, action)                 does something a little later (not if the race has ended)
//   game.showTimer(symbol, seconds)             shows the symbol with seconds counting down above the field
//   game.startMarking(kind, seconds)            leaves a line on the map for everyone (kinds: see marks.js)
//   game.leaderOtherThanMe()                    the id of the player in the lead, not counting this one
//   game.sendGadget(gadgetId, playerId)          sends this gadget to another player ('all' = everyone else)
//   game.notify(text, seconds)                  a short message on the screen (seconds: how long, if not short)

export const GADGETS = [
  {
    id: 'poop',
    symbol: '💩',
    name: 'Bajsa i spåret',
    description: 'I 7 sekunder lämnar du ett brunt streck efter dig som alla ser. Den som åker in i det får '
      + 'halva farten, och det sitter i 3 sekunder efter att man har kommit ur det. Strecket ligger kvar '
      + 'resten av loppet.',
    weight: () => 1,
    use(game) {
      game.startMarking('poop', 7);
      game.notify('Du bajsar i spåret i 7 sekunder!');
    },
  },
  {
    id: 'frans',
    symbol: '🚜',
    name: 'Frans Wickbom kör upp spår',
    description: 'I 20 sekunder kör du upp ett nytt spår där du genar, och åker där lika fort som på smalt '
      + 'spår. Spåret blir grönt streckat och alla kan åka på det resten av loppet.',
    weight: () => 1,
    use(game) {
      game.startMarking('track', 20);
      game.notify('Frans Wickbom kör upp spår i 20 sekunder!');
    },
  },
  {
    id: 'wax',
    symbol: '🎿',
    name: 'Valla skidorna med fluor',
    description: 'Du stannar i 2 sekunder och vallar skidorna. Sedan går det 70 % fortare, och det avtar sakta '
      + 'under en minut tills det är som vanligt igen.',
    weight: () => 1,
    use(game) {
      game.holdStill(2);
      game.notify('Du stannar och vallar skidorna med fluor …', 2);
      game.showTimer('🎿', 2);
      game.after(2, () => {
        game.addFadingSpeedEffect(1.7, 60, 'Fluor');
        game.showTimer('🎿', 60);
        game.notify('Skidorna glider som aldrig förr! +70 %, avtar under en minut');
      });
    },
  },
  {
    id: 'brake',
    symbol: '🛑',
    name: 'Bromsslada',
    description: 'I 20 sekunder går du 10 % långsammare, men spåret du åker i förstörs: det blir gult, och för '
      + 'de andra är det som om det inte fanns något spår där – de får genfart.',
    weight: () => 1,
    use(game) {
      game.addSpeedEffect(0.9, 20, 'Bromsslada');
      game.startMarking('erased', 20);
      game.notify('Bromsslada! Du förstör spåret bakom dig i 20 sekunder');
    },
  },
  {
    id: 'snowball',
    symbol: '❄️',
    name: 'Snöboll',
    description: 'Kastas på den som leder, som stannar och inte kan röra sig på 5 sekunder. Den som själv leder '
      + 'kan inte få snöbollen.',
    weight: (place) => (place === 1 ? 0 : 1),
    use(game) {
      const target = game.leaderOtherThanMe();
      if (target) {
        game.sendGadget('snowball', target);
        game.notify('Snöbollen är kastad mot den som leder!');
      } else game.notify('Ingen att kasta på');
    },
    hit(game, fromName) {
      game.holdStill(5);
      game.showTimer('❄️', 5);
      game.notify(`Träffad av en snöboll från ${fromName}! Du står still i 5 sekunder`, 4);
    },
  },
];

export const gadgetById = (id) => GADGETS.find((g) => g.id === id);

/**
 * A gadget for a player in this place, by the gadgets' weights; null if none can be given.
 * @param random a number from 0 up to 1 (for tests)
 */
export function pickGadget(place, players, random = Math.random()) {
  const weighted = GADGETS.map((g) => ({ g, w: Math.max(0, g.weight(place, players)) })).filter((x) => x.w > 0);
  const total = weighted.reduce((sum, x) => sum + x.w, 0);
  let left = random * total;
  for (const x of weighted) {
    left -= x.w;
    if (left < 0) return x.g;
  }
  return weighted.at(-1)?.g ?? null;
}

/**
 * The players in order, first the one in the lead: most controls taken, and the earliest at the last of them.
 * @param stateOf the player's state, or nothing if not known
 */
export function standings(players, stateOf) {
  const known = players.filter((p) => stateOf(p));
  const key = (p) => {
    const t = stateOf(p).punchTimes;
    return [t.length, t.length ? t[t.length - 1] : 0];
  };
  return known.sort((a, b) => {
    const [na, la] = key(a);
    const [nb, lb] = key(b);
    return nb - na || la - lb;
  });
}

/** The player in the lead, or null. */
export function leaderOf(players, stateOf) {
  return standings(players, stateOf)[0]?.id ?? null;
}

/**
 * Which controls give a gadget: about every third, a bit at random, never two in a row and never the last two.
 * @param count how many controls the course has (not counting the finish)
 * @returns control indexes (0 = the first control)
 */
export function chooseGadgetControls(count, random = Math.random) {
  const chosen = [];
  const last = count - 3;
  for (let i = 1 + Math.floor(random() * 2); i <= last; i += 2 + Math.floor(random() * 3)) chosen.push(i);
  return chosen;
}
