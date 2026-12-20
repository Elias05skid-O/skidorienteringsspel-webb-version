// Help to follow a trail when skiing freely: on a trail, steering roughly along it bends the direction so the
// skier follows the trail, also round bends and the way the stick points at junctions. Steering clearly away
// from the trail leaves it as usual. As TrailAssist.java in the Mac game.
import { Edge } from './trailGraph.js';

/** How near a trail the skier must be for the help, in meters. */
const CAPTURE_METERS = 7;
/** Steering at most this far from the trail's direction starts following it, in degrees … */
const START_DEGREES = 40;
/** … and while following, this far keeps following (so a slight wobble does not drop the trail). */
const KEEP_DEGREES = 60;
/** How far ahead along the trail the direction aims, in meters: smooths the bends. */
const AHEAD_METERS = 6;
/** How strongly the skier is pulled in towards the middle of the trail. */
const PULL = 0.6;

const DEG = Math.PI / 180;

export class TrailAssist {
  /**
   * @param graph the trails (TrailGraph)
   * @param metersPerPixel the map's scale
   */
  constructor(graph, metersPerPixel) {
    this.graph = graph;
    this.capture = CAPTURE_METERS / metersPerPixel;
    this.ahead = AHEAD_METERS / metersPerPixel;
    this.following = false;
    this.cell = Math.max(8, this.capture * 2);
    this.cells = new Map();
    /** The trails' stretches, and lines added later (addLine). */
    this.lines = [];
    graph.edges.forEach((edge) => this.addEdge(edge));
  }

  addEdge(edge) {
    const e = this.lines.length;
    this.lines.push(edge);
    for (let i = 1; i < edge.points.length; i++) this.index(e, i, edge.points[i - 1], edge.points[i]);
  }

  /** A trail made during the race, such as one a gadget makes: [x0, y0, x1, y1, …] in map pixels. */
  addLine(flat) {
    if (flat.length >= 4) this.addEdge(new Edge(-1, -1, flat));
  }

  /** Puts a stretch of trail in the cells it passes, so the nearby ones are quick to find. */
  index(e, i, a, b) {
    const x0 = Math.floor(Math.min(a.x, b.x) / this.cell);
    const x1 = Math.floor(Math.max(a.x, b.x) / this.cell);
    const y0 = Math.floor(Math.min(a.y, b.y) / this.cell);
    const y1 = Math.floor(Math.max(a.y, b.y) / this.cell);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const key = `${x},${y}`;
        if (!this.cells.has(key)) this.cells.set(key, []);
        this.cells.get(key).push([e, i]);
      }
    }
  }

  nearby(p) {
    const cx = Math.floor(p.x / this.cell);
    const cy = Math.floor(p.y / this.cell);
    const found = [];
    for (let x = cx - 1; x <= cx + 1; x++) {
      for (let y = cy - 1; y <= cy + 1; y++) found.push(...(this.cells.get(`${x},${y}`) ?? []));
    }
    return found;
  }

  /**
   * The direction to ski in.
   * @param at where the skier is, in map pixels
   * @param dirX the direction steered, a unit vector on the map (0, 0 = not steering)
   * @returns { x, y }: along the trail when steering roughly along one, else the direction steered
   */
  direction(at, dirX, dirY) {
    if (dirX === 0 && dirY === 0) {
      this.following = false;
      return { x: dirX, y: dirY };
    }
    const limit = Math.cos((this.following ? KEEP_DEGREES : START_DEGREES) * DEG);
    let best = null;
    for (const [e, i] of this.nearby(at)) {
      const edge = this.lines[e];
      const a = edge.points[i - 1];
      const b = edge.points[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lengthSquared = dx * dx + dy * dy;
      if (lengthSquared === 0) continue;
      const t = Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / lengthSquared));
      const near = { x: a.x + dx * t, y: a.y + dy * t };
      const gap = Math.hypot(near.x - at.x, near.y - at.y);
      if (gap > this.capture) continue;
      // Along the trail the way the skier steers, aiming a bit ahead so bends are followed smoothly.
      const forward = dx * dirX + dy * dirY >= 0 ? 1 : -1;
      const along = edge.distances[i - 1] + t * Math.sqrt(lengthSquared);
      const target = edge.pointAt(along + forward * this.ahead);
      let tx = target.x - near.x;
      let ty = target.y - near.y;
      let length = Math.hypot(tx, ty);
      if (length < this.ahead * 0.3) {
        // At the end of the stretch: its own direction.
        tx = dx * forward;
        ty = dy * forward;
        length = Math.sqrt(lengthSquared);
      }
      tx /= length;
      ty /= length;
      const match = tx * dirX + ty * dirY;
      if (match < limit) continue;
      // The best stretch points most like the stick; nearer ones win a little at junctions.
      const score = match - 0.2 * gap / this.capture;
      if (!best || score > best.score) best = { score, tx, ty, near, gap };
    }
    if (!best) {
      this.following = false;
      return { x: dirX, y: dirY };
    }
    this.following = true;
    // Pulled in towards the middle of the trail, more the further out the skier is.
    const pull = best.gap > 0 ? PULL * Math.min(1, best.gap / this.capture) / best.gap : 0;
    const x = best.tx + (best.near.x - at.x) * pull;
    const y = best.ty + (best.near.y - at.y) * pull;
    const length = Math.hypot(x, y);
    return { x: x / length, y: y / length };
  }
}
