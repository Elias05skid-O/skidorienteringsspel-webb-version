// The 3D world of a course, built from what the game already knows about it: the ground from the heights, the
// trails from the trail network, the forest, the open land and the lakes from the map's colours, and the
// controls, the start and the finish from the course. A place's look (the kind of trees, how dense) comes from
// its profile (places.js). Map pixel (x, y) is world (x · m, height, y · m), m the meters per pixel: north is -z.
import * as THREE from '../vendor/three.min.js';
import { isWater } from '../water.js';

/** The ground's mesh has a corner every this many meters. */
const GROUND_STEP = 3;
/** Lakes are flat, this far (m) below the lowest of their shore. */
const LAKE_DROP = 0.4;
/** A lake has at least this many pixels well inside it (as in water.js): not a stream or a marsh dash. */
const LAKE_INNER = 6;
/** The width (m) of the trails: wide and narrow. */
const WIDE_METERS = 5;
const NARROW_METERS = 1.3;
/** Trees keep this far (m) from a trail's side. */
const TREE_TRAIL_ROOM = 2.5;
/** On maps larger than this (m²) the forest is thinned, so the trees stay as many as on a sprint map. */
const FULL_FOREST_AREA = 1.6e6;
/** The trees are in squares of this size (m), so those out of sight are not drawn. */
const CHUNK_METERS = 120;

/** What the map shows at a pixel, for the ground and the trees. */
const Ground = { FOREST: 0, OPEN: 1, ROUGH_OPEN: 2, SLOW: 3, WALK: 4, FIGHT: 5, MARSH: 6, WATER: 7, PAVED: 8,
  BUILDING: 9, LINE: 10 };

function classify(r, g, b) {
  if (r > 236 && g > 236 && b > 236) return Ground.FOREST;
  if (isWater(r, g, b)) return g - r > 100 && r < 150 ? Ground.WATER : Ground.MARSH;
  if (r < 90 && g < 90 && b < 90) return Ground.BUILDING;
  // The purple course print, brown contours, the green trail lines: lines over the ground, not ground.
  if (b > 200 && r > 120 && g < r - 25) return Ground.LINE;
  if (r > 150 && g < 140 && b < 90 && r - g > 50) return Ground.LINE;
  if (g > r + 50 && g > b + 20 && r < 60) return Ground.LINE;
  if (r > 230 && g > 160 && g < 215 && b < 170) return Ground.OPEN;
  if (r > 230 && g > 200 && b > 150 && b < 236) return Ground.ROUGH_OPEN;
  if (g > r + 25 && g > b + 25) return g > 225 ? Ground.SLOW : g > 190 ? Ground.WALK : Ground.FIGHT;
  if (Math.abs(r - g) < 20 && Math.abs(g - b) < 20 && r < 200) return Ground.PAVED;
  if (r > 180 && g > 130 && b > 100 && r - b > 40) return Ground.ROUGH_OPEN;
  return Ground.LINE;
}

/**
 * Builds the world. Returns { group (all of it, to add to a scene), heightAt(xPx, yPx) in world meters, dispose }.
 */
export function buildWorld(course, profile) {
  const m = course.metersPerPixel;
  const width = course.width;
  const height = course.height;
  const rgba = mapPixels(course);
  // The ground at each pixel, lines (contours, trail lines, the course) read as the ground round them.
  const ground = new Uint8Array(width * height);
  for (let i = 0; i < ground.length; i++) ground[i] = classify(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
  fillLines(ground, width, height);
  const lakes = findLakes(ground, width, height);

  const heights = groundHeights(course, lakes, width, height);
  const heightAt = (x, y) => heights.at(x, y);
  const group = new THREE.Group();
  const disposables = [];
  const keep = (thing) => { disposables.push(thing); return thing; };

  // The ground: snow, with the map's open land, lakes and roads a little different.
  const groundTexture = keep(groundImage(ground, lakes, course.trailTypes, width, height, profile));
  const groundMesh = groundMeshFrom(heights, width, height, m, keep);
  groundMesh.material = keep(new THREE.MeshLambertMaterial({ map: groundTexture }));
  group.add(groundMesh);

  group.add(trailMeshes(course, heightAt, m, keep));
  group.add(forest(course, ground, heightAt, m, width, height, profile, keep));
  group.add(courseMarks(course, heightAt, m, keep));

  return {
    group,
    heightAt,
    dispose() { for (const d of disposables) d.dispose(); },
  };
}

function mapPixels(course) {
  const canvas = document.createElement('canvas');
  canvas.width = course.width;
  canvas.height = course.height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(course.map, 0, 0);
  return g.getImageData(0, 0, course.width, course.height).data;
}

/** Each line pixel gets the ground most common round it (out to 4 pixels), so a contour is the forest it is in. */
function fillLines(ground, width, height) {
  const copy = ground.slice();
  const counts = new Uint16Array(16);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (copy[i] !== Ground.LINE) continue;
      counts.fill(0);
      for (let r = 1; r <= 4; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const c = copy[ny * width + nx];
            if (c !== Ground.LINE) counts[c]++;
          }
        }
        let best = -1;
        for (let c = 0; c < 16; c++) if (counts[c] > 0 && (best < 0 || counts[c] > counts[best])) best = c;
        if (best >= 0) { ground[i] = best; break; }
      }
      if (ground[i] === Ground.LINE) ground[i] = Ground.FOREST;
    }
  }
}

/** The lakes: pieces of water with some of it well inside. Returns a label per pixel (-1 none) and the count. */
function findLakes(ground, width, height) {
  const n = width * height;
  const label = new Int32Array(n).fill(-1);
  const stack = new Int32Array(n);
  let count = 0;
  for (let s = 0; s < n; s++) {
    if (ground[s] !== Ground.WATER || label[s] !== -1) continue;
    const piece = [];
    let top = 0;
    stack[top++] = s;
    label[s] = -2;
    while (top > 0) {
      const i = stack[--top];
      piece.push(i);
      const x = i % width;
      for (const k of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (k >= 0 && k < n && ground[k] === Ground.WATER && label[k] === -1) { label[k] = -2; stack[top++] = k; }
      }
    }
    let inner = 0;
    for (const i of piece) {
      if (label[i - 2] === -2 && label[i + 2] === -2 && label[i - 2 * width] === -2 && label[i + 2 * width] === -2) inner++;
    }
    const id = inner >= LAKE_INNER ? count++ : -3;
    for (const i of piece) label[i] = id;
  }
  for (let i = 0; i < n; i++) if (label[i] < 0) label[i] = -1;
  return { label, count };
}

/**
 * The height (m) everywhere, smoothed, with the lakes flat. Heights are kept on a grid of GROUND_STEP meters and
 * read between its corners. 0 is the course's lowest point.
 */
function groundHeights(course, lakes, width, height) {
  const m = course.metersPerPixel;
  const step = GROUND_STEP / m;
  const columns = Math.ceil((width - 1) / step) + 1;
  const rows = Math.ceil((height - 1) / step) + 1;
  let grid = new Float32Array(columns * rows);
  const known = course.elevation != null;
  let fallback = 0;
  if (known) {
    const valid = course.elevation.heights.filter((v) => v != null);
    fallback = valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : 0;
  }
  const raw = (x, y) => {
    if (!known) return 0;
    const e = course.elevation;
    const cx = Math.min(Math.max(x, 0), (e.columns - 1) * e.cell - 0.01);
    const cy = Math.min(Math.max(y, 0), (e.rows - 1) * e.cell - 0.01);
    const v = course.heightAt(cx, cy);
    return Number.isNaN(v) ? fallback : v;
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) grid[r * columns + c] = raw(c * step, r * step);
  }
  // Smoothed twice, so the ground has no creases from the coarse heights.
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(grid.length);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        let sum = 0;
        let n = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const rr = r + dr;
            const cc = c + dc;
            if (rr < 0 || cc < 0 || rr >= rows || cc >= columns) continue;
            sum += grid[rr * columns + cc];
            n++;
          }
        }
        next[r * columns + c] = sum / n;
      }
    }
    grid = next;
  }
  // The lakes: flat at their lowest shore.
  const level = new Float32Array(lakes.count).fill(Infinity);
  const cornerLake = new Int32Array(columns * rows).fill(-1);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const x = Math.min(width - 1, Math.round(c * step));
      const y = Math.min(height - 1, Math.round(r * step));
      const lake = lakes.label[y * width + x];
      cornerLake[r * columns + c] = lake;
      if (lake >= 0) level[lake] = Math.min(level[lake], grid[r * columns + c]);
    }
  }
  for (let i = 0; i < grid.length; i++) if (cornerLake[i] >= 0) grid[i] = level[cornerLake[i]] - LAKE_DROP;
  let lowest = Infinity;
  for (const v of grid) lowest = Math.min(lowest, v);
  for (let i = 0; i < grid.length; i++) grid[i] -= lowest;
  return {
    columns, rows, step, grid,
    at(x, y) {
      const gx = Math.min(Math.max(x / step, 0), columns - 1.001);
      const gy = Math.min(Math.max(y / step, 0), rows - 1.001);
      const c = Math.floor(gx);
      const r = Math.floor(gy);
      const tx = gx - c;
      const ty = gy - r;
      const h = (cc, rr) => grid[rr * columns + cc];
      return (h(c, r) * (1 - tx) + h(c + 1, r) * tx) * (1 - ty) + (h(c, r + 1) * (1 - tx) + h(c + 1, r + 1) * tx) * ty;
    },
  };
}

function groundMeshFrom(heights, width, height, m, keep) {
  const { columns, rows, step, grid } = heights;
  const positions = new Float32Array(columns * rows * 3);
  const uvs = new Float32Array(columns * rows * 2);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c;
      const x = Math.min(c * step, width - 1);
      const y = Math.min(r * step, height - 1);
      positions[i * 3] = x * m;
      positions[i * 3 + 1] = grid[i];
      positions[i * 3 + 2] = y * m;
      uvs[i * 2] = (x + 0.5) / width;
      uvs[i * 2 + 1] = 1 - (y + 0.5) / height;
    }
  }
  const index = new Uint32Array((columns - 1) * (rows - 1) * 6);
  let k = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < columns - 1; c++) {
      const a = r * columns + c;
      const b = a + 1;
      const d = a + columns;
      const e = d + 1;
      index[k++] = a; index[k++] = d; index[k++] = b;
      index[k++] = b; index[k++] = d; index[k++] = e;
    }
  }
  const geometry = keep(new THREE.BufferGeometry());
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry);
}

/** The ground's picture, twice the map's size: snow, with a little of the map's ground showing through. */
function groundImage(ground, lakes, trailTypes, width, height, profile) {
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const g = canvas.getContext('2d');
  const image = g.createImageData(canvas.width, canvas.height);
  const out = image.data;
  const snow = profile.snow;
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const i = Math.floor(y / scale) * width + Math.floor(x / scale);
      let c = snow.forest;
      if (lakes.label[i] >= 0) c = snow.lake;
      else if (ground[i] === Ground.OPEN || ground[i] === Ground.ROUGH_OPEN) c = snow.open;
      else if (ground[i] === Ground.MARSH) c = snow.marsh;
      else if (ground[i] === Ground.PAVED || ground[i] === Ground.BUILDING) c = snow.road;
      const t = trailTypes[i];
      let n = (random() - 0.5) * 10;
      if (t === 3 || t === 4) {
        // The green grid on the map: a large groomed bed of snow, packed, with the groomer's long faint stripes.
        c = snow.groomed;
        n += ((x + Math.floor(y / 3)) % 6 < 3 ? -5 : 4);
      } else if (t === 1 || t === 2) {
        c = snow.trailEdge;
      }
      const o = (y * canvas.width + x) * 4;
      out[o] = c[0] + n;
      out[o + 1] = c[1] + n;
      out[o + 2] = c[2] + n;
      out[o + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * A wide trail's look, u across and v along: packed snow with tracks from the machine, as a ploughed forest road,
 * and loose white snow on the banks at the sides (u < 0.16 and u > 0.84).
 */
function wideTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const g = canvas.getContext('2d');
  g.fillStyle = '#dfe5ec';
  g.fillRect(0, 0, 256, 512);
  // Blotches of harder and softer snow.
  for (let k = 0; k < 900; k++) {
    const shade = 200 + Math.random() * 40;
    g.fillStyle = `rgba(${shade - 8}, ${shade}, ${shade + 12}, 0.25)`;
    g.beginPath();
    g.ellipse(40 + Math.random() * 176, Math.random() * 512, 2 + Math.random() * 7, 4 + Math.random() * 18, 0, 0, Math.PI * 2);
    g.fill();
  }
  // Two pairs of tracks from the machine, a little wavy.
  for (const x0 of [78, 102, 154, 178]) {
    g.strokeStyle = 'rgba(150, 162, 180, 0.35)';
    g.lineWidth = 5;
    g.beginPath();
    for (let y = 0; y <= 512; y += 16) {
      const x = x0 + Math.sin(y / 512 * Math.PI * 2) * 3;
      if (y === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  // The banks: white, loose snow.
  const bank = g.createLinearGradient(0, 0, 256, 0);
  bank.addColorStop(0, '#fbfcfe');
  bank.addColorStop(0.14, '#f6f8fb');
  bank.addColorStop(0.2, 'rgba(240, 244, 248, 0)');
  bank.addColorStop(0.8, 'rgba(240, 244, 248, 0)');
  bank.addColorStop(0.86, '#f6f8fb');
  bank.addColorStop(1, '#fbfcfe');
  g.fillStyle = bank;
  g.fillRect(0, 0, 256, 512);
  return repeatingTexture(canvas);
}

/** A narrow trail's look: soft, trodden snow, the snowmobile's and the skis' marks uneven in it. */
function narrowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 512;
  const g = canvas.getContext('2d');
  g.fillStyle = '#e9eef4';
  g.fillRect(0, 0, 128, 512);
  for (let k = 0; k < 700; k++) {
    const x = 20 + Math.random() * 88;
    const y = Math.random() * 512;
    const shade = 195 + Math.random() * 45;
    g.fillStyle = `rgba(${shade - 10}, ${shade}, ${shade + 14}, ${0.2 + Math.random() * 0.25})`;
    g.beginPath();
    g.ellipse(x, y, 2 + Math.random() * 5, 3 + Math.random() * 9, (Math.random() - 0.5) * 0.8, 0, Math.PI * 2);
    g.fill();
  }
  // Soft white edges.
  const edge = g.createLinearGradient(0, 0, 128, 0);
  edge.addColorStop(0, '#f8fafc');
  edge.addColorStop(0.18, 'rgba(248, 250, 252, 0)');
  edge.addColorStop(0.82, 'rgba(248, 250, 252, 0)');
  edge.addColorStop(1, '#f8fafc');
  g.fillStyle = edge;
  g.fillRect(0, 0, 128, 512);
  return repeatingTexture(canvas);
}

function repeatingTexture(canvas) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/**
 * The cross-sections of the trails: [meters to the side, meters up, u of the texture]. A wide trail is a ploughed
 * road with banks of snow at its sides; a narrow trail a soft track a little sunk in the snow.
 */
const WIDE_SECTION = [
  [-WIDE_METERS / 2 - 1.5, -0.1, 0], [-WIDE_METERS / 2 - 0.7, 0.4, 0.06], [-WIDE_METERS / 2 - 0.15, 0.12, 0.15],
  [-WIDE_METERS / 2, 0.04, 0.2], [-WIDE_METERS / 4, 0.06, 0.35], [0, 0.07, 0.5], [WIDE_METERS / 4, 0.06, 0.65],
  [WIDE_METERS / 2, 0.04, 0.8], [WIDE_METERS / 2 + 0.15, 0.12, 0.85], [WIDE_METERS / 2 + 0.7, 0.4, 0.94],
  [WIDE_METERS / 2 + 1.5, -0.1, 1],
];
const NARROW_SECTION = [
  [-NARROW_METERS / 2 - 0.35, 0.02, 0], [-NARROW_METERS / 2, 0.12, 0.18], [-NARROW_METERS / 4, 0.04, 0.35],
  [0, 0.06, 0.5], [NARROW_METERS / 4, 0.04, 0.65], [NARROW_METERS / 2, 0.12, 0.82], [NARROW_METERS / 2 + 0.35, 0.02, 1],
];
/** The banks of a wide trail come down to nothing this near (m) a junction or an end, so one can get through. */
const BANK_FADE_METERS = 9;

/** A smooth, uneven wobble along a trail: from -1 to 1, changing over a few meters. */
function wobble(along, seed) {
  return (Math.sin(along * 0.9 + seed) * 0.5 + Math.sin(along * 2.3 + seed * 1.7) * 0.3
    + Math.sin(along * 5.1 + seed * 2.9) * 0.2);
}

/** The trails: along the trail network's edges, wide or narrow as the map has them, each with its cross-section. */
function trailMeshes(course, heightAt, m, keep) {
  const parts = { wide: { positions: [], uvs: [], index: [] }, narrow: { positions: [], uvs: [], index: [] } };
  course.graph.edges.forEach((edge, number) => {
    if (edge.points.length < 2) return;
    const pts = smoothLine(edge.points);
    const mid = pts[Math.floor(pts.length / 2)];
    const wide = course.trailAt(mid.x, mid.y).key === 'wide';
    const part = wide ? parts.wide : parts.narrow;
    const section = wide ? WIDE_SECTION : NARROW_SECTION;
    const first = part.positions.length / 3;
    const alongs = [0];
    for (let k = 1; k < pts.length; k++) alongs.push(alongs[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y) * m);
    const total = alongs[alongs.length - 1];
    const seed = number * 7.13;
    for (let k = 0; k < pts.length; k++) {
      const a = pts[Math.max(0, k - 1)];
      const b = pts[Math.min(pts.length - 1, k + 1)];
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / length;
      const ny = (b.x - a.x) / length;
      const along = alongs[k];
      const fromEnd = Math.min(along, total - along);
      // Wide: the banks shrink near the ends. Narrow: wider and narrower, and up and down, unevenly.
      const bank = wide ? Math.max(0, Math.min(1, fromEnd / BANK_FADE_METERS - 0.25)) : 1;
      const spread = wide ? 1 : 1 + 0.22 * wobble(along, seed);
      const bump = wide ? 0 : 0.05 * wobble(along * 1.6, seed + 3);
      const shift = wide ? 0 : 0.12 * wobble(along * 0.7, seed + 9);
      for (const [side, up, u] of section) {
        const isBank = wide && Math.abs(side) > WIDE_METERS / 2 + 0.1;
        const meters = side * spread + shift;
        const x = pts[k].x + nx * meters / m;
        const y = pts[k].y + ny * meters / m;
        const lift = isBank ? 0.04 + (up - 0.04) * bank : up + bump * (1 - Math.abs(side) / NARROW_METERS);
        part.positions.push(x * m, heightAt(x, y) + lift, y * m);
        part.uvs.push(u, along / (wide ? 6 : 3));
      }
      if (k > 0) {
        const n = section.length;
        const row = first + (k - 1) * n;
        for (let j = 0; j < n - 1; j++) {
          const p = row + j;
          part.index.push(p, p + n, p + 1, p + 1, p + n, p + n + 1);
        }
      }
    }
  });
  const group = new THREE.Group();
  for (const [kind, part] of Object.entries(parts)) {
    if (part.index.length === 0) continue;
    const geometry = keep(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(part.positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(part.uvs, 2));
    geometry.setIndex(part.index);
    geometry.computeVertexNormals();
    const material = keep(new THREE.MeshLambertMaterial({ map: keep(kind === 'wide' ? wideTexture() : narrowTexture()),
      // Where trails meet, the wide one is drawn over the narrow one.
      polygonOffset: true, polygonOffsetFactor: kind === 'wide' ? -3 : -2, polygonOffsetUnits: kind === 'wide' ? -3 : -2,
      side: THREE.DoubleSide }));
    group.add(new THREE.Mesh(geometry, material));
  }
  return group;
}

/**
 * A trail's line, smoothed: the network's points go from pixel to pixel, in steps; each point (but the ends, where
 * trails meet) is the average of those round it, so the band's sides are even.
 */
function smoothLine(points) {
  const reach = 3;
  const n = points.length;
  return points.map((p, k) => {
    if (k === 0 || k === n - 1) return p;
    const r = Math.min(reach, k, n - 1 - k);
    let x = 0;
    let y = 0;
    for (let j = k - r; j <= k + r; j++) { x += points[j].x; y += points[j].y; }
    return { x: x / (2 * r + 1), y: y / (2 * r + 1) };
  });
}

/** A tree's shape, 1 m high, with colours: a spruce (cones down to the snow) or a pine (a crown up high). */
function treeGeometry(kind, keep) {
  const parts = [];
  const colored = (geometry, color) => {
    const n = geometry.attributes.position.count;
    const colors = new Float32Array(n * 3);
    const positions = geometry.attributes.position.array;
    for (let i = 0; i < n; i++) {
      // Snow on the upper side: lighter towards the top of each part.
      const c = color(positions[i * 3 + 1]);
      colors.set(c, i * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(geometry.index ? geometry.toNonIndexed() : geometry);
  };
  const trunk = (top, radius) => {
    const t = new THREE.CylinderGeometry(radius * 0.7, radius, top, 5, 1, true);
    t.translate(0, top / 2, 0);
    colored(t, () => [0.33, 0.24, 0.18]);
  };
  if (kind === 'pine') {
    trunk(0.8, 0.025);
    // Slender, as the pines on the heaths round Arvidsjaur: a long bare trunk and a narrow crown.
    const layers = [[0.58, 0.11, 0.18], [0.7, 0.095, 0.16], [0.82, 0.065, 0.15]];
    for (const [y, r, h] of layers) {
      const crown = new THREE.ConeGeometry(r, h, 6, 1);
      crown.translate(0, y + h / 2, 0);
      colored(crown, (py) => (py > y + h * 0.35 ? [0.86, 0.89, 0.92] : [0.13, 0.25, 0.16]));
    }
  } else {
    trunk(0.25, 0.03);
    const layers = [[0.1, 0.24, 0.38], [0.36, 0.18, 0.32], [0.6, 0.12, 0.26], [0.8, 0.06, 0.2]];
    for (const [y, r, h] of layers) {
      const cone = new THREE.ConeGeometry(r, h, 7, 1);
      cone.translate(0, y + h / 2, 0);
      colored(cone, (py) => (py > y + h * 0.45 ? [0.88, 0.91, 0.94] : [0.1, 0.2, 0.13]));
    }
  }
  const merged = mergeGeometries(parts);
  merged.computeVertexNormals();
  return keep(merged);
}

function mergeGeometries(list) {
  let count = 0;
  for (const g of list) count += g.attributes.position.count;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  let offset = 0;
  for (const g of list) {
    positions.set(g.attributes.position.array, offset * 3);
    colors.set(g.attributes.color.array, offset * 3);
    offset += g.attributes.position.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

/**
 * The trees: spaced as dense as the map's ground says (profile.spacing, meters between trees), never on trails,
 * lakes, open land or roads, in squares (CHUNK_METERS) so those out of sight are skipped.
 */
function forest(course, ground, heightAt, m, width, height, profile, keep) {
  const room = (TREE_TRAIL_ROOM + WIDE_METERS / 2) / m;
  const nearTrail = new Uint8Array(width * height);
  const t = course.trailTypes;
  const r = Math.ceil(room);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = t[y * width + x];
      if (v !== 1 && v !== 2 && v !== 4) continue;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && dx * dx + dy * dy <= room * room) nearTrail[ny * width + nx] = 1;
        }
      }
    }
  }
  // The controls, the start and the finish stay in the open.
  const marks = [course.layout.start, course.layout.finish, ...course.layout.controls];
  const clearAround = 4 / m;

  let seed = 12345;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const kinds = Object.keys(profile.trees);
  const byChunk = new Map();
  // A fine grid of possible places; each is used with the chance its ground's density gives.
  const cell = 2 / m;
  const thin = Math.max(1, (width * height * m * m) / FULL_FOREST_AREA);
  for (let gy = 0; gy < height; gy += cell) {
    for (let gx = 0; gx < width; gx += cell) {
      const x = gx + random() * cell;
      const y = gy + random() * cell;
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      if (ix >= width || iy >= height) continue;
      const i = iy * width + ix;
      const spacing = profile.spacing[ground[i]];
      if (!spacing || nearTrail[i] || t[i] === 3) continue;
      if (random() > (2 * 2) / (spacing * spacing * thin)) continue;
      if (marks.some((p) => Math.hypot(p.x - x, p.y - y) < clearAround)) continue;
      // The kind of tree: by the profile's shares.
      let pick = random();
      let kind = kinds[0];
      for (const k of kinds) { pick -= profile.trees[k]; if (pick <= 0) { kind = k; break; } }
      const key = `${Math.floor(x * m / CHUNK_METERS)},${Math.floor(y * m / CHUNK_METERS)},${kind}`;
      if (!byChunk.has(key)) byChunk.set(key, []);
      const size = profile.treeHeight[0] + random() * (profile.treeHeight[1] - profile.treeHeight[0]);
      byChunk.get(key).push([x * m, heightAt(x, y) - 0.2, y * m, size, random() * Math.PI * 2]);
    }
  }
  const group = new THREE.Group();
  const material = keep(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const shapes = {};
  for (const k of kinds) shapes[k] = treeGeometry(k, keep);
  const matrix = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const [key, trees] of byChunk) {
    const kind = key.split(',')[2];
    const mesh = new THREE.InstancedMesh(shapes[kind], material, trees.length);
    trees.forEach(([x, y, z, size, turn], i) => {
      q.setFromAxisAngle(up, turn);
      matrix.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(size * 0.9, size, size * 0.9));
      mesh.setMatrixAt(i, matrix);
    });
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

/** A text on a banner, as a texture. */
function bannerTexture(text, keep) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const g = canvas.getContext('2d');
  g.fillStyle = '#d4202a';
  g.fillRect(0, 0, 512, 96);
  g.fillStyle = '#fff';
  g.font = 'bold 64px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 50);
  const texture = keep(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** The controls (the orange and white flag on a stand), and an arch at the start and the finish. */
function courseMarks(course, heightAt, m, keep) {
  const group = new THREE.Group();
  const { start, finish, controls } = course.layout;
  // The flag: three squares in a triangle, each half white and half orange (drawn as a texture).
  const flagCanvas = document.createElement('canvas');
  flagCanvas.width = 64;
  flagCanvas.height = 64;
  const fg = flagCanvas.getContext('2d');
  fg.fillStyle = '#fff';
  fg.fillRect(0, 0, 64, 64);
  fg.fillStyle = '#f26a1b';
  fg.beginPath();
  fg.moveTo(64, 0);
  fg.lineTo(64, 64);
  fg.lineTo(0, 64);
  fg.closePath();
  fg.fill();
  const flagTexture = keep(new THREE.CanvasTexture(flagCanvas));
  flagTexture.colorSpace = THREE.SRGBColorSpace;
  const flagMaterial = keep(new THREE.MeshLambertMaterial({ map: flagTexture, side: THREE.DoubleSide }));
  const poleMaterial = keep(new THREE.MeshLambertMaterial({ color: 0x777777 }));
  const flagGeometry = keep(new THREE.PlaneGeometry(0.45, 0.45));
  const poleGeometry = keep(new THREE.CylinderGeometry(0.02, 0.02, 1.3, 6));
  for (const p of controls) {
    const stand = new THREE.Group();
    const pole = new THREE.Mesh(poleGeometry, poleMaterial);
    pole.position.y = 0.65;
    stand.add(pole);
    for (let k = 0; k < 3; k++) {
      const flag = new THREE.Mesh(flagGeometry, flagMaterial);
      const angle = (k / 3) * Math.PI * 2;
      flag.position.set(Math.sin(angle) * 0.13, 1.0, Math.cos(angle) * 0.13);
      flag.rotation.y = angle;
      stand.add(flag);
    }
    stand.position.set(p.x * m, heightAt(p.x, p.y), p.y * m);
    group.add(stand);
  }
  // Arches: two posts and a banner, across the way from the start to the first control (and into the finish).
  const arch = (p, toward, text) => {
    const a = new THREE.Group();
    const post = keep(new THREE.CylinderGeometry(0.08, 0.08, 3.6, 8));
    const postMaterial = keep(new THREE.MeshLambertMaterial({ color: 0x333333 }));
    for (const side of [-1, 1]) {
      const pp = new THREE.Mesh(post, postMaterial);
      pp.position.set(side * 3, 1.8, 0);
      a.add(pp);
    }
    // Two sides, each with the text the right way round.
    const bannerGeometry = keep(new THREE.PlaneGeometry(6, 1.1));
    const bannerMaterial = keep(new THREE.MeshBasicMaterial({ map: bannerTexture(text, keep) }));
    for (const turn of [0, Math.PI]) {
      const banner = new THREE.Mesh(bannerGeometry, bannerMaterial);
      banner.position.set(0, 3.1, 0);
      banner.rotation.y = turn;
      a.add(banner);
    }
    a.position.set(p.x * m, heightAt(p.x, p.y), p.y * m);
    if (toward) a.rotation.y = -Math.atan2(toward.x - p.x, p.y - toward.y);
    group.add(a);
  };
  arch(start, controls[0] ?? finish, 'START');
  arch(finish, controls[controls.length - 1] ?? start, 'MÅL');
  return group;
}
