// The race seen with the skier's own eyes, in 3D: the world of the course (world.js) round the skier, and the
// map in the map holder on the chest, as in a real ski-O race. The race itself (speed, trails, controls, time) is
// the same as on the 2D map: this only shows it. The map in the holder is the race's own map drawing, turned so
// the way the skier looks is up, as a skier turns the holder.
import * as THREE from '../vendor/three.min.js';
import { buildWorld } from './world.js';
import { placeOf } from './places.js';
import { SkierRig } from './skier3d.js';
import { Snowfall, thumbCompass, RaceSounds, startPlace, finishCrowd, SkiTracks } from './extras.js';

/** The eyes are this high (m) above the snow. */
const EYE_HEIGHT = 1.7;
/** How the eyes go up and down with each push, in meters, at full speed. */
const BOB_METERS = 0.035;
/** Pushes per second, at full speed. */
const BOB_RATE = 1.1;
/** The height of the eyes follows the ground this smoothly (seconds). */
const HEIGHT_SECONDS = 0.25;
/** The map holder's picture has this many pixels each way. */
const HOLDER_PIXELS = 1024;
/** The map holder, as seen: low on the chest, or lifted up to read. */
const HOLDER_DOWN = { y: -0.37, z: -0.5, tilt: -0.6, size: 0.3 };
const HOLDER_UP = { y: -0.1, z: -0.5, tilt: -0.08, size: 0.5 };
/** The eyes turn after the way skied this smoothly (seconds), so they look straight along the trail. */
const TURN_SECONDS = 0.12;
/** The holder goes up or down in about this many seconds. */
const HOLDER_SECONDS = 0.07;

export class FirstPersonView {
  constructor(race) {
    this.race = race;
    this.course = race.course;
    this.place = placeOf(this.course.id);
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'view3d';
    race.canvas.after(this.canvas);
    this.hint = document.createElement('div');
    this.hint.className = 'view3d-hint';
    this.hint.textContent = 'Bygger 3D-världen …';
    this.canvas.after(this.hint);
    this.lifted = false;
    this.holderShare = 0;
    this.bob = 0;
    this.eyeY = null;
    this.ready = false;
    this.sounds = new RaceSounds();
    this.punches = 0;
    this.onKey = (e) => {
      this.sounds.wake();
      if (e.code === 'KeyK' && !e.repeat) this.lifted = !this.lifted;
    };
    this.onTouch = () => this.sounds.wake();
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('pointerdown', this.onTouch);
    // Built a moment later, so the note is on the screen while the world is made.
    this.timer = setTimeout(() => this.build(), 30);
  }

  build() {
    const sky = this.place.sky;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(sky.horizon);
    this.scene.fog = new THREE.Fog(sky.fog, sky.fogNear, sky.fogFar);
    this.scene.add(new THREE.HemisphereLight(0xf2f7ff, 0xc8d0d8, 2.3));
    const sun = new THREE.DirectionalLight(sky.sun, 1.5);
    sun.position.set(-0.4, sky.sunHeight, -0.8).normalize();
    this.scene.add(sun);
    this.dome = skyDome(sky);
    this.scene.add(this.dome);

    this.world = buildWorld(this.course, this.place);
    this.scene.add(this.world.group);
    // The start (its clock, gate and flags), the people at the finish, and one's own tracks off the trails.
    const m = this.course.metersPerPixel;
    const meters = (x, z) => this.world.heightAt(x / m, z / m);
    const layout = this.race.layout;
    this.start = startPlace(layout.start, layout.startHeading ?? 0, this.world.heightAt, m);
    this.scene.add(this.start.group);
    const last = layout.controls[layout.controls.length - 1] ?? layout.start;
    // People and posts stand a few meters from the trails' lines (the finish area may be all trail on the map).
    const free = (x, y) => {
      const ix = Math.round(x);
      const iy = Math.round(y);
      if (ix < 0 || iy < 0 || ix >= this.course.width || iy >= this.course.height) return false;
      const near = this.course.graph.nearest({ x, y });
      return (!near || near.gap * m > 3.6) && !this.course.isBlocked(ix, iy);
    };
    this.crowd = finishCrowd(layout.finish, Math.atan2(layout.finish.x - last.x, last.y - layout.finish.y),
      this.world.heightAt, m, free);
    this.scene.add(this.crowd.group);
    this.tracks = new SkiTracks();
    this.tracks.heightAt = meters;
    this.scene.add(this.tracks.mesh);
    if (this.place.snowfall !== 0) {
      this.snow = new Snowfall();
      this.scene.add(this.snow.points);
    }

    this.camera = new THREE.PerspectiveCamera(70, 1, 0.05, sky.fogFar + 60);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    // The skier's own skis, poles and arms, and the map holder: drawn after the world, in the eyes' space, so the
    // snow or a tree never cuts them.
    this.rigScene = new THREE.Scene();
    this.rigScene.add(new THREE.HemisphereLight(0xf2f7ff, 0x9aa4ae, 2.2));
    const rigSun = new THREE.DirectionalLight(sky.sun, 1.2);
    rigSun.position.set(-0.5, 1, 0.4);
    this.rigScene.add(rigSun);
    this.rigCamera = new THREE.PerspectiveCamera(70, 1, 0.02, 20);
    this.rig = new SkierRig();
    this.rigScene.add(this.rig.group);
    this.renderer.autoClear = false;
    this.buildHolder();
    this.resize();
    this.onResize = () => this.resize();
    window.addEventListener('resize', this.onResize);
    this.hint.textContent = this.race.followTrails
      ? '↑ åk  ·  mellanslag bromsa  ·  tryck ← → välj väg  ·  håll ← → gena  ·  ↓ vänd  ·  K läs kartan'
      : '↑ åk  ·  ← → styr  ·  mellanslag bromsa  ·  ↓ vänd  ·  K läs kartan  ·  T följ spåren';
    this.hintUntil = performance.now() + 8000;
    this.ready = true;
  }

  /** The map holder: a dark board with the map on it, held in front of the chest. */
  buildHolder() {
    this.holderCanvas = document.createElement('canvas');
    this.holderCanvas.width = HOLDER_PIXELS;
    this.holderCanvas.height = HOLDER_PIXELS;
    this.holderG = this.holderCanvas.getContext('2d');
    this.holderTexture = new THREE.CanvasTexture(this.holderCanvas);
    this.holderTexture.colorSpace = THREE.SRGBColorSpace;
    this.holderTexture.anisotropy = 4;
    this.holder = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 0.04),
      new THREE.MeshBasicMaterial({ color: 0x1d2228, fog: false }));
    board.position.z = -0.025;
    const map = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: this.holderTexture, fog: false }));
    this.holder.add(board, map);
    map.position.z = 0.002;
    // The thumb compass, at the lower right corner of the map.
    this.compass = thumbCompass();
    this.compass.position.set(0.38, 0.38, 0.006);
    this.holder.add(this.compass);
    this.rigScene.add(this.holder);
  }

  resize() {
    if (!this.renderer) return;
    const w = this.race.mapBox.clientWidth;
    const h = this.race.mapBox.clientHeight;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.camera.aspect = w / Math.max(1, h);
    // A narrow screen (a phone held upright) sees more to the sides.
    this.camera.fov = this.camera.aspect < 1 ? 85 : 70;
    this.camera.updateProjectionMatrix();
    this.rigCamera.aspect = this.camera.aspect;
    this.rigCamera.fov = this.camera.fov;
    this.rigCamera.updateProjectionMatrix();
  }

  /** Called after each frame of the race. */
  render(realSeconds) {
    if (!this.ready) return;
    const race = this.race;
    const m = this.course.metersPerPixel;
    const p = race.skier.position;
    const look = race.lookHeading ?? race.skier.heading;
    if (this.heading == null) this.heading = look;
    const turn = Math.atan2(Math.sin(look - this.heading), Math.cos(look - this.heading));
    this.heading += Math.abs(turn) > 1.2 ? turn : turn * (1 - Math.exp(-realSeconds / TURN_SECONDS));
    const heading = this.heading;
    const ground = this.world.heightAt(p.x, p.y);
    const speedShare = Math.min(1, (race.skier.speedKmh || 0) / 25);
    this.bob += realSeconds * BOB_RATE * Math.PI * 2 * (speedShare > 0.05 ? 1 : 0);
    // On a bumpy track (a snowmobile track, less on a narrow one) the skier goes up and down and rocks side to
    // side over the bumps one sees in the track (world.bumpAt), more the faster; a wide trail is smooth.
    const under = this.world.bumpAt(p.x, p.y);
    const { left, right } = under;
    this.rough = (this.rough ?? 0) + (under.rough - (this.rough ?? 0)) * (1 - Math.exp(-realSeconds / 0.3));
    const rock = Math.atan2(left - right, 0.7) * 0.7;
    this.rock = (this.rock ?? 0) + (rock - (this.rock ?? 0)) * (1 - Math.exp(-realSeconds / 0.08));
    const target = ground + EYE_HEIGHT + Math.sin(this.bob) * BOB_METERS * speedShare;
    this.eyeY = this.eyeY == null ? target : this.eyeY + (target - this.eyeY) * (1 - Math.exp(-realSeconds / HEIGHT_SECONDS));
    // The bumps at once, not smoothed away (the legs take some of them).
    this.bumpLift = (this.bumpLift ?? 0) + (under.lift * 0.8 - (this.bumpLift ?? 0)) * (1 - Math.exp(-realSeconds / 0.06));
    const sway = this.rig.update(realSeconds, { speedKmh: race.skier.speedKmh, trail: race.trail?.key ?? 'none',
      braking: !!race.braking,
      grade: Number.isFinite(race.grade) ? race.grade : 0 });
    // Skating, the eyes go over to each side in turn.
    this.camera.position.set(p.x * m + Math.cos(heading) * sway, this.eyeY + this.bumpLift, p.y * m + Math.sin(heading) * sway);
    // Looking a little down, more so downhill, as a skier looks at the way ahead.
    const ahead = this.world.heightAt(p.x + Math.sin(heading) * 8 / m, p.y - Math.cos(heading) * 8 / m);
    const slope = Math.atan2(ahead - ground, 8);
    this.camera.rotation.set(-0.08 + slope * 0.6, -heading, -sway * 0.25 + (this.rock ?? 0));

    this.dome.position.copy(this.camera.position);
    this.snow?.update(realSeconds, this.camera.position);
    this.start.update();
    this.crowd.update(realSeconds, this.camera.position);
    if (!race.fp && this.tracks.count) this.tracks.clear();
    this.tracks.update(p.x * m, p.y * m, this.tracks.heightAt,
      !!race.fp && !race.fp.onTrail && (race.skier.speedKmh || 0) > 1.5);
    this.updateHolder(realSeconds);
    // The compass's needle points north on the map as it is turned in the holder.
    this.compass.userData.needle.rotation.z = race.cameraTurn ?? look;
    this.sounds.skiing(speedShare, (this.rig.phase ?? 0) % 1);
    // A control punched: the unit beeps, and the time shows for a moment.
    const punched = race.progress.punchTimes.length;
    if (punched > this.punches) this.sounds.beep();
    this.punches = punched;
    // The race's messages (a control taken, the way at the next junction) show in the middle of the view: on the
    // map in the holder they would be too small to read.
    const toastLeft = (race.toastUntil ?? 0) * 1000 - performance.now();
    if (race.toast && race.toast !== this.toastShown && toastLeft > 0) {
      this.hint.textContent = race.toast;
      this.hint.classList.remove('faded');
      this.hintUntil = performance.now() + Math.max(1500, toastLeft);
    }
    this.toastShown = race.toast;
    // A little wider at speed, so the speed is felt.
    const fov = 70 + 8 * speedShare;
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-realSeconds / 0.6));
      this.camera.updateProjectionMatrix();
    }
    if (this.hintUntil && performance.now() > this.hintUntil) {
      this.hint.classList.add('faded');
      this.hintUntil = 0;
    }
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.rigScene, this.rigCamera);
  }

  /** Copies the middle of the race's map drawing into the holder, and moves the holder up or down. */
  updateHolder(realSeconds) {
    const source = this.race.canvas;
    const side = Math.min(source.width, source.height);
    this.holderG.drawImage(source, (source.width - side) / 2, (source.height - side) / 2, side, side,
      0, 0, HOLDER_PIXELS, HOLDER_PIXELS);
    this.holderTexture.needsUpdate = true;
    const goal = this.lifted ? 1 : 0;
    this.holderShare += (goal - this.holderShare) * (1 - Math.exp(-realSeconds / HOLDER_SECONDS));
    const t = this.holderShare;
    const mix = (a, b) => a + (b - a) * t;
    this.holder.position.set(0, mix(HOLDER_DOWN.y, HOLDER_UP.y), mix(HOLDER_DOWN.z, HOLDER_UP.z));
    this.holder.rotation.set(mix(HOLDER_DOWN.tilt, HOLDER_UP.tilt), 0, 0);
    const size = mix(HOLDER_DOWN.size, HOLDER_UP.size);
    this.holder.scale.set(size, size, size);
  }

  dispose() {
    clearTimeout(this.timer);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('pointerdown', this.onTouch);
    this.sounds.dispose();
    this.snow?.dispose();
    this.start?.dispose();
    this.crowd?.dispose();
    this.tracks?.dispose();
    if (this.onResize) window.removeEventListener('resize', this.onResize);
    this.world?.dispose();
    this.rig?.dispose();
    this.holderTexture?.dispose();
    this.renderer?.dispose();
    this.canvas.remove();
    this.hint.remove();
  }
}

/** The sky: a big dome, lighter towards the horizon. */
function skyDome(sky) {
  const geometry = new THREE.SphereGeometry(sky.fogFar + 40, 24, 12);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { top: { value: new THREE.Color(sky.top) }, horizon: { value: new THREE.Color(sky.horizon) } },
    vertexShader: `varying vec3 vWorld;
      void main() { vWorld = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; varying vec3 vWorld;
      void main() { float t = clamp(vWorld.y * 2.2, 0.0, 1.0); gl_FragColor = vec4(mix(horizon, top, t), 1.0); }`,
  });
  const dome = new THREE.Mesh(geometry, material);
  dome.renderOrder = -1;
  return dome;
}
