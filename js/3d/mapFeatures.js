// What the map's black print shows, for the 3D world (ISOM / ISSkiOM): buildings (black areas, often on the olive
// green of private land or the brown of paved areas), roads drawn as thick black lines, and power lines (a black
// line with short ticks across it at the pylons). Thin black lines without ticks (north lines, fences, the edges
// of roads) are left to the ground round them. No three.js here: only the map's pixels.

/** A pixel is black print: dark and grey (not the dark blue of a logo or the dark brown of a contour). */
export function isBlack(r, g, b) {
  return Math.max(r, g, b) < 95 && Math.max(r, g, b) - Math.min(r, g, b) < 40;
}

/** A building is at least this thick on the map (pixels): thinner black is a line. */
const BUILDING_CORE = 3;
/** A straight black line at least this long (m) may be a road or a power line. */
const LINE_MIN_METERS = 70;
/** Gaps (m) in a straight line that still count as the same line (a road under a trail, a tick missing). */
const LINE_GAP_METERS = 5;
/** A black line at least this thick (m) and with no ticks is a road. */
const ROAD_METERS = 4.8;
/** Ticks are looked for this far (pixels) to the sides of a line. */
const TICK_FROM = 2;
const TICK_TO = 5;
/** Pylons stand at least this far apart (m) and at most this far. */
const PYLON_SPACING = [18, 140];

/**
 * The map's black print sorted: returns { buildings: [{ pixels (indices), rect }], roads: [{ x1, y1, x2, y2, half }],
 * powerLines: [{ x1, y1, x2, y2, pylons: [t, …] (0 to 1 along) }], building (a mask of the buildings' pixels) }.
 * rect, when the building is close to a rectangle: { x, y, angle, length, width } in pixels.
 */
export function readBlackPrint(rgba, width, height, metersPerPixel) {
  const n = width * height;
  const black = new Uint8Array(n);
  for (let i = 0; i < n; i++) black[i] = isBlack(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) ? 1 : 0;
  const white = (i) => rgba[i * 4] > 225 && rgba[i * 4 + 1] > 225 && rgba[i * 4 + 2] > 225;

  // How far each black pixel is from the nearest other pixel (Chebyshev), to know thick black from lines.
  const depth = new Uint8Array(n);
  for (let i = 0; i < n; i++) depth[i] = black[i] ? 255 : 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!depth[i]) continue;
      let d = 255;
      if (x === 0 || y === 0) d = 1;
      else d = Math.min(d, depth[i - 1] + 1, depth[i - width] + 1, depth[i - width - 1] + 1,
        x < width - 1 ? depth[i - width + 1] + 1 : 1);
      depth[i] = Math.min(depth[i], d);
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (!depth[i]) continue;
      let d = 255;
      if (x === width - 1 || y === height - 1) d = 1;
      else d = Math.min(d, depth[i + 1] + 1, depth[i + width] + 1, depth[i + width + 1] + 1,
        x > 0 ? depth[i + width - 1] + 1 : 1);
      depth[i] = Math.min(depth[i], d);
    }
  }

  // Buildings: pieces of thick black, grown back out to their edges.
  const owner = new Int32Array(n).fill(-1);
  const pieces = [];
  const stack = [];
  for (let s = 0; s < n; s++) {
    if (depth[s] < BUILDING_CORE || owner[s] !== -1) continue;
    const id = pieces.length;
    const core = [];
    owner[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop();
      core.push(i);
      const x = i % width;
      for (const k of [i - 1, i + 1, i - width, i + width, i - width - 1, i - width + 1, i + width - 1, i + width + 1]) {
        if (k < 0 || k >= n || Math.abs((k % width) - x) > 1) continue;
        if (depth[k] >= BUILDING_CORE && owner[k] === -1) { owner[k] = id; stack.push(k); }
      }
    }
    pieces.push(core);
  }
  // Grow each core out over the black round it (as far as the core was eroded).
  let front = [];
  for (const core of pieces) for (const i of core) front.push(i);
  for (let step = 0; step < BUILDING_CORE; step++) {
    const next = [];
    for (const i of front) {
      const x = i % width;
      for (const k of [i - 1, i + 1, i - width, i + width, i - width - 1, i - width + 1, i + width - 1, i + width + 1]) {
        if (k < 0 || k >= n || Math.abs((k % width) - x) > 1) continue;
        if (black[k] && owner[k] === -1) { owner[k] = owner[i]; next.push(k); }
      }
    }
    front = next;
  }
  const members = pieces.map(() => []);
  for (let i = 0; i < n; i++) if (owner[i] >= 0) members[owner[i]].push(i);

  const buildings = [];
  const building = new Uint8Array(n);
  // Thick black lines that are not houses: roads (a solid black line on the map is a road, straight or not).
  const road = new Uint8Array(n);
  const m2 = metersPerPixel * metersPerPixel;
  for (const pixels of members) {
    const area = pixels.length * m2;
    if (area < 30 || area > 40000) continue;
    const rect = rectangleOf(pixels, width);
    const fill = pixels.length / (rect.length * rect.width);
    const long = rect.length / rect.width;
    // Out on the white paper (the map's margin, a title or a logo), only small, plain rectangles are houses.
    let ring = 0;
    let ringWhite = 0;
    let touching = 0;
    let foreign = 0;
    for (const i of pixels) {
      for (const k of [i - 4, i + 4, i - 4 * width, i + 4 * width]) {
        if (k < 0 || k >= n || owner[k] >= 0) continue;
        ring++;
        if (white(k)) ringWhite++;
        // Dark blue or red round it: a logo or a sponsor's sign in the margin, not the map.
        const [r, g, b] = [rgba[k * 4], rgba[k * 4 + 1], rgba[k * 4 + 2]];
        if ((b > r + 30 && b < 160 && g < 120) || (r > 150 && g < 60 && b < 60)) foreign++;
      }
      for (const k of [i - 1, i + 1, i - width, i + width]) if (k >= 0 && k < n && black[k] && owner[k] !== owner[i]) touching++;
    }
    const onPaper = ring > 0 && ringWhite / ring > 0.8;
    if (foreign > ring * 0.1) continue;
    if (onPaper && (fill < 0.8 || long > 2.5 || area > 300)) continue;
    // A thick line, straight or winding: a road, not a house. It is long for how thick it is (its deepest pixel
    // is half its width), and not wide.
    let deepest = 0;
    for (const i of pixels) deepest = Math.max(deepest, depth[i]);
    const thick = 2 * deepest;
    if ((long > 6 && fill > 0.6) || (thick * metersPerPixel < 14 && pixels.length / (thick * thick) > 6)) {
      if (!onPaper) for (const i of pixels) road[i] = 1;
      continue;
    }
    // A small piece with a black line going on from it: a tick on a line (a railway, a power line), not a house.
    if (area < 150 && touching >= 2) continue;
    let top = height; let bottom = 0; let left = width; let right = 0;
    for (const i of pixels) {
      const x = i % width; const y = (i - x) / width;
      top = Math.min(top, y); bottom = Math.max(bottom, y); left = Math.min(left, x); right = Math.max(right, x);
    }
    buildings.push({ pixels, rect: fill > 0.8 && long < 4 ? rect : null, box: [left, top, right, bottom],
      thin: thick * metersPerPixel < 9 });
  }
  // Text (a title, a name on the map): letters in a row on the same line at the bottom, close together and about
  // as high. Houses (turned this way and that, of all sizes) are not as even.
  const text = new Set();
  for (const a of buildings) {
    const [l, t, r, b] = a.box;
    const h = b - t + 1;
    if (h < 12) continue;
    const row = buildings.filter((o) => {
      if (o === a || Math.abs(o.box[3] - b) > 2) return false;
      const oh = o.box[3] - o.box[1] + 1;
      return oh > h * 0.5 && oh < h * 2 && Math.max(o.box[0] - r, l - o.box[2]) < Math.max(h, oh) * 4;
    });
    if (row.length >= 2) { text.add(a); for (const o of row) text.add(o); }
  }
  for (let k = buildings.length - 1; k >= 0; k--) if (text.has(buildings[k])) buildings.splice(k, 1);
  for (const b of buildings) for (const i of b.pixels) building[i] = 1;
  // The other thick black lines are roads too (thin ones are fences, north lines and the like): what is at
  // least 3 pixels thick, grown out to the line's edges.
  let edge = [];
  const seen = new Uint8Array(n);
  for (let s = 0; s < n; s++) {
    if (depth[s] < 2 || building[s] || road[s] || seen[s]) continue;
    // A piece of such thick black: a road only if long (a small black square is a small house or a sign).
    const part = [];
    let x0 = width; let x1 = 0; let y0 = height; let y1 = 0;
    seen[s] = 1;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop();
      part.push(i);
      const x = i % width; const y = (i - x) / width;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const k of [i - 1, i + 1, i - width, i + width]) {
        if (k < 0 || k >= n || Math.abs((k % width) - x) > 1) continue;
        if (depth[k] >= 2 && !building[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
      }
    }
    if (Math.hypot(x1 - x0, y1 - y0) * metersPerPixel < 25) continue;
    for (const i of part) if (!road[i]) { road[i] = 1; edge.push(i); }
  }
  for (let step = 0; step < 2; step++) {
    const next = [];
    for (const i of edge) {
      const x = i % width;
      for (const k of [i - 1, i + 1, i - width, i + width]) {
        if (k < 0 || k >= n || Math.abs((k % width) - x) > 1) continue;
        if (black[k] && !road[k] && !building[k]) { road[k] = 1; next.push(k); }
      }
    }
    edge = next;
  }
  // A short piece of road between two crossings looks like a small house: thin, and joined to roads (a house is
  // not drawn joined to one).
  for (let round = 0; round < 4; round++) {
    let changed = false;
    for (let k = buildings.length - 1; k >= 0; k--) {
      const b = buildings[k];
      if (!b.thin) continue;
      let contact = 0;
      for (const i of b.pixels) {
        for (const j of [i - 1, i + 1, i - width, i + width]) if (j >= 0 && j < n && road[j]) { contact++; break; }
      }
      if (contact < 2) continue;
      for (const i of b.pixels) { road[i] = 1; building[i] = 0; }
      buildings.splice(k, 1);
      changed = true;
    }
    if (!changed) break;
  }

  const { roads, powerLines } = straightLines(black, building, width, height, metersPerPixel);
  return { buildings, roads, powerLines, building, road };
}

/** The rectangle round a piece of pixels, turned along its longest way. */
function rectangleOf(pixels, width) {
  let sx = 0;
  let sy = 0;
  for (const i of pixels) { sx += i % width; sy += Math.floor(i / width); }
  const cx = sx / pixels.length;
  const cy = sy / pixels.length;
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (const i of pixels) {
    const dx = (i % width) - cx;
    const dy = Math.floor(i / width) - cy;
    xx += dx * dx; yy += dy * dy; xy += dx * dy;
  }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  let a0 = Infinity; let a1 = -Infinity; let b0 = Infinity; let b1 = -Infinity;
  for (const i of pixels) {
    const dx = (i % width) - cx;
    const dy = Math.floor(i / width) - cy;
    const a = dx * ux + dy * uy;
    const b = -dx * uy + dy * ux;
    a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
  }
  const length = a1 - a0 + 1;
  const wide = b1 - b0 + 1;
  const ma = (a0 + a1) / 2;
  const mb = (b0 + b1) / 2;
  return { x: cx + ux * ma - uy * mb, y: cy + uy * ma + ux * mb, angle, length: Math.max(length, wide),
    width: Math.min(length, wide), along: length >= wide ? angle : angle + Math.PI / 2 };
}

/**
 * The long straight black lines (a Hough transform), each sorted by its look: thick with no ticks a road, with
 * ticks at even spacing a power line, others (north lines, fences) nothing.
 */
function straightLines(black, building, width, height, m) {
  const points = [];
  for (let i = 0; i < black.length; i++) if (black[i] && !building[i]) points.push(i);
  const roads = [];
  const powerLines = [];
  if (points.length === 0) return { roads, powerLines };
  const angles = 180;
  const diag = Math.ceil(Math.hypot(width, height));
  const rhos = diag * 2 + 1;
  const cos = new Float32Array(angles);
  const sin = new Float32Array(angles);
  for (let a = 0; a < angles; a++) { cos[a] = Math.cos(a * Math.PI / angles); sin[a] = Math.sin(a * Math.PI / angles); }
  const votes = new Int32Array(angles * rhos);
  const vote = (i, add) => {
    const x = i % width;
    const y = (i - x) / width;
    for (let a = 0; a < angles; a++) votes[a * rhos + Math.round(x * cos[a] + y * sin[a]) + diag] += add;
  };
  for (const i of points) vote(i, 1);
  const used = new Uint8Array(black.length);
  const minPixels = LINE_MIN_METERS / m;
  const gap = LINE_GAP_METERS / m;
  const blackAt = (x, y) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    return ix >= 0 && iy >= 0 && ix < width && iy < height && black[iy * width + ix] && !building[iy * width + ix];
  };
  for (let round = 0; round < 60; round++) {
    let best = 0;
    for (let k = 1; k < votes.length; k++) if (votes[k] > votes[best]) best = k;
    if (votes[best] < minPixels) break;
    const a = Math.floor(best / rhos);
    const rho = (best % rhos) - diag;
    // Along the line: the direction (dx, dy) and the side (nx, ny).
    const nx = cos[a];
    const ny = sin[a];
    const dx = -ny;
    const dy = nx;
    const ox = nx * rho;
    const oy = ny * rho;
    // The pieces of the line on the map, with gaps no longer than `gap`.
    const runs = [];
    let start = null;
    let last = null;
    for (let t = -diag; t <= diag; t++) {
      const x = ox + dx * t;
      const y = oy + dy * t;
      if (x < -1 || y < -1 || x > width || y > height) continue;
      const on = blackAt(x, y) || blackAt(x + nx, y + ny) || blackAt(x - nx, y - ny);
      if (on) {
        if (start === null || t - last > gap) {
          if (start !== null) runs.push([start, last]);
          start = t;
        }
        last = t;
      }
    }
    if (start !== null) runs.push([start, last]);
    // Take the line's pixels out of the vote, whatever it turns out to be.
    for (let t = -diag; t <= diag; t++) {
      for (let s = -2; s <= 2; s++) {
        const ix = Math.round(ox + dx * t + nx * s);
        const iy = Math.round(oy + dy * t + ny * s);
        if (ix < 0 || iy < 0 || ix >= width || iy >= height) continue;
        const i = iy * width + ix;
        if (black[i] && !building[i] && !used[i]) { used[i] = 1; vote(i, -1); }
      }
    }
    votes[best] = 0;
    for (const [t0, t1] of runs) {
      if (t1 - t0 < minPixels) continue;
      // Thickness: the black across the line, on average.
      let across = 0;
      let samples = 0;
      let broad = 0;
      const hits = [];
      for (let t = t0; t <= t1; t++) {
        const x = ox + dx * t;
        const y = oy + dy * t;
        if (!(blackAt(x, y) || blackAt(x + nx, y + ny) || blackAt(x - nx, y - ny))) { hits.push(0); continue; }
        let w = 0;
        for (let s = -6; s <= 6; s++) if (blackAt(x + nx * s, y + ny * s)) w++;
        if (w <= 8) { across += w; samples++; } else broad++;
        // A tick: black out to the side, past where the line itself is.
        let tick = 0;
        for (const side of [1, -1]) {
          let k = 0;
          for (let s = TICK_FROM; s <= TICK_TO; s++) if (blackAt(x + nx * s * side, y + ny * s * side)) k++;
          if (k >= TICK_TO - TICK_FROM) tick = 1;
        }
        hits.push(tick);
      }
      const thick = samples ? across / samples : 0;
      // Ticks: short runs of hits, at even spacing.
      const ticks = [];
      for (let k = 0; k < hits.length; k++) {
        if (!hits[k]) continue;
        let e = k;
        while (e + 1 < hits.length && hits[e + 1]) e++;
        if (e - k <= 3) ticks.push(t0 + (k + e) / 2);
        k = e;
      }
      const line = { x1: ox + dx * t0, y1: oy + dy * t0, x2: ox + dx * t1, y2: oy + dy * t1 };
      const pylons = evenTicks(ticks, m);
      if (pylons) {
        powerLines.push({ ...line, pylons: pylons.map((t) => (t - t0) / (t1 - t0)) });
      } else if (thick * m >= ROAD_METERS && broad < samples * 0.3) {
        roads.push({ ...line, half: thick / 2 + 0.5 });
      }
    }
  }
  return { roads, powerLines };
}

/** The ticks, if they are a power line's: at least three, most of them at about the same spacing. */
function evenTicks(ticks, m) {
  if (ticks.length < 4) return null;
  const gaps = [];
  for (let k = 1; k < ticks.length; k++) gaps.push(ticks[k] - ticks[k - 1]);
  const sorted = [...gaps].sort((a, b) => a - b);
  const typical = sorted[Math.floor(sorted.length / 2)];
  const meters = typical * m;
  if (meters < PYLON_SPACING[0] || meters > PYLON_SPACING[1]) return null;
  const even = gaps.filter((g) => Math.abs(g / typical - Math.round(g / typical)) < 0.25 && g / typical < 3.5).length;
  if (even < gaps.length * 0.7) return null;
  // Most of the pylons there should be: not a few crossings of other lines that happen to look even.
  if (ticks.length < 0.6 * ((ticks[ticks.length - 1] - ticks[0]) / typical + 1)) return null;
  return ticks;
}

/**
 * Which trails are wide and which narrow, as drawn on the map: a wide trail is a thicker line (solid on most
 * maps), a narrow one thinner (dashed). Across each trail the green line is measured at many places; the trails
 * of a map then fall in two groups by thickness, split where they differ the most. Returns, for each edge of the
 * network, true (wide), false (narrow) or null (not measured, or the map has no clear two groups).
 */
export function trailWidths(rgba, width, height, edges) {
  const green = (x, y) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = (y * width + x) * 4;
    return rgba[i] < 90 && rgba[i + 1] > rgba[i + 2] + 30 && rgba[i + 1] > 100;
  };
  const thickness = edges.map((edge) => {
    const pts = edge.points;
    const widths = [];
    for (let k = 2; k < pts.length - 2; k++) {
      const p = pts[k];
      const a = pts[k - 2];
      const b = pts[k + 2];
      let nx = -(b.y - a.y);
      let ny = b.x - a.x;
      const l = Math.hypot(nx, ny) || 1;
      nx /= l; ny /= l;
      let best = 0;
      for (let o = -2; o <= 2; o++) {
        const cx = p.x + nx * o;
        const cy = p.y + ny * o;
        if (!green(cx, cy)) continue;
        // Out to the last green pixel each way, over gaps of a few pixels (a line drawn double, white inside).
        const run = (s) => {
          let last = 0;
          let gap = 0;
          for (let t = 1; t <= 15; t++) {
            if (green(cx + nx * t * s, cy + ny * t * s)) { last = t; gap = 0; } else if (++gap > 3) break;
          }
          return last;
        };
        best = Math.max(best, run(-1) + run(1) + 1);
      }
      if (best > 0) widths.push(best);
    }
    if (widths.length < 3) return null;
    widths.sort((p, q) => p - q);
    return widths[Math.floor(widths.length / 2)];
  });
  // The two groups (Otsu), weighted by length, the thickest 5 % (crossings, areas) left out.
  const hist = new Array(32).fill(0);
  let total = 0;
  thickness.forEach((t, k) => { if (t != null) { hist[Math.min(31, t)] += edges[k].points.length; total += edges[k].points.length; } });
  let sum = 0;
  for (let t = 0; t < 32; t++) {
    sum += hist[t];
    if (sum >= total * 0.95) { for (let u = t + 1; u < 32; u++) hist[u] = 0; break; }
  }
  let best = 0;
  let split = -1;
  let means = null;
  for (let s = 1; s < 31; s++) {
    let w0 = 0; let m0 = 0; let w1 = 0; let m1 = 0;
    for (let t = 0; t < 32; t++) {
      if (t <= s) { w0 += hist[t]; m0 += t * hist[t]; } else { w1 += hist[t]; m1 += t * hist[t]; }
    }
    if (!w0 || !w1) continue;
    const v = w0 * w1 * (m0 / w0 - m1 / w1) ** 2;
    if (v > best) { best = v; split = s; means = [m0 / w0, m1 / w1, w0 / (w0 + w1)]; }
  }
  // Clearly two kinds: the thick ones a good deal thicker, some of each, and two peaks with a dip between them
  // (one kind of line only, a little thicker here and there, has one peak).
  if (!means || means[1] < means[0] * 1.3 || means[2] < 0.05 || means[2] > 0.97) return edges.map(() => null);
  let low = 0; let high = split + 1;
  for (let t = 0; t <= split; t++) if (hist[t] > hist[low]) low = t;
  for (let t = split + 1; t < 32; t++) if (hist[t] > hist[high]) high = t;
  let dip = Infinity;
  for (let t = low + 1; t < high; t++) dip = Math.min(dip, hist[t]);
  if (!(dip < 0.5 * Math.min(hist[low], hist[high]))) return edges.map(() => null);
  return thickness.map((t) => (t == null ? null : t > split));
}
