// The race on this device against the others in the room: the map fills the screen, the leaderboard sits at
// the top, and the ☰ menu in the corner holds what the game offers. After the finish the player can watch the
// others. With gadgets there is a boost button, a field for the gadget picked up at the controls, and a push
// button for pushing over someone skiing close by, or stealing their pole or ski (see push.js), and spare
// equipment places on the map (see spares.js).
import { startOnlineRace, isTouchDevice } from '../race.js';
import { leaderboard, showLeaderboard } from '../leaderboard.js';
import { stateToSend } from './protocol.js';
import { ONLINE_RULES } from './rules.js';
import { pickGadget, gadgetById, leaderOf, standings } from './gadgets.js';
import { Marks, MARK_KINDS } from './marks.js';
import { gadgetListHtml } from './gadgetList.js';
import { PUSH_RULES, brokenFactor, brokenText, gearText, isBroken, nearestWithin, rollFall, whatToSteal } from './push.js';
import { spareAt } from './spares.js';
import { TrailType } from '../course.js';
import { displayName } from '../skiers.js';
import { escapeHtml } from '../format.js';
import { fairSettings, saveDailyRun } from '../topplista.js';
import { gameSpeed } from '../gameSpeed.js';
import { BOT_RULES } from '../trailBots.js';

const GO_SHOWN_SECONDS = 1.2;
const NOTICE_SECONDS = 2.5;
/** A gadget's line gets a new point every this many meters … */
const MARK_STEP_METERS = 1.5;
/** … and the new points go to the others this often. */
const MARK_SEND_MS = 300;

/**
 * @param app the element to fill
 * @param course the loaded course
 * @param room see room.js, with the race started or about to be
 * @param countdown seconds until the start
 * @param info what the leader said at the start: { gadgetControls, spares }
 * @param actions { leave() when the player leaves the room, newGame() for the leader's Nytt spel }
 * @returns a function that stops the race
 */
export function startOnlineGame(app, course, room, countdown, info, actions) {
  return new OnlineGame(app, course, room, countdown, info, actions).stop;
}

class OnlineGame {
  constructor(app, course, room, countdown, info, actions) {
    this.app = app;
    this.course = course;
    this.room = room;
    this.actions = actions;
    this.controlCount = course.layout.controls.length;
    // On Dagens bana the same terms for everyone, whatever the room's settings say (see DAILY_SETTINGS).
    this.settings = fairSettings(room.courseId, room.settings);
    this.gadgets = this.settings.gadgets;
    this.gadgetControls = new Set(this.gadgets ? info.gadgetControls : []);
    this.spares = this.gadgets ? info.spares ?? [] : [];
    this.marks = new Marks(course.metersPerPixel);
    /** The lines this player is leaving now: { id, kind, until, points (not sent yet), last }. */
    this.marking = [];
    this.markCount = 0;
    /** Gadgets going on, shown above the gadget field: { symbol, until }. */
    this.timers = [];
    this.later = [];
    this.states = {};
    this.shownBoard = '';
    this.stopped = false;
    this.stop = () => this.close();
    this.unlisten = [];
    app.innerHTML = `
      <div class="online-game">
        <div class="online-race"></div>
        <div class="online-board"></div>
        <div class="online-banner"></div>
        <div class="online-notice hidden"></div>
        <div class="watch-bar hidden">
          <button class="btn" data-watch="-1" aria-label="Föregående">◀</button>
          <div class="watch-name"></div>
          <button class="btn" data-watch="1" aria-label="Nästa">▶</button>
          <button class="btn" data-watch="result">Mitt resultat</button>
        </div>
        ${this.gadgets ? `<div class="gadget-bar">
          <div class="gadget-active hidden"></div>
          <button class="gadget-slot empty" aria-label="Pryl"><span></span></button>
          <div class="boost-column">
            <button class="push-button" aria-label="Knuffa"><span>🤜</span><b>KNUFFA</b></button>
            <button class="boost-button" aria-label="Boost"><span class="boost-charge"></span><b>BOOST</b></button>
          </div>
        </div>` : `<div class="gadget-bar dodge-bar hidden">
          <button class="push-button dodge" aria-label="Smit förbi"><span>💨</span><b>SMIT FÖRBI</b></button>
        </div>`}
        <div class="online-gadget-list hidden"><div class="menu-card">
          <h2>Prylar</h2>${gadgetListHtml()}
          <button class="btn huge" data-action="close-list">Stäng</button>
        </div></div>
        <div class="online-confirm hidden"><div class="menu-card">
          <h2>Nytt spel?</h2>
          <div>Alla har inte gått i mål. Vill du avbryta loppet för alla och starta ett nytt spel?</div>
          <button class="btn primary huge" data-confirm="yes">Ja, avbryt och starta nytt</button>
          <button class="btn huge" data-confirm="no">Nej, fortsätt loppet</button>
        </div></div>
      </div>`;
    const find = (selector) => app.querySelector(selector);
    this.board = find('.online-board');
    this.banner = find('.online-banner');
    this.notice = find('.online-notice');
    this.watchBar = find('.watch-bar');
    this.confirmBox = find('.online-confirm');

    const self = room.self;
    const menuItems = [{ label: 'Lämna rummet', action: () => this.leave() }];
    if (this.gadgets) menuItems.unshift({ label: 'Prylar – vad de gör', action: () => this.listBox.classList.remove('hidden') });
    if (room.isHost) menuItems.unshift({ label: 'Nytt spel', action: () => this.askNewGame() });
    this.listBox = find('.online-gadget-list');
    this.listBox.addEventListener('pointerdown', (e) => e.stopPropagation());
    find('[data-action=close-list]').addEventListener('click', () => this.listBox.classList.add('hidden'));
    this.race = startOnlineRace(find('.online-race'), course, {
      color: self.color,
      profile: self.profile,
      menuItems,
      resultHint: 'Väntar på de andra',
      resultActions: [{ label: 'Titta på de andra', action: () => this.startWatching() }],
      onPunch: (index) => this.punched(index),
      highlightControls: this.gadgetControls,
      spares: this.spares,
      speedFactor: gameSpeed(this.settings.speed).factor,
      fair: this.settings.daily,
      dodgeKey: isTouchDevice() ? null : 'K',
      // Dagens bana: the time goes on the topplista if it is this player's best (signed in on this device).
      ...(this.settings.daily ? { record: true, onFinish: (run) => saveDailyRun(course, run) } : {}),
      trailOverride: (at, trail) => this.trailAt(at, trail),
    });
    this.race.waitAtStart();

    this.bindWatching();
    this.bindConfirm();
    if (this.gadgets) this.bindGadgets();
    else this.bindDodge();
    this.countDown(countdown);
    this.sendTimer = setInterval(() => room.sendState(stateToSend(this.race.status())), ONLINE_RULES.sendEveryMs);
    this.unlisten.push(room.on('states', (states) => this.update(states)));
    this.unlisten.push(room.on('event', (from, event) => this.received(from, event)));
    if (new URLSearchParams(location.search).has('test')) window.onlineGame = this;
  }

  close() {
    if (this.stopped) return;
    this.stopped = true;
    clearInterval(this.countdownTimer);
    clearInterval(this.sendTimer);
    clearInterval(this.gadgetTimer);
    clearTimeout(this.noticeTimer);
    this.later.forEach((t) => clearTimeout(t));
    window.removeEventListener('keydown', this.onKey);
    this.unlisten.forEach((stop) => stop());
    this.race.close();
  }

  leave() {
    this.close();
    this.actions.leave();
  }

  countDown(countdown) {
    const startAt = performance.now() + countdown * 1000;
    let shown = -1;
    this.countdownTimer = setInterval(() => {
      const left = (startAt - performance.now()) / 1000;
      if (left <= 0) {
        this.race.go();
        this.racingSince = performance.now();
        this.banner.textContent = 'KÖR!';
        clearInterval(this.countdownTimer);
        setTimeout(() => this.banner.classList.add('hidden'), GO_SHOWN_SECONDS * 1000);
      } else if (Math.ceil(left) !== shown) {
        shown = Math.ceil(left);
        this.banner.textContent = String(shown);
      }
    }, 50);
  }

  /** This device's state as it is now, and the others' as last heard. */
  stateOf(player) {
    return player.id === this.room.selfId ? this.race.status() : this.states[player.id];
  }

  update(states) {
    if (this.stopped) return;
    this.states = states;
    const room = this.room;
    const others = room.players.filter((p) => p.id !== room.selfId && states[p.id]);
    this.race.showOthers(others.map((p) => ({ position: states[p.id].position, heading: states[p.id].heading,
      color: p.color, label: displayName(p) })));
    const players = room.players.filter((p) => this.stateOf(p));
    const html = leaderboard(players.map((p) => ({ name: displayName(p) })),
      players.map((p) => this.stateOf(p).punchTimes), players.map((p) => this.stateOf(p).raceSeconds), this.controlCount);
    if (html !== this.shownBoard) {
      this.shownBoard = html;
      showLeaderboard(this.board, html, players);
    }
    if (this.watchedId) this.showWatched();
  }

  notify(text, seconds = NOTICE_SECONDS) {
    this.notice.textContent = text;
    this.notice.classList.remove('hidden');
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.classList.add('hidden'), seconds * 1000);
  }

  // ------------------------------------------------------------ watching the others after the finish

  bindWatching() {
    this.watchBar.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.watchBar.querySelectorAll('[data-watch]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.watch === 'result') this.stopWatching();
      else this.watchNext(Number(b.dataset.watch));
    }));
  }

  watchable() {
    return this.room.players.filter((p) => p.id !== this.room.selfId && this.states[p.id]);
  }

  startWatching() {
    const players = this.watchable();
    // First the one still racing who is furthest ahead; else anyone.
    const racing = players.filter((p) => !this.states[p.id].finished);
    const first = racing.find((p) => p.id === leaderOf(racing, (q) => this.states[q.id])) ?? players[0];
    this.race.hideResult();
    this.app.querySelector('.online-game').classList.add('watching');
    this.watchBar.classList.remove('hidden');
    this.watchedId = first?.id ?? null;
    this.showWatched();
  }

  watchNext(step) {
    const players = this.watchable();
    if (players.length === 0) return;
    const index = players.findIndex((p) => p.id === this.watchedId);
    this.watchedId = players[(index + step + players.length) % players.length].id;
    this.showWatched();
  }

  showWatched() {
    const player = this.room.players.find((p) => p.id === this.watchedId);
    const state = player && this.states[player.id];
    const name = this.watchBar.querySelector('.watch-name');
    if (!state) {
      name.textContent = 'Ingen att titta på';
      this.race.watch(null);
      return;
    }
    name.innerHTML = `<b>${escapeHtml(displayName(player))}</b><small>${state.finished ? 'i mål' : `kontroll ${
      Math.min(state.punchTimes.length + 1, this.controlCount)} av ${this.controlCount}`}</small>`;
    name.querySelector('b').style.color = `rgb(${player.color.join(', ')})`;
    this.race.watch(state.position);
  }

  stopWatching() {
    this.watchedId = null;
    this.race.watch(null);
    this.app.querySelector('.online-game').classList.remove('watching');
    this.watchBar.classList.add('hidden');
    this.race.showResult();
  }

  // ------------------------------------------------------------ the leader's Nytt spel

  bindConfirm() {
    this.confirmBox.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.confirmBox.querySelector('[data-confirm=yes]').addEventListener('click', () => this.newGame());
    this.confirmBox.querySelector('[data-confirm=no]').addEventListener('click', () => this.confirmBox.classList.add('hidden'));
  }

  /** With everyone at the finish a new game starts at once; else the leader confirms first. */
  askNewGame() {
    const allFinished = this.room.players.every((p) => this.stateOf(p)?.finished);
    if (allFinished) this.newGame();
    else this.confirmBox.classList.remove('hidden');
  }

  newGame() {
    this.close();
    this.actions.newGame();
  }

  // ------------------------------------------------------------ gadgets and the boost

  bindGadgets() {
    this.slot = this.app.querySelector('.gadget-slot');
    this.boostButton = this.app.querySelector('.boost-button');
    this.boostCharge = 0;
    this.boostUntil = 0;
    this.gadget = null;
    const bar = this.app.querySelector('.gadget-bar');
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    // pointerdown, not click: the browser only makes clicks of the first finger, and the first finger is
    // usually on the stick. This way a second finger can boost or use the gadget while steering.
    const onPress = (element, action) => element.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      action();
    });
    this.pushButton = this.app.querySelector('.push-button');
    this.lastTap = 0;
    this.broken = { pole: false, ski: false };
    onPress(this.slot, () => this.useGadget());
    onPress(this.boostButton, () => this.useBoost());
    onPress(this.pushButton, () => this.tapPush());
    // On a computer: B for the boost, G for the gadget, K to push.
    this.onKey = (e) => {
      if (e.code === 'KeyB') this.useBoost();
      else if (e.code === 'KeyG') this.useGadget();
      else if (e.code === 'KeyK') this.tapPush();
    };
    window.addEventListener('keydown', this.onKey);
    let last = performance.now();
    this.gadgetTimer = setInterval(() => {
      const t = performance.now();
      const seconds = (t - last) / 1000;
      last = t;
      const racing = this.racingSince && !this.race.status().finished;
      if (racing && t >= this.boostUntil) {
        this.boostCharge = Math.min(1, this.boostCharge + seconds / ONLINE_RULES.boostChargeSeconds);
      }
      this.showBoost(t);
      this.showPushButton();
      this.checkSpares();
      this.updateMarking(t);
      this.checkPoop();
      this.showActive(t);
    }, 100);
    this.showGadget();
  }

  useBoost() {
    if (this.boostCharge < 1 || !this.racingSince || this.race.status().finished) return;
    this.boostCharge = 0;
    this.boostUntil = performance.now() + ONLINE_RULES.boostSeconds * 1000;
    this.race.addSpeedEffect(ONLINE_RULES.boostFactor, ONLINE_RULES.boostSeconds, 'Boost');
  }

  showBoost(t) {
    const boosting = t < this.boostUntil;
    this.boostButton.classList.toggle('ready', this.boostCharge >= 1 && !boosting);
    this.boostButton.classList.toggle('on', boosting);
    this.boostButton.querySelector('.boost-charge').style.height = `${(boosting ? 1 : this.boostCharge) * 100}%`;
  }

  // ------------------------------------------------------------ pushing someone over (see push.js)

  /** The nearest other player still racing, close enough to push, or null. */
  pushTarget() {
    const status = this.race.status();
    if (!this.racingSince || status.finished || this.race.isHeldStill()) return null;
    const others = this.room.players
      .filter((p) => p.id !== this.room.selfId && this.states[p.id] && !this.states[p.id].finished)
      .map((p) => ({ id: p.id, position: this.states[p.id].position }));
    const player = nearestWithin(status.position, others, PUSH_RULES.meters / this.course.metersPerPixel);
    // With something broken, a motionär nearby (trailBots.js) can be stolen from too.
    if (player || !isBroken(this.broken)) return player;
    return this.race.nearestBot(BOT_RULES.stealMeters) ? { id: null, bot: true } : null;
  }

  /**
   * KNUFFA, or SNO with something broken, or SMIT FÖRBI with a motionär about to be skied into (Race.dodge);
   * grey with no one close enough.
   */
  showPushButton() {
    const dodge = Boolean(this.race.dodgeState);
    const shown = dodge ? 'dodge' : isBroken(this.broken) ? 'steal' : 'push';
    if (shown !== this.shownPush) {
      this.shownPush = shown;
      this.pushButton.classList.toggle('steal', shown === 'steal');
      this.pushButton.classList.toggle('dodge', shown === 'dodge');
      this.pushButton.querySelector('span').textContent = { dodge: '💨', steal: '✋', push: '🤜' }[shown];
      this.pushButton.querySelector('b').textContent = { dodge: 'SMIT FÖRBI', steal: 'SNO', push: 'KNUFFA' }[shown];
      this.pushButton.setAttribute('aria-label', { dodge: 'Smit förbi', steal: 'Sno', push: 'Knuffa' }[shown]);
    }
    this.pushButton.classList.toggle('near', dodge || Boolean(this.pushTarget()));
  }

  /**
   * Without gadgets: only SMIT FÖRBI, shown while a motionär is about to be skied into (tap it, or K on a
   * computer, in the right moment; see Race.dodge).
   */
  bindDodge() {
    const bar = this.app.querySelector('.dodge-bar');
    const button = bar.querySelector('.push-button');
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    const press = () => {
      if (!this.race.dodge()) return;
      button.classList.remove('tapped');
      void button.offsetWidth;
      button.classList.add('tapped');
    };
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      press();
    });
    this.onKey = (e) => {
      if (e.code === 'KeyK') press();
    };
    window.addEventListener('keydown', this.onKey);
    this.gadgetTimer = setInterval(() => {
      const shown = Boolean(this.race.dodgeState);
      bar.classList.toggle('hidden', !shown);
      button.classList.toggle('near', shown);
    }, 50);
  }

  /**
   * One tap on the push button: a small chance to push the nearest one over, or, with something broken, to
   * steal what is broken from them.
   */
  tapPush() {
    if (this.race.dodge()) {
      this.pushButton.classList.remove('tapped');
      void this.pushButton.offsetWidth;
      this.pushButton.classList.add('tapped');
      return;
    }
    const target = this.pushTarget();
    const t = performance.now();
    if (!target || t - this.lastTap < PUSH_RULES.tapGapMs) return;
    this.lastTap = t;
    this.pushButton.classList.remove('tapped');
    void this.pushButton.offsetWidth;
    this.pushButton.classList.add('tapped');
    if (target.bot) {
      if (Math.random() < PUSH_RULES.botStealChance) {
        const what = gearText(this.broken.pole, this.broken.ski);
        this.setBroken({ pole: false, ski: false });
        this.notify(`Du snodde ${what} från en motionär! Nu går det som vanligt igen.`, 3);
      }
    } else if (isBroken(this.broken)) {
      if (Math.random() < PUSH_RULES.stealChance) this.room.sendEvent(target.id, { type: 'steal', ...this.broken });
    } else if (Math.random() < PUSH_RULES.chance) {
      this.room.sendEvent(target.id, { type: 'push' });
    }
  }

  /** Sets what is broken, and the slowness that goes with it. */
  setBroken(broken) {
    this.broken = { pole: Boolean(broken.pole), ski: Boolean(broken.ski) };
    const factor = brokenFactor(this.broken);
    this.race.setSpeedEffect('broken', factor, factor < 1 ? Infinity : 0);
    if (this.pushButton) this.showPushButton();
  }

  /** Someone steals: they get what they want of what this player still has whole, which breaks here. */
  robbed(from, wanted) {
    if (this.race.status().finished) return;
    const taken = whatToSteal(wanted, this.broken);
    if (taken.pole || taken.ski) {
      this.setBroken({ pole: this.broken.pole || taken.pole, ski: this.broken.ski || taken.ski });
      this.notify(`${this.nameOf(from)} snodde ${gearText(taken.pole, taken.ski)}! Du åker nu ${
        Math.round((1 - brokenFactor(this.broken)) * 100)} % långsammare`, 3.5);
    }
    this.room.sendEvent(from, { type: 'stolen', ...taken });
  }

  /** The answer to a steal: what was taken is whole again here. */
  stole(from, taken) {
    if (!taken.pole && !taken.ski) {
      this.notify(`${this.nameOf(from)} hade inget att sno`);
      return;
    }
    this.setBroken({ pole: this.broken.pole && !taken.pole, ski: this.broken.ski && !taken.ski });
    this.notify(`Du snodde ${gearText(taken.pole, taken.ski)} från ${this.nameOf(from)}!${
      isBroken(this.broken) ? '' : ' Nu går det som vanligt igen.'}`, 3);
  }

  /** Passing a spare equipment place with something broken: all whole again. */
  checkSpares() {
    if (!isBroken(this.broken) || this.race.status().finished) return;
    if (!spareAt(this.spares, this.race.status().position, this.course.metersPerPixel)) return;
    const what = gearText(this.broken.pole, this.broken.ski);
    this.setBroken({ pole: false, ski: false });
    this.notify(`Ny ${what === 'skidan' ? 'skida' : what === 'staven' ? 'stav' : 'stav och skida'} från reservutrustningen! Nu går det som vanligt igen.`, 3);
  }

  /** Pushed over by someone: lies still for a while, and may break a pole or a ski. */
  pushedOver(from) {
    if (!this.racingSince || this.race.status().finished || this.race.isHeldStill()) return;
    const fall = rollFall();
    this.race.holdStill(fall.seconds);
    this.timers.push({ symbol: '💥', until: performance.now() + fall.seconds * 1000 });
    const pole = fall.pole && !this.broken.pole;
    const ski = fall.ski && !this.broken.ski;
    this.setBroken({ pole: this.broken.pole || pole, ski: this.broken.ski || ski });
    const factor = brokenFactor(this.broken);
    const broke = brokenText(pole, ski);
    this.notify(`${this.nameOf(from)} knuffade omkull dig! Du ligger i ${fall.seconds} s${broke
      ? ` – ${broke}, du åker nu ${Math.round((1 - factor) * 100)} % långsammare` : ''}`, Math.max(fall.seconds, 3));
    this.room.sendEvent(from, { type: 'fell', seconds: fall.seconds, pole, ski });
  }

  nameOf(id) {
    const player = this.room.players.find((p) => p.id === id);
    return player ? displayName(player) : 'Någon';
  }

  /** At a blinking control a gadget, if the player has none; which one depends on the place. */
  punched(index) {
    if (!this.gadgets || this.gadget || !this.gadgetControls.has(index)) return;
    const order = standings(this.room.players, (p) => this.stateOf(p));
    const place = order.findIndex((p) => p.id === this.room.selfId) + 1 || order.length;
    this.gadget = pickGadget(place, this.room.players.length);
    if (!this.gadget) return;
    this.showGadget();
    this.notify(`Du fick: ${this.gadget.symbol} ${this.gadget.name}`);
  }

  // ------------------------------------------------------------ lines on the map (💩, Frans Wickbom …)

  /** Starts leaving a line of this kind behind this player, for some seconds. */
  startMarking(kind, seconds) {
    this.marking.push({ id: `${this.room.selfId}-${++this.markCount}`, kind, until: performance.now() + seconds * 1000,
      points: [], last: null, sentAt: 0 });
  }

  /** Every little while: new points on the lines being left, sent to the others now and then. */
  updateMarking(t) {
    const at = this.race.status().position;
    const step = MARK_STEP_METERS / this.course.metersPerPixel;
    const offTrail = this.course.trailAt(at.x, at.y) === TrailType.NONE;
    for (const mark of this.marking) {
      // Some lines are left only off the trails (Frans makes a trail where there is none) or only on them (the
      // brake skid wipes out a trail). Where not, the next bit is a new line.
      const where = MARK_KINDS[mark.kind].where;
      if ((where === 'offTrail' && !offTrail) || (where === 'onTrail' && offTrail)) {
        if (mark.last) {
          this.sendMark(mark);
          mark.last = null;
          mark.id = `${this.room.selfId}-${++this.markCount}`;
        }
        continue;
      }
      if (!mark.last || Math.hypot(at.x - mark.last.x, at.y - mark.last.y) >= step) {
        // A new line starts at the last point sent, so the bits join up.
        if (mark.points.length === 0 && mark.last) mark.points.push(mark.last.x, mark.last.y);
        mark.points.push(Math.round(at.x * 10) / 10, Math.round(at.y * 10) / 10);
        mark.last = { x: at.x, y: at.y };
      }
      if (t - mark.sentAt >= MARK_SEND_MS || t >= mark.until) this.sendMark(mark);
    }
    this.marking = this.marking.filter((mark) => t < mark.until);
  }

  sendMark(mark) {
    mark.sentAt = performance.now();
    if (mark.points.length < 2) return;
    const points = mark.points;
    mark.points = [];
    this.addMark(mark.id, mark.kind, this.room.selfId, points);
    this.room.sendEvent('all', { type: 'mark', id: mark.id, kind: mark.kind, points });
  }

  addMark(id, kind, owner, points) {
    this.marks.append(id, kind, owner, points);
    if (kind === 'track') this.race.addAssistLine(points);
    this.race.setMarks(this.marks.forDrawing());
  }

  /**
   * The trail as the gadgets have made it: where someone else wiped out the trail with a brake skid it is as
   * if there were none; on a trail someone made with Frans Wickbom, and while making one, it is as fast as a
   * narrow trail.
   */
  trailAt(at, found) {
    let trail = found;
    if (trail !== TrailType.NONE && this.marks.isIn('erased', at, this.room.selfId)) trail = TrailType.NONE;
    if (trail !== TrailType.NONE) return trail;
    const making = this.marking.some((m) => m.kind === 'track');
    return making || this.marks.isIn('track', at) ? TrailType.NARROW : trail;
  }

  /** In someone else's 💩: half the speed, kept for 3 seconds after coming out of it. */
  checkPoop() {
    if (this.race.status().finished) return;
    const inIt = this.marks.isIn('poop', this.race.status().position, this.room.selfId);
    if (inIt) {
      if (!this.inPoop) this.notify('Usch! Du åkte i bajset 💩');
      this.race.setSpeedEffect('poop', 0.5, 3);
    }
    this.inPoop = inIt;
  }

  useGadget() {
    if (!this.gadget || this.race.status().finished) return;
    const gadget = this.gadget;
    this.gadget = null;
    this.showGadget();
    gadget.use(this.gadgetApi());
  }

  /** What the player is doing with a gadget now, such as "💩 12 s". */
  showActive(t) {
    const box = this.app.querySelector('.gadget-active');
    this.timers = this.timers.filter((x) => t < x.until);
    const going = [...this.marking.map((m) => ({ symbol: MARK_KINDS[m.kind].symbol, until: m.until })), ...this.timers];
    const parts = going.map((x) => `${x.symbol} ${Math.ceil((x.until - t) / 1000)} s`);
    const factor = brokenFactor(this.broken);
    if (factor < 1) {
      const what = this.broken.pole && this.broken.ski ? 'Stav och skida av' : this.broken.ski ? 'Skida av' : 'Stav av';
      parts.unshift(`${what} −${Math.round((1 - factor) * 100)} %`);
    }
    const text = parts.join('  ');
    box.textContent = text;
    box.classList.toggle('hidden', !text);
  }

  showGadget() {
    this.slot.classList.toggle('empty', !this.gadget);
    this.slot.querySelector('span').textContent = this.gadget ? this.gadget.symbol : '';
    this.slot.title = this.gadget ? this.gadget.name : 'Ingen pryl – ta kontroller för att få en';
  }

  /** What the gadgets may do: see gadgets.js. */
  gadgetApi() {
    return {
      addSpeedEffect: (factor, seconds, name) => this.race.addSpeedEffect(factor, seconds, name),
      startMarking: (kind, seconds) => this.startMarking(kind, seconds),
      addFadingSpeedEffect: (factor, seconds, name) => this.race.addFadingSpeedEffect(factor, seconds, name),
      holdStill: (seconds) => this.race.holdStill(seconds),
      after: (seconds, action) => this.later.push(setTimeout(() => {
        if (!this.stopped) action();
      }, seconds * 1000)),
      showTimer: (symbol, seconds) => this.timers.push({ symbol, until: performance.now() + seconds * 1000 }),
      leaderOtherThanMe: () => leaderOf(this.room.players.filter((p) => p.id !== this.room.selfId), (p) => this.stateOf(p)),
      sendGadget: (gadgetId, playerId) => this.room.sendEvent(playerId, { type: 'gadget', gadget: gadgetId }),
      notify: (text, seconds) => this.notify(text, seconds),
    };
  }

  received(from, event) {
    if (this.stopped || !this.gadgets) return;
    if (event.type === 'mark') {
      const points = Array.isArray(event.points) ? event.points.filter((n) => Number.isFinite(n)) : [];
      this.addMark(`${from}:${String(event.id)}`, String(event.kind), from, points);
      return;
    }
    if (event.type === 'push') {
      this.pushedOver(from);
      return;
    }
    if (event.type === 'steal') {
      this.robbed(from, { pole: event.pole === true, ski: event.ski === true });
      return;
    }
    if (event.type === 'stolen') {
      this.stole(from, { pole: event.pole === true, ski: event.ski === true });
      return;
    }
    if (event.type === 'fell') {
      const seconds = Number(event.seconds);
      if (!Number.isFinite(seconds)) return;
      const broke = brokenText(event.pole === true, event.ski === true);
      this.notify(`Du knuffade omkull ${this.nameOf(from)}, som ligger i ${Math.round(seconds)} s${broke ? ` – ${broke}!` : '!'}`);
      return;
    }
    if (event.type !== 'gadget') return;
    const gadget = gadgetById(event.gadget);
    if (!gadget?.hit || this.race.status().finished) return;
    const sender = this.room.players.find((p) => p.id === from);
    gadget.hit(this.gadgetApi(), sender ? displayName(sender) : 'någon');
  }
}
