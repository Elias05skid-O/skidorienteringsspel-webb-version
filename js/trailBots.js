// Motionärer: ordinary skiers out on the wide trails, not in the race. They go round the wide trails at their
// own speed, turning at the junctions; skiing into one, a racer crashes and stands still for a while, and a
// racer with a broken pole or ski can steal a whole one from them (see padGadgets.js and onlineGame.js).
//
// Where each one is depends only on the course and the time, never on the racers: everyone in a room sees
// them in the same places without sending anything, and a later view, such as one seen from the skier's own
// eyes, can ask the same thing (at) and get the same answer.
import { random } from './dailyCourse.js';

export const BOT_RULES = {
  /** One motionär for this many meters of wide trail (at least two where there is some) … */
  metersEach: 550,
  /** … and at most this many. */
  most: 18,
  /** Their speed, in km/h of real time, from the least to the most. */
  speedKmh: [9, 15],
  /** Closer than this, in meters, a racer crashes into one. */
  crashMeters: 3,
  /**
   * A crash holds the racer still for longer the faster they went: least seconds when crawling, most at full
   * speed, and in between in step with the speed (km/h) up to fullKmh.
   */
  crashSeconds: { least: 1, most: 3, fullKmh: 30 },
  /** After a crash the same motionär cannot be crashed into again for this many seconds. */
  calmSeconds: 4,
  /** How large they are drawn, compared with a skier (the Xbox mode draws them smaller, see multiplayer.js). */
  scale: 1.8,
  /**
   * Smita förbi: one press of the SNO button (Y with a controller, K on a computer) in the right moment, just
   * before a crash, takes the racer past a motionär. In real seconds before skiing into them: warn shows that one
   * is coming (a press then is too early, and the button rests for earlyRest), now is the moment; passSeconds is
   * how long the one passed cannot be crashed into.
   */
  dodge: { warnSeconds: 1.6, nowSeconds: 0.6, earlyRest: 0.8, passSeconds: 2 },
  /** How near one must be to steal from them, in meters. */
  stealMeters: 10,
  /** Their jackets. */
  colors: [[214, 40, 40], [30, 90, 200], [250, 180, 0], [20, 20, 20], [0, 150, 140], [230, 100, 170],
    [120, 60, 170], [240, 120, 20]],
};

/** How many seconds a crash at this speed (km/h) holds the racer still, to the half second. */
export function crashSecondsAt(kmh) {
  const { least, most, fullKmh } = BOT_RULES.crashSeconds;
  const share = Math.min(1, Math.max(0, kmh / fullKmh));
  return Math.round((least + (most - least) * share) * 2) / 2;
}

/** A share of the points along an edge that must be on wide trail for the edge to count as wide. */
const WIDE_SHARE = 0.9;

export class TrailBots {
  /**
   * @param course the course (map, trails and trail network)
   * @param seed the same seed gives the same motionärer, such as one made from the course id
   * @param share how many of the usual number there are (fewer in the Xbox split screen)
   */
  constructor(course, seed, share = 1) {
    this.mpp = course.metersPerPixel;
    const graph = course.graph;
    if (!graph) {
      this.bots = [];
      return;
    }
    // The wide stretches, and which of them meet at each junction.
    const wide = [];
    let meters = 0;
    graph.edges.forEach((edge, i) => {
      if (edge.from === edge.to || edge.points.length < 2) return;
      let count = 0;
      for (const p of edge.points) if (course.trailAt(p.x, p.y).key === 'wide') count++;
      if (count / edge.points.length >= WIDE_SHARE) {
        wide.push(i);
        meters += edge.length * this.mpp;
      }
    });
    this.graph = graph;
    this.wideAt = new Map();
    for (const i of wide) {
      const e = graph.edge(i);
      for (const node of [e.from, e.to]) {
        if (!this.wideAt.has(node)) this.wideAt.set(node, []);
        this.wideAt.get(node).push(i);
      }
    }
    const rng = random(seed);
    const usual = Math.max(2, Math.min(BOT_RULES.most, Math.floor(meters / BOT_RULES.metersEach)));
    const count = meters < 150 ? 0 : Math.max(1, Math.round(usual * share));
    this.bots = Array.from({ length: count }, (_, id) => {
      const edge = wide[Math.floor(rng() * wide.length)];
      const [least, most] = BOT_RULES.speedKmh;
      return {
        id,
        rng: random(Math.floor(rng() * 2 ** 32)),
        speed: (least + rng() * (most - least)) / 3.6 / this.mpp,
        // Where on the first stretch it starts, and which way it goes.
        offset: rng() * graph.edge(edge).length,
        color: BOT_RULES.colors[Math.floor(rng() * BOT_RULES.colors.length)],
        legs: [{ edge, forward: rng() < 0.5, from: 0 }],
        index: 0,
        calmUntil: -Infinity,
      };
    });
  }

  /**
   * Where the motionärer are at a time.
   * @param seconds the game time since the race was set up
   * @returns [{ id, x, y, heading (radians, 0 = up on the map, clockwise), color }]
   */
  at(seconds) {
    return this.bots.map((bot) => {
      const distance = bot.offset + bot.speed * Math.max(0, seconds);
      // Each bot's way is made as far as needed, the same way every time for the same seed.
      while (distance >= this.legEnd(bot, bot.legs.length - 1)) this.nextLeg(bot);
      if (distance < bot.legs[bot.index].from) bot.index = 0;
      while (distance >= this.legEnd(bot, bot.index)) bot.index++;
      const leg = bot.legs[bot.index];
      const edge = this.graph.edge(leg.edge);
      const along = distance - leg.from;
      const d = leg.forward ? along : edge.length - along;
      const p = edge.pointAt(d);
      const ahead = edge.pointAt(leg.forward ? d + 3 : d - 3);
      return { id: bot.id, x: p.x, y: p.y, heading: Math.atan2(ahead.x - p.x, p.y - ahead.y), color: bot.color };
    });
  }

  legEnd(bot, index) {
    const leg = bot.legs[index];
    return leg.from + this.graph.edge(leg.edge).length;
  }

  /** At the end of a stretch: on along another wide one, not back the same way unless it is a dead end. */
  nextLeg(bot) {
    const last = bot.legs[bot.legs.length - 1];
    const edge = this.graph.edge(last.edge);
    const node = last.forward ? edge.to : edge.from;
    const choices = (this.wideAt.get(node) ?? []).filter((i) => i !== last.edge);
    const next = choices.length > 0 ? choices[Math.floor(bot.rng() * choices.length)] : last.edge;
    const nextEdge = this.graph.edge(next);
    bot.legs.push({ edge: next, forward: nextEdge.from === node, from: this.legEnd(bot, bot.legs.length - 1) });
  }

  /** The nearest motionär within reach (map pixels) of a place at a time, or null. */
  nearest(place, seconds, reach) {
    let best = null;
    for (const bot of this.at(seconds)) {
      const d = Math.hypot(bot.x - place.x, bot.y - place.y);
      if (d <= reach && (!best || d < best.distance)) best = { ...bot, distance: d };
    }
    return best;
  }

  /**
   * The nearest motionär within reach (map pixels) that one can still crash into (not just crashed into or
   * passed), or null: { id, x, y, heading, color, distance }.
   */
  nearestActive(place, seconds, reach, realSeconds) {
    let best = null;
    for (const bot of this.at(seconds)) {
      if (realSeconds < this.bots[bot.id].calmUntil) continue;
      const d = Math.hypot(bot.x - place.x, bot.y - place.y);
      if (d <= reach && (!best || d < best.distance)) best = { ...bot, distance: d };
    }
    return best;
  }

  /** The racer slips past a motionär: they cannot be crashed into for a while (BOT_RULES.dodge.passSeconds). */
  pass(id, realSeconds) {
    this.bots[id].calmUntil = realSeconds + BOT_RULES.dodge.passSeconds;
  }

  /**
   * A crash: the motionär the racer has just skied into, or null. The same one cannot be crashed into again
   * for a while (BOT_RULES.calmSeconds), so the racer can get away.
   * @param realSeconds the time now in real seconds, for the calm time
   */
  crash(place, seconds, realSeconds) {
    const bot = this.nearest(place, seconds, BOT_RULES.crashMeters / this.mpp);
    if (!bot || realSeconds < this.bots[bot.id].calmUntil) return null;
    this.bots[bot.id].calmUntil = realSeconds + BOT_RULES.crashSeconds.most + BOT_RULES.calmSeconds;
    return bot;
  }
}
