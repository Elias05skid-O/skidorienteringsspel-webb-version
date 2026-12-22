// The controls must be taken in order: a control counts when the skier comes close to its middle and it is
// the next one. The finish counts only after the last control. A port of RaceProgress.java.
export class RaceProgress {
  /** @param radii optional: how near each control and then the finish must be come (pixels), instead */
  constructor(course, punchShare, radii = null) {
    this.course = course;
    this.punchShare = punchShare;
    this.radii = radii;
    this.punchTimes = [];
  }

  get nextIndex() {
    return this.punchTimes.length;
  }

  get finished() {
    return this.punchTimes.length > this.course.controls.length;
  }

  /** Checks whether the skier reached the next control (or the finish) while moving from one place to another. */
  update(from, to, raceSeconds) {
    if (this.finished) return false;
    const next = this.nextIndex;
    const finish = next === this.course.controls.length;
    const target = finish ? this.course.finish : this.course.controls[next];
    const radius = this.radii?.[next] ?? (finish ? this.course.finishRadius : this.course.controlRadius) * this.punchShare;
    if (distanceToSegment(target, from, to) > radius) return false;
    this.punchTimes.push(raceSeconds);
    return true;
  }
}

function distanceToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
