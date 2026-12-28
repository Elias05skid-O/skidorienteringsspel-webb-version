// The 3D world of a course, built from what the game already knows about it: the ground from the heights, the
// trails from the trail network, the forest, the open land and the lakes from the map's colours, and the
// controls, the start and the finish from the course. A place's look (the kind of trees, how dense) comes from
// its profile (places.js). Map pixel (x, y) is world (x · m, height, y · m), m the meters per pixel: north is -z.
import * as THREE from '../vendor/three.min.js';
import { isWater } from '../water.js';
import { isBlack, readBlackPrint } from './mapFeatures.js';

/** The heights are shown this many times as steep as they are, so a slope of 8 % looks like one. */
const VERTICAL = 1.7;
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
/** No trees this near (m) a power line. */
const POWER_LINE_CLEARING = 7;
/** Marks a straight line, `half` pixels to each side, with `value`. */
function paintLine(mask, width, height, line, half, value) {
  const length = Math.hypot(line.x2 - line.x1, line.y2 - line.y1);
  const r = Math.ceil(half);
  for (let s = 0; s <= length; s += 0.5) {
    const cx = line.x1 + (line.x2 - line.x1) * s / length;
    const cy = line.y1 + (line.y2 - line.y1) * s / length;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > half * half) continue;
        const x = Math.round(cx + dx);
        const y = Math.round(cy + dy);
        if (x >= 0 && y >= 0 && x < width && y < height) mask[y * width + x] = value;
      }
    }
  }
}

/** What the map shows at a pixel, for the ground and the trees. */
const Ground = { FOREST: 0, OPEN: 1, ROUGH_OPEN: 2, SLOW: 3, WALK: 4, FIGHT: 5, MARSH: 6, WATER: 7, PAVED: 8,
  BUILDING: 9, LINE: 10, YARD: 11, GRAVEL: 12 };

/**
 * The small things on the ground (meters between them, by Ground; none where left out): young trees (the
 * undergrowth of dense forest, and on clear-cuts and open land), stumps (clear-cuts) and tufts of grass, sedge
 * and heather through the snow (open land and marshes).
 */
const UNDERGROWTH = {
  [Ground.FOREST]: { young: 20 },
  [Ground.OPEN]: { young: 15, stump: 11, tuft: 6 },
  [Ground.ROUGH_OPEN]: { young: 9, stump: 16, tuft: 6 },
  [Ground.SLOW]: { young: 12 },
  [Ground.WALK]: { young: 7 },
  [Ground.FIGHT]: { young: 4.5 },
  [Ground.MARSH]: { tuft: 2.2, young: 16 },
  [Ground.YARD]: { young: 30 },
};

/**
 * What a map colour is, by the orienteering map standards (ISOM / ISSkiOM): white forest, yellow open land (full
 * yellow open, light yellow rough open with scattered trees), green slow to fight, blue water and marsh, brown
 * paved areas and roads, olive green private land (gardens round houses), black buildings and lines.
 */
function classify(r, g, b) {
  if (r > 236 && g > 236 && b > 236) return Ground.FOREST;
  if (isWater(r, g, b)) return g - r > 100 && r < 150 ? Ground.WATER : Ground.MARSH;
  if (isBlack(r, g, b)) return Ground.BUILDING;
  // Olive green: private land, gardens.
  if (b < 90 && r > 90 && g > r && g - r < 60 && g < 200) return Ground.YARD;
  // Brown fill: a paved area, or a road between its black edges.
  if (r > 200 && r - g > 45 && g - b < 40 && b > 100 && g > 120) return Ground.PAVED;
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
  // The black print: buildings stay, roads drawn in black are paved, other black lines are the ground round them.
  const print = readBlackPrint(rgba, width, height, m);
  for (let i = 0; i < ground.length; i++) if (ground[i] === Ground.BUILDING && !print.building[i]) ground[i] = Ground.LINE;
  fillLines(ground, width, height);
  // A solid black line is a road: a gravel road with some snow on it (going on it is as off the trails).
  for (const road of print.roads) paintLine(ground, width, height, road, road.half + 1, Ground.GRAVEL);
  for (let i = 0; i < ground.length; i++) if (print.road[i]) ground[i] = Ground.GRAVEL;
  // Under power lines the forest is cleared.
  const cleared = new Uint8Array(width * height);
  for (const line of print.powerLines) paintLine(cleared, width, height, line, POWER_LINE_CLEARING / m, 1);
  const lakes = findLakes(ground, width, height);
  marshes(ground, lakes, width, height);

  const heights = groundHeights(course, lakes, width, height);
  const heightAt = (x, y) => heights.at(x, y);
  const group = new THREE.Group();
  const disposables = [];
  const keep = (thing) => { disposables.push(thing); return thing; };

  // The ground: snow, with the map's open land, lakes and roads a little different.
  const groundTexture = keep(groundImage(ground, lakes, course.trailTypes, width, height, profile));
  const groundMesh = groundMeshFrom(heights, width, height, m, keep);
  groundMesh.material = keep(new THREE.MeshLambertMaterial({ map: groundTexture }));
  // The big meshes (the ground, the trails, the groomed areas, the houses) are cut in squares, so that only the
  // squares in front of the skier and near enough are drawn, not the whole map behind and far away.
  group.add(chunked(groundMesh, keep));

  group.add(chunkedAll(groomedAreas(course, heightAt, m, width, height, keep), keep));
  const bumps = trailBumps(course, m);
  group.add(chunkedAll(trailMeshes(course, heightAt, m, keep, bumps), keep));
  group.add(forest(course, ground, cleared, heightAt, m, width, height, profile, keep));
  group.add(chunkedAll(houses(print.buildings, heightAt, m, width, keep), keep));
  group.add(powerLines(print.powerLines, heightAt, m, keep));
  group.add(courseMarks(course, heightAt, m, keep));

  return {
    group,
    heightAt,
    /** The bump of the trail under a place on the map (m) and how rough the trail is there (see trailBumps). */
    bumpAt: bumps.at,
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

/**
 * Marshes: blue that is not a lake (the map's thin blue stripes) is marsh, and so is the white between the stripes,
 * where the marsh's stripes are all round.
 */
function marshes(ground, lakes, width, height) {
  for (let i = 0; i < ground.length; i++) if (ground[i] === Ground.WATER && lakes.label[i] < 0) ground[i] = Ground.MARSH;
  // How much marsh there is in each 9 × 9 square round a pixel (summed-area table).
  const sums = new Int32Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += ground[y * width + x] === Ground.MARSH ? 1 : 0;
      sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1] + row;
    }
  }
  const R = 4;
  const turn = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (ground[i] !== Ground.FOREST) continue;
      const x0 = Math.max(0, x - R); const x1 = Math.min(width, x + R + 1);
      const y0 = Math.max(0, y - R); const y1 = Math.min(height, y + R + 1);
      const marsh = sums[y1 * (width + 1) + x1] - sums[y0 * (width + 1) + x1] - sums[y1 * (width + 1) + x0] + sums[y0 * (width + 1) + x0];
      if (marsh > (x1 - x0) * (y1 - y0) * 0.22) turn.push(i);
    }
  }
  for (const i of turn) ground[i] = Ground.MARSH;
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
    return (Number.isNaN(v) ? fallback : v) * VERTICAL;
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

/** The size of the squares the big meshes are cut in (m): small enough that most are out of sight. */
const DRAW_CHUNK_METERS = 80;

/**
 * A mesh cut in squares (DRAW_CHUNK_METERS) by where its triangles are: a group of meshes sharing the
 * vertices, each with its own triangles and its own bounds, so the renderer leaves out those behind the camera
 * or beyond its far end.
 */
function chunked(mesh, keep) {
  const g = mesh.geometry;
  const pos = g.attributes.position;
  if (!pos || pos.count === 0) return mesh;
  const index = g.index ? g.index.array : null;
  const triangles = index ? index.length / 3 : pos.count / 3;
  const buckets = new Map();
  for (let t = 0; t < triangles; t++) {
    const a = index ? index[t * 3] : t * 3;
    const b = index ? index[t * 3 + 1] : t * 3 + 1;
    const c = index ? index[t * 3 + 2] : t * 3 + 2;
    const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
    const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    const key = `${Math.floor(cx / DRAW_CHUNK_METERS)},${Math.floor(cz / DRAW_CHUNK_METERS)}`;
    let list = buckets.get(key);
    if (!list) buckets.set(key, list = []);
    list.push(a, b, c);
  }
  if (buckets.size <= 1) return mesh;
  const group = new THREE.Group();
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const list of buckets.values()) {
    const part = keep(new THREE.BufferGeometry());
    for (const name of Object.keys(g.attributes)) part.setAttribute(name, g.attributes[name]);
    part.setIndex(new THREE.BufferAttribute(new Uint32Array(list), 1));
    box.makeEmpty();
    for (const i of list) box.expandByPoint(v.fromBufferAttribute(pos, i));
    part.boundingBox = box.clone();
    part.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const piece = new THREE.Mesh(part, mesh.material);
    piece.renderOrder = mesh.renderOrder;
    group.add(piece);
  }
  return group;
}

/** Every plain mesh in a group cut in squares (see chunked). */
function chunkedAll(group, keep) {
  for (const child of [...group.children]) {
    if (!child.isMesh || child.isInstancedMesh) continue;
    const parts = chunked(child, keep);
    if (parts === child) continue;
    group.remove(child);
    group.add(parts);
  }
  return group;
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
      else if (ground[i] === Ground.YARD) c = snow.yard;
      else if (ground[i] === Ground.MARSH) {
        // A marsh: flat, a little blue-grey, in long thin stripes as on the map.
        c = snow.marsh;
        if ((y >> 1) % 5 === 0) c = snow.marshStripe;
      }
      else if (ground[i] === Ground.PAVED || ground[i] === Ground.BUILDING) c = snow.road;
      else if (ground[i] === Ground.GRAVEL) {
        // Gravel through thin, packed snow: brown-grey, flecked with white, two wheel tracks a little darker.
        c = random() < 0.35 ? snow.forest : snow.gravel;
      }
      const t = trailTypes[i];
      let n = (random() - 0.5) * 10;
      if (t === 3 || t === 4) {
        // The green grid on the map: a large groomed bed of snow, packed, with the groomer's long faint stripes.
        c = snow.groomed;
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
 * Corduroy, as a groomer leaves it: fine ridges along the way it went (v), some 3 cm apart, a little uneven, drawn
 * on a canvas from x0 to x1 (pixels across) with `ridges` ridges.
 */
function drawCorduroy(g, x0, x1, height, ridges, contrast = 14) {
  const width = x1 - x0;
  const period = width / ridges;
  for (let x = x0; x < x1; x++) {
    const phase = ((x - x0) % period) / period;
    // A ridge: light on the side the sun is, a shadow in the groove.
    const light = Math.cos(phase * Math.PI * 2);
    const shade = Math.round(228 + light * contrast);
    g.fillStyle = `rgb(${shade - 6}, ${shade}, ${Math.min(255, shade + 10)})`;
    g.fillRect(x, 0, 1, height);
  }
  // Here and there the ridges are a little broken, and the snow a little uneven.
  for (let k = 0; k < width * height / 900; k++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '255, 255, 255' : '190, 200, 215'}, ${0.1 + Math.random() * 0.15})`;
    g.fillRect(x0 + Math.random() * width, Math.random() * height, 2 + Math.random() * 6, 3 + Math.random() * 20);
  }
}

/**
 * A wide trail's look, u across and v along: groomed corduroy across the trail, as a real ski trail, and loose
 * white snow on the banks at the sides (u < 0.16 and u > 0.84).
 */
function wideTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const g = canvas.getContext('2d');
  g.fillStyle = '#f3f6f9';
  g.fillRect(0, 0, 1024, 512);
  // The trail (u 0.2 to 0.8, the 5 m between the banks): some 150 ridges, about 3 cm apart.
  drawCorduroy(g, 205, 819, 512, 150);
  // The banks: white, loose snow, going over softly into the groomed snow.
  const bank = g.createLinearGradient(0, 0, 1024, 0);
  bank.addColorStop(0, '#fbfcfe');
  bank.addColorStop(0.15, '#f6f8fb');
  bank.addColorStop(0.205, 'rgba(240, 244, 248, 0)');
  bank.addColorStop(0.795, 'rgba(240, 244, 248, 0)');
  bank.addColorStop(0.85, '#f6f8fb');
  bank.addColorStop(1, '#fbfcfe');
  g.fillStyle = bank;
  g.fillRect(0, 0, 1024, 512);
  return repeatingTexture(canvas);
}

/** Groomed corduroy for the green grid's large groomed areas: 4 m across (one groomer's width), 2 m along. */
function groomedTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const g = canvas.getContext('2d');
  drawCorduroy(g, 0, 512, 256, 128, 22);
  // The seam between two passes of the groomer.
  g.fillStyle = 'rgba(196, 206, 220, 0.9)';
  g.fillRect(0, 0, 4, 256);
  // A classic track set in the middle of each pass (the texture is 4 m wide: 128 px a meter), two grooves 17 cm
  // out from the middle, so the area is seen as trails from afar too.
  for (const middle of [256 - 22, 256 + 22]) {
    const groove = g.createLinearGradient(middle - 6, 0, middle + 6, 0);
    groove.addColorStop(0, 'rgba(150, 165, 185, 0)');
    groove.addColorStop(0.3, 'rgba(150, 165, 185, 0.75)');
    groove.addColorStop(0.7, 'rgba(185, 198, 214, 0.75)');
    groove.addColorStop(1, 'rgba(185, 198, 214, 0)');
    g.fillStyle = groove;
    g.fillRect(middle - 6, 0, 12, 256);
  }
  const texture = repeatingTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

/**
 * The green grid on the map: large groomed areas (at a stadium, a finish), corduroy all over them. Each area is
 * groomed along its longest way.
 */
function groomedAreas(course, heightAt, m, width, height, keep) {
  const group = new THREE.Group();
  const types = course.trailTypes;
  const step = 1.5 / m;
  const columns = Math.floor(width / step);
  const rows = Math.floor(height / step);
  const cellOf = (c, r) => {
    const x = Math.min(width - 1, Math.floor((c + 0.5) * step));
    const y = Math.min(height - 1, Math.floor((r + 0.5) * step));
    const t = types[y * width + x];
    return t === 3 || t === 4;
  };
  const groomed = new Uint8Array(columns * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) groomed[r * columns + c] = cellOf(c, r) ? 1 : 0;
  // The areas, one by one.
  const label = new Int32Array(columns * rows).fill(-1);
  const positions = [];
  const uvs = [];
  for (let s = 0; s < groomed.length; s++) {
    if (!groomed[s] || label[s] >= 0) continue;
    const cells = [];
    const stack = [s];
    label[s] = s;
    while (stack.length) {
      const i = stack.pop();
      cells.push(i);
      const c = i % columns;
      for (const k of [c > 0 ? i - 1 : -1, c < columns - 1 ? i + 1 : -1, i - columns, i + columns]) {
        if (k >= 0 && k < groomed.length && groomed[k] && label[k] < 0) { label[k] = s; stack.push(k); }
      }
    }
    if (cells.length < 6) continue;
    // The area's longest way, from how its cells spread.
    let sx = 0; let sy = 0;
    for (const i of cells) { sx += i % columns; sy += Math.floor(i / columns); }
    const cx = sx / cells.length; const cy = sy / cells.length;
    let xx = 0; let yy = 0; let xy = 0;
    for (const i of cells) {
      const dx = (i % columns) - cx; const dy = Math.floor(i / columns) - cy;
      xx += dx * dx; yy += dy * dy; xy += dx * dy;
    }
    const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
    const ux = Math.cos(angle); const uy = Math.sin(angle);
    for (const i of cells) {
      const c = i % columns;
      const r = (i - c) / columns;
      const corner = (cc, rr) => {
        const x = cc * step;
        const y = rr * step;
        const X = x * m;
        const Z = y * m;
        positions.push(X, heightAt(x, y) + 0.03, Z);
        // u across the grooming (4 m a texture), v along it (2 m).
        uvs.push((-X * uy + Z * ux) / 4, (X * ux + Z * uy) / 2);
      };
      corner(c, r); corner(c, r + 1); corner(c + 1, r);
      corner(c + 1, r); corner(c, r + 1); corner(c + 1, r + 1);
    }
  }
  if (positions.length === 0) return group;
  const geometry = keep(new THREE.BufferGeometry());
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  const material = keep(new THREE.MeshLambertMaterial({ map: keep(groomedTexture()), polygonOffset: true,
    polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  group.add(new THREE.Mesh(geometry, material));
  return group;
}

/** A narrow trail's look: soft, trodden snow, the snowmobile's and the skis' marks uneven in it. */
function narrowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 512;
  const g = canvas.getContext('2d');
  g.fillStyle = '#e9eef4';
  g.fillRect(0, 0, 128, 512);
  // Groomed too, as every trail: corduroy across it, softer and a little uneven over it.
  drawCorduroy(g, 14, 114, 512, 24);
  for (let k = 0; k < 260; k++) {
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

/** A snowmobile track's look: packed by the machine's belt, its ribs across, rough and uneven over it. */
function scooterTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 512;
  const g = canvas.getContext('2d');
  g.fillStyle = '#e6ebf2';
  g.fillRect(0, 0, 128, 512);
  drawCorduroy(g, 12, 116, 512, 22, 10);
  // The belt's ribs across the track, every few centimetres, broken and uneven.
  for (let y = 0; y < 512; y += 6) {
    g.fillStyle = `rgba(185, 196, 212, ${0.25 + Math.random() * 0.2})`;
    g.fillRect(16 + Math.random() * 6, y, 96 - Math.random() * 12, 2);
  }
  for (let k = 0; k < 220; k++) {
    const shade = 200 + Math.random() * 50;
    g.fillStyle = `rgba(${shade - 8}, ${shade}, ${shade + 12}, ${0.2 + Math.random() * 0.25})`;
    g.beginPath();
    g.ellipse(16 + Math.random() * 96, Math.random() * 512, 3 + Math.random() * 8, 2 + Math.random() * 6, 0, 0, Math.PI * 2);
    g.fill();
  }
  const edge = g.createLinearGradient(0, 0, 128, 0);
  edge.addColorStop(0, '#f8fafc');
  edge.addColorStop(0.14, 'rgba(248, 250, 252, 0)');
  edge.addColorStop(0.86, 'rgba(248, 250, 252, 0)');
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
/** A snowmobile track: about as wide as the machine, soft at the edges. */
const SCOOTER_METERS = 2.4;
const SCOOTER_SECTION = [
  [-SCOOTER_METERS / 2 - 0.4, 0.02, 0], [-SCOOTER_METERS / 2, 0.14, 0.14], [-SCOOTER_METERS / 4, 0.05, 0.32],
  [0, 0.06, 0.5], [SCOOTER_METERS / 4, 0.05, 0.68], [SCOOTER_METERS / 2, 0.14, 0.86], [SCOOTER_METERS / 2 + 0.4, 0.02, 1],
];

/** A smooth, uneven wobble along a trail: from -1 to 1, changing over a few meters. */
function wobble(along, seed) {
  return (Math.sin(along * 0.9 + seed) * 0.5 + Math.sin(along * 2.3 + seed * 1.7) * 0.3
    + Math.sin(along * 5.1 + seed * 2.9) * 0.2);
}

/** The trails: along the trail network's edges, wide or narrow as the map has them, each with its cross-section. */
function trailMeshes(course, heightAt, m, keep, bumps) {
  const part = () => ({ positions: [], uvs: [], index: [] });
  const parts = { wide: part(), narrow: part(), scooter: part() };
  course.graph.edges.forEach((edge, number) => {
    if (edge.points.length < 2) return;
    const kind = bumps.kinds[number];
    const wide = kind === 'wide';
    const scooter = kind === 'scooter';
    const out = parts[kind];
    const section = wide ? WIDE_SECTION : scooter ? SCOOTER_SECTION : NARROW_SECTION;
    // The smoothed line, each point with its distance along the trail (as the network measures it, so the bumps
    // are where bumpAt says); a bumpy trail with a point every BUMP_STEP meters, so the bumps show.
    const smooth = smoothLine(edge.points);
    const pts = [];
    const step = wide ? Infinity : BUMP_STEP;
    for (let k = 0; k < smooth.length; k++) {
      const along = edge.distances[k] * m;
      if (k > 0) {
        const prev = smooth[k - 1];
        const before = edge.distances[k - 1] * m;
        const n = Math.min(8, Math.floor((along - before) / step));
        for (let j = 1; j < n; j++) {
          const f = j / n;
          pts.push({ x: prev.x + (smooth[k].x - prev.x) * f, y: prev.y + (smooth[k].y - prev.y) * f, along: before + (along - before) * f });
        }
      }
      pts.push({ x: smooth[k].x, y: smooth[k].y, along });
    }
    const first = out.positions.length / 3;
    const total = pts[pts.length - 1].along;
    const seed = number * 7.13;
    for (let k = 0; k < pts.length; k++) {
      const a = pts[Math.max(0, k - 1)];
      const b = pts[Math.min(pts.length - 1, k + 1)];
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / length;
      const ny = (b.x - a.x) / length;
      const along = pts[k].along;
      const fromEnd = Math.min(along, total - along);
      // Wide: smooth and even, the banks shrinking near the ends. Narrow: a little wider and narrower, and
      // bumpy. A snowmobile track: bumpier, the bumps not the same on both sides, so one rocks.
      const bank = wide ? Math.max(0, Math.min(1, fromEnd / BANK_FADE_METERS - 0.25)) : 1;
      const spread = wide ? 1 : 1 + 0.12 * wobble(along, seed);
      for (const [side, up, u] of section) {
        const isBank = wide && Math.abs(side) > WIDE_METERS / 2 + 0.1;
        const meters = side * spread;
        const x = pts[k].x + nx * meters / m;
        const y = pts[k].y + ny * meters / m;
        let lift = up;
        if (isBank) lift = 0.04 + (up - 0.04) * bank;
        else if (!wide) lift = up + bumps.lift(number, along, side);
        out.positions.push(x * m, heightAt(x, y) + lift, y * m);
        out.uvs.push(u, along / (wide ? 6 : 3));
      }
      if (k > 0) {
        const n = section.length;
        const row = first + (k - 1) * n;
        for (let j = 0; j < n - 1; j++) {
          const p = row + j;
          out.index.push(p, p + n, p + 1, p + 1, p + n, p + n + 1);
        }
      }
    }
  });
  const group = new THREE.Group();
  const offsets = { wide: -3, scooter: -2.5, narrow: -2 };
  for (const [kind, out] of Object.entries(parts)) {
    if (out.index.length === 0) continue;
    const geometry = keep(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(out.positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(out.uvs, 2));
    geometry.setIndex(out.index);
    geometry.computeVertexNormals();
    const texture = kind === 'wide' ? wideTexture() : kind === 'scooter' ? scooterTexture() : narrowTexture();
    const material = keep(new THREE.MeshLambertMaterial({ map: keep(texture),
      // Where trails meet, the wider one is drawn over the narrower one.
      polygonOffset: true, polygonOffsetFactor: offsets[kind], polygonOffsetUnits: offsets[kind],
      side: THREE.DoubleSide }));
    group.add(new THREE.Mesh(geometry, material));
  }
  return group;
}

/** A bumpy trail has a point every this many meters along it, so its bumps show. */
const BUMP_STEP = 0.4;
/** How high the bumps are (m, up or down): a snowmobile track, a narrow trail. */
const SCOOTER_BUMPS = 0.2;
const NARROW_BUMPS = 0.12;

/**
 * The bumps of the soft trails, different each time the world is made: each trail gets its own waves (lengths,
 * phases, how high), a little different on its left and right side. lift(edge, along, side) is the bump (m) at a
 * place on a trail; at(x, y) the bump under a place on the map and how rough it is there (0 on a wide trail
 * or off the trails), so the skier goes up and down and rocks over the same bumps one sees.
 */
function trailBumps(course, m) {
  const edges = course.graph.edges;
  const kinds = edges.map((edge, number) => {
    let kind = course.trailKinds?.[number];
    if (!kind) {
      const mid = edge.points[Math.floor(edge.points.length / 2)];
      kind = course.trailAt(mid.x, mid.y).key === 'wide' ? 'wide' : 'narrow';
    }
    return kind;
  });
  // Long, rolling swells like waves on water, not stones: one wave across the whole track (a swell 3-6 m long
  // and a slower one 7-12 m), and a slow lean from side to side, so one rocks gently. Each trail its own.
  const waves = edges.map(() => {
    const r = () => Math.random();
    return {
      height: 0.75 + r() * 0.5,
      swell: [3 + r() * 3, r() * 7],
      slow: [7 + r() * 5, r() * 7],
      lean: [9 + r() * 6, r() * 7],
    };
  });
  const sine = ([length, phase], along) => Math.sin(along * Math.PI * 2 / length + phase);
  const halfOf = (kind) => (kind === 'scooter' ? SCOOTER_METERS : NARROW_METERS) / 2;
  const lift = (number, along, side) => {
    const kind = kinds[number];
    if (kind === 'wide') return 0;
    const w = waves[number];
    const half = halfOf(kind);
    const across = Math.max(-1, Math.min(1, side / half));
    // Full in the middle, down to nothing at the edges in a soft curve.
    const inner = Math.cos(across * Math.PI / 2) ** 2;
    const size = (kind === 'scooter' ? SCOOTER_BUMPS : NARROW_BUMPS) * w.height;
    const wave = sine(w.swell, along) * 0.65 + sine(w.slow, along) * 0.35 + sine(w.lean, along) * across * 0.35;
    // Only up from the track, so the troughs never sink under the snow beside it.
    return size * Math.min(1, inner * 1.6) * (wave + 1.05) * 0.55;
  };
  const none = { lift: 0, left: 0, right: 0, rough: 0 };
  const at = (x, y) => {
    const place = course.graph.nearest({ x, y });
    if (!place) return none;
    const kind = kinds[place.edge];
    if (kind === 'wide') return none;
    const edge = edges[place.edge];
    // Which side of the trail's line the place is on, in meters.
    const p = edge.pointAt(place.distance);
    const q = edge.pointAt(place.distance + 1);
    const cross = (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x);
    const offset = Math.sign(cross) * place.gap * m;
    if (Math.abs(offset) > halfOf(kind) + 0.3) return none;
    const along = place.distance * m;
    // Under the skier, and under each ski (35 cm out each way).
    return { lift: lift(place.edge, along, offset), left: lift(place.edge, along, offset - 0.35),
      right: lift(place.edge, along, offset + 0.35), rough: kind === 'scooter' ? 1 : 0.45 };
  };
  return { kinds, lift, at };
}

/**
 * A trail's line, smoothed: the network's points go from pixel to pixel, in steps; each point (but the ends, where
 * trails meet) is the average of those round it, so the band's sides are even.
 */
function smoothLine(points) {
  // Twice over a wider reach: the drawn lines go in steps of a pixel; the trails are smooth bends and straights.
  return smoothOnce(smoothOnce(points, 4), 4);
}

function smoothOnce(points, reach) {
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
function forest(course, ground, cleared, heightAt, m, width, height, profile, keep) {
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
      if (nearTrail[i] || t[i] === 3 || cleared[i]) continue;
      if (marks.some((p) => Math.hypot(p.x - x, p.y - y) < clearAround)) continue;
      // The small things: young trees, stumps, tufts.
      const small = UNDERGROWTH[ground[i]];
      if (small) {
        for (const thing of Object.keys(small)) {
          if (random() > (2 * 2) / (small[thing] * small[thing] * thin)) continue;
          const sx = x + (random() - 0.5) * cell;
          const sy = y + (random() - 0.5) * cell;
          let shape = thing;
          let size = 1;
          if (thing === 'young') {
            shape = random() < (profile.trees.spruce ?? 0.5) ? 'spruce' : 'pine';
            size = 0.8 + random() * 2.6;
          } else if (thing === 'tuft') {
            size = 0.25 + random() * 0.3;
          } else {
            size = 0.8 + random() * 0.5;
          }
          const key = `${Math.floor(sx * m / CHUNK_METERS)},${Math.floor(sy * m / CHUNK_METERS)},${shape}`;
          if (!byChunk.has(key)) byChunk.set(key, []);
          byChunk.get(key).push([sx * m, heightAt(sx, sy) - (thing === 'young' ? 0.15 : 0.05), sy * m, size,
            random() * Math.PI * 2]);
        }
      }
      if (!spacing) continue;
      if (random() > (2 * 2) / (spacing * spacing * thin)) continue;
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
  for (const k of new Set([...kinds, 'spruce', 'pine'])) shapes[k] = treeGeometry(k, keep);
  shapes.tuft = tuftGeometry(keep);
  shapes.stump = stumpGeometry(keep);
  const matrix = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const [key, trees] of byChunk) {
    const kind = key.split(',')[2];
    const mesh = new THREE.InstancedMesh(shapes[kind], material, trees.length);
    trees.forEach(([x, y, z, size, turn], i) => {
      q.setFromAxisAngle(up, turn);
      const flat = kind === 'tuft' || kind === 'stump' ? 1 : 0.9;
      matrix.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(size * flat, size, size * flat));
      mesh.setMatrixAt(i, matrix);
    });
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

/** A tuft of grass, sedge or heather through the snow, 1 m high: a few thin blades, straw yellow to brown. */
function tuftGeometry(keep) {
  const positions = [];
  const colors = [];
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * Math.PI + 0.3;
    const lean = 0.25;
    const tx = Math.cos(a + 1.2) * lean;
    const tz = Math.sin(a + 1.2) * lean;
    const w = 0.09;
    positions.push(-Math.cos(a) * w, 0, -Math.sin(a) * w, Math.cos(a) * w, 0, Math.sin(a) * w, tx, 1 - k * 0.08, tz);
    const base = [0.45, 0.38, 0.24];
    const tip = k % 2 ? [0.78, 0.7, 0.46] : [0.66, 0.55, 0.36];
    colors.push(...base, ...base, ...tip);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return keep(geometry);
}

/** A stump on a clear-cut, with snow on its top. */
function stumpGeometry(keep) {
  const side = new THREE.CylinderGeometry(0.2, 0.24, 0.4, 7, 1, true).toNonIndexed();
  side.translate(0, 0.2, 0);
  const top = new THREE.CircleGeometry(0.21, 7).toNonIndexed();
  top.rotateX(-Math.PI / 2);
  top.translate(0, 0.42, 0);
  const paint = (g, c) => {
    const n = g.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set(c, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  };
  const merged = mergeGeometries([paint(side, [0.36, 0.27, 0.2]), paint(top, [0.93, 0.95, 0.97])]);
  merged.computeVertexNormals();
  return keep(merged);
}

/**
 * The houses: black on the map. A plain rectangle not too large is a house with a pitched, snowy roof, painted
 * as Swedish houses are (falu red, yellow, white); other shapes are larger buildings with flat roofs, built up
 * from their pixels.
 */
function houses(buildings, heightAt, m, width, keep) {
  const positions = [];
  const colors = [];
  let seed = 4242;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const quad = (a, b, c, d, color) => {
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let k = 0; k < 6; k++) colors.push(...color);
  };
  const tri = (a, b, c, color) => {
    positions.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) colors.push(...color);
  };
  const snow = [0.93, 0.95, 0.98];
  const windowColor = [0.16, 0.2, 0.26];
  const paints = [[0.55, 0.12, 0.1], [0.55, 0.12, 0.1], [0.86, 0.73, 0.42], [0.9, 0.9, 0.87], [0.62, 0.66, 0.68]];
  for (const b of buildings) {
    if (b.rect && b.rect.length * b.rect.width * m * m < 450) {
      const r = b.rect;
      const ux = Math.cos(r.along);
      const uy = Math.sin(r.along);
      const L = r.length * m / 2;
      const Wd = r.width * m / 2;
      const cx = r.x * m;
      const cz = r.y * m;
      // Corners in world meters, along (u) and across (v) the house.
      const at = (a, c) => [cx + ux * a - uy * c, cz + uy * a + ux * c];
      const corners = [at(-L, -Wd), at(L, -Wd), at(L, Wd), at(-L, Wd)];
      let low = Infinity;
      let high = -Infinity;
      for (const [x, z] of corners) { const h = heightAt(x / m, z / m); low = Math.min(low, h); high = Math.max(high, h); }
      const storeys = L * Wd * 4 > 140 && random() < 0.5 ? 2 : 1;
      const eaves = high + 2.6 * storeys + 0.4;
      const base = low - 0.5;
      const ridge = eaves + Math.min(Wd * 0.75, 3.5);
      const paint = paints[Math.floor(random() * paints.length)];
      const P = (x, z, y) => [x, y, z];
      for (let k = 0; k < 4; k++) {
        const [x1, z1] = corners[k];
        const [x2, z2] = corners[(k + 1) % 4];
        quad(P(x1, z1, base), P(x2, z2, base), P(x2, z2, eaves), P(x1, z1, eaves), paint);
        // Windows: dark, a little out from the wall, every few meters.
        const wall = Math.hypot(x2 - x1, z2 - z1);
        const nx = (z2 - z1) / wall * -0.04;
        const nz = -(x2 - x1) / wall * -0.04;
        const count = Math.floor(wall / 3.2);
        for (let s = 0; s < storeys; s++) {
          const y0 = high + 0.9 + s * 2.6;
          for (let w = 0; w < count; w++) {
            const f0 = (w + 0.5) / count - 0.4 / wall;
            const f1 = (w + 0.5) / count + 0.4 / wall;
            const p = (f, y) => P(x1 + (x2 - x1) * f + nx, z1 + (z2 - z1) * f + nz, y);
            quad(p(f0, y0), p(f1, y0), p(f1, y0 + 1.1), p(f0, y0 + 1.1), windowColor);
          }
        }
      }
      // The roof: two snowy slopes along the house, a little out over the walls, and the gables.
      const over = 0.4;
      const [e1, e2, e3, e4] = [at(-L - over, -Wd - over), at(L + over, -Wd - over), at(L + over, Wd + over), at(-L - over, Wd + over)];
      const [r1, r2] = [at(-L - over, 0), at(L + over, 0)];
      const drop = over * (ridge - eaves) / Wd;
      quad(P(e1[0], e1[1], eaves - drop), P(e2[0], e2[1], eaves - drop), P(r2[0], r2[1], ridge), P(r1[0], r1[1], ridge), snow);
      quad(P(e3[0], e3[1], eaves - drop), P(e4[0], e4[1], eaves - drop), P(r1[0], r1[1], ridge), P(r2[0], r2[1], ridge), snow);
      const [g1, g2] = [at(-L, 0), at(L, 0)];
      tri(P(corners[0][0], corners[0][1], eaves), P(corners[3][0], corners[3][1], eaves), P(g1[0], g1[1], ridge), paint);
      tri(P(corners[1][0], corners[1][1], eaves), P(corners[2][0], corners[2][1], eaves), P(g2[0], g2[1], ridge), paint);
    } else {
      // A larger building: its pixels raised, with a flat snowy roof.
      const set = new Set(b.pixels);
      let low = Infinity;
      for (const i of b.pixels) low = Math.min(low, heightAt(i % width, Math.floor(i / width)));
      const top = low + 7 + random() * 4;
      const paint = random() < 0.5 ? [0.72, 0.7, 0.66] : [0.6, 0.5, 0.42];
      const base = low - 0.5;
      for (const i of b.pixels) {
        const px = i % width;
        const py = (i - px) / width;
        const x0 = px * m;
        const z0 = py * m;
        const x1 = x0 + m;
        const z1 = z0 + m;
        quad([x0, top, z0], [x1, top, z0], [x1, top, z1], [x0, top, z1], snow);
        const side = (a, c) => {
          // Storeys of 3 m: wall, a row of windows, wall.
          const cuts = [base];
          for (let y = low; y < top - 1; y += 3) cuts.push(y + 1.1, y + 2.1);
          cuts.push(top);
          for (let k = 0; k + 1 < cuts.length; k++) {
            const y0 = cuts[k];
            const y1 = Math.min(top, cuts[k + 1]);
            if (y1 <= y0) continue;
            quad([a[0], y0, a[1]], [c[0], y0, c[1]], [c[0], y1, c[1]], [a[0], y1, a[1]], k % 2 === 1 ? windowColor : paint);
          }
        };
        if (!set.has(i - width)) side([x0, z0], [x1, z0]);
        if (!set.has(i + width)) side([x1, z1], [x0, z1]);
        if (px === 0 || !set.has(i - 1)) side([x0, z1], [x0, z0]);
        if (px === width - 1 || !set.has(i + 1)) side([x1, z0], [x1, z1]);
      }
    }
  }
  const group = new THREE.Group();
  if (positions.length === 0) return group;
  const geometry = keep(new THREE.BufferGeometry());
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  group.add(new THREE.Mesh(geometry, keep(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }))));
  return group;
}

/** The power lines: wooden poles with a cross-arm at the map's ticks, and three wires sagging between them. */
function powerLines(lines, heightAt, m, keep) {
  const group = new THREE.Group();
  if (lines.length === 0) return group;
  const poles = [];
  const wires = [];
  const POLE = 10;
  for (const line of lines) {
    const dx = line.x2 - line.x1;
    const dy = line.y2 - line.y1;
    const length = Math.hypot(dx, dy);
    const ax = -dy / length;
    const ay = dx / length;
    const tops = [];
    for (const t of line.pylons) {
      const x = line.x1 + dx * t;
      const y = line.y1 + dy * t;
      const g = heightAt(x, y);
      const pole = new THREE.CylinderGeometry(0.13, 0.17, POLE, 6).toNonIndexed();
      pole.translate(x * m, g + POLE / 2 - 0.3, y * m);
      const arm = new THREE.BoxGeometry(3.4, 0.16, 0.16).toNonIndexed();
      arm.rotateY(-Math.atan2(ay, ax));
      arm.translate(x * m, g + POLE - 0.8, y * m);
      poles.push(pole, arm);
      tops.push([-1.5, 0, 1.5].map((s) => [x * m + ax * s, g + POLE - 0.7, y * m + ay * s]));
    }
    for (let k = 1; k < tops.length; k++) {
      for (let w = 0; w < 3; w++) {
        const a = tops[k - 1][w];
        const b = tops[k][w];
        const sag = Math.hypot(b[0] - a[0], b[2] - a[2]) * 0.025;
        const steps = 10;
        for (let s = 0; s < steps; s++) {
          for (const f of [s / steps, (s + 1) / steps]) {
            wires.push(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f - sag * 4 * f * (1 - f), a[2] + (b[2] - a[2]) * f);
          }
        }
      }
    }
  }
  const wood = [0.38, 0.3, 0.24];
  for (const p of poles) {
    const n = p.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set(wood, i * 3);
    p.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  const merged = keep(mergeGeometries(poles));
  merged.computeVertexNormals();
  for (const p of poles) p.dispose();
  group.add(new THREE.Mesh(merged, keep(new THREE.MeshLambertMaterial({ vertexColors: true }))));
  const wireGeometry = keep(new THREE.BufferGeometry());
  wireGeometry.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
  group.add(new THREE.LineSegments(wireGeometry, keep(new THREE.LineBasicMaterial({ color: 0x2a2d33 }))));
  return group;
}

/** A control's number, black on white, for the plate by the punching unit. */
function numberTexture(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 88;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 128, 88);
  g.fillStyle = '#111';
  g.font = 'bold 64px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 64, 47);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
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
  // A ski-O control: the flag (a prism of three orange and white squares) hung on a stand beside the trail, the
  // punching unit (orange, with its red light) on a stake, and a plate with the control's number, as at a race.
  const flagGeometry = keep(new THREE.PlaneGeometry(0.4, 0.4));
  const poleGeometry = keep(new THREE.CylinderGeometry(0.02, 0.025, 1.6, 6));
  const armGeometry = keep(new THREE.CylinderGeometry(0.012, 0.012, 0.45, 5));
  const unitGeometry = keep(new THREE.BoxGeometry(0.09, 0.13, 0.05));
  const unitMaterial = keep(new THREE.MeshLambertMaterial({ color: 0xf07a12 }));
  const lightMaterial = keep(new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
  const lightGeometry = keep(new THREE.SphereGeometry(0.012, 6, 4));
  const stakeGeometry = keep(new THREE.CylinderGeometry(0.018, 0.018, 1.1, 6));
  const plateGeometry = keep(new THREE.PlaneGeometry(0.16, 0.11));
  controls.forEach((p, index) => {
    const stand = new THREE.Group();
    const pole = new THREE.Mesh(poleGeometry, poleMaterial);
    pole.position.y = 0.8;
    const arm = new THREE.Mesh(armGeometry, poleMaterial);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(0.2, 1.55, 0);
    stand.add(pole, arm);
    for (let k = 0; k < 3; k++) {
      const flag = new THREE.Mesh(flagGeometry, flagMaterial);
      const angle = (k / 3) * Math.PI * 2;
      flag.position.set(0.4 + Math.sin(angle) * 0.115, 1.3, Math.cos(angle) * 0.115);
      flag.rotation.y = angle;
      stand.add(flag);
    }
    // The punching unit on its own stake, a step from the flag, with the number plate under it.
    const stake = new THREE.Mesh(stakeGeometry, poleMaterial);
    stake.position.set(-0.6, 0.55, 0);
    const unit = new THREE.Mesh(unitGeometry, unitMaterial);
    unit.position.set(-0.6, 1.15, 0);
    const light = new THREE.Mesh(lightGeometry, lightMaterial);
    light.position.set(-0.6, 1.2, 0.03);
    const plateMaterial = keep(new THREE.MeshLambertMaterial({ map: keep(numberTexture(String(index + 1))),
      side: THREE.DoubleSide }));
    const plate = new THREE.Mesh(plateGeometry, plateMaterial);
    plate.position.set(-0.6, 0.98, 0.03);
    stand.add(stake, unit, light, plate);
    stand.position.set(p.x * m, heightAt(p.x, p.y), p.y * m);
    stand.rotation.y = index * 1.7;
    group.add(stand);
  });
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
