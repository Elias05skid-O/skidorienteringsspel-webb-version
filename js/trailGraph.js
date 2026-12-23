// The trails as a network of junctions (nodes) joined by stretches of trail (edges). Worked out by the Mac
// game's map analysis (TrailGraph.java) and read from course.json. Positions are in map pixels.

export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** A stretch of trail between two nodes. The points go from the first node to the second. */
export class Edge {
  constructor(from, to, flat) {
    this.from = from;
    this.to = to;
    this.points = [];
    for (let i = 0; i < flat.length; i += 2) {
      this.points.push({ x: flat[i], y: flat[i + 1] });
    }
    this.distances = new Float64Array(this.points.length);
    for (let i = 1; i < this.points.length; i++) {
      this.distances[i] = this.distances[i - 1] + dist(this.points[i], this.points[i - 1]);
    }
  }

  get length() {
    return this.distances[this.distances.length - 1];
  }

  /** The point a distance from the start of the edge. */
  pointAt(distance) {
    const pts = this.points;
    if (distance <= 0) return pts[0];
    if (distance >= this.length) return pts[pts.length - 1];
    // The first index whose distance is at least the one asked for.
    let lo = 0;
    let hi = this.distances.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.distances[mid] < distance) lo = mid + 1;
      else hi = mid;
    }
    if (this.distances[lo] === distance) return pts[lo];
    const a = pts[lo - 1];
    const b = pts[lo];
    const f = (distance - this.distances[lo - 1]) / (this.distances[lo] - this.distances[lo - 1]);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  }

  /** The distance from the start of the edge of the point nearest to p, looking near a known place. */
  project(p, near, window) {
    let best = near;
    let bestDistance = Infinity;
    const pts = this.points;
    for (let i = 1; i < pts.length; i++) {
      if (this.distances[i] < near - window || this.distances[i - 1] > near + window) continue;
      const a = pts[i - 1];
      const b = pts[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lengthSquared = dx * dx + dy * dy;
      const t = lengthSquared === 0 ? 0
        : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
      const d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
      if (d < bestDistance) {
        bestDistance = d;
        best = this.distances[i - 1] + t * Math.sqrt(lengthSquared);
      }
    }
    return best;
  }
}

export class TrailGraph {
  /** @param data the "graph" of course.json: nodes [[x, y]] and edges [[from, to, [x0, y0, x1, y1, …]]] */
  constructor(data) {
    this.nodes = data.nodes.map(([x, y]) => ({ x, y }));
    this.edges = data.edges.map(([from, to, flat]) => new Edge(from, to, flat));
    this.nodeEdges = this.nodes.map(() => []);
    this.edges.forEach((e, i) => {
      this.nodeEdges[e.from].push(i);
      if (e.to !== e.from) this.nodeEdges[e.to].push(i);
    });
  }

  edge(i) {
    return this.edges[i];
  }

  edgesAt(node) {
    return this.nodeEdges[node];
  }

  /** The nearest place on any edge: {edge, distance, gap}, or null if there are no edges. */
  nearest(p) {
    let best = null;
    this.edges.forEach((edge, e) => {
      const distance = edge.project(p, 0, Infinity);
      const gap = dist(edge.pointAt(distance), p);
      if (best === null || gap < best.gap) best = { edge: e, distance, gap };
    });
    return best;
  }
}

/**
 * The trail network with every trail that goes in under a printed symbol joined in one junction at its middle.
 * The start triangle is printed right over the junction where the race starts, and the map reading sees no green
 * under it: so the trails that meet there were left apart, or two of them were joined to each other past the
 * junction (Sundsvall SkiO Weekend 2026: the trail straight on from the start went only to the trail on the right).
 * Each edge is cut where it goes in under the symbol, the bits inside are dropped, and every cut end is joined to
 * a new node at the middle with a straight stretch, so all the trails meet there, as on the map.
 * @param data the "graph" of course.json: nodes [[x, y]] and edges [[from, to, [x0, y0, x1, y1, …]]]
 * @param center the middle of the symbol, in map pixels
 * @param radius how far out the symbol reaches, in map pixels
 * @returns data in the same form; the same data when fewer than two trails go in under the symbol
 */
export function joinUnderSymbol(data, center, radius) {
  const inside = (x, y) => Math.hypot(x - center.x, y - center.y) < radius;
  const nodes = data.nodes.map((n) => [...n]);
  const edges = [];
  const cuts = [];
  const addNode = (x, y) => nodes.push([x, y]) - 1;
  for (const [from, to, flat] of data.edges) {
    const points = [];
    for (let i = 0; i + 1 < flat.length; i += 2) points.push([flat[i], flat[i + 1]]);
    const under = points.map(([x, y]) => inside(x, y));
    if (!under.some(Boolean)) {
      edges.push([from, to, flat]);
      continue;
    }
    // The pieces outside the symbol, each from its own end (or a new node where it was cut) to the other.
    for (let i = 0; i < points.length;) {
      if (under[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < points.length && !under[j + 1]) j++;
      if (j > i) {
        const a = i === 0 ? from : addNode(...points[i]);
        const b = j === points.length - 1 ? to : addNode(...points[j]);
        if (i !== 0) cuts.push(a);
        if (j !== points.length - 1) cuts.push(b);
        edges.push([a, b, points.slice(i, j + 1).flat()]);
      }
      i = j + 1;
    }
  }
  if (cuts.length < 2) return data;
  const hub = addNode(center.x, center.y);
  for (const c of cuts) edges.push([c, hub, [nodes[c][0], nodes[c][1], center.x, center.y]]);
  return { nodes, edges };
}
