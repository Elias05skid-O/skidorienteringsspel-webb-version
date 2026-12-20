// The skier: where they are, which way they go, how fast, and the tail of the last 30 seconds (like in
// Livelox). Positions in map pixels, times in race seconds. A port of Skier.java.
export const TAIL_SECONDS = 30;
const SPEED_UP_SECONDS = 1.5;
const SLOW_DOWN_SECONDS = 0.6;
const TAIL_STEP_SECONDS = 0.2;
/** With a game controller: how quickly the skier glides to a lower speed with less gas, in seconds. */
const GLIDE_SECONDS = 2.5;
/** With a game controller: how quickly the skier stops with the brake fully pressed, in seconds. */
const BRAKE_SECONDS = 0.35;

export class Skier {
  constructor(start, heading = 0) {
    this.x = start.x;
    this.y = start.y;
    this.heading = heading;
    this.speedKmh = 0;
    this.raceSeconds = 0;
    this.tail = [{ x: start.x, y: start.y, time: 0 }];
  }

  get position() {
    return { x: this.x, y: this.y };
  }

  /** Steers in a direction (0, 0 slows down) at the speed the skier can hold here. */
  advance(dirX, dirY, targetKmh, seconds, metersPerPixel, mapWidth, mapHeight) {
    const steering = dirX !== 0 || dirY !== 0;
    if (steering) this.heading = Math.atan2(dirX, -dirY);
    const pixels = this.changeSpeed(steering ? targetKmh : 0, seconds, metersPerPixel);
    this.x = Math.max(0, Math.min(mapWidth - 1, this.x + Math.sin(this.heading) * pixels));
    this.y = Math.max(0, Math.min(mapHeight - 1, this.y - Math.cos(this.heading) * pixels));
    this.passTime(seconds);
  }

  /**
   * As with a game controller: speeds up towards the speed the gas gives, glides slowly down to it with less
   * gas, and stops quicker the harder the brake is pressed. A direction of (0, 0) keeps the heading.
   */
  drive(dirX, dirY, targetKmh, brake, seconds, metersPerPixel, mapWidth, mapHeight) {
    if (dirX !== 0 || dirY !== 0) this.heading = Math.atan2(dirX, -dirY);
    const timeConstant = targetKmh > this.speedKmh ? SPEED_UP_SECONDS : GLIDE_SECONDS;
    this.speedKmh += (targetKmh - this.speedKmh) * (1 - Math.exp(-seconds / timeConstant));
    if (brake > 0) this.speedKmh *= Math.exp(-seconds * brake / BRAKE_SECONDS);
    if (targetKmh <= 0 && this.speedKmh < 0.3) this.speedKmh = 0;
    const pixels = (this.speedKmh / 3.6) * seconds / metersPerPixel;
    this.x = Math.max(0, Math.min(mapWidth - 1, this.x + Math.sin(this.heading) * pixels));
    this.y = Math.max(0, Math.min(mapHeight - 1, this.y - Math.cos(this.heading) * pixels));
    this.passTime(seconds);
  }

  /** Speeds up or slows down towards a speed; returns how far the skier goes, in map pixels. */
  changeSpeed(targetKmh, seconds, metersPerPixel) {
    const timeConstant = targetKmh > 0 ? SPEED_UP_SECONDS : SLOW_DOWN_SECONDS;
    this.speedKmh += (targetKmh - this.speedKmh) * (1 - Math.exp(-seconds / timeConstant));
    if (targetKmh <= 0 && this.speedKmh < 0.3) this.speedKmh = 0;
    return (this.speedKmh / 3.6) * seconds / metersPerPixel;
  }

  /** Sets the speed exactly (the SkiErg); returns how far the skier goes, in map pixels. */
  holdSpeed(kmh, seconds, metersPerPixel) {
    this.speedKmh = Math.max(0, kmh);
    return (this.speedKmh / 3.6) * seconds / metersPerPixel;
  }

  moveTo(position, heading, seconds) {
    this.x = position.x;
    this.y = position.y;
    this.heading = heading;
    this.passTime(seconds);
  }

  halt() {
    this.speedKmh = 0;
  }

  passTime(seconds) {
    this.raceSeconds += seconds;
    if (this.raceSeconds - this.tail[this.tail.length - 1].time >= TAIL_STEP_SECONDS) {
      this.tail.push({ x: this.x, y: this.y, time: this.raceSeconds });
    }
    while (this.tail.length > 1 && this.tail[0].time < this.raceSeconds - TAIL_SECONDS) this.tail.shift();
  }

  /** Where the skier has been, oldest first, ending at the current position. */
  tailPoints() {
    return [...this.tail, { x: this.x, y: this.y, time: this.raceSeconds }];
  }
}
