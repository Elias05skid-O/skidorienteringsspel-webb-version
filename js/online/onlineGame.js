// The race on this device against the others in the room: the map fills the screen, the leaderboard sits at
// the top, and the ☰ menu in the corner holds what the game offers. After the finish the player can watch the
// others. With gadgets there is a boost button and a field for the gadget picked up at the controls.
import { startOnlineRace } from '../race.js';
import { leaderboard, showLeaderboard } from '../leaderboard.js';
import { stateToSend } from './protocol.js';
import { ONLINE_RULES } from './rules.js';
import { randomGadget, gadgetById, leaderOf } from './gadgets.js';
import { displayName } from '../skiers.js';
import { escapeHtml } from '../format.js';

const GO_SHOWN_SECONDS = 1.2;
const NOTICE_SECONDS = 2.5;

/**
 * @param app the element to fill
 * @param course the loaded course
 * @param room see room.js, with the race started or about to be
 * @param countdown seconds until the start
 * @param actions { leave() when the player leaves the room, newGame() for the leader's Nytt spel }
 * @returns a function that stops the race
 */
export function startOnlineGame(app, course, room, countdown, actions) {
  return new OnlineGame(app, course, room, countdown, actions).stop;
}

class OnlineGame {
  constructor(app, course, room, countdown, actions) {
    this.app = app;
    this.room = room;
    this.actions = actions;
    this.controlCount = course.layout.controls.length;
    this.gadgets = room.settings.gadgets;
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
          <button class="gadget-slot empty" aria-label="Pryl"><span></span></button>
          <button class="boost-button" aria-label="Boost"><span class="boost-charge"></span><b>BOOST</b></button>
        </div>` : ''}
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
    if (room.isHost) menuItems.unshift({ label: 'Nytt spel', action: () => this.askNewGame() });
    this.race = startOnlineRace(find('.online-race'), course, {
      color: self.color,
      profile: self.profile,
      menuItems,
      resultHint: 'Väntar på de andra',
      resultActions: [{ label: 'Titta på de andra', action: () => this.startWatching() }],
      onPunch: (index) => this.punched(index),
    });
    this.race.waitAtStart();

    this.bindWatching();
    this.bindConfirm();
    if (this.gadgets) this.bindGadgets();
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

  notify(text) {
    this.notice.textContent = text;
    this.notice.classList.remove('hidden');
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.classList.add('hidden'), NOTICE_SECONDS * 1000);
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
    onPress(this.slot, () => this.useGadget());
    onPress(this.boostButton, () => this.useBoost());
    // On a computer: B for the boost, G for the gadget.
    this.onKey = (e) => {
      if (e.code === 'KeyB') this.useBoost();
      else if (e.code === 'KeyG') this.useGadget();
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

  /** A gadget at every few controls (not the finish), if the player has none. */
  punched(index) {
    if (!this.gadgets || this.gadget || index >= this.controlCount) return;
    if ((index + 1) % ONLINE_RULES.gadgetEvery !== 0) return;
    this.gadget = randomGadget();
    this.showGadget();
    this.notify(`Du fick: ${this.gadget.symbol} ${this.gadget.name}`);
  }

  useGadget() {
    if (!this.gadget || this.race.status().finished) return;
    const gadget = this.gadget;
    this.gadget = null;
    this.showGadget();
    gadget.use(this.gadgetApi());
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
      leaderOtherThanMe: () => leaderOf(this.room.players.filter((p) => p.id !== this.room.selfId), (p) => this.stateOf(p)),
      sendGadget: (gadgetId, playerId) => this.room.sendEvent(playerId, { type: 'gadget', gadget: gadgetId }),
      notify: (text) => this.notify(text),
    };
  }

  received(from, event) {
    if (this.stopped || !this.gadgets || event.type !== 'gadget') return;
    const gadget = gadgetById(event.gadget);
    if (!gadget?.hit || this.race.status().finished) return;
    const sender = this.room.players.find((p) => p.id === from);
    gadget.hit(this.gadgetApi(), sender ? displayName(sender) : 'någon');
  }
}
