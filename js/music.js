// Spelets egen musik: en skön, lugn lofi-låt som spelet gör själv med webbläsarens ljud (Web Audio), så att den
// är helt egen och inga ljudfiler behövs. Varma elpianoackord med sjuor, djup bas, ett mjukt trumkomp med swing
// och en enkel melodi med eko, 16 takter i 84 slag i minuten som går runt. Första gången börjar den utan trummor,
// och varannan gång är melodin lite glesare. Den kan stängas av och sättas på (🎵 på startskärmen och i banvalet,
// M på tangentbordet), och valet sparas.
//
// Webbläsare spelar inget ljud förrän man har klickat eller tryckt på något: musiken börjar vid första trycket.

const KEY = 'skido.music';
const BPM = 84;
const BEAT = 60 / BPM;
const BAR = 4 * BEAT;
/** The off-beat eighths come this far into the beat (0.5 is straight): a lazy swing. */
const SWING = 0.6;
/** How far ahead notes are scheduled, in seconds, and how often the scheduler looks. */
const AHEAD = 0.6;
const LOOK_MS = 100;
const VOLUME = 0.6;
const FADE = 0.8;

/** The chords, one a bar: the elpiano's notes (MIDI numbers) and the bass note. */
const CHORDS = [
  // A: Gmaj7 – F#m7 – Em7 – A7 – Gmaj7 – F#m7 – Bm7 – A7sus
  [[55, 59, 62, 66], 43], [[54, 57, 61, 64], 42], [[52, 55, 59, 62], 40], [[55, 57, 61, 64], 45],
  [[55, 59, 62, 66], 43], [[54, 57, 61, 64], 42], [[54, 57, 59, 62], 47], [[55, 57, 62, 64], 45],
  // B: Em7 – F#m7 – Gmaj7 – A7 – Bm7 – Gmaj7 – Em7 – A7sus
  [[52, 55, 59, 62], 40], [[54, 57, 61, 64], 42], [[55, 59, 62, 66], 43], [[55, 57, 61, 64], 45],
  [[54, 57, 59, 62], 47], [[55, 59, 62, 66], 43], [[52, 55, 59, 62], 40], [[55, 57, 62, 64], 45],
];
/** The melody, bar by bar: [beat in the bar, MIDI note, length in beats]. */
const MELODY = [
  [[0.5, 74, 0.5], [1, 76, 0.5], [1.5, 78, 1], [3, 81, 1]],
  [[0, 78, 1.5], [1.5, 76, 0.5], [2, 73, 2]],
  [[0.5, 71, 0.5], [1, 74, 0.5], [1.5, 76, 1], [3, 79, 0.5], [3.5, 78, 0.5]],
  [[0, 76, 3]],
  [[0.5, 74, 0.5], [1, 76, 0.5], [1.5, 78, 1], [3, 83, 1]],
  [[0, 81, 1], [1, 78, 0.5], [1.5, 76, 0.5], [2, 78, 2]],
  [[0, 74, 0.5], [0.5, 76, 0.5], [1, 78, 1], [2, 81, 1], [3, 78, 1]],
  [[0, 76, 4]],
  [[0, 83, 2], [2, 81, 1], [3, 79, 1]],
  [[0, 81, 2], [2, 76, 2]],
  [[0, 78, 1], [1, 79, 1], [2, 83, 1.5], [3.5, 81, 0.5]],
  [[0, 81, 1], [1, 79, 1], [2, 76, 2]],
  [[0, 78, 1.5], [1.5, 81, 0.5], [2, 86, 2]],
  [[0, 83, 1], [1, 81, 1], [2, 78, 2]],
  [[0, 79, 1], [1, 78, 1], [2, 76, 1], [3, 74, 1]],
  [[0, 76, 2], [2, 73, 2]],
];

let enabled = readChoice();
let ctx = null;
let master = null;
let reverb = null;
let noise = null;
let timer = null;
let nextBar = 0;
let barIndex = 0;
let loop = 0;
const listeners = new Set();

/** Starts listening for the first press (when the browser lets sound play) and for M. Call once. */
export function setupMusic() {
  const first = () => {
    if (enabled) start();
  };
  window.addEventListener('pointerdown', first);
  window.addEventListener('keydown', first);
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyM' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select')) return;
    toggleMusic();
  });
  // Quiet while the game is not shown (another tab, the phone locked).
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend().catch(() => {});
    else if (enabled) ctx.resume().catch(() => {});
  });
}

/** True when the music is on (it plays once the player has pressed something). */
export function musicOn() {
  return enabled;
}

/** Turns the music on or off, and keeps the choice. */
export function toggleMusic() {
  enabled = !enabled;
  try {
    localStorage.setItem(KEY, enabled ? 'on' : 'off');
  } catch {
    // Not kept: on again next time.
  }
  if (enabled) start();
  else stop();
  listeners.forEach((f) => f(enabled));
}

/** Calls back when the music is turned on or off; returns a function that stops it. */
export function onMusicChange(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

/** A button that turns the music on and off, showing which it is: 🎵 or 🔇. */
export function musicButton(className = '') {
  const button = document.createElement('button');
  button.className = `btn music-toggle ${className}`.trim();
  const show = () => {
    button.textContent = enabled ? '🎵' : '🔇';
    button.title = enabled ? 'Musik på – tryck för att stänga av (M)' : 'Musik av – tryck för att sätta på (M)';
    button.setAttribute('aria-label', enabled ? 'Stäng av musiken' : 'Sätt på musiken');
  };
  show();
  const stopListening = onMusicChange(show);
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMusic();
  });
  // Forgotten when the screen it is on goes away.
  new MutationObserver((_, observer) => {
    if (!button.isConnected) {
      stopListening();
      observer.disconnect();
    }
  }).observe(document.body, { childList: true, subtree: true });
  return button;
}

function readChoice() {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

// ---------------------------------------------------------------- playing

let echo = null;

function start() {
  if (!ctx) {
    const Context = window.AudioContext ?? window.webkitAudioContext;
    if (!Context) return;
    ctx = new Context();
    build();
  }
  ctx.resume().catch(() => {});
  const t = ctx.currentTime;
  master.gain.cancelScheduledValues(t);
  master.gain.setValueAtTime(master.gain.value, t);
  master.gain.linearRampToValueAtTime(VOLUME, t + FADE);
  if (!timer) {
    nextBar = t + 0.15;
    barIndex = 0;
    loop = 0;
    timer = setInterval(schedule, LOOK_MS);
    schedule();
  }
}

function stop() {
  if (!ctx) return;
  const t = ctx.currentTime;
  master.gain.cancelScheduledValues(t);
  master.gain.setValueAtTime(master.gain.value, t);
  master.gain.linearRampToValueAtTime(0, t + FADE);
  clearInterval(timer);
  timer = null;
  setTimeout(() => {
    if (!enabled) ctx.suspend().catch(() => {});
  }, FADE * 1000 + 100);
}

/**
 * The sound chain: everything through a warm low filter to the master volume; a soft made-up room (reverb) and a
 * dotted echo for the melody.
 */
function build() {
  master = ctx.createGain();
  master.gain.value = 0;
  const warm = ctx.createBiquadFilter();
  warm.type = 'lowpass';
  warm.frequency.value = 7500;
  const squash = ctx.createDynamicsCompressor();
  squash.threshold.value = -18;
  squash.ratio.value = 3;
  master.connect(warm).connect(squash).connect(ctx.destination);
  reverb = ctx.createConvolver();
  reverb.buffer = roomSound(2.4);
  const wet = ctx.createGain();
  wet.gain.value = 0.35;
  reverb.connect(wet).connect(master);
  // The echo: three quarters of a beat, each repeat softer and darker.
  echo = ctx.createDelay(2);
  echo.delayTime.value = BEAT * 0.75;
  const back = ctx.createGain();
  back.gain.value = 0.32;
  const dark = ctx.createBiquadFilter();
  dark.type = 'lowpass';
  dark.frequency.value = 2200;
  echo.connect(dark).connect(back).connect(echo);
  const echoOut = ctx.createGain();
  echoOut.gain.value = 0.5;
  dark.connect(echoOut).connect(master);
  noise = noiseSound(1);
}

function roomSound(seconds) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 4;
  }
  return buffer;
}

function noiseSound(seconds) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** Lays out the bars that start within the next AHEAD seconds. */
function schedule() {
  while (nextBar < ctx.currentTime + AHEAD) {
    playBar(barIndex, nextBar);
    nextBar += BAR;
    barIndex++;
    if (barIndex === CHORDS.length) {
      barIndex = 0;
      loop++;
    }
  }
}

/** When an eighth note starts in the bar (0–7), with the swing on the off-beats. */
function eighth(k) {
  return (Math.floor(k / 2) + (k % 2 ? SWING : 0)) * BEAT;
}

function playBar(i, t) {
  const [chord, bass] = CHORDS[i];
  const intro = loop === 0 && i < 4;
  // The elpiano comps: on the one, and pushed just before the three.
  chord.forEach((n) => keys(n, t, BEAT * 1.6, 0.05));
  chord.forEach((n) => keys(n, t + eighth(5), BEAT * 1.2, 0.035));
  // A warm bed under it all.
  chord.slice(1).forEach((n) => pad(n, t, BAR));
  // The bass: the one, and a pick-up before the three.
  bassNote(bass, t, BEAT * 1.4, 0.3);
  bassNote(bass + (i % 2 ? 7 : 12), t + eighth(5), BEAT * 0.8, 0.2);
  if (!intro) drums(i, t);
  // The melody; every other time round the first half is sparser (every other note).
  const sparse = loop % 2 === 1 && i < 8;
  MELODY[i].forEach(([beat, note, length], k) => {
    if (sparse && k % 2 === 1) return;
    lead(note, t + swung(beat) , length * BEAT);
  });
}

/** A beat in the bar, with the off-beat eighths swung. */
function swung(beat) {
  const whole = Math.floor(beat);
  return (beat - whole === 0.5 ? whole + SWING : beat) * BEAT;
}

function drums(i, t) {
  // Kick on the one and the "and" of three; a soft snare on two and four; swung hats.
  kick(t, 0.55);
  kick(t + eighth(5), 0.4);
  if (i % 4 === 3) kick(t + eighth(7), 0.25);
  snare(t + BEAT, 0.16);
  snare(t + 3 * BEAT, 0.16);
  for (let k = 0; k < 8; k++) hat(t + eighth(k), k % 2 ? 0.035 : 0.05);
}

function freq(note) {
  return 440 * 2 ** ((note - 69) / 12);
}

/**
 * An elpiano note: a sine played by another sine (FM), bright at first and soon mellow, with a slow fade, as a
 * Rhodes.
 */
function keys(note, t, length, level) {
  const f = freq(note);
  const carrier = ctx.createOscillator();
  carrier.frequency.value = f;
  const modulator = ctx.createOscillator();
  modulator.frequency.value = f;
  const depth = ctx.createGain();
  depth.gain.setValueAtTime(f * 1.2, t);
  depth.gain.exponentialRampToValueAtTime(f * 0.08, t + 0.6);
  modulator.connect(depth).connect(carrier.frequency);
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(level, t + 0.006);
  out.gain.exponentialRampToValueAtTime(level * 0.35, t + 0.8);
  out.gain.setValueAtTime(level * 0.35, t + length);
  out.gain.exponentialRampToValueAtTime(0.0001, t + length + 0.5);
  carrier.connect(out);
  out.connect(master);
  const send = ctx.createGain();
  send.gain.value = 0.4;
  out.connect(send).connect(reverb);
  for (const osc of [carrier, modulator]) {
    osc.start(t);
    osc.stop(t + length + 0.6);
  }
}

/** A very soft, warm pad under the chords. */
function pad(note, t, length) {
  const out = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 600;
  filter.connect(out);
  out.connect(master);
  out.connect(reverb);
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(0.012, t + 0.8);
  out.gain.setValueAtTime(0.012, t + length - 0.2);
  out.gain.linearRampToValueAtTime(0, t + length + 0.6);
  for (const cents of [-6, 6]) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq(note);
    osc.detune.value = cents;
    osc.connect(filter);
    osc.start(t);
    osc.stop(t + length + 0.7);
  }
}

/** A round, deep bass note. */
function bassNote(note, t, length, level) {
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.value = freq(note);
  const sub = ctx.createOscillator();
  sub.frequency.value = freq(note);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 400;
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(level, t + 0.015);
  out.gain.exponentialRampToValueAtTime(level * 0.5, t + length * 0.6);
  out.gain.exponentialRampToValueAtTime(0.0001, t + length + 0.15);
  osc.connect(filter);
  sub.connect(filter);
  filter.connect(out).connect(master);
  for (const o of [osc, sub]) {
    o.start(t);
    o.stop(t + length + 0.2);
  }
}

/** The melody: a soft pluck, a little brighter than the piano, with an echo. */
function lead(note, t, length) {
  const f = freq(note);
  const out = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(3200, t);
  filter.frequency.exponentialRampToValueAtTime(900, t + 0.5);
  filter.connect(out);
  const ring = Math.max(0.6, length + 0.3);
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(0.09, t + 0.01);
  out.gain.exponentialRampToValueAtTime(0.035, t + 0.4);
  out.gain.exponentialRampToValueAtTime(0.0001, t + ring);
  out.connect(master);
  out.connect(echo);
  const send = ctx.createGain();
  send.gain.value = 0.3;
  out.connect(send).connect(reverb);
  for (const [type, detune] of [['triangle', 0], ['sine', 1200]]) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = f;
    osc.detune.value = detune;
    const g = ctx.createGain();
    g.gain.value = detune ? 0.25 : 1;
    osc.connect(g).connect(filter);
    osc.start(t);
    osc.stop(t + ring + 0.05);
  }
}

/** A soft kick: a low sine that drops in pitch. */
function kick(t, level) {
  const osc = ctx.createOscillator();
  osc.frequency.setValueAtTime(110, t);
  osc.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  const out = ctx.createGain();
  out.gain.setValueAtTime(level, t);
  out.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
  osc.connect(out).connect(master);
  osc.start(t);
  osc.stop(t + 0.4);
}

/** A brushed snare: a short burst of noise around the middle, and a touch of tone. */
function snare(t, level) {
  const source = ctx.createBufferSource();
  source.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 1900;
  filter.Q.value = 0.8;
  const out = ctx.createGain();
  out.gain.setValueAtTime(level, t);
  out.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
  source.connect(filter).connect(out);
  out.connect(master);
  const send = ctx.createGain();
  send.gain.value = 0.3;
  out.connect(send).connect(reverb);
  source.start(t, Math.random() * 0.5);
  source.stop(t + 0.2);
  const tone = ctx.createOscillator();
  tone.frequency.value = 190;
  const toneOut = ctx.createGain();
  toneOut.gain.setValueAtTime(level * 0.5, t);
  toneOut.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  tone.connect(toneOut).connect(master);
  tone.start(t);
  tone.stop(t + 0.08);
}

/** A closed hi-hat: very high noise, quickly gone, a little different each time. */
function hat(t, level) {
  const source = ctx.createBufferSource();
  source.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = 8000;
  const out = ctx.createGain();
  out.gain.setValueAtTime(level * (0.8 + Math.random() * 0.4), t);
  out.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  source.connect(filter).connect(out);
  out.connect(master);
  source.start(t, Math.random() * 0.5);
  source.stop(t + 0.06);
}
