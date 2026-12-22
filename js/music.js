// Spelets egen musik: en lugn vintermelodi som spelet gör själv med webbläsarens ljud (Web Audio), så att den
// är helt egen och inga ljudfiler behövs. Mjuka ackord, en klockmelodi, ett lätt arpeggio, bas och lite
// bjällerklang, 16 takter i 72 slag i minuten som går runt (varannan gång är första halvan utan melodi, för att
// andas). Den kan stängas av och sättas på (🎵 på startskärmen, M på tangentbordet), och valet sparas.
//
// Webbläsare spelar inget ljud förrän man har klickat eller tryckt på något: musiken börjar vid första trycket.

const KEY = 'skido.music';
const BPM = 72;
const BEAT = 60 / BPM;
const BAR = 4 * BEAT;
/** How far ahead notes are scheduled, in seconds, and how often the scheduler looks. */
const AHEAD = 0.6;
const LOOK_MS = 100;
const VOLUME = 0.55;
const FADE = 0.8;

const D = 62; // D4
/** The chords, one a bar: notes as MIDI numbers (the pad), the bass note under them. */
const CHORDS = [
  // A: D – A – Bm – G – D – A – G – A
  [[D, 66, 69], 38], [[61, 64, 69], 45], [[62, 66, 71], 47], [[62, 67, 71], 43],
  [[D, 66, 69], 38], [[61, 64, 69], 45], [[62, 67, 71], 43], [[61, 64, 69], 45],
  // B: Bm – G – D – A – Em – G – A – D
  [[62, 66, 71], 47], [[62, 67, 71], 43], [[D, 66, 69], 38], [[61, 64, 69], 45],
  [[64, 67, 71], 40], [[62, 67, 71], 43], [[61, 64, 69], 45], [[D, 66, 69], 38],
];
/** The melody, bar by bar: [beat in the bar, MIDI note, length in beats]. */
const MELODY = [
  [[0, 78, 1], [1, 81, 1], [2, 86, 1.5], [3.5, 83, 0.5]],
  [[0, 81, 2], [2, 76, 1], [3, 78, 1]],
  [[0, 74, 1], [1, 78, 1], [2, 83, 1.5], [3.5, 81, 0.5]],
  [[0, 79, 1], [1, 78, 1], [2, 74, 2]],
  [[0, 78, 1], [1, 81, 1], [2, 86, 1], [3, 88, 1]],
  [[0, 85, 1.5], [1.5, 81, 0.5], [2, 76, 2]],
  [[0, 83, 1], [1, 81, 1], [2, 79, 1], [3, 78, 1]],
  [[0, 76, 3]],
  [[0, 71, 1], [1, 74, 1], [2, 78, 2]],
  [[0, 79, 1], [1, 78, 1], [2, 74, 1], [3, 71, 1]],
  [[0, 69, 1], [1, 74, 1], [2, 78, 1.5], [3.5, 76, 0.5]],
  [[0, 76, 2], [2, 73, 2]],
  [[0, 71, 1], [1, 76, 1], [2, 79, 1.5], [3.5, 78, 0.5]],
  [[0, 79, 1], [1, 81, 1], [2, 83, 2]],
  [[0, 81, 1], [1, 85, 1], [2, 88, 1], [3, 85, 1]],
  [[0, 86, 4]],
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

/** The sound chain: everything to the master volume, some of it through a soft reverb (a made-up room). */
function build() {
  master = ctx.createGain();
  master.gain.value = 0;
  const squash = ctx.createDynamicsCompressor();
  master.connect(squash).connect(ctx.destination);
  reverb = ctx.createConvolver();
  reverb.buffer = roomSound(3.2);
  const wet = ctx.createGain();
  wet.gain.value = 0.45;
  reverb.connect(wet).connect(master);
  noise = noiseSound(1);
}

function roomSound(seconds) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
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

function playBar(i, t) {
  const [chord, bass] = CHORDS[i];
  const second = i >= 8;
  chord.forEach((n) => pad(n, t, BAR));
  pluck(bass, t, BEAT * 1.8, 0.16, 'triangle');
  pluck(bass, t + 2 * BEAT, BEAT * 1.8, 0.12, 'triangle');
  // An arpeggio of the chord in eighths, an octave up.
  const tones = [chord[0] + 12, chord[1] + 12, chord[2] + 12, chord[1] + 12];
  for (let k = 0; k < 8; k++) pluck(tones[k % 4], t + k * BEAT / 2, 0.5, 0.035, 'triangle', 0.25);
  // The melody; every other time round the first half rests.
  if (second || loop % 2 === 0) {
    for (const [beat, note, length] of MELODY[i]) bell(note, t + beat * BEAT, length * BEAT);
  }
  // Bjällror on the off-beats in the second half.
  if (second) for (let k = 0; k < 4; k++) jingle(t + (k + 0.5) * BEAT);
}

function freq(note) {
  return 440 * 2 ** ((note - 69) / 12);
}

function envelope(gain, t, attack, level, hold, release) {
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(level, t + attack);
  gain.gain.setValueAtTime(level, t + Math.max(attack, hold));
  gain.gain.linearRampToValueAtTime(0, t + Math.max(attack, hold) + release);
}

/** A soft pad: two slightly out-of-tune saws through a low filter, slowly in and out. */
function pad(note, t, length) {
  const out = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 800;
  filter.Q.value = 0.4;
  filter.connect(out);
  out.connect(master);
  out.connect(reverb);
  envelope(out, t, 1.0, 0.03, length - 0.3, 1.2);
  for (const cents of [-7, 7]) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq(note);
    osc.detune.value = cents;
    osc.connect(filter);
    osc.start(t);
    osc.stop(t + length + 1.4);
  }
}

/** A short plucked note that dies away. */
function pluck(note, t, length, level, type, toReverb = 0.1) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq(note);
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(level, t + 0.01);
  out.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(out);
  out.connect(master);
  if (toReverb) {
    const send = ctx.createGain();
    send.gain.value = toReverb;
    out.connect(send).connect(reverb);
  }
  osc.start(t);
  osc.stop(t + length + 0.05);
}

/** A bell-like note (a celesta): a clear tone with a bright overtone that fades sooner. */
function bell(note, t, length) {
  const ring = Math.max(1.2, length + 0.9);
  for (const [ratio, level, fade] of [[1, 0.11, ring], [2, 0.035, ring * 0.6], [4, 0.015, 0.35]]) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq(note) * ratio;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(level, t + 0.008);
    out.gain.exponentialRampToValueAtTime(0.0001, t + fade);
    osc.connect(out);
    out.connect(master);
    out.connect(reverb);
    osc.start(t);
    osc.stop(t + fade + 0.05);
  }
}

/** A faint shake of sleigh bells: high noise, quickly gone. */
function jingle(t) {
  const source = ctx.createBufferSource();
  source.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = 7000;
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(0.02, t + 0.005);
  out.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
  source.connect(filter).connect(out);
  out.connect(master);
  source.start(t, Math.random() * 0.5);
  source.stop(t + 0.2);
}
