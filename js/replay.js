// Kolla om: everyone's best race on a course played again at the same time on the map, as a Livelox replay.
// Each skier is a dot with a tail of the last half minute, at the place their recorded route had them. On a computer
// the list of skiers is beside the map; on a phone, where it would cover the trails, it is left out, and a tap on a
// skier on the map follows them.
import { drawPreview } from './dailyCourse.js';
import { ROUTE_STEP } from './race.js';
import { TAIL_SECONDS } from './skier.js';
import { PLAYER_COLORS, cssColor } from './playerColors.js';
import { formatTime, escapeHtml } from './format.js';

const SPEEDS = [5, 15, 30, 60];
const DEFAULT_SPEED = 30;
const MIN_ZOOM = 1;
const MAX_ZOOM = 8;

/**
 * Shows the replay over the screen.
 * @param course the loaded course
 * @param runners [{ username, seconds, route: [{ x, y }], mine, friend }], fastest first
 */
export function showReplay(course, runners) {
  const shown = runners.filter((r) => r.route?.length).map((r, i) => ({
    ...r, color: r.mine ? [20, 20, 20] : PLAYER_COLORS[i % PLAYER_COLORS.length], place: runners.indexOf(r) + 1,
  }));
  const overlay = document.createElement('div');
  overlay.className = 'replay';
  overlay.innerHTML = `
    <canvas class="replay-map"></canvas>
    <aside class="replay-side card">
      <header><b>Kolla om</b></header>
      <ol class="replay-list">${shown.map((r, i) => `
        <li data-i="${i}"><span class="dot" data-color="${i}"></span>
          <span class="name">${r.place}. ${escapeHtml(r.username)}${r.friend ? ' ★' : ''}${r.mine && r.username !== 'Du' ? ' (du)' : ''}</span>
          <span class="time">${formatTime(r.seconds)}</span></li>`).join('')}</ol>
      <p class="muted replay-hint">Tryck på ett namn eller en åkare för att följa hen. Dra i kartan för att flytta, scrolla för att zooma.</p>
    </aside>
    <button class="btn replay-close" data-close aria-label="Stäng" title="Stäng (Esc)">✕</button>
    <footer class="replay-bar card">
      <button class="btn primary" data-play aria-label="Spela och pausa">⏸</button>
      <input type="range" min="0" step="0.5" data-time aria-label="Tid">
      <b class="replay-clock">0:00</b>
      <button class="btn replay-speed" data-speed title="Hur fort det spelas upp">×${DEFAULT_SPEED}</button>
      <button class="btn replay-zoom" data-zoom="out" aria-label="Zooma ut">−</button>
      <button class="btn replay-zoom" data-zoom="in" aria-label="Zooma in">+</button>
    </footer>`;
  document.body.append(overlay);
  // The colours of the dots, set from here: the page's rules allow no inline styles in its HTML.
  overlay.querySelectorAll('.dot').forEach((dot) => { dot.style.background = cssColor(shown[Number(dot.dataset.color)].color); });

  const canvas = overlay.querySelector('canvas');
  const g = canvas.getContext('2d');
  const base = document.createElement('canvas');
  drawPreview(course, base, Math.min(course.width, 4096), true);
  const baseScale = base.width / course.width;
  const end = Math.max(1, ...shown.map((r) => r.seconds));
  const slider = overlay.querySelector('[data-time]');
  slider.max = String(end);
  const clock = overlay.querySelector('.replay-clock');
  const playButton = overlay.querySelector('[data-play]');

  let time = 0;
  let speed = DEFAULT_SPEED;
  let playing = true;
  let follow = null;
  let zoom = 1;
  let center = { x: course.width / 2, y: course.height / 2 };
  let last = performance.now();
  let frame = 0;

  const fitScale = () => Math.min(canvas.width / course.width, canvas.height / course.height);
  const resize = () => {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
  };

  const at = (route, seconds) => {
    const f = Math.min(route.length - 1, Math.max(0, seconds / ROUTE_STEP));
    const i = Math.floor(f);
    const a = route[i];
    const b = route[Math.min(route.length - 1, i + 1)];
    const k = f - i;
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  };

  const draw = () => {
    if (follow !== null) center = at(shown[follow].route, Math.min(time, shown[follow].seconds));
    const scale = fitScale() * zoom;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = 'rgb(235, 243, 250)';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.setTransform(scale, 0, 0, scale, canvas.width / 2 - center.x * scale, canvas.height / 2 - center.y * scale);
    g.drawImage(base, 0, 0, course.width, course.height);
    const px = 1 / scale * (window.devicePixelRatio || 1);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.font = `bold ${13 * px}px system-ui, sans-serif`;
    // The slowest first, so the fastest are drawn on top.
    for (let i = shown.length - 1; i >= 0; i--) {
      const r = shown[i];
      const now = Math.min(time, r.seconds);
      const from = Math.max(0, now - TAIL_SECONDS);
      g.strokeStyle = cssColor(r.color);
      g.globalAlpha = 0.75;
      g.lineWidth = 4 * px;
      g.beginPath();
      for (let s = from; s < now; s += ROUTE_STEP) {
        const p = at(r.route, s);
        if (s === from) g.moveTo(p.x, p.y);
        else g.lineTo(p.x, p.y);
      }
      const p = at(r.route, now);
      g.lineTo(p.x, p.y);
      g.stroke();
      g.globalAlpha = 1;
      g.fillStyle = cssColor(r.color);
      g.strokeStyle = '#fff';
      g.lineWidth = 2 * px;
      g.beginPath();
      g.arc(p.x, p.y, (i === follow ? 9 : 7) * px, 0, 2 * Math.PI);
      g.fill();
      g.stroke();
      const label = r.username + (time >= r.seconds ? ` ${formatTime(r.seconds)}` : '');
      g.lineWidth = 3 * px;
      g.strokeText(label, p.x + 10 * px, p.y - 8 * px);
      g.fillText(label, p.x + 10 * px, p.y - 8 * px);
    }
    clock.textContent = formatTime(time);
    slider.value = String(time);
  };

  const tick = (t) => {
    const seconds = Math.min(0.1, (t - last) / 1000);
    last = t;
    if (playing) {
      time = Math.min(end, time + seconds * speed);
      if (time >= end) setPlaying(false);
    }
    draw();
    frame = requestAnimationFrame(tick);
  };

  const setPlaying = (on) => {
    playing = on;
    if (on && time >= end) time = 0;
    playButton.textContent = on ? '⏸' : '▶';
  };
  const speedButton = overlay.querySelector('[data-speed]');
  const setSpeed = (s) => {
    speed = s;
    speedButton.textContent = `×${s}`;
  };
  const setZoom = (z) => {
    zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
  };
  const setFollow = (i) => {
    follow = follow === i ? null : i;
    if (follow !== null && zoom < 3) setZoom(3);
    overlay.querySelectorAll('.replay-list li').forEach((li) => li.classList.toggle('chosen', Number(li.dataset.i) === follow));
  };
  /** The skier whose dot is nearest a point on the screen, within a finger's reach, or null. */
  const runnerAt = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const scale = fitScale() * zoom;
    const x = ((clientX - rect.left) * ratio - canvas.width / 2) / scale + center.x;
    const y = ((clientY - rect.top) * ratio - canvas.height / 2) / scale + center.y;
    const reach = 28 * ratio / scale;
    let best = null;
    let bestDistance = reach;
    shown.forEach((r, i) => {
      const p = at(r.route, Math.min(time, r.seconds));
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestDistance) {
        best = i;
        bestDistance = d;
      }
    });
    return best;
  };

  playButton.addEventListener('click', () => setPlaying(!playing));
  slider.addEventListener('input', () => { time = Number(slider.value); });
  overlay.querySelectorAll('.replay-list li').forEach((li) => li.addEventListener('click', () => setFollow(Number(li.dataset.i))));
  speedButton.addEventListener('click', () => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]));
  overlay.querySelector('[data-zoom=in]').addEventListener('click', () => setZoom(zoom * 1.5));
  overlay.querySelector('[data-zoom=out]').addEventListener('click', () => setZoom(zoom / 1.5));
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    setZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
  }, { passive: false });

  // Dragging moves the map (and stops following); two fingers zoom. A tap on a skier follows them, a tap
  // beside stops following.
  const pointers = new Map();
  let pinch = null;
  let tap = null;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tap = pointers.size === 1 ? { x: e.clientX, y: e.clientY } : null;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom };
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const before = pointers.get(e.pointerId);
    if (!before) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 8) return;
    tap = null;
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      setZoom(pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.distance));
      return;
    }
    if (follow !== null) setFollow(follow);
    const scale = fitScale() * zoom / (window.devicePixelRatio || 1);
    center = { x: center.x - (e.clientX - before.x) / scale, y: center.y - (e.clientY - before.y) / scale };
  });
  const lift = (e) => {
    if (tap && e.type === 'pointerup') {
      const hit = runnerAt(e.clientX, e.clientY);
      if (hit !== null) setFollow(hit);
      else if (follow !== null) setFollow(follow);
    }
    tap = null;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
  };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);

  const close = () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', resize);
    document.removeEventListener('keydown', onKey, true);
    overlay.remove();
  };
  const onKey = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
    else if (e.code === 'Space') {
      e.preventDefault();
      setPlaying(!playing);
    }
  };
  document.addEventListener('keydown', onKey, true);
  overlay.querySelector('[data-close]').addEventListener('click', close);
  window.addEventListener('resize', resize);
  resize();
  setSpeed(DEFAULT_SPEED);
  frame = requestAnimationFrame(tick);
  return close;
}
