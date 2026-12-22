// The fastest way along the trails to a control, for skiing that follows the trails (Följ spåren and SkiErg):
// the camera frames it so a way there is always seen, and knows when no junction is left before the control.
// Only the network the start is on counts, so a control or finish off the trails is reached from the nearest
// place on that network.
import { dist } from './trailGraph.js';
import { STUB } from './trailFollower.js';

export class TrailRoutes {
  /**
   * @param graph the TrailGraph
   * @param startEdge the edge the skier starts on (the network reached from it is the one that counts)
   */
  constructor(graph, startEdge) {
    this.graph = graph;
    this.reachable = new Set();
    const seen = new Set();
    const queue = startEdge >= 0 ? [graph.edge(startEdge).from, graph.edge(startEdge).to] : [];
    while (queue.length > 0) {
      const node = queue.pop();
      if (seen.has(node)) continue;
      seen.add(node);
      for (const e of graph.edgesAt(node)) {
        this.reachable.add(e);
        const edge = graph.edge(e);
        queue.push(edge.from === node ? edge.to : edge.from);
      }
    }
    this.fields = new Map();
  }

  /** The nearest place on the network the start is on: {edge, distance, gap}, or null. */
  nearest(p) {
    let best = null;
    for (const e of this.reachable) {
      const edge = this.graph.edge(e);
      const distance = edge.project(p, 0, Infinity);
      const gap = dist(edge.pointAt(distance), p);
      if (best === null || gap < best.gap) best = { edge: e, distance, gap };
    }
    return best;
  }

  /**
   * How far each junction is from a point along the trails, and the way there: worked out once per point.
   * @param key what to remember it by (such as the index of the control)
   */
  field(key, p) {
    if (this.fields.has(key)) return this.fields.get(key);
    const place = this.nearest(p);
    let field = null;
    if (place !== null) {
      const n = this.graph.nodes.length;
      const cost = new Float64Array(n).fill(Infinity);
      const via = new Int32Array(n).fill(-1);
      const target = this.graph.edge(place.edge);
      cost[target.from] = place.distance;
      cost[target.to] = Math.min(cost[target.to], target.length - place.distance);
      const heap = [[cost[target.from], target.from], [cost[target.to], target.to]];
      while (heap.length > 0) {
        const [c, node] = popHeap(heap);
        if (c > cost[node]) continue;
        for (const e of this.graph.edgesAt(node)) {
          const edge = this.graph.edge(e);
          const other = edge.from === node ? edge.to : edge.from;
          const next = c + edge.length;
          if (next < cost[other]) {
            cost[other] = next;
            via[other] = e;
            pushHeap(heap, [next, other]);
          }
        }
      }
      field = { point: p, place, cost, via };
    }
    this.fields.set(key, field);
    return field;
  }

  /**
   * The fastest way from a place on the trails to the point of a field.
   * @param edge the edge the place is on
   * @param distance how far along the edge from its start
   * @param forward the way the skier goes on the edge (null if either way is fine)
   * @param near junctions this near the point do not count (the control is taken before them)
   * @returns {points, ahead, junction}: the points of the way, whether it goes on the way the skier goes, and
   *   whether it passes a junction before the point; or null if there is no way
   */
  route(field, edge, distance, forward = null, near = 0) {
    if (field === null || edge < 0) return null;
    const graph = this.graph;
    const here = graph.edge(edge);
    const target = field.place;
    const points = [];
    const along = (e, from, to) => {
      const ed = graph.edge(e);
      const step = from <= to ? 1 : -1;
      points.push(ed.pointAt(from));
      // The edge's own points in between, in order.
      if (step > 0) {
        for (let i = 0; i < ed.points.length; i++) if (ed.distances[i] > from && ed.distances[i] < to) points.push(ed.points[i]);
      } else {
        for (let i = ed.points.length - 1; i >= 0; i--) if (ed.distances[i] < from && ed.distances[i] > to) points.push(ed.points[i]);
      }
      points.push(ed.pointAt(to));
    };
    let only = null;
    if (edge === target.edge) {
      const aheadDirect = forward === null || (forward ? target.distance >= distance : target.distance <= distance);
      const direct = Math.abs(target.distance - distance);
      const round = forward === null ? Infinity
        : (forward ? here.length - distance : distance) + field.cost[forward ? here.to : here.from];
      // On the control's own edge: straight there, unless it is behind and the way round is shorter.
      if (aheadDirect || direct <= round) {
        along(edge, distance, target.distance);
        return { points, ahead: aheadDirect, junction: false };
      }
      only = forward;
    }
    const viaTo = here.length - distance + field.cost[here.to];
    const viaFrom = distance + field.cost[here.from];
    if (!Number.isFinite(Math.min(viaTo, viaFrom))) return null;
    const toEnd = only ?? viaTo <= viaFrom;
    along(edge, distance, toEnd ? here.length : 0);
    let node = toEnd ? here.to : here.from;
    const ahead = forward === null || forward === toEnd;
    let junction = false;
    for (let hop = 0; hop < 100000; hop++) {
      if (dist(graph.nodes[node], field.point) > near && this.isJunction(node)) junction = true;
      const e = field.via[node];
      if (e < 0) break;
      const ed = graph.edge(e);
      const forwards = ed.from === node;
      along(e, forwards ? 0 : ed.length, forwards ? ed.length : 0);
      node = forwards ? ed.to : ed.from;
    }
    const last = graph.edge(target.edge);
    along(target.edge, node === last.from ? 0 : last.length, target.distance);
    return { points, ahead, junction };
  }

  /** True if more than two ways meet at a node, not counting short stubs that end at once. */
  isJunction(node) {
    let ways = 0;
    for (const e of new Set(this.graph.edgesAt(node))) {
      const edge = this.graph.edge(e);
      if (edge.from === edge.to) {
        ways += 2;
        continue;
      }
      const end = edge.from === node ? edge.to : edge.from;
      if (edge.length <= STUB && this.graph.edgesAt(end).length === 1) continue;
      ways++;
    }
    return ways > 2;
  }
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
      const l = 2 * i + 1;
      const r = l + 1;
      let smallest = i;
      if (l < heap.length && heap[l][0] < heap[smallest][0]) smallest = l;
      if (r < heap.length && heap[r][0] < heap[smallest][0]) smallest = r;
      if (smallest === i) break;
      [heap[smallest], heap[i]] = [heap[i], heap[smallest]];
      i = smallest;
    }
  }
  return top;
}
