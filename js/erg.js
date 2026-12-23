// The SkiErg: the stand-in on the space bar, the 3-second average of the speed, the settings, and the
// Bluetooth connection to the Concept2 PM5 monitor. In the browser the game talks to the monitor itself
// (Web Bluetooth, in Chrome and Edge), so no extra program is needed as in the Mac game.
import { paceText } from './format.js';

/** What the SkiErg says: speed in m/s (2:00 per 500 m is about 4.2) and strokes a minute. */
export const NO_READING = Object.freeze({ metersPerSecond: 0, strokesPerMinute: 0 });

/** Every key press (or tap) is one pull; the speed dies away between pulls. As KeyboardErg.java. */
export class KeyboardErg {
  static STEADY_RATE = 40;
  static STEADY_SPEED = 4.2;
  static FADE_SECONDS = 2.5;
  static PULL = (KeyboardErg.STEADY_SPEED * 60) / (KeyboardErg.STEADY_RATE * KeyboardErg.FADE_SECONDS);
  static MAX_STROKE_SECONDS = 4;

  constructor() {
    this.speed = 0;
    this.speedTime = -1;
    this.lastPull = -1;
    this.strokesPerMinute = 0;
  }

  pull(now) {
    this.fade(now);
    this.speed += KeyboardErg.PULL;
    if (this.lastPull >= 0) {
      const seconds = now - this.lastPull;
      const rate = seconds > 0 && seconds < KeyboardErg.MAX_STROKE_SECONDS ? 60 / seconds : 0;
      this.strokesPerMinute = this.strokesPerMinute === 0 ? rate : this.strokesPerMinute * 0.5 + rate * 0.5;
    }
    this.lastPull = now;
  }

  read(now) {
    this.fade(now);
    const stopped = this.lastPull < 0 || now - this.lastPull > KeyboardErg.MAX_STROKE_SECONDS;
    return { metersPerSecond: this.speed < 0.05 ? 0 : this.speed, strokesPerMinute: stopped ? 0 : this.strokesPerMinute };
  }

  fade(now) {
    if (this.speedTime >= 0) this.speed *= Math.exp(-(now - this.speedTime) / KeyboardErg.FADE_SECONDS);
    this.speedTime = now;
  }
}

/**
 * The SkiErg's speed averaged over the last 3 seconds: the monitor's own speed jumps during each pull, and
 * now and then a reading is plain wrong. As ErgAverage.java.
 */
export class ErgAverage {
  static SECONDS = 3;
  static MAX_METERS_PER_SECOND = 500 / 60;

  constructor() {
    this.samples = [];
  }

  add(now, reading) {
    let speed = reading.metersPerSecond;
    if (!Number.isFinite(speed) || speed > ErgAverage.MAX_METERS_PER_SECOND) {
      speed = this.samples.length === 0 ? 0 : this.samples[this.samples.length - 1].speed;
    }
    this.samples.push({ time: now, speed: Math.max(0, speed), spm: reading.strokesPerMinute });
    const oldest = now - ErgAverage.SECONDS;
    while (this.samples.length > 1 && this.samples[0].time < oldest) this.samples.shift();
    let weighted = 0;
    let total = 0;
    for (let i = 1; i < this.samples.length; i++) {
      const seconds = this.samples[i].time - this.samples[i - 1].time;
      weighted += this.samples[i - 1].speed * seconds;
      total += seconds;
    }
    const last = this.samples[this.samples.length - 1];
    const average = total > 0 ? weighted / total : last.speed;
    return { metersPerSecond: average < 0.05 ? 0 : average, strokesPerMinute: last.spm };
  }

  clear() {
    this.samples = [];
  }
}

/** How much faster than the pulling the skier goes on the map. As ErgSettings.java. */
/** The SkiErg boosts to choose between, in percent: 0, 5, 10 ... 500 (six times as fast). The Mac game goes to 300. */
export const BOOST_STEPS = Array.from({ length: 101 }, (_, i) => i * 5);

export function describeBoost(percent) {
  const onMap = (500 / 120) * (1 + percent / 100);
  const speed = percent === 0 ? 'Verklig fart' : `+${percent} %`;
  return `${speed}: 2:00 på SkiErgen blir ${paceText(onMap)} /500 m på kartan`;
}

// ---------------------------------------------------------------- Bluetooth

const DISCOVERY_SERVICE = 'ce060000-43e5-11e4-916c-0800200c9a66';
const ROWING_SERVICE = 'ce060030-43e5-11e4-916c-0800200c9a66';
const ADDITIONAL_STATUS = 'ce060032-43e5-11e4-916c-0800200c9a66';
/** A reading older than this, in seconds, is not shown any more. */
const READING_SECONDS = 3;
const RECONNECT_SECONDS = 3;

export const ErgState = {
  DISCONNECTED: 'DISCONNECTED',
  CONNECTING: 'CONNECTING',
  CONNECTED: 'CONNECTED',
};

const seconds = () => performance.now() / 1000;

/** The one SkiErg connection of the game, kept while the player moves between screens and races. */
class ErgBluetooth {
  constructor() {
    this.state = ErgState.DISCONNECTED;
    this.device = null;
    this.name = null;
    this.problem = null;
    this.latest = NO_READING;
    this.latestTime = -Infinity;
    this.listeners = new Set();
    this.wanted = false;
    this.demoTimer = null;
  }

  /** Whether this browser can talk Bluetooth with the SkiErg. */
  get supported() {
    return isDemo() || (typeof navigator !== 'undefined' && !!navigator.bluetooth);
  }

  /** Why not, in words for the player. */
  get unsupportedText() {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (ios) return 'iPhone och iPad kan inte ansluta SkiErgen från en webbsida. Spela med Drag-knappen, eller använd Chrome på en dator eller Android.';
    return 'Den här webbläsaren kan inte ansluta SkiErgen. Använd Chrome eller Edge.';
  }

  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  changed() {
    for (const listener of this.listeners) listener();
  }

  /** The latest reading, or nothing if there has been none for a while. */
  reading() {
    return this.state === ErgState.CONNECTED && seconds() - this.latestTime <= READING_SECONDS
      ? this.latest : NO_READING;
  }

  /** Lets the player pick the monitor in the browser's list and connects to it. Call from a click. */
  async choose() {
    if (isDemo()) {
      this.startDemo();
      return;
    }
    if (!navigator.bluetooth) {
      this.problem = this.unsupportedText;
      this.changed();
      return;
    }
    let device;
    try {
      device = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: 'PM5' }, { services: [DISCOVERY_SERVICE] }],
        optionalServices: [DISCOVERY_SERVICE, ROWING_SERVICE],
      });
    } catch (e) {
      // The player closed the list without choosing: nothing went wrong.
      if (e.name !== 'NotFoundError') {
        this.problem = explain(e);
        this.changed();
      }
      return;
    }
    this.disconnect();
    this.device = device;
    this.name = device.name || 'PM5';
    this.wanted = true;
    device.addEventListener('gattserverdisconnected', () => this.lost());
    await this.connect();
  }

  async connect() {
    if (!this.device || !this.wanted) return;
    this.state = ErgState.CONNECTING;
    this.problem = null;
    this.changed();
    try {
      const server = await this.device.gatt.connect();
      const service = await server.getPrimaryService(ROWING_SERVICE);
      const status = await service.getCharacteristic(ADDITIONAL_STATUS);
      status.addEventListener('characteristicvaluechanged', (event) => this.read(event.target.value));
      await status.startNotifications();
      if (!this.wanted) return;
      this.state = ErgState.CONNECTED;
      this.changed();
    } catch (e) {
      this.problem = explain(e);
      this.state = ErgState.CONNECTING;
      this.changed();
      setTimeout(() => this.connect(), RECONNECT_SECONDS * 1000);
    }
  }

  /** The monitor dropped out: connect again by itself, as the Mac game does. */
  lost() {
    if (!this.wanted) return;
    this.state = ErgState.CONNECTING;
    this.changed();
    setTimeout(() => this.connect(), RECONNECT_SECONDS * 1000);
  }

  /** Byte 3–4: speed in 0.001 m/s (least significant byte first); byte 5: strokes a minute. */
  read(value) {
    if (value.byteLength < 6) return;
    this.latest = {
      metersPerSecond: (value.getUint8(3) | (value.getUint8(4) << 8)) / 1000,
      strokesPerMinute: value.getUint8(5),
    };
    this.latestTime = seconds();
    this.changed();
  }

  disconnect() {
    this.wanted = false;
    clearInterval(this.demoTimer);
    this.demoTimer = null;
    if (this.device?.gatt?.connected) this.device.gatt.disconnect();
    this.state = ErgState.DISCONNECTED;
    this.problem = null;
    this.changed();
  }

  /** A made-up SkiErg (add ?skierg=demo to the address), to try the game without one. */
  startDemo() {
    this.disconnect();
    this.wanted = true;
    this.name = 'PM5 430000001 Ski (demo)';
    this.state = ErgState.CONNECTED;
    const startedAt = seconds();
    this.demoTimer = setInterval(() => {
      const t = seconds() - startedAt;
      const inPull = (t % 1.5) / 1.5;
      this.read(new DataView(Uint8Array.from((() => {
        const speed = Math.round((inPull < 0.35 ? 6.2 : 3.1) * 1000);
        return [0, 0, 0, speed & 255, speed >> 8, 40];
      })()).buffer));
    }, 100);
    this.changed();
  }
}

export function isDemo() {
  return new URLSearchParams(location.search).get('skierg') === 'demo';
}

function explain(error) {
  const text = `${error.name || ''}: ${error.message || error}`.toLowerCase();
  if (text.includes('security') || text.includes('permission') || text.includes('denied')) {
    return 'Webbläsaren fick inte använda Bluetooth. Tillåt Bluetooth för sidan och försök igen.';
  }
  if (text.includes('adapter') || text.includes('bluetooth is') || text.includes('not available')) {
    return 'Bluetooth är avstängt på enheten. Slå på det och försök igen.';
  }
  return 'Kunde inte ansluta: ' + (error.message || error);
}

export const bluetooth = new ErgBluetooth();
