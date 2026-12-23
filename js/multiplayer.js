// Several players with game controllers on one screen, as ControllerLobbyView.java and MultiplayerRace.java in
// the Mac game: first the players join with A on their controllers, then the screen is split into one part per
// player. Everyone skis freely with the same speed and starts at the same time after a countdown; the bar at
// the top shows who was first to the latest control and how far behind the others are. ☰ opens a menu.
import { readPads, supported, GamepadPlayer, Button, MAX_PADS } from './gamepads.js';
import { startPlayerRace, toggleFullscreen, canFullscreen } from './race.js';
import { PLAYER_COLORS, cssColor as css } from './playerColors.js';
import { escapeHtml } from './format.js';
import { leaderboard, showLeaderboard } from './leaderboard.js';
import { PadGadgets, GADGET_HELP, chooseGadgetPlaces } from './padGadgets.js';
import { gameSpeed } from './gameSpeed.js';
import { DEFAULT_SETTINGS } from './online/protocol.js';
import { saveDailyRun, currentPlayer } from './topplista.js';


/** What the controller does in the race. */
export const CONTROLLER_HELP = ['Vänster spak: åkriktning', 'Höger spak: vrid kartan', 'RT: gas  ·  LT: broms',
  'LB: zooma ut  ·  RB: zooma in',
  'A: boost (laddas upp)', 'Y: smit förbi en motionär (precis innan krocken)', '☰: meny'];

const COUNTDOWN_SECONDS = 3;
const GO_SHOWN_SECONDS = 1.2;
const MENU = ['Fortsätt', 'Starta om', 'Välj ny bana', 'Avsluta spelet'];
const [CONTINUE, RESTART, NEW_COURSE, QUIT] = [0, 1, 2, 3];
const MENU_HINT = 'Upp/ned och A väljer  ·  B eller ☰ stänger';

const now = () => performance.now() / 1000;

// ---------------------------------------------------------------- joining

/**
 * The screen where the players join: each presses A on a controller.
 * @param app the element to fill
 * @param courseName shown at the top
 * @param earlier the controllers (indexes) that joined last time: joined again if still connected
 * @param onStart called with the players: [{ number, index, padName, color }]
 * @param onBack called when going back
 * @param settings { gadgets, speed, mirror } as chosen with the course, shown here
 * @returns a function that stops the screen
 */
export function showLobby(app, courseName, earlier, onStart, onBack, settings = DEFAULT_SETTINGS) {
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
      <div class="lobby-how">Anslut 1–${MAX_PADS} Xbox-kontroller och tryck <b>A</b> på kontrollen för att gå med.
        Starta här eller med menyknappen ☰ på en kontroll.</div>
      <div class="slots">${Array.from({ length: MAX_PADS }, (_, i) => `
        <div class="slot" data-slot="${i}"><b>Spelare ${i + 1}</b><span></span></div>`).join('')}</div>
      <div class="muted lobby-status"></div>
      <div class="muted lobby-pairing">Ny kontroll: håll in den lilla parkopplingsknappen ovanpå kontrollen tills
        Xbox-knappen blinkar snabbt och välj den i datorns eller telefonens Bluetooth-inställningar. Kom sedan
        tillbaka hit och tryck på en knapp på kontrollen – webbläsaren visar en kontroll först när en knapp har
        tryckts. Nästa gång räcker det att trycka på Xbox-knappen.</div>
      <div class="lobby-rules"><b>Fri åkning, alla med samma fart.</b> Alla startar samtidigt.<br>
        ${escapeHtml(settingsText(settings))}<br>
        ${helpFor(settings).join('  ·  ')}</div>
      <div class="lobby-buttons">
        <button class="btn" data-action="back">← Tillbaka</button>
        ${canFullscreen() ? '<button class="btn" data-action="fullscreen">⛶ Helskärm</button>' : ''}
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
  app.querySelector('[data-action=fullscreen]')?.addEventListener('click', () => toggleFullscreen());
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
 * @param settings { gadgets, speed, mirror }: the course is already mirrored if so
 * @returns a function that stops the race
 */
export function startMultiplayer(app, course, players, onNewCourse, onQuit, settings = DEFAULT_SETTINGS) {
  return new MultiplayerRace(app, course, players, onNewCourse, onQuit, settings).stop;
}

/** The settings in words, as in the waiting room of a room. */
function settingsText(settings) {
  if (settings.daily) {
    const me = currentPlayer();
    return `Dagens bana – samma för alla: utan prylar och boost, normal fart. ${me
      ? `Spelare 1 är ${me.username}: tiden kommer med på topplistan om den är ens bästa.`
      : 'Logga in så kommer Spelare 1:s tid med på topplistan.'}`;
  }
  return [settings.gadgets ? 'Med prylar' : 'Utan prylar', `${gameSpeed(settings.speed).name} fart`,
    ...(settings.mirror ? ['Spegelvänd karta'] : [])].join(' · ');
}

/** The controller help, with the gadget buttons when playing with gadgets. */
function helpFor(settings) {
  // Dagens bana: no boost and no motionärer.
  if (settings.daily) return CONTROLLER_HELP.filter((line) => !line.startsWith('A:') && !line.startsWith('Y:'));
  const plain = CONTROLLER_HELP.filter((line) => !line.startsWith('Y:'));
  return settings.gadgets ? [...plain.slice(0, -1), ...GADGET_HELP, plain.at(-1)] : CONTROLLER_HELP;
}

class MultiplayerRace {
  constructor(app, course, players, onNewCourse, onQuit, settings) {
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
          ${canFullscreen() ? '<button class="btn fullscreen-toggle" data-action="fullscreen">⛶ Helskärm</button>' : ''}
          <button class="btn" data-action="menu">☰ Meny</button>
        </header>
        <div class="multi-grid players-${count}">
          ${players.map(() => '<div class="multi-part"></div>').join('')}
          ${count > 1 && count % 2 === 1 ? `<div class="multi-help"><b>Kontrollen</b><br><br>${helpFor(settings).join('<br>')}<br><br><small>${escapeHtml(settingsText(settings))}</small></div>` : ''}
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
    app.querySelector('[data-action=fullscreen]')?.addEventListener('click', () => toggleFullscreen());
    this.pads = players.map((p) => new GamepadPlayer(p.index));
    const parts = [...app.querySelectorAll('.multi-part')];
    const places = settings.gadgets ? chooseGadgetPlaces(course) : null;
    this.gadgets = places ? new PadGadgets(course, players, places, parts) : null;
    const gadgets = this.gadgets;
    this.races = players.map((p, i) => startPlayerRace(parts[i], course,
      { name: settings.daily && i === 0 && currentPlayer() ? currentPlayer().username : `Spelare ${p.number}`, color: p.color, padName: p.padName, pad: this.pads[i] },
      { speedFactor: gameSpeed(settings.speed).factor,
        // Dagens bana: the same terms as everywhere (no boost, no motionärer). One account is signed in on the
        // device: Spelare 1's time is theirs, and goes on the topplista if it is their best.
        fair: Boolean(settings.daily),
        ...(settings.daily && i === 0 ? { record: true, onFinish: (run) => saveDailyRun(course, run) } : {}),
        // The parts of the screen are small: fewer motionärer, drawn smaller.
        botShare: 0.4,
        botScale: 1.4,
        dodgeKey: 'Y',
        ...(gadgets ? {
          highlightControls: places.gadgetControls,
          spares: places.spares,
          onPunch: (index) => gadgets.punched(i, index),
          trailOverride: (at, trail) => gadgets.trailAt(i, at, trail),
        } : {}) }));
    this.gadgets?.setRaces(this.races);
    this.connected = players.map(() => true);
    this.skiingHelp = helpFor(settings).join('  ·  ');
    this.onKey = (e) => this.key(e);
    window.addEventListener('keydown', this.onKey);
    this.races.forEach((r) => r.waitAtStart());
    this.startCountdown();
    this.frame = requestAnimationFrame(() => this.tick());
    if (new URLSearchParams(location.search).has('test')) window.multi = this;
  }

  close() {
    this.running = false;
    cancelAnimationFrame(this.frame);
    window.removeEventListener('keydown', this.onKey);
    this.gadgets?.close();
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
    this.gadgets?.reset();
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
    // Y slips past a motionär in the right moment (Race.dodge); otherwise it pushes or steals (with gadgets).
    const racingNow = this.phase === 'racing' && !this.menuOpen;
    const dodged = this.pads.map((pad, i) => racingNow && pad.pressed(Button.Y) && this.races[i].dodge());
    this.gadgets?.update(this.pads, racingNow, dodged);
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
    const board = leaderboard(this.players.map((p) => ({ name: `Spelare ${p.number}` })), statuses.map((s) => s.punchTimes), statuses.map((s) => s.raceSeconds), this.controlCount);
    if (board !== this.shownBoard) {
      this.shownBoard = board;
      this.setBoard(board);
    }
  }

  setBoard(html) {
    showLeaderboard(this.board, html, this.players);
  }
}
