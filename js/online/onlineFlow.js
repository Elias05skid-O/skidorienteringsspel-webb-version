// "Spela flera på håll": the screens from choosing to create or join a room, through the waiting room, to the
// race. The page around (main.js) gives the course list and how to load a course.
import { HostRoom, GuestRoom, cleanRoomCode, isRoomCode } from './room.js';
import { startOnlineGame } from './onlineGame.js';
import { chooseTransport } from '../net/transport.js';
import { STANDARD_PROFILE } from '../profile.js';
import { SKIERS, describeSkier, displayName } from '../skiers.js';
import { chooseGadgetControls } from './gadgets.js';
import { chooseSpares } from './spares.js';
import { gadgetListHtml } from './gadgetList.js';
import { escapeHtml } from '../format.js';
import { cssColor } from '../playerColors.js';
import { gameSpeed } from '../gameSpeed.js';
import { mirrorCourse } from '../mirror.js';
import { currentPlayer, friends, sendInvite, inviteAnswers, isOnline, fairSettings } from '../topplista.js';

/** How often the answers to the invites sent are looked at while the list is open, in milliseconds. */
const INVITE_LOOK_MS = 4000;

/** How long after the last key the name typed in Välj spelare is sent, in milliseconds. */
const NAME_SEND_MS = 400;

/** The name a player has until they write their own: a number with three digits, such as 472. */
function numberName() {
  return String(100 + Math.floor(Math.random() * 900));
}

/** The name a player comes into a room with: their account name when signed in (so friends know them). */
function startName() {
  return currentPlayer()?.username ?? numberName();
}

/** What the leader chose, in a few words, such as "Med prylar · Snabb fart · Spegelvänd karta". */
function settingsText(settings) {
  if (settings.daily) return 'Dagens bana – samma för alla: utan prylar och boost, normal fart, vanlig karta, inga motionärer';
  return [settings.gadgets ? 'Med prylar och boost' : 'Utan prylar', `${gameSpeed(settings.speed).name} fart`,
    ...(settings.mirror ? ['Spegelvänd karta'] : [])].join(' · ');
}

/**
 * @typedef Nav what the page around gives
 * @property back            goes back to the screen before
 * @property chooseCourse    shows the course list for a room: chooseCourse(onChosen(courseId, settings),
 *                           { onBack, buttonText }); settings see DEFAULT_SETTINGS in protocol.js
 * @property loadCourse      loads a course by id (a promise)
 * @property setStop         gives the function that stops the screen shown now
 */

/**
 * The first screen: create a room or join one with a code. The name is chosen in the waiting room.
 * @param app the element to fill
 * @param nav see Nav
 * @param options { code: prefilled code, message: shown at the top, such as why the last room ended,
 *   join: go straight into the room with the code, as when an invite was accepted }
 */
export function showRemoteStart(app, nav, options = {}) {
  nav.setStop(() => {});
  app.innerHTML = `
    <main class="start">
      <div class="start-inner remote">
        <h1 class="choice-title">Spela flera på håll</h1>
        <div class="question">Spela mot andra på deras egna telefoner eller datorer, var ni än är.</div>
        <div class="remote-message hidden"></div>
        <button class="btn primary huge choice" data-action="create">Skapa rum<small>du väljer banan och startar loppet</small></button>
        <div class="or muted">eller</div>
        <label class="field"><span>Rumskod</span>
          <input class="code" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ABCD"></label>
        <button class="btn huge choice" data-action="join">Gå med<small>med koden från den som skapade rummet</small></button>
        <button class="btn back-button" data-action="back">← Tillbaka</button>
      </div>
    </main>`;
  const codeInput = app.querySelector('.code');
  const message = app.querySelector('.remote-message');
  codeInput.value = cleanRoomCode(options.code ?? '');
  const say = (text) => {
    message.textContent = text;
    message.classList.toggle('hidden', !text);
  };
  say(options.message ?? '');
  codeInput.addEventListener('input', () => {
    codeInput.value = cleanRoomCode(codeInput.value);
  });
  app.querySelector('[data-action=back]').addEventListener('click', nav.back);
  app.querySelector('[data-action=create]').addEventListener('click', () => {
    nav.chooseCourse((courseId, settings) => createRoom(app, nav, startName(), courseId, settings),
      { onBack: () => showRemoteStart(app, nav), buttonText: 'Skapa rum →' });
  });
  const join = () => {
    const code = cleanRoomCode(codeInput.value);
    if (!isRoomCode(code)) {
      say('Rumskoden är fyra tecken, till exempel K7MX.');
      codeInput.focus();
      return;
    }
    joinRoom(app, nav, startName(), code);
  };
  app.querySelector('[data-action=join]').addEventListener('click', join);
  codeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') join();
  });
  if (options.join && isRoomCode(codeInput.value)) join();
}

function showWaiting(app, text) {
  app.innerHTML = `<main class="loading"><div>${escapeHtml(text)}</div><div class="spinner"></div></main>`;
}

async function createRoom(app, nav, name, courseId, settings) {
  showWaiting(app, 'Skapar rummet …');
  try {
    const course = await nav.loadCourse(courseId);
    const room = await HostRoom.create(chooseTransport(), { name, profile: STANDARD_PROFILE },
      { id: courseId, name: course.name }, settings);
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

/**
 * The waiting room: the code, who is in, Välj spelare, and for the leader the start button. When the leader
 * starts, the race starts on every device, whatever screen of the waiting room is shown there. After a race
 * the leader's Nytt spel takes the leader to the course list and the others back here.
 */
function showRoom(app, nav, room, firstCourse) {
  let active = true;
  let view = 'room';
  let coursePromise = firstCourse;
  let choosingCourse = false;
  /** The course the waiting room shows, to tell the others when the leader changed it. */
  let shownCourseId = room.courseId;
  let stopGame = null;
  const unlisten = [];
  const link = `${location.origin}${location.pathname}?rum=${room.code}`;
  /** The name this player had on coming in, kept when no name of their own is written. */
  const ownNumber = room.self?.name ?? numberName();
  let nameTimer = null;
  /** The map as the race is skied on it: mirrored if the leader chose that. */
  // The settings the race is skied with: on Dagens bana always the same for everyone, whatever was sent.
  const settings = () => fairSettings(room.courseId, room.settings);
  const raceCourse = (course) => (settings().mirror ? mirrorCourse(course) : course);

  const end = () => {
    active = false;
    stopGame?.();
    stopGame = null;
    unlisten.forEach((stop) => stop());
  };
  const leave = () => {
    end();
    room.leave();
    showRemoteStart(app, nav);
  };
  /** Leaving the page's screens some other way also leaves the room. */
  const leaveOnStop = () => nav.setStop(() => {
    if (active) {
      end();
      room.leave();
    }
  });
  leaveOnStop();

  unlisten.push(room.on('players', () => {
    if (!active) return;
    if (view === 'room') showPlayers();
    else if (view === 'skiers') markChosen();
  }));
  unlisten.push(room.on('closed', (reason) => {
    if (!active) return;
    end();
    showRemoteStart(app, nav, { message: reason });
  }));
  unlisten.push(room.on('start', (countdown, info) => {
    if (active) startGame(countdown, info);
  }));
  // The others: the leader ended the race and is choosing a course; then the course is chosen.
  unlisten.push(room.on('newGame', () => {
    if (!active || room.isHost) return;
    const racing = view === 'race';
    stopGame?.();
    stopGame = null;
    choosingCourse = true;
    // From a race everyone comes back to the waiting room; one choosing a name or skier is left to do so.
    if (racing || view === 'room') showRoomView();
  }));
  unlisten.push(room.on('course', () => {
    if (!active || room.isHost) return;
    choosingCourse = false;
    coursePromise = nav.loadCourse(room.courseId);
    coursePromise.catch(() => {});
    if (view === 'room') showRoomView();
  }));

  async function startGame(countdown, info) {
    view = 'race';
    const startAt = performance.now() + countdown * 1000;
    let course;
    try {
      course = await coursePromise;
    } catch (e) {
      leave();
      return;
    }
    if (!active || view !== 'race') return;
    // The start is at the same moment for everyone, also if the map took a while to load here.
    const left = Math.max(0, (startAt - performance.now()) / 1000);
    stopGame = startOnlineGame(app, raceCourse(course), room, left, info, { leave, newGame: () => newGame() });
  }

  /** The leader's Nytt spel: everyone back to the waiting room, the leader to the course list. */
  function newGame() {
    stopGame = null;
    chooseCourse();
  }

  /**
   * The leader chooses another course (and speed, gadgets and map) without leaving the room: after a race
   * (Nytt spel) or from the waiting room (Byt bana). The others wait in the room meanwhile, with a line saying
   * so; going back without choosing keeps the course there was, and lets them go on.
   */
  function chooseCourse() {
    room.newGame();
    view = 'courses';
    // The course list is shown by the page around: going there must not leave the room.
    nav.setStop(() => {});
    nav.chooseCourse(async (courseId, settings) => {
      showWaiting(app, 'Läser in banan …');
      leaveOnStop();
      try {
        const course = await nav.loadCourse(courseId);
        coursePromise = Promise.resolve(course);
        room.setCourse({ id: courseId, name: course.name }, settings);
      } catch (e) {
        // The course could not be loaded: keep the one before, and let the others go on with it.
        room.setCourse({ id: room.courseId, name: room.courseName }, room.settings);
      }
      if (active) showRoomView();
    }, {
      onBack: () => {
        leaveOnStop();
        // Nothing new chosen: the same course again, so the others no longer wait for one.
        room.setCourse({ id: room.courseId, name: room.courseName }, room.settings);
        showRoomView();
      },
      buttonText: 'Välj banan →',
      currentId: room.courseId,
      settings: room.settings,
    });
  }

  function showRoomView() {
    view = 'room';
    // The others see when the leader has changed the course since they last saw the room.
    const changed = !room.isHost && !choosingCourse && room.courseId !== shownCourseId;
    if (!choosingCourse) shownCourseId = room.courseId;
    app.innerHTML = `
      <main class="start">
        <div class="start-inner remote">
          <div class="muted">Rumskod</div>
          <div class="room-code">${escapeHtml(room.code)}</div>
          <div class="room-share">
            <button class="btn primary" data-action="invite">👥 Bjud in vänner</button>
            <button class="btn share" data-action="share">Dela länk till rummet</button>
          </div>
          <div class="room-course${changed ? ' changed' : ''}">${choosingCourse ? '<span class="muted">Ledaren väljer en ny bana …</span>'
    : `${changed ? '<b>Ny bana!</b> ' : '<span class="muted">Bana:</span> '}${escapeHtml(room.courseName)}`}</div>
          <div class="muted room-settings">${escapeHtml(settingsText(settings()))}</div>
          <ul class="room-players"></ul>
          <div class="muted room-status"></div>
          <button class="btn huge choice" data-action="choose">Välj spelare<small>ditt namn</small></button>
          <button class="btn" data-action="gadgets">Prylar – vad de gör</button>
          ${room.isHost ? `<button class="btn huge choice" data-action="course">🔁 Byt bana<small>en annan bana, fart eller prylar – alla stannar kvar</small></button>
            <button class="btn primary huge" data-action="start">Starta loppet</button>` : ''}
          <button class="btn back-button" data-action="leave">Lämna rummet</button>
        </div>
      </main>`;
    showPlayers();
    app.querySelector('[data-action=leave]').addEventListener('click', leave);
    app.querySelector('[data-action=choose]').addEventListener('click', showSkierView);
    app.querySelector('[data-action=start]')?.addEventListener('click', startRace);
    app.querySelector('[data-action=course]')?.addEventListener('click', chooseCourse);
    app.querySelector('[data-action=gadgets]').addEventListener('click', showGadgetView);
    app.querySelector('[data-action=share]').addEventListener('click', () => share(app.querySelector('[data-action=share]')));
    app.querySelector('[data-action=invite]').addEventListener('click', showInviteView);
  }

  /**
   * Bjud in vänner: the friends of the signed-in player, each with a button that sends an invite to this room,
   * and how it was answered. A friend who accepts comes into the room by themselves.
   */
  function showInviteView() {
    view = 'invite';
    app.innerHTML = `
      <main class="start">
        <div class="start-inner remote invite-view">
          <h1 class="choice-title">Bjud in vänner</h1>
          <div class="muted">De får en fråga om de vill gå med i rum ${escapeHtml(room.code)}. Säger de ja kommer de
            hit direkt.</div>
          <ul class="invite-list"><li class="muted">Hämtar dina vänner …</li></ul>
          <div class="muted invite-message" role="status"></div>
          <button class="btn back-button" data-action="back">← Tillbaka till rummet</button>
        </div>
      </main>`;
    let open = true;
    let timer = null;
    const close = () => {
      open = false;
      clearTimeout(timer);
      showRoomView();
    };
    app.querySelector('[data-action=back]').addEventListener('click', close);
    const list = app.querySelector('.invite-list');
    const message = app.querySelector('.invite-message');
    if (!isOnline() || !currentPlayer()) {
      list.innerHTML = `<li class="muted">Logga in för att bjuda in vänner: tryck på 👤 uppe till höger på
        startskärmen. Du kan också dela länken till rummet eller säga koden.</li>`;
      return;
    }
    const said = { waiting: 'Inbjuden – väntar på svar', accepted: 'Har tackat ja ✓', declined: 'Tackade nej' };
    const draw = (mates, answers) => {
      if (!open || view !== 'invite') return;
      if (mates.length === 0) {
        list.innerHTML = `<li class="muted">Du har inga vänner än. Lägg till vänner under 👤 på startskärmen.</li>`;
        return;
      }
      const inRoom = new Set(room.players.map((p) => p.name));
      list.innerHTML = mates.map((m) => {
        const answer = answers.get(m.id);
        const here = inRoom.has(m.username);
        const state = here ? 'Är i rummet' : answer ? said[answer] : '';
        const again = answer === 'declined' || answer === 'waiting';
        return `<li class="invite-row"><span class="invite-name">${escapeHtml(m.username)}</span>
          <span class="muted invite-state ${answer ?? ''}">${escapeHtml(state)}</span>
          ${here || answer === 'accepted' ? '' : `<button class="btn" data-invite="${escapeHtml(m.id)}">${
            again ? 'Fråga igen' : 'Bjud in'}</button>`}</li>`;
      }).join('');
      list.querySelectorAll('[data-invite]').forEach((button) => button.addEventListener('click', async () => {
        button.disabled = true;
        button.textContent = 'Skickar …';
        try {
          const problem = await sendInvite(button.dataset.invite, room.code);
          message.textContent = problem ?? '';
        } catch (e) {
          message.textContent = e.message;
        }
        look();
      }));
    };
    let mates = null;
    const look = async () => {
      clearTimeout(timer);
      try {
        mates ??= (await friends()).filter((m) => m.state === 'friend');
        draw(mates, await inviteAnswers(room.code));
      } catch (e) {
        if (open) message.textContent = e.message;
      }
      if (open && view === 'invite') timer = setTimeout(look, INVITE_LOOK_MS);
    };
    look();
  }

  function showPlayers() {
    const list = app.querySelector('.room-players');
    const status = app.querySelector('.room-status');
    if (!list) return;
    list.innerHTML = room.players.map((p, i) => `<li data-player="${i}"><span class="dot"></span>${escapeHtml(displayName(p))}${
      displayName(p) !== p.name ? ` <span class="muted">(${escapeHtml(p.name)})</span>` : ''}${
      p.id === room.selfId ? ' <span class="muted">– du</span>' : ''}${p.id === 'host' ? ' <span class="muted">– ledare</span>' : ''}</li>`).join('');
    list.querySelectorAll('[data-player]').forEach((li) => {
      li.querySelector('.dot').style.background = cssColor(room.players[Number(li.dataset.player)].color);
    });
    status.textContent = room.isHost
      ? (room.players.length === 1 ? 'Ge koden till de andra så de kan gå med. Du kan också starta själv.'
        : `${room.players.length} spelare i rummet.`)
      : choosingCourse ? 'Väntar på att ledaren väljer bana …' : 'Väntar på att ledaren startar loppet …';
  }

  /** The leader starts: the controls that give gadgets, and the spare equipment, are chosen here, the same for everyone. */
  async function startRace() {
    let course;
    try {
      course = await coursePromise;
    } catch (e) {
      return;
    }
    const gadgets = settings().gadgets;
    room.start({
      gadgetControls: gadgets ? chooseGadgetControls(course.layout.controls.length) : [],
      spares: gadgets ? chooseSpares(raceCourse(course)) : [],
    });
  }

  /** The list of gadgets and what they do. */
  function showGadgetView() {
    view = 'gadgets';
    app.innerHTML = `
      <main class="start">
        <div class="start-inner remote">
          <h1 class="choice-title">Prylar</h1>
          ${gadgetListHtml()}
          <button class="btn back-button" data-action="back">← Tillbaka till rummet</button>
        </div>
      </main>`;
    app.querySelector('[data-action=back]').addEventListener('click', showRoomView);
  }

  /**
   * Välj spelare: your name, and the skiers to choose between, or none (the standard skier, with your own name).
   * Without a name of your own you are a number; without a skier you ski at the standard speed.
   */
  function showSkierView() {
    view = 'skiers';
    const choices = [STANDARD_PROFILE, ...SKIERS];
    const ownName = room.self?.name && room.self.name !== ownNumber ? room.self.name : '';
    app.innerHTML = `
      <main class="start">
        <div class="start-inner remote skiers-view">
          <h1 class="choice-title">Välj spelare</h1>
          <label class="field"><span>Ditt namn</span>
            <input class="name" maxlength="16" autocomplete="nickname" placeholder="${escapeHtml(ownNumber)}"
              value="${escapeHtml(ownName)}"></label>
          <div class="muted">Skriver du inget heter du ${escapeHtml(ownNumber)}.</div>
          ${SKIERS.length === 0 ? `<div class="coming-later"><b>Välja åkare</b><span>Åkare med egna styrkor att
            välja mellan – kommer senare</span></div>` : `<div class="skier-grid">${choices.map((profile, i) => {
    const traits = describeSkier(profile);
    const title = i === 0 ? `<span class="own-name">${escapeHtml(room.self?.name ?? ownNumber)}</span>` : escapeHtml(profile.name);
    const about = i === 0 ? 'ingen vald – standardfart överallt'
      : traits.length ? traits.map(escapeHtml).join('<br>') : 'standardfart överallt';
    return `<button class="btn skier" data-skier="${i}"><b>${title}</b><small>${about}</small></button>`;
  }).join('')}</div>`}
          <button class="btn back-button" data-action="back">← Tillbaka till rummet</button>
        </div>
      </main>`;
    app.querySelectorAll('[data-skier]').forEach((button) => button.addEventListener('click', () => {
      room.chooseProfile(choices[Number(button.dataset.skier)]);
    }));
    const nameInput = app.querySelector('.name');
    nameInput.addEventListener('input', () => {
      clearTimeout(nameTimer);
      nameTimer = setTimeout(sendName, NAME_SEND_MS);
    });
    const sendName = () => {
      clearTimeout(nameTimer);
      const name = nameInput.value.trim() || ownNumber;
      if (name !== room.self?.name) room.chooseName(name);
    };
    nameInput.addEventListener('change', sendName);
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') nameInput.blur();
    });
    app.querySelector('[data-action=back]').addEventListener('click', () => {
      sendName();
      showRoomView();
    });
    markChosen();
  }

  function markChosen() {
    const own = app.querySelector('.own-name');
    if (own) own.textContent = room.self?.name ?? ownNumber;
    const chosenId = room.self?.profile?.id ?? STANDARD_PROFILE.id;
    const choices = [STANDARD_PROFILE, ...SKIERS];
    app.querySelectorAll('[data-skier]').forEach((button) => {
      button.classList.toggle('chosen', choices[Number(button.dataset.skier)].id === chosenId);
    });
  }

  async function share(button) {
    try {
      if (navigator.share) await navigator.share({ title: 'Elias skidorienteringsspel', text: `Rum ${room.code}`, url: link });
      else {
        await navigator.clipboard.writeText(link);
        button.textContent = 'Länken är kopierad';
      }
    } catch {
      button.textContent = link;
    }
  }

  showRoomView();
}
