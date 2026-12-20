// The gadgets a player can get at controls when the race is played with gadgets. Each gadget is one entry:
//
//   id      sent to the others, never shown
//   symbol  shown in the gadget field
//   name    shown to the players
//   use(game)              what happens when the player uses it
//   hit(game, fromName)    what happens on another player's device when it reaches them (for gadgets that
//                          affect others; game.sendGadget(id, playerId) sends it there)
//
// `game` is what the race offers the gadgets (see onlineGame.js):
//   game.addSpeedEffect(factor, seconds, name)  makes this player faster or slower for a while
//   game.leaderOtherThanMe()                    the id of the player in the lead, not counting this one
//   game.sendGadget(gadgetId, playerId)          sends this gadget to another player ('all' = everyone else)
//   game.notify(text)                           a short message on the screen
//
// These two are a start; more are added here.

export const GADGETS = [
  {
    id: 'turbo',
    symbol: '⚡',
    name: 'Turbo',
    use(game) {
      game.addSpeedEffect(1.6, 3, 'Turbo');
      game.notify('Turbo!');
    },
  },
  {
    id: 'snowball',
    symbol: '❄️',
    name: 'Snöboll',
    use(game) {
      const target = game.leaderOtherThanMe();
      if (target) {
        game.sendGadget('snowball', target);
        game.notify('Snöbollen är kastad mot den som leder!');
      } else game.notify('Ingen att kasta på');
    },
    hit(game, fromName) {
      game.addSpeedEffect(0.6, 3, 'Snöboll');
      game.notify(`Träffad av en snöboll från ${fromName}!`);
    },
  },
];

export const gadgetById = (id) => GADGETS.find((g) => g.id === id);

export function randomGadget() {
  return GADGETS[Math.floor(Math.random() * GADGETS.length)];
}

/** The player in the lead: most controls taken, and the earliest at the last of them. */
export function leaderOf(players, stateOf) {
  let best = null;
  for (const p of players) {
    const s = stateOf(p);
    if (!s) continue;
    const n = s.punchTimes.length;
    const last = n ? s.punchTimes[n - 1] : 0;
    if (!best || n > best.n || (n === best.n && last < best.last)) best = { id: p.id, n, last };
  }
  return best?.id ?? null;
}
