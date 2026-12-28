// Loads a course prepared by the Mac game's export (WebExport.java): the map, the trails, the speeds, the
// heights and the trail network.
import { blockedWater } from './water.js';
import { readTrailKinds } from './trailKinds.js';
import { IS_TEST } from './site.js';
import { TrailGraph, joinUnderSymbol } from './trailGraph.js';

export const TrailType = {
  WIDE: { key: 'wide', name: 'Brett spår' },
  NARROW: { key: 'narrow', name: 'Smalt spår' },
  NONE: { key: 'none', name: 'Utanför spår' },
};

const MAX_GRADE = 12;
const STEP = 2;

let catalogPromise = null;

/**
 * Courses only the test version shows for now (in every mode, and as a map for Dagens bana): left out of the
 * catalog on the real game. Take an id out of the list to show the course everywhere again.
 */
const TEST_ONLY_COURSES = new Set([
  'internationella-2027-h21-medel-2027-02-09', // Förberedelser Lillehammer VM #1
]);

export function loadCatalog() {
  catalogPromise ??= fetchJson('data/catalog.json').then((catalog) => (IS_TEST ? catalog : withoutTestOnly(catalog)));
  return catalogPromise;
}

/** The catalog without the test-only courses, and without classes, events and years left empty by that. */
function withoutTestOnly(catalog) {
  const categories = catalog.categories.map((category) => ({
    ...category,
    years: category.years.map((year) => ({
      ...year,
      events: year.events.map((event) => ({
        ...event,
        classes: event.classes.map((c) => ({ ...c, courses: c.courses.filter((course) => !TEST_ONLY_COURSES.has(course.id)) }))
          .filter((c) => c.courses.length > 0),
      })).filter((event) => event.classes.length > 0),
    })).filter((year) => year.events.length > 0),
  })).filter((category) => category.years.length > 0);
  return { ...catalog, categories };
}

const loaded = new Map();

/** Loads a course; loading the same course again gives the same answer. */
export function loadCourse(id) {
  if (!loaded.has(id)) {
    // Dagens bana and new courses on chance are made up by the game (dailyCourse.js).
    const promise = /^(dagens|slump)-/.test(id)
      ? import('./dailyCourse.js').then((m) => m.loadGenerated(id)) : load(id);
    promise.catch(() => loaded.delete(id));
    loaded.set(id, promise);
  }
  return loaded.get(id);
}

async function load(id) {
  if (!IS_TEST && TEST_ONLY_COURSES.has(id)) throw new Error('Den här banan finns bara i testversionen just nu');
  const base = `data/courses/${id}/`;
  const [data, map, trails] = await Promise.all([
    fetchJson(base + 'course.json'), loadImage(base + 'map.png'), loadImage(base + 'trails.png'),
  ]);
  const course = new Course(data, map, readTrails(trails, data.width, data.height));
  // The water that may not be crossed is worked out soon, while the player chooses, not at the first step.
  setTimeout(() => course.isBlocked(0, 0), 200);
  // The sharper map for zooming in is larger: the game starts without it and uses it once it has come.
  if (data.detail) {
    loadImage(base + data.detail).then((image) => { course.detail = image; }).catch(() => {});
  }
  return course;
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Kunde inte hämta ${url} (${response.status})`);
  return response.json();
}

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Kunde inte hämta ${url}`));
    image.src = url;
  });
}

/**
 * The kind of trail at each pixel, from the grey levels of trails.png: 0 none, 1 narrow, 2 wide, and in an open ski
 * area (the green grid, see SkiAreas.java) 3 none and 4 narrow – grey 40 and 160 in the file.
 */
function readTrails(image, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0);
  const rgba = g.getImageData(0, 0, width, height).data;
  const types = new Uint8Array(width * height);
  for (let i = 0; i < types.length; i++) {
    const v = rgba[i * 4];
    types[i] = v >= 192 ? 2 : v >= 144 ? 4 : v >= 64 ? 1 : v >= 24 ? 3 : 0;
  }
  return types;
}

/** How far out the start triangle is looked for, in meters. */
const START_SYMBOL_METERS = 40;
/** How many directions are looked in. */
const START_RAYS = 48;
/** How much farther out than the triangle's corners the trails are joined. */
const START_MARGIN = 1.4;
/** A triangle with corners farther out than this, in meters, hides no junction. */
const START_LARGEST_METERS = 22;
/** The trails are joined at most this far out, in meters. */
const START_REACH_METERS = 24;

/**
 * How far out from the start its printed triangle reaches, in map pixels: in each direction the first purple
 * pixel out from the middle is the triangle's line (the lines to the first control begin at it), and the farthest
 * of those is a corner. 0 when no triangle is printed (a map with the course taken off).
 */
function startSymbolRadius(map, start, metersPerPixel) {
  if (!map || typeof document === 'undefined') return 0;
  const reach = Math.max(12, Math.round(START_SYMBOL_METERS / metersPerPixel));
  const size = 2 * reach + 1;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(map, Math.round(start.x) - reach, Math.round(start.y) - reach, size, size, 0, 0, size, size);
  const rgba = g.getImageData(0, 0, size, size).data;
  // The triangle's line is thin, so mostly blended with what is under it: purple enough (much more blue than
  // green, more red than green), and a pixel beside counts too, so a ray does not slip through a slanted line.
  const purpleAt = (x, y) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return false;
    const i = (y * size + x) * 4;
    const r = rgba[i];
    const gr = rgba[i + 1];
    const b = rgba[i + 2];
    return b >= 185 && r >= 100 && b >= gr + 70 && r >= gr + 25;
  };
  const purple = (x, y) => purpleAt(x, y) || purpleAt(x + 1, y) || purpleAt(x, y + 1);
  const hits = [];
  for (let k = 0; k < START_RAYS; k++) {
    const angle = (k / START_RAYS) * 2 * Math.PI;
    for (let r = 1; r <= reach; r++) {
      const x = Math.round(reach + Math.cos(angle) * r);
      const y = Math.round(reach + Math.sin(angle) * r);
      if (purple(x, y)) {
        hits.push(r);
        break;
      }
    }
  }
  // A triangle is seen in most directions; else there is none here (or only a line goes by).
  if (hits.length < START_RAYS * 0.5) return 0;
  hits.sort((a, b) => a - b);
  // The farthest corner, but not a stray hit beyond it: the tenth from the top. A little more, as the trails
  // often meet right at a corner, where the line to the first control leaves and hides them too.
  const corner = hits[Math.floor(hits.length * 0.9)];
  // A large triangle (as on the Norwegian maps) leaves the junction in its middle to be seen: nothing to join.
  if (corner * metersPerPixel > START_LARGEST_METERS) return 0;
  return Math.min(corner * START_MARGIN + 2, START_REACH_METERS / metersPerPixel);
}

/** Whether the trails' kinds are read from the map (trailKinds.js); false: as the trail picture says. */
const READ_TRAIL_KINDS = true;

/** The colours of an image's pixels (RGBA bytes). */
function mapPixels(image, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0);
  return g.getImageData(0, 0, width, height).data;
}

export class Course {
  constructor(data, map, trailTypes) {
    this.id = data.id;
    this.name = data.name;
    this.subtitle = data.subtitle;
    this.width = data.width;
    this.height = data.height;
    this.metersPerPixel = data.metersPerPixel;
    this.punchShare = data.punchShare;
    this.layout = data.course;
    this.layout.start = point(this.layout.start);
    this.layout.finish = point(this.layout.finish);
    this.layout.controls = this.layout.controls.map(point);
    this.layout.joinedLegs = new Set(this.layout.joinedLegs);
    /** For a course printed on several maps: the controls (indexes) where the map is exchanged. */
    this.layout.mapExchanges = this.layout.mapExchanges ?? [];
    this.speeds = data.speeds;
    this.elevation = data.elevation;
    // The trails under the start triangle all meet in its middle, as on the map (see joinUnderSymbol).
    const startRadius = startSymbolRadius(map, this.layout.start, this.metersPerPixel);
    this.graph = new TrailGraph(startRadius > 0 ? joinUnderSymbol(data.graph, this.layout.start, startRadius) : data.graph);
    this.map = map;
    /** A sharper copy of the map with more pixels, for zooming in, once it has been loaded; else null. */
    this.detail = null;
    this.blocked = null;
    // The kind of each trail as the map draws it (a thick line wide, a thin one narrow, white dashes inside a
    // snowmobile track, skied as fast as a wide trail), and the trail picture put right by it (trailKinds.js).
    const read = READ_TRAIL_KINDS ? readTrailKinds(mapPixels(map, this.width, this.height), this.width, this.height,
      this.graph, this.metersPerPixel, trailTypes) : null;
    this.trailTypes = read ? read.types : trailTypes;
    /** The trail picture as exported, before trailKinds.js put it right (for Dagens bana before then). */
    this.exportedTrailTypes = trailTypes;
    /** For each edge of the network: 'wide', 'narrow', 'scooter', or null if not known. */
    this.trailKinds = read ? read.kinds : null;
    this.scooter = read ? read.scooter : null;
  }

  /** True on a snowmobile track. */
  isScooter(x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (!this.scooter || ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return false;
    return this.scooter[iy * this.width + ix] === 1;
  }

  /**
   * True in water that may not be crossed when skiing freely: a lake or pond with a black edge (see water.js).
   * Worked out from the map the first time it is asked.
   */
  isBlocked(x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return false;
    if (this.blocked === null) {
      const canvas = document.createElement('canvas');
      canvas.width = this.width;
      canvas.height = this.height;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(this.map, 0, 0);
      this.blocked = blockedWater(g.getImageData(0, 0, this.width, this.height).data, this.width, this.height,
        this.trailTypes, this.graph.edges);
    }
    return this.blocked[iy * this.width + ix] === 1;
  }

  /** The kind of trail at a point; outside the map there is none. */
  trailAt(x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return TrailType.NONE;
    const t = this.trailTypes[iy * this.width + ix];
    return t === 2 ? TrailType.WIDE : t === 1 || t === 4 ? TrailType.NARROW : TrailType.NONE;
  }

  /** True in an open ski area: the green grid, as at Lugnet in Falun. */
  isOpenSkiArea(x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return false;
    const t = this.trailTypes[iy * this.width + ix];
    return t === 3 || t === 4;
  }

  /**
   * The ground when skiing freely (cutting across): as trailAt, but an open ski area is as fast as a wide trail.
   * Following the trails reads trailAt, so the grid is skied there as before.
   */
  freeSkiingAt(x, y) {
    return this.isOpenSkiArea(x, y) ? TrailType.WIDE : this.trailAt(x, y);
  }

  /** The speed in km/h on a kind of trail and slope (percent, positive uphill). As SkiSpeedModel.java. */
  speedKmh(trail, grade) {
    const flat = this.speeds[trail.key];
    const slopes = this.speeds.slopes;
    return slopes == null ? flat : flat * slopeSpeed(slopes, grade) / slopeSpeed(slopes, 0);
  }

  /** The height in meters, or NaN where it is unknown. As ElevationModel.java. */
  heightAt(x, y) {
    const e = this.elevation;
    const gx = x / e.cell;
    const gy = y / e.cell;
    const c = Math.floor(gx);
    const r = Math.floor(gy);
    if (c < 0 || r < 0 || c >= e.columns - 1 || r >= e.rows - 1) return NaN;
    const h = (cc, rr) => {
      const v = e.heights[rr * e.columns + cc];
      return v == null ? NaN : v;
    };
    const tx = gx - c;
    const ty = gy - r;
    return mix(mix(h(c, r), h(c + 1, r), tx), mix(h(c, r + 1), h(c + 1, r + 1), tx), ty);
  }

  /** The slope in percent in a direction, positive uphill; NaN without heights, 0 where unknown. */
  gradeAt(x, y, dirX, dirY) {
    const e = this.elevation;
    if (e == null) return NaN;
    const length = Math.hypot(dirX, dirY);
    if (length === 0) return 0;
    const step = e.slopeStepMeters / e.metersPerPixel;
    const ux = (dirX / length) * step;
    const uy = (dirY / length) * step;
    const ahead = this.heightAt(x + ux, y + uy);
    const behind = this.heightAt(x - ux, y - uy);
    if (Number.isNaN(ahead) || Number.isNaN(behind)) return 0;
    return ((ahead - behind) / (2 * e.slopeStepMeters)) * 100;
  }
}

const point = ([x, y]) => ({ x, y });

function slopeSpeed(speeds, grade) {
  const pos = (Math.max(-MAX_GRADE, Math.min(MAX_GRADE, grade)) + MAX_GRADE) / STEP;
  const low = Math.floor(pos);
  const high = Math.min(low + 1, speeds.length - 1);
  const t = pos - low;
  return speeds[low] * (1 - t) + speeds[high] * t;
}

function mix(a, b, t) {
  if (Number.isNaN(a)) return b;
  if (Number.isNaN(b)) return a;
  return a * (1 - t) + b * t;
}
