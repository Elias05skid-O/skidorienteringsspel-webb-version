// Lakes and ponds when skiing freely (cutting across). On the maps water is light blue; water with a black edge
// may not be crossed (as on orienteering maps: uncrossable water), water without one may be skied over.

/** Water this small (pixels) is no lake: a blot of blue, part of a marsh sign or a letter. */
const MIN_WATER = 40;
/** A lake has at least this many pixels well inside it (all water 2 pixels round), not only thin blue lines. */
const MIN_INNER = 6;
/** This far round blocked water (pixels) is blocked too: its black edge. */
const EDGE_REACH = 2;
/** A line through the water (a grid line, a power line, letters) is at most this wide (pixels). */
const LINE_WIDTH = 5;

/** Water with only white round most of it (in white forest, or at the paper's edge) shows no black edge. */
const COUNTED_SHARE = 0.3;

/** Black is looked for this far out from the shore (pixels)... */
const EDGE_LOOK = 3;
/** ...and the water has a black edge where at least this share of its shore has it. */
const BLACK_SHARE = 0.6;

/**
 * The blue of water on the maps: light, as (135, 215, 238) on the Norwegian maps, or full, as (0, 173, 238) on
 * the Swedish ones. Marsh dashes and streams may have the same blue, but are too thin to be a lake (MIN_INNER).
 */
function isWater(r, g, b) {
  return r <= 200 && g >= 140 && b >= 200 && b >= g - 8 && g >= r + 35;
}

function isBlack(r, g, b) {
  return r < 90 && g < 90 && b < 90;
}

/** The purple course print, which may lie over a lake's edge: it neither shows nor hides an edge. */
function isPurple(r, g, b) {
  return b >= 150 && r >= 120 && g <= r - 25 && b >= g + 50;
}

/**
 * The water that may not be crossed, as a mask over the map's pixels (1 = blocked): the lakes with a black edge,
 * the edge included. Where a trail goes over the water (trailTypes) it may be skied.
 */
export function blockedWater(rgba, width, height, trailTypes, report = null) {
  const n = width * height;
  const water = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (isWater(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])) water[i] = 1;
  }
  const blocked = new Uint8Array(n);
  const label = new Int32Array(n).fill(-1);
  const stack = new Int32Array(n);
  const seenAround = new Int32Array(n).fill(-1);
  let count = 0;
  for (let start = 0; start < n; start++) {
    if (!water[start] || label[start] >= 0) continue;
    // One piece of water.
    const piece = [];
    let top = 0;
    stack[top++] = start;
    label[start] = count;
    while (top > 0) {
      const i = stack[--top];
      piece.push(i);
      const x = i % width;
      if (x > 0 && water[i - 1] && label[i - 1] < 0) { label[i - 1] = count; stack[top++] = i - 1; }
      if (x < width - 1 && water[i + 1] && label[i + 1] < 0) { label[i + 1] = count; stack[top++] = i + 1; }
      if (i >= width && water[i - width] && label[i - width] < 0) { label[i - width] = count; stack[top++] = i - width; }
      if (i < n - width && water[i + width] && label[i + width] < 0) { label[i + width] = count; stack[top++] = i + width; }
    }
    const id = count++;
    if (piece.length < MIN_WATER) continue;
    let inner = 0;
    for (const i of piece) {
      const x = i % width;
      const y = (i - x) / width;
      if (x >= 2 && y >= 2 && x < width - 2 && y < height - 2
        && label[i - 2] === id && label[i + 2] === id && label[i - 2 * width] === id && label[i + 2 * width] === id) {
        inner++;
      }
    }
    if (inner < MIN_INNER) continue;
    // Is it edged in black? Along its shore (its pixels next to something that is not water), the share with
    // black close outside. The shore at the map's edge, and where the purple course is printed over it, does not
    // count. The pixels just round it are blocked too, with the black line.
    const around = [];
    let black = 0;
    let counted = 0;
    let shores = 0;
    for (const i of piece) {
      const x = i % width;
      const y = (i - x) / width;
      const shore = (x > 0 && !water[i - 1]) || (x < width - 1 && !water[i + 1])
        || (y > 0 && !water[i - width]) || (y < height - 1 && !water[i + width]);
      if (!shore || acrossLine(water, i, x, y, width, height)) continue;
      if (x < EDGE_LOOK + 1 || y < EDGE_LOOK + 1 || x >= width - EDGE_LOOK - 1 || y >= height - EDGE_LOOK - 1) continue;
      shores++;
      let dark = false;
      let purple = false;
      let other = false;
      for (let dy = -EDGE_LOOK; dy <= EDGE_LOOK; dy++) {
        for (let dx = -EDGE_LOOK; dx <= EDGE_LOOK; dx++) {
          const k = (y + dy) * width + x + dx;
          if (water[k]) continue;
          const r = rgba[k * 4];
          const g = rgba[k * 4 + 1];
          const b = rgba[k * 4 + 2];
          if (isBlack(r, g, b)) dark = true;
          else if (isPurple(r, g, b)) purple = true;
          else if (r < 240 || g < 240 || b < 240) other = true;
          if (Math.abs(dx) <= EDGE_REACH && Math.abs(dy) <= EDGE_REACH && seenAround[k] !== id) {
            seenAround[k] = id;
            around.push(k);
          }
        }
      }
      // The course print, or only white: the map's own edge where the paper ends, which may cut through a lake.
      if (!dark && (purple || !other)) continue;
      counted++;
      if (dark) black++;
    }
    const edged = counted >= shores * COUNTED_SHARE && black / counted >= BLACK_SHARE;
    if (report) {
      let sx = 0;
      let sy = 0;
      for (const i of piece) { sx += i % width; sy += Math.floor(i / width); }
      report.push({ x: Math.round(sx / piece.length), y: Math.round(sy / piece.length), size: piece.length,
        black: counted ? Math.round(100 * black / counted) : 0, edged });
    }
    if (!edged) continue;
    for (const i of piece) blocked[i] = 1;
    for (const k of around) blocked[k] = 1;
  }
  // A trail over the water may be skied.
  for (let i = 0; i < n; i++) {
    if (blocked[i] && trailTypes[i] !== 0) blocked[i] = 0;
  }
  return blocked;
}

/**
 * True if the shore at a pixel is only a thin line through the water, with water again just beyond it in each
 * way out of the water: a grid line, a power line or a trail over a lake is no shore.
 */
function acrossLine(water, i, x, y, width, height) {
  const ways = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [dx, dy] of ways) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= width || ny >= height || water[ny * width + nx]) continue;
    let again = false;
    for (let k = 2; k <= LINE_WIDTH + 1 && !again; k++) {
      const fx = x + dx * k;
      const fy = y + dy * k;
      if (fx < 0 || fy < 0 || fx >= width || fy >= height) break;
      again = water[fy * width + fx] === 1;
    }
    if (!again) return false;
  }
  return true;
}
