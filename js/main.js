// The screens of the game: the start screen, the course list, loading, and the race. As in the Mac game.
import { setupMusic, musicButton } from './music.js';
import { markTestSite, IS_TEST } from './site.js';
import { DEFAULT_SETTINGS } from './online/protocol.js';
import { GAME_SPEEDS } from './gameSpeed.js';
import { MAX_PADS, readPads } from './gamepads.js';
import { loadCatalog, loadCourse } from './course.js';
import { dailyId, randomId, generatedTitle, drawPreview, KINDS } from './dailyCourse.js';
import { showHelp, isNewPlayer } from './help.js';
import { isTopplistaCourse, topplista, saveDailyRun, saveRun, routeOf, currentPlayer, friendAsks, invites, answerInvite,
  onAccountChange, fairSettings, trophies, trophiesHtml } from './topplista.js';
import { startRace, SkiingMode, isTouchDevice, canFullscreen, toggleFullscreen, openedAsApp } from './race.js';
import { mirrorCourse } from './mirror.js';
import { bluetooth, ErgState, BOOST_STEPS, describeBoost, isDemo } from './erg.js';
import { escapeHtml, paceText, formatTime } from './format.js';

const app = document.getElementById('app');
let stopCurrent = null;

/** What the player chose last, kept while moving between the screens. */
const chosen = { category: null, year: null, event: null, className: null, courseId: null, boost: 0, made: null,
  compete: false };
/** The game controllers that joined the last race with several players, so they join again. */
let lastPads = [];
/** The settings last chosen for several players with controllers (gadgets, game speed, mirrored map). */
let padSettings = { ...DEFAULT_SETTINGS };
/**
 * The course list for a room (Spela flera på håll): onChosen(courseId, settings) when chosen, onBack, the
 * button's text, and the settings last chosen (gadgets, game speed, mirrored map: see DEFAULT_SETTINGS).
 */
const roomChoice = { onChosen: null, onBack: null, buttonText: 'Skapa rum →', settings: { ...DEFAULT_SETTINGS } };

/** How many of the fastest the start screen shows of today's topplista (and oneself if further down). */
const START_TOPPLISTA_ROWS = 5;

function show(html) {
  stopCurrent?.();
  stopCurrent = null;
  app.innerHTML = html;
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- start screen

function showStart() {
  const today = dailyId();
  const daily = `<button class="btn daily-quick" data-daily-start>${KINDS[today.split('-')[1]].title}</button>`;
  show(`
    <main class="start">
      <button class="btn account-chip" data-account>👤 ${escapeHtml(currentPlayer()?.username ?? 'Logga in / Skapa konto')}</button>
      <div class="start-inner start-menu">
        <div class="welcome">Välkommen till</div>
        <h1>Elias skidorienteringsspel</h1>
        <div class="question">Skidorientering på riktiga tävlingskartor. Hur vill du spela?</div>
        ${isNewPlayer() ? `<button class="btn new-player" data-help="goal">
          👋 <b>Ny här?</b> Läs <u>Så spelar du</u> – det tar en minut</button>` : ''}
        <div class="mode-grid">
          <button class="btn primary mode-card" data-go="solo"><span class="mode-icon">🎿</span>
            <b>Spela själv</b><small>välj en tävling och bana och åk</small></button>
          <button class="btn primary mode-card" data-go="pads"><span class="mode-icon">🎮</span>
            <b>Xbox-kontroller</b><small>1–${MAX_PADS} spelare på samma skärm</small></button>
          <button class="btn primary mode-card" data-go="remote"><span class="mode-icon">📱</span>
            <b>Spela på distans</b><small>var och en på sin enhet, med en rumskod</small></button>
          <button class="btn primary mode-card" data-go="skierg"><span class="mode-icon">🚣</span>
            <b>SkiErg</b><small>dra i en SkiErg så åker du på kartan</small></button>
        </div>
        <div class="daily-row">
          <span class="daily-label">📅 Dagens bana</span>${daily}
          <small class="daily-note">🏆 En ny bana varje dag, samma för alla, med topplista</small>
          <div class="start-topplista" hidden></div>
        </div>
        <button class="btn help-button" data-help="goal">❓ Så spelar du</button>
      </div>
    </main>`);
  const go = { solo: () => { chosen.made = null; showCourses('solo'); }, pads: () => showCourses('pads'), remote: () => showRemote(),
    skierg: () => showCourses('skierg') };
  app.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', go[b.dataset.go]));
  app.querySelectorAll('[data-daily-start]').forEach((b) => b.addEventListener('click', () => {
    chosen.made = dailyId();
    showCourses('solo');
  }));
  app.querySelector('[data-account]').addEventListener('click', () => openAccount(showStart));
  app.querySelector('.start').prepend(musicButton('start-music'));
  showStartTopplista(today);
  // Friends who asked: a red number on the account button.
  if (currentPlayer()) {
    friendAsks().then((count) => {
      const chip = app.querySelector('.account-chip');
      if (count && chip) chip.insertAdjacentHTML('beforeend', `<span class="badge" title="Vill bli din vän">${count}</span>`);
    }, () => {});
  }
  app.querySelectorAll('[data-help]').forEach((b) => b.addEventListener('click', () => {
    showHelp(b.dataset.help);
    app.querySelector('.new-player')?.remove();
  }));
}

/**
 * Today's topplista on the start screen, under Dagens bana: the fastest, oneself if further down, and who has
 * won the most Dagens banor. A click opens Dagens bana with the whole topplista.
 */
async function showStartTopplista(id) {
  let rows;
  let wins;
  try {
    [rows, wins] = await Promise.all([topplista(id), trophies().catch(() => new Map())]);
  } catch {
    return;
  }
  const box = app.querySelector('.start-topplista');
  if (!box) return;
  const shown = rows.filter((r, i) => i < START_TOPPLISTA_ROWS || r.mine);
  const champions = [...wins.values()].filter((w) => w.wins).slice(0, 3);
  const leaders = [...wins.values()].filter((w) => w.leads.length)
    .sort((a, b) => b.leads.length - a.leads.length).slice(0, 3);
  box.innerHTML = `
    <div class="start-topplista-head"><b>🏆 Dagens topplista</b><span class="muted">${rows.length
      ? `${rows.length} har åkt` : ''}</span></div>
    ${rows.length ? `<ol class="topplista">${shown.map((r) => `
      <li class="${r.mine ? 'mine' : ''} ${r.friend ? 'friend' : ''}"><span class="place">${rows.indexOf(r) + 1}.</span>
        <span class="who">${escapeHtml(r.username)}${r.friend ? ' <span title="Vän">★</span>' : ''}${r.mine && r.username !== 'Du' ? ' (du)' : ''}${trophiesHtml(wins.get(r.userId))}</span>
        <span class="time">${formatTime(r.seconds)}</span>
        <span class="behind">${rows.indexOf(r) ? '+' + formatTime(r.seconds - rows[0].seconds) : ''}</span></li>`).join('')}</ol>`
      : '<p class="muted">Ingen har åkt dagens bana än. Bli först!</p>'}
    ${champions.length ? `<div class="start-champions muted">Flest vunna dagens banor: ${champions.map((w) =>
      `${escapeHtml(w.username)} 🏆${w.wins}`).join(' · ')}</div>` : ''}
    ${leaders.length ? `<div class="start-champions muted">Flest banrekord: ${leaders.map((w) =>
      `${escapeHtml(w.username)} 🥇${w.leads.length}`).join(' · ')}</div>` : ''}
    ${rows.length ? '<button class="btn primary small-button start-replay" data-replay>▶ Kolla om – allas snabbaste</button>' : ''}`;
  box.hidden = false;
  box.querySelector('[data-replay]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    watchAgain(id, rows, e.currentTarget);
  });
  box.addEventListener('click', () => {
    chosen.made = id;
    showCourses('solo');
  });
}

/**
 * Kolla om: loads everyone's way on a course (the 30 fastest, with all friends and oneself) and plays them again.
 * @param button the button pressed, which says that it is loading
 */
async function watchAgain(id, rows, button) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Hämtar åkningarna …';
  try {
    const picked = rows.filter((r, i) => i < 30 || r.friend || r.mine);
    const [course, routes, { showReplay }] = await Promise.all([loadCourse(id),
      Promise.all(picked.map((r) => routeOf(id, r.userId).catch(() => null))), import('./replay.js')]);
    showReplay(course, picked.map((r, i) => ({ ...r, route: routes[i] })));
  } catch (e) {
    button.textContent = `Gick inte: ${e.message}`;
    return;
  }
  button.disabled = false;
  button.textContent = label;
}

// ---------------------------------------------------------------- course list

/** Spela flera på håll: create a room or join one with a code; see online/onlineFlow.js. */
async function showRemote(options = {}) {
  show('<main class="start"><div class="start-inner"><div class="question">Laddar …</div></div></main>');
  // Loaded first when needed, so the game starts faster.
  const { showRemoteStart } = await import('./online/onlineFlow.js');
  show('');
  showRemoteStart(app, {
    back: showStart,
    chooseCourse: (onChosen, { onBack, buttonText, currentId = null, settings = null }) => {
      Object.assign(roomChoice, { onChosen, onBack, buttonText });
      // Changing the course of a room: the list opens at the room's course and settings, to change from there.
      if (currentId) chosen.pendingId = currentId;
      if (settings) {
        const { gadgets, speed, mirror } = settings;
        roomChoice.settings = { gadgets, speed, mirror };
      }
      showCourses('room');
    },
    loadCourse,
    setStop: (stop) => {
      stopCurrent = stop;
    },
  }, options);
}

/**
 * The course list: kind is 'solo', 'skierg', 'pads' (several players with game controllers) or 'room' (a room
 * for Spela flera på håll).
 */
async function showCourses(kind) {
  const skiErg = kind === 'skierg';
  show('<main class="loading"><div>Läser in banorna …</div><div class="spinner"></div></main>');
  let catalog;
  try {
    catalog = await loadCatalog();
  } catch (e) {
    showProblem('Kunde inte läsa in banorna', e, () => showCourses(kind));
    return;
  }
  show(`
    <main class="select">
      <header class="select-header">
        <div>
          <h2>${skiErg ? 'Välj bana – SkiErg' : 'Välj bana'}</h2>
          <div class="muted">${skiErg
            ? 'Välj tävlingstyp, år, tävling, klass och bana, och hur fort det ska gå. Sedan drar du i SkiErgen.'
            : 'Välj tävlingstyp, år, tävling, klass och bana. Kartan visas bredvid.'}</div>
        </div>
        <div class="select-actions">
          <button class="btn" data-daily
            title="En ny bana som spelet lägger på en av kartorna – ny varje dag, samma för alla">📅 Dagens bana</button>
          <div class="pop-wrap">
            <button class="btn" data-action="random" aria-expanded="false">🎲 Slumpa bana ▾</button>
            <div class="pop-menu" data-menu="random" hidden>
              <button class="btn" data-random="existing"><b>En av banorna</b><small>en riktig tävlingsbana på måfå</small></button>
              <button class="btn" data-random="new"><b>En ny bana</b><small>som spelet lägger på en karta</small></button>
            </div>
          </div>
          <button class="btn" data-action="help" title="Så spelar du">❓</button>
          <button class="btn" data-action="back">← Tillbaka</button>
        </div>
      </header>
      <div class="select-body">
        <section class="choices">
          <h3>1. Tävlingstyp</h3><div class="row" data-list="category"></div>
          <h3>2. År</h3><div class="row" data-list="year"></div>
          <h3>3. Tävling</h3><div class="list" data-list="event"></div>
          <h3>4. Klass</h3><div class="row" data-list="class"></div>
          <h3>5. Bana</h3><div class="list" data-list="course"></div>
        </section>
        <section class="card preview-card">
          <div class="preview-title"></div>
          <div class="muted preview-subtitle"></div>
          <div class="preview"><img alt="Kartan"></div>
          ${kind === 'solo' ? `<div class="gadget-choice compete-choice" hidden>
            <button class="btn" data-compete="false"><b>🏋️ Träna</b><small>välj fart och tempo själv</small></button>
            <button class="btn" data-compete="true"><b>🏆 Tävla</b><small>fast fart, samma för alla, topplista</small></button>
          </div>` : ''}
          <div class="start-area"></div>
          <div class="topplista-box" hidden></div>
        </section>
      </div>
    </main>`);
  app.querySelector('[data-action=help]').addEventListener('click', () => showHelp(kind === 'solo' ? 'modes' : 'steer'));
  app.querySelector('[data-action=help]').before(musicButton());
  app.querySelector('[data-action=back]').addEventListener('click',
    { room: () => roomChoice.onBack() }[kind] ?? showStart);
  const lists = Object.fromEntries([...app.querySelectorAll('[data-list]')].map((el) => [el.dataset.list, el]));
  const startArea = app.querySelector('.start-area');
  const topplistaBox = app.querySelector('.topplista-box');
  const competeChoice = app.querySelector('.compete-choice');
  competeChoice?.querySelectorAll('[data-compete]').forEach((b) => b.addEventListener('click', () => {
    chosen.compete = b.dataset.compete === 'true';
    render();
  }));
  // Dagens bana is skied the same way by everyone; with a SkiErg the speed is the puller's own, so not there.
  if (skiErg) {
    app.querySelector('[data-daily]').hidden = true;
    if (isTopplistaCourse(chosen.made)) chosen.made = null;
  }
  if (skiErg) buildErgArea(startArea);
  else if (kind === 'pads') buildPadsButton(startArea);
  else if (kind === 'room') buildRoomButton(startArea);
  else buildModeButtons(startArea);

  const categories = catalog.categories;
  const firstCategory = categories.find((c) => c.years.length > 0) ?? categories[0];
  // Slumpa bana: any course of all, chosen as if clicked through the lists.
  const allCourses = categories.flatMap((category) => category.years.flatMap((year) => year.events.flatMap((event) =>
    event.classes.flatMap((cls) => cls.courses.filter((course) => !course.mapOnly)
      .map((course) => ({ category, year, event, cls, course }))))));
  // A course to open the lists at (see chooseCourse in showRemote): a made one, or found in the lists.
  if (chosen.pendingId) {
    const id = chosen.pendingId;
    chosen.pendingId = null;
    if (/^(dagens|slump)-/.test(id)) chosen.made = id;
    else {
      const found = allCourses.find((c) => c.course.id === id);
      if (found) Object.assign(chosen, { category: found.category.key, year: found.year.year, event: found.event.title,
        className: found.cls.name, courseId: id, made: null });
    }
  }
  const choose = (pick) => {
    if (!pick) return;
    Object.assign(chosen, { category: pick.category.key, year: pick.year.year, event: pick.event.title,
      className: pick.cls.name, courseId: pick.course.id, made: null });
    render();
  };
  // Dagens bana and a new course on chance: courses the game lays on the maps; shown instead of the lists' course.
  const chooseMade = (id) => {
    chosen.made = id;
    render();
  };
  // The two buttons each open a small menu; a click anywhere else closes it.
  const menus = [...app.querySelectorAll('.pop-wrap')];
  const closeMenus = () => menus.forEach((m) => {
    m.querySelector('.pop-menu').hidden = true;
    m.querySelector('[aria-expanded]').setAttribute('aria-expanded', 'false');
  });
  menus.forEach((m) => m.querySelector('[aria-expanded]').addEventListener('click', (event) => {
    event.stopPropagation();
    const menu = m.querySelector('.pop-menu');
    const open = menu.hidden;
    closeMenus();
    menu.hidden = !open;
    event.currentTarget.setAttribute('aria-expanded', String(open));
  }));
  app.addEventListener('click', closeMenus);
  app.querySelector('[data-daily]').addEventListener('click', () => chooseMade(dailyId()));
  app.querySelector('[data-random=existing]').addEventListener('click', () => {
    choose(allCourses[Math.floor(Math.random() * allCourses.length)]);
  });
  app.querySelector('[data-random=new]').addEventListener('click', () => chooseMade(randomId()));
  const findCourse = () => {
    const category = categories.find((c) => c.key === chosen.category);
    const year = category?.years.find((y) => y.year === chosen.year);
    const event = year?.events.find((e) => e.title === chosen.event);
    const cls = event?.classes.find((c) => c.name === chosen.className);
    return { category, year, event, cls, course: cls?.courses.find((c) => c.id === chosen.courseId) };
  };

  function render() {
    if (!categories.some((c) => c.key === chosen.category)) chosen.category = firstCategory.key;
    let { category, year, event, cls, course } = findCourse();
    if (!year) {
      year = category.years[0];
      chosen.year = year?.year ?? null;
    }
    if (!event) {
      event = year?.events[0];
      chosen.event = event?.title ?? null;
    }
    if (!cls) {
      cls = event?.classes[0];
      chosen.className = cls?.name ?? null;
    }
    if (!course) {
      // The same distance as before if the class has it, as in the Mac game.
      course = cls?.courses.find((c) => c.distance === findCourse.lastDistance) ?? cls?.courses[0];
      chosen.courseId = course?.id ?? null;
    }
    findCourse.lastDistance = course?.distance;

    fill(lists.category, categories.map((c) => option(escapeHtml(c.name), c.key === chosen.category, () => {
      chosen.category = c.key;
      render();
    })));
    fill(lists.year, category.years.length === 0 ? [empty('Inga tävlingar inlagda än')]
      : category.years.map((y) => option(String(y.year), y.year === chosen.year, () => {
        chosen.year = y.year;
        render();
      })));
    fill(lists.event, !year ? [empty('Inga tävlingar inlagda än.')]
      : year.events.map((e) => option(`<b>${escapeHtml(e.title)}</b><small>${escapeHtml(e.description)}</small>`,
        e.title === chosen.event, () => {
          chosen.event = e.title;
          render();
        }, true)));
    fill(lists.class, catalog.classes.map((name) => {
      const available = event?.classes.some((c) => c.name === name);
      const button = option(escapeHtml(name), name === chosen.className, () => {
        chosen.className = name;
        render();
      });
      button.disabled = !available;
      return button;
    }));
    // A map with no course of its own (Förberedelser Lillehammer VM): a new course of the kind chosen, each time.
    const mapOnly = cls?.courses.find((c) => c.mapOnly);
    fill(lists.course, !cls ? [empty(event ? 'Inga banor för klassen.' : 'Välj en tävling först.')]
      : mapOnly ? Object.values(KINDS).map((k) => option(`<b>${k.title}</b><small>ny bana varje gång</small>`,
        chosen.made?.startsWith(`slump-${k.key}-`) && chosen.made.endsWith(`@${mapOnly.id}`),
        () => chooseMade(randomId(k.key, mapOnly.id)), true))
      : cls.courses.map((c) => option(`<b>${escapeHtml(c.distance)}</b><small>${escapeHtml(c.roundAndDate)}</small>`,
        c.id === chosen.courseId, () => {
          chosen.courseId = c.id;
          render();
        }, true)));

    lists.category.parentElement.querySelectorAll('[data-list] button').forEach((b) => {
      b.addEventListener('click', () => { chosen.made = null; }, { capture: true });
    });
    if (chosen.made && !mapOnly) lists.course.querySelectorAll('.selected').forEach((b) => b.classList.remove('selected'));
    if (chosen.made) {
      showMade(chosen.made);
      return;
    }
    app.querySelector('.preview canvas')?.remove();
    startArea.querySelectorAll('[data-start=TRAILS]').forEach((b) => { b.hidden = false; });
    // Spela själv on a real course: Träna or Tävla (a fixed speed for all and a topplista for the course).
    showCompete(course && !course.mapOnly ? course.id : null);
    app.querySelector('.preview-title').textContent = course ? course.name : 'Ingen bana vald';
    app.querySelector('.preview-subtitle').textContent = course ? `${category.name} · ${course.date}` : '';
    const img = app.querySelector('.preview img');
    if (course) {
      const src = `data/courses/${course.id}/preview.jpg`;
      if (!img.src.endsWith(src)) img.src = src;
      img.hidden = false;
      // Start loading the course now, so it is ready, or nearly, when the player presses start.
      loadCourse(course.id).catch(() => {});
    } else {
      img.hidden = true;
    }
    startArea.querySelectorAll('[data-start]').forEach((b) => {
      b.disabled = !course || Boolean(course.mapOnly) || (b.dataset.start === 'TRAILS' && Boolean(competeChoice)
        && chosen.compete);
    });
    lockSettings(false);
    if (course?.mapOnly) {
      app.querySelector('.preview-title').textContent = mapName(course);
      app.querySelector('.preview-subtitle').textContent = 'Välj sprint, medeldistans eller långdistans – spelet lägger en ny bana på spårsystemet varje gång.';
    }
  }

  /**
   * Dagens bana is skied on the same terms by everyone (DAILY_SETTINGS): the choices of gadgets, speed and
   * mirrored map are locked to them, with a line saying so.
   */
  function lockSettings(daily) {
    const rows = [...startArea.querySelectorAll('[data-setting]')];
    if (rows.length === 0) return;
    rows.forEach((row) => {
      row.classList.toggle('locked', daily);
      row.querySelectorAll('[data-value]').forEach((b) => {
        b.disabled = daily;
        if (daily) b.classList.toggle('chosen', b.dataset.value === String(fairSettings(chosen.made)[row.dataset.setting]));
      });
    });
    let note = startArea.querySelector('.daily-lock');
    if (!note) {
      note = document.createElement('div');
      note.className = 'daily-lock';
      note.textContent = '📅 Dagens bana: samma för alla – utan prylar och boost, normal fart, vanlig karta, standardåkare och inga motionärer.';
      rows[0].before(note);
    }
    note.hidden = !daily;
    if (!daily) startArea.dispatchEvent(new Event('settings-unlocked'));
  }

  /** Dagens bana in the preview: its map and course once they are made. */
  function showMade(id) {
    app.querySelector('.preview-title').textContent = generatedTitle(id);
    const subtitle = app.querySelector('.preview-subtitle');
    subtitle.textContent = 'Spelet lägger banan …';
    const img = app.querySelector('.preview img');
    img.hidden = true;
    let canvas = app.querySelector('.preview canvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'made-preview';
      img.after(canvas);
    }
    canvas.hidden = true;
    startArea.querySelectorAll('[data-start]').forEach((b) => { b.disabled = true; });
    const daily = isTopplistaCourse(id);
    startArea.querySelectorAll('[data-start=TRAILS]').forEach((b) => { b.hidden = daily; });
    lockSettings(daily);
    // Dagens bana is always a competition; a new course on chance is new each time, so it has no topplista.
    showCompete(null);
    topplistaBox.hidden = !daily;
    if (daily) showTopplista(id);
    loadCourse(id).then((course) => {
      if (chosen.made !== id) return;
      const maps = course.layout.mapExchanges.length + 1;
      subtitle.textContent = `Ny bana på kartan från ${course.mapName} · ${course.layout.controls.length} kontroller${
        maps > 1 ? ` · ${maps} kartor, en i taget` : ''}`;
      drawPreview(course, canvas);
      canvas.hidden = false;
      startArea.querySelectorAll('[data-start]').forEach((b) => { b.disabled = false; });
    }).catch((e) => {
      if (chosen.made === id) subtitle.textContent = `Kunde inte lägga banan: ${e.message}`;
    });
  }

  /**
   * Träna or Tävla, for a real course when playing alone (id; null hides the choice). Tävla is skied freely at
   * the same speed for everyone, as Dagens bana, so Följ spåren is greyed out, and the course's topplista is shown.
   */
  function showCompete(id) {
    if (!competeChoice) {
      topplistaBox.hidden = true;
      return;
    }
    competeChoice.hidden = !id;
    const competing = Boolean(id) && chosen.compete;
    competeChoice.querySelectorAll('[data-compete]').forEach((b) => {
      b.classList.toggle('chosen', (b.dataset.compete === 'true') === chosen.compete);
    });
    startArea.querySelectorAll('[data-start=TRAILS]').forEach((b) => {
      if (competing) b.disabled = true;
      b.classList.toggle('greyed', competing);
      b.title = competing ? 'När du tävlar åker alla med fri åkning' : '';
    });
    startArea.querySelectorAll('[data-start=FREE] small').forEach((s) => {
      s.textContent = competing ? 'tävla – samma fart för alla, tiden på topplistan' : SkiingMode.FREE.description;
    });
    topplistaBox.hidden = !competing;
    if (competing) showTopplista(id);
  }

  /** The topplista of a course (Dagens bana, or a course one competes on) under its map, with Kolla om. */
  async function showTopplista(id) {
    topplistaBox.innerHTML = `<h3>🏆 Topplista</h3><p class="muted">Hämtar tiderna …</p>`;
    let rows;
    let wins;
    try {
      [rows, wins] = await Promise.all([topplista(id), trophies().catch(() => new Map())]);
    } catch (e) {
      if ((chosen.made ?? chosen.courseId) === id) topplistaBox.innerHTML = `<h3>🏆 Topplista</h3><p class="muted">${escapeHtml(e.message)}</p>`;
      return;
    }
    if ((chosen.made ?? chosen.courseId) !== id) return;
    const me = currentPlayer();
    // 🏆 One for each Dagens bana won: the fastest time when the day was over.
    // The best: on Dagens bana those with most 🏆, on a course one competes on those with most 🥇.
    const daily = isTopplistaCourse(id);
    const champions = [...wins.entries()].filter(([, w]) => (daily ? w.wins : w.leads.length))
      .sort(([, a], [, b]) => (daily ? b.wins - a.wins : b.leads.length - a.leads.length));
    topplistaBox.innerHTML = `
      <div class="topplista-head"><h3>🏆 Topplista</h3>
        <button class="btn small-button" data-account>${me ? `👤 ${escapeHtml(me.username)}` : '👤 Logga in'}</button></div>
      <p class="muted">${isTopplistaCourse(id)
        ? 'Fri åkning, samma bana och samma fart för alla. Den snabbaste när dagen är slut vinner en 🏆.'
        : 'Tävla: fri åkning med samma fart för alla. Ditt bästa på banan kommer med, och den snabbaste får ett banrekord 🥇.'}
        ${me ? '' : 'Logga in för att synas för andra.'}</p>
      ${rows.length ? `<ol class="topplista">${rows.map((r, i) => `
        <li class="${r.mine ? 'mine' : ''} ${r.friend ? 'friend' : ''}"><span class="place">${i + 1}.</span>
          <span class="who">${escapeHtml(r.username)}${r.friend ? ' <span title="Vän">★</span>' : ''}${r.mine && r.username !== 'Du' ? ' (du)' : ''}${trophiesHtml(wins.get(r.userId))}</span>
          <span class="time">${formatTime(r.seconds)}</span>
          <span class="behind">${i ? '+' + formatTime(r.seconds - rows[0].seconds) : ''}</span></li>`).join('')}</ol>
        <button class="btn primary" data-replay>▶ Kolla om – allas snabbaste</button>`
        : `<p>Ingen har kört ${isTopplistaCourse(id) ? 'dagens bana' : 'banan i tävlingsläget'} än. Bli först!</p>`}
      ${champions.length ? `<h3 class="champions-head">${daily ? 'Flest vunna dagens banor' : 'Flest banrekord 🥇'}</h3><ol class="topplista champions">${
        champions.slice(0, 10).map(([userId, w], i) => `
        <li class="${userId === me?.id ? 'mine' : ''}"><span class="place">${i + 1}.</span>
          <span class="who">${escapeHtml(w.username)}${userId === me?.id ? ' (du)' : ''}</span>
          <span class="time">${daily ? `🏆 ${w.wins}` : `🥇 ${w.leads.length}`}</span></li>`).join('')}</ol>` : ''}`;
    topplistaBox.querySelector('[data-account]').addEventListener('click', () => openAccount(() => showTopplista(id)));
    topplistaBox.querySelector('[data-replay]')?.addEventListener('click', (e) => watchAgain(id, rows, e.currentTarget));
  }

  function buildModeButtons(area) {
    area.innerHTML = Object.values(SkiingMode).map((m, i) => `
      <button class="btn ${i === 0 ? 'primary' : ''} mode" data-start="${m.key}"${m.beta ? ` title="${m.beta}"` : ''}>
        <b>${m.short}${m.beta ? ' <span class="beta-tag">BETA</span>' : ''}</b><small>${m.description}</small>
      </button>`).join('')
      // 3D, with the skier's own eyes: only on the test site while it is being made.
      + (IS_TEST ? `<button class="btn mode" data-start3d>
        <b>3D <span class="beta-tag">TEST</span></b><small>Fri åkning med egna ögon, kartan i kartstället</small>
      </button>` : '');
    area.classList.add('modes');
    area.querySelector('[data-start3d]')?.addEventListener('click', () => {
      const id = chosen.made ?? chosen.courseId;
      if (id) play(id, SkiingMode.FREE, null, () => showCourses('solo'), false, { firstPerson: true });
    });
    area.querySelectorAll('[data-start]').forEach((button) => button.addEventListener('click', () => {
      const id = chosen.made ?? chosen.courseId;
      // Tävla is only on a real course (not Dagens bana, which always is one, nor a new course on chance).
      if (id) play(id, SkiingMode[button.dataset.start], null, () => showCourses('solo'), chosen.compete && !chosen.made);
    }));
  }

  function buildPadsButton(area) {
    area.innerHTML = `${settingsRows()}
      <button class="btn primary wide mode" data-start="pads">
      <b>Anslut kontroller →</b><small>fri åkning, 1–${MAX_PADS} Xbox-kontroller</small></button>`;
    bindSettings(area, () => padSettings, (settings) => { padSettings = settings; });
    area.querySelector('[data-start]').addEventListener('click', () => {
      const id = chosen.made ?? chosen.courseId;
      if (id) playTogether(id, fairSettings(id, padSettings));
    });
  }

  /** The rows of buttons for gadgets, game speed and mirrored map. */
  function settingsRows() {
    return `
      <div class="gadget-choice" data-setting="gadgets">
        <button class="btn" data-value="false"><b>Utan prylar</b><small>bara åkning</small></button>
        <button class="btn" data-value="true"><b>Med prylar</b><small>boost och prylar vid kontrollerna</small></button>
      </div>
      <div class="gadget-choice speed-choice" data-setting="speed">${Object.values(GAME_SPEEDS).map((s) => `
        <button class="btn" data-value="${s.key}"><b>${s.name}</b><small>${speedWords(s)}</small></button>`).join('')}
      </div>
      <div class="gadget-choice" data-setting="mirror">
        <button class="btn" data-value="false"><b>Vanlig karta</b><small>som den är</small></button>
        <button class="btn" data-value="true"><b>Spegelvänd</b><small>vänster blir höger</small></button>
      </div>`;
  }

  /** Each setting is a row of buttons; the chosen one is marked. get/set: the settings now, and new ones. */
  function bindSettings(area, get, set) {
    const valueOf = (setting, text) => (setting === 'speed' ? text : text === 'true');
    const showSettings = () => area.querySelectorAll('[data-setting]').forEach((row) => {
      row.querySelectorAll('[data-value]').forEach((b) => {
        b.classList.toggle('chosen', valueOf(row.dataset.setting, b.dataset.value) === get()[row.dataset.setting]);
      });
    });
    area.querySelectorAll('[data-setting]').forEach((row) => row.querySelectorAll('[data-value]').forEach((b) => {
      b.addEventListener('click', () => {
        set({ ...get(), [row.dataset.setting]: valueOf(row.dataset.setting, b.dataset.value) });
        showSettings();
      });
    }));
    // After Dagens bana (which locks them, see lockSettings) the player's own choices are shown again.
    area.addEventListener('settings-unlocked', showSettings);
    showSettings();
  }

  function buildRoomButton(area) {
    area.innerHTML = `${settingsRows()}
      <button class="btn primary wide mode" data-start="room">
        <b>${escapeHtml(roomChoice.buttonText)}</b><small>fri åkning, alla med samma fart</small></button>`;
    bindSettings(area, () => roomChoice.settings, (settings) => { roomChoice.settings = settings; });
    area.querySelector('[data-start]').addEventListener('click', () => {
      const id = chosen.made ?? chosen.courseId;
      if (id) roomChoice.onChosen?.(id, fairSettings(id, roomChoice.settings));
    });
  }

  function buildErgArea(area) {
    area.innerHTML = `
      <div class="erg-connection">
        <div><div class="erg-status"></div><div class="muted erg-detail"></div></div>
        <button class="btn" data-erg="connect">Anslut SkiErg</button>
      </div>
      <div class="boost">
        <b>Fart på kartan</b>
        <div class="muted boost-text"></div>
        <input type="range" min="0" max="${BOOST_STEPS.length - 1}" step="1">
        <div class="boost-labels"><span>Verklig</span><span>+100 %</span><span>+200 %</span><span>+300 %</span><span>+400 %</span><span>+500 %</span></div>
      </div>
      <div class="erg-pad muted"></div>
      ${canFullscreen() && !openedAsApp() ? '<button class="btn" data-erg="fullscreen">⛶ Helskärm</button>' : ''}
      <button class="btn primary wide" data-start="erg">Starta med SkiErg</button>`;
    // An Xbox controller chooses the way in the junctions (race.js readTrailPad): say whether one is found.
    area.querySelector('[data-erg=fullscreen]')?.addEventListener('click', () => toggleFullscreen());
    const padLine = area.querySelector('.erg-pad');
    const showPad = () => {
      if (!padLine.isConnected) return;
      const pad = readPads()[0];
      padLine.textContent = pad
        ? `🎮 ${pad.name} hittad – välj väg med höger spak, eller Y höger · A vänster · B vänd`
        : '🎮 Xbox-kontroll: tryck på en knapp på den, så kan du välja väg med höger spak eller Y höger · A vänster · B vänd';
    };
    showPad();
    window.addEventListener('gamepadconnected', showPad);
    window.addEventListener('gamepaddisconnected', showPad);
    const slider = area.querySelector('input');
    const boostText = area.querySelector('.boost-text');
    slider.value = String(BOOST_STEPS.indexOf(chosen.boost));
    const showBoost = () => {
      chosen.boost = BOOST_STEPS[Number(slider.value)];
      boostText.textContent = describeBoost(chosen.boost);
    };
    slider.addEventListener('input', showBoost);
    showBoost();
    const status = area.querySelector('.erg-status');
    const detail = area.querySelector('.erg-detail');
    const connect = area.querySelector('[data-erg=connect]');
    const start = area.querySelector('[data-start]');
    const refresh = () => {
      const r = bluetooth.reading();
      if (bluetooth.state === ErgState.CONNECTED) {
        status.textContent = '● SkiErg ansluten';
        status.className = 'erg-status good';
        detail.textContent = bluetooth.name + (r.metersPerSecond > 0
          ? ` · ${paceText(r.metersPerSecond)} /500 m` : ' · dra för att se farten');
      } else if (bluetooth.state === ErgState.CONNECTING) {
        status.textContent = '○ Ansluter till SkiErgen …';
        status.className = 'erg-status';
        detail.textContent = bluetooth.problem ?? bluetooth.name ?? '';
      } else {
        status.textContent = `○ Ingen SkiErg ansluten – du åker med ${isTouchDevice() ? 'Drag-knappen' : 'mellanslag'}`;
        status.className = 'erg-status warn';
        detail.textContent = bluetooth.problem
          ?? (bluetooth.supported ? 'Varje tryck är ett drag. Anslut en SkiErg för att åka med den i stället.'
            : bluetooth.unsupportedText);
      }
      connect.textContent = bluetooth.state === ErgState.DISCONNECTED ? 'Anslut SkiErg' : 'Koppla från';
      connect.hidden = !bluetooth.supported && bluetooth.state === ErgState.DISCONNECTED;
      start.textContent = bluetooth.state === ErgState.CONNECTED ? 'Starta med SkiErg'
        : `Starta utan SkiErg (${isTouchDevice() ? 'Drag-knappen' : 'mellanslag'})`;
    };
    connect.addEventListener('click', () => {
      if (bluetooth.state === ErgState.DISCONNECTED) bluetooth.choose();
      else bluetooth.disconnect();
    });
    const unsubscribe = bluetooth.onChange(refresh);
    stopCurrent = unsubscribe;
    refresh();
    start.addEventListener('click', () => {
      if (chosen.made ?? chosen.courseId) play(chosen.made ?? chosen.courseId, SkiingMode.TRAILS, chosen.boost, () => showCourses('skierg'));
    });
  }

  render();
}

/** A game speed in words, as on its button. */
function speedWords(speed) {
  return { slow: 'som när man åker själv', normal: 'standardfart', fast: '15 % snabbare' }[speed.key] ?? '';
}

function option(html, selected, onClick, twoLines = false) {
  const button = document.createElement('button');
  button.className = 'option' + (selected ? ' selected' : '') + (twoLines ? ' two-lines' : '');
  button.innerHTML = html;
  button.addEventListener('click', onClick);
  return button;
}

function empty(text) {
  const div = document.createElement('div');
  div.className = 'empty';
  div.textContent = text;
  return div;
}

function fill(element, children) {
  element.replaceChildren(...children);
}

// ---------------------------------------------------------------- the race

/**
 * One player's race. Dagens bana, and a course one competes on (Tävla), go on a topplista: skied freely at the
 * same speed for everyone, the time saved at the finish if it is the player's best.
 */
async function play(courseId, mode, ergBoost, back, compete = false, extra = {}) {
  show('<main class="loading"><div>Läser in kartan …</div><div class="spinner"></div></main>');
  let course;
  try {
    course = await loadCourse(courseId);
  } catch (e) {
    showProblem('Kunde inte öppna kartan', e, back);
    return;
  }
  show('');
  // Dagens bana: the topplista's race, the same speed for all, the time saved at the finish. It is always skied
  // freely (as everywhere else), and never with a SkiErg.
  if (isTopplistaCourse(courseId)) {
    if (ergBoost != null) {
      showProblem('Dagens bana går inte med SkiErg', new Error('Den körs på samma villkor för alla. Välj en annan bana.'), back);
      return;
    }
    mode = SkiingMode.FREE;
  }
  if (compete) mode = SkiingMode.FREE;
  const options = isTopplistaCourse(courseId) || compete ? {
    competition: true,
    // The standard speed of the races against others (DEFAULT_SETTINGS).
    speedFactor: GAME_SPEEDS[DEFAULT_SETTINGS.speed].factor,
    onFinish: (run) => (compete ? saveRun(courseId, run) : saveDailyRun(course, run)),
    resultLink: { label: '🏆 Se topplistan', action: back },
  } : {};
  stopCurrent = startRace(app, course, mode, ergBoost, back, { ...options, ...extra });
}

/** 👤 Konto, loaded when first opened. */
async function openAccount(onClose) {
  const { showAccount } = await import('./account.js');
  showAccount(onClose);
}

/** Several players with game controllers: first they join, then the race in a split screen. */
async function playTogether(courseId, chosenSettings = DEFAULT_SETTINGS) {
  const settings = fairSettings(courseId, chosenSettings);
  show('<main class="loading"><div>Läser in kartan …</div><div class="spinner"></div></main>');
  let course;
  try {
    course = await loadCourse(courseId);
  } catch (e) {
    showProblem('Kunde inte öppna kartan', e, () => showCourses('pads'));
    return;
  }
  show('');
  const raceCourse = settings.mirror ? mirrorCourse(course) : course;
  const { showLobby, startMultiplayer } = await import('./multiplayer.js');
  stopCurrent = showLobby(app, course.name, lastPads, (players) => {
    lastPads = players.map((p) => p.index);
    show('');
    stopCurrent = startMultiplayer(app, raceCourse, players, () => showCourses('pads'), showStart, settings);
  }, () => showCourses('pads'), settings);
}

function showProblem(title, error, back) {
  console.error(error);
  show(`
    <main class="loading">
      <h2>${escapeHtml(title)}</h2>
      <div class="muted">${escapeHtml(error.message || error)}</div>
      <button class="btn primary" data-action="back">Försök igen</button>
    </main>`);
  app.querySelector('[data-action=back]').addEventListener('click', back);
}

// ---------------------------------------------------------------- invites to a friend's room

/** How often the game looks for invites while signed in and the page is shown, in milliseconds. */
const INVITE_LOOK_MS = 15000;
let inviteTimer = null;
/** The invites answered here, so they are not shown again before the server knows. */
const answeredInvites = new Set();

/** Looks for invites now, and again in a while. */
async function lookForInvites() {
  clearTimeout(inviteTimer);
  if (currentPlayer() && !document.hidden) {
    try {
      showInvites(await invites());
    } catch {
      // Not now: looked at again in a while.
    }
  } else if (!currentPlayer()) {
    showInvites([]);
  }
  inviteTimer = setTimeout(lookForInvites, INVITE_LOOK_MS);
}

/** A box at the top for each invite (at most three): who asks, and Gå med or Avböj. */
function showInvites(list) {
  const shown = list.filter((i) => !answeredInvites.has(i.id)).slice(0, 3);
  let box = document.querySelector('.invite-toasts');
  const key = shown.map((i) => i.id).join(',');
  if (box?.dataset.key === key) return;
  if (!box) {
    box = document.createElement('div');
    box.className = 'invite-toasts';
    document.body.append(box);
  }
  box.dataset.key = key;
  box.innerHTML = shown.map((i) => `
    <div class="invite-toast" role="alert" data-id="${i.id}">
      <span>🎿 <b>${escapeHtml(i.username)}</b> bjuder in dig till sitt rum <b>${escapeHtml(i.room_code)}</b>.
        Vill du gå med?</span>
      <span class="invite-buttons">
        <button class="btn primary" data-answer="yes">Gå med</button>
        <button class="btn" data-answer="no">Avböj</button>
      </span>
    </div>`).join('');
  box.querySelectorAll('.invite-toast').forEach((toast) => toast.querySelectorAll('[data-answer]').forEach((button) => {
    button.addEventListener('click', async () => {
      const id = Number(toast.dataset.id);
      const accept = button.dataset.answer === 'yes';
      answeredInvites.add(id);
      toast.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try {
        const code = await answerInvite(id, accept);
        toast.remove();
        box.dataset.key = '';
        // Going in: whatever is shown now (also another room) is left, and the friend's room joined.
        if (accept && code) showRemote({ code, join: true });
        else if (accept) showRemote({ message: 'Inbjudan har gått ut. Be om en ny, eller skriv rumskoden.' });
      } catch (e) {
        answeredInvites.delete(id);
        toast.querySelector('span').textContent = e.message;
        toast.querySelectorAll('button').forEach((b) => { b.disabled = false; });
      }
    });
  }));
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) lookForInvites();
});
onAccountChange(() => lookForInvites());
lookForInvites();
setupMusic();
markTestSite();

if (isDemo()) console.info('SkiErg-demo: Anslut SkiErg ger en påhittad SkiErg.');
// A link to a room (?rum=K7MX) opens Spela flera på håll with the code filled in.
const roomCode = new URLSearchParams(location.search).get('rum');
if (roomCode) showRemote({ code: roomCode });
else showStart();
