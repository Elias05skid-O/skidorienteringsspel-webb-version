// The rules of a race on several devices.
export const ONLINE_RULES = Object.freeze({
  /** Players in one room, the leader included. */
  maxPlayers: 8,
  /** From when the leader starts until everyone may ski. */
  countdownSeconds: 3,
  /** How often each device tells the others where its skier is. */
  sendEveryMs: 100,

  // With gadgets (the leader chooses when choosing the course):
  /** A gadget at every this many controls (2 = controls 2, 4, 6 …), if the player has none already. */
  gadgetEvery: 2,
  /** The boost: how long it lasts and how much faster, in real seconds. */
  boostSeconds: 3,
  boostFactor: 1.5,
  /** How long the boost takes to charge, in real seconds. */
  boostChargeSeconds: 20,
});
