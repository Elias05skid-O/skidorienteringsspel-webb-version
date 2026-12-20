// Several players with game controllers on one screen, as ControllerLobbyView.java and MultiplayerRace.java in
// the Mac game: first the players join with A on their controllers, then the screen is split into one part per
// player. Everyone skis freely with the same speed and starts at the same time after a countdown; the bar at
// the top shows who was first to the latest control and how far behind the others are. ☰ opens a menu.
import { readPads, supported, GamepadPlayer, Button, MAX_PADS } from './gamepads.js';
import { startPlayerRace } from './race.js';
import { formatTime, escapeHtml } from './format.js';

/** The players' colours, in order: blue, red, green, orange. */
export const PLAYER_COLORS = [[30, 110, 200], [215, 45, 55], [25, 150, 75], [230, 135, 20]];

/** What the controller does in the race. */
export const CONTROLLER_HELP = ['Vänster spak: åkriktning', 'Höger spak: vrid kartan', 'RT: gas  ·  LT: broms',
  'A: boost (laddas upp)', '☰: meny'];

const COUNTDOWN_SECONDS = 3;
const GO_SHOWN_SECONDS = 1.2;
const MENU = ['Fortsätt', 'Starta om', 'Välj ny bana', 'Avsluta spelet'];
const [CONTINUE, RESTART, NEW_COURSE, QUIT] = [0, 1, 2, 3];
const MENU_HINT = 'Upp/ned och A väljer  ·  B eller ☰ stänger';

const now = () => performance.now() / 1000;
const css = (c) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;

// ---------------------------------------------------------------- joining

/**
 * The screen where the players join: each presses A on a controller.
 * @param app the element to fill
 * @param courseName shown at the top
 * @param earlier the controllers (indexes) that joined last time: joined again if still connected
 * @param onStart called with the players: [{ number, index, padName, color }]
 * @param onBack called when going back
 * @returns a function that stops the screen
 */
export function showLobby(app, courseName, earlier, onStart, onBack) {
  const joined = [];
  const names = new Map();
  const held = new Map();
  for (const pad of readPads()) {
    if (earlier.includes(pad.index) && joined.length < MAX_PADS) {
      joined.push(pad.index);
      names.set(pad.index, pad.name);
    }
  }
  app.innerHTML = `
    <main class="lobby">
      <h1>Flera spelare</h1>
      <div class="muted lobby-course">${escapeHtml(courseName)}</div>
      <div class="lobby-how">Anslut 1–4 Xbox-kontroller och tryck <b>A</b> på kontrollen för att gå med.
        Starta här eller med menyknappen ☰ på en kontroll.</div>
      <div class="slots">${Array.from({ length: MAX_PADS }, (_, i) => `
        <div class="slot" data-slot="${i}"><b>Spelare ${i + 1}</b><span></span></div>`).join('')}</div>
      <div class="muted lobby-status"></div>
      <div class="muted lobby-pairing">Ny kontroll: håll in den lilla parkopplingsknappen ovanpå kontrollen tills
        Xbox-knappen blinkar snabbt och välj den i datorns eller telefonens Bluetooth-inställningar. Kom sedan
        tillbaka hit och tryck på en knapp på kontrollen – webbläsaren visar en kontroll först när en knapp har
        tryckts. Nästa gång räcker det att trycka på Xbox-knappen.</div>
      <div class="lobby-rules"><b>Fri åkning, alla med samma fart.</b> Alla startar samtidigt.<br>
        ${CONTROLLER_HELP.join('  ·  ')}</div>
      <div class="lobby-buttons">
        <button class="btn" data-action="back">← Tillbaka</button>
        <button class="btn primary" data-action="start">Starta</button>
      </div>
    </main>`;
  const slots = [...app.querySelectorAll('.slot')];
  const status = app.querySelector('.lobby-status');
  const start = app.querySelector('[data-action=start]');
  let running = true;
  let frame = 0;

  const stop = () => {
    running = false;
    cancelAnimationFrame(frame);
    window.removeEventListener('keydown', onKey);
  };
  const begin = () => {
    if (joined.length === 0 || !running) return;
    stop();
    onStart(joined.map((index, i) => ({
      number: i + 1, index, padName: names.get(index) ?? 'Kontroll', color: PLAYER_COLORS[i],
    })));
  };
  const back = () => {
    stop();
    onBack();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') back();
  };
  window.addEventListener('keydown', onKey);
  app.querySelector('[data-action=back]').addEventListener('click', back);
  start.addEventListener('click', begin);

  const refresh = (pads) => {
    for (let i = joined.length - 1; i >= 0; i--) {
      if (!pads.some((p) => p.index === joined[i])) joined.splice(i, 1);
    }
    slots.forEach((slot, i) => {
      const index = joined[i];
      const taken = index !== undefined;
      slot.classList.toggle('taken', taken);
      slot.style.background = taken ? css(PLAYER_COLORS[i]) : '';
      slot.querySelector('span').innerHTML = taken
        ? `✓ Med<br><small>${escapeHtml(names.get(index))}</small><br><br>B = lämna`
        : 'Tryck A på en<br>kontroll för att gå med';
    });
    const free = pads.length - joined.length;
    status.textContent = !supported ? 'Den här webbläsaren kan inte läsa spelkontroller.'
      : pads.length === 0 ? 'Ingen kontroll hittad ännu – tryck på en knapp på kontrollen'
        : `${pads.length} ${pads.length === 1 ? 'kontroll ansluten' : 'kontroller anslutna'}`
          + (free > 0 ? ` – ${free} har inte tryckt A ännu` : '');
    start.disabled = joined.length === 0;
    start.textContent = joined.length === 0 ? 'Starta' : `Starta med ${joined.length} spelare`;
  };

  const poll = () => {
    if (!running) return;
    const pads = readPads();
    let startPressed = false;
    for (const pad of pads) {
      const before = held.get(pad.index) ?? new Set();
      const now = (b) => pad.pressed.has(b) && !before.has(b);
      if (now(Button.A) && !joined.includes(pad.index) && joined.length < MAX_PADS) joined.push(pad.index);
      else if (now(Button.B) && joined.includes(pad.index)) joined.splice(joined.indexOf(pad.index), 1);
      else if (now(Button.MENU) && joined.includes(pad.index)) startPressed = true;
      names.set(pad.index, pad.name);
      held.set(pad.index, new Set(pad.pressed));
    }
    refresh(pads);
    if (startPressed) begin();
    else frame = requestAnimationFrame(poll);
  };
  refresh(readPads());
  frame = requestAnimationFrame(poll);
  return stop;
}

// ---------------------------------------------------------------- the race

/**
 * The race with several players: the screen split into one part per player.
 * @param app the element to fill
 * @param course the loaded course
 * @param players from showLobby
 * @param onNewCourse called when the players choose another course in the menu
 * @param onQuit called when the players end the game in the menu
 * @returns a function that stops the race
 */
export function startMultiplayer(app, course, players, onNewCourse, onQuit) {
  return new MultiplayerRace(app, course, players, onNewCourse, onQuit).stop;
}

class MultiplayerRace {
  constructor(app, course, players, onNewCourse, onQuit) {
    this.players = players;
    this.controlCount = course.layout.controls.length;
    this.onNewCourse = onNewCourse;
    this.onQuit = onQuit;
    this.running = true;
    this.menuOpen = false;
    this.menuIndex = 0;
    this.shownBoard = '';
    this.shownCountdown = -1;
    this.stop = () => this.close();
    const count = players.length;
    app.innerHTML = `
      <div class="multi">
        <header class="multi-header">
          <div class="race-titles">
            <div class="race-title">${escapeHtml(course.name)}</div>
            <div class="race-subtitle">${escapeHtml(course.subtitle)}</div>
          </div>
          <div class="multi-board"></div>
          <button class="btn" data-action="menu">☰ Meny</button>
        </header>
        <div class="multi-grid players-${count}">
          ${players.map(() => '<div class="multi-part"></div>').join('')}
          ${count === 3 ? `<div class="multi-help"><b>Kontrollen</b><br><br>${CONTROLLER_HELP.join('<br>')}</div>` : ''}
        </div>
        <div class="multi-menu hidden"><div class="menu-card"><h2>Meny</h2><div class="menu-options"></div>
          <div class="muted menu-hint">${MENU_HINT}</div></div></div>
      </div>`;
    this.board = app.querySelector('.multi-board');
    this.menuBox = app.querySelector('.multi-menu');
    this.menuOptions = app.querySelector('.menu-options');
    this.menuOptions.innerHTML = MENU.map((text, i) => `<button class="btn menu-option" data-option="${i}">${text}</button>`).join('');
    this.menuOptions.querySelectorAll('[data-option]').forEach((b) => b.addEventListener('click', () => this.choose(Number(b.dataset.option))));
    app.querySelector('[data-action=menu]').addEventListener('click', () => this.toggleMenu());
    this.pads = players.map((p) => new GamepadPlayer(p.index));
    const parts = [...app.querySelectorAll('.multi-part')];
    this.races = players.map((p, i) => startPlayerRace(parts[i], course,
      { name: `Spelare ${p.number}`, color: p.color, padName: p.padName, pad: this.pads[i] }));
    this.connected = players.map(() => true);
    this.skiingHelp = CONTROLLER_HELP.join('  ·  ');
    this.onKey = (e) => this.key(e);
    window.addEventListener('keydown', this.onKey);
    this.races.forEach((r) => r.waitAtStart());
    this.startCountdown();
    this.frame = requestAnimationFrame(() => this.tick());
  }

  close() {
    this.running = false;
    cancelAnimationFrame(this.frame);
    window.removeEventListener('keydown', this.onKey);
    this.races.forEach((r) => r.close());
  }

  key(e) {
    if (e.key === 'Escape') this.toggleMenu();
    else if (this.menuOpen && e.key === 'ArrowUp') this.moveInMenu(-1);
    else if (this.menuOpen && e.key === 'ArrowDown') this.moveInMenu(1);
    else if (this.menuOpen && e.key === 'Enter') this.choose(this.menuIndex);
    else if (!this.menuOpen && this.phase === 'waiting' && (e.key === 'Enter' || e.key === ' ')) this.startCountdown();
    else return;
    e.preventDefault();
  }

  /** Everyone back to the start, to wait until someone presses a button. */
  waitForButton() {
    this.races.forEach((r) => r.waitAtStart());
    this.pads.forEach((p) => { p.gated = true; });
    this.phase = 'waiting';
    this.shownBoard = '';
    this.setBoard('<span class="big">Tryck på valfri knapp för att starta</span>');
    this.races.forEach((r) => r.setHelp('Tryck på valfri knapp för att starta', this.skiingHelp));
  }

  startCountdown() {
    this.pads.forEach((p) => { p.gated = true; });
    this.startTime = now() + COUNTDOWN_SECONDS;
    this.phase = 'countdown';
    this.shownCountdown = -1;
    this.shownBoard = '';
    this.countdown();
  }

  countdown() {
    const left = this.startTime - now();
    if (left <= 0) {
      this.phase = 'racing';
      this.races.forEach((r) => r.go());
      this.pads.forEach((p) => { p.gated = false; });
      this.setBoard('<span class="big"><b>KÖR!</b></span>');
      return;
    }
    const seconds = Math.ceil(left);
    if (seconds !== this.shownCountdown) {
      this.shownCountdown = seconds;
      this.setBoard(`<span class="big">Starten går om <b>${seconds}</b></span>`);
      this.races.forEach((r) => r.setHelp(`Starten går om ${seconds} …  ·  håll RT för gas`, this.skiingHelp));
    }
  }

  tick() {
    if (!this.running) return;
    const pads = readPads();
    let menu = false;
    let any = false;
    this.pads.forEach((pad, i) => {
      pad.poll(pads);
      if (pad.connected !== this.connected[i]) {
        this.connected[i] = pad.connected;
        this.races[i].setPlayerDetail(pad.connected ? this.players[i].padName
          : 'KONTROLLEN ÄR INTE ANSLUTEN – slå på den och tryck på en knapp');
      }
      menu = menu || pad.pressed(Button.MENU);
      any = any || pad.anyPressed();
    });
    if (this.menuOpen) {
      this.menuFromPads(menu);
    } else if (menu) {
      this.openMenu();
    } else {
      if (this.phase === 'waiting' && any) this.startCountdown();
      else if (this.phase === 'countdown') this.countdown();
      else if (this.phase === 'racing' && now() - this.startTime > GO_SHOWN_SECONDS) this.updateLeaderboard();
      this.showOthers();
    }
    this.frame = requestAnimationFrame(() => this.tick());
  }

  menuFromPads(menuPressed) {
    if (menuPressed) {
      this.closeMenu();
      return;
    }
    for (const pad of this.pads) {
      if (pad.pressed(Button.B)) {
        this.closeMenu();
        return;
      }
      if (pad.pressed(Button.A)) {
        this.choose(this.menuIndex);
        return;
      }
      this.moveInMenu(pad.menuStep());
    }
  }

  toggleMenu() {
    if (this.menuOpen) this.closeMenu();
    else this.openMenu();
  }

  openMenu() {
    if (this.menuOpen || !this.running) return;
    this.menuOpen = true;
    this.menuIndex = CONTINUE;
    this.races.forEach((r) => r.setPaused(true));
    this.pads.forEach((p) => { p.gated = true; });
    this.showMenu();
  }

  moveInMenu(step) {
    if (!this.menuOpen || step === 0) return;
    this.menuIndex = (this.menuIndex + step + MENU.length) % MENU.length;
    this.showMenu();
  }

  showMenu() {
    this.menuBox.classList.remove('hidden');
    this.menuOptions.querySelectorAll('[data-option]').forEach((b, i) => b.classList.toggle('primary', i === this.menuIndex));
  }

  /** Closes the menu and goes on where the race was; a countdown starts over. */
  closeMenu() {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    this.menuBox.classList.add('hidden');
    this.races.forEach((r) => r.setPaused(false));
    if (this.phase === 'racing') this.pads.forEach((p) => { p.gated = false; });
    else if (this.phase === 'countdown') this.startCountdown();
  }

  choose(option) {
    switch (option) {
      case CONTINUE: this.closeMenu(); break;
      case RESTART: this.closeMenu(); this.waitForButton(); break;
      case NEW_COURSE: this.close(); this.onNewCourse(); break;
      case QUIT: this.close(); this.onQuit(); break;
      default:
    }
  }

  showOthers() {
    const statuses = this.races.map((r) => r.status());
    this.races.forEach((race, i) => race.showOthers(statuses
      .map((s, j) => ({ s, j }))
      .filter(({ j }) => j !== i)
      .map(({ s, j }) => ({ position: s.position, heading: s.heading, color: this.players[j].color, label: String(this.players[j].number) }))));
  }

  updateLeaderboard() {
    const statuses = this.races.map((r) => r.status());
    const board = leaderboard(this.players, statuses.map((s) => s.punchTimes), statuses.map((s) => s.raceSeconds), this.controlCount);
    if (board !== this.shownBoard) {
      this.shownBoard = board;
      this.setBoard(board);
    }
  }

  setBoard(html) {
    this.board.innerHTML = html;
    // The colours are set here and not in the HTML: the page's security rules forbid styles written there.
    this.board.querySelectorAll('[data-player]').forEach((el) => {
      el.style.color = css(this.players[Number(el.dataset.player)].color);
    });
  }
}

/**
 * The leaderboard: the latest control anyone has reached, who was there first with their time, and how far
 * behind the others were there. Those not there yet are behind by at least the time since the first one was
 * there, shown with "…". As MultiplayerRace.leaderboard in the Mac game.
 * @param players [{ number, color }]
 * @param punches each player's race time at each control reached, and at the finish last
 * @param clocks each player's race clock now
 * @param controlCount how many controls the course has, not counting the finish
 * @returns the leaderboard as HTML
 */
export function leaderboard(players, punches, clocks, controlCount) {
  const latest = Math.max(0, ...punches.map((p) => p.length));
  if (latest === 0) return '<b>Mot kontroll 1</b> – ingen är framme än';
  const index = latest - 1;
  const there = [];
  const notThere = [];
  players.forEach((_, i) => (punches[i].length >= latest ? there : notThere).push(i));
  there.sort((a, b) => punches[a][index] - punches[b][index]);
  notThere.sort((a, b) => punches[b].length - punches[a].length);
  const first = punches[there[0]][index];
  const name = (i, place) => `<b data-player="${i}">${place}. Spelare ${players[i].number}</b>`;
  const parts = [`<b>${latest > controlCount ? 'Mål' : `Kontroll ${latest}`}</b>`];
  let place = 1;
  for (const i of there) {
    const time = punches[i][index];
    parts.push(`${name(i, place)} ${place === 1 ? formatTime(time) : '+' + formatTime(time - first)}`);
    place++;
  }
  for (const i of notThere) {
    parts.push(`${name(i, place)} <span class="behind">+${formatTime(Math.max(0, clocks[i] - first))} …</span>`);
    place++;
  }
  return parts.map((p) => `<span class="board-part">${p}</span>`).join('');
}
