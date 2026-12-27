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
