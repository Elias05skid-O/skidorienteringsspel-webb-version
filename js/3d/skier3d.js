// What the skier sees of themself: the skis, the poles and the arms (the game's own design), moving as one skis. On a wide trail one
// skates and double poles (V2), on a narrow trail double poles, off the trails walks with a diagonal stride, fast
// downhill tucks, and standing still holds the poles. Drawn in the eyes' own space (as games draw a player's
// hands), a little nearer than true, so the ski tips show above the map holder.
import * as THREE from '../vendor/three.min.js';

/** The snow under the skis, in the eyes' space (meters below the eyes, shown higher than true). */
const GROUND = -1.0;
/** The feet are this far ahead (shown farther than true, so the skis come into sight). */
const FEET = -1.95;
const SKI_LENGTH = 1.85;
/** The poles' length in this space. */
const POLE_LENGTH = 1.15;
/** Each pose goes over to the next this smoothly (seconds). */
const POSE_SECONDS = 0.1;

const Style = { STAND: 0, SKATE: 1, DOUBLE_POLE: 2, DIAGONAL: 3, TUCK: 4, PLOUGH: 5 };

export class SkierRig {
  constructor() {
    this.group = new THREE.Group();
    this.phase = 0;
    this.skatePhase = 0;
    this.disposables = [];
    const keep = (thing) => { this.disposables.push(thing); return thing; };

    const skiGeometry = keep(skiShape());
    const black = keep(new THREE.MeshLambertMaterial({ color: 0x15171a }));
    const top = keep(new THREE.MeshLambertMaterial({ map: keep(skiTexture()) }));
    // The box's sides: +x, -x, +y (top), -y, +z, -z.
    const materials = [black, black, top, black, black, black];
    const bindingMaterial = keep(new THREE.MeshLambertMaterial({ color: 0x19e3d1 }));
    const bindingGeometry = keep(new THREE.BoxGeometry(0.06, 0.02, 0.2));
    bindingGeometry.translate(0, 0.02, -0.2);
    this.skis = [-1, 1].map((side) => {
      const ski = new THREE.Group();
      ski.add(new THREE.Mesh(skiGeometry, materials));
      ski.add(new THREE.Mesh(bindingGeometry, bindingMaterial));
      ski.userData.side = side;
      this.group.add(ski);
      return ski;
    });

    const shaftMaterial = keep(new THREE.MeshLambertMaterial({ map: keep(poleTexture()) }));
    const shaftGeometry = keep(new THREE.CylinderGeometry(0.011, 0.008, 1, 8, 1, true));
    // The shaft goes down from the grip: from 0 to -1 along y, scaled to the pole's length.
    shaftGeometry.translate(0, -0.5, 0);
    const gripGeometry = keep(new THREE.CylinderGeometry(0.02, 0.017, 0.16, 10));
    gripGeometry.translate(0, -0.02, 0);
    const gripMaterial = keep(new THREE.MeshLambertMaterial({ color: 0x1a1a1a }));
    const strapMaterial = keep(new THREE.MeshLambertMaterial({ color: 0xb03cff }));
    const strapGeometry = keep(new THREE.TorusGeometry(0.035, 0.008, 6, 12));
    const basketGeometry = keep(new THREE.ConeGeometry(0.035, 0.03, 3));
    const gloveGeometry = keep(new THREE.SphereGeometry(0.055, 12, 8));
    gloveGeometry.scale(0.9, 1.1, 1.2);
    const gloveMaterial = keep(new THREE.MeshLambertMaterial({ color: 0x1b1b1f }));
    const cuffMaterial = keep(new THREE.MeshLambertMaterial({ color: 0xd8222a }));
    const cuffGeometry = keep(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 12));
    const sleeveGeometry = keep(new THREE.CylinderGeometry(0.04, 0.055, 1, 10, 1, true));
    sleeveGeometry.translate(0, 0.5, 0);
    const sleeveMaterial = keep(new THREE.MeshLambertMaterial({ map: keep(sleeveTexture()) }));
    this.arms = [-1, 1].map((side) => {
      const pole = new THREE.Group();
      const shaft = new THREE.Mesh(shaftGeometry, shaftMaterial);
      shaft.scale.y = POLE_LENGTH;
      const grip = new THREE.Mesh(gripGeometry, gripMaterial);
      const strap = new THREE.Mesh(strapGeometry, strapMaterial);
      strap.position.y = 0.03;
      strap.rotation.x = Math.PI / 2;
      const basket = new THREE.Mesh(basketGeometry, gripMaterial);
      basket.position.y = -POLE_LENGTH + 0.08;
      pole.add(shaft, grip, strap, basket);
      const glove = new THREE.Mesh(gloveGeometry, gloveMaterial);
      const cuff = new THREE.Mesh(cuffGeometry, cuffMaterial);
      const sleeve = new THREE.Mesh(sleeveGeometry, sleeveMaterial);
      this.group.add(pole, glove, cuff, sleeve);
      return { side, pole, shaft, basket, glove, cuff, sleeve, hand: null, tip: null };
    });
    this.skiPoses = null;
  }

  /**
   * One frame. state: { speedKmh, trail ('wide', 'narrow' or 'none'), grade (percent) }. Returns how far to the side
   * the body sways (meters), for the eyes, when skating.
   */
  update(seconds, state) {
    const speed = state.speedKmh || 0;
    const style = state.braking ? Style.PLOUGH
      : speed < 1 ? Style.STAND
      : state.grade < -6 && speed > 22 ? Style.TUCK
        : state.trail === 'wide' ? Style.SKATE
          : state.trail === 'narrow' ? Style.DOUBLE_POLE : Style.DIAGONAL;
    // Faster: quicker strokes.
    const share = Math.min(1, speed / 25);
    const rate = style === Style.DIAGONAL ? 0.7 + 0.5 * share : 0.55 + 0.45 * share;
    if (style !== Style.STAND && style !== Style.TUCK && style !== Style.PLOUGH) this.phase = (this.phase + seconds * rate) % 2;
    const blend = 1 - Math.exp(-seconds / POSE_SECONDS);

    // The arms and the poles.
    for (const arm of this.arms) {
      const s = arm.side;
      // Diagonal: the arms in turn; the others: both together.
      const u = style === Style.DIAGONAL ? (this.phase + (s > 0 ? 0 : 1)) % 2 / 2 : this.phase % 1;
      const { hand, tip } = armPose(style, s, u, share);
      arm.hand = arm.hand ? arm.hand.lerp(hand, blend) : hand;
      arm.tip = arm.tip ? arm.tip.lerp(tip, blend) : tip;
      placePole(arm);
    }

    // The skis.
    const poses = this.skis.map((ski) => skiPose(style, ski.userData.side, this.phase, share));
    this.skiPoses = this.skiPoses ? this.skiPoses.map((p, i) => mixPose(p, poses[i], blend)) : poses;
    this.skis.forEach((ski, i) => {
      const p = this.skiPoses[i];
      ski.position.set(p.x, GROUND + p.lift, FEET + p.z);
      ski.rotation.set(p.pitch, p.yaw, 0);
    });
    // Skating, the body goes over onto each ski in turn.
    return style === Style.SKATE ? Math.sin(this.phase * Math.PI) * 0.12 * share : 0;
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
  }
}

/**
 * Where a hand and its pole's tip are, at a share u (0 to 1) of a stroke: the push (the hands go down and back,
 * the tip stays in the snow behind them), then the hands come forward again, high, with the tip in the air.
 */
function armPose(style, s, u, share) {
  if (style === Style.STAND) {
    return { hand: new THREE.Vector3(s * 0.36, -0.36, -0.62), tip: new THREE.Vector3(s * 0.5, GROUND, -0.9) };
  }
  if (style === Style.PLOUGH) {
    // Braking: the hands low and out to the sides, the poles held back off the snow.
    const hand = new THREE.Vector3(s * 0.42, -0.5, -0.5);
    return { hand, tip: hand.clone().add(new THREE.Vector3(s * 0.35, -0.55, 1.1)) };
  }
  if (style === Style.TUCK) {
    // Hands together in front, the poles under the arms, pointing back.
    const hand = new THREE.Vector3(s * 0.13, -0.42, -0.62);
    return { hand, tip: hand.clone().add(new THREE.Vector3(s * 0.15, 0.1, 1.25)) };
  }
  const reach = style === Style.DIAGONAL ? 0.75 : 1;
  const front = new THREE.Vector3(s * 0.3, -0.17 - (1 - reach) * 0.2, -0.72 * reach);
  const back = new THREE.Vector3(s * 0.4, -0.85, 0.1);
  const pushShare = 0.45;
  let hand;
  let planted;
  let e = 0;
  if (u < pushShare) {
    const t = u / pushShare;
    // Fast at first, as the push is strongest then.
    e = 1 - (1 - t) * (1 - t);
    hand = front.clone().lerp(back, e);
    planted = true;
  } else {
    const t = (u - pushShare) / (1 - pushShare);
    const e = t * t * (3 - 2 * t);
    hand = back.clone().lerp(front, e);
    hand.y += Math.sin(t * Math.PI) * 0.12;
    planted = false;
  }
  let tip;
  if (planted) {
    // In the snow, by the feet at first; the skier goes on past it, so it goes back.
    tip = new THREE.Vector3(hand.x + s * 0.1, GROUND, front.z - 0.1 + (back.z + 0.7 - front.z + 0.1) * e);
  } else {
    // In the air: hanging back from the hand, swinging forward as the hand comes.
    const swing = planted ? 0.8 : 0.35 + 0.45 * Math.cos(((u - pushShare) / (1 - pushShare)) * Math.PI);
    const dir = new THREE.Vector3(s * 0.08, -0.75, swing).normalize();
    tip = hand.clone().addScaledVector(dir, POLE_LENGTH);
  }
  void share;
  return { hand, tip };
}

/** Puts the pole between the hand and the tip, the glove on the grip and the sleeve back to the shoulder. */
function placePole(arm) {
  const down = new THREE.Vector3(0, -1, 0);
  const toTip = arm.tip.clone().sub(arm.hand);
  const length = toTip.length();
  const dir = toTip.normalize();
  arm.shaft.scale.y = length;
  arm.basket.position.y = -length + 0.08;
  arm.pole.position.copy(arm.hand);
  arm.pole.quaternion.setFromUnitVectors(down, dir);
  arm.glove.position.copy(arm.hand);
  arm.glove.quaternion.copy(arm.pole.quaternion);
  const shoulder = new THREE.Vector3(arm.side * 0.26, -0.3, 0.3);
  const toShoulder = shoulder.clone().sub(arm.hand);
  const armLength = toShoulder.length();
  const up = new THREE.Vector3(0, 1, 0);
  const wrist = arm.hand.clone().addScaledVector(toShoulder, 0.07 / armLength);
  arm.cuff.position.copy(wrist);
  arm.cuff.quaternion.setFromUnitVectors(up, toShoulder.clone().normalize());
  arm.sleeve.position.copy(wrist);
  arm.sleeve.quaternion.copy(arm.cuff.quaternion);
  arm.sleeve.scale.y = Math.max(0.1, armLength - 0.07);
}

/** A ski's place: x to the side, z along, lift up, yaw (tips out) and pitch. */
function skiPose(style, s, phase, share) {
  const parallel = { x: s * 0.13, z: 0, lift: 0, yaw: 0, pitch: 0 };
  if (style === Style.STAND || style === Style.DOUBLE_POLE) return parallel;
  if (style === Style.TUCK) return { ...parallel, x: s * 0.16 };
  // The snowplough: the tips close together, the tails pushed far out, the skis on their inner edges.
  if (style === Style.PLOUGH) return { x: s * 0.36, z: 0.1, lift: 0, yaw: s * 0.32, pitch: 0 };
  if (style === Style.DIAGONAL) {
    // Each ski slides forward in turn.
    const k = Math.sin((phase + (s > 0 ? 0 : 1)) * Math.PI);
    return { ...parallel, z: -k * 0.35, lift: Math.max(0, -k) * 0.03 };
  }
  // Skating, V2: one push to the side per stroke, the legs in turn; the tips out in a V.
  const leg = Math.floor(phase) % 2 === 0 ? 1 : -1;
  const t = phase % 1;
  const pushing = leg === s;
  // Clearly a skate: the skis in a wide V, each pushed out to its side in turn and lifted back in.
  const out = pushing ? Math.sin(t * Math.PI) * 0.3 * (0.6 + 0.4 * share) : 0;
  const lift = pushing && t > 0.55 ? Math.sin(((t - 0.55) / 0.45) * Math.PI) * 0.12 : 0;
  return { x: s * (0.26 + out), z: pushing ? t * 0.15 : 0, lift, yaw: -s * (0.42 + out * 0.6), pitch: lift * 0.4 };
}

function mixPose(a, b, t) {
  const r = {};
  for (const k of Object.keys(b)) r[k] = a[k] + (b[k] - a[k]) * t;
  return r;
}

/** A skate ski: a long thin board, its tip bent up, the tip towards -z. */
function skiShape() {
  const g = new THREE.BoxGeometry(0.052, 0.02, SKI_LENGTH, 1, 1, 40);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    const fromTip = z + SKI_LENGTH / 2;
    // The tip: the last 22 cm bend up.
    if (fromTip < 0.22) p.setY(i, p.getY(i) + Math.pow((0.22 - fromTip) / 0.22, 2) * 0.06);
    // A little narrower at the tail.
    const share = (z + SKI_LENGTH / 2) / SKI_LENGTH;
    p.setX(i, p.getX(i) * (1 - 0.12 * share));
  }
  // The skis are placed by their bindings: a bit behind the middle.
  g.translate(0, 0.009, -0.12);
  g.computeVertexNormals();
  return g;
}

/** The ski's top: black, with a stripe from turquoise to purple and SKI-O in white, the game's own design. */
function skiTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 1024;
  const g = canvas.getContext('2d');
  g.fillStyle = '#101317';
  g.fillRect(0, 0, 64, 1024);
  // The tip (the canvas's top is the tip): turquoise, going over to purple along the ski.
  const stripe = g.createLinearGradient(0, 0, 0, 1024);
  stripe.addColorStop(0, '#19e3d1');
  stripe.addColorStop(0.5, '#3b7bff');
  stripe.addColorStop(1, '#b03cff');
  g.fillStyle = stripe;
  g.fillRect(0, 0, 64, 60);
  g.fillRect(8, 60, 6, 964);
  g.fillRect(50, 60, 6, 964);
  // Chevrons near the tip.
  g.strokeStyle = '#19e3d1';
  g.lineWidth = 5;
  for (const y of [110, 140, 170]) {
    g.beginPath();
    g.moveTo(14, y + 14);
    g.lineTo(32, y);
    g.lineTo(50, y + 14);
    g.stroke();
  }
  g.save();
  g.translate(32, 0);
  g.rotate(Math.PI / 2);
  g.font = 'bold 32px system-ui, sans-serif';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  for (const at of [260, 640]) g.fillText('SKI-O', at, 1);
  g.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The pole's shaft: white, with a turquoise and purple band at the top, to go with the skis. */
function poleTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const g = canvas.getContext('2d');
  g.fillStyle = '#eef1f5';
  g.fillRect(0, 0, 64, 512);
  // At the top (the canvas's top is the top of the pole).
  const band = g.createLinearGradient(0, 30, 0, 130);
  band.addColorStop(0, '#19e3d1');
  band.addColorStop(1, '#b03cff');
  g.fillStyle = band;
  g.fillRect(0, 30, 64, 100);
  g.fillStyle = '#101317';
  g.fillRect(0, 130, 64, 8);
  g.fillRect(0, 470, 64, 42);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** The race suit's sleeve: dark blue with a light stripe. */
function sleeveTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  g.fillStyle = '#1d2f5c';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#e8eef7';
  g.fillRect(28, 0, 8, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
