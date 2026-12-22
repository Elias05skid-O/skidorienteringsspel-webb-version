// Game controllers (Xbox controllers and others) through the browser's Gamepad API, as Gamepads.java and
// GamepadPlayer.java in the Mac game. The browser only shows a controller to the page after a button on it has
// been pressed while the page is open.

/** At most this many players. */
export const MAX_PADS = 8;

/** The buttons, named as on an Xbox controller, in the browser's standard layout. */
export const Button = {
  A: 0, B: 1, X: 2, Y: 3, LEFT_BUMPER: 4, RIGHT_BUMPER: 5, VIEW: 8, MENU: 9,
  DPAD_UP: 12, DPAD_DOWN: 13, DPAD_LEFT: 14, DPAD_RIGHT: 15,
};
const LEFT_TRIGGER = 6;
const RIGHT_TRIGGER = 7;

/** A stick closer to the middle than this counts as let go. */
const STICK_DEAD_ZONE = 0.25;
/** A trigger pressed less than this counts as let go. */
const TRIGGER_DEAD_ZONE = 0.05;
/** In menus, a stick or trigger counts as pushed this far. */
const MENU_PUSH = 0.5;

/** True if this browser can read game controllers. */
export const supported = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function';

/**
 * The controllers connected now, as they are at this moment.
 * @returns {{index:number, name:string, pressed:Set<number>, leftX:number, leftY:number, rightX:number,
 *   rightY:number, leftTrigger:number, rightTrigger:number}[]}
 */
export function readPads() {
  if (!supported) return [];
  const found = [];
  for (const g of navigator.getGamepads()) {
    if (!g || !g.connected) continue;
    const pressed = new Set();
    g.buttons.forEach((b, i) => { if (b.pressed && i !== LEFT_TRIGGER && i !== RIGHT_TRIGGER) pressed.add(i); });
    const value = (i) => (g.buttons[i] ? g.buttons[i].value : 0);
    found.push({
      index: g.index,
      name: padName(g.id),
      pressed,
      leftX: g.axes[0] ?? 0,
      leftY: g.axes[1] ?? 0,
      rightX: g.axes[2] ?? 0,
      rightY: g.axes[3] ?? 0,
      leftTrigger: value(LEFT_TRIGGER),
      rightTrigger: value(RIGHT_TRIGGER),
    });
  }
  return found;
}

/** A shorter name: browsers add the vendor and product numbers, such as "(STANDARD GAMEPAD Vendor: 045e …)". */
function padName(id) {
  const name = id.replace(/\(.*?\)/g, '').replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '').trim();
  return name || 'Kontroll';
}

/** A stick axis with the dead zone taken away, from -1 to 1. */
export function axis(value) {
  const size = Math.abs(value);
  if (size < STICK_DEAD_ZONE) return 0;
  return Math.sign(value) * Math.min(1, (size - STICK_DEAD_ZONE) / (1 - STICK_DEAD_ZONE));
}

/** A trigger with the dead zone taken away, from 0 to 1. */
export function trigger(value) {
  return value < TRIGGER_DEAD_ZONE ? 0 : Math.min(1, (value - TRIGGER_DEAD_ZONE) / (1 - TRIGGER_DEAD_ZONE));
}

/** Up (-1), down (1) or neither (0) on the D-pad or the left stick. */
function vertical(p) {
  const up = p.pressed.has(Button.DPAD_UP);
  const down = p.pressed.has(Button.DPAD_DOWN);
  if (up !== down) return up ? -1 : 1;
  return p.leftY <= -MENU_PUSH ? -1 : p.leftY >= MENU_PUSH ? 1 : 0;
}

/**
 * One player's controller, read once a frame with poll(), as steering for the free mode:
 * left stick (or D-pad) = the way to ski on the screen, right stick sideways = turns the map, RT = gas,
 * LT = brake, A = boost, ☰ = the menu.
 */
export class GamepadPlayer {
  constructor(index) {
    this.index = index;
    this.pad = null;
    this.last = null;
    this.gated = false;
    this.boostPress = false;
  }

  poll(pads = readPads()) {
    this.last = this.pad;
    this.pad = pads.find((p) => p.index === this.index) ?? null;
    // Kept until the race takes it, so no press is lost or counted twice.
    if (this.pad && this.last && !this.gated && this.pressed(Button.A)) this.boostPress = true;
  }

  get connected() {
    return this.pad !== null;
  }

  /** True if the button was pressed since the last poll. */
  pressed(button) {
    return !!this.pad && !!this.last && this.pad.pressed.has(button) && !this.last.pressed.has(button);
  }

  /** True if any button or trigger was pressed since the last poll. */
  anyPressed() {
    if (!this.pad || !this.last) return false;
    const button = [...this.pad.pressed].some((b) => !this.last.pressed.has(b));
    const triggerNow = (now, before) => now >= MENU_PUSH && before < MENU_PUSH;
    return button || triggerNow(this.pad.leftTrigger, this.last.leftTrigger)
      || triggerNow(this.pad.rightTrigger, this.last.rightTrigger);
  }

  /** -1 if pushed up since the last poll, 1 if down, else 0. */
  menuStep() {
    if (!this.pad || !this.last) return 0;
    const now = vertical(this.pad);
    return now !== vertical(this.last) ? now : 0;
  }

  takeBoostPress() {
    const pressed = this.boostPress && !this.gated;
    this.boostPress = false;
    return pressed;
  }

  /** The way to ski on the screen, each part from -1 to 1: the left stick, or the D-pad when it is let go. */
  stick() {
    const p = this.pad;
    if (!p || this.gated) return { x: 0, y: 0 };
    const length = Math.hypot(p.leftX, p.leftY);
    if (length >= STICK_DEAD_ZONE) {
      const scaled = Math.min(1, (length - STICK_DEAD_ZONE) / (1 - STICK_DEAD_ZONE));
      return { x: p.leftX / length * scaled, y: p.leftY / length * scaled };
    }
    const x = (p.pressed.has(Button.DPAD_RIGHT) ? 1 : 0) - (p.pressed.has(Button.DPAD_LEFT) ? 1 : 0);
    const y = (p.pressed.has(Button.DPAD_DOWN) ? 1 : 0) - (p.pressed.has(Button.DPAD_UP) ? 1 : 0);
    const d = Math.hypot(x, y);
    return d === 0 ? { x: 0, y: 0 } : { x: x / d, y: y / d };
  }

  throttle() {
    return !this.pad || this.gated ? 0 : trigger(this.pad.rightTrigger);
  }

  brake() {
    return !this.pad || this.gated ? 0 : trigger(this.pad.leftTrigger);
  }

  mapTurn() {
    return this.pad ? axis(this.pad.rightX) : 0;
  }
}
