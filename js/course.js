// Loads a course prepared by the Mac game's export (WebExport.java): the map, the trails, the speeds, the
// heights and the trail network.
import { TrailGraph } from './trailGraph.js';

export const TrailType = {
  WIDE: { key: 'wide', name: 'Brett spår' },
  NARROW: { key: 'narrow', name: 'Smalt spår' },
  NONE: { key: 'none', name: 'Utanför spår' },
};

const MAX_GRADE = 12;
const STEP = 2;

let catalogPromise = null;

export function loadCatalog() {
  catalogPromise ??= fetchJson('data/catalog.json');
  return catalogPromise;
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
  const base = `data/courses/${id}/`;
  const [data, map, trails] = await Promise.all([
    fetchJson(base + 'course.json'), loadImage(base + 'map.png'), loadImage(base + 'trails.png'),
  ]);
  const course = new Course(data, map, readTrails(trails, data.width, data.height));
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
    this.graph = new TrailGraph(data.graph);
    this.map = map;
    /** A sharper copy of the map with more pixels, for zooming in, once it has been loaded; else null. */
    this.detail = null;
    this.trailTypes = trailTypes;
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
