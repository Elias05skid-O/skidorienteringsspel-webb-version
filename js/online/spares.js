// Reservutrustning: places on the map where a player with a broken pole or ski gets new ones, just by passing.
// The leader picks them at the start, the same for everyone: on trails near the course, apart from each other
// and from the controls.

export const SPARE_RULES = {
  /** How many there are. */
  count: 3,
  /** How close one must pass to get new equipment, in meters. */
  reachMeters: 8,
  /** They lie on a trail at most this far from the course lines, in meters … */
  nearCourseMeters: 80,
  /** … at least this far from the start, the controls and the finish … */
  awayFromControlsMeters: 40,
  /** … and, if the course allows, at least this far from each other. */
  apartMeters: 250,
};

/**
 * The IOF ski-O symbols (ISSkiOM 2019), in millimetres on the printed map: 720.1 Equipment deposit – precise
 * location, a dot 2 mm across on the trail; and 720.2 – approximate location, a fork 10 mm high drawn with a
 * 0.5 mm line beside it. The fork as an SVG path, from the foot of its handle (y down), and where that foot sits
 * from the dot's middle.
 */
export const SPARE_SYMBOL = {
  /** The purple the symbol has on printed ski-O maps, darker and redder than the game's course lines. */
  color: 'rgb(165, 25, 125)',
  dotMm: 2,
  forkLineMm: 0.5,
  forkPath: 'M0 0L5.6-8.76M3.62-10C0.6-5.2 4.6-1.6 7.48-7.52',
  forkFrom: { x: 1.6, y: 2.2 },
};

/** The two symbols together as a small SVG, for lists: the dot, and the fork beside it. */
export function spareSymbolSvg(size = 44) {
  const { color, dotMm, forkLineMm, forkPath, forkFrom } = SPARE_SYMBOL;
  return `<svg viewBox="-1.5 -8.5 11 11" width="${size}" height="${size}" aria-hidden="true">
    <circle cx="0" cy="0" r="${dotMm / 2}" fill="${color}"/>
    <path d="${forkPath}" transform="translate(${forkFrom.x} ${forkFrom.y})" fill="none" stroke="${color}"
      stroke-width="${forkLineMm}" stroke-linecap="round"/></svg>`;
}

/** How often along the trails a place is tried, in meters. */
const STEP_METERS = 15;

/**
 * Picks the places: [{ x, y }] in map pixels.
 * @param course the loaded course: { layout, graph, metersPerPixel, width, height }
 */
export function chooseSpares(course, random = Math.random) {
  const m = course.metersPerPixel;
  const { start, controls, finish } = course.layout;
  const stops = [start, ...controls, finish];
  const near = SPARE_RULES.nearCourseMeters / m;
  const away = SPARE_RULES.awayFromControlsMeters / m;
  const candidates = [];
  for (const edge of course.graph?.edges ?? []) {
    for (let along = 0; along <= edge.length; along += STEP_METERS / m) {
      const p = edge.pointAt(along);
      if (p.x < 0 || p.y < 0 || p.x > course.width || p.y > course.height) continue;
      if (stops.some((s) => Math.hypot(p.x - s.x, p.y - s.y) < away)) continue;
      let gap = Infinity;
      for (let i = 1; i < stops.length; i++) gap = Math.min(gap, distanceToSegment(p, stops[i - 1], stops[i]));
      if (gap <= near) candidates.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
    }
  }
  // Without trails near the course: on the course lines, between the controls.
  if (candidates.length < SPARE_RULES.count) {
    for (let i = 1; i < stops.length; i++) {
      for (const share of [0.35, 0.65]) {
        const a = stops[i - 1];
        const b = stops[i];
        candidates.push({ x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share });
      }
    }
  }
  // Picked at random, as far apart as the course allows.
  const chosen = [];
  for (let apart = SPARE_RULES.apartMeters / m; chosen.length < SPARE_RULES.count && apart > 1; apart /= 2) {
    const left = candidates.filter((c) => chosen.every((s) => Math.hypot(c.x - s.x, c.y - s.y) >= apart));
    while (chosen.length < SPARE_RULES.count && left.length > 0) {
      const pick = left.splice(Math.floor(random() * left.length), 1)[0];
      if (chosen.every((s) => Math.hypot(pick.x - s.x, pick.y - s.y) >= apart)) chosen.push(pick);
    }
  }
  return chosen;
}

/** The spare place within reach of this point, or null. */
export function spareAt(spares, at, metersPerPixel) {
  const reach = SPARE_RULES.reachMeters / metersPerPixel;
  return spares.find((s) => Math.hypot(s.x - at.x, s.y - at.y) <= reach) ?? null;
}

function distanceToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
