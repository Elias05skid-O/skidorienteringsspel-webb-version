// The race: reads the steering about 60 times a second, works out how fast the skier goes on the trail and
// slope they are on, moves them and draws the map. A port of RaceController.java and RaceView.java.
//
// On a computer it is played as the Mac game: the keyboard and the mouse. On a touch screen:
//   Fri åkning:    a stick at the bottom left steers: the way it is pushed, on the screen, is the way to ski,
//                  and the further out, the faster (up to the Fart setting). Let go and the skier stops.
//   Följ spåren:   tap the left, right, top or bottom part of the screen for left, right, straight on and
//                  turn around (the arrow keys), and the Åk/Stanna button (the space bar).
//   SkiErg:        as Följ spåren; without a SkiErg the Drag button is one pull (the space bar).
// On a touch screen one Fart button, 10–100 %, sets both the effort and the tempo of the computer: 10 % is
// effort 10 % at tempo 2×, 100 % is effort 100 % at tempo 16×, and it starts at 50 %. There is no message box
// in the middle of the screen: it was in the way.
import { toggleMusic } from './music.js';
import { SPARE_SYMBOL } from './online/spares.js';
import { Skier } from './skier.js';
import { RaceProgress } from './raceProgress.js';
import { TrailFollower, Turn, Stop, angleBetween } from './trailFollower.js';
import { TrailRoutes } from './trailRoutes.js';
import { TrailType } from './course.js';
import { KeyboardErg, ErgAverage, NO_READING, ErgState, bluetooth } from './erg.js';
import { formatTime, paceText, escapeHtml } from './format.js';
import { STANDARD_PROFILE, profileFactor } from './profile.js';
import { SpeedEffects } from './effects.js';
import { TrailAssist } from './trailAssist.js';
import { showHelp } from './help.js';
import { TrailBots, BOT_RULES, crashSecondsAt } from './trailBots.js';
import { readPads, Button } from './gamepads.js';

export const SkiingMode = {
  FREE: { key: 'FREE', short: 'Fri åkning', description: 'gena där du vill', speedFactor: 1.0 },
  TRAILS: { key: 'TRAILS', short: 'Följ spåren', description: 'välj väg i korsningarna', speedFactor: 1.5,
    beta: 'Spåren läses in från kartan, så i vissa korsningar går det inte att svänga än.' },
};

/** How quickly the drawn arrow turns after the skier's heading (see turnShownHeading): its time constant, s. */
const ARROW_SMOOTH_SECONDS = 0.18;
/** A turn sharper than this (radians, as turning back) is shown at once. */
const ARROW_SNAP = 2.4;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/** The heading from one point to another, as the skier's: 0 is up (north), clockwise. */
const headingOf = (from, to) => Math.atan2(to.x - from.x, from.y - to.y);
/** On a trail skiing freely, the arrow shows the way skied over this many pixels back (see headingOnTrail)... */
const PATH_LENGTH = 10;
/** ...if the heading over a little while is no more than this far from it (radians); else the player is leaving the trail. */
const PATH_FOLLOWS = 1.0;
/** The time constant (s) of the heading over a little while that the way skied is compared with. */
const STEADY_SECONDS = 0.3;
/** A move longer than this (pixels) in one frame is a jump (starting over): the way skied begins anew. */
const PATH_JUMP = 20;
const TEMPOS = [1, 2, 4, 8, 16];
/** Sprints go this much faster than the speeds from the GPX tracks give, in every mode. */
export const SPRINT_SPEED = 1.05;
/** A sprint: a real one ("H21 Sprint – …") or one the game made ("Dagens sprint", "Slumpad sprint"). */
export const isSprint = (course) => /\bsprint\b/i.test(course.name ?? '');
/** How often, in race seconds, the way skied is recorded in a competition (see recordRoute). */
export const ROUTE_STEP = 0.5;
const DEFAULT_TEMPO_INDEX = 2;
/**
 * In 3D the race goes nearer real time, so it looks as skiing does. Q / E (the effort) set the tempo too: 2× at
 * 50 %, twice as fast for each 50 % more (4× at 100 %), half as fast for each 50 % less.
 */
const FIRST_PERSON_TEMPO = 2;
const MAX_FRAME_SECONDS = 0.1;
const START_TRAIL_DISTANCE = 60;
/** A control or finish off the trails is taken this much (pixels) further away than the nearest trail. */
const OFF_TRAIL_MARGIN = 2;
const TURN_PIXELS = 4;
const NORMAL_EFFORT = 50;
const EFFORT_STEP = 10;
/** The touch stick: how far the knob can go from the middle, as a share of the ring's width. */
const STICK_REACH = 0.36;
/** The touch stick counts as let go this close to the middle, as a share of the reach. */
const STICK_DEAD_ZONE = 0.15;
/** In 3D, off the trails: ← → turn at most this fast (radians per second), building up over FP_TURN_EASE s. */
const FP_TURN_RATE = 1.1;
const FP_TURN_EASE = 0.18;
/** In 3D on a trail: ← → held longer than this (s) steers out across the trail, at this speed (m/s) … */
const FP_HOLD_SECONDS = 0.28;
const FP_DRIFT_SPEED = 2.5;
/** … and this far (m) past the trail's side, one is off it, cutting across. Let go, one slides back to the middle. */
const FP_LEAVE_METERS = 1.2;
const FP_CENTER_SECONDS = 0.5;
/** In 3D off the trails: within this far (m) of a trail, going at most this far from its way, one is on it. */
const FP_JOIN_METERS = 3.5;
const FP_JOIN_ANGLE = 50 * Math.PI / 180;
/**
 * In 3D, space: braking in a snowplough (the skis in a V). It slows the skier by this much (m/s²) on the flat,
 * and gravity along the slope adds to it uphill and takes from it downhill: uphill one stops at once, on a steep
 * downhill one hardly slows (at some 15 % not at all).
 */
const PLOUGH_METERS_PER_SECOND2 = 1.4;
const GRAVITY = 9.81;
/**
 * In 3D: whether ↑ follows the trails by itself (true), or one steers all the way (false). T switches it while
 * skiing; this is how a 3D race begins.
 */
const FP_FOLLOW_TRAILS = false;
/** In 3D on a trail, the skier's place is the trail's line smoothed over this far (m) each way. */
const FP_SMOOTH_METERS = 8;
/** In 3D: ↓ / S turns round, this fast (radians per second). */
const LOOK_TURN_ROUND_SPEED = 4.5;
/** In 3D the speed is this share of that on the 2D map: in 3D one sees how fast it goes. */
const FIRST_PERSON_SPEED = 0.9;
/** In 3D: the map in the holder is centred on the next control and shows at least this many meters across … */
const HOLDER_METERS = 260;
/** … and always the skier too, with this much room round (a share of the way to the control). */
const HOLDER_ROOM = 1.25;
/** In 3D, with the map lifted to read (K), one goes at this share of the speed. */
const READING_SPEED = 0.5;
/** The touch screen's Fart: from effort 10 % at tempo 2× to effort 100 % at tempo 16×. */
const TOUCH_MIN = 10;
const TOUCH_SLOWEST_TEMPO = 2;
const TOUCH_FASTEST_TEMPO = 16;
const START_ERG_SPEED = 0.5;
const ARRIVED_PIXELS = 1.5;

// The camera, as in RaceView.java.
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 4;
const FOLLOW_ZOOM = 1.5;
/** The skier and the next control fill at most this share of the free part of the screen's width and height … */
const FRAME_WIDTH = 0.8;
const FRAME_HEIGHT = 0.7;
/** … with this much room round them, in control radiuses … */
const FRAME_PAD = 2.5;
/** … and never closer in than this many control radiuses across, so there is always some map round them. */
const FRAME_MIN = 12;
/**
 * The skier is always this far in from the edges of the free part of the screen (the part no box covers: the
 * clock, the splits, the help and the buttons), as a share of its width and height, and at least EDGE_MIN pixels.
 */
const EDGE_SHARE = 0.12;
const EDGE_MIN = 36;
/** Room kept round the boxes on the map, in pixels. */
const BOX_GAP = 8;
/** How often the boxes on the map are measured again, in seconds. */
const BOX_MEASURE_SECONDS = 0.5;
/**
 * Reading in to the next leg: when the skier is this share of the leg from the control (at least READ_AHEAD_MIN
 * meters, at most READ_AHEAD_MOST of the leg), the camera starts to bring the next control in too …
 */
const READ_AHEAD_SHARE = 0.45;
const READ_AHEAD_MIN = 150;
const READ_AHEAD_MOST = 0.7;
/** … framing the skier, this control and the next one in this share of the free part of the screen. */
const READ_AHEAD_WIDTH = 0.85;
const READ_AHEAD_HEIGHT = 0.85;
/**
 * With a SkiErg the camera shows the leg being skied as large as it can: the skier, the control and a way there
 * along the trails fill the free part of the screen, with only this much room round them (control radii). The
 * next leg comes in only when no junction is left before the control (see ergFrame).
 */
const ERG_FRAME_PAD = 1.6;
const ERG_FRAME_SHARE = 0.94;
const ERG_FRAME_MIN = 8;
/** With a SkiErg the camera zooms out as far as needed to show the way to the control (long legs too). */
const ERG_MIN_ZOOM = 0.02;
/** How slowly the next leg comes in (and goes) when no junction is left before the control. */
const ERG_AHEAD_SECONDS = 0.6;
/** … and keeps the control and the way there at least this far (screen pixels) in from the free part's edges. */
const KEEP_IN = 6;
/** How fast LB / RB zoom while held: about 3.3 times in or out per second. */
const PAD_ZOOM_SPEED = 1.2;
/** How quickly the camera follows: moving, zooming, and turning to a new leg (the player's own zoom is at once). */
const CAMERA_SECONDS = 0.25;
const ZOOM_SECONDS = 0.3;
const TURN_SECONDS = 0.7;
const TOAST_SECONDS = 3;

const TAIL = [225, 30, 45];
const NEXT = [230, 40, 40];
const DONE = [20, 160, 70];
/**
 * Everyone skis this much faster than the course's speeds say: 10 %, then 3 % and then 5 % more. A room can
 * choose a slower or faster game speed on top of this (option speedFactor, see gameSpeed.js).
 */
const SPEED_FACTOR = 1.133 * 1.05;
/** Controls that give a gadget blink in this colour. */
const GADGET = [245, 165, 0];
const COURSE = 'rgb(177, 97, 254)';
const rgba = (c, a) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;

/** A tap that moves less than this, in screen pixels, is a tap and not a pinch or a drag. */
const TAP_MOVE = 12;

const now = () => performance.now() / 1000;

/** True on phones and tablets: the screen is touched, not clicked. */
export function isTouchDevice() {
  return matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches;
}

/**
 * Starts a race in the element.
 * @param root the element to fill
 * @param course the loaded course
 * @param mode SkiingMode.FREE or SkiingMode.TRAILS
 * @param ergBoost the SkiErg boost in percent, or null when not skied with the SkiErg
 * @param onBack called when the player wants to choose another course
 * @returns a function that stops the race
 */
export function startRace(root, course, mode, ergBoost, onBack, options = {}) {
  return new Race(root, course, ergBoost != null ? SkiingMode.TRAILS : mode, ergBoost, onBack, options).stop;
}

/**
 * Starts one player's part of a race with several players: the free mode, steered with a game controller,
 * drawn in the element (a part of a split screen). The race waits at the start until go().
 * @param root the element to fill
 * @param course the loaded course
 * @param player { name, color: [r, g, b], padName, pad: a GamepadPlayer }
 * @param options more race options, such as speedFactor, onPunch and spares (see Race)
 * @returns the race, with waitAtStart(), go(), setPaused(), status(), showOthers(), setHelp() and close()
 */
export function startPlayerRace(root, course, player, options = {}) {
  return new Race(root, course, SkiingMode.FREE, null, () => {}, { ...options, player, managed: true, color: player.color,
    resultHint: 'Vänta på de andra  ·  ☰ = meny' });
}

/**
 * Starts one player's race against others on their own devices: the free mode, steered as when playing alone
 * (the stick on a touch screen, the keys or the mouse on a computer), with the same speed for everyone. The
 * race waits at the start until go(); a menu in the corner holds what the game offers.
 * @param root the element to fill
 * @param course the loaded course
 * @param options { color: [r, g, b], menuItems: [{ label, action }], profile, onPunch(index), resultHint }
 * @returns the race, with waitAtStart(), go(), status(), showOthers(), setHelp(), addSpeedEffect() and close()
 */
export function startOnlineRace(root, course, options) {
  return new Race(root, course, SkiingMode.FREE, null, () => {}, { ...options, managed: true });
}

/** With a game controller: how fast the right stick turns the map, at most, in radians per real second. */
const MAP_TURN_SPEED = 150 * Math.PI / 180;
/** With a game controller: how long a boost lasts, in real seconds. */
export const BOOST_SECONDS = 5;
/** With a game controller: how long the boost takes to charge, in real seconds. */
export const BOOST_CHARGE_SECONDS = 30;
/** With a game controller: the boost gives full gas and this much more speed. */
const BOOST_FACTOR = 1.5;
/** How see-through the other players are on the map: 1 is solid. */
const OTHERS_ALPHA = 0.45;

/**
 * One race on one map.
 * options (all optional):
 *   player      a game controller player, for one part of a split screen (see startPlayerRace)
 *   managed     the start is given from outside (waitAtStart/go), with the same speed for everyone and no
 *               restart or other course from inside the race
 *   color       the arrow's colour, [r, g, b]
 *   menuItems   [{ label, action }] for the ☰ menu in the corner
 *   profile     what the skier is good at (see profile.js)
 *   onPunch     called with the control's index when one is taken
 *   resultHint  the last line of the result box, for a managed race
 *   resultActions [{ label, action }] buttons in the result box, for a managed race
 *   highlightControls a Set of control indexes that blink, such as those that give gadgets
 *   spares            places with spare equipment, drawn on the map: [{ x, y }]
 *   speedFactor       the game speed, a factor on the normal speed (see gameSpeed.js)
 *   trailOverride (at, trail) → the trail type to ski at, such as a trail made during the race
 *   botShare, botScale how many motionärer there are and how large they are drawn, compared with usual (1)
 *   dodgeKey          the key or button that slips past a motionär (see dodge), shown by the one coming
 *   competition       a race for the topplista (see topplista.js): the speed is the same for everyone (kraft and
 *                     tempo cannot be changed, as against others), and the way skied is recorded
 *   record            the way skied is recorded (for the topplista), in a race against others
 *   onFinish          called at the finish with { seconds, splits, route } (route: see recordRoute); may give
 *                     back a promise of a sentence for the result box
 *   resultLink        { label, action }: one more button in the result box, such as to the topplista
 */
class Race {
  constructor(root, course, mode, ergBoost, onBack, options = {}) {
    this.course = course;
    this.layout = course.layout;
    this.mode = mode;
    this.erg = ergBoost != null ? { boost: ergBoost, factor: 1 + ergBoost / 100 } : null;
    this.onBack = onBack;
    this.options = options;
    this.player = options.player ?? null;
    this.managed = !!options.managed;
    this.competition = !!options.competition;
    // The way skied is recorded for the topplista: alone (competition) and on Dagens bana against others (record).
    this.recording = this.competition || !!options.record;
    // Dagens bana anywhere (see DAILY_SETTINGS): the same terms for everyone, also in races against others.
    this.fair = this.competition || !!options.fair;
    this.distanceFactor = isSprint(course) ? SPRINT_SPEED : 1;
    this.color = options.color ?? TAIL;
    this.profile = this.fair ? STANDARD_PROFILE : options.profile ?? STANDARD_PROFILE;
    this.effects = new SpeedEffects();
    // Skiing freely, steering roughly along a trail follows it.
    this.trailAssist = mode === SkiingMode.FREE && course.graph?.edges.length
      ? new TrailAssist(course.graph, course.metersPerPixel, course) : null;
    // Motionärer on the wide trails, to keep away from (trailBots.js); only against others (with game
    // controllers or on one's own device), skiing freely, where one can steer round them. Each race has its
    // own, all in the same places at the same time.
    this.bots = mode === SkiingMode.FREE && this.managed && !this.fair && options.bots !== false && course.graph?.edges.length
      ? new TrailBots(course, seedOf(course.id), options.botShare ?? 1) : null;
    this.botSeconds = 0;
    this.others = [];
    this.paused = false;
    this.waitingForStart = false;
    this.touch = !this.player && isTouchDevice();
    this.menuItems = this.cornerMenuItems();
    // On a phone, a full screen button of its own just left of the ☰ menu; not when opened from the home
    // screen, which fills the screen already.
    // With a SkiErg too, on any screen: the map as large as it can be while pulling.
    this.fullscreenButton = !openedAsApp() && ((Boolean(this.menuItems) && this.touch) || (Boolean(this.erg) && canFullscreen()));
    this.tempoIndex = DEFAULT_TEMPO_INDEX;
    this.pressed = new Set();
    /** The touch stick, from -1 to 1 each way on the screen, or null when it is let go. */
    this.stick = null;
    this.userZoom = 1;
    this.cameraPlaced = false;
    this.shownPunches = 0;
    this.toast = null;
    this.toastUntil = 0;
    this.ergAverage = new ErgAverage();
    this.ergWasConnected = null;
    this.running = true;
    this.stop = () => this.close();
    /** In 3D: seen with the skier's own eyes (view3d.js), steered as one turns and goes; the map in the holder. */
    this.firstPerson = !!options.firstPerson && mode === SkiingMode.FREE && !this.player;

    this.buildDom(root);
    this.startOver();
    // For automatic tests: ?test in the address makes the race reachable from the console.
    if (new URLSearchParams(location.search).has('test')) window.race = this;
    this.bindInput();
    if (this.firstPerson) {
      this.root.classList.add('first-person');
      import('./3d/view3d.js').then(({ FirstPersonView }) => {
        if (this.running) this.view3d = new FirstPersonView(this);
      }).catch((e) => console.error('3D gick inte att starta', e));
    }
    if (this.player) this.help = ['', ''];
    else this.updateHelp();
    this.lastFrame = now();
    this.frame = requestAnimationFrame(() => this.tick());
  }

  // ---------------------------------------------------------------- the screen

  buildDom(root) {
    const player = this.player;
    // On a touch screen, and against others, the map gets the whole screen: the ☰ menu replaces the header.
    const classes = ['race', this.touch ? 'touch' : '', player ? 'player-race' : '',
      this.menuItems ? 'with-corner-menu' : ''].filter(Boolean).join(' ');
    root.innerHTML = `
      <div class="${classes}">
        ${player ? `<header class="player-bar"><b>${escapeHtml(player.name)}</b><span class="player-detail"></span></header>` : ''}
        <header class="race-header">
          <div class="race-titles">
            <div class="race-title">${escapeHtml(this.course.name)}</div>
            <div class="race-subtitle">${escapeHtml(this.course.subtitle)}</div>
          </div>
          <div class="race-header-buttons">
            <button class="btn" data-action="help" title="Så spelar du">❓</button>
            <button class="btn" data-action="restart" title="Börja om (R)">↺<span class="long"> Börja om</span></button>
            <button class="btn" data-action="back" title="Välj en annan bana (Esc)">←<span class="long"> Välj en annan bana</span><span class="short"> Banor</span></button>
          </div>
        </header>
        <div class="race-map">
          <canvas></canvas>
          <div class="panel info"></div>
          <div class="panel splits"></div>
          <div class="toast hidden"></div>
          <div class="notice hidden"></div>
          <div class="help"></div>
          <div class="zones hidden">
            <span class="zone-hint left">◀</span><span class="zone-hint right">▶</span>
            <span class="zone-hint up">▲</span><span class="zone-hint down">▼</span>
          </div>
          <div class="touch-controls"></div>
          <div class="result hidden"></div>
          ${this.fullscreenButton ? `<button class="btn fullscreen-button" aria-label="Helskärm av/på">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6"
              stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button>` : ''}
          ${this.menuItems ? `<button class="btn corner-button" aria-label="Meny">☰</button>
            <div class="corner-menu hidden">${this.menuItems.map((item, i) => `
              <button class="btn" data-menu="${i}">${escapeHtml(item.label)}</button>`).join('')}</div>` : ''}
        </div>
      </div>`;
    this.root = root.querySelector('.race');
    this.mapBox = root.querySelector('.race-map');
    this.canvas = root.querySelector('canvas');
    this.g = this.canvas.getContext('2d');
    this.infoBox = root.querySelector('.info');
    this.splitsBox = root.querySelector('.splits');
    this.toastBox = root.querySelector('.toast');
    this.noticeBox = root.querySelector('.notice');
    this.helpBox = root.querySelector('.help');
    this.resultBox = root.querySelector('.result');
    this.zones = root.querySelector('.zones');
    this.touchControls = root.querySelector('.touch-controls');
    if (this.menuItems) this.bindCornerMenu();
    if (this.fullscreenButton) this.bindFullscreenButton();
    if (player) {
      // The colour is set here and not in the HTML: the page's security rules forbid styles written there.
      this.root.querySelector('.player-bar').style.background = rgba(player.color, 1);
      this.detailBox = this.root.querySelector('.player-detail');
      this.setPlayerDetail(player.padName);
    }
    root.querySelector('[data-action=back]').addEventListener('click', () => this.back());
    root.querySelector('[data-action=restart]').addEventListener('click', () => this.startOver());
    root.querySelector('[data-action=help]')?.addEventListener('click', () => this.openHelp());
    this.buildTouchControls();
    this.resize();
  }

  /** What the ☰ menu in the corner holds, or null for no menu (then the header has the buttons). */
  /** Så spelar du over the race, which waits meanwhile. */
  openHelp() {
    const wasPaused = this.paused;
    this.setPaused(true);
    showHelp('steer', () => this.setPaused(wasPaused));
  }

  cornerMenuItems() {
    let items = this.options.menuItems ?? null;
    if (!items && this.touch && !this.managed) {
      items = [{ label: 'Börja om', action: () => this.startOver() },
        { label: 'Välj en annan bana', action: () => this.back() },
        { label: 'Så spelar du', action: () => this.openHelp() },
        { label: 'Musik på/av', action: () => toggleMusic() }];
    }
    return items;
  }

  /**
   * Phones that can (Android) go full screen at once; an iPhone cannot from Safari, so it is told how to put
   * the game on the home screen, which opens it full screen.
   */
  bindFullscreenButton() {
    const button = this.root.querySelector('.fullscreen-button');
    button.addEventListener('pointerdown', (e) => e.stopPropagation());
    button.addEventListener('click', () => {
      if (canFullscreen()) toggleFullscreen();
      else this.showFullscreenHelp();
    });
  }

  bindCornerMenu() {
    const button = this.root.querySelector('.corner-button');
    this.cornerMenu = this.root.querySelector('.corner-menu');
    // Not through to the map below, where a tap would steer.
    for (const el of [button, this.cornerMenu]) el.addEventListener('pointerdown', (e) => e.stopPropagation());
    button.addEventListener('click', () => this.toggleCornerMenu());
    this.cornerMenu.querySelectorAll('[data-menu]').forEach((b) => b.addEventListener('click', () => {
      this.toggleCornerMenu(false);
      this.menuItems[Number(b.dataset.menu)].action();
    }));
  }

  /** How to get the game full screen on an iPhone: from the home screen. */
  showFullscreenHelp() {
    const box = document.createElement('div');
    box.className = 'fullscreen-help';
    box.innerHTML = `<div class="menu-card">
        <h2>Helskärm på iPhone</h2>
        <div>Safari på iPhone kan inte visa spelet i helskärm. Lägg spelet på hemskärmen i stället, så fyller det
          hela skärmen när du öppnar det därifrån:</div>
        <ol>
          <li>Tryck på <b>Dela</b> (rutan med pilen uppåt) längst ner eller uppe i Safari.</li>
          <li>Välj <b>Lägg till på hemskärmen</b> och tryck <b>Lägg till</b>.</li>
          <li>Öppna <b>Skidorientering</b> från hemskärmen.</li>
        </ol>
        <button class="btn primary huge" data-action="close-help">OK</button>
      </div>`;
    box.addEventListener('pointerdown', (e) => e.stopPropagation());
    box.querySelector('[data-action=close-help]').addEventListener('click', () => box.remove());
    this.root.appendChild(box);
  }

  toggleCornerMenu(open = this.cornerMenu.classList.contains('hidden')) {
    this.cornerMenu.classList.toggle('hidden', !open);
  }

  /** The buttons for phones and tablets: the stick, Fart, and Åk/Stanna or Drag. */
  buildTouchControls() {
    const box = this.touchControls;
    const parts = [];
    const withStick = this.mode === SkiingMode.FREE && !this.erg;
    if (withStick) {
      parts.push('<div class="stick" aria-label="Styrspak"><div class="stick-knob"></div></div>');
      box.classList.add('with-stick');
    }
    if (this.mode === SkiingMode.TRAILS && !this.erg) {
      parts.push('<button class="btn big go" data-touch="go">Åk</button>');
    }
    if (this.erg) {
      parts.push('<button class="btn big go" data-touch="pull">Drag</button>');
    }
    // Against others everyone has the same speed: no Fart button.
    if (!this.erg && !this.managed && !this.competition) {
      parts.push(`<div class="stepper"><span>Fart</span><button class="btn" data-touch="effort-">−</button>
        <b data-value="effort"></b><button class="btn" data-touch="effort+">+</button></div>`);
    }
    box.innerHTML = parts.join('');
    // pointerdown, not click: a pull or a choice must come at once, and a fast series of taps must all count.
    box.querySelectorAll('[data-touch]').forEach((button) => {
      button.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        switch (button.dataset.touch) {
          case 'go': this.stopOrGo(); break;
          case 'pull': this.stopOrGo(); break;
          case 'effort-': this.changeEffort(-EFFORT_STEP); break;
          case 'effort+': this.changeEffort(EFFORT_STEP); break;
          default:
        }
      });
    });
    box.addEventListener('pointerdown', (e) => e.stopPropagation());
    if (withStick) this.bindStick(box.querySelector('.stick'));
  }

  /** The touch stick: the finger drags the knob, which stays inside the ring; let go, it goes back. */
  bindStick(stick) {
    const knob = stick.querySelector('.stick-knob');
    let finger = null;
    const move = (e) => {
      const box = stick.getBoundingClientRect();
      let dx = e.clientX - (box.left + box.width / 2);
      let dy = e.clientY - (box.top + box.height / 2);
      const reach = box.width * STICK_REACH;
      const length = Math.hypot(dx, dy);
      if (length > reach) {
        dx *= reach / length;
        dy *= reach / length;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.stick = { x: dx / reach, y: dy / reach };
    };
    const release = (e) => {
      if (e.pointerId !== finger) return;
      finger = null;
      this.stick = null;
      knob.style.transform = '';
      stick.classList.remove('held');
    };
    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (finger !== null) return;
      finger = e.pointerId;
      stick.setPointerCapture(e.pointerId);
      stick.classList.add('held');
      move(e);
    });
    stick.addEventListener('pointermove', (e) => {
      if (e.pointerId === finger) move(e);
    });
    stick.addEventListener('pointerup', release);
    stick.addEventListener('pointercancel', release);
    stick.addEventListener('lostpointercapture', release);
  }

  resize() {
    const ratio = window.devicePixelRatio || 1;
    const w = this.mapBox.clientWidth;
    const h = this.mapBox.clientHeight;
    this.width = w;
    this.height = h;
    this.canvas.width = Math.round(w * ratio);
    this.canvas.height = Math.round(h * ratio);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.ratio = ratio;
  }

  close() {
    this.running = false;
    cancelAnimationFrame(this.frame);
    this.view3d?.dispose();
    this.view3d = null;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    this.unsubscribe?.();
  }

  back() {
    this.close();
    this.onBack();
  }

  // ---------------------------------------------------------------- input

  bindInput() {
    if (this.player) {
      // The keyboard belongs to the whole split screen; only the size matters here.
      this.onResize = () => this.resize();
      window.addEventListener('resize', this.onResize);
      return;
    }
    this.onKeyDown = (e) => this.keyDown(e);
    this.onKeyUp = (e) => this.pressed.delete(e.code);
    this.onBlur = () => this.pressed.clear();
    this.onResize = () => this.resize();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('resize', this.onResize);
    this.unsubscribe = bluetooth.onChange(() => this.updateHelp());

    // Mouse: a click on the map skis there. Touch: a tap, by the mode; two fingers zoom.
    const pointers = new Map();
    let pinch = null;
    let tap = null;
    const canvas = this.canvas;
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (e.pointerType === 'mouse') {
        if (e.button === 0) this.mapClicked(e.offsetX, e.offsetY);
        return;
      }
      if (pointers.size === 1) {
        tap = { id: e.pointerId, x: e.offsetX, y: e.offsetY, time: now() };
      } else if (pointers.size === 2) {
        tap = null;
        const [a, b] = [...pointers.values()];
        pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.userZoom };
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (tap && tap.id === e.pointerId && Math.hypot(e.offsetX - tap.x, e.offsetY - tap.y) > TAP_MOVE) tap = null;
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.userZoom = clamp(pinch.zoom * d / Math.max(1, pinch.distance), 0.3, 4);
      }
    });
    const end = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (e.type === 'pointerup' && tap && tap.id === e.pointerId) this.tapped(tap.x, tap.y);
      if (tap && tap.id === e.pointerId) tap = null;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rotation = e.deltaY / (e.deltaMode === 1 ? 3 : 100);
      this.userZoom = clamp(this.userZoom * Math.pow(1.15, -rotation), 0.3, 4);
    }, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  keyDown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const first = !this.pressed.has(e.code);
    this.pressed.add(e.code);
    if (first) {
      switch (e.code) {
        case 'Space': this.stopOrGo(); break;
        case 'ArrowLeft': case 'KeyA': this.directionPressed(-1, 0); break;
        case 'ArrowRight': case 'KeyD': this.directionPressed(1, 0); break;
        case 'ArrowUp': case 'KeyW': this.directionPressed(0, -1); break;
        case 'ArrowDown': case 'KeyS': this.directionPressed(0, 1); break;
        case 'KeyR': if (!this.managed) this.startOver(); break;
        case 'KeyT': this.switchFollowTrails(); break;
        case 'KeyF': if (this.fullscreenButton && canFullscreen()) toggleFullscreen(); break;
        case 'Escape':
          if (this.menuItems) this.toggleCornerMenu();
          else if (!this.managed) this.back();
          return;
        default:
      }
    }
    // Q and E repeat while held down; 1–9 and 0 set the effort directly. Not against others: same speed.
    if (this.managed) return;
    if (e.code === 'KeyQ') this.changeEffort(-EFFORT_STEP);
    else if (e.code === 'KeyE') this.changeEffort(EFFORT_STEP);
    else if (/^(Digit|Numpad)[1-9]$/.test(e.code)) this.setEffort(Number(e.code.slice(-1)) * 10);
    else if (e.code === 'Digit0' || e.code === 'Numpad0') this.setEffort(100);
    // + and − sit on different keys on different keyboards: look at the character.
    if (e.key === '+' || e.code === 'NumpadAdd') this.faster();
    else if (e.key === '-' || e.code === 'NumpadSubtract') this.slower();
    if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
  }

  held(...codes) {
    return codes.some((c) => this.pressed.has(c)) ? 1 : 0;
  }

  /** A tap on a touch screen: where to ski in the free mode, a way to go in the other modes. */
  tapped(x, y) {
    // In the free mode the stick steers, not taps on the map.
    if (this.mode === SkiingMode.FREE) return;
    // The screen is split corner to corner into four parts: left, right, top and bottom.
    const dx = (x - this.width / 2) / this.width;
    const dy = (y - this.height / 2) / this.height;
    let zone;
    if (Math.abs(dx) > Math.abs(dy)) zone = dx < 0 ? 'left' : 'right';
    else zone = dy < 0 ? 'up' : 'down';
    this.flashZone(zone);
    if (zone === 'left') this.directionPressed(-1, 0);
    else if (zone === 'right') this.directionPressed(1, 0);
    else if (zone === 'up') this.directionPressed(0, -1);
    else this.directionPressed(0, 1);
  }

  flashZone(zone) {
    const hint = this.zones.querySelector('.' + zone);
    hint.classList.remove('flash');
    void hint.offsetWidth;
    hint.classList.add('flash');
  }

  mapClicked(screenX, screenY) {
    if (this.mode === SkiingMode.TRAILS || this.finished || this.waitingForStart) return;
    const p = this.screenToMap(screenX, screenY);
    if (!p) return;
    this.clickTarget = { x: clamp(p.x, 0, this.course.width - 1), y: clamp(p.y, 0, this.course.height - 1) };
    if (!this.erg) this.started = true;
  }

  faster() {
    if (this.fair) return;
    if (this.firstPerson) return;
    this.tempoIndex = Math.min(TEMPOS.length - 1, this.tempoIndex + 1);
  }

  slower() {
    if (this.fair || this.firstPerson) return;
    this.tempoIndex = Math.max(0, this.tempoIndex - 1);
  }

  setEffort(percent) {
    if (this.erg || this.fair) return;
    this.effort = clamp(percent, this.touch ? TOUCH_MIN : 0, 100);
  }

  changeEffort(step) {
    this.setEffort(this.effort + step);
  }

  stopOrGo() {
    if (this.erg) {
      // With a SkiErg connected, only pulling moves the skier.
      if (!this.ergConnected()) this.keyboardErg.pull(now());
      return;
    }
    if (this.mode !== SkiingMode.TRAILS || this.finished) return;
    this.going = !this.going;
    this.started = true;
  }

  /**
   * Choosing the way with an Xbox controller where the trails are followed (the SkiErg mode, and Följ spåren):
   * the right stick to the right = right in the next junction, to the left = left, down = turn round, up =
   * straight on; or the buttons Y = right, A = left, B = turn round, X = straight on. Each push or press counts
   * once. Any controller connected may be used.
   */
  readTrailPad(realSeconds) {
    const pads = readPads();
    const before = this.padsBefore ?? new Map();
    const now1 = new Map();
    const PUSH = 0.6;
    const RELEASE = 0.35;
    for (const p of pads) {
      const last = before.get(p.index);
      // Newly found (the browser shows a controller after its first press): that press only finds it.
      if (!last) {
        this.showMessage(`🎮 ${p.name} ansluten – höger spak eller Y höger · A vänster · B vänd · LB/RB zoom`, 4);
        now1.set(p.index, { stick: Math.hypot(p.rightX, p.rightY) >= RELEASE ? 'held' : null, pressed: p.pressed });
        continue;
      }
      // The stick: one way at a time, counted when pushed out past PUSH, and again only after coming back in.
      let stick = last.stick;
      const x = p.rightX;
      const y = p.rightY;
      if (stick && Math.hypot(x, y) < RELEASE) stick = null;
      let choice = null;
      if (!stick && Math.hypot(x, y) >= PUSH) {
        stick = Math.abs(x) >= Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up');
        choice = stick;
      }
      const pressed = (button) => p.pressed.has(button) && !last.pressed.has(button);
      this.zoomWithPad(p, realSeconds);
      if (pressed(Button.Y)) choice = 'right';
      if (pressed(Button.A)) choice = 'left';
      if (pressed(Button.B)) choice = 'down';
      if (pressed(Button.X)) choice = 'up';
      if (choice) {
        const [dx, dy] = { right: [1, 0], left: [-1, 0], down: [0, 1], up: [0, -1] }[choice];
        this.directionPressed(dx, dy);
        const twice = this.follower.planned === Turn.LEFT2 || this.follower.planned === Turn.RIGHT2;
        this.showMessage(twice ? `Andra ${choice === 'left' ? 'vänster' : 'höger'} i nästa korsning (om den har två)`
          : { right: 'Höger i nästa korsning', left: 'Vänster i nästa korsning', down: 'Vänder',
            up: 'Rakt fram i nästa korsning' }[choice], 1.5);
      }
      now1.set(p.index, { stick, pressed: p.pressed });
    }
    this.padsBefore = now1;
  }

  /**
   * Skiing freely, a lake or pond with a black edge may not be crossed (Course.isBlocked): going into one, the
   * skier slides along its shore, or stops at it. Water without a black edge may be skied over.
   */
  keepOutOfWater(before) {
    const p = this.skier.position;
    if (!this.course.isBlocked(p.x, p.y) || this.course.isBlocked(before.x, before.y)) return;
    for (const [x, y] of [[p.x, before.y], [before.x, p.y]]) {
      if (!this.course.isBlocked(x, y)) {
        this.skier.x = x;
        this.skier.y = y;
        return;
      }
    }
    this.skier.x = before.x;
    this.skier.y = before.y;
    this.skier.halt();
  }

  /** LB held zooms out and RB zooms in, as the scroll wheel does. */
  zoomWithPad(p, realSeconds) {
    const way = (p.pressed.has(Button.RIGHT_BUMPER) ? 1 : 0) - (p.pressed.has(Button.LEFT_BUMPER) ? 1 : 0);
    if (way !== 0) this.userZoom = clamp(this.userZoom * Math.exp(way * PAD_ZOOM_SPEED * realSeconds), 0.3, 4);
  }

  directionPressed(dx, dy) {
    if (this.mode !== SkiingMode.TRAILS || this.finished) return;
    // The same side twice in a row: the second trail that way, in a junction of five ways (see choose).
    const planned = this.follower.planned;
    if (dx < 0) this.follower.plan(planned === Turn.LEFT || planned === Turn.LEFT2 ? Turn.LEFT2 : Turn.LEFT);
    else if (dx > 0) this.follower.plan(planned === Turn.RIGHT || planned === Turn.RIGHT2 ? Turn.RIGHT2 : Turn.RIGHT);
    else if (dy < 0) this.follower.plan(Turn.STRAIGHT);
    else if (dy > 0) {
      this.trailHeading += Math.PI;
      this.follower.turnAround();
      this.trailStop = Stop.NONE;
    }
  }

  // ---------------------------------------------------------------- the race

  /**
   * In 3D: the kind of trail here as the map draws it (the 3D world measured each trail's line: wide and solid,
   * or narrow and dashed), not as the trail picture says; it decides how fast one goes, skating or poling, and
   * what the box says. Open ski areas (the green grid) and off the trails stay as they were.
   */
  trailIn3d(at, found) {
    const wide = this.view3d?.world?.edgeWide;
    if (!wide || found === TrailType.NONE) return found;
    const ix = Math.round(at.x);
    const iy = Math.round(at.y);
    const t = this.course.trailTypes[iy * this.course.width + ix];
    if (t !== 1 && t !== 2) return found;
    // Following a trail: that trail (at a crossing the nearest could be the other one).
    let edge = this.fp?.onTrail && this.follower?.edge >= 0 ? this.follower.edge : -1;
    if (edge < 0) {
      const place = this.course.graph.nearest(at);
      if (!place || place.gap * this.course.metersPerPixel > 6) return found;
      edge = place.edge;
    }
    const drawn = wide[edge];
    if (drawn == null) return found;
    return drawn ? TrailType.WIDE : TrailType.NARROW;
  }

  /** In 3D: whether the trails are followed by themselves (T switches it). */
  get followTrails() {
    return this.followTrailsChosen ?? FP_FOLLOW_TRAILS;
  }

  /** In 3D: T, following the trails by itself on or off. */
  switchFollowTrails() {
    if (!this.firstPerson) return;
    this.followTrailsChosen = !this.followTrails;
    if (!this.followTrails && this.fp) {
      this.fp.onTrail = false;
      this.fp.waiting = false;
      this.fp.canJoin = true;
    }
    this.showMessage(this.followTrails ? 'Följ spåren på: ↑ följer spåret, ← → väljer väg (T stänger av)'
      : 'Följ spåren av: du styr själv med ← → (T slår på)', 3);
    this.updateHelp();
  }

  get finished() {
    return this.progress.finished;
  }

  startOver() {
    this.fp = null;
    this.botSeconds = 0;
    this.shownHeading = null;
    this.route = [];
    this.finishNote = null;
    this.routeLast = { x: 0, y: 0 };
    this.routeCount = 0;
    const heading = this.layout.startHeading;
    let start = this.layout.start;
    this.follower = new TrailFollower(this.course.graph);
    this.trailStop = Stop.NONE;
    if (this.mode === SkiingMode.TRAILS) {
      const onTrail = this.follower.start(start, heading);
      if (onTrail && Math.hypot(onTrail.position.x - start.x, onTrail.position.y - start.y) <= START_TRAIL_DISTANCE) {
        start = onTrail.position;
      }
    }
    this.skier = new Skier(start, heading);
    this.lookHeading = heading;
    // Along the trails a control or the finish off them is taken from the nearest place on the trails.
    this.routes = null;
    this.ergAhead = 0;
    let radii = null;
    if (this.mode === SkiingMode.TRAILS && this.follower.edge >= 0) {
      this.routes = new TrailRoutes(this.course.graph, this.follower.edge);
      const { controls, finish, controlRadius, finishRadius } = this.layout;
      radii = [...controls, finish].map((p, i) => {
        const usual = (i === controls.length ? finishRadius : controlRadius) * this.course.punchShare;
        const place = this.routes.nearest(p);
        return place !== null && place.gap > usual ? place.gap + OFF_TRAIL_MARGIN : usual;
      });
    }
    this.progress = new RaceProgress(this.layout, this.course.punchShare, radii);
    this.trailHeading = heading;
    this.keyboardErg = new KeyboardErg();
    this.ergReading = NO_READING;
    this.ergAverage.clear();
    this.effort = NORMAL_EFFORT;
    this.clickTarget = null;
    this.going = false;
    this.started = false;
    this.grade = NaN;
    this.trail = TrailType.NONE;
    this.shownPunches = 0;
    this.toast = null;
    this.cameraPlaced = false;
    this.userTurn = 0;
    this.effects.clear();
    this.boostCharge = 0;
    this.boostLeft = 0;
    this.resultShown = false;
    this.resultBox.classList.add('hidden');
  }

  tick() {
    if (!this.running) return;
    const t = now();
    if (this.paused) {
      this.lastFrame = t;
      this.draw();
      this.frame = requestAnimationFrame(() => this.tick());
      return;
    }
    const realSeconds = Math.min(MAX_FRAME_SECONDS, t - this.lastFrame);
    const seconds = realSeconds * this.tempo();
    this.lastFrame = t;
    const at = this.skier.position;
    // Skiing freely an open ski area (the green grid) is as fast as a wide trail; following the trails and with
    // the SkiErg the map is read as before.
    const free = this.player || (!this.erg && this.mode !== SkiingMode.TRAILS);
    let found = free ? this.course.freeSkiingAt(at.x, at.y) : this.course.trailAt(at.x, at.y);
    if (this.firstPerson) found = this.trailIn3d(at, found);
    const trail = this.options.trailOverride ? this.options.trailOverride(at, found) : found;
    let grade;
    if (!this.player && this.mode === SkiingMode.TRAILS) this.readTrailPad(realSeconds);
    if (this.player?.pad.pad) this.zoomWithPad(this.player.pad.pad, realSeconds);
    if (this.player) grade = this.skiWithPad(at, trail, seconds, realSeconds);
    else if (this.erg) grade = this.skiWithErg(at, trail, seconds, t);
    else if (this.mode === SkiingMode.TRAILS) grade = this.skiAlongTrail(at, trail, seconds);
    else grade = this.skiFreely(at, trail, seconds);
    if (this.started && !this.finished) {
      const before = this.progress.punchTimes.length;
      this.progress.update(at, this.skier.position, this.skier.raceSeconds);
      this.effects.update(realSeconds);
      const after = this.progress.punchTimes.length;
      for (let i = before; i < after; i++) this.options.onPunch?.(i);
      if (this.recording) this.recordRoute();
      if (this.finished) {
        this.finishNote = this.options.onFinish?.({ seconds: this.skier.raceSeconds,
          splits: [...this.progress.punchTimes], route: this.route }) ?? null;
      }
    }
    this.turnShownHeading(realSeconds, trail);
    this.botSeconds += seconds;
    if (this.bots && this.started && !this.finished && !this.isHeldStill()) {
      this.watchBots(t);
      this.checkBotCrash(t);
    } else {
      this.dodgeState = null;
    }
    this.trail = trail;
    this.grade = grade;
    this.draw();
    this.view3d?.render(realSeconds);
    this.frame = requestAnimationFrame(() => this.tick());
  }

  /**
   * Where the skier has been, every ROUTE_STEP race seconds, for watching the race again: map pixels, rounded,
   * as [x0, y0, dx1, dy1, dx2, dy2, …], each after the first the step from the one before (short to send).
   */
  recordRoute() {
    const want = Math.floor(this.skier.raceSeconds / ROUTE_STEP) + 1;
    while (this.routeCount < want) {
      const x = Math.round(this.skier.x);
      const y = Math.round(this.skier.y);
      this.route.push(x - this.routeLast.x, y - this.routeLast.y);
      this.routeLast = { x, y };
      this.routeCount++;
    }
  }

  /** Skiing into a motionär: a crash, and standing still for a while. */
  checkBotCrash(t) {
    const kmh = this.skier.speedKmh;
    if (this.bots.crash(this.skier.position, this.botSeconds, t) === null) return;
    const seconds = crashSecondsAt(kmh);
    this.holdStill(seconds);
    this.showMessage(`Du krockade med en motionär i ${Math.round(kmh)} km/h! Du står still i `
      + `${String(seconds).replace('.', ',')} s`, seconds + 1);
    this.options.onBotCrash?.();
  }

  /**
   * Which motionär is about to be skied into, and how soon: dodgeState is null, or { id, state: 'warn' (coming)
   * or 'now' (the moment to slip past, see dodge) }. How soon is measured from how fast the gap closes, in real
   * seconds, so it is the same at every speed and tempo.
   */
  watchBots(t) {
    const crash = BOT_RULES.crashMeters / this.course.metersPerPixel;
    const bot = this.bots.nearestActive(this.skier.position, this.botSeconds, crash * 12, t);
    const last = this.dodgeWatch;
    this.dodgeWatch = bot ? { id: bot.id, distance: bot.distance, t } : null;
    this.dodgeState = null;
    if (!bot || !last || last.id !== bot.id || t <= last.t) return;
    const closing = (last.distance - bot.distance) / (t - last.t);
    this.dodgeClosing = 0.7 * (this.dodgeClosing ?? closing) + 0.3 * closing;
    if (this.dodgeClosing <= 0) return;
    const soon = Math.max(0, bot.distance - crash) / this.dodgeClosing;
    const { warnSeconds, nowSeconds } = BOT_RULES.dodge;
    if (soon <= nowSeconds) this.dodgeState = { id: bot.id, state: 'now' };
    else if (soon <= warnSeconds) this.dodgeState = { id: bot.id, state: 'warn' };
  }

  /**
   * Smita förbi: the SNO button pressed while a motionär is coming. In the right moment the racer slips past;
   * too early, the button rests a little (so it cannot just be pressed again and again).
   * @returns true if the press was about a motionär (whatever came of it), false if none is coming
   */
  dodge() {
    if (!this.dodgeState) return false;
    const t = now();
    if (t < (this.dodgeRestUntil ?? 0)) return true;
    if (this.dodgeState.state === 'now') {
      this.bots.pass(this.dodgeState.id, t);
      this.dodgeState = null;
      this.showMessage('💨 Du smet förbi motionären!', 1.5);
    } else {
      this.dodgeRestUntil = t + BOT_RULES.dodge.earlyRest;
      this.showMessage('För tidigt! Tryck precis innan du når motionären', 1.5);
    }
    return true;
  }

  /** The nearest motionär within some meters, or null (for stealing a pole or ski from them). */
  nearestBot(meters) {
    return this.bots ? this.bots.nearest(this.skier.position, this.botSeconds, meters / this.course.metersPerPixel) : null;
  }

  /** Where the motionärer are now, on the map: [{ id, x, y, heading, color }]. */
  botPlaces() {
    return this.bots ? this.bots.at(this.botSeconds) : [];
  }

  /** A short message over the map, as the one at a control. */
  showMessage(text, seconds) {
    this.toast = text;
    this.toastUntil = now() + seconds;
  }

  tempo() {
    if (this.erg) return 1;
    if (this.managed || this.fair) return TEMPOS[DEFAULT_TEMPO_INDEX];
    if (this.firstPerson) return Math.round(FIRST_PERSON_TEMPO * 2 ** ((this.effort - 50) / 50) * 100) / 100;
    if (this.touch) {
      // Evenly in steps: each 10 % up goes the same share faster, from 2× at 10 % to 16× at 100 %.
      const share = (this.effort - TOUCH_MIN) / (100 - TOUCH_MIN);
      return TOUCH_SLOWEST_TEMPO * (TOUCH_FASTEST_TEMPO / TOUCH_SLOWEST_TEMPO) ** share;
    }
    return TEMPOS[this.tempoIndex];
  }

  /**
   * The free mode with a game controller: the stick gives the way on the screen, the gas the speed and the
   * brake slows down; with the stick let go the skier keeps the heading. A gives a boost once it has charged.
   */
  skiWithPad(at, trail, seconds, realSeconds) {
    const pad = this.player.pad;
    if (this.heldStill(seconds)) return this.gradeAt(at, 0, 0);
    const turnBy = pad.mapTurn() * MAP_TURN_SPEED * realSeconds;
    this.userTurn += turnBy;
    this.cameraTurn = (this.cameraTurn || 0) + turnBy;
    const stick = pad.stick();
    let dirX = 0;
    let dirY = 0;
    if (stick.x !== 0 || stick.y !== 0) {
      const turn = this.cameraTurn || 0;
      dirX = stick.x * Math.cos(turn) - stick.y * Math.sin(turn);
      dirY = stick.x * Math.sin(turn) + stick.y * Math.cos(turn);
    }
    [dirX, dirY] = this.alongTrail(at, dirX, dirY);
    const grade = this.gradeAt(at, dirX, dirY);
    const racing = this.started && !this.waitingForStart && !this.finished;
    if (pad.takeBoostPress() && racing && this.boostCharge >= 1 && !this.fair) {
      this.boostCharge = 0;
      this.boostLeft = BOOST_SECONDS;
    }
    if (this.boostLeft > 0) this.boostLeft = Math.max(0, this.boostLeft - realSeconds);
    else if (racing) this.boostCharge = Math.min(1, this.boostCharge + realSeconds / BOOST_CHARGE_SECONDS);
    if (racing) {
      const gas = this.boostLeft > 0 ? BOOST_FACTOR : pad.throttle();
      this.skier.drive(dirX, dirY, this.speed(trail, grade) * gas, pad.brake(), seconds,
        this.course.metersPerPixel, this.course.width, this.course.height);
      this.keepOutOfWater(at);
    }
    return grade;
  }

  /** Back at the start, waiting for a start together with others: nothing moves until go(). */
  waitAtStart() {
    this.startOver();
    this.waitingForStart = true;
  }

  /** Starts the clock and lets the skier move. */
  go() {
    this.waitingForStart = false;
    this.started = true;
  }

  /** While paused nothing moves and the clock stands still. */
  setPaused(pause) {
    this.paused = pause;
  }

  /** What the others need to know: where the skier is, and the times at the controls. */
  status() {
    return {
      position: this.skier.position, heading: this.skier.heading, punchTimes: this.progress.punchTimes,
      raceSeconds: this.skier.raceSeconds, finished: this.finished,
    };
  }

  /** Lets the camera follow a point on the map, such as another player after the finish; null for the skier. */
  watch(position) {
    this.watched = position;
  }

  /** Hides the result box, to look at the map after the finish; showResult() shows it again. */
  hideResult() {
    this.resultBox.classList.add('hidden');
  }

  /** The other players, drawn as see-through arrows: [{ position, heading, color, label }]. */
  showOthers(others) {
    this.others = others;
  }

  /** The help at the bottom: before the start and while skiing. */
  setHelp(beforeStart, whileSkiing) {
    this.help = [beforeStart, whileSkiing];
  }

  /** The text next to the player's name, such as the controller's name. */
  setPlayerDetail(text) {
    if (this.detailBox) this.detailBox.textContent = text;
  }

  /** The direction steered, bent along the trail when steering roughly along one (see trailAssist.js). */
  alongTrail(at, dirX, dirY) {
    const length = Math.hypot(dirX, dirY);
    if (!this.trailAssist || length === 0) return [dirX, dirY];
    const d = this.trailAssist.direction(at, dirX / length, dirY / length);
    return [d.x, d.y];
  }

  skiFreely(at, trail, seconds) {
    if (this.waitingForStart || this.heldStill(seconds)) return this.gradeAt(at, 0, 0);
    if (this.firstPerson) return this.skiFirstPerson(at, trail, seconds);
    // The keys follow the screen, and the map may be turned: turn the direction onto the map.
    const keyX = this.held('ArrowRight', 'KeyD') - this.held('ArrowLeft', 'KeyA');
    const keyY = this.held('ArrowDown', 'KeyS') - this.held('ArrowUp', 'KeyW');
    const turn = this.cameraTurn || 0;
    let dirX = keyX * Math.cos(turn) - keyY * Math.sin(turn);
    let dirY = keyX * Math.sin(turn) + keyY * Math.cos(turn);
    // The touch stick: its direction on the screen, and how far out it is gives the share of the speed.
    let share = 1;
    const stickLength = this.stick ? Math.hypot(this.stick.x, this.stick.y) : 0;
    if (keyX === 0 && keyY === 0 && stickLength > STICK_DEAD_ZONE) {
      const x = this.stick.x / stickLength;
      const y = this.stick.y / stickLength;
      dirX = x * Math.cos(turn) - y * Math.sin(turn);
      dirY = x * Math.sin(turn) + y * Math.cos(turn);
      share = Math.min(1, (stickLength - STICK_DEAD_ZONE) / (1 - STICK_DEAD_ZONE));
      this.clickTarget = null;
      this.started = true;
    } else if (keyX !== 0 || keyY !== 0) {
      this.clickTarget = null;
      this.started = true;
    } else if (this.clickTarget) {
      const dx = this.clickTarget.x - at.x;
      const dy = this.clickTarget.y - at.y;
      const distance = Math.hypot(dx, dy);
      dirX = distance > 0 ? dx / distance : 0;
      dirY = distance > 0 ? dy / distance : 0;
    } else {
      dirX = 0;
      dirY = 0;
    }
    // Walking to a clicked point goes straight there; keys and the stick get help to follow the trails.
    if (!this.clickTarget) [dirX, dirY] = this.alongTrail(at, dirX, dirY);
    const grade = this.gradeAt(at, dirX, dirY);
    if (this.started && !this.finished) {
      this.skier.advance(dirX, dirY, this.speed(trail, grade) * share, seconds, this.course.metersPerPixel,
        this.course.width, this.course.height);
      this.keepOutOfWater(at);
      if (this.clickTarget && passed(at, this.skier.position, this.clickTarget)) {
        // There: stop on the spot, as in a game where you click to walk.
        this.skier.moveTo(this.clickTarget, this.skier.heading, 0);
        this.skier.halt();
        this.clickTarget = null;
      }
    }
    return grade;
  }

  /**
   * In 3D, with the skier's own eyes, steered as in a racing game:
   * - On a trail the skier keeps to it by itself (↑ goes), and the eyes look along it. A short press on ← or →
   *   chooses that way at the next junction (as in "Följ spåren"); with no choice the skier goes on straight.
   * - Holding ← or → steers out to that side across the trail, and on out of it: then one is cutting across.
   * - Off the trails ← → steer as a car does (the turning builds up and eases off), ↑ goes the way one looks.
   *   Coming onto a trail going about its way, the skier is on it again; crossing it, one cuts on over it.
   * - ↓ / S turns round.
   */
  skiFirstPerson(at, trail, seconds) {
    const fp = this.fp ??= { onTrail: false, offset: 0, lookOff: 0, spin: 0, rate: 0, held: 0, heldFor: 0,
      canJoin: true, waiting: false };
    let steer = this.held('ArrowRight', 'KeyD') - this.held('ArrowLeft', 'KeyA');
    let go = this.held('ArrowUp', 'KeyW') > 0;
    // Space: brake in a snowplough (instead of going).
    const braking = this.held('Space') > 0;
    this.braking = braking;
    let share = 1;
    const stickLength = this.stick ? Math.hypot(this.stick.x, this.stick.y) : 0;
    if (steer === 0 && !go && stickLength > STICK_DEAD_ZONE) {
      steer = Math.abs(this.stick.x) > STICK_DEAD_ZONE ? Math.sign(this.stick.x) : 0;
      go = this.stick.y < -STICK_DEAD_ZONE;
      share = Math.min(1, Math.max(0.3, -this.stick.y));
    }
    // Turning, steering out and looking go by real time, not by the race's tempo (4× and more).
    const real = seconds / this.tempo();
    const back = this.held('ArrowDown', 'KeyS') > 0 || (this.stick?.y ?? 0) > 0.6;
    // ↓ / S turns round only standing still (one turns round in motion by steering, with ← →).
    const standing = this.skier.speedKmh < 0.5;
    const backPressed = back && !this.backHeld && standing;
    if (back && !this.backHeld && !standing) this.showMessage('Stanna först (mellanslag bromsar) för att vända med ↓ – eller sväng runt med ← →', 2.5);
    this.backHeld = back;
    const pressed = steer !== 0 && steer !== fp.held;
    fp.heldFor = steer !== 0 && steer === fp.held ? fp.heldFor + real : 0;
    fp.held = steer;
    this.clickTarget = null;
    if (go) this.started = true;
    const m = this.course.metersPerPixel;
    const reading = this.view3d?.lifted ? READING_SPEED : 1;
    const factor = share * FIRST_PERSON_SPEED * reading;

    if (!fp.onTrail && fp.canJoin !== false && this.followTrails) this.joinTrail(at, fp);
    if (!fp.canJoin) {
      const place = this.course.graph.nearest(at);
      if (!place || place.gap * m > FP_JOIN_METERS + 1.5) fp.canJoin = true;
    }

    if (fp.onTrail) {
      if (backPressed) {
        this.follower.turnAround();
        this.trailHeading += Math.PI;
        fp.spin += Math.PI;
        fp.offset = -fp.offset;
        fp.waiting = false;
      }
      if (pressed) {
        // A short press: the way at the next junction.
        this.follower.plan(steer < 0 ? Turn.LEFT : Turn.RIGHT);
        this.showMessage(steer < 0 ? 'Vänster i nästa korsning' : 'Höger i nästa korsning', 1.2);
      }
      const drifting = steer !== 0 && fp.heldFor > FP_HOLD_SECONDS && !fp.waiting;
      if (drifting) {
        // Held: out across the trail, and the eyes turn that way a little.
        if (this.follower.planned !== Turn.NONE) this.follower.plan(Turn.NONE);
        fp.offset += steer * FP_DRIFT_SPEED * Math.min(1, (fp.heldFor - FP_HOLD_SECONDS) / 0.3 + 0.3) * real;
      } else {
        fp.offset *= Math.exp(-real / FP_CENTER_SECONDS);
      }
      fp.lookOff += ((drifting ? steer * 0.3 : 0) - fp.lookOff) * (1 - Math.exp(-real / 0.2));
      const centre = this.follower.here(Stop.NONE).position;
      const type = this.trailIn3d(centre, this.course.trailAt(centre.x, centre.y));
      const half = (type === TrailType.WIDE ? 2.5 : 0.8) + FP_LEAVE_METERS;
      if (Math.abs(fp.offset) > half) {
        // Out of the trail: cutting across from here, turned a little that way.
        fp.onTrail = false;
        fp.canJoin = false;
        this.lookHeading = this.trailHeading + fp.lookOff - fp.spin + steer * 0.25;
        fp.rate = steer * FP_TURN_RATE * 0.5;
        fp.spin = 0;
        fp.lookOff = 0;
        this.follower.plan(Turn.NONE);
      } else {
        const ground = type === TrailType.NONE ? TrailType.NARROW : type;
        const grade = this.gradeAt(at, Math.sin(this.trailHeading), -Math.cos(this.trailHeading));
        const target = go && this.started && !this.finished ? this.speed(ground, grade) * factor : 0;
        const pixels = braking ? this.plough(seconds, grade) : this.skier.changeSpeed(target, seconds, m);
        const step = this.follower.advance(pixels);
        if (step === null || step.stop === Stop.TRAIL_ENDS) {
          // The trail ends: on from here, freely.
          fp.onTrail = false;
          fp.canJoin = false;
          this.lookHeading = this.trailHeading;
        } else {
          fp.waiting = step.stop === Stop.CHOOSE_WAY;
          if (fp.waiting) {
            this.skier.halt();
            if (!this.shownChoose) this.showMessage('Korsning: välj väg med ← eller →', 2);
            this.shownChoose = true;
          } else {
            this.shownChoose = false;
          }
          const moved = Math.max(pixels, 0.3);
          const turn = angleBetween(this.trailHeading, step.heading);
          if (!fp.waiting || Math.abs(turn) < Math.PI / 2) this.trailHeading += turn * (1 - Math.exp(-moved / TURN_PIXELS));
          const h = this.trailHeading;
          const side = fp.offset / m;
          // The trail's line is drawn from pixel to pixel: smoothed along the way, so the skier goes in smooth
          // bends and straight on where the trail is straight, not in small steps from side to side.
          const centre = this.smoothedOnTrail(step.position, FP_SMOOTH_METERS / m);
          const position = { x: centre.x + Math.cos(h) * side, y: centre.y + Math.sin(h) * side };
          this.skier.moveTo(position, h, seconds);
          fp.spin = Math.max(0, fp.spin - LOOK_TURN_ROUND_SPEED * real);
          this.lookHeading = h + fp.lookOff - fp.spin;
          this.lookHeading = Math.atan2(Math.sin(this.lookHeading), Math.cos(this.lookHeading));
          return grade;
        }
      }
    }

    // Off the trails: steered as a car.
    if (backPressed) this.turnRoundLeft = (this.turnRoundLeft || 0) + Math.PI;
    if (this.turnRoundLeft > 0) {
      const step = Math.min(this.turnRoundLeft, LOOK_TURN_ROUND_SPEED * real);
      this.lookHeading += step;
      this.turnRoundLeft -= step;
    }
    fp.rate += (steer * FP_TURN_RATE - fp.rate) * (1 - Math.exp(-real / FP_TURN_EASE));
    this.lookHeading += fp.rate * real;
    this.lookHeading = Math.atan2(Math.sin(this.lookHeading), Math.cos(this.lookHeading));
    const dirX = go ? Math.sin(this.lookHeading) : 0;
    const dirY = go ? -Math.cos(this.lookHeading) : 0;
    const grade = this.gradeAt(at, dirX, dirY);
    if (this.started && !this.finished) {
      if (braking) {
        const along = this.gradeAt(at, Math.sin(this.lookHeading), -Math.cos(this.lookHeading));
        const pixels = this.plough(seconds, along);
        this.skier.heading = this.lookHeading;
        this.skier.x = Math.max(0, Math.min(this.course.width - 1, this.skier.x + Math.sin(this.lookHeading) * pixels));
        this.skier.y = Math.max(0, Math.min(this.course.height - 1, this.skier.y - Math.cos(this.lookHeading) * pixels));
        this.skier.passTime(seconds);
      } else {
        this.skier.advance(dirX, dirY, this.speed(trail, grade) * factor, seconds, m, this.course.width, this.course.height);
      }
      this.keepOutOfWater(at);
    }
    return grade;
  }

  /** The place on the trail averaged over `reach` pixels back and ahead along it (weighted to the middle). */
  smoothedOnTrail(position, reach) {
    let x = 0;
    let y = 0;
    let total = 0;
    const steps = 6;
    for (let k = -steps; k <= steps; k++) {
      const d = (k / steps) * reach;
      const p = k === 0 ? position : k > 0 ? this.follower.pointAhead(d) : this.follower.pointBehind(position, -d);
      const w = steps + 1 - Math.abs(k);
      x += p.x * w;
      y += p.y * w;
      total += w;
    }
    return { x: x / total, y: y / total };
  }

  /**
   * In 3D, braking in a snowplough: slows the skier, more uphill, less downhill (grade in percent, along the way
   * skied). Returns how far the skier goes, in map pixels.
   */
  plough(seconds, grade) {
    const slope = Number.isFinite(grade) ? grade / 100 : 0;
    const decel = PLOUGH_METERS_PER_SECOND2 + GRAVITY * Math.sin(Math.atan(slope));
    let v = this.skier.speedKmh / 3.6;
    v = Math.max(0, v - decel * seconds);
    this.skier.speedKmh = v * 3.6;
    return v * seconds / this.course.metersPerPixel;
  }

  /** In 3D, off the trails: onto a trail when right by one and going about its way (not across it). */
  joinTrail(at, fp) {
    const place = this.course.graph.nearest(at);
    if (!place || place.gap * this.course.metersPerPixel > FP_JOIN_METERS) return;
    const edge = this.course.graph.edge(place.edge);
    const a = edge.pointAt(Math.max(0, place.distance - 4));
    const b = edge.pointAt(Math.min(edge.length, place.distance + 4));
    const way = Math.atan2(b.x - a.x, -(b.y - a.y));
    const off = Math.abs(angleBetween(this.lookHeading, way));
    if (Math.min(off, Math.PI - off) > FP_JOIN_ANGLE || this.turnRoundLeft > 0) return;
    const step = this.follower.start(at, this.lookHeading);
    if (!step) return;
    fp.onTrail = true;
    fp.waiting = false;
    fp.spin = 0;
    fp.lookOff = angleBetween(step.heading, this.lookHeading);
    this.trailHeading = step.heading;
    // From where the skier is, to the side of the middle, drawn in smoothly.
    const h = step.heading;
    fp.offset = ((at.x - step.position.x) * Math.cos(h) + (at.y - step.position.y) * Math.sin(h)) * this.course.metersPerPixel;
    this.follower.plan(Turn.NONE);
  }

  /**
   * With the SkiErg: what the SkiErg shows is double poling on a narrow trail on the flat. The map gives that
   * speed on a narrow trail on the flat, more on a wide trail and downhill, less uphill, as the course's speeds
   * from GPX tracks say (Course.speedKmh): the same share as for everyone skiing the course.
   */
  ergTerrain(trail, grade) {
    const narrow = this.course.speedKmh(TrailType.NARROW, 0);
    const ground = trail === TrailType.WIDE ? TrailType.WIDE : TrailType.NARROW;
    const factor = this.course.speedKmh(ground, Number.isNaN(grade) ? 0 : grade) / narrow;
    return Number.isFinite(factor) && factor > 0 ? factor : 1;
  }

  skiWithErg(at, trail, seconds, t) {
    if (this.ergConnected()) {
      // From the distance the speed is an average already, and stops when the pulling stops.
      const reading = bluetooth.reading();
      this.ergReading = reading.fromDistance ? reading : this.ergAverage.add(t, reading);
    } else {
      this.ergAverage.clear();
      this.ergReading = this.keyboardErg.read(t);
    }
    if (!this.started && this.ergReading.metersPerSecond >= START_ERG_SPEED) {
      this.started = true;
      this.going = true;
    }
    const grade = this.gradeAt(at, Math.sin(this.trailHeading), -Math.cos(this.trailHeading));
    this.ergGround = { wide: trail === TrailType.WIDE, grade: Number.isNaN(grade) ? 0 : grade };
    this.ergTerrainFactor = this.ergTerrain(trail, grade);
    const kmh = this.ergReading.metersPerSecond * this.erg.factor * this.ergTerrainFactor * 3.6;
    return this.followTrail(at, seconds, this.skier.holdSpeed(kmh, seconds, this.course.metersPerPixel));
  }

  ergConnected() {
    return bluetooth.state === ErgState.CONNECTED;
  }

  skiAlongTrail(at, trail, seconds) {
    const grade = this.gradeAt(at, Math.sin(this.trailHeading), -Math.cos(this.trailHeading));
    if (!this.started || this.finished) return grade;
    // Gaps in the trail lines (under the purple course lines) count as narrow trail.
    const ground = trail === TrailType.NONE ? TrailType.NARROW : trail;
    const pixels = this.skier.changeSpeed(this.going ? this.speed(ground, grade) : 0, seconds,
      this.course.metersPerPixel);
    return this.followTrail(at, seconds, pixels);
  }

  followTrail(at, seconds, pixels) {
    const grade = this.gradeAt(at, Math.sin(this.trailHeading), -Math.cos(this.trailHeading));
    if (!this.started || this.finished) return grade;
    const step = this.follower.advance(pixels);
    if (step === null) {
      this.skier.halt();
      this.skier.moveTo(at, this.trailHeading, seconds);
      return grade;
    }
    this.trailStop = step.stop;
    if (this.trailStop !== Stop.NONE) this.skier.halt();
    // The arrow turns smoothly; the position follows the trail exactly.
    const moved = Math.max(pixels, 0.3);
    const turn = angleBetween(this.trailHeading, step.heading);
    if (this.trailStop === Stop.NONE || Math.abs(turn) < Math.PI / 2) {
      this.trailHeading += turn * (1 - Math.exp(-moved / TURN_PIXELS));
    }
    this.skier.moveTo(step.position, this.trailHeading, seconds);
    return grade;
  }

  speed(trail, grade) {
    const slope = Number.isNaN(grade) ? 0 : grade;
    return this.course.speedKmh(trail, slope) * SPEED_FACTOR * (this.options.speedFactor ?? 1) * this.mode.speedFactor
      * this.distanceFactor
      * this.effort / NORMAL_EFFORT
      * profileFactor(this.profile, trail.key, grade) * this.effects.factor();
  }

  /**
   * Makes the skier faster or slower for a while, as a boost or a gadget.
   * @param factor such as 1.3 for 30 % faster
   * @param seconds how long, in real seconds (not sped up by the tempo)
   * @param name what it is
   */
  addSpeedEffect(factor, seconds, name = '') {
    this.effects.add(factor, seconds, name);
  }

  /** As addSpeedEffect, but fading from factor down to nothing over the time (see SpeedEffects.addFading). */
  addFadingSpeedEffect(factor, seconds, name = '') {
    this.effects.addFading(factor, seconds, name);
  }

  /** True while held still (see holdStill). */
  isHeldStill() {
    return Boolean(this.stillUntil) && now() < this.stillUntil;
  }

  /** Stops the skier, who cannot move for some seconds; the clock goes on. */
  holdStill(seconds) {
    this.stillUntil = now() + seconds;
    this.skier.halt();
  }

  /** While held still: stands still, and the race clock goes on. Returns true when held. */
  heldStill(seconds) {
    if (!this.stillUntil || now() >= this.stillUntil) return false;
    this.skier.halt();
    if (this.started && !this.finished) this.skier.passTime(seconds);
    return true;
  }

  /** As addSpeedEffect, but replaces the effect with the same key: for one kept up while something goes on. */
  setSpeedEffect(key, factor, seconds) {
    this.effects.set(key, factor, seconds);
  }

  /** A trail made during the race that the trail help follows too: [x0, y0, x1, y1, …] in map pixels. */
  addAssistLine(flat) {
    this.trailAssist?.addLine(flat);
  }

  /**
   * Lines drawn on the map, under the course, such as those gadgets leave:
   * [{ points: [{ x, y }], color: [r, g, b], meters: width, dashed }].
   */
  setMarks(marks) {
    this.marks = marks;
  }

  gradeAt(at, dirX, dirY) {
    if (this.course.elevation == null) return NaN;
    let dx = dirX;
    let dy = dirY;
    if (dx === 0 && dy === 0) {
      dx = Math.sin(this.skier.heading);
      dy = -Math.cos(this.skier.heading);
    }
    return this.course.gradeAt(at.x, at.y, dx, dy);
  }

  // ---------------------------------------------------------------- texts

  /** The help at the bottom: one text before the start and one during the race. */
  updateHelp() {
    const touch = this.touch;
    if (this.erg) {
      const connected = this.ergConnected();
      if (this.ergWasConnected === connected) return;
      this.ergWasConnected = connected;
      const keys = touch
        ? 'Tryck vänster / höger del av skärmen för väg i nästa korsning  ·  övre = rakt fram  ·  nedre = vänd'
        : 'A / ← vänster och D / → höger i nästa korsning  ·  W / ↑ rakt fram  ·  S / ↓ vänd  ·  R börja om';
      const pad = '  ·  🎮 Xbox: höger spak, eller Y höger · A vänster · B vänd · LB/RB zoom'
        + (this.fullscreenButton && !touch ? '  ·  F helskärm' : '');
      const pull = touch ? 'Drag-knappen' : 'mellanslag';
      this.help = connected
        ? ['SkiErg ansluten – dra i SkiErgen för att börja  ·  ta kontrollerna i ordning',
          'Dra i SkiErgen för att åka  ·  ' + keys + pad]
        : [`INGEN SKIERG ANSLUTEN – tryck på ${pull} för att åka (varje tryck = ett drag)`,
          `Ingen SkiErg: ${pull} = ett drag  ·  ` + keys + pad];
    } else if (this.mode === SkiingMode.TRAILS) {
      this.help = touch
        ? ['Tryck på Åk för att börja  ·  ta kontrollerna i ordning',
          'Tryck vänster / höger del av skärmen för väg i nästa korsning  ·  övre = rakt fram  ·  nedre = vänd']
        : ['Tryck på mellanslag för att börja åka  ·  ta kontrollerna i ordning',
          'Mellanslag stanna/åk  ·  ← → välj väg i nästa korsning  ·  ↑ rakt fram  ·  ↓ vänd  ·  '
            + 'Q / E fart  ·  + / − tempo  ·  R börja om'];
    } else if (this.firstPerson) {
      this.help = touch
        ? ['3D: spaken framåt åker, åt sidorna svänger, bakåt vänder  ·  ta kontrollerna i ordning',
          'Spaken framåt = åk, åt sidan = sväng  ·  kartan sitter i kartstället']
        : this.followTrails
          ? ['3D: ↑ åk (spåret följs av sig själv)  ·  tryck ← → välj väg i korsningen  ·  håll ← → gena  ·  ↓ vänd',
            '↑ / W åk  ·  mellanslag bromsa (plog)  ·  tryck ← → väg i nästa korsning  ·  håll ← → ut ur spåret och styr  ·  ↓ / S vänd  ·  K läs kartan (halv fart)  ·  T följ spåren av  ·  Q / E kraft och tempo  ·  R börja om']
          : ['3D: ↑ åk  ·  ← → styr  ·  ↓ vänd  ·  mellanslag bromsa  ·  ta kontrollerna i ordning',
            '↑ / W åk  ·  ← → / A D styr  ·  mellanslag bromsa (plog)  ·  ↓ / S vänd  ·  K läs kartan (halv fart)  ·  T följ spåren på  ·  Q / E kraft och tempo  ·  R börja om'];
    } else {
      this.help = touch
        ? ['Styr med spaken nere till vänster  ·  ta kontrollerna i ordning',
          'Spaken styr – längre ut går fortare  ·  nyp med två fingrar för att zooma']
        : ['Klicka på kartan dit du vill åka, eller tryck på en piltangent  ·  ta kontrollerna i ordning',
          'Styr: klicka på kartan eller piltangenterna / W A S D  ·  '
            + (this.fair ? 'samma fart för alla' : 'Q / E fart  ·  + / − tempo') + '  ·  R börja om  ·  scrolla för zoom'];
    }
  }

  notice() {
    if (this.mode !== SkiingMode.TRAILS || !this.started || this.finished) return '';
    const touch = this.touch;
    if (!this.going) return touch ? 'Stannad – tryck på Åk för att åka vidare' : 'Stannad – tryck på mellanslag för att åka vidare';
    switch (this.trailStop) {
      case Stop.TRAIL_ENDS:
        return touch ? 'Spåret tar slut – tryck på nedre delen av skärmen för att vända'
          : 'Spåret tar slut – tryck ↓ eller S för att vända';
      case Stop.CHOOSE_WAY:
        return touch ? 'Korsning – tryck på vänster eller höger del av skärmen' : 'Korsning – välj ← vänster eller → höger';
      default:
        return this.follower.planned === Turn.NONE ? '' : 'Nästa korsning: ' + this.follower.planned.name;
    }
  }

  ergText() {
    if (!this.erg) return null;
    const real = this.ergConnected();
    const r = this.ergReading;
    const rate = r.strokesPerMinute > 0 ? ` · ${Math.round(r.strokesPerMinute)} drag/min` : '';
    const boost = this.erg.boost === 0 ? '' : ` (+${this.erg.boost} %)`;
    const ground = this.ergGround;
    const slope = !ground || Math.abs(ground.grade) < 1.5 ? ''
      : ` · ${Math.round(Math.abs(ground.grade))} % ${ground.grade > 0 ? 'uppför' : 'nedför'}`;
    const where = ground ? ` · ${ground.wide ? 'bredspår' : 'smalspår'}${slope}` : '';
    return [(real ? 'SkiErg ' : 'Ingen SkiErg – drag ') + paceText(r.metersPerSecond) + ' /500 m' + rate,
      'På kartan ' + paceText(r.metersPerSecond * this.erg.factor * (this.ergTerrainFactor ?? 1)) + ' /500 m' + boost + where];
  }

  // ---------------------------------------------------------------- drawing

  draw() {
    if (this.mapBox.clientWidth !== this.width || this.mapBox.clientHeight !== this.height) this.resize();
    if (this.touch) {
      const controlsHeight = this.touchControls.offsetHeight;
      if (controlsHeight !== this.controlsHeight) {
        this.controlsHeight = controlsHeight;
        this.root.style.setProperty('--controls', controlsHeight + 'px');
      }
    }
    const punches = this.progress.punchTimes;
    if (punches.length > this.shownPunches && !this.finished) {
      const index = punches.length - 1;
      const previous = index === 0 ? 0 : punches[index - 1];
      this.toast = `Kontroll ${punches.length}   ${formatTime(punches[index])}   (sträcka ${formatTime(punches[index] - previous)})`;
      this.toastUntil = now() + TOAST_SECONDS;
    }
    this.shownPunches = punches.length;

    this.moveCamera();
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = 'rgb(235, 243, 250)';
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    g.save();
    this.applyCamera(g);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    // Zoomed in, the sharper map is drawn over the same area; zoomed out, the ordinary one is enough.
    const detail = this.course.detail;
    if (detail && this.cameraZoom * this.ratio > 1.1) {
      g.drawImage(detail, 0, 0, this.course.width, this.course.height);
    } else {
      g.drawImage(this.course.map, 0, 0);
    }
    if (this.marks) this.drawMarks(g);
    this.drawCourse(g);
    if (this.options.spares?.length) this.drawSpares(g);
    if (this.bots) this.drawBots(g);
    g.restore();
    const part = this.mapPart();
    if (part) this.drawNumbers(g, part.from + 1, part.to);
    else if (this.layout.joinedLegs.size > 0) this.drawNumbers(g);
    this.drawOthers(g);
    this.drawTail(g);
    if (this.clickTarget) this.drawMoveTarget(g, this.mapToScreen(this.clickTarget));
    this.drawArrow(g, this.mapToScreen(this.skier.position), (this.shownHeading ?? this.skier.heading) - this.cameraTurn,
      this.color);
    this.drawPanels();
  }

  /**
   * The way the arrow points turns smoothly after the skier's heading. Along a trail the heading follows the
   * trail's line from pixel to pixel, and the help that keeps one on the trail nudges it this way and that, so
   * drawn as it is the arrow would shake back and forth. Turning back (more than ARROW_SNAP) shows at once.
   */
  turnShownHeading(realSeconds, trail) {
    const target = this.headingOnTrail(trail, realSeconds) ?? this.skier.heading;
    if (this.shownHeading == null || !Number.isFinite(this.shownHeading)) {
      this.shownHeading = target;
      return;
    }
    const diff = angleBetween(this.shownHeading, target);
    const share = Math.abs(diff) > ARROW_SNAP ? 1 : 1 - Math.exp(-realSeconds / ARROW_SMOOTH_SECONDS);
    this.shownHeading += diff * share;
  }

  /**
   * Skiing freely (one may cut across) but on a trail, the help that keeps one on it nudges the heading this
   * way and that from pixel to pixel: there the arrow shows the way skied over the last piece of trail
   * instead, as where the trails are followed. Not when the player steers clearly another way (leaving the
   * trail, or turning back), nor off the trails: then the arrow shows the heading as before. The heading
   * itself shakes too much to tell that from one frame: it is compared over a little while.
   */
  headingOnTrail(trail, realSeconds) {
    const heading = this.skier.heading;
    if (this.steadyHeading == null) this.steadyHeading = heading;
    this.steadyHeading += angleBetween(this.steadyHeading, heading) * (1 - Math.exp(-realSeconds / STEADY_SECONDS));
    const at = this.skier.position;
    const path = this.pathBehind ?? (this.pathBehind = []);
    const last = path[path.length - 1];
    if (last && dist(last, at) > PATH_JUMP) path.length = 0;
    if (!last || dist(last, at) >= 0.5) path.push({ x: at.x, y: at.y });
    if (path.length > 6 * PATH_LENGTH) path.shift();
    const free = this.player || (!this.erg && this.mode !== SkiingMode.TRAILS);
    if (!free || trail === TrailType.NONE || this.clickTarget) return null;
    let left = PATH_LENGTH;
    let from = at;
    for (let i = path.length - 1; i >= 0 && left > 0; i--) {
      left -= dist(from, path[i]);
      from = path[i];
    }
    if (left > 0) return null;
    const skied = headingOf(from, at);
    if (Math.abs(angleBetween(skied, heading)) > ARROW_SNAP) {
      // Turned back: the way skied begins anew.
      path.length = 0;
      this.steadyHeading = heading;
      return null;
    }
    return Math.abs(angleBetween(skied, this.steadyHeading)) <= PATH_FOLLOWS ? skied : null;
  }

  /** From map pixels to the screen (CSS pixels). */
  applyCamera(g) {
    g.translate(this.width / 2, this.height / 2);
    g.scale(this.cameraZoom, this.cameraZoom);
    g.rotate(-this.cameraTurn);
    g.translate(-this.cameraX, -this.cameraY);
  }

  mapToScreen(p) {
    const dx = (p.x - this.cameraX) * this.cameraZoom;
    const dy = (p.y - this.cameraY) * this.cameraZoom;
    const c = Math.cos(-this.cameraTurn);
    const s = Math.sin(-this.cameraTurn);
    return { x: this.width / 2 + dx * c - dy * s, y: this.height / 2 + dx * s + dy * c };
  }

  screenToMap(x, y) {
    if (!this.cameraZoom) return null;
    const dx = (x - this.width / 2) / this.cameraZoom;
    const dy = (y - this.height / 2) / this.cameraZoom;
    const c = Math.cos(this.cameraTurn);
    const s = Math.sin(this.cameraTurn);
    return { x: this.cameraX + dx * c - dy * s, y: this.cameraY + dx * s + dy * c };
  }

  moveCamera() {
    const target = this.cameraTarget();
    const t = now();
    if (!this.cameraPlaced) {
      [this.cameraX, this.cameraY, this.cameraTurn, this.cameraZoom] = target;
      this.cameraPlaced = true;
    } else {
      // A pinch or the scroll wheel zooms at once, so the map follows the fingers.
      if (this.shownUserZoom && this.userZoom !== this.shownUserZoom) {
        this.cameraZoom = clamp(this.cameraZoom * this.userZoom / this.shownUserZoom, MIN_ZOOM, MAX_ZOOM);
      }
      const seconds = Math.min(0.1, t - this.cameraTime);
      const step = 1 - Math.exp(-seconds / CAMERA_SECONDS);
      const zoomStep = 1 - Math.exp(-seconds / ZOOM_SECONDS);
      this.cameraX += (target[0] - this.cameraX) * step;
      this.cameraY += (target[1] - this.cameraY) * step;
      // A game controller turns the map itself, at once; a new leg turns it slowly, so the player keeps track.
      const turnStep = this.player || this.firstPerson ? 1 : 1 - Math.exp(-seconds / TURN_SECONDS);
      const turn = target[2] - this.cameraTurn;
      this.cameraTurn += Math.atan2(Math.sin(turn), Math.cos(turn)) * turnStep;
      this.cameraZoom += (target[3] - this.cameraZoom) * zoomStep;
    }
    this.shownUserZoom = this.userZoom;
    this.cameraTime = t;
  }

  /**
   * The parts of the map that boxes cover (the clock, the splits, the help, the buttons), in pixels on the map,
   * measured again now and then; and the largest free rectangle between them, where the camera frames the skier
   * and the controls.
   */
  freeArea() {
    const t = now();
    if (this.free && t - this.freeMeasured < BOX_MEASURE_SECONDS && this.free.W === this.width
      && this.free.H === this.height) return this.free;
    const W = this.width;
    const H = this.height;
    const origin = this.mapBox.getBoundingClientRect();
    const boxes = [];
    const elements = [this.infoBox, this.splitsBox, this.helpBox,
      ...this.mapBox.querySelectorAll('.touch-controls > *, .fullscreen-button, .corner-button, .zones:not(.hidden) .zone-hint')];
    for (const element of elements) {
      if (!element || element.classList.contains('hidden') || element.hidden) continue;
      const r = element.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      // A box over nearly the whole map (such as a menu) is not a box to keep out of.
      if (r.width > W * 0.9 && r.height > H * 0.6) continue;
      boxes.push({ left: r.left - origin.left - BOX_GAP, top: r.top - origin.top - BOX_GAP,
        right: r.right - origin.left + BOX_GAP, bottom: r.bottom - origin.top + BOX_GAP });
    }
    // The largest rectangle with sides at the screen's edges or the boxes' edges that no box covers.
    const lefts = [0, ...boxes.map((b) => b.right)].filter((v) => v >= 0 && v < W);
    const rights = [W, ...boxes.map((b) => b.left)].filter((v) => v > 0 && v <= W);
    const tops = [0, ...boxes.map((b) => b.bottom)].filter((v) => v >= 0 && v < H);
    const bottoms = [H, ...boxes.map((b) => b.top)].filter((v) => v > 0 && v <= H);
    let best = { left: 0, top: 0, right: W, bottom: H, area: -1 };
    for (const left of lefts) {
      for (const right of rights) {
        if (right - left < W * 0.3) continue;
        for (const top of tops) {
          for (const bottom of bottoms) {
            if (bottom - top < H * 0.3) continue;
            // A wide and high area counts for more than a thin one, as legs go every way.
            const area = (right - left) * (bottom - top) * Math.min(1, (right - left) / (bottom - top) * 2, (bottom - top) / (right - left) * 2);
            if (area <= best.area) continue;
            if (boxes.some((b) => b.left < right && b.right > left && b.top < bottom && b.bottom > top)) continue;
            best = { left, top, right, bottom, area };
          }
        }
      }
    }
    if (best.area < 0) best = { left: 0, top: 0, right: W, bottom: H };
    this.free = { ...best, width: best.right - best.left, height: best.bottom - best.top,
      middleX: (best.left + best.right) / 2, middleY: (best.top + best.bottom) / 2, W, H };
    this.freeMeasured = t;
    return this.free;
  }

  /**
   * With a SkiErg: the skier, the control and a way there along the trails (the fastest), as large as they go,
   * so the way to the control is always seen, however far round it goes. When no junction is left before the
   * control, the next leg comes in too (its control and a way there), slowly, as there is nothing to choose
   * before the control.
   */
  ergFrame(frame, leg, skier, to) {
    const { controls, finish, controlRadius } = this.layout;
    const pad = controlRadius * ERG_FRAME_PAD;
    const points = [skier, to];
    let clear = false;
    const f = this.follower;
    if (this.routes && f.edge >= 0) {
      const edge = this.course.graph.edge(f.edge);
      const route = this.routes.route(this.routes.field(leg, to), f.edge, f.forward ? f.along : edge.length - f.along,
        f.forward, controlRadius);
      if (route) {
        points.push(...route.points);
        clear = route.ahead && !route.junction;
      }
    }
    const after = leg < controls.length - 1 ? controls[leg + 1] : leg === controls.length - 1 ? finish : null;
    // Slowly in and out, so the camera does not jump at the last junction.
    const t = now();
    const seconds = Math.min(0.1, Math.max(0, t - (this.ergAheadTime ?? t)));
    this.ergAheadTime = t;
    const goal = clear && after !== null ? 1 : 0;
    this.ergAhead += (goal - this.ergAhead) * (1 - Math.exp(-seconds / ERG_AHEAD_SECONDS));
    if (Math.abs(goal - this.ergAhead) < 0.002) this.ergAhead = goal;
    const close = frame(points, pad, ERG_FRAME_SHARE, ERG_FRAME_SHARE);
    if (this.ergAhead <= 0 || after === null) return close;
    const more = [...points, after];
    const atControl = this.routes.nearest(to);
    if (atControl) {
      const next = this.routes.route(this.routes.field(leg + 1, after), atControl.edge, atControl.distance, null,
        controlRadius);
      if (next) more.push(...next.points);
    }
    const far = frame(more, pad, ERG_FRAME_SHARE, ERG_FRAME_SHARE);
    const eased = this.ergAhead * this.ergAhead * (3 - 2 * this.ergAhead);
    // What must be seen is the way to this control; the next leg comes in as far as it goes.
    return { zoom: close.zoom + (Math.min(close.zoom, far.zoom) - close.zoom) * eased,
      right: close.right + (far.right - close.right) * eased, down: close.down + (far.down - close.down) * eased,
      box: close.box };
  }

  /**
   * Turned so the leg points up, and framing the skier and the next control in the free part of the screen
   * (freeArea): zooming in slowly as the skier gets near the control, so what is skied already goes off the
   * screen but the control is always on it. Well before the control the next one comes in too, so the player can
   * read in to the next leg in time. The skier is never under a box or out at the edge, and the camera keeps to
   * the map.
   */
  cameraTarget() {
    // Watching someone else: the camera follows them, as turned and zoomed as it is.
    if (this.watched) return [this.watched.x, this.watched.y, this.cameraTurn, this.cameraZoom];
    const skier = this.skier.position;
    if (this.firstPerson) {
      // The map in the holder (the middle square of the drawing): the control one is going to and the skier, both
      // on it and as large as they fit (the middle between them, a little nearer the control), and turned the way
      // one looks, as a skier turns the holder. The middle is kept in from the map's edges, so the holder is filled
      // with map and not with the blank round it.
      const leg = Math.min(this.progress.punchTimes.length, this.layout.controls.length);
      const to = leg < this.layout.controls.length ? this.layout.controls[leg] : this.layout.finish;
      const meters = this.course.metersPerPixel || 1;
      const r = this.layout.controlRadius;
      const span = Math.max(HOLDER_METERS / meters, distance(skier, to) * HOLDER_ROOM + 6 * r);
      const zoom = clamp(Math.min(this.width, this.height) / span * this.userZoom, MIN_ZOOM, MAX_ZOOM);
      const shown = Math.min(this.width, this.height) / zoom;
      let x = to.x * 0.6 + skier.x * 0.4;
      let y = to.y * 0.6 + skier.y * 0.4;
      // Half the square shown, at any turn (its inner circle), but never so far in that the control is off it.
      const keep = (v, size) => (size > shown ? clamp(v, shown * 0.42, size - shown * 0.42) : size / 2);
      x = keep(x, this.course.width);
      y = keep(y, this.course.height);
      const off = Math.hypot(x - to.x, y - to.y);
      const most = shown / 2 - 3 * r;
      if (off > most && off > 0) {
        x = to.x + (x - to.x) * Math.max(0, most) / off;
        y = to.y + (y - to.y) * Math.max(0, most) / off;
      }
      return [x, y, this.lookHeading, zoom];
    }
    const { controls, finish, controlRadius } = this.layout;
    const free = this.freeArea();
    const leg = Math.min(this.progress.punchTimes.length, controls.length);
    const from = leg === 0 ? this.layout.start : controls[leg - 1];
    const to = leg < controls.length ? controls[leg] : finish;
    const length = Math.max(distance(from, to), controlRadius * 4);
    // With a game controller only the player turns the map (north up at the start).
    const turn = this.player ? this.userTurn : Math.atan2(to.x - from.x, from.y - to.y);
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    // On the turned screen: to the right, and down.
    const toRight = (p) => p.x * cos + p.y * sin;
    const toDown = (p) => -p.x * sin + p.y * cos;
    const fromScreen = (right, down) => ({ x: right * cos - down * sin, y: right * sin + down * cos });
    /** The zoom and middle that frame some points in a share of the free part of the screen. */
    const smallest = controlRadius * (this.erg ? ERG_FRAME_MIN : FRAME_MIN);
    const frame = (points, pad, shareW, shareH) => {
      const rs = points.map(toRight);
      const ds = points.map(toDown);
      const width = Math.max(Math.max(...rs) - Math.min(...rs) + 2 * pad, smallest);
      const height = Math.max(Math.max(...ds) - Math.min(...ds) + 2 * pad, smallest);
      const box = { minR: Math.min(...rs), maxR: Math.max(...rs), minD: Math.min(...ds), maxD: Math.max(...ds) };
      return { zoom: Math.min(free.width * shareW / width, free.height * shareH / height),
        right: (box.maxR + box.minR) / 2, down: (box.maxD + box.minD) / 2, box };
    };
    const now1 = this.erg
      ? this.ergFrame(frame, leg, skier, to)
      : { ...frame([skier, to], controlRadius * FRAME_PAD, FRAME_WIDTH, FRAME_HEIGHT), box: null };
    let zoom = clamp(now1.zoom * this.userZoom, this.erg ? ERG_MIN_ZOOM : MIN_ZOOM, MAX_ZOOM);
    let right = now1.right;
    let down = now1.down;

    // Reading in: nearing the control, the next one comes in, slowly, so the next leg can be read in time.
    const after = leg < controls.length - 1 ? controls[leg + 1] : leg === controls.length - 1 ? finish : null;
    const meters = this.course.metersPerPixel || 1;
    const readAhead = clamp(length * READ_AHEAD_SHARE, READ_AHEAD_MIN / meters, length * READ_AHEAD_MOST);
    const blend = after === null || this.erg ? 0 : 1 - Math.min(1, Math.max(0, distance(skier, to) - controlRadius) / readAhead);
    if (blend > 0) {
      const ahead = frame([skier, to, after], controlRadius * 3, READ_AHEAD_WIDTH, READ_AHEAD_HEIGHT);
      const aheadZoom = clamp(Math.min(zoom, ahead.zoom * this.userZoom), MIN_ZOOM, MAX_ZOOM);
      const eased = blend * blend * (3 - 2 * blend);
      right += (ahead.right - right) * eased;
      down += (ahead.down - down) * eased;
      zoom += (aheadZoom - zoom) * eased;
    }

    // The middle of what is framed goes to the middle of the free part of the screen, not of the whole screen.
    right -= (free.middleX - free.W / 2) / zoom;
    down -= (free.middleY - free.H / 2) / zoom;

    // Keep to the map: the middle of the free part does not go past the map's edge where the map is larger
    // than what is shown (on the turned screen, roughly).
    const mapCorners = [{ x: 0, y: 0 }, { x: this.course.width, y: 0 }, { x: 0, y: this.course.height },
      { x: this.course.width, y: this.course.height }];
    const mapRight = mapCorners.map(toRight);
    const mapDown = mapCorners.map(toDown);
    const middleRight = right + (free.middleX - free.W / 2) / zoom;
    const middleDown = down + (free.middleY - free.H / 2) / zoom;
    const keepRight = (Math.max(...mapRight) - Math.min(...mapRight) - free.width / zoom) / 2;
    const keepDown = (Math.max(...mapDown) - Math.min(...mapDown) - free.height / zoom) / 2;
    const centerRight = (Math.max(...mapRight) + Math.min(...mapRight)) / 2;
    const centerDown = (Math.max(...mapDown) + Math.min(...mapDown)) / 2;
    if (keepRight > 0) right += clamp(middleRight, centerRight - keepRight, centerRight + keepRight) - middleRight;
    else right += centerRight - middleRight;
    if (keepDown > 0) down += clamp(middleDown, centerDown - keepDown, centerDown + keepDown) - middleDown;
    else down += centerDown - middleDown;

    // The skier always in the free part of the screen, a bit in from its edges: never under a box.
    const edgeX = Math.max(EDGE_MIN, free.width * EDGE_SHARE);
    const edgeY = Math.max(EDGE_MIN, free.height * EDGE_SHARE);
    const screenX = free.W / 2 + (toRight(skier) - right) * zoom;
    const screenY = free.H / 2 + (toDown(skier) - down) * zoom;
    const lowX = free.left + Math.min(edgeX, free.width / 2);
    const highX = free.right - Math.min(edgeX, free.width / 2);
    const lowY = free.top + Math.min(edgeY, free.height / 2);
    const highY = free.bottom - Math.min(edgeY, free.height / 2);
    right += (screenX - clamp(screenX, lowX, highX)) / zoom;
    down += (screenY - clamp(screenY, lowY, highY)) / zoom;
    // With a SkiErg the control and the way there are never pushed off the screen by the above.
    if (now1.box) {
      const fit = (value, low, high) => (low <= high ? clamp(value, low, high) : (low + high) / 2);
      const b = now1.box;
      right = fit(right, b.maxR - (free.right - KEEP_IN - free.W / 2) / zoom, b.minR + (free.W / 2 - free.left - KEEP_IN) / zoom);
      down = fit(down, b.maxD - (free.bottom - KEEP_IN - free.H / 2) / zoom, b.minD + (free.H / 2 - free.top - KEEP_IN) / zoom);
    }
    const middle = fromScreen(right, down);
    return [middle.x, middle.y, turn, zoom];
  }

  drawMarks(g) {
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // Each line has a dark edge under it, so it stands out on every part of the map, at least a few
    // pixels wide on the screen however far out the map is zoomed.
    const minimum = 5 / Math.max(0.05, this.cameraZoom);
    const path = (mark) => {
      g.beginPath();
      g.moveTo(mark.points[0].x, mark.points[0].y);
      for (const p of mark.points.slice(1)) g.lineTo(p.x, p.y);
    };
    for (const mark of this.marks) {
      if (mark.points.length < 2) continue;
      const width = Math.max(minimum, mark.meters / this.course.metersPerPixel);
      g.setLineDash([]);
      g.lineWidth = width * 1.35;
      g.strokeStyle = 'rgba(30, 30, 30, 0.75)';
      path(mark);
      g.stroke();
      g.lineWidth = width;
      g.strokeStyle = rgba(mark.color, 1);
      if (mark.dashed) {
        // A trail: white under the dashes, as the dashed trails on the map.
        g.stroke();
        g.strokeStyle = 'rgb(255, 255, 255)';
        g.setLineDash([width * 2, width * 1.2]);
        g.lineDashOffset = width;
        g.lineWidth = width * 0.45;
      }
      path(mark);
      g.stroke();
      g.lineDashOffset = 0;
    }
    g.setLineDash([]);
  }

  /**
   * For a course printed on several maps (the printed course is then taken off the map image): the part being
   * skied now, from the start or the last exchange to the next exchange or the finish.
   * @returns { from: the stop it starts at (-1 = the start), to: the stop it ends at } or null for other courses
   */
  mapPart() {
    const exchanges = this.layout.mapExchanges;
    // A course made up by the game (Dagens bana) has no course on the map: the whole course is drawn, or the
    // part being skied when it has several maps.
    if (!exchanges?.length) return this.layout.drawn ? { from: -1, to: this.layout.controls.length } : null;
    const taken = this.progress.punchTimes.length;
    let from = -1;
    for (const e of exchanges) if (taken > e) from = e;
    const to = exchanges.find((e) => e >= taken) ?? this.layout.controls.length;
    return { from, to };
  }

  /** The part of the course on this map, drawn as printed: start triangle, legs, circles and the end symbol. */
  drawMapPart(g, part) {
    const { controls, finish, controlRadius, finishRadius, start } = this.layout;
    const stops = [...controls, finish];
    const at = (i) => (i < 0 ? start : stops[i]);
    const final = part.to === controls.length;
    g.save();
    g.strokeStyle = COURSE;
    g.lineWidth = Math.max(1.5, controlRadius * 0.12);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // The triangle at the start of the part, pointing at the first control that is not in the same place.
    const first = at(part.from);
    let toward = null;
    for (let i = part.from + 1; i <= part.to && !toward; i++) if (distance(at(i), first) > 1) toward = at(i);
    const side = controlRadius * 2.3;
    const angle = toward ? Math.atan2(toward.y - first.y, toward.x - first.x) : -Math.PI / 2;
    g.beginPath();
    for (let k = 0; k < 3; k++) {
      const a = angle + k * 2 * Math.PI / 3;
      const r = side / Math.sqrt(3);
      g[k === 0 ? 'moveTo' : 'lineTo'](first.x + Math.cos(a) * r, first.y + Math.sin(a) * r);
    }
    g.closePath();
    g.stroke();
    // The legs, with a gap at each symbol.
    for (let i = part.from + 1; i <= part.to; i++) {
      const from = at(i - 1);
      const to = at(i);
      const fromGap = (i - 1 === part.from ? side / Math.sqrt(3) : controlRadius) + 2;
      const toGap = (i === part.to ? finishRadius : controlRadius) + 2;
      const length = distance(from, to);
      if (length <= fromGap + toGap) continue;
      const ux = (to.x - from.x) / length;
      const uy = (to.y - from.y) / length;
      g.beginPath();
      g.moveTo(from.x + ux * fromGap, from.y + uy * fromGap);
      g.lineTo(to.x - ux * toGap, to.y - uy * toGap);
      g.stroke();
    }
    for (let i = part.from + 1; i < part.to; i++) circle(g, stops[i], controlRadius);
    // The end: the finish, or the exchange (a finish with a start triangle in it).
    const end = stops[part.to];
    circle(g, end, finishRadius);
    circle(g, end, finishRadius * 0.7);
    if (!final) {
      g.beginPath();
      for (let k = 0; k < 3; k++) {
        const a = -Math.PI / 2 + k * 2 * Math.PI / 3;
        const r = finishRadius * 0.55;
        g[k === 0 ? 'moveTo' : 'lineTo'](end.x + Math.cos(a) * r, end.y + Math.sin(a) * r);
      }
      g.closePath();
      g.stroke();
    }
    g.restore();
  }

  drawCourse(g) {
    const { controls, finish, controlRadius, finishRadius, joinedLegs } = this.layout;
    const stops = [...controls, finish];
    const part = this.mapPart();
    if (part) this.drawMapPart(g, part);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = 3;
    g.strokeStyle = COURSE;
    for (const leg of joinedLegs) {
      const from = leg === 0 ? this.layout.start : stops[leg - 1];
      const to = stops[leg];
      const fromGap = (leg === 0 ? controlRadius * 1.3 : controlRadius) + 4;
      const toGap = (leg === stops.length - 1 ? finishRadius : controlRadius) + 4;
      const length = distance(from, to);
      if (length > fromGap + toGap) {
        const ux = (to.x - from.x) / length;
        const uy = (to.y - from.y) / length;
        g.beginPath();
        g.moveTo(from.x + ux * fromGap, from.y + uy * fromGap);
        g.lineTo(to.x - ux * toGap, to.y - uy * toGap);
        g.stroke();
      }
    }
    const taken = Math.min(this.progress.punchTimes.length, stops.length);
    g.lineWidth = 5;
    g.strokeStyle = rgba(DONE, 150 / 255);
    for (let i = 0; i < taken; i++) {
      const r = (i === controls.length ? finishRadius : controlRadius) + 3;
      circle(g, stops[i], r);
    }
    // Controls that give a gadget blink in gold until taken.
    const highlight = this.options.highlightControls;
    if (highlight?.size) {
      const blink = 0.5 + 0.5 * Math.sin(now() * 6 * Math.PI);
      g.lineWidth = 5;
      g.strokeStyle = rgba(GADGET, (90 + 165 * blink) / 255);
      for (const i of highlight) if (i >= taken && i < controls.length) circle(g, controls[i], controlRadius + 9);
    }
    if (!this.finished) {
      const p = stops[taken];
      const pulse = 0.5 + 0.5 * Math.sin(now() * 2 * Math.PI);
      const base = taken === controls.length ? finishRadius : controlRadius;
      g.lineWidth = 4;
      g.strokeStyle = rgba(NEXT, (140 + 100 * pulse) / 255);
      circle(g, p, base + 5 + 3 * pulse);
      g.lineWidth = 1.5;
      g.strokeStyle = rgba(NEXT, 200 / 255);
      circle(g, p, base * this.course.punchShare);
    }
  }

  /**
   * The spare equipment places (option spares) with the IOF ski-O symbols, in their map purple: a dot on the trail
   * where it is, and a fork beside it (see SPARE_SYMBOL in online/spares.js). Sized as on a printed map, where
   * the control circle is 6 mm across.
   */
  /**
   * The motionärer, seen from above: skis and poles, a jacket in their colour and a head. Drawn as large as about
   * seven meters, and never smaller than about 32 pixels on the screen, so they are easy to see and keep away from.
   */
  drawBots(g) {
    const scale = this.options.botScale ?? BOT_RULES.scale;
    const size = Math.max(7 * scale / this.course.metersPerPixel, 32 * scale / Math.max(0.05, this.cameraZoom));
    for (const bot of this.botPlaces()) {
      g.save();
      g.translate(bot.x, bot.y);
      g.rotate(bot.heading);
      // Up is the way they go.
      g.lineCap = 'round';
      g.strokeStyle = 'rgba(20, 20, 20, 0.9)';
      g.lineWidth = size * 0.09;
      for (const side of [-1, 1]) {
        g.beginPath();
        g.moveTo(side * size * 0.16, -size * 0.75);
        g.lineTo(side * size * 0.16, size * 0.6);
        g.stroke();
      }
      g.strokeStyle = 'rgba(90, 90, 90, 0.9)';
      g.lineWidth = size * 0.06;
      for (const side of [-1, 1]) {
        g.beginPath();
        g.moveTo(side * size * 0.32, -size * 0.05);
        g.lineTo(side * size * 0.42, size * 0.5);
        g.stroke();
      }
      g.fillStyle = rgba(bot.color, 1);
      g.strokeStyle = 'rgb(255, 255, 255)';
      g.lineWidth = size * 0.06;
      g.beginPath();
      g.ellipse(0, size * 0.02, size * 0.3, size * 0.2, 0, 0, 2 * Math.PI);
      g.fill();
      g.stroke();
      g.fillStyle = 'rgb(245, 205, 170)';
      g.beginPath();
      g.arc(0, -size * 0.06, size * 0.12, 0, 2 * Math.PI);
      g.fill();
      g.restore();
      // The one about to be skied into: a yellow ring while it comes, green in the moment to slip past.
      if (this.dodgeState?.id === bot.id) this.drawDodgeRing(g, bot, size, this.dodgeState.state === 'now');
    }
  }

  /** The ring round a motionär one is about to ski into, and in the right moment SMIT FÖRBI with the key. */
  drawDodgeRing(g, bot, size, now) {
    g.save();
    g.lineWidth = size * (now ? 0.12 : 0.08);
    g.strokeStyle = now ? 'rgb(30, 170, 70)' : 'rgb(240, 180, 0)';
    g.beginPath();
    g.arc(bot.x, bot.y, size * 0.95, 0, 2 * Math.PI);
    g.stroke();
    if (now) {
      // Upright on the screen, however the map is turned: drawn without the map's turn.
      const m = g.getTransform();
      const scale = Math.hypot(m.a, m.b);
      const p = m.transformPoint(new DOMPoint(bot.x, bot.y));
      g.resetTransform();
      const key = this.options.dodgeKey ? ` (${this.options.dodgeKey})` : '';
      g.font = `bold ${size * scale * 0.42}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.lineWidth = size * scale * 0.1;
      g.strokeStyle = 'white';
      g.fillStyle = 'rgb(20, 120, 50)';
      const text = `💨 SMIT FÖRBI${key}`;
      g.strokeText(text, p.x, p.y - size * scale * 1.15);
      g.fillText(text, p.x, p.y - size * scale * 1.15);
    }
    g.restore();
  }

  drawSpares(g) {
    const mm = this.layout.controlRadius / 3;
    const { color, dotMm, forkLineMm, forkPath, forkFrom } = SPARE_SYMBOL;
    const fork = new Path2D(forkPath);
    g.save();
    g.fillStyle = color;
    g.strokeStyle = color;
    g.lineCap = 'round';
    for (const p of this.options.spares) {
      g.beginPath();
      g.arc(p.x, p.y, (dotMm / 2) * mm, 0, Math.PI * 2);
      g.fill();
      g.save();
      g.translate(p.x + forkFrom.x * mm, p.y + forkFrom.y * mm);
      g.scale(mm, mm);
      g.lineWidth = forkLineMm;
      g.stroke(fork);
      g.restore();
    }
    g.restore();
  }

  /**
   * Control numbers upright on the screen: when controls outside the map were left out, or for the part of a
   * course printed on several maps (from, to: the controls to number, not counting the finish).
   */
  drawNumbers(g, from = 0, to = Infinity) {
    const { controls, controlRadius } = this.layout;
    g.font = 'bold 15px system-ui, sans-serif';
    g.textBaseline = 'top';
    const offset = controlRadius * this.cameraZoom * 0.75;
    controls.forEach((c, i) => {
      if (i < from || i >= to) return;
      const text = String(i + 1);
      const w = g.measureText(text).width + 8;
      const h = 19;
      const on = this.mapToScreen(c);
      const x = Math.round(on.x + offset);
      const y = Math.round(on.y + offset);
      g.fillStyle = 'white';
      roundRect(g, x, y, w, h, 4);
      g.fill();
      g.strokeStyle = 'rgb(124, 68, 178)';
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = 'rgb(124, 68, 178)';
      g.fillText(text, x + 4, y + 2);
    });
  }

  drawTail(g) {
    const tail = this.skier.tailPoints().map((p) => this.mapToScreen(p));
    g.lineWidth = 4.5;
    g.lineCap = 'round';
    for (let i = 1; i < tail.length; i++) {
      g.strokeStyle = rgba(TAIL, (40 + 200 * i / tail.length) / 255);
      g.beginPath();
      g.moveTo(tail[i - 1].x, tail[i - 1].y);
      g.lineTo(tail[i].x, tail[i].y);
      g.stroke();
    }
  }

  drawMoveTarget(g, p) {
    const r = 9 * (1 + 0.15 * Math.sin(now() * 1e9 / 1.5e8));
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    circle(g, p, r);
    g.lineWidth = 2;
    g.strokeStyle = 'rgb(20, 170, 90)';
    circle(g, p, r);
    g.beginPath();
    g.moveTo(p.x - 4, p.y - 4);
    g.lineTo(p.x + 4, p.y + 4);
    g.moveTo(p.x - 4, p.y + 4);
    g.lineTo(p.x + 4, p.y - 4);
    g.stroke();
  }

  /** The other players, see-through with their number, so the player's own arrow stands out. */
  drawOthers(g) {
    if (this.others.length === 0) return;
    g.save();
    g.font = 'bold 14px system-ui, sans-serif';
    g.textBaseline = 'alphabetic';
    for (const other of this.others) {
      const p = this.mapToScreen(other.position);
      g.globalAlpha = OTHERS_ALPHA;
      this.drawArrow(g, p, other.heading - this.cameraTurn, other.color, 0.85);
      g.globalAlpha = 0.8;
      g.lineWidth = 3;
      g.strokeStyle = 'white';
      g.strokeText(other.label, p.x + 11, p.y - 9);
      g.fillStyle = rgba(other.color.map((c) => Math.round(c * 0.7)), 1);
      g.fillText(other.label, p.x + 11, p.y - 9);
    }
    g.restore();
  }

  drawArrow(g, at, heading, color = TAIL, size = 1) {
    g.save();
    g.translate(at.x, at.y);
    g.rotate(heading);
    g.scale(size, size);
    g.beginPath();
    g.moveTo(0, -14);
    g.lineTo(9, 10);
    g.lineTo(0, 5);
    g.lineTo(-9, 10);
    g.closePath();
    g.lineWidth = 2.5;
    g.lineJoin = 'round';
    g.strokeStyle = 'white';
    g.stroke();
    g.fillStyle = rgba(color, 1);
    g.fill();
    g.restore();
  }

  /** The boxes over the map: time and speed, split times, help, messages and the result. */
  drawPanels() {
    const { controls } = this.layout;
    const punches = this.progress.punchTimes;
    const next = punches.length;
    const grade = Number.isNaN(this.grade) ? 'okänd (ingen höjddata)'
      : `${this.grade >= 0 ? '+' : ''}${Math.round(this.grade)} %`.replace('+-', '-');
    // Each line has a name, so that small screens can leave some out (see style.css).
    const lines = this.player ? [
      ['next', this.finished ? 'I mål!' : next < controls.length ? `Nästa: kontroll ${next + 1} av ${controls.length}` : 'Nästa: mål'],
      ['speed', `Fart: ${(this.finished ? 0 : this.skier.speedKmh).toFixed(1)} km/h`],
    ] : [
      ['next', this.finished ? 'I mål!' : next < controls.length ? `Nästa: kontroll ${next + 1} av ${controls.length}` : 'Nästa: mål'],
      ['speed', `Fart: ${(this.finished ? 0 : this.skier.speedKmh).toFixed(1)} km/h`],
      ['ground', `Underlag: ${this.trail.name}`],
      ['slope', `Lutning: ${grade}`],
      ['tempo', (this.touch && !this.erg) || this.fair ? null : `Tempo: ${this.tempo()}× verklig tid`],
      ['source', this.erg ? (this.ergConnected() ? 'Fart från SkiErgen' : 'Ingen SkiErg – fart från drag') : this.course.speeds.source],
    ].filter(([, text]) => text !== null);
    const erg = this.ergText();
    let extra;
    if (this.player) {
      const gas = Math.round(this.player.pad.throttle() * 100);
      const boosting = this.boostLeft > 0;
      const ready = this.boostCharge >= 1;
      const boostText = boosting ? 'BOOST!' : ready ? 'Boost redo – tryck A' : `Boost laddas ${Math.floor(this.boostCharge * 100)} %`;
      extra = `<div class="effort"><b>Gas: ${gas} %</b><span> (RT gas, LT broms)</span>
        <div class="bar"><div class="good gas"></div></div></div>${this.fair ? '<div class="muted">Dagens bana: ingen boost</div>' : `
        <div class="effort boost-meter${boosting ? ' on' : ready ? ' ready' : ''}"><b>${boostText}</b>
        <div class="bar"><div class="boost-fill"></div></div></div>`}`;
    } else if (erg) {
      extra = `<div class="erg-lines"><b>${escapeHtml(erg[0])}</b><b>${escapeHtml(erg[1])}</b></div>`;
    } else if (this.touch || this.managed || this.fair) {
      // The Fart button at the bottom shows the percent already; against others it cannot be changed.
      extra = '';
    } else {
      const color = this.effort > 50 ? 'good' : this.effort >= 30 ? 'mid' : 'low';
      extra = `<div class="effort"><b>Kraft: ${this.effort} %</b>${this.touch ? '' : '<span> (Q / E, 1–0)</span>'}
        <div class="bar"><div class="${color}"></div></div></div>`;
    }
    setHtml(this.infoBox, `<div class="clock">${formatTime(this.skier.raceSeconds)}</div>`
      + lines.map(([name, text]) => `<div class="line-${name}">${escapeHtml(text)}</div>`).join('') + extra);
    // The width is set here and not in the HTML: the page's security rules forbid styles written in the HTML.
    const bar = this.infoBox.querySelector('.bar div');
    if (this.player) {
      bar.style.width = Math.round(this.player.pad.throttle() * 100) + '%';
      const fill = this.infoBox.querySelector('.boost-fill');
      if (fill) fill.style.width = (this.boostLeft > 0 ? 100 : this.boostCharge * 100) + '%';
    } else if (bar) bar.style.width = this.effort + '%';

    // Split times: a few rows around the current one on small screens.
    const rows = controls.length + 1;
    const current = this.finished ? -1 : punches.length;
    const fits = Math.floor((this.height - (this.touch ? 260 : 140)) / 21);
    const visible = Math.max(3, Math.min(rows, this.touch ? Math.min(5, fits) : fits));
    let first = 0;
    if (rows > visible) {
      const focus = current < 0 ? rows - 1 : current;
      first = Math.max(0, Math.min(rows - visible, focus - Math.floor(visible / 2)));
    }
    let splits = '<div class="splits-head"><b>Sträcktider</b><span>sträcka</span><span>total</span></div>';
    for (let row = first; row < first + visible; row++) {
      let name = row < controls.length ? `<span class="long">Kontroll </span><span class="short">K</span>${row + 1}` : 'Mål';
      let split = '–';
      let total = '–';
      let cls = 'todo';
      if (row < punches.length) {
        split = formatTime(punches[row] - (row === 0 ? 0 : punches[row - 1]));
        total = formatTime(punches[row]);
        cls = 'done';
      } else if (row === current) {
        split = formatTime(this.skier.raceSeconds - (row === 0 ? 0 : punches[row - 1]));
        total = formatTime(this.skier.raceSeconds);
        cls = 'current';
        name = '→ ' + name;
      }
      splits += `<div class="split ${cls}"><span>${name}</span><span>${split}</span><span>${total}</span></div>`;
    }
    setHtml(this.splitsBox, splits);

    const toastText = this.toast && now() < this.toastUntil && !this.finished ? this.toast : '';
    setHtml(this.toastBox, escapeHtml(toastText));
    this.toastBox.classList.toggle('hidden', !toastText);

    const notice = this.finished || this.touch ? '' : this.notice();
    setHtml(this.noticeBox, escapeHtml(notice));
    this.noticeBox.classList.toggle('hidden', !notice);

    const help = this.started ? this.help[1] : this.help[0];
    setHtml(this.helpBox, escapeHtml(help));
    this.helpBox.classList.toggle('strong', !this.started);
    this.helpBox.classList.toggle('hidden', this.touch && this.started);

    this.zones.classList.toggle('hidden', !(this.touch && this.mode === SkiingMode.TRAILS) || this.finished);
    const effortValue = this.touchControls.querySelector('[data-value=effort]');
    if (effortValue) setHtml(effortValue, `${this.effort} %`);
    const go = this.touchControls.querySelector('[data-touch=go]');
    if (go) setHtml(go, this.going ? 'Stanna' : 'Åk');
    const pull = this.touchControls.querySelector('[data-touch=pull]');
    if (pull) pull.classList.toggle('hidden', this.ergConnected());

    if (this.finished && !this.resultShown) this.showResult();
  }

  showResult() {
    this.resultShown = true;
    const time = this.progress.punchTimes[this.progress.punchTimes.length - 1];
    if (this.managed) {
      this.resultBox.innerHTML = `
        <div class="result-card">
          <div class="result-title">Mål!</div>
          <div class="result-time">${formatTime(time)}</div>
          <div>${escapeHtml(this.options.resultHint ?? '')}</div>
          ${this.finishNote ? '<div class="result-note">Sparar tiden …</div>' : ''}
          ${(this.options.resultActions ?? []).map((a, i) => `<button class="btn primary" data-action-index="${i}">${escapeHtml(a.label)}</button>`).join('')}
        </div>`;
      this.resultBox.querySelectorAll('[data-action-index]').forEach((b) => {
        b.addEventListener('pointerdown', (e) => e.stopPropagation());
        b.addEventListener('click', () => this.options.resultActions[Number(b.dataset.actionIndex)].action());
      });
      this.showFinishNote();
      this.resultBox.classList.remove('hidden');
      return;
    }
    this.resultBox.innerHTML = `
      <div class="result-card">
        <div class="result-title">Mål!</div>
        <div class="result-time">${formatTime(time)}</div>
        <div>${this.layout.controls.length} kontroller tagna i rätt ordning</div>
        ${this.finishNote ? '<div class="result-note">Sparar tiden …</div>' : ''}
        <div class="result-buttons">
          ${this.options.resultLink ? `<button class="btn primary" data-result="link">${escapeHtml(this.options.resultLink.label)}</button>` : ''}
          <button class="btn ${this.options.resultLink ? '' : 'primary'}" data-result="again">Åk igen${this.touch ? '' : ' (R)'}</button>
          <button class="btn" data-result="back">Välj en annan bana${this.touch ? '' : ' (Esc)'}</button>
        </div>
      </div>`;
    this.resultBox.querySelector('[data-result=again]').addEventListener('click', () => this.startOver());
    this.resultBox.querySelector('[data-result=link]')?.addEventListener('click', () => this.options.resultLink.action());
    this.showFinishNote();
    this.resultBox.querySelector('[data-result=back]').addEventListener('click', () => this.back());
    this.resultBox.classList.remove('hidden');
  }

  /** What became of the time (onFinish), such as its place on the topplista, once it is known. */
  showFinishNote() {
    const note = this.resultBox.querySelector('.result-note');
    if (!note) return;
    Promise.resolve(this.finishNote).then((text) => { note.textContent = text || ''; },
      (e) => { note.textContent = `Kunde inte spara tiden: ${e.message}`; });
  }
}

/** True when the page can go full screen (not Safari on an iPhone). */
export function canFullscreen() {
  return Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled);
}

/**
 * True when the game was opened from the home screen of a phone or tablet, and so fills the screen already. On a
 * computer an installed app (in the Dock, or Chrome's Installera) opens in an ordinary window, so it still needs
 * the full screen button.
 */
export function openedAsApp() {
  if (navigator.standalone === true) return true;
  if (!matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches) return false;
  return isTouchDevice() && window.innerWidth >= screen.width - 2 && window.innerHeight >= screen.height - 80;
}

export function toggleFullscreen() {
  const page = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
  } else {
    (page.requestFullscreen ?? page.webkitRequestFullscreen)?.call(page)?.catch?.(() => {});
  }
}

function passed(from, to, target) {
  const step = Math.hypot(to.x - from.x, to.y - from.y);
  const left = Math.hypot(target.x - from.x, target.y - from.y);
  return left <= ARRIVED_PIXELS || (step > 0 && step >= left);
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function circle(g, p, r) {
  g.beginPath();
  g.arc(p.x, p.y, Math.max(0, r), 0, 2 * Math.PI);
  g.stroke();
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

/** Sets the HTML only when it changed, so the page does not redo its layout every frame. */
function setHtml(element, html) {
  if (element._html !== html) {
    element._html = html;
    element.innerHTML = html;
  }
}

/** A number from a text, the same every time: the seed of a course's motionärer. */
function seedOf(text) {
  let h = 2166136261;
  for (let i = 0; i < String(text).length; i++) h = Math.imul(h ^ String(text).charCodeAt(i), 16777619);
  return h >>> 0;
}
