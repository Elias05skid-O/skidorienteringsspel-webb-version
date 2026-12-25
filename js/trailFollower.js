// Skis along the green trails by itself, on the trail network. The player only chooses which way to go at
// the next junction: left, right or straight on. A direct port of TrailFollower.java in the Mac game: read
// that file's comments for why each rule is as it is.
import { dist } from './trailGraph.js';

const rad = (d) => (d * Math.PI) / 180;
const SIDE = rad(20);
const APART = rad(25);
const JUNCTION_LINK = 12;
const JUNCTION_REACHES = [16, 9, 0];
const SAME_TRAIL = 4;
const SAME_TRAIL_ALONG = 15;
const FORK = rad(45);
const FORK_APART = rad(6);
const STRAIGHT_ON = rad(50);
const DIRECTION_LENGTH = 12;
/** The way out of a junction is measured from this far along the trail (pixels)... */
const WAY_OUT_FROM = 6;
/** ...to this far... */
const WAY_OUT_TO = 24;
/** ...if those points are at least this far apart. */
const WAY_OUT_LEAST = 8;
/** The way the trail goes is measured from this far back to this far ahead (pixels; see here). */
const HEADING_LENGTH = 14;
/** How far along to look to tell which of two trails leaving in the same direction is the left one. */
const LATER_LENGTH = 30;
/**
 * A stub this short (pixels) that ends at once is not a way to choose: a leftover of the map reading, or a
 * trail end no one skis into. It does not make a junction, so a chosen turn waits for the real one.
 */
export const STUB = 14;

/** A start this near a junction, in pixels, starts from the junction: on the trail out of it most ahead. */
const START_JUNCTION = 6;

export const Turn = {
  NONE: { name: '–' },
  LEFT: { name: 'vänster' },
  RIGHT: { name: 'höger' },
  STRAIGHT: { name: 'rakt fram' },
  /** Pressed twice: in a junction with two trails to the left (five ways in all), the other of them. */
  LEFT2: { name: 'andra vänster' },
  RIGHT2: { name: 'andra höger' },
};

export const Stop = { NONE: 'NONE', TRAIL_ENDS: 'TRAIL_ENDS', CHOOSE_WAY: 'CHOOSE_WAY' };

/** The angle from one direction to another, between -π and π (positive is clockwise). */
export function angleBetween(from, to) {
  const d = to - from;
  return Math.atan2(Math.sin(d), Math.cos(d));
}

const headingOf = (from, to) => Math.atan2(to.x - from.x, from.y - to.y);

export class TrailFollower {
  constructor(graph) {
    this.graph = graph;
    this.planned = Turn.NONE;
    this.edge = -1;
    this.forward = true;
    this.along = 0;
    this.stopped = Stop.NONE;
    this.route = [];
  }

  /** Puts the skier on the nearest trail, going the way closest to the heading. */
  start(at, heading) {
    const place = this.graph.nearest(at);
    this.stopped = Stop.NONE;
    this.route = [];
    this.behind = [];
    if (place === null) {
      this.edge = -1;
      return null;
    }
    const e = this.graph.edge(place.edge);
    // On or right by a junction (the start, where the trails under the start triangle meet): the trail out of it
    // that goes most the way of the heading, not just the nearest one or the first one found there.
    let atEnd = place.distance <= 0.5 ? e.from : place.distance >= e.length - 0.5 ? e.to : -1;
    if (atEnd < 0) {
      let nearest = START_JUNCTION;
      this.graph.nodes.forEach((n, i) => {
        const d = dist(n, at);
        if (d <= nearest && this.graph.edgesAt(i).length > 2) {
          nearest = d;
          atEnd = i;
        }
      });
    }
    if (atEnd >= 0 && this.graph.edgesAt(atEnd).length > 1) {
      let best = null;
      for (const i of this.graph.edgesAt(atEnd)) {
        for (const fwd of [true, false]) {
          const edge = this.graph.edge(i);
          if ((fwd ? edge.from : edge.to) !== atEnd || edge.length < 0.5) continue;
          const off = Math.abs(angleBetween(heading, this.direction(i, fwd, DIRECTION_LENGTH)));
          if (best === null || off < best.off) best = { edge: i, forward: fwd, off };
        }
      }
      if (best !== null) {
        this.edge = best.edge;
        this.forward = best.forward;
        this.along = 0;
        return this.here(Stop.NONE);
      }
    }
    const ahead = e.pointAt(Math.min(e.length, place.distance + 3));
    const behind = e.pointAt(Math.max(0, place.distance - 3));
    const forwards = headingOf(behind, ahead);
    this.edge = place.edge;
    this.forward = Math.abs(angleBetween(heading, forwards)) <= Math.PI / 2;
    this.along = this.forward ? place.distance : e.length - place.distance;
    return this.here(Stop.NONE);
  }

  plan(turn) {
    this.planned = turn;
  }

  turnAround() {
    this.behind = [];
    if (this.edge >= 0) {
      this.forward = !this.forward;
      this.along = this.graph.edge(this.edge).length - this.along;
    }
    this.planned = Turn.NONE;
    this.stopped = Stop.NONE;
    this.route = [];
  }

  /** Skis a distance along the trails: {position, heading, stop}, or null when not on a trail. */
  advance(pixels) {
    if (this.edge < 0) return null;
    let left = Math.max(0, pixels);
    for (let round = 0; round < 10000; round++) {
      const room = this.graph.edge(this.edge).length - this.along;
      if (left <= room && (left > 0 || room > 0)) {
        this.along += left;
        this.stopped = Stop.NONE;
        return this.here(Stop.NONE);
      }
      left -= Math.max(0, room);
      const current = this.graph.edge(this.edge);
      this.along = current.length;
      const node = this.forward ? current.to : current.from;
      if (this.route.length === 0) {
        const options = this.options(node);
        const chosen = this.choose(options);
        if (chosen === null) {
          this.stopped = options.length === 0 ? Stop.TRAIL_ENDS : Stop.CHOOSE_WAY;
          return this.here(this.stopped);
        }
        this.route.push(...chosen.via, { edge: chosen.edge, forward: chosen.forward });
      }
      const next = this.route.shift();
      this.stopped = Stop.NONE;
      this.edge = next.edge;
      this.forward = next.forward;
      this.along = 0;
    }
    return this.here(Stop.NONE);
  }

  /**
   * Where the skier is and the way the trail goes there: from where the skier was a little way back to where
   * the trail goes a little way ahead, past nodes and into the next trail chosen. The trail lines go from pixel
   * to pixel in small steps; measured over a short piece, the way would shake back and forth.
   */
  here(stop) {
    const e = this.graph.edge(this.edge);
    const position = this.pointOnEdge(this.along);
    this.remember(position);
    const ahead = this.pointAhead(HEADING_LENGTH);
    let behind = this.pointBehind(position, HEADING_LENGTH);
    if (dist(ahead, behind) < 0.5) behind = this.pointOnEdge(0);
    if (dist(ahead, behind) < 0.5) return { position, heading: headingOf(this.pointOnEdge(0), this.pointOnEdge(e.length)), stop };
    return { position, heading: headingOf(behind, ahead), stop };
  }

  /** Keeps where the skier has been, for the way the trail goes (see here). */
  remember(position) {
    if (!this.behind) this.behind = [];
    const last = this.behind[this.behind.length - 1];
    if (last && dist(last, position) < 0.5) return;
    this.behind.push({ x: position.x, y: position.y });
    if (this.behind.length > 4 * HEADING_LENGTH) this.behind.shift();
  }

  /** The place the skier passed a distance back, along the way skied; or as far back as is known. */
  pointBehind(position, length) {
    let left = length;
    let at = position;
    for (let i = this.behind.length - 1; i >= 0; i--) {
      const d = dist(at, this.behind[i]);
      if (d >= left) {
        const k = left / d;
        return { x: at.x + (this.behind[i].x - at.x) * k, y: at.y + (this.behind[i].y - at.y) * k };
      }
      left -= d;
      at = this.behind[i];
    }
    const own = this.pointOnEdge(Math.max(0, this.along - length));
    return dist(own, position) > dist(at, position) ? own : at;
  }

  /** The place a distance ahead along the trail: on this edge, then on the trails already chosen. */
  pointAhead(length) {
    const e = this.graph.edge(this.edge);
    let left = length - (e.length - this.along);
    if (left <= 0) return this.pointOnEdge(this.along + length);
    for (const next of this.route) {
      const n = this.graph.edge(next.edge);
      if (left <= n.length) return n.pointAt(next.forward ? left : n.length - left);
      left -= n.length;
    }
    const last = this.route[this.route.length - 1];
    if (!last) return this.pointOnEdge(e.length);
    const n = this.graph.edge(last.edge);
    return n.pointAt(last.forward ? n.length : 0);
  }

  pointOnEdge(distance) {
    const e = this.graph.edge(this.edge);
    return e.pointAt(this.forward ? distance : e.length - distance);
  }

  options(node) {
    let options = [];
    for (const reach of JUNCTION_REACHES) {
      options = this.optionsWithin(node, reach);
      if (options.length <= 3) break;
    }
    return options;
  }

  optionsWithin(node, reach) {
    const arriving = this.wayOut(this.edge, !this.forward) + Math.PI;
    const inside = this.junction(node, reach);
    const options = [];
    for (const [from, via] of inside) {
      for (const e of new Set(this.graph.edgesAt(from))) {
        const candidate = this.graph.edge(e);
        const internal = e !== this.edge && candidate.length <= JUNCTION_LINK
          && inside.has(candidate.from) && inside.has(candidate.to);
        if (internal) continue;
        if (e !== this.edge && this.isStub(e, from)) continue;
        for (const fwd of [true, false]) {
          if ((fwd ? candidate.from : candidate.to) !== from) continue;
          if (e === this.edge && fwd !== this.forward) continue;
          const leaving = this.wayOut(e, fwd);
          const ahead = this.alongTrail(e, fwd, SAME_TRAIL_ALONG)[1];
          const twin = options.some((o) => dist(o.ahead, ahead) <= SAME_TRAIL);
          if (!twin) {
            const later = angleBetween(arriving, this.direction(e, fwd, LATER_LENGTH));
            options.push({ edge: e, forward: fwd, relative: angleBetween(arriving, leaving), later, via, ahead });
          }
        }
      }
    }
    return options;
  }

  /** True if the edge, left from the node, is a short stub that ends at once (see STUB). */
  isStub(e, from) {
    const edge = this.graph.edge(e);
    if (edge.length > STUB || edge.from === edge.to) return false;
    const end = edge.from === from ? edge.to : edge.from;
    return this.graph.edgesAt(end).length === 1;
  }

  /** The nodes of the junction at a node, each with the shortest way there through the junction. */
  junction(node, reach) {
    const paths = new Map([[node, []]]);
    const distances = new Map([[node, 0]]);
    const queue = [node];
    const done = new Set();
    while (queue.length > 0) {
      // The nearest node first; the first one put in when two are as near.
      let best = 0;
      for (let i = 1; i < queue.length; i++) {
        if (distances.get(queue[i]) < distances.get(queue[best])) best = i;
      }
      const at = queue.splice(best, 1)[0];
      if (done.has(at)) continue;
      done.add(at);
      for (const e of this.graph.edgesAt(at)) {
        const link = this.graph.edge(e);
        if (e === this.edge || link.length > JUNCTION_LINK) continue;
        const fwd = link.from === at;
        const other = fwd ? link.to : link.from;
        const distance = distances.get(at) + link.length;
        if (distance > reach || distance >= (distances.has(other) ? distances.get(other) : Infinity)) continue;
        paths.set(other, [...paths.get(at), { edge: e, forward: fwd }]);
        distances.set(other, distance);
        queue.push(other);
      }
    }
    return paths;
  }

  /**
   * The way a trail leaves a junction: from a little way out to a little further, so the bend the middle line
   * makes inside a big junction (where wide trails meet, the green is one wide blob) does not count. Where the
   * trail soon meets the next junction, its first part is all there is.
   */
  wayOut(e, fwd) {
    const near = this.alongTrail(e, fwd, WAY_OUT_FROM)[1];
    const far = this.alongTrail(e, fwd, WAY_OUT_TO)[1];
    if (dist(far, near) >= WAY_OUT_LEAST) return headingOf(near, far);
    return this.direction(e, fwd, DIRECTION_LENGTH);
  }

  direction(e, fwd, length) {
    const [start, end] = this.alongTrail(e, fwd, length);
    if (dist(end, start) < 0.5) return 0;
    return headingOf(start, end);
  }

  /** Where a trail starts at a node, and where it is a distance along, through nodes with one way on. */
  alongTrail(e, fwd, length) {
    const first = this.graph.edge(e);
    const start = fwd ? first.pointAt(0) : first.pointAt(first.length);
    let end = start;
    let left = length;
    let current = e;
    let currentForward = fwd;
    for (let hop = 0; hop < 8 && left > 0; hop++) {
      const edgeNow = this.graph.edge(current);
      const d = Math.min(left, edgeNow.length);
      end = edgeNow.pointAt(currentForward ? d : edgeNow.length - d);
      left -= edgeNow.length;
      const node = currentForward ? edgeNow.to : edgeNow.from;
      const at = this.graph.edgesAt(node);
      if (left <= 0 || at.length !== 2) break;
      const next = at[0] === current ? at[1] : at[0];
      if (next === current) break;
      currentForward = this.graph.edge(next).from === node;
      current = next;
    }
    return [start, end];
  }

  choose(options) {
    if (options.length === 0) return null;
    if (options.length === 1) return options[0];
    const byRelative = [...options].sort((a, b) => a.relative - b.relative || a.later - b.later);
    const leftmost = byRelative[0];
    const rightmost = byRelative[byRelative.length - 1];
    const minAbs = (list) => list.reduce((best, o) => (Math.abs(o.relative) < Math.abs(best.relative) ? o : best));
    const straightest = minAbs(options);
    // Straight on is the trail that goes on most straight, as when no way is chosen: in a junction with two
    // trails to one side (a K) the middle one in angle may well be a sharp turn.
    const straight = straightest;
    const waiting = this.stopped === Stop.CHOOSE_WAY;
    const fork = byRelative.length === 2 && Math.abs(leftmost.relative) <= FORK
      && Math.abs(rightmost.relative) <= FORK && rightmost.relative - leftmost.relative >= FORK_APART;
    // Two trails that both go on ahead, close in direction, are neither clearly left nor right: then right
    // takes the one to the right of the trail straight on, so that every trail out of every junction can be
    // chosen, and the same for left.
    const rightAhead = rightmost !== straightest && Math.abs(rightmost.relative) <= FORK
      && Math.abs(straightest.relative) <= FORK;
    const leftAhead = leftmost !== straightest && Math.abs(leftmost.relative) <= FORK
      && Math.abs(straightest.relative) <= FORK;
    let chosen = null;
    // Two trails to one side: the inner of them (the one next to the outermost) is chosen by pressing that side
    // twice, also where it is the straightest (as where both trails out go to the right). Where there is only one trail to that side, pressing twice is as
    // pressing once.
    let planned = this.planned;
    if (planned === Turn.LEFT2 || planned === Turn.RIGHT2) {
      const left = planned === Turn.LEFT2;
      const n = byRelative.length;
      const inner = n >= 2 ? (left ? byRelative[1] : byRelative[n - 2]) : undefined;
      const sameSide = inner && (left ? inner.relative < 0 : inner.relative > 0);
      if (sameSide) {
        this.planned = Turn.NONE;
        return inner;
      }
      planned = left ? Turn.LEFT : Turn.RIGHT;
    }
    if (planned === Turn.RIGHT
      && (waiting || fork || rightAhead || isRight(rightmost, byRelative[byRelative.length - 2]))) {
      chosen = rightmost;
    } else if (planned === Turn.LEFT && (waiting || fork || leftAhead || isLeft(leftmost, byRelative[1]))) {
      chosen = leftmost;
    } else if (planned === Turn.STRAIGHT) {
      chosen = straight;
    }
    if (chosen !== null) {
      this.planned = Turn.NONE;
      return chosen;
    }
    return Math.abs(straightest.relative) <= STRAIGHT_ON ? straightest : null;
  }
}

function isRight(rightmost, next) {
  return rightmost.relative >= SIDE || (rightmost.relative > 0 && rightmost.relative - next.relative >= APART);
}

function isLeft(leftmost, next) {
  return leftmost.relative <= -SIDE || (leftmost.relative < 0 && next.relative - leftmost.relative >= APART);
}
