// The rules of a race on several devices. Gadgets at controls and other rules will be added here later.
export const ONLINE_RULES = Object.freeze({
  /** Players in one room, the leader included. */
  maxPlayers: 8,
  /** From when the leader starts until everyone may ski. */
  countdownSeconds: 3,
  /** How often each device tells the others where its skier is. */
  sendEveryMs: 100,
});
