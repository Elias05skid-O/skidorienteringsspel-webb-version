// What kind each trail is, read from how the map draws it, and the trail picture (trails.png) put right by it.
// The trail picture comes from the Mac game's map analysis, and on many maps it calls narrow trails wide. On the
// map the kinds are plain to see: a wide trail is a thick line (solid on most maps), a narrow one a thinner line
// (dashed), and a snowmobile track a thick line with white dashes inside. Across each trail of the network the
// green line is measured at many places; the trails of a map then fall in two groups by thickness, split where
// they differ the most. A snowmobile track is skied as fast as a wide trail.

/** A trail shorter than this (m) between two crossings is too short to measure: it takes its kind from those round it. */
const SHORT_TRAIL_METERS = 15;
/** The trail picture is put right this far (m) out from each trail's line, where it already shows a trail. */
const PAINT_METERS = 8;

/**
 * The kind of each edge of the network ('wide', 'narrow', 'scooter' or null when not known), and the trail
 * picture put right by it (types as in course.js: 1 narrow, 2 wide, 3 and 4 the green grid, left as they are);
 * also where the snowmobile tracks are (1 in `scooter`).
 */
export function readTrailKinds(rgba, width, height, graph, metersPerPixel, types) {
  const edges = graph.edges;
  const measured = edges.map((edge) => measure(rgba, width, height, edge.points));
  const split = thicknessSplit(measured, edges);
  let kinds = measured.map((m) => {
    if (!m) return null;
    if (m.scooter) return 'scooter';
    if (split == null) return null;
    return m.thickness > split ? 'wide' : 'narrow';
  });
  kinds = settleShort(kinds, graph, metersPerPixel);
  // Not measured: as most of the trail picture under the trail says.
  kinds = kinds.map((kind, k) => {
    if (kind) return kind;
    let votes = 0;
    for (const p of edges[k].points) {
      const t = types[Math.round(p.y) * width + Math.round(p.x)];
      if (t === 2) votes++;
      else if (t === 1) votes--;
    }
    return votes > 0 ? 'wide' : votes < 0 ? 'narrow' : null;
  });
  const { types: painted, scooter } = paint(types, width, height, edges, kinds, metersPerPixel);
  return { kinds, types: painted, scooter };
}

/** Is a pixel trail green (the dark, strong green of trail lines; not the pale green of forest)? */
function isTrailGreen(rgba, i) {
  return rgba[i] < 90 && rgba[i + 1] > rgba[i + 2] + 30 && rgba[i + 1] > 100;
}

/**
 * Across one trail at many places: the median thickness of its line (in pixels, out to the last green each way
 * over gaps of a few pixels, so a line drawn double counts whole), and how often it is hollow (white inside, with
 * green on both sides: the white dashes of a snowmobile track). Null if too little of it was seen.
 */
function measure(rgba, width, height, pts) {
  const green = (x, y) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    return isTrailGreen(rgba, (y * width + x) * 4);
  };
  const light = (x, y) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = (y * width + x) * 4;
    return rgba[i] > 200 && rgba[i + 1] > 200 && rgba[i + 2] > 200;
  };
  // The thin edges of a snowmobile track are often paler (mixed with the white): green enough is enough there.
  const greenish = (x, y) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = (y * width + x) * 4;
    return rgba[i + 1] > rgba[i] + 45 && rgba[i + 1] > rgba[i + 2] + 20;
  };
  const widths = [];
  // Across the line, from 8 pixels out on one side to 8 on the other: green (g), white (w) or other (.).
  const hollowSpans = [];
  const solidSpans = [];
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
    // The runs of green across, through the point or right by it.
    const runs = [];
    let current = null;
    let whiteBetween = 0;
    let lastWhite = 0;
    for (let t = -8; t <= 8; t++) {
      const x = p.x + nx * t;
      const y = p.y + ny * t;
      if (greenish(x, y)) {
        if (current && current.end === t - 1) current.end = t;
        else { if (current) runs.push(current); current = { start: t, end: t, white: lastWhite }; }
        lastWhite = 0;
      } else if (light(x, y)) {
        lastWhite++;
      } else {
        lastWhite = -99;
      }
    }
    if (current) runs.push(current);
    // Hollow: two green runs with only white (1 to 5 pixels) between them, the middle of the line between.
    let found = false;
    for (let r = 1; r < runs.length && !found; r++) {
      const gap = runs[r].start - runs[r - 1].end - 1;
      if (gap >= 2 && gap <= 6 && runs[r].white === gap && runs[r - 1].start <= 1 && runs[r].end >= -1) {
        hollowSpans.push(runs[r].end - runs[r - 1].start + 1);
        found = true;
      }
    }
    if (!found) {
      const through = runs.find((r) => r.start <= 1 && r.end >= -1);
      if (through) solidSpans.push(through.end - through.start + 1);
    }
  }
  if (widths.length < 3) return null;
  widths.sort((p, q) => p - q);
  // A snowmobile track: hollow in many places, and in many as wide but solid green (between its white dashes).
  let scooter = false;
  const samples = hollowSpans.length + solidSpans.length;
  if (samples > 0 && hollowSpans.length / samples >= 0.15 && hollowSpans.length / samples <= 0.85) {
    hollowSpans.sort((p, q) => p - q);
    const span = hollowSpans[Math.floor(hollowSpans.length / 2)];
    const full = solidSpans.filter((w) => w >= span * 0.75).length;
    scooter = span <= 14 && full / samples >= 0.15;
  }
  return { thickness: widths[Math.floor(widths.length / 2)], scooter };
}

/**
 * Where a map's trails split in two by thickness (Otsu, weighted by length, the thickest 5 % left out), or null
 * when they are not clearly of two kinds: the thick ones a good deal thicker, some of each, and two peaks with a
 * dip between them (one kind of line only, a little thicker here and there, has one peak).
 */
function thicknessSplit(measured, edges) {
  const hist = new Array(32).fill(0);
  let total = 0;
  measured.forEach((m, k) => {
    if (!m) return;
    hist[Math.min(31, m.thickness)] += edges[k].points.length;
    total += edges[k].points.length;
  });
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
  if (!means || means[1] < means[0] * 1.3 || means[2] < 0.05 || means[2] > 0.97) return null;
  let low = 0;
  let high = split + 1;
  for (let t = 0; t <= split; t++) if (hist[t] > hist[low]) low = t;
  for (let t = split + 1; t < 32; t++) if (hist[t] > hist[high]) high = t;
  let dip = Infinity;
  for (let t = low + 1; t < high; t++) dip = Math.min(dip, hist[t]);
  return dip < 0.5 * Math.min(hist[low], hist[high]) ? split : null;
}

/**
 * Short bits of trail (at a crossing, a bit between two near crossings) are measured over the crossing's green and
 * come out too thick: each takes the kind of the trail it goes on most straight from, at either end.
 */
function settleShort(kinds, graph, m) {
  const out = [...kinds];
  const short = (e) => e.points.length * m < SHORT_TRAIL_METERS;
  graph.edges.forEach((e, k) => { if (short(e)) out[k] = null; });
  const way = (e, atStart) => {
    const pts = e.points;
    const n = Math.min(pts.length - 1, Math.max(1, Math.round(6 / m)));
    const a = atStart ? pts[0] : pts[pts.length - 1];
    const b = atStart ? pts[n] : pts[pts.length - 1 - n];
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
  };
  for (let round = 0; round < 4; round++) {
    graph.edges.forEach((e, k) => {
      if (out[k] != null || !short(e) || kinds.every((v) => v == null)) return;
      let best = null;
      for (const [node, atStart] of [[e.from, true], [e.to, false]]) {
        const mine = way(e, atStart);
        for (const j of graph.edgesAt(node)) {
          if (j === k || out[j] == null) continue;
          const other = graph.edges[j];
          const theirs = way(other, other.from === node);
          // Straight on: the other leaves the node the opposite way of this one.
          const straight = -(mine.x * theirs.x + mine.y * theirs.y);
          if (!best || straight > best.straight) best = { straight, kind: out[j] };
        }
      }
      if (best) out[k] = best.kind;
    });
  }
  return out;
}

/**
 * The trail picture put right: each of its trail pixels (narrow or wide) gets the kind of the nearest trail line.
 * The green grid and the places with no trail stay as they were.
 */
function paint(types, width, height, edges, kinds, m) {
  const out = types.slice();
  const scooter = new Uint8Array(width * height);
  const reach = Math.max(2, Math.ceil(PAINT_METERS / m));
  const nearest = new Uint16Array(width * height).fill(65535);
  edges.forEach((edge, k) => {
    const kind = kinds[k];
    if (!kind) return;
    const type = kind === 'narrow' ? 1 : 2;
    for (const p of edge.points) {
      const px = Math.round(p.x);
      const py = Math.round(p.y);
      for (let y = Math.max(0, py - reach); y <= Math.min(height - 1, py + reach); y++) {
        for (let x = Math.max(0, px - reach); x <= Math.min(width - 1, px + reach); x++) {
          const i = y * width + x;
          const t = types[i];
          if (t !== 1 && t !== 2) continue;
          const d = (x - p.x) ** 2 + (y - p.y) ** 2;
          if (d > reach * reach || d >= nearest[i]) continue;
          nearest[i] = d;
          out[i] = type;
          scooter[i] = kind === 'scooter' ? 1 : 0;
        }
      }
    }
  });
  return { types: out, scooter };
}
