// Gadgets for several players with game controllers on one screen, as onlineGame.js does them for the players in
// a room: a gadget at the blinking controls, X uses it, Y pushes over (or steals from) someone close by, and the
// spare equipment places on the map. Everything happens on this device, so the "events" are plain calls.
import { pickGadget, gadgetById, leaderOf, standings, chooseGadgetControls } from './online/gadgets.js';
import { Marks, MARK_KINDS } from './online/marks.js';
import { PUSH_RULES, brokenFactor, brokenText, gearText, isBroken, nearestWithin, rollFall, whatToSteal } from './online/push.js';
import { chooseSpares, spareAt } from './online/spares.js';
import { TrailType } from './course.js';
import { Button } from './gamepads.js';
import { BOT_RULES } from './trailBots.js';

const NOTICE_SECONDS = 2.5;
const MARK_STEP_METERS = 1.5;

/** What the controller does with gadgets, added to the help. */
export const GADGET_HELP = ['X: använd prylen', 'Y: knuffa / sno / smit förbi en motionär'];

/** The controls that give gadgets and the spare equipment places, the same for every player. */
export function chooseGadgetPlaces(course) {
  return { gadgetControls: new Set(chooseGadgetControls(course.layout.controls.length)), spares: chooseSpares(course) };
}

export class PadGadgets {
  /**
   * @param course the course as skied (mirrored if so)
   * @param players [{ number, color }]
   * @param places from chooseGadgetPlaces
   * @param parts the elements of the split screen, one per player, for the gadget field and the messages
   */
  constructor(course, players, places, parts) {
    this.course = course;
    this.players = players.map((p, i) => ({ ...p, id: i }));
    this.gadgetControls = places.gadgetControls;
    this.spares = places.spares;
    this.races = [];
    this.marks = new Marks(course.metersPerPixel);
    this.later = [];
    this.parts = parts;
    this.boxes = parts.map(() => {
      const box = document.createElement('div');
      box.className = 'pad-gadgets';
      box.innerHTML = `<div class="pad-gadget-active hidden"></div>
        <div class="pad-gadget-row"><div class="pad-gadget-slot empty"><span></span><small>X</small></div>
        <div class="pad-push"><span>🤜</span><b>KNUFFA</b><small>Y</small></div></div>
        <div class="pad-notice hidden"></div>`;
      return box;
    });
    this.reset();
  }

  /** The races, once they are made (they need trailAt and punched from here). */
  setRaces(races) {
    this.races = races;
    // Added after the races, which fill their parts when they start.
    this.boxes.forEach((box, i) => this.parts[i].appendChild(box));
  }

  /** Everything as before the start: for a new race. */
  reset() {
    this.later.forEach((t) => clearTimeout(t));
    this.later = [];
    this.marks = new Marks(this.course.metersPerPixel);
    this.state = this.players.map(() => ({ gadget: null, broken: { pole: false, ski: false }, marking: [],
      markCount: 0, timers: [], inPoop: false, lastTap: 0, noticeTimer: 0 }));
    this.races.forEach((race, i) => {
      race.setMarks([]);
      race.holdStill(0);
      this.showGadget(i);
    });
    this.boxes.forEach((box) => box.querySelector('.pad-notice').classList.add('hidden'));
  }

  close() {
    this.later.forEach((t) => clearTimeout(t));
    this.state.forEach((s) => clearTimeout(s.noticeTimer));
  }

  status(i) {
    return this.races[i].status();
  }

  /**
   * Each frame while racing: the buttons and what goes on.
   * @param dodged for each player, true if Y slipped past a motionär this frame (then it does not push too)
   */
  update(pads, racing, dodged = []) {
    const t = performance.now();
    this.players.forEach((_, i) => {
      const finished = this.status(i).finished;
      if (racing && !finished) {
        if (pads[i].pressed(Button.X)) this.useGadget(i);
        if (pads[i].pressed(Button.Y) && !dodged[i]) this.tapPush(i);
        this.checkSpares(i);
        this.updateMarking(i, t);
        this.checkPoop(i);
      }
      this.showPush(i, racing);
      this.showActive(i, t);
    });
  }

  notify(i, text, seconds = NOTICE_SECONDS) {
    const box = this.boxes[i].querySelector('.pad-notice');
    box.textContent = text;
    box.classList.remove('hidden');
    clearTimeout(this.state[i].noticeTimer);
    this.state[i].noticeTimer = setTimeout(() => box.classList.add('hidden'), seconds * 1000);
  }

  nameOf(i) {
    return `Spelare ${this.players[i].number}`;
  }

  // ------------------------------------------------------------ gadgets

  /** At a blinking control a gadget, if the player has none; which one depends on the place. */
  punched(i, index) {
    const s = this.state[i];
    if (s.gadget || !this.gadgetControls.has(index)) return;
    const order = standings(this.players, (p) => this.status(p.id));
    const place = order.findIndex((p) => p.id === i) + 1 || order.length;
    s.gadget = pickGadget(place, this.players.length);
    if (!s.gadget) return;
    this.showGadget(i);
    this.notify(i, `Du fick: ${s.gadget.symbol} ${s.gadget.name} – tryck X`);
  }

  useGadget(i) {
    const s = this.state[i];
    if (!s.gadget) return;
    const gadget = s.gadget;
    s.gadget = null;
    this.showGadget(i);
    gadget.use(this.api(i));
  }

  showGadget(i) {
    const slot = this.boxes[i].querySelector('.pad-gadget-slot');
    const gadget = this.state[i].gadget;
    slot.classList.toggle('empty', !gadget);
    slot.querySelector('span').textContent = gadget ? gadget.symbol : '';
  }

  /** What the gadgets may do for player i: see gadgets.js. */
  api(i) {
    const race = this.races[i];
    return {
      addSpeedEffect: (factor, seconds, name) => race.addSpeedEffect(factor, seconds, name),
      addFadingSpeedEffect: (factor, seconds, name) => race.addFadingSpeedEffect(factor, seconds, name),
      holdStill: (seconds) => race.holdStill(seconds),
      after: (seconds, action) => this.later.push(setTimeout(action, seconds * 1000)),
      showTimer: (symbol, seconds) => this.state[i].timers.push({ symbol, until: performance.now() + seconds * 1000 }),
      startMarking: (kind, seconds) => this.startMarking(i, kind, seconds),
      leaderOtherThanMe: () => leaderOf(this.players.filter((p) => p.id !== i && !this.status(p.id).finished),
        (p) => this.status(p.id)),
      sendGadget: (gadgetId, target) => {
        const gadget = gadgetById(gadgetId);
        if (gadget?.hit && !this.status(target).finished) gadget.hit(this.api(target), this.nameOf(i));
      },
      notify: (text, seconds) => this.notify(i, text, seconds),
    };
  }

  /** What player i is doing with a gadget now, and what is broken. */
  showActive(i, t) {
    const s = this.state[i];
    s.timers = s.timers.filter((x) => t < x.until);
    const going = [...s.marking.map((m) => ({ symbol: MARK_KINDS[m.kind].symbol, until: m.until })), ...s.timers];
    const parts = going.map((x) => `${x.symbol} ${Math.ceil((x.until - t) / 1000)} s`);
    const factor = brokenFactor(s.broken);
    if (factor < 1) {
      const what = s.broken.pole && s.broken.ski ? 'Stav och skida av' : s.broken.ski ? 'Skida av' : 'Stav av';
      parts.unshift(`${what} −${Math.round((1 - factor) * 100)} %`);
    }
    const box = this.boxes[i].querySelector('.pad-gadget-active');
    const text = parts.join('  ');
    if (box.textContent !== text) box.textContent = text;
    box.classList.toggle('hidden', !text);
  }

  // ------------------------------------------------------------ lines on the map

  startMarking(i, kind, seconds) {
    const s = this.state[i];
    s.marking.push({ id: `${i}-${++s.markCount}`, kind, until: performance.now() + seconds * 1000, last: null });
  }

  updateMarking(i, t) {
    const s = this.state[i];
    const at = this.status(i).position;
    const step = MARK_STEP_METERS / this.course.metersPerPixel;
    const offTrail = this.course.trailAt(at.x, at.y) === TrailType.NONE;
    let changed = false;
    for (const mark of s.marking) {
      const where = MARK_KINDS[mark.kind].where;
      if ((where === 'offTrail' && !offTrail) || (where === 'onTrail' && offTrail)) {
        if (mark.last) {
          mark.last = null;
          mark.id = `${i}-${++s.markCount}`;
        }
        continue;
      }
      if (!mark.last || Math.hypot(at.x - mark.last.x, at.y - mark.last.y) >= step) {
        this.marks.append(mark.id, mark.kind, i, [at.x, at.y]);
        if (mark.kind === 'track' && mark.last) {
          this.races.forEach((r) => r.addAssistLine([mark.last.x, mark.last.y, at.x, at.y]));
        }
        mark.last = { x: at.x, y: at.y };
        changed = true;
      }
    }
    s.marking = s.marking.filter((mark) => t < mark.until);
    if (changed) {
      const drawn = this.marks.forDrawing();
      this.races.forEach((r) => r.setMarks(drawn));
    }
  }

  /**
   * The trail for player i as the gadgets have made it: no trail where someone else wiped it out, and a narrow
   * trail where a new one is made.
   */
  trailAt(i, at, found) {
    let trail = found;
    if (trail !== TrailType.NONE && this.marks.isIn('erased', at, i)) trail = TrailType.NONE;
    if (trail !== TrailType.NONE) return trail;
    const making = this.state[i].marking.some((m) => m.kind === 'track');
    return making || this.marks.isIn('track', at) ? TrailType.NARROW : trail;
  }

  /** In someone else's 💩: half the speed, kept for 3 seconds after coming out of it. */
  checkPoop(i) {
    const s = this.state[i];
    const inIt = this.marks.isIn('poop', this.status(i).position, i);
    if (inIt) {
      if (!s.inPoop) this.notify(i, 'Usch! Du åkte i bajset 💩');
      this.races[i].setSpeedEffect('poop', 0.5, 3);
    }
    s.inPoop = inIt;
  }

  // ------------------------------------------------------------ pushing and stealing (see push.js)

  pushTarget(i) {
    const status = this.status(i);
    if (status.finished || this.races[i].isHeldStill()) return null;
    const others = this.players.filter((p) => p.id !== i && !this.status(p.id).finished)
      .map((p) => ({ id: p.id, position: this.status(p.id).position }));
    const player = nearestWithin(status.position, others, PUSH_RULES.meters / this.course.metersPerPixel);
    // With something broken, a motionär nearby can be stolen from too.
    if (player || !isBroken(this.state[i].broken)) return player;
    return this.races[i].nearestBot(BOT_RULES.stealMeters) ? { id: -1, bot: true } : null;
  }

  showPush(i, racing) {
    const button = this.boxes[i].querySelector('.pad-push');
    // A motionär about to be skied into: the button slips past (Race.dodge).
    const dodge = racing && Boolean(this.races[i].dodgeState);
    const steal = !dodge && isBroken(this.state[i].broken);
    button.classList.toggle('steal', steal);
    button.classList.toggle('dodge', dodge);
    button.querySelector('span').textContent = dodge ? '💨' : steal ? '✋' : '🤜';
    button.querySelector('b').textContent = dodge ? 'SMIT FÖRBI' : steal ? 'SNO' : 'KNUFFA';
    button.classList.toggle('near', dodge || (racing && Boolean(this.pushTarget(i))));
  }

  tapPush(i) {
    const s = this.state[i];
    const target = this.pushTarget(i);
    const t = performance.now();
    if (target === null || t - s.lastTap < PUSH_RULES.tapGapMs) return;
    s.lastTap = t;
    if (target.bot) {
      if (Math.random() < PUSH_RULES.botStealChance) this.stealFromBot(i);
    } else if (isBroken(s.broken)) {
      if (Math.random() < PUSH_RULES.stealChance) this.steal(i, target.id);
    } else if (Math.random() < PUSH_RULES.chance) {
      this.pushOver(i, target.id);
    }
  }

  setBroken(i, broken) {
    const s = this.state[i];
    s.broken = { pole: Boolean(broken.pole), ski: Boolean(broken.ski) };
    const factor = brokenFactor(s.broken);
    this.races[i].setSpeedEffect('broken', factor, factor < 1 ? Infinity : 0);
  }

  /** Player i pushes over player j: j lies still for a while and may break a pole or a ski. */
  pushOver(i, j) {
    const race = this.races[j];
    if (this.status(j).finished || race.isHeldStill()) return;
    const s = this.state[j];
    const fall = rollFall();
    race.holdStill(fall.seconds);
    s.timers.push({ symbol: '💥', until: performance.now() + fall.seconds * 1000 });
    const pole = fall.pole && !s.broken.pole;
    const ski = fall.ski && !s.broken.ski;
    this.setBroken(j, { pole: s.broken.pole || pole, ski: s.broken.ski || ski });
    const broke = brokenText(pole, ski);
    this.notify(j, `${this.nameOf(i)} knuffade omkull dig! Du ligger i ${fall.seconds} s${broke
      ? ` – ${broke}, du åker nu ${Math.round((1 - brokenFactor(s.broken)) * 100)} % långsammare` : ''}`, Math.max(fall.seconds, 3));
    this.notify(i, `Du knuffade omkull ${this.nameOf(j)}, som ligger i ${fall.seconds} s${broke ? ` – ${broke}!` : '!'}`);
  }

  /** Player i, with something broken, steals it from player j. */
  steal(i, j) {
    const mine = this.state[i];
    const theirs = this.state[j];
    const taken = whatToSteal(mine.broken, theirs.broken);
    if (!taken.pole && !taken.ski) {
      this.notify(i, `${this.nameOf(j)} hade inget att sno`);
      return;
    }
    this.setBroken(j, { pole: theirs.broken.pole || taken.pole, ski: theirs.broken.ski || taken.ski });
    this.notify(j, `${this.nameOf(i)} snodde ${gearText(taken.pole, taken.ski)}! Du åker nu ${
      Math.round((1 - brokenFactor(theirs.broken)) * 100)} % långsammare`, 3.5);
    this.setBroken(i, { pole: mine.broken.pole && !taken.pole, ski: mine.broken.ski && !taken.ski });
    this.notify(i, `Du snodde ${gearText(taken.pole, taken.ski)} från ${this.nameOf(j)}!${
      isBroken(mine.broken) ? '' : ' Nu går det som vanligt igen.'}`, 3);
  }

  /** Player i takes a whole pole or ski from a motionär, who always has them. */
  stealFromBot(i) {
    const s = this.state[i];
    const what = gearText(s.broken.pole, s.broken.ski);
    this.setBroken(i, { pole: false, ski: false });
    this.notify(i, `Du snodde ${what} från en motionär! Nu går det som vanligt igen.`, 3);
  }

  /** Passing a spare equipment place with something broken: all whole again. */
  checkSpares(i) {
    const s = this.state[i];
    if (!isBroken(s.broken) || !spareAt(this.spares, this.status(i).position, this.course.metersPerPixel)) return;
    const what = gearText(s.broken.pole, s.broken.ski);
    this.setBroken(i, { pole: false, ski: false });
    this.notify(i, `Ny ${what === 'skidan' ? 'skida' : what === 'staven' ? 'stav' : 'stav och skida'} från reservutrustningen!`, 3);
  }
}
