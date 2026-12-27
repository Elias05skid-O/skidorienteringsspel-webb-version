// How a place looks in 3D: the kind of trees, how dense the forest is, the snow and the sky. Made from pictures
// of the place (such as frames from films of races there); a course without a place of its own gets DEFAULT.
// spacing: meters between the trees on each kind of ground on the map (0: no trees), by Ground in world.js:
// forest, open land, rough open land, slow, walk and fight (the greens), marsh, water, paved, buildings, lines,
// private land (olive green: gardens).

const DEFAULT = {
  name: 'Vinterskog',
  trees: { spruce: 0.6, pine: 0.4 },
  treeHeight: [7, 16],
  spacing: [6, 0, 22, 4.5, 3.5, 2.8, 12, 0, 0, 0, 6, 22, 0],
  snow: {
    forest: [238, 242, 247],
    open: [246, 248, 251],
    lake: [232, 238, 245],
    marsh: [232, 238, 244],
    marshStripe: [218, 228, 238],
    yard: [244, 246, 249],
    road: [196, 192, 190],
    gravel: [178, 168, 152],
    trailEdge: [235, 239, 245],
    groomed: [222, 229, 237],
  },
  sky: { top: 0x8fb4d9, horizon: 0xdfe8f1, fog: 0xdde5ee, fogNear: 60, fogFar: 320, sun: 0xfff1dc, sunHeight: 0.35 },
};

/**
 * Arvidsjaur: sparse, tall and slender pines on sandy heaths, with heather and grass through thin snow, in the
 * far north (a low winter sun). From films of the Svenska cupen sprint there in 2026.
 */
const ARVIDSJAUR = {
  ...DEFAULT,
  name: 'Arvidsjaur',
  trees: { pine: 0.85, spruce: 0.15 },
  treeHeight: [9, 17],
  spacing: [8.5, 0, 25, 5.5, 4.5, 3.5, 14, 0, 0, 0, 8.5, 25, 0],
  sky: { ...DEFAULT.sky, sunHeight: 0.18, fogFar: 360 },
};

const PLACES = [
  { courses: /^svenska-2026-[hd]21-sprint-2026-11-29$/, look: ARVIDSJAUR },
];

/** The look of the place of a course. */
export function placeOf(courseId) {
  const place = PLACES.find((p) => p.courses.test(courseId ?? ''));
  return place ? place.look : DEFAULT;
}
