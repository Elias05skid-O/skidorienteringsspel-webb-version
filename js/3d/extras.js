// What makes the 3D race feel like a ski-O race beyond the world itself: falling snow round the skier, the thumb
// compass on the map holder, and sounds (the skis on the snow, the beep of the punching unit at a control).
import * as THREE from '../vendor/three.min.js';

/** Falling snow in a box round the eyes, drifting a little in the wind. */
export class Snowfall {
  constructor(count = 1400, size = 50) {
    this.size = size;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < positions.length; i++) positions[i] = (Math.random() - 0.5) * size;
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.material = new THREE.PointsMaterial({ color: 0xffffff, size: 0.07, transparent: true, opacity: 0.85,
      depthWrite: false });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.time = 0;
  }

  /** Moves the flakes, and keeps the box round the eyes. */
  update(seconds, eye) {
    this.time += seconds;
    const p = this.geometry.attributes.position.array;
    const half = this.size / 2;
    const windX = Math.sin(this.time * 0.3) * 0.4;
    for (let i = 0; i < p.length; i += 3) {
      p[i] += (windX + Math.sin(this.time + i) * 0.15) * seconds;
      p[i + 1] -= (0.7 + (i % 7) * 0.06) * seconds;
      p[i + 2] += Math.cos(this.time * 0.7 + i) * 0.15 * seconds;
      // Round the box: what falls out of it comes in on the other side.
      for (let k = 0; k < 3; k++) {
        const rel = p[i + k] - eye.getComponent(k);
        if (rel < -half) p[i + k] += this.size;
        else if (rel > half) p[i + k] -= this.size;
      }
    }
    this.geometry.attributes.position.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * A thumb compass, as ski orienteers have on the map holder: a clear housing with a red needle that points north
 * whichever way the map is turned. Lies on the holder (x right, y up on the board).
 */
export function thumbCompass() {
  const group = new THREE.Group();
  const housing = new THREE.Mesh(new THREE.CircleGeometry(0.1, 32),
    new THREE.MeshBasicMaterial({ color: 0xdfeaf2, transparent: true, opacity: 0.45, fog: false }));
  const rim = new THREE.Mesh(new THREE.RingGeometry(0.095, 0.11, 32),
    new THREE.MeshBasicMaterial({ color: 0x20262e, fog: false }));
  rim.position.z = 0.001;
  const needle = new THREE.Group();
  const half = (color, up) => {
    const shape = new THREE.Shape();
    shape.moveTo(-0.018, 0);
    shape.lineTo(0, up * 0.085);
    shape.lineTo(0.018, 0);
    shape.closePath();
    return new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color, fog: false }));
  };
  needle.add(half(0xe0262b, 1), half(0xf4f4f4, -1));
  needle.position.z = 0.003;
  const pin = new THREE.Mesh(new THREE.CircleGeometry(0.008, 12), new THREE.MeshBasicMaterial({ color: 0x20262e }));
  pin.position.z = 0.004;
  group.add(housing, rim, needle, pin);
  group.userData.needle = needle;
  return group;
}

/** The sounds of the race: made on the spot with Web Audio, so there are no sound files. */
export class RaceSounds {
  constructor() {
    this.context = null;
  }

  /** Audio may start only after a key press or a tap. */
  wake() {
    if (this.context) {
      if (this.context.state === 'suspended') this.context.resume();
      return;
    }
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    this.context = new AudioContext();
    const c = this.context;
    // The skis: noise, filtered to a soft swish, louder the faster one goes.
    const buffer = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = c.createBufferSource();
    this.noise.buffer = buffer;
    this.noise.loop = true;
    this.filter = c.createBiquadFilter();
    this.filter.type = 'bandpass';
    this.filter.frequency.value = 900;
    this.filter.Q.value = 0.7;
    this.swish = c.createGain();
    this.swish.gain.value = 0;
    this.noise.connect(this.filter).connect(this.swish).connect(c.destination);
    this.noise.start();
  }

  /** Each frame: how fast (0 to 1) and where in the stroke (0 to 1), for the swish. */
  skiing(share, stroke) {
    if (!this.context) return;
    const pulse = 0.55 + 0.45 * Math.sin(stroke * Math.PI * 2);
    const t = this.context.currentTime;
    this.swish.gain.setTargetAtTime(share * 0.05 * pulse, t, 0.05);
    this.filter.frequency.setTargetAtTime(600 + share * 900, t, 0.1);
  }

  /** The punching unit's beep, and its light. */
  beep() {
    if (!this.context) return;
    const c = this.context;
    const t = c.currentTime;
    const tone = c.createOscillator();
    tone.type = 'square';
    tone.frequency.value = 2900;
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.06, t + 0.01);
    gain.gain.setValueAtTime(0.06, t + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    tone.connect(gain).connect(c.destination);
    tone.start(t);
    tone.stop(t + 0.25);
  }

  dispose() {
    this.context?.close();
    this.context = null;
  }
}

/** A clock face as at a ski-O start: black, with the time of day in big yellow-white digits. */
function clockCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  return canvas;
}

function drawClock(canvas, date) {
  const g = canvas.getContext('2d');
  g.fillStyle = '#0d0f12';
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#ffd84a';
  g.font = 'bold 96px ui-monospace, Menlo, monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const two = (n) => String(n).padStart(2, '0');
  g.fillText(`${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`, 256, 110);
  g.fillStyle = '#ffffff';
  g.font = 'bold 44px system-ui, sans-serif';
  g.fillText('START', 256, 212);
}

/**
 * The start: a start clock on its stand (the time of day, ticking), a start gate with flags each side, and a few
 * flags along the way out. `heading` is the way from the start towards the first control.
 */
export function startPlace(start, heading, heightAt, m) {
  const group = new THREE.Group();
  const disposables = [];
  const keep = (t) => { disposables.push(t); return t; };
  const canvas = clockCanvas();
  drawClock(canvas, new Date());
  const texture = keep(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  const dark = keep(new THREE.MeshLambertMaterial({ color: 0x23272d }));
  const ground = heightAt(start.x, start.y);
  const place = (obj, along, side, lift = 0) => {
    // along: meters the way out, side: meters to the right.
    const x = start.x * m + Math.sin(heading) * along + Math.cos(heading) * side;
    const z = start.y * m - Math.cos(heading) * along + Math.sin(heading) * side;
    obj.position.set(x, heightAt(x / m, z / m) + lift, z);
    obj.rotation.y = -heading;
    group.add(obj);
    return obj;
  };
  // The clock: on two legs, ahead and to the right, its face towards the skier at the line.
  const clock = new THREE.Group();
  const face = new THREE.Mesh(keep(new THREE.PlaneGeometry(1.6, 0.8)), keep(new THREE.MeshBasicMaterial({ map: texture })));
  face.position.set(0, 2.2, 0.06);
  const box = new THREE.Mesh(keep(new THREE.BoxGeometry(1.75, 0.95, 0.1)), dark);
  box.position.y = 2.2;
  clock.add(box, face);
  for (const s of [-0.6, 0.6]) {
    const leg = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 6)), dark);
    leg.position.set(s, 0.9, 0);
    clock.add(leg);
  }
  place(clock, 8, 3.8);
  clock.rotation.y = -heading + 0.3;
  // The gate: two posts with a bar at the line, the start's own place.
  const gate = new THREE.Group();
  const white = keep(new THREE.MeshLambertMaterial({ color: 0xf2f2f2 }));
  const red = keep(new THREE.MeshLambertMaterial({ color: 0xd8242b }));
  for (const s of [-1.6, 1.6]) {
    const post = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 6)), white);
    post.position.set(s, 0.6, 0);
    gate.add(post);
  }
  // Flags: tall, narrow, in the race's colours, as at a start.
  const flagGeometry = keep(new THREE.PlaneGeometry(0.6, 2.2));
  const flagColors = [0xf07a12, 0x1f5fbf, 0xf07a12, 0x1f5fbf];
  const flagPole = keep(new THREE.CylinderGeometry(0.025, 0.025, 3.4, 5));
  [-4, 4, -4.5, 4.5].forEach((side, k) => {
    const f = new THREE.Group();
    const pole = new THREE.Mesh(flagPole, dark);
    pole.position.y = 1.7;
    const cloth = new THREE.Mesh(flagGeometry, keep(new THREE.MeshLambertMaterial({ color: flagColors[k], side: THREE.DoubleSide })));
    cloth.position.set(0.32, 2.2, 0);
    f.add(pole, cloth);
    place(f, k < 2 ? -1 : 8, side);
  });
  place(gate, -0.5, 0);
  void red;
  void ground;
  return {
    group,
    lastSecond: -1,
    update() {
      const now = new Date();
      if (now.getSeconds() === this.lastSecond) return;
      this.lastSecond = now.getSeconds();
      drawClock(canvas, now);
      texture.needsUpdate = true;
    },
    dispose() { for (const d of disposables) d.dispose(); },
  };
}

/**
 * The finish: barrier tape on posts each side of the last stretch in, and people behind it, cheering, in
 * winter clothes of many colours. `heading` is the way the skiers come in (towards the finish). People stand
 * only off the trails (`free(x, y)` in map pixels).
 */
export function finishCrowd(finish, heading, heightAt, m, free) {
  const group = new THREE.Group();
  const disposables = [];
  const keep = (t) => { disposables.push(t); return t; };
  const at = (back, side) => {
    const x = finish.x * m - Math.sin(heading) * back + Math.cos(heading) * side;
    const z = finish.y * m + Math.cos(heading) * back + Math.sin(heading) * side;
    return [x, z];
  };
  // The tape: posts every 3 m, 35 m back, a red and white band between them.
  const tapeCanvas = document.createElement('canvas');
  tapeCanvas.width = 64;
  tapeCanvas.height = 8;
  const tg = tapeCanvas.getContext('2d');
  for (let k = 0; k < 8; k++) { tg.fillStyle = k % 2 ? '#ffffff' : '#d8242b'; tg.fillRect(k * 8, 0, 8, 8); }
  const tapeTexture = keep(new THREE.CanvasTexture(tapeCanvas));
  tapeTexture.wrapS = THREE.RepeatWrapping;
  tapeTexture.colorSpace = THREE.SRGBColorSpace;
  const tapeMaterial = keep(new THREE.MeshLambertMaterial({ map: tapeTexture, side: THREE.DoubleSide }));
  const postMaterial = keep(new THREE.MeshLambertMaterial({ color: 0xdddddd }));
  const postGeometry = keep(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 5));
  const people = [];
  for (const side of [-4.2, 4.2]) {
    const tape = [];
    for (let back = 2; back <= 35; back += 3) {
      const [x, z] = at(back, side);
      if (!free(x / m, z / m)) continue;
      const post = new THREE.Mesh(postGeometry, postMaterial);
      const y = heightAt(x / m, z / m);
      post.position.set(x, y + 0.55, z);
      group.add(post);
      tape.push([x, y + 1.0, z]);
    }
    for (let k = 1; k < tape.length; k++) {
      const [a, b] = [tape[k - 1], tape[k]];
      const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (length > 3.5) continue;
      const tapeGeometry = keep(new THREE.PlaneGeometry(length, 0.07));
      const band = new THREE.Mesh(tapeGeometry, tapeMaterial);
      band.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      band.rotation.y = -Math.atan2(b[2] - a[2], b[0] - a[0]);
      group.add(band);
    }
    // People behind the tape, in a loose row, some two deep.
    for (let back = 1; back <= 30; back += 1.1 + Math.random() * 1.4) {
      const depth = Math.abs(side) + 1 + Math.random() * 1.6;
      const [x, z] = at(back, Math.sign(side) * depth);
      if (!free(x / m, z / m)) continue;
      people.push({ x, z, y: heightAt(x / m, z / m), face: heading + Math.PI / 2 * -Math.sign(side) + (Math.random() - 0.5) * 0.8,
        phase: Math.random() * 10, height: 0.9 + Math.random() * 0.2 });
    }
  }
  // The people: legs, a jacket, a head and a hat, each an instanced mesh so they are cheap.
  const jackets = [0xd8242b, 0x1f5fbf, 0xf2b705, 0x2e9e4f, 0x7a3cc2, 0xf07a12, 0x222222, 0xe8e8e8, 0x0fa3b1];
  const parts = [
    { geometry: new THREE.CylinderGeometry(0.13, 0.11, 0.85, 6), y: 0.42, color: () => 0x23262c },
    { geometry: new THREE.CylinderGeometry(0.2, 0.24, 0.7, 8), y: 1.17, color: (i) => jackets[i % jackets.length] },
    { geometry: new THREE.SphereGeometry(0.12, 8, 6), y: 1.64, color: () => 0xe9c3a1 },
    { geometry: new THREE.ConeGeometry(0.12, 0.22, 8), y: 1.8, color: (i) => jackets[(i * 5 + 3) % jackets.length] },
  ];
  const meshes = parts.map((p) => {
    keep(p.geometry);
    const mesh = new THREE.InstancedMesh(p.geometry, keep(new THREE.MeshLambertMaterial({ color: 0xffffff })), Math.max(1, people.length));
    mesh.count = people.length;
    const color = new THREE.Color();
    people.forEach((_, i) => mesh.setColorAt(i, color.setHex(p.color(i))));
    group.add(mesh);
    return { mesh, y: p.y };
  });
  const matrix = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const scale = new THREE.Vector3();
  const position = new THREE.Vector3();
  let time = 0;
  const place = (excited) => {
    people.forEach((person, i) => {
      // Cheering: a little hop, more when a skier comes in near them.
      const hop = Math.max(0, Math.sin(time * (3 + (i % 3)) + person.phase)) * (0.04 + 0.12 * excited);
      q.setFromAxisAngle(up, -person.face);
      scale.set(person.height, person.height, person.height);
      for (const { mesh, y } of meshes) {
        position.set(person.x, person.y + y * person.height + hop, person.z);
        matrix.compose(position, q, scale);
        mesh.setMatrixAt(i, matrix);
      }
    });
    for (const { mesh } of meshes) { mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); }
  };
  place(0);
  return {
    group,
    people: people.length,
    update(seconds, eye) {
      if (people.length === 0) return;
      const near = Math.hypot(eye.x - finish.x * m, eye.z - finish.y * m);
      if (near > 150) return;
      time += seconds;
      place(near < 45 ? 1 : 0);
    },
    dispose() { for (const d of disposables) d.dispose(); },
  };
}

/**
 * The skier's own tracks in the snow, off the trails: two grooves from the skis, laid as one goes, the oldest
 * taken away when there are many.
 */
export class SkiTracks {
  constructor(max = 3000) {
    this.max = max;
    this.positions = new Float32Array(max * 6 * 3 * 2);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setDrawRange(0, 0);
    this.material = new THREE.MeshBasicMaterial({ color: 0x9fb0c4, transparent: true, opacity: 0.55, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.count = 0;
    this.next = 0;
    this.last = null;
  }

  /** Each frame: where the skier is (world meters), the ground's height there, and whether to lay tracks. */
  update(x, z, heightAt, laying) {
    if (!laying) { this.last = null; return; }
    if (!this.last) { this.last = { x, z }; return; }
    const dx = x - this.last.x;
    const dz = z - this.last.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.6) return;
    if (length > 6) { this.last = { x, z }; return; }
    const rx = -dz / length;
    const rz = dx / length;
    const p = this.positions;
    for (const side of [-0.17, 0.17]) {
      const w = 0.045;
      const quad = [
        [this.last.x + rx * (side - w), this.last.z + rz * (side - w)],
        [this.last.x + rx * (side + w), this.last.z + rz * (side + w)],
        [x + rx * (side + w), z + rz * (side + w)],
        [x + rx * (side - w), z + rz * (side - w)],
      ];
      const order = [0, 1, 2, 0, 2, 3];
      let o = this.next * 18;
      for (const k of order) {
        const [qx, qz] = quad[k];
        p[o++] = qx;
        p[o++] = heightAt(qx, qz) + 0.02;
        p[o++] = qz;
      }
      this.next = (this.next + 1) % (this.max * 2);
      this.count = Math.min(this.count + 1, this.max * 2);
    }
    this.geometry.setDrawRange(0, this.count * 6);
    this.geometry.attributes.position.needsUpdate = true;
    this.last = { x, z };
  }

  clear() {
    this.count = 0;
    this.next = 0;
    this.last = null;
    this.geometry.setDrawRange(0, 0);
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
