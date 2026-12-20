// The rules of a race on several devices.
export const ONLINE_RULES = Object.freeze({
  /** Players in one room, the leader included. */
  maxPlayers: 8,
  /** From when the leader starts until everyone may ski. */
  countdownSeconds: 3,
  /** How often each device tells the others where its skier is. */
  sendEveryMs: 100,

  // With gadgets (the leader chooses when choosing the course):
  // Which controls give gadgets: chooseGadgetControls in gadgets.js. A player gets one there if the gadget
  // field is empty.
  /** The boost: how long it lasts and how much faster, in real seconds. */
  boostSeconds: 5,
  boostFactor: 1.5,
  /** How long the boost takes to charge, in real seconds. */
  boostChargeSeconds: 30,
});
