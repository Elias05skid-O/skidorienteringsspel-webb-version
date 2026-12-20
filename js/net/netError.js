/** A problem with the network, with a message to show the player. */
export class NetError extends Error {
  /** @param kind 'taken' (the code is used), 'not-found' (no room with the code) or 'network' */
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}
