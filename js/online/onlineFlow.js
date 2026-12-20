// "Spela flera på håll": the screens from choosing to create or join a room, through the waiting room, to the
// race. The page around (main.js) gives the course list and how to load a course.
import { HostRoom, GuestRoom, cleanRoomCode, isRoomCode } from './room.js';
import { startOnlineGame } from './onlineGame.js';
import { chooseTransport } from '../net/transport.js';
import { STANDARD_PROFILE } from '../profile.js';
import { escapeHtml } from '../format.js';
import { cssColor } from '../playerColors.js';

const NAME_KEY = 'skidorientering-namn';

/**
 * @typedef Nav what the page around gives
 * @property back            goes back to the screen before
 * @property chooseCourse    shows the course list; calls its argument with the chosen course's id
 * @property loadCourse      loads a course by id (a promise)
 * @property setStop         gives the function that stops the screen shown now
 */

/**
 * The first screen: your name, and create a room or join one with a code.
 * @param app the element to fill
 * @param nav see Nav
 * @param options { code: prefilled code, message: shown at the top, such as why the last room ended }
 */
export function showRemoteStart(app, nav, options = {}) {
  nav.setStop(() => {});
  app.innerHTML = `
    <main class="start">
      <div class="start-inner remote">
        <h1 class="choice-title">Spela flera på håll</h1>
        <div class="question">Spela mot andra på deras egna telefoner eller datorer, var ni än är.</div>
        <div class="remote-message hidden"></div>
        <label class="field"><span>Ditt namn</span>
          <input class="name" maxlength="16" autocomplete="nickname" placeholder="Namn"></label>
        <button class="btn primary huge choice" data-action="create">Skapa rum<small>du väljer banan och startar loppet</small></button>
        <div class="or muted">eller</div>
        <label class="field"><span>Rumskod</span>
          <input class="code" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ABCD"></label>
        <button class="btn huge choice" data-action="join">Gå med<small>med koden från den som skapade rummet</small></button>
        <button class="btn back-button" data-action="back">← Tillbaka</button>
      </div>
    </main>`;
  const nameInput = app.querySelector('.name');
  const codeInput = app.querySelector('.code');
  const message = app.querySelector('.remote-message');
  nameInput.value = localStorage.getItem(NAME_KEY) ?? '';
  codeInput.value = cleanRoomCode(options.code ?? '');
  const say = (text) => {
    message.textContent = text;
    message.classList.toggle('hidden', !text);
  };
  say(options.message ?? '');
  codeInput.addEventListener('input', () => {
    codeInput.value = cleanRoomCode(codeInput.value);
  });
  const name = () => {
    const value = nameInput.value.trim();
    if (!value) {
      say('Skriv ditt namn först.');
      nameInput.focus();
      return null;
    }
    localStorage.setItem(NAME_KEY, value);
    return value;
  };
  app.querySelector('[data-action=back]').addEventListener('click', nav.back);
  app.querySelector('[data-action=create]').addEventListener('click', () => {
    const me = name();
    if (me) nav.chooseCourse((courseId) => createRoom(app, nav, me, courseId));
  });
  const join = () => {
    const me = name();
    if (!me) return;
    const code = cleanRoomCode(codeInput.value);
    if (!isRoomCode(code)) {
      say('Rumskoden är fyra tecken, till exempel K7MX.');
      codeInput.focus();
      return;
    }
    joinRoom(app, nav, me, code);
  };
  app.querySelector('[data-action=join]').addEventListener('click', join);
  codeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') join();
  });
}

function showWaiting(app, text) {
  app.innerHTML = `<main class="loading"><div>${escapeHtml(text)}</div><div class="spinner"></div></main>`;
}

async function createRoom(app, nav, name, courseId) {
  showWaiting(app, 'Skapar rummet …');
  try {
    const course = await nav.loadCourse(courseId);
    const room = await HostRoom.create(chooseTransport(), { name, profile: STANDARD_PROFILE },
      { id: courseId, name: course.name });
    showRoom(app, nav, room, Promise.resolve(course));
  } catch (e) {
    showRemoteStart(app, nav, { message: e.message || 'Kunde inte skapa rummet.' });
  }
}

async function joinRoom(app, nav, name, code) {
  showWaiting(app, `Går med i rum ${code} …`);
  try {
    const room = await GuestRoom.join(chooseTransport(), code, { name, profile: STANDARD_PROFILE });
    // The map loads while the players wait for the start.
    const course = nav.loadCourse(room.courseId);
    course.catch(() => {});
    showRoom(app, nav, room, course);
  } catch (e) {
    showRemoteStart(app, nav, { code, message: e.message || 'Kunde inte gå med.' });
  }
}

/** The waiting room: the code, who is in, and for the leader the start button. */
function showRoom(app, nav, room, coursePromise) {
  let active = true;
  const link = `${location.origin}${location.pathname}?rum=${room.code}`;
  app.innerHTML = `
    <main class="start">
      <div class="start-inner remote">
        <div class="muted">Rumskod</div>
        <div class="room-code">${escapeHtml(room.code)}</div>
        <button class="btn share" data-action="share">Dela länk till rummet</button>
        <div class="room-course"><span class="muted">Bana:</span> ${escapeHtml(room.courseName)}</div>
        <ul class="room-players"></ul>
        <div class="muted room-status"></div>
        ${room.isHost ? '<button class="btn primary huge" data-action="start">Starta loppet</button>' : ''}
        <button class="btn back-button" data-action="leave">Lämna rummet</button>
      </div>
    </main>`;
  const list = app.querySelector('.room-players');
  const status = app.querySelector('.room-status');
  const showPlayers = () => {
    list.innerHTML = room.players.map((p, i) => `<li data-player="${i}"><span class="dot"></span>${escapeHtml(p.name)}${
      p.id === room.selfId ? ' <span class="muted">(du)</span>' : ''}${p.id === 'host' ? ' <span class="muted">– ledare</span>' : ''}</li>`).join('');
    list.querySelectorAll('[data-player]').forEach((li) => {
      li.querySelector('.dot').style.background = cssColor(room.players[Number(li.dataset.player)].color);
    });
    status.textContent = room.isHost
      ? (room.players.length === 1 ? 'Ge koden till de andra så de kan gå med. Du kan också starta själv.'
        : `${room.players.length} spelare i rummet.`)
      : 'Väntar på att ledaren startar loppet …';
  };
  showPlayers();
  const leave = () => {
    active = false;
    room.leave();
    showRemoteStart(app, nav);
  };
  nav.setStop(() => {
    if (active) {
      active = false;
      room.leave();
    }
  });
  room.on('players', () => {
    if (active) showPlayers();
  });
  room.on('closed', (reason) => {
    if (!active) return;
    active = false;
    showRemoteStart(app, nav, { message: reason });
  });
  room.on('start', async (countdown) => {
    if (!active) return;
    const startAt = performance.now() + countdown * 1000;
    let course;
    try {
      course = await coursePromise;
    } catch (e) {
      leave();
      return;
    }
    if (!active) return;
    // The start is at the same moment for everyone, also if the map took a while to load here.
    const left = Math.max(0, (startAt - performance.now()) / 1000);
    const stopGame = startOnlineGame(app, course, room, left, () => {
      active = false;
      showRemoteStart(app, nav);
    });
    nav.setStop(() => {
      stopGame();
      if (active) {
        active = false;
        room.leave();
      }
    });
    room.on('closed', () => stopGame());
  });
  app.querySelector('[data-action=leave]').addEventListener('click', leave);
  app.querySelector('[data-action=start]')?.addEventListener('click', () => room.start());
  app.querySelector('[data-action=share]').addEventListener('click', async () => {
    const button = app.querySelector('[data-action=share]');
    try {
      if (navigator.share) await navigator.share({ title: 'Elias skidorienteringsspel', text: `Rum ${room.code}`, url: link });
      else {
        await navigator.clipboard.writeText(link);
        button.textContent = 'Länken är kopierad';
      }
    } catch {
      button.textContent = link;
    }
  });
}
