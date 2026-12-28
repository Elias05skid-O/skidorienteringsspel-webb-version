// Banor som spelet lägger själv: Dagens bana (en om dagen, samma för alla: sprint, medel eller lång) och en
// slumpad ny bana. The printed course is taken off the map (eraseWorker.js) and a course is laid the way a course
// setter would (see makeLayout): controls at trail junctions, about as long and with about as many controls as the
// real races of that kind, legs of different lengths with route choices, no control on the way of another leg, no
// going back the way you came, no legs crossing on one map, a short run-in to the finish, and the start and finish where the
// race on that map had them.
//
// Dagens bana is laid by the first to open it and kept on the server (loadGenerated), so that everyone skis
// exactly the same course. Otherwise the id says it all, so that everyone in a room gets the same course: "dagens-sprint-2026-12-21" (that day's
// one Dagens bana, which is a sprint, a medeldistans or a långdistans by chance), "slump-medel-1a2b3c4d" (a course made from that number) or "slump-lang-1a2b3c4d@<course id>" (made
// on that course's map, such as a map with no course of its own: mapOnly in the catalog).
import { loadCatalog, loadCourse, TrailType } from './course.js';
import { isOnline, dailyPin, pinDaily } from './topplista.js';

/**
 * The kinds of course, measured on the real races in the game (2025–2026, 28 courses):
 *   km        straight-line length, from the least to the most
 *   controls  number of controls
 *   legs      the share of short (under 0.7 of the average leg), middle and long (over 1.3) legs
 *   short     how long a short leg is, as a share of the average leg; long: from the least to the most
 *   first     the first leg, as a share of the average (long races start far out)
 *   runIn     the run-in from the last control to the finish, in meters: least, usual, most
 *   mapKm     how large the map's trail network must be, corner to corner, in km
 *   maps      which races' maps are used, the right kind first
 *   parts     long races may be printed on 1–4 maps, one part shown at a time (race.js mapPart), see makeLayout
 */
export const KINDS = {
  sprint: { key: 'sprint', name: 'sprint', title: 'Sprint', km: [2.4, 3.6], controls: [8, 13],
    legs: [0.29, 0.45, 0.26], short: 0.51, long: [1.35, 2.4], first: 0.95, runIn: [60, 125, 220],
    mapKm: 1.2, maps: ['Sprint', 'Medeldistans'] },
  medel: { key: 'medel', name: 'medeldistans', title: 'Medeldistans', km: [5, 9], controls: [14, 20],
    legs: [0.33, 0.4, 0.27], short: 0.52, long: [1.35, 2.4], first: 1.0, runIn: [60, 140, 230],
    mapKm: 2.0, maps: ['Medeldistans', 'Långdistans', 'Sprint'] },
  lang: { key: 'lang', name: 'långdistans', title: 'Långdistans', km: [14.8, 18.5], controls: [22, 30],
    legs: [0.41, 0.3, 0.29], short: 0.42, long: [1.35, 2.6], first: 1.6, runIn: [70, 115, 250],
    mapKm: 3.8, maps: ['Långdistans', 'Medeldistans'], parts: [1, 4] },
};

const DAY_MS = 86400000;
const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober',
  'november', 'december'];

/** How many courses are tried; the best one is kept. */
const ATTEMPTS = 60;
/** A long course on several maps has at least this many controls on each. */
const MIN_PART_CONTROLS = 6;
/** What a map more costs in the course's score (see makeLayout)… */
const EXTRA_MAP_COST = 1.5;
/** …and what each control left out costs. */
const MISSING_CONTROL_COST = 1.2;
/** An edge of the map's trail network is a real trail when this share of it lies on trail on the map… */
const ON_TRAIL = 0.85;
/** …and it is at least this long (meters). */
const MIN_EDGE_METERS = 4;
/** A control's junction needs three trails at least this long (meters) meeting there. */
const JUNCTION_EDGE_METERS = 15;
/** Junction nodes joined by a link this short (meters) are one junction. */
const JUNCTION_LINK_METERS = 10;
/** …and at least AROUND_METERS of trail within AROUND_RADIUS meters: not a lonely junction out in the terrain. */
const AROUND_RADIUS = 120;
const AROUND_METERS = 450;
/** How many of the next controls that look good are looked at closely at each step. */
const CLOSE_LOOK = 12;

/** The id of today's course of a kind ('sprint', 'medel' or 'lang'). */
export function dailyId(date = new Date()) {
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
  const text = new Date(day * DAY_MS).toISOString().slice(0, 10);
  return `dagens-${dailyKind(text)}-${text}`;
}

/**
 * The one Dagens bana of a day is a sprint, a medeldistans or a långdistans, each as likely (one in three),
 * chosen from the date so that it is the same for everyone.
 * @param text the day, as ÅÅÅÅ-MM-DD
 */
export function dailyKind(text) {
  const kinds = Object.keys(KINDS);
  return kinds[Math.floor(random(hash(`dagens ${text}`))() * kinds.length)];
}

/** The id of a new course made on chance: a kind and a map on chance too. */
export function randomId(kind = null, baseId = null) {
  const kinds = Object.keys(KINDS);
  const seed = Math.floor(Math.random() * 2 ** 32).toString(16).padStart(8, '0');
  const chosen = kind ?? kinds[Math.floor(Math.random() * kinds.length)];
  return `slump-${chosen}-${seed}${baseId ? `@${baseId}` : ''}`;
}

export function isGeneratedId(id) {
  return typeof id === 'string' && /^(dagens|slump)-/.test(id);
}

function parseId(id) {
  const [, what, kind, rest] = id.match(/^(dagens|slump)-([a-z]+)-(.+)$/) ?? [];
  if (!KINDS[kind]) throw new Error(`Okänd bana: ${id}`);
  if (what === 'dagens') {
    const [y, m, d] = rest.split('-').map(Number);
    return { daily: true, kind: KINDS[kind], day: Math.floor(Date.UTC(y, m - 1, d) / DAY_MS), month: m, date: d };
  }
  const [seed, base] = rest.split('@');
  return { daily: false, kind: KINDS[kind], seed: parseInt(seed, 16) >>> 0, base: base ?? null };
}

/** The title shown for a generated course, as "Dagens sprint · 21 december" or "Slumpad långdistans". */
export function generatedTitle(id) {
  const p = parseId(id);
  if (p.daily) return `Dagens ${p.kind.name} · ${p.date} ${MONTHS[p.month - 1]}`;
  return p.base ? `Ny ${p.kind.name}` : `Slumpad ${p.kind.name}`;
}

/**
 * The race whose map the course is laid on. Dagens bana goes round the places (the events: each has its own
 * maps, and the H21 and D21 courses of an event are on the same map), see chooseDailyMap; a new course on
 * chance takes any map on chance, the right kind of race first, with a trail network large enough for the kind.
 */
export async function baseCourseOf(id) {
  const p = parseId(id);
  if (p.base) {
    const all = await allCourses();
    const chosen = all.find((c) => c.id === p.base);
    if (!chosen) throw new Error(`Hittar inte kartan ${p.base}`);
    return chosen;
  }
  if (p.daily) return chooseDailyMap(p.day, await allEvents());
  const all = await allCourses();
  const rank = (c) => p.kind.maps.indexOf(c.distance);
  const pool = all.filter((c) => rank(c) >= 0).sort((a, b) => (a.id < b.id ? -1 : 1));
  if (pool.length === 0) throw new Error('Det finns inga kartor att lägga en bana på');
  const rng = random(p.seed);
  const order = shuffled(pool.length, random(p.seed));
  const first = Math.floor(rng() * pool.length);
  const tries = [];
  for (let r = 0; r < p.kind.maps.length; r++) {
    for (let k = 0; k < pool.length; k++) {
      const c = pool[order[(first + k) % pool.length]];
      if (rank(c) === r) tries.push(c);
    }
  }
  for (const c of tries) {
    if (mapKm(await loadCourse(c.id)) >= p.kind.mapKm) return c;
  }
  return tries[0];
}

/** The day Dagens bana began going round the places (2026-12-24); the days before kept their maps. */
const PLACES_FROM_DAY = Math.floor(Date.UTC(2026, 11, 24) / DAY_MS);
/** The place of the day before (2026-12-23, Lugnet in Falun), so it does not come again at once. */
const PLACE_BEFORE = 'svenska/2026/Svenska cupen #5–#6';

/**
 * The map of Dagens bana on a day. Each day the place (event) that has waited longest gets it, of those with a map
 * large enough for the day's kind (trailKm in the catalog), so all places come in turn and none two days running;
 * places that have waited as long are taken in an order shuffled by the day. At the place the map of the right
 * kind of race is taken (a sprint map for a sprint), else another of its maps. Worked out day by day from the
 * first day, so that how long each place has waited is always what was really used.
 * @param day the day number (days since 1970)
 * @param events [{ key, courses }] every event with its courses, as allEvents gives them
 */
export function chooseDailyMap(day, events) {
  const places = [...events].sort((a, b) => (a.key < b.key ? -1 : 1));
  if (places.length === 0) throw new Error('Det finns inga kartor att lägga en bana på');
  const lastUsed = new Map(places.map((p) => [p.key, -Infinity]));
  if (lastUsed.has(PLACE_BEFORE)) lastUsed.set(PLACE_BEFORE, PLACES_FROM_DAY - 1);
  let chosen = null;
  for (let d = Math.min(day, PLACES_FROM_DAY); d <= day; d++) {
    const kind = KINDS[dailyKind(new Date(d * DAY_MS).toISOString().slice(0, 10))];
    const rank = (c) => {
      const i = kind.maps.indexOf(c.distance);
      return i < 0 ? kind.maps.length : i;
    };
    const mapAt = (place) => [...place.courses].sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : 1))
      .find((c) => (c.trailKm ?? Infinity) >= kind.mapKm) ?? null;
    const shuffle = shuffled(places.length, random(d * 7919 + 101));
    const tieOrder = new Map(places.map((p, i) => [p.key, shuffle.indexOf(i)]));
    const fits = places.filter((p) => mapAt(p) && lastUsed.get(p.key) < d - 1);
    // Every place with a large enough map was there yesterday (only one has): then that one, or else the
    // largest map anywhere.
    const pool = fits.length ? fits : places.filter((p) => mapAt(p));
    let place;
    if (pool.length) {
      place = pool.reduce((a, b) => (lastUsed.get(b.key) < lastUsed.get(a.key)
        || (lastUsed.get(b.key) === lastUsed.get(a.key) && tieOrder.get(b.key) < tieOrder.get(a.key)) ? b : a));
      chosen = mapAt(place);
    } else {
      chosen = places.flatMap((p) => p.courses).sort((a, b) => (b.trailKm ?? 0) - (a.trailKm ?? 0))[0];
      place = places.find((p) => p.courses.includes(chosen));
    }
    lastUsed.set(place.key, d);
  }
  return chosen;
}

/** Every race in the catalog. */
async function allCourses() {
  const catalog = await loadCatalog();
  return catalog.categories.flatMap((category) => category.years.flatMap((year) => year.events.flatMap(
    (event) => event.classes.flatMap((cls) => cls.courses))));
}

/** Every event (a place, with its own maps) and its courses, keyed by category, year and title. */
async function allEvents() {
  const catalog = await loadCatalog();
  return catalog.categories.flatMap((category) => category.years.flatMap((year) => year.events.map((event) => ({
    key: `${category.key}/${year.year}/${event.title}`,
    courses: event.classes.flatMap((cls) => cls.courses),
  }))));
}

/** What to call the map a course is laid on: the race it is from, or for a map with no course its event. */
export function mapName(info) {
  return info.mapOnly ? info.name.replace(/^.*? – /, '').replace(/ #\d+.*$/, '') : info.name;
}

/** How large the trail network is, corner to corner, in km. */
function mapKm(course) {
  const xs = course.graph.nodes.map((n) => n.x);
  const ys = course.graph.nodes.map((n) => n.y);
  if (xs.length === 0) return 0;
  return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * course.metersPerPixel / 1000;
}

/** Loads a generated course: the map without its printed course, and the new course on it. */
export async function loadGenerated(id) {
  const p = parseId(id);
  let baseInfo;
  let base;
  let layout;
  // Dagens bana is laid once, by the first to open it, and kept on the server: everyone skis exactly that one,
  // even with another version of the game (a new version lays courses differently). Without internet it is laid
  // here, and the time does not go on the topplista (shared false).
  let shared = true;
  if (p.daily && isOnline()) {
    try {
      let pin = await dailyPin(id);
      if (!pin) {
        baseInfo = await baseCourseOf(id);
        base = await loadCourse(baseInfo.id);
        layout = makeLayout(base, p.kind, random(hash(id)));
        pin = await pinDaily(id, baseInfo.id, layout.controls.map((c) => [round1(c.x), round1(c.y)]),
          layout.mapExchanges);
      }
      if (pin && pin.map_id !== baseInfo?.id) {
        baseInfo = (await allCourses()).find((c) => c.id === pin.map_id);
        if (!baseInfo) throw new Error(`Hittar inte kartan ${pin.map_id}`);
        base = await loadCourse(baseInfo.id);
      }
      if (pin) layout = layoutFrom(base, pin.controls.map(([x, y]) => ({ x, y })), pin.exchanges ?? []);
      // The test version does not lay the day's course on the server (pinDaily): its own is off the topplista.
      else shared = false;
    } catch (e) {
      // No answer at all: laid here. An answer with an error (the server not set up for it yet): laid here too.
      if (!e.status) shared = false;
      layout = null;
    }
  }
  if (!layout) {
    baseInfo = await baseCourseOf(id);
    base = await loadCourse(baseInfo.id);
    layout = makeLayout(base, p.kind, random(hash(id)));
  }
  const course = Object.create(base);
  if (p.daily && Date.UTC(2026, 11, 28) / DAY_MS >= p.day) {
    // Dagens bana up to 28 December 2026 keeps the trails as they were when it was skied (smalspår then often
    // counted as bredspår), so its topplista stays fair; from 29 December the trails are read from the map.
    course.trailTypes = base.exportedTrailTypes;
    course.trailKinds = null;
    course.scooter = null;
  }
  course.id = id;
  course.name = generatedTitle(id);
  course.subtitle = `Ny bana på kartan från ${mapName(baseInfo)}`;
  course.mapName = mapName(baseInfo);
  course.shared = shared;
  course.layout = layout;
  course.map = await erasedCopy(base.map);
  let detail = null;
  let erasing = false;
  Object.defineProperty(course, 'detail', {
    get() {
      // The sharper map comes a while after the course; it too is shown once the course print is off it.
      if (!detail && !erasing && base.detail) {
        erasing = true;
        erasedCopy(base.detail, base.detailScale ?? 2).then((canvas) => { detail = canvas; }).catch(() => {});
      }
      return detail;
    },
  });
  return course;
}

/** A copy of an image without the purple course print, worked out in the background. */
function erasedCopy(image, reach = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth ?? image.width;
  canvas.height = image.naturalHeight ?? image.height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0);
  const data = g.getImageData(0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./eraseWorker.js', import.meta.url));
    worker.onmessage = (event) => {
      worker.terminate();
      g.putImageData(new ImageData(new Uint8ClampedArray(event.data.buffer), canvas.width, canvas.height), 0, 0);
      resolve(canvas);
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(`Kunde inte ta bort banan från kartan: ${e.message}`));
    };
    worker.postMessage({ width: canvas.width, height: canvas.height, buffer: data.data.buffer, reach }, [data.data.buffer]);
  });
}

// ------------------------------------------------------------------------------------------- laying the course

/**
 * A course of a kind (KINDS) on the map of a race: the start and finish where they were, the controls at trail
 * junctions. Many courses are tried with some chance in them and the best one is kept.
 */
export function makeLayout(base, kind, rng) {
  const planner = new Planner(base);
  const old = base.layout;
  const asked = kind.controls[0] + Math.floor(rng() * (kind.controls[1] - kind.controls[0] + 1));
  const km = kind.km[0] + rng() * (kind.km[1] - kind.km[0]);
  // A long course may be printed on more maps, one part shown at a time, as real long races are (Svenska
  // cupen 2026: three and four maps): legs never cross on one map, so with more maps the whole course can be
  // laid, every control and the full length, where one map has no room. One map first, then two; three and
  // four only while controls still had to be left out. A map more costs a little, so it is only used when it
  // makes a better course.
  const most = kind.parts ? Math.min(kind.parts[1], Math.floor(asked / MIN_PART_CONTROLS)) : 1;
  let chosen = null;
  for (let parts = 1; parts <= Math.max(1, most); parts++) {
    if (parts > 2 && chosen && chosen.count >= asked) break;
    const found = search(planner, kind, asked, km, parts, rng);
    if (!found) continue;
    found.value = found.score - (parts - 1) * EXTRA_MAP_COST - (asked - found.count) * MISSING_CONTROL_COST;
    if (!chosen || found.value > chosen.value) chosen = found;
  }
  const controls = chosen ? chosen.controls.map((n) => ({ x: planner.nodes[n].x, y: planner.nodes[n].y }))
    : old.controls;
  return { ...layoutFrom(base, controls, chosen ? chosen.exchanges : []),
    planned: { asked, got: chosen ? chosen.count : 0, parts: chosen ? chosen.parts : 1 } };
}

/** The layout of a new course on the map of a race: its start and finish, these controls and map exchanges. */
function layoutFrom(base, controls, exchanges) {
  const old = base.layout;
  const first = controls[0] ?? old.finish;
  return {
    ...old,
    controls,
    startHeading: Math.atan2(first.x - old.start.x, old.start.y - first.y),
    joinedLegs: new Set(),
    mapExchanges: exchanges,
    // The game draws the whole course itself (race.js mapPart), as the map has no course printed on it.
    drawn: true,
  };
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

/**
 * The best course of a kind on some maps: as many controls as asked if it can be done, else fewer. Legs never
 * cross on one map: if no such course is found, the rules are eased and then fewer controls are tried, rather
 * than letting legs cross. Where each map ends is planned first, about evenly.
 */
function search(planner, kind, asked, km, parts, rng) {
  const fewest = Math.max(6, kind.controls[0] - 8);
  for (let count = asked; count >= fewest; count -= 2) {
    const average = km * 1000 / (count + 1);
    const exchanges = [];
    for (let p = 1; p < parts; p++) exchanges.push(Math.round(count * p / parts) - 1);
    let best = null;
    for (let strict = 1; strict >= 0.4 && !best; strict -= 0.3) {
      for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
        const course = planner.attempt(rng, kind, count, average, strict, exchanges);
        if (course && (!best || course.score > best.score)) best = course;
      }
    }
    if (best) return { ...best, count, exchanges, parts };
  }
  return null;
}

export class Planner {
  constructor(course) {
    this.course = course;
    this.mpp = course.metersPerPixel;
    this.radius = course.layout.controlRadius;
    const graph = course.graph;
    const n = graph.nodes.length;
    this.nodes = graph.nodes.map((p) => ({ x: p.x, y: p.y }));
    // The network to find the fastest ways in: each edge with its time in each direction (seconds), the hills
    // counted, and the start and finish joined to the nearest trail.
    this.adjacent = Array.from({ length: n + 2 }, () => []);
    this.edgeLength = [];
    // Only real trails count: the map reading can join trail ends across open ground, or take other green
    // lines for trails. An edge is kept when nearly all of it lies on trail (see onTrail).
    this.good = graph.edges.map((edge) => edge.from !== edge.to && edge.points.length >= 2
      && edge.length * this.mpp >= MIN_EDGE_METERS && this.onTrail(edge) >= ON_TRAIL);
    graph.edges.forEach((edge, i) => {
      if (!this.good[i]) return;
      const [forward, backward] = this.edgeTimes(edge);
      this.join(edge.from, edge.to, forward, backward, edge.length * this.mpp);
    });
    this.start = n;
    this.finish = n + 1;
    this.nodes.push({ ...course.layout.start }, { ...course.layout.finish });
    for (const [node, p] of [[this.start, course.layout.start], [this.finish, course.layout.finish]]) {
      const near = this.nearestGood(p);
      if (!near) continue;
      const edge = graph.edge(near.edge);
      const [forward, backward] = this.edgeTimes(edge);
      const off = near.gap * this.mpp / (course.speedKmh(TrailType.NONE, 0) / 3.6);
      const share = edge.length > 0 ? near.distance / edge.length : 0;
      this.join(node, edge.from, off + backward * share, off + forward * share, near.distance * this.mpp);
      this.join(node, edge.to, off + forward * (1 - share), off + backward * (1 - share),
        (edge.length - near.distance) * this.mpp);
    }
    // Controls at junctions of three real trails or more, each of them a real stretch and not a crumb, in the
    // network joined to the start and finish (not a piece of trail on its own out in the terrain), with trail
    // all round (not at the far end of the network), and a little in from the edges of the map.
    // Each way out of a junction is measured along the trail to the next junction (through the points where the
    // network only goes on), so a trail split in short pieces by the map reading still counts as one.
    const goodAt = Array.from({ length: n }, () => []);
    graph.edges.forEach((e, i) => {
      if (!this.good[i]) return;
      goodAt[e.from].push(i);
      if (e.to !== e.from) goodAt[e.to].push(i);
    });
    const armMeters = (node, first) => {
      let meters = 0;
      let at = node;
      let e = first;
      for (let hop = 0; hop < 50 && meters < JUNCTION_EDGE_METERS; hop++) {
        const edge = graph.edge(e);
        meters += edge.length * this.mpp;
        at = edge.from === at ? edge.to : edge.from;
        if (goodAt[at].length !== 2) break;
        e = goodAt[at][0] === e ? goodAt[at][1] : goodAt[at][0];
      }
      return meters;
    };
    // A junction can be several nodes joined by short links (where the map reading split it): the ways out
    // of all of them count, and the node nearest its middle is the junction.
    const group = Array.from({ length: n }, (_, i) => i);
    const root = (i) => (group[i] === i ? i : (group[i] = root(group[i])));
    graph.edges.forEach((e, i) => {
      if (this.good[i] && e.length * this.mpp <= JUNCTION_LINK_METERS && goodAt[e.from].length >= 3
        && goodAt[e.to].length >= 3) group[root(e.from)] = root(e.to);
    });
    const members = new Map();
    for (let i = 0; i < n; i++) {
      if (goodAt[i].length < 2) continue;
      const r = root(i);
      if (!members.has(r)) members.set(r, []);
      members.get(r).push(i);
    }
    const degree = new Array(n).fill(0);
    for (const nodes of members.values()) {
      let ways = 0;
      for (const i of nodes) {
        for (const e of goodAt[i]) {
          const edge = graph.edge(e);
          const other = edge.from === i ? edge.to : edge.from;
          if (root(other) === root(i) && nodes.length > 1 && edge.length * this.mpp <= JUNCTION_LINK_METERS) continue;
          if (armMeters(i, e) >= JUNCTION_EDGE_METERS) ways++;
        }
      }
      const mx = nodes.reduce((sum, i) => sum + graph.nodes[i].x, 0) / nodes.length;
      const my = nodes.reduce((sum, i) => sum + graph.nodes[i].y, 0) / nodes.length;
      let middle = nodes[0];
      for (const i of nodes) {
        if (Math.hypot(graph.nodes[i].x - mx, graph.nodes[i].y - my) < Math.hypot(graph.nodes[middle].x - mx, graph.nodes[middle].y - my)) middle = i;
      }
      degree[middle] = ways;
    }
    // The network the start is on; if the start is on a small piece of its own, the largest network.
    let reached = this.reachable(this.start);
    const inNetwork = (seen) => seen.reduce((sum, v, i) => sum + (v && i < n && degree[i] > 0 ? 1 : 0), 0);
    const all = degree.filter((d) => d > 0).length;
    if (inNetwork(reached) < all * 0.3) {
      const done = new Uint8Array(n + 2);
      for (let i = 0; i < n; i++) {
        if (done[i] || degree[i] === 0) continue;
        const seen = this.reachable(i);
        seen.forEach((v, j) => { if (v) done[j] = 1; });
        if (inNetwork(seen) > inNetwork(reached)) reached = seen;
      }
    }
    // The start or the finish on a piece of trail of its own (as the finish at the edge of the Arvidsjaur
    // sprint map): joined straight to the nearest junction of the network, off the trails.
    {
      const offSpeed = course.speedKmh(TrailType.NONE, 0) / 3.6;
      for (const node of [this.start, this.finish]) {
        if (reached[node]) continue;
        let near = -1;
        for (let i = 0; i < n; i++) {
          if (reached[i] && degree[i] > 0 && (near < 0 || this.meters(this.nodes[i], this.nodes[node]) < this.meters(this.nodes[near], this.nodes[node]))) near = i;
        }
        if (near < 0) continue;
        const meters = this.meters(this.nodes[near], this.nodes[node]);
        this.join(node, near, meters / offSpeed, meters / offSpeed, meters);
        reached[node] = 1;
      }
    }
    const margin = this.radius * 3;
    this.candidates = [];
    for (let i = 0; i < n; i++) {
      const p = this.nodes[i];
      if (degree[i] < 3 || !reached[i]) continue;
      if (p.x < margin || p.y < margin || p.x > course.width - margin || p.y > course.height - margin) continue;
      if (!this.onTrailAt(p)) continue;
      if (this.trailAround(p) < AROUND_METERS) continue;
      this.candidates.push(i);
    }
    this.trees = new Map();
    this.legs = new Map();
  }

  /** How near the finish the nearest junction that can take a control is, in meters. */
  nearestToFinish(minimum) {
    if (this.toFinish === undefined) {
      const finish = this.nodes[this.finish];
      this.toFinish = Infinity;
      for (const c of this.candidates) {
        const d = this.meters(this.nodes[c], finish);
        if (d >= minimum && d < this.toFinish) this.toFinish = d;
      }
    }
    return this.toFinish;
  }

  /** Why attempts failed, counted (for tuning). */
  fail(why) {
    this.failures = this.failures ?? {};
    this.failures[why] = (this.failures[why] ?? 0) + 1;
    return null;
  }

  meters(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y) * this.mpp;
  }

  /** The share of an edge's points that lie on a trail on the map (a pixel off counts, for the line's width). */
  onTrail(edge) {
    let on = 0;
    for (const p of edge.points) if (this.onTrailAt(p)) on++;
    return on / edge.points.length;
  }

  onTrailAt(p) {
    const c = this.course;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) if (c.trailAt(p.x + dx, p.y + dy) !== TrailType.NONE) return true;
    }
    return false;
  }

  /** Meters of real trail within AROUND_RADIUS of a place: low at a lonely junction out in the terrain. */
  trailAround(p) {
    const reach = AROUND_RADIUS / this.mpp;
    if (!this.trailGrid) {
      // The pieces of real trail, in squares as large as the reach, so only the nine round a place are looked at.
      this.trailGrid = new Map();
      this.course.graph.edges.forEach((edge, i) => {
        if (!this.good[i]) return;
        const pts = edge.points;
        for (let k = 1; k < pts.length; k++) {
          const key = `${Math.floor(pts[k].x / reach)},${Math.floor(pts[k].y / reach)}`;
          if (!this.trailGrid.has(key)) this.trailGrid.set(key, []);
          this.trailGrid.get(key).push(pts[k].x, pts[k].y, Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y));
        }
      });
    }
    const cx = Math.floor(p.x / reach);
    const cy = Math.floor(p.y / reach);
    let pixels = 0;
    for (let gy = cy - 1; gy <= cy + 1; gy++) {
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        const cell = this.trailGrid.get(`${gx},${gy}`);
        if (!cell) continue;
        for (let k = 0; k < cell.length; k += 3) {
          if (Math.hypot(cell[k] - p.x, cell[k + 1] - p.y) <= reach) pixels += cell[k + 2];
        }
      }
    }
    return pixels * this.mpp;
  }

  /** The nearest place on a real trail: { edge, distance, gap } as TrailGraph.nearest. */
  nearestGood(p) {
    let best = null;
    this.course.graph.edges.forEach((edge, e) => {
      if (!this.good[e]) return;
      const distance = edge.project(p, 0, Infinity);
      const q = edge.pointAt(distance);
      const gap = Math.hypot(q.x - p.x, q.y - p.y);
      if (best === null || gap < best.gap) best = { edge: e, distance, gap };
    });
    return best ?? this.course.graph.nearest(p);
  }

  /** Which nodes can be reached from a node on the real trails. */
  reachable(from) {
    const seen = new Uint8Array(this.adjacent.length);
    const todo = [from];
    seen[from] = 1;
    while (todo.length) {
      const a = todo.pop();
      for (const { to } of this.adjacent[a]) {
        if (!seen[to]) {
          seen[to] = 1;
          todo.push(to);
        }
      }
    }
    return seen;
  }

  join(a, b, forward, backward, length) {
    const id = this.edgeLength.length;
    this.edgeLength.push(length);
    this.adjacent[a].push({ to: b, cost: forward, id });
    this.adjacent[b].push({ to: a, cost: backward, id });
  }

  /** The time to ski an edge, from its first node and from its last, in seconds. */
  edgeTimes(edge) {
    const c = this.course;
    let forward = 0;
    let backward = 0;
    const pts = edge.points;
    const step = Math.max(1, Math.floor(pts.length / 40));
    for (let i = step; i < pts.length + step - 1; i += step) {
      const a = pts[Math.min(i - step, pts.length - 1)];
      const b = pts[Math.min(i, pts.length - 1)];
      const meters = Math.hypot(b.x - a.x, b.y - a.y) * this.mpp;
      if (meters === 0) continue;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      // A bit off the trail line is still the trail; where an edge really leaves the trails it is slow.
      let trail = c.trailAt(mid.x, mid.y);
      if (trail === TrailType.NONE && this.onTrailAt(mid)) trail = TrailType.NARROW;
      const rise = c.elevation ? c.heightAt(b.x, b.y) - c.heightAt(a.x, a.y) : NaN;
      const grade = Number.isFinite(rise) ? Math.max(-12, Math.min(12, rise / meters * 100)) : 0;
      forward += meters / (c.speedKmh(trail, grade) / 3.6);
      backward += meters / (c.speedKmh(trail, -grade) / 3.6);
    }
    return [forward, backward];
  }

  /** The fastest ways from a node (or to it, when back), with the edge each way arrives by. */
  tree(node, back) {
    const key = back ? -1 - node : node;
    if (this.trees.has(key)) return this.trees.get(key);
    const size = this.adjacent.length;
    const cost = new Float64Array(size).fill(Infinity);
    const via = new Int32Array(size).fill(-1);
    const viaEdge = new Int32Array(size).fill(-1);
    cost[node] = 0;
    const heap = [[0, node]];
    while (heap.length > 0) {
      const [c, u] = popHeap(heap);
      if (c > cost[u]) continue;
      for (const { to, cost: forward, id } of this.adjacent[u]) {
        // Going back, the cost is that of the edge the other way round.
        const step = back ? this.adjacent[to].find((e) => e.id === id).cost : forward;
        const next = c + step;
        if (next < cost[to]) {
          cost[to] = next;
          via[to] = u;
          viaEdge[to] = id;
          pushHeap(heap, [next, to]);
        }
      }
    }
    const tree = { cost, via, viaEdge };
    this.trees.set(key, tree);
    return tree;
  }

  /** The edges of the way from the root of a tree to a node. */
  path(tree, node) {
    const edges = [];
    for (let u = node; tree.via[u] >= 0; u = tree.via[u]) edges.push(tree.viaEdge[u]);
    return edges;
  }

  /**
   * How good a leg is: route choice (another way, not much along the fastest, about as fast), and a way that is
   * neither straight along one trail nor far round. Also the edges of the fastest way.
   */
  leg(a, b) {
    const key = `${a}>${b}`;
    if (this.legs.has(key)) return this.legs.get(key);
    const from = this.tree(a, false);
    const to = this.tree(b, true);
    const best = from.cost[b];
    let result;
    if (!Number.isFinite(best)) {
      result = { ok: false };
    } else {
      const edges = this.path(from, b);
      const used = new Set(edges);
      // The junctions the fastest way passes, not counting where it starts and ends.
      const passes = new Set();
      for (let u = from.via[b]; u >= 0 && u !== a; u = from.via[u]) passes.add(u);
      const length = edges.reduce((sum, e) => sum + this.edgeLength[e], 0);
      const straight = this.meters(this.nodes[a], this.nodes[b]);
      const ways = [];
      for (let v = 0; v < this.adjacent.length; v++) {
        const via = from.cost[v] + to.cost[v];
        if (via <= best * 1.3 && !used.has(from.viaEdge[v])) ways.push([via, v]);
      }
      ways.sort((p, q) => p[0] - q[0]);
      let choice = 0;
      let ratio = Infinity;
      for (const [via, v] of ways.slice(0, 30)) {
        const there = this.path(from, v);
        const back = this.path(to, v);
        const thereSet = new Set(there);
        if (back.some((e) => thereSet.has(e))) continue;
        const all = [...there, ...back];
        const altLength = all.reduce((sum, e) => sum + this.edgeLength[e], 0);
        const shared = all.filter((e) => used.has(e)).reduce((sum, e) => sum + this.edgeLength[e], 0);
        if (altLength > 0 && shared / altLength < 0.45) {
          ratio = via / best;
          choice = ratio < 1.04 ? 1 : ratio < 1.12 ? 0.8 : ratio < 1.2 ? 0.45 : 0.2;
          break;
        }
      }
      const detour = length / Math.max(1, straight);
      const shape = detour < 1.08 ? 0.2 : detour < 1.9 ? 1 : detour < 2.6 ? 0.5 : 0;
      result = { ok: true, score: choice * 1.4 + shape * 0.6, time: best, edges: used, passes, detour, choice, length };
    }
    this.legs.set(key, result);
    return result;
  }

  /**
   * Whether a junction can take the next control (all the rules of a real course); its distance from the last
   * control in meters, or -1 if not.
   */
  allowed(c, state, plan) {
    const { k, count, here, before, part, points, chosen, lastMap } = state;
    const { average, strict, minimum, kind, lastControl, lastPoint, finish, runInMost, runInLeast } = plan;
    const last = k === count - 1;
    if (chosen.includes(c) || (!last && c === lastControl)) return this.no(plan, 1);
    const p = this.nodes[c];
    const length = this.meters(here, p);
    if (length < average * 0.25 * strict || length > average * ((kind.long[1] + 0.5) / strict)) return this.no(plan, 2);
    if (points.some((q) => this.meters(p, q) < minimum) || this.meters(p, finish) < (last ? runInLeast : minimum)) return this.no(plan, 3);
    const home = this.meters(p, finish);
    if (!last) {
      const toLast = this.meters(p, lastPoint);
      if (toLast < minimum || toLast > (count - 1 - k) * average * (1.7 / strict)) return this.no(plan, 4);
      if (lastMap && (cross(here, p, lastPoint, finish) || segmentDistance(lastPoint, here, p) < this.radius * 2.2)) return this.no(plan, 5);
      if (k === count - 2) {
        // The second last control: the leg on to the last one must work too.
        if (toLast < average * 0.25 * strict || angleBetween(here, p, lastPoint) < 50 * strict
          || angleBetween(p, lastPoint, finish) < 40 * strict) return this.no(plan, 6);
        let bad = false;
        for (let i = 1; i < part.length && !bad; i++) bad = cross(part[i - 1], part[i], p, lastPoint);
        for (let i = 0; i < part.length && !bad; i++) bad = segmentDistance(part[i], p, lastPoint) < this.radius * 2.2;
        if (bad) return this.no(plan, 7);
      }
    }
    // A short run-in from the last control to the finish, as at a real race.
    if (last && (home > runInMost / strict || home < runInLeast)) return this.no(plan, 8);
    // Not back the way you came: the next leg turns at least 50° away from the one before.
    if (before && angleBetween(before, here, p) < 50 * strict) return this.no(plan, 9);
    // No control on the way: the leg keeps well clear of the other controls, and the control of the legs.
    if (part.slice(0, -1).some((q) => segmentDistance(q, here, p) < this.radius * 2.2)) return this.no(plan, 10);
    let onLeg = false;
    for (let i = 1; i < part.length - 1 && !onLeg; i++) {
      onLeg = segmentDistance(p, part[i - 1], part[i]) < this.radius * 2.2;
    }
    if (onLeg) return this.no(plan, 11);
    // No legs crossing each other on the same map (legs on different maps are never seen together).
    let crossed = false;
    for (let i = 1; i < part.length - 1 && !crossed; i++) crossed = cross(part[i - 1], part[i], here, p);
    if (crossed) return this.no(plan, 12);
    // The last leg and the run-in to the finish must not cross the others either.
    if (last) {
      const run = part.concat([p]);
      let home = false;
      for (let i = 1; i < run.length - 1 && !home; i++) home = cross(run[i - 1], run[i], p, finish);
      if (home) return this.no(plan, 13);
    }
    return length;
  }

  /** Turns a junction down (see allowed); which rule did is counted when planner.debugWhy is set, for tuning. */
  no(plan, why) {
    if (plan.why) plan.why[why] = (plan.why[why] ?? 0) + 1;
    return -1;
  }

  /** True if some junction can take the control after a control at c (see allowed). */
  anyAllowed(c, state, plan) {
    const p = this.nodes[c];
    const part = state.exchange ? [p] : state.part.concat([p]);
    const next = { ...state, k: state.k + 1, here: p, before: state.here, part, points: state.points.concat([p]),
      chosen: state.chosen.concat([c]), lastMap: !plan.exchanges.some((e) => e >= state.k + 1), exchange: false };
    for (const d of this.candidates) if (this.allowed(d, next, plan) >= 0) return true;
    return false;
  }

  /** One course made by choosing control after control, with some chance in it; null if it got stuck. */
  attempt(rng, kind, count, average, strict, exchanges = []) {
    const minimum = Math.max(this.radius * 4 * this.mpp, 50);
    // A short run-in as at a real race; where no junction is that near the finish (a finish out at the edge of
    // the trails), as short as the map allows.
    // The run-in may be shorter than the least distance between controls: only clear of the finish circle.
    const runInLeast = Math.max(kind.runIn[0], this.radius * 2.5 * this.mpp);
    const nearest = this.nearestToFinish(runInLeast);
    const runInMost = Math.max(kind.runIn[2], nearest * 1.35);
    const runInUsual = Math.max(kind.runIn[1], nearest * 1.1);
    const start = this.nodes[this.start];
    const finish = this.nodes[this.finish];
    const chosen = [];
    const points = [start];
    // Where the part on the map now starts in points: only its own legs are seen together on one map.
    let partStart = 0;
    const arena = { x: (start.x + finish.x) / 2, y: (start.y + finish.y) / 2 };
    // The junctions the fastest ways of the legs so far pass: a later control there would be on their way.
    const passed = new Set();
    const [shortShare, middleShare] = kind.legs;
    let current = this.start;
    let score = 0;
    let total = 0;
    // The last control is chosen first, as a course setter plans the run-in: near the finish, about as far as
    // at a real race. The course is then laid towards it, so the last legs fit.
    let lastControl = -1;
    let lastValue = -Infinity;
    for (const c of this.candidates) {
      const p = this.nodes[c];
      const home = this.meters(p, finish);
      if (home < runInLeast || home > runInMost / strict || this.meters(p, start) < minimum) continue;
      const value = 2 * Math.exp(-(((home - runInUsual) / runInUsual) ** 2)) + rng() * 0.5;
      if (value > lastValue) {
        lastValue = value;
        lastControl = c;
      }
    }
    if (lastControl < 0) return this.fail('ingen sista kontroll');
    const lastPoint = this.nodes[lastControl];
    const plan = { average, strict, minimum, kind, lastControl, lastPoint, finish, runInMost, runInLeast, exchanges, why: this.debugWhy };
    for (let k = 0; k < count; k++) {
      const last = k === count - 1;
      const exchange = exchanges.includes(k);
      const part = points.slice(partStart);
      const here = this.nodes[current];
      const before = points.length > 1 ? points[points.length - 2] : null;
      // A leg length to aim for: short, middle or long, as on a real course of the kind; the first leg not short.
      const pick = rng();
      const size = k === 0 ? kind.first
        : pick < shortShare ? kind.short : pick < shortShare + middleShare ? 1 : kind.long[0] + rng() * (kind.long[1] - kind.long[0]);
      const target = average * size * (0.85 + rng() * 0.3);
      const options = [];
      // On the last map the run-in is already planned: no leg may cross it.
      const lastMap = !exchanges.some((e) => e >= k);
      const state = { k, count, here, before, part, points, chosen, lastMap, exchange };
      for (const c of (last ? [lastControl] : this.candidates)) {
        const length = this.allowed(c, state, plan);
        if (length < 0) continue;
        const p = this.nodes[c];
        const home = this.meters(p, finish);
        // The third last control: there must be a second last one that leads on to the last.
        if (k === count - 3 && !this.anyAllowed(c, state, plan)) continue;
        const fit = Math.exp(-(((length - target) / (average * 0.45)) ** 2));
        const onWay = passed.has(c) ? 1.5 : 0;
        // The map is exchanged a little towards the arena (on the real long races it is often out in the terrain).
        const atArena = exchange ? 1.5 * Math.exp(-((this.meters(p, arena) / average) ** 2)) : 0;
        const runIn = last ? 2 * Math.exp(-(((home - runInUsual) / runInUsual) ** 2)) : 0;
        // Heading home in time: a control much further from the last one than the legs left can take is worse.
        const legsLeft = count - 1 - k;
        const homing = legsLeft > 0 ? Math.max(0, this.meters(p, lastPoint) / (legsLeft * average) - 0.9) * 2 : 0;
        options.push({ c, length, cheap: fit + rng() * 0.5 - onWay + atArena + runIn - homing });
      }
      if (options.length === 0) return this.fail(`inga kontroller ${k}/${count}`);
      options.sort((p, q) => q.cheap - p.cheap);
      const looked = options.slice(0, CLOSE_LOOK).map((o) => ({ ...o, leg: this.leg(current, o.c) }))
        .filter((o) => o.leg.ok);
      if (looked.length === 0) return this.fail('ingen väg');
      const previous = k > 0 ? this.leg(chosen.length > 1 ? chosen[chosen.length - 2] : this.start, current) : null;
      for (const o of looked) {
        o.value = o.cheap + o.leg.score;
        // The next leg should not start along the way just skied.
        if (previous) {
          const sharedEdges = [...o.leg.edges].filter((e) => previous.edges.has(e)).length;
          o.value -= Math.min(1, sharedEdges / Math.max(1, o.leg.edges.size)) * 1.2;
        }
        // Nor should its fastest way go through another control.
        if (chosen.some((c) => o.leg.passes.has(c)) || o.leg.passes.has(this.finish)) o.value -= 1.5;
      }
      looked.sort((p, q) => q.value - p.value);
      const next = looked[Math.min(looked.length - 1, Math.floor(rng() * rng() * 3))];
      chosen.push(next.c);
      points.push(this.nodes[next.c]);
      for (const node of next.leg.passes) passed.add(node);
      if (exchange) {
        // A new map: the next part starts at this control.
        // The ways of the legs before stay in the terrain: a control there is still on their way.
        partStart = points.length - 1;
      }
      score += next.value;
      total += next.length;
      current = next.c;
    }
    const home = this.leg(current, this.finish);
    if (!home.ok) return this.fail('ingen väg i mål');
    if (chosen.some((c) => home.passes.has(c))) score -= 1.5;
    total += this.meters(this.nodes[current], finish);
    // About the length asked for, legs that do not cross each other too often, and the map well used.
    const wanted = average * (count + 1);
    score -= Math.abs(total - wanted) / wanted * count * 0.8;
    const all = points.concat([finish]);
    const ends = [0, ...exchanges.map((e) => e + 1), all.length - 1];
    for (let i = 1; i < ends.length; i++) if (crossings(all.slice(ends[i - 1], ends[i] + 1)) > 0) return this.fail('korsar');
    const cells = new Set(points.map((q) => `${Math.floor(q.x * this.mpp / average)},${Math.floor(q.y * this.mpp / average)}`));
    score += cells.size * 0.15;
    return { controls: chosen, score };
  }
}

/**
 * Measures a course the way the course setter sees it, for comparing the courses it lays with real ones: the
 * length, the legs (how long, how much they vary), route choice, how far round the fastest ways go, how sharply
 * the course turns, legs crossing, legs along the way just skied or through other controls, and how much of
 * the map is used.
 */
export function measureLayout(course, layout) {
  const planner = new Planner(course);
  const n = course.graph.nodes.length;
  const nearestNode = (p) => {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      if (planner.adjacent[i].length === 0) continue;
      const d = Math.hypot(planner.nodes[i].x - p.x, planner.nodes[i].y - p.y);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  };
  const ids = [planner.start, ...layout.controls.map(nearestNode), planner.finish];
  const points = [layout.start, ...layout.controls, layout.finish];
  const lengths = [];
  const legs = [];
  for (let i = 1; i < ids.length; i++) {
    lengths.push(planner.meters(points[i - 1], points[i]));
    legs.push(planner.leg(ids[i - 1], ids[i]));
  }
  const km = lengths.reduce((a, b) => a + b, 0) / 1000;
  const average = km * 1000 / lengths.length;
  const ok = legs.filter((l) => l.ok);
  const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN);
  const angles = [];
  for (let i = 1; i < points.length - 1; i++) angles.push(angleBetween(points[i - 1], points[i], points[i + 1]));
  let shared = 0;
  let through = 0;
  for (let i = 1; i < legs.length; i++) {
    if (!legs[i].ok || !legs[i - 1].ok) continue;
    const s = [...legs[i].edges].filter((e) => legs[i - 1].edges.has(e)).length;
    shared += s / Math.max(1, legs[i].edges.size);
  }
  legs.forEach((l, i) => {
    if (l.ok && ids.some((c, j) => j !== i && j !== i + 1 && j > 0 && j < ids.length - 1 && l.passes.has(c))) through++;
  });
  const exchanges = layout.mapExchanges ?? [];
  const ends = [0, ...exchanges.map((e) => e + 1), points.length - 1];
  let crossed = 0;
  for (let i = 1; i < ends.length; i++) crossed += crossings(points.slice(ends[i - 1], ends[i] + 1));
  const arena = { x: (layout.start.x + layout.finish.x) / 2, y: (layout.start.y + layout.finish.y) / 2 };
  const sd = Math.sqrt(mean(lengths.map((l) => (l - average) ** 2)));
  return {
    km: +km.toFixed(2), controls: layout.controls.length, maps: ends.length - 1,
    averageLeg: Math.round(average), longestLeg: Math.round(Math.max(...lengths)),
    legSpread: +(sd / average).toFixed(2),
    shortLegs: +(lengths.filter((l) => l < average * 0.7).length / lengths.length).toFixed(2),
    longLegs: +(lengths.filter((l) => l > average * 1.3).length / lengths.length).toFixed(2),
    routeChoice: +mean(ok.map((l) => l.choice)).toFixed(2),
    goodChoice: +(ok.filter((l) => l.choice >= 0.8).length / Math.max(1, ok.length)).toFixed(2),
    detour: +mean(ok.map((l) => l.detour)).toFixed(2),
    sharpTurns: +(angles.filter((a) => a < 50).length / Math.max(1, angles.length)).toFixed(2),
    turn: Math.round(mean(angles)),
    sharedWithLast: +(shared / Math.max(1, legs.length - 1)).toFixed(2),
    throughControls: through, crossings: crossed,
    farthest: Math.round(Math.max(...points.map((p) => planner.meters(p, arena)))),
    runIn: Math.round(lengths[lengths.length - 1]),
    firstLeg: +(lengths[0] / average).toFixed(2),
    exchangeFromArena: exchanges.length ? Math.round(mean(exchanges.map((e) => planner.meters(points[e + 1], arena)))) : null,
    cells: new Set(points.map((q) => `${Math.floor(q.x * planner.mpp / 500)},${Math.floor(q.y * planner.mpp / 500)}`)).size,
  };
}

function angleBetween(before, here, next) {
  const a = Math.atan2(before.y - here.y, before.x - here.x);
  const b = Math.atan2(next.y - here.y, next.x - here.x);
  let d = Math.abs(a - b) * 180 / Math.PI;
  if (d > 180) d = 360 - d;
  return d;
}

function segmentDistance(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
}

/** How many times legs that do not follow each other cross. */
function crossings(points) {
  let count = 0;
  for (let i = 1; i < points.length; i++) {
    for (let j = i + 2; j < points.length; j++) {
      if (cross(points[i - 1], points[i], points[j - 1], points[j])) count++;
    }
  }
  return count;
}

function cross(a, b, c, d) {
  const side = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

function pushHeap(heap, item) {
  heap.push(item);
  let i = heap.length - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent][0] <= heap[i][0]) break;
    [heap[parent], heap[i]] = [heap[i], heap[parent]];
    i = parent;
  }
}

function popHeap(heap) {
  const top = heap[0];
  const last = heap.pop();
  if (heap.length > 0) {
    heap[0] = last;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let m = i;
      if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
      if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
      if (m === i) break;
      [heap[m], heap[i]] = [heap[i], heap[m]];
      i = m;
    }
  }
  return top;
}

// ------------------------------------------------------------------------------------------- chance

/** Numbers between 0 and 1 that come in the same order for the same seed. */
export function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The numbers 0 … n-1 in an order given by the chance. */
function shuffled(n, rng) {
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

// ------------------------------------------------------------------------------------------- the preview

/** A picture of the course on its map for the course list, at most `width` pixels wide. */
export function drawPreview(course, canvas, width = 800, allParts = false) {
  const scale = Math.min(1, width / course.width);
  canvas.width = Math.round(course.width * scale);
  canvas.height = Math.round(course.height * scale);
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  g.drawImage(course.map, 0, 0, course.width, course.height);
  const { start, controls, finish, controlRadius: r, finishRadius } = course.layout;
  const line = Math.max(3.5 / scale, r * 0.16);
  g.strokeStyle = 'rgb(177, 97, 254)';
  g.fillStyle = 'rgb(177, 97, 254)';
  g.lineWidth = line;
  const stops = [start, ...controls, finish];
  // A course on several maps: the first map's part clear, the others faint, as the first map is what one gets.
  const firstEnd = (course.layout.mapExchanges ?? [])[0];
  const faint = (stop) => !allParts && firstEnd !== undefined && stop > firstEnd + 1;
  const alphaFor = (stop) => (faint(stop) ? 0.3 : 1);
  const gapAt = (i) => (i === 0 ? r * 1.35 : i === stops.length - 1 ? finishRadius : r) + line;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1];
    const b = stops[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d <= gapAt(i - 1) + gapAt(i)) continue;
    const ux = (b.x - a.x) / d;
    const uy = (b.y - a.y) / d;
    g.globalAlpha = alphaFor(i);
    g.beginPath();
    g.moveTo(a.x + ux * gapAt(i - 1), a.y + uy * gapAt(i - 1));
    g.lineTo(b.x - ux * gapAt(i), b.y - uy * gapAt(i));
    g.stroke();
  }
  g.globalAlpha = 1;
  const angle = Math.atan2((controls[0] ?? finish).y - start.y, (controls[0] ?? finish).x - start.x);
  g.beginPath();
  for (let k = 0; k < 3; k++) {
    const a = angle + k * 2 * Math.PI / 3;
    g[k === 0 ? 'moveTo' : 'lineTo'](start.x + Math.cos(a) * r * 1.35, start.y + Math.sin(a) * r * 1.35);
  }
  g.closePath();
  g.stroke();
  const ring = (p, radius) => {
    g.beginPath();
    g.arc(p.x, p.y, radius, 0, 2 * Math.PI);
    g.stroke();
  };
  // Rings at least a few pixels large, so the course is easy to see in a small picture.
  const shown = Math.max(r, 9 / scale);
  controls.forEach((p, i) => {
    g.globalAlpha = alphaFor(i + 1);
    ring(p, shown);
  });
  // Map exchanges: a finish ring with a start triangle in it, as on the maps.
  for (const e of course.layout.mapExchanges ?? []) {
    const p = controls[e];
    g.globalAlpha = alphaFor(e + 1);
    const big = Math.max(finishRadius, shown * 1.2);
    ring(p, big);
    g.beginPath();
    for (let k = 0; k < 3; k++) {
      const a = -Math.PI / 2 + k * 2 * Math.PI / 3;
      g[k === 0 ? 'moveTo' : 'lineTo'](p.x + Math.cos(a) * big * 0.6, p.y + Math.sin(a) * big * 0.6);
    }
    g.closePath();
    g.stroke();
  }
  g.globalAlpha = alphaFor(stops.length - 1);
  ring(finish, Math.max(finishRadius, shown * 1.2));
  ring(finish, Math.max(finishRadius, shown * 1.2) * 0.7);
  g.font = `bold ${Math.round(Math.max(r * 1.4, 22 / scale))}px system-ui, sans-serif`;
  g.textAlign = 'left';
  g.textBaseline = 'bottom';
  controls.forEach((p, i) => {
    g.globalAlpha = alphaFor(i + 1);
    g.fillText(String(i + 1), p.x + shown * 0.8, p.y - shown * 0.8);
  });
  g.globalAlpha = 1;
}
