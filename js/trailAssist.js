// Help to follow a trail when skiing freely: on a trail, steering roughly along it bends the direction so the
// skier follows the trail, also round bends and the way the stick points at junctions. Steering clearly away
// from the trail leaves it as usual. As TrailAssist.java in the Mac game.
import { Edge } from './trailGraph.js';

/** How near a trail the skier must be for the help, in meters. */
const CAPTURE_METERS = 7;
/** Steering at most this far from the trail's direction starts following it, in degrees … */
const START_DEGREES = 38;
/** … and while following, this far keeps following (so a slight wobble does not drop the trail). */
const KEEP_DEGREES = 60;
/** The trail's direction is judged over this far ahead, in meters: long enough that the small steps of the
 * drawn trail do not count. */
const JUDGE_METERS = 8;
/** The skier aims at the middle of the trail this far ahead, in meters: shorter follows the trail more exactly,
 * longer is smoother. */
const AIM_METERS = 5;
/** Where aiming does not work (a stretch that turns back near a junction), the skier goes along the trail's
 * direction and is pulled in towards its middle this strongly instead. */
const PULL = 0.6;
/** Aiming is used only when the aim is at most this far from the trail's direction, in degrees. */
const AIM_DEGREES = 60;
/**
 * On the wide trails the help is a little stronger, so they are a little easier to follow than the narrow ones:
 * it takes the skier from a bit further out, follows when steering a bit further away from the trail's
 * direction, and pulls back to the middle a bit harder. Steering clearly off still leaves the trail, so one can
 * cut corners from them. The narrow trails keep the help above.
 */
const WIDE = { captureMeters: 10, startDegrees: 42, keepDegrees: 72, pull: 0.85 };
/**
 * Steering a new way (a new key, the stick turned this far, in degrees) while following a trail is judged as
 * starting again (START_DEGREES): so a diagonal key, 45° off the trail, always cuts out from it, also a wide one.
 * The wider KEEP_DEGREES hold only while the same way is held, so the trail may bend under the skier.
 */
const NEW_WAY_DEGREES = 15;
/** A share of the points along a stretch that must be on wide trail for it to count as wide. */
const WIDE_SHARE = 0.6;

const DEG = Math.PI / 180;

export class TrailAssist {
  /**
   * @param graph the trails (TrailGraph)
   * @param metersPerPixel the map's scale
   * @param course the course, to know which stretches are wide trail (left out: none are)
   */
  constructor(graph, metersPerPixel, course = null) {
    this.graph = graph;
    this.course = course;
    this.capture = CAPTURE_METERS / metersPerPixel;
    this.wideCapture = WIDE.captureMeters / metersPerPixel;
    this.judge = JUDGE_METERS / metersPerPixel;
    this.aim = AIM_METERS / metersPerPixel;
    this.following = false;
    this.cell = Math.max(8, this.wideCapture * 2);
    this.cells = new Map();
    /** The trails' stretches, and lines added later (addLine). */
    this.lines = [];
    graph.edges.forEach((edge) => this.addEdge(edge));
  }

  addEdge(edge) {
    const e = this.lines.length;
    this.lines.push(edge);
    let wide = 0;
    if (this.course) for (const p of edge.points) if (this.course.trailAt(p.x, p.y).key === 'wide') wide++;
    edge.wide = edge.points.length > 0 && wide / edge.points.length >= WIDE_SHARE;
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
    const sameWay = this.following && this.steered
      && dirX * this.steered.x + dirY * this.steered.y >= Math.cos(NEW_WAY_DEGREES * DEG);
    this.steered = { x: dirX, y: dirY };
    const limit = Math.cos((sameWay ? KEEP_DEGREES : START_DEGREES) * DEG);
    const wideLimit = Math.cos((sameWay ? WIDE.keepDegrees : WIDE.startDegrees) * DEG);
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
      const capture = edge.wide ? this.wideCapture : this.capture;
      if (gap > capture) continue;
      // Along the trail the way the skier steers, aiming a bit ahead so bends are followed smoothly.
      const forward = dx * dirX + dy * dirY >= 0 ? 1 : -1;
      const along = edge.distances[i - 1] + t * Math.sqrt(lengthSquared);
      const ahead = edge.pointAt(along + forward * this.judge);
      let tx = ahead.x - near.x;
      let ty = ahead.y - near.y;
      let length = Math.hypot(tx, ty);
      if (length < this.judge * 0.3) {
        // At the end of the stretch: its own direction.
        tx = dx * forward;
        ty = dy * forward;
        length = Math.sqrt(lengthSquared);
      }
      tx /= length;
      ty /= length;
      // Whether the trail goes the way steered is judged by the trail's own direction …
      const match = tx * dirX + ty * dirY;
      if (match < (edge.wide ? wideLimit : limit)) continue;
      // The best stretch points most like the stick; nearer ones win a little at junctions.
      const score = match - 0.2 * gap / capture;
      // … but the skier aims at the middle of the trail a bit ahead, which brings the skier back onto it.
      if (!best || score > best.score) best = { score, tx, ty, near, gap, edge, along, forward, capture };
    }
    if (!best) {
      this.following = false;
      return { x: dirX, y: dirY };
    }
    this.following = true;
    const aim = best.edge.pointAt(best.along + best.forward * this.aim);
    const ax = aim.x - at.x;
    const ay = aim.y - at.y;
    const aimLength = Math.hypot(ax, ay);
    if (aimLength > this.aim * 0.5 && (ax * best.tx + ay * best.ty) / aimLength >= Math.cos(AIM_DEGREES * DEG)) {
      return { x: ax / aimLength, y: ay / aimLength };
    }
    // Along the trail's direction, pulled in towards its middle the more the further out the skier is.
    const strength = best.edge.wide ? WIDE.pull : PULL;
    const pull = best.gap > 0 ? strength * Math.min(1, best.gap / best.capture) / best.gap : 0;
    const x = best.tx + (best.near.x - at.x) * pull;
    const y = best.ty + (best.near.y - at.y) * pull;
    const length = Math.hypot(x, y);
    return { x: x / length, y: y / length };
  }
}
