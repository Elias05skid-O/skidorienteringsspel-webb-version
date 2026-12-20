// A course turned the other way round, left to right, so it is harder to know it again: the map, the trails,
// the heights, the trail network and the course itself. Everything else reads the course as usual.
import { TrailGraph } from './trailGraph.js';

const mirrored = new WeakMap();

/** The course mirrored left to right; the same answer for the same course. */
export function mirrorCourse(course) {
  if (!mirrored.has(course)) mirrored.set(course, makeMirror(course));
  return mirrored.get(course);
}

function makeMirror(course) {
  const W = course.width;
  // Map pixel x becomes W - 1 - x, so the trail at a point is where it was, only on the other side.
  const flipX = (x) => W - 1 - x;
  const flip = (p) => ({ x: flipX(p.x), y: p.y });
  // Everything not set here, such as the speeds, is read from the course itself.
  const m = Object.create(course);
  m.map = mirrorImage(course.map, W);
  let detail = null;
  Object.defineProperty(m, 'detail', {
    get() {
      // The sharper map comes a while after the course; mirrored once it is there.
      if (!detail && course.detail) detail = mirrorImage(course.detail, W);
      return detail;
    },
  });
  m.trailTypes = new Uint8Array(course.trailTypes.length);
  for (let y = 0; y < course.height; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) m.trailTypes[row + x] = course.trailTypes[row + W - 1 - x];
  }
  const layout = course.layout;
  m.layout = { ...layout, start: flip(layout.start), finish: flip(layout.finish), controls: layout.controls.map(flip) };
  m.graph = new TrailGraph({
    nodes: course.graph.nodes.map((n) => [flipX(n.x), n.y]),
    edges: course.graph.edges.map((e) => [e.from, e.to, e.points.flatMap((p) => [flipX(p.x), p.y])]),
  });
  m.heightAt = (x, y) => course.heightAt(flipX(x), y);
  return m;
}

/** The image mirrored, moved one map pixel as the points are (W - 1 - x); mapWidth: the course's width. */
function mirrorImage(image, mapWidth) {
  const width = image.width;
  const height = image.height;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  g.translate(width - width / mapWidth, 0);
  g.scale(-1, 1);
  g.drawImage(image, 0, 0, width, height);
  return canvas;
}
