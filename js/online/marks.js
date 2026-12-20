// Lines on the map that gadgets leave during a race and that everyone sees, such as 💩 or Frans Wickbom's
// trail. Each line has an id, a kind and the player who made it; the points come in bits as the player skis.
// The lines go when the race ends.

/**
 * How each kind of line looks, how near counts as in it (in meters), where it is left (anywhere, only off
 * the trails or only on them), and the symbol shown while a player leaves it.
 */
export const MARK_KINDS = Object.freeze({
  poop: { color: [115, 70, 25], meters: 3.5, dashed: false, reach: 3, where: 'anywhere', symbol: '💩' },
  track: { color: [20, 140, 60], meters: 2.5, dashed: true, reach: 3, where: 'offTrail', symbol: '🚜' },
  erased: { color: [245, 200, 0], meters: 4, dashed: false, reach: 3, where: 'onTrail', symbol: '🛑' },
});

export class Marks {
  constructor(metersPerPixel) {
    this.metersPerPixel = metersPerPixel;
    this.lines = new Map();
  }

  /**
   * Adds points to a line, making the line if it is new.
   * @param flat [x0, y0, x1, y1, …] in map pixels
   */
  append(id, kind, owner, flat) {
    if (!MARK_KINDS[kind]) return;
    if (!this.lines.has(id)) this.lines.set(id, { kind, owner, points: [] });
    const line = this.lines.get(id);
    for (let i = 0; i + 1 < flat.length; i += 2) line.points.push({ x: flat[i], y: flat[i + 1] });
  }

  /** Whether a point is in a line of this kind, not counting the lines one player made (or null for none). */
  isIn(kind, p, exceptOwner = null) {
    const reach = MARK_KINDS[kind].reach / this.metersPerPixel;
    for (const line of this.lines.values()) {
      if (line.kind !== kind || line.owner === exceptOwner) continue;
      const pts = line.points;
      for (let i = 1; i < pts.length; i++) {
        if (distanceToSegment(p, pts[i - 1], pts[i]) <= reach) return true;
      }
      if (pts.length === 1 && Math.hypot(pts[0].x - p.x, pts[0].y - p.y) <= reach) return true;
    }
    return false;
  }

  /** The lines as the race draws them (see Race.setMarks). */
  forDrawing() {
    return [...this.lines.values()].map((line) => ({ points: line.points, ...MARK_KINDS[line.kind] }));
  }
}

function distanceToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
}
