// Things that change the skier's speed for a while, such as a boost or, later, gadgets picked up at controls.
// Each effect multiplies the speed by its factor until it runs out, in race seconds.

export class SpeedEffects {
  constructor() {
    this.effects = [];
  }

  /**
   * Adds an effect.
   * @param factor such as 1.3 for 30 % faster, or 0.8 for slower
   * @param seconds how long it lasts, in race seconds
   * @param name what it is, for showing later
   */
  add(factor, seconds, name = '') {
    this.effects.push({ factor, left: seconds, name });
  }

  /**
   * Sets an effect that is kept up as long as something goes on, such as skiing through something: setting it
   * again replaces the one before with the same key instead of adding one more.
   */
  set(key, factor, seconds) {
    this.effects = this.effects.filter((e) => e.key !== key);
    this.effects.push({ factor, left: seconds, name: key, key });
  }

  /**
   * An effect that fades: from factor at the start down to no effect when the time is up, a bit less each
   * moment. Such as 1.7: 70 % faster at first, then less and less.
   */
  addFading(factor, seconds, name = '') {
    this.effects.push({ factor, left: seconds, total: seconds, name, fading: true });
  }

  /** Lets time pass, and drops the effects that ran out. */
  update(seconds) {
    for (const e of this.effects) e.left -= seconds;
    this.effects = this.effects.filter((e) => e.left > 0);
  }

  /** All the effects on now, multiplied together; 1 with none. */
  factor() {
    return this.effects.reduce((product, e) => product * (e.fading ? 1 + (e.factor - 1) * e.left / e.total : e.factor), 1);
  }

  clear() {
    this.effects = [];
  }
}
