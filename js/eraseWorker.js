// Takes the purple course print away from a map image, in the background: each purple pixel, and the pixels next
// to it, gets the colour the map would have there, with the map's lines drawn on across the gap (see bridge).
// Message in: { width, height, buffer, reach } (RGBA bytes; reach: how many pixels round the purple go too, 1 by
// default, more for a sharper image); out: the same, without the purple.

const isCourse = (r, g, b) => b >= 200 && r >= 110 && r <= 215 && g <= r - 45 && b >= r + 25;
// The edges of the print are paler, mixed with what is under them, and more so in a JPEG: anything with both red
// and blue clearly over green is purple enough. Water (blue-green), trails (green) and brown or pink areas are
// not: in them green is not the least, or blue is not clearly over it; pink areas have blue below red.
const isCourseOrEdge = (r, g, b) => isCourse(r, g, b) || (b >= 120 && b >= g + 18 && r >= g + 6 && b >= r - 10)
  // Strong magenta: the hatching of forbidden areas and its edges (pink paved areas have much more green).
  || (r >= 150 && b >= 110 && g <= 120 && r - g >= 70 && b - g >= 40);

if (typeof self !== 'undefined') self.onmessage = (event) => {
  const { width: w, height: h, buffer, reach = 1 } = event.data;
  erase(new Uint8ClampedArray(buffer), w, h, reach);
  self.postMessage({ width: w, height: h, buffer }, [buffer]);
};

function erase(px, w, h, reach) {
  const n = w * h;
  const gone = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (!isCourseOrEdge(px[i], px[i + 1], px[i + 2])) continue;
      for (let dy = Math.max(0, y - reach); dy <= Math.min(h - 1, y + reach); dy++) {
        for (let dx = Math.max(0, x - reach); dx <= Math.min(w - 1, x + reach); dx++) gone[dy * w + dx] = 1;
      }
    }
  }
  bridge(px, gone, w, h, 6 + reach * 6);
  // What is left (inside large print, as the numbers): filled in from the edges inwards, as before.
  let edge = [];
  for (let i = 0; i < n; i++) if (gone[i] && keptNear(gone, w, h, i)) edge.push(i);
  const queued = new Uint8Array(n);
  while (edge.length > 0) {
    const filled = edge.map((i) => average(px, gone, w, h, i));
    edge.forEach((i, k) => {
      const c = filled[k];
      px[i * 4] = c[0];
      px[i * 4 + 1] = c[1];
      px[i * 4 + 2] = c[2];
      gone[i] = 0;
    });
    const next = [];
    for (const i of edge) {
      const x = i % w;
      const y = (i - x) / w;
      for (let dy = Math.max(0, y - 1); dy <= Math.min(h - 1, y + 1); dy++) {
        for (let dx = Math.max(0, x - 1); dx <= Math.min(w - 1, x + 1); dx++) {
          const j = dy * w + dx;
          if (gone[j] && !queued[j]) {
            queued[j] = 1;
            next.push(j);
          }
        }
      }
    }
    for (const j of next) queued[j] = 0;
    edge = next;
  }
}

/** The ways to look across the print from a pixel: each with its opposite, at many angles. */
const AXES = [[1, 0], [0, 1], [1, 1], [1, -1], [2, 1], [1, 2], [2, -1], [1, -2], [3, 1], [1, 3], [3, -1], [1, -3]];

/**
 * Fills the print's pixels as if it was never there: from each pixel, the map is looked at across the print in
 * many directions, to the first pixel not under it on each side. A line of the map (a contour, a trail, a
 * fence) that the print crossed has its colour on both sides along its own way: it is drawn on across the gap.
 * Elsewhere, the ground on both sides (white forest, yellow, green) fills it, by the shortest way across. So the
 * map's lines go on unbroken, with no pale smears where the course was. Pixels too deep inside the print are left
 * for the fill from the edges.
 */
function bridge(px, gone, w, h, most) {
  const n = w * h;
  const out = new Uint8ClampedArray(n * 3);
  const done = new Uint8Array(n);
  const ground = (j) => {
    // Background colours: white forest, or a pale area (light yellow, light green): bright, with no channel low.
    const r = px[j * 4]; const g = px[j * 4 + 1]; const b = px[j * 4 + 2];
    return Math.min(r, g, b) > 150 && Math.max(r, g, b) > 200;
  };
  const near = (a, b) => {
    const dr = px[a * 4] - px[b * 4]; const dg = px[a * 4 + 1] - px[b * 4 + 1]; const db = px[a * 4 + 2] - px[b * 4 + 2];
    return dr * dr + dg * dg + db * db < 70 * 70;
  };
  for (let i = 0; i < n; i++) {
    if (!gone[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    let bestLine = null;
    let bestAny = null;
    let nearest = null;
    let shortest = Infinity;
    const found = [];
    for (const [ax, ay] of AXES) {
      const step = Math.hypot(ax, ay);
      const ends = [];
      for (const sign of [1, -1]) {
        let hit = null;
        for (let k = 1; k * step <= most; k++) {
          const xx = x + ax * k * sign;
          const yy = y + ay * k * sign;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) break;
          const j = yy * w + xx;
          if (!gone[j]) { hit = { j, d: k * step }; break; }
        }
        ends.push(hit);
        if (hit && (!nearest || hit.d < nearest.d)) nearest = hit;
      }
      if (ends[0] && ends[1]) {
        const span = ends[0].d + ends[1].d;
        shortest = Math.min(shortest, span);
        found.push({ a: ends[0], b: ends[1], span });
      }
    }
    for (const f of found) {
      if (!near(f.a.j, f.b.j)) continue;
      const line = !ground(f.a.j) && !ground(f.b.j);
      if (line) {
        // A line goes across, if not much longer than the shortest way over the print.
        if (f.span <= shortest * 2.2 + 2 && (!bestLine || f.span < bestLine.span)) bestLine = f;
      } else if (!bestAny || f.span < bestAny.span) {
        bestAny = f;
      }
    }
    const pick = bestLine || bestAny;
    if (pick) {
      const t = pick.a.d / pick.span;
      for (let c = 0; c < 3; c++) out[i * 3 + c] = px[pick.a.j * 4 + c] * (1 - t) + px[pick.b.j * 4 + c] * t;
      done[i] = 1;
    } else if (nearest) {
      // Nothing alike on two sides: the nearest map pixel (not a mix, which would be a pale smear).
      for (let c = 0; c < 3; c++) out[i * 3 + c] = px[nearest.j * 4 + c];
      done[i] = 1;
    }
  }
  for (let i = 0; i < n; i++) {
    if (!done[i]) continue;
    px[i * 4] = out[i * 3];
    px[i * 4 + 1] = out[i * 3 + 1];
    px[i * 4 + 2] = out[i * 3 + 2];
    gone[i] = 0;
  }
}

function keptNear(gone, w, h, i) {
  const x = i % w;
  const y = (i - x) / w;
  for (let dy = Math.max(0, y - 1); dy <= Math.min(h - 1, y + 1); dy++) {
    for (let dx = Math.max(0, x - 1); dx <= Math.min(w - 1, x + 1); dx++) if (!gone[dy * w + dx]) return true;
  }
  return false;
}

function average(px, gone, w, h, i) {
  const x = i % w;
  const y = (i - x) / w;
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (let dy = Math.max(0, y - 1); dy <= Math.min(h - 1, y + 1); dy++) {
    for (let dx = Math.max(0, x - 1); dx <= Math.min(w - 1, x + 1); dx++) {
      const j = dy * w + dx;
      if (gone[j]) continue;
      r += px[j * 4];
      g += px[j * 4 + 1];
      b += px[j * 4 + 2];
      count++;
    }
  }
  return count === 0 ? [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]] : [r / count, g / count, b / count];
}
