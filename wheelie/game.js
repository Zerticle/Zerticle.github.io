// Wheelie © 2026 Zerticle. All rights reserved. See LICENSE.
// WHEELIE: a first-person wheelie game.
// The bike pivots about its rear axle; your head only partly follows the pitch,
// so as the nose comes up you watch the bars and front wheel climb into view.
import * as THREE from 'three';

// localStorage can be unavailable (private mode, sandboxed frames)
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* not saved */ } },
};

// ---------------------------------------------------------------- tuning
const T = {
  balance: 70 * Math.PI / 180,   // balance point (needle straight up in the green)
  loopOut: 98 * Math.PI / 180,   // past this you go over backwards
  gravity: 3.0,                  // how hard the bike wants to fall away from balance
  drive: 0.55,                   // nose-up torque per m/s² of engine acceleration
  brake: 0.62,                   // nose-down torque per m/s² of rear braking
  pitchDamp: 0.5,
  maxAccel: 9.5,                 // m/s² at standstill, fades toward top speed
  topSpeed: 46,                  // m/s
  brakeDecel: 8,
  rollTip: 2.6,                  // sideways instability while on one wheel
  rollWeight: 3.6,               // how much shifting your weight helps
  rollCrash: 38 * Math.PI / 180,
  roadHalf: 5,
  wheelieMin: 6 * Math.PI / 180, // counts as a wheelie above this
};
const WHEELBASE = 1.4, WHEEL_R = 0.32;
// The rider's hips ride with the bike; the torso stays more upright, so the
// head (camera) only partly follows the pitch.
const HIP = new THREE.Vector3(0, 0.92, -0.22);   // bike coords (ground origin)
const TORSO = new THREE.Vector3(0, 0.58, -0.2);  // hip -> eye
const EYE = HIP.clone().add(TORSO);
const HEAD_FOLLOW = 0.3;                         // share of bike pitch the torso follows
const DEG = 180 / Math.PI;

// ---------------------------------------------------------------- renderer / scene
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const SKY = new THREE.Color(0xf3b77a);
scene.background = makeSkyTexture();
scene.fog = new THREE.Fog(SKY, 70, 300);

const camera = new THREE.PerspectiveCamera(75, 1, 0.03, 900);
scene.add(new THREE.HemisphereLight(0xffe4c4, 0x3c5a2a, 1.4));
const sun = new THREE.DirectionalLight(0xffd2a0, 2.2);
sun.position.set(-40, 60, -80);
scene.add(sun);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w / h < 1 ? 90 : 75;   // portrait phones need a wider view
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- textures
function canvasTex(w, h, draw, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
function noise(g, w, h, n, colors, size = 2) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[(Math.random() * colors.length) | 0];
    g.fillRect(Math.random() * w, Math.random() * h, size, size);
  }
}
function makeSkyTexture() {
  const t = canvasTex(2, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#3d6db5');
    gr.addColorStop(0.45, '#9db8d8');
    gr.addColorStop(0.5, '#f3b77a');
    gr.addColorStop(1, '#f3b77a');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

// Road: 10 m wide, one texture tile = 12 m
const ROAD_TILE = 12, ROAD_LEN = 720;
const roadTex = canvasTex(256, 512, (g, w, h) => {
  g.fillStyle = '#3a3a3e'; g.fillRect(0, 0, w, h);
  noise(g, w, h, 9000, ['#333337', '#45454a', '#2c2c30', '#4d4d52']);
  g.fillStyle = '#e8e8e8';
  g.fillRect(10, 0, 7, h); g.fillRect(w - 17, 0, 7, h);       // edge lines
  g.fillStyle = '#f2c230';
  g.fillRect(w / 2 - 4, 0, 8, h * 0.45);                       // dashed centre
}, 1, ROAD_LEN / ROAD_TILE);
const road = new THREE.Mesh(
  new THREE.PlaneGeometry(10, ROAD_LEN),
  new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.95 }));
road.rotation.x = -Math.PI / 2;
road.position.y = 0.01;
scene.add(road);

const GRASS_TILE = 20;
const grassTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#5b8a3a'; g.fillRect(0, 0, w, h);
  noise(g, w, h, 6000, ['#4e7d32', '#6a9a44', '#557f36', '#7aa450'], 3);
}, 30, ROAD_LEN / GRASS_TILE);
const grass = new THREE.Mesh(
  new THREE.PlaneGeometry(GRASS_TILE * 30, ROAD_LEN),
  new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 }));
grass.rotation.x = -Math.PI / 2;
scene.add(grass);

// shoulders (gravel strip either side of the road)
const gravelTex = canvasTex(64, 256, (g, w, h) => {
  g.fillStyle = '#8a7a62'; g.fillRect(0, 0, w, h);
  noise(g, w, h, 1500, ['#776a55', '#9b8b72', '#6c604c']);
}, 1, ROAD_LEN / ROAD_TILE);
const shoulders = [];
for (const s of [-1, 1]) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6, ROAD_LEN),
    new THREE.MeshStandardMaterial({ map: gravelTex, roughness: 1 }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(s * 5.8, 0.005, 0);
  scene.add(m); shoulders.push(m);
}

// distant mountains ride along with you, so they never get closer
const mountains = new THREE.Group();
{
  const mat = new THREE.MeshStandardMaterial({ color: 0x8a7aa0, flatShading: true, fog: false });
  const snow = new THREE.MeshStandardMaterial({ color: 0xf4eef0, flatShading: true, fog: false });
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + Math.random() * 0.2;
    const r = 520 + Math.random() * 120, hgt = 60 + Math.random() * 110;
    const m = new THREE.Mesh(new THREE.ConeGeometry(70 + Math.random() * 60, hgt, 5), mat);
    m.position.set(Math.sin(a) * r, hgt / 2 - 4, Math.cos(a) * r);
    m.rotation.y = Math.random() * 3;
    mountains.add(m);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(18, hgt * 0.22, 5), snow);
    cap.position.copy(m.position); cap.position.y = hgt - 4 - hgt * 0.11 + 0.5;
    cap.rotation.y = m.rotation.y;
    mountains.add(cap);
  }
}
scene.add(mountains);

// ---------------------------------------------------------------- roadside props (recycled)
const SPAN = 320;  // props live from 20 m behind you to 300 m ahead
const props = [];
const treeMats = [0x2f6b2f, 0x3d7a34, 0x4b8a3c, 0x2a5d36].map(c =>
  new THREE.MeshStandardMaterial({ color: c, flatShading: true }));
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2f });
function makeTree() {
  const g = new THREE.Group();
  const s = 0.8 + Math.random() * 1.2;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 1.6), trunkMat);
  trunk.position.y = 0.8; g.add(trunk);
  const mat = treeMats[(Math.random() * treeMats.length) | 0];
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(new THREE.ConeGeometry(1.5 - i * 0.35, 2.2, 7), mat);
    c.position.y = 2 + i * 1.1; g.add(c);
  }
  g.scale.setScalar(s);
  return g;
}
const poleMat = new THREE.MeshStandardMaterial({ color: 0x9a9aa0, metalness: 0.6, roughness: 0.4 });
function makeLamp(side) {
  const g = new THREE.Group();
  const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 6.5), poleMat);
  p.position.y = 3.25; g.add(p);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.08), poleMat);
  arm.position.set(-side * 0.75, 6.4, 0); g.add(arm);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.15, 0.25),
    new THREE.MeshStandardMaterial({ color: 0xfff1c0, emissive: 0xffd27a, emissiveIntensity: 0.6 }));
  lamp.position.set(-side * 1.5, 6.32, 0); g.add(lamp);
  return g;
}
const houseCols = [0xd9cbb0, 0xc77d5a, 0xe8e2d0, 0x9fb7c9, 0xd6a65b];
function makeHouse() {
  const g = new THREE.Group();
  const w = 5 + Math.random() * 4, d = 5 + Math.random() * 3, h = 3 + Math.random() * 3;
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color: houseCols[(Math.random() * 5) | 0] }));
  body.position.y = h / 2; g.add(body);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, 2.4, 4),
    new THREE.MeshStandardMaterial({ color: 0x8c3b2e, flatShading: true }));
  roof.position.y = h + 1.2; roof.rotation.y = Math.PI / 4; g.add(roof);
  return g;
}
function addProp(obj, spacing, place) {
  const p = { obj, spacing, place };
  props.push(p);
  scene.add(obj);
  return p;
}
for (let i = 0; i < 70; i++) {
  addProp(makeTree(), SPAN, (o) => {
    const side = Math.random() < 0.5 ? -1 : 1;
    o.position.x = side * (9 + Math.random() * 45);
  });
}
for (let i = 0; i < 8; i++) {
  addProp(makeHouse(), SPAN, (o) => {
    const side = Math.random() < 0.5 ? -1 : 1;
    o.position.x = side * (16 + Math.random() * 30);
    o.rotation.y = Math.random() * Math.PI;
  });
}
// lamps alternate sides every 40 m
const lamps = [];
for (let i = 0; i < 8; i++) {
  const side = i % 2 ? 1 : -1;
  const l = makeLamp(side);
  l.position.set(side * 7, 0, -i * 40);
  scene.add(l); lamps.push(l);
}
// distance signs every 100 m
const signs = [];
for (let i = 0; i < 4; i++) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Group();
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.9),
    new THREE.MeshStandardMaterial({ map: tex }));
  board.position.y = 2.2; g.add(board);
  for (const s of [-0.7, 0.7]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2), poleMat);
    post.position.set(s, 1.1, -0.02); g.add(post);
  }
  g.position.x = 7.4; g.rotation.y = -0.25;
  scene.add(g);
  signs.push({ g, c, tex, at: -1 });
}
function drawSign(s, metres) {
  const g = s.c.getContext('2d');
  g.fillStyle = '#1f6f3a'; g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(8, 8, 240, 112);
  g.fillStyle = '#fff'; g.font = 'bold 64px sans-serif'; g.textAlign = 'center';
  g.textBaseline = 'middle'; g.fillText(metres + ' m', 128, 68);
  s.tex.needsUpdate = true; s.at = metres;
}

// speed bumps
const bumpTex = canvasTex(256, 16, (g, w, h) => {
  for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#111' : '#f2c230'; g.fillRect(i * 16, 0, 16, h); }
});
const bumps = [];
for (let i = 0; i < 4; i++) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(10, 0.09, 0.45),
    new THREE.MeshStandardMaterial({ map: bumpTex }));
  m.position.y = 0.045;
  scene.add(m);
  bumps.push({ m, d: 0, front: false, rear: false });
}

// ---------------------------------------------------------------- the bike
// Hierarchy: yaw -> roll (about ground contact) -> pitch (about rear axle) -> parts
const yawG = new THREE.Group(), rollG = new THREE.Group(), pitchG = new THREE.Group(), bike = new THREE.Group();
scene.add(yawG); yawG.add(rollG); rollG.add(pitchG); pitchG.add(bike);
pitchG.position.y = WHEEL_R;   // pivot at rear axle
bike.position.y = -WHEEL_R;    // parts below are in ground coords

const M = {
  black: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xd8d8dc, metalness: 0.9, roughness: 0.25 }),
  paint: new THREE.MeshStandardMaterial({ color: 0xd62828, metalness: 0.3, roughness: 0.35 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x2b2b30, metalness: 0.5, roughness: 0.5 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.8 }),
  sleeve: new THREE.MeshStandardMaterial({ color: 0x1d3557, roughness: 0.85 }),
  dial: new THREE.MeshStandardMaterial({ color: 0x0c0c0c, emissive: 0x112211 }),
  mirror: new THREE.MeshStandardMaterial({ color: 0xb8c8d8, metalness: 1, roughness: 0.1, emissive: 0x334455 }),
  lens: new THREE.MeshStandardMaterial({ color: 0xfff6d0, emissive: 0xfff2b0, emissiveIntensity: 0.4 }),
};
function cyl(r1, r2, len, mat, seg = 12) { return new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, seg), mat); }
// Place a cylinder between two points
function rod(a, b, r, mat) {
  const m = cyl(r, r, a.distanceTo(b), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}
function makeWheel() {
  const w = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R - 0.06, 0.07, 12, 32), M.black);
  tire.rotation.y = Math.PI / 2; w.add(tire);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R - 0.11, 0.015, 6, 32), M.chrome);
  rim.rotation.y = Math.PI / 2; w.add(rim);
  for (let i = 0; i < 5; i++) {                 // cast spokes so the spin reads
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.03, WHEEL_R * 2 - 0.22, 0.04), M.dark);
    s.rotation.x = (i / 5) * Math.PI; w.add(s);
  }
  const hub = cyl(0.05, 0.05, 0.16, M.chrome); hub.rotation.z = Math.PI / 2; w.add(hub);
  const disc = cyl(0.14, 0.14, 0.01, M.chrome, 24); disc.rotation.z = Math.PI / 2; disc.position.x = 0.07; w.add(disc);
  return w;
}
const frontWheel = makeWheel(); frontWheel.position.set(0, WHEEL_R, -WHEELBASE); bike.add(frontWheel);
const rearWheel = makeWheel(); rearWheel.position.set(0, WHEEL_R, 0); bike.add(rearWheel);
{
  const head = new THREE.Vector3(0, 0.98, -1.12);
  for (const s of [-0.09, 0.09]) {
    bike.add(rod(new THREE.Vector3(s, head.y + 0.08, head.z), new THREE.Vector3(s, WHEEL_R, -WHEELBASE), 0.028, M.chrome));
  }
  const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.12), M.dark);
  clamp.position.set(0, head.y + 0.08, head.z); bike.add(clamp);
  // fender
  const fender = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL_R + 0.05, WHEEL_R + 0.05, 0.16, 16, 1, true, -0.4, 1.9), M.paint);
  fender.rotation.z = Math.PI / 2; fender.position.copy(frontWheel.position); fender.material.side = THREE.DoubleSide;
  bike.add(fender);
  // headlight
  const hl = cyl(0.1, 0.12, 0.12, M.dark, 16); hl.rotation.x = Math.PI / 2; hl.position.set(0, 0.92, -1.27); bike.add(hl);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.095, 16), M.lens);
  lens.position.set(0, 0.92, -1.335); lens.rotation.y = Math.PI; bike.add(lens);
  // handlebar
  const bar = cyl(0.016, 0.016, 0.78, M.chrome); bar.rotation.z = Math.PI / 2; bar.position.set(0, 1.08, -1.02); bike.add(bar);
  bike.add(rod(new THREE.Vector3(0, head.y + 0.1, head.z), new THREE.Vector3(0, 1.08, -1.02), 0.025, M.chrome));
  for (const s of [-1, 1]) {
    const grip = cyl(0.024, 0.024, 0.13, M.black); grip.rotation.z = Math.PI / 2; grip.position.set(s * 0.33, 1.08, -1.02); bike.add(grip);
    bike.add(rod(new THREE.Vector3(s * 0.24, 1.08, -1.02), new THREE.Vector3(s * 0.36, 1.24, -1.1), 0.007, M.dark));
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.055, 0.015), M.dark);
    mirror.position.set(s * 0.37, 1.26, -1.1); bike.add(mirror);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.088, 0.045), M.mirror);
    glass.position.set(s * 0.37, 1.26, -1.091); bike.add(glass);
    const lever = rod(new THREE.Vector3(s * 0.25, 1.09, -1.05), new THREE.Vector3(s * 0.4, 1.08, -1.1), 0.008, M.chrome);
    bike.add(lever);
  }
  // instrument pod with a needle we can animate
  const pod = cyl(0.075, 0.075, 0.05, M.dark, 20); pod.rotation.x = Math.PI / 2 - 0.5; pod.position.set(0, 1.12, -1.08); bike.add(pod);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.065, 20), M.dial);
  face.position.set(0, 1.135, -1.06); face.rotation.x = -Math.PI / 2 + 0.5 + Math.PI / 2 - Math.PI / 2; face.lookAt(EYE); bike.add(face);
  const needle = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.055, 0.002), new THREE.MeshBasicMaterial({ color: 0xff4020 }));
  needle.geometry.translate(0, 0.0275, 0); needle.position.z = 0.002; face.add(needle);
  bike.userData.needle = needle;
  // tank and seat
  const tank = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 14), M.paint);
  tank.scale.set(0.75, 0.55, 1.25); tank.position.set(0, 0.92, -0.68); bike.add(tank);
  const cap = cyl(0.04, 0.04, 0.02, M.chrome, 14); cap.position.set(0, 1.08, -0.72); bike.add(cap);
  const frame = rod(new THREE.Vector3(0, 0.9, -1.1), new THREE.Vector3(0, 0.55, -0.35), 0.05, M.dark); bike.add(frame);
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.32, 0.45), M.dark); engine.position.set(0, 0.45, -0.7); bike.add(engine);
  const swing = rod(new THREE.Vector3(0.12, WHEEL_R, 0), new THREE.Vector3(0.12, 0.42, -0.45), 0.03, M.dark); bike.add(swing);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.6), M.black); seat.position.set(0, 0.86, -0.15); bike.add(seat);
  // gloves stay on the grips; the arms are rebuilt each frame (see updateArms)
  for (const s of [-1, 1]) {
    const hand = new THREE.Vector3(s * 0.33, 1.09, -1.0);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), M.glove);
    glove.scale.set(1.4, 0.9, 1); glove.position.copy(hand).add(new THREE.Vector3(0, 0.01, 0)); bike.add(glove);
  }
  const knees = [-1, 1].map(s => { const k = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), M.sleeve); k.position.set(s * 0.22, 0.78, -0.62); return k; });
  knees.forEach(k => bike.add(k));
}

// ---------------------------------------------------------------- input
const keys = new Set();
const touch = { gas: false, brake: false, left: false, right: false };
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'KeyM') toggleMute();
  if ((e.code === 'Space' || e.code === 'Enter') && state !== 'riding') startRun();
  audioWake();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
for (const b of document.querySelectorAll('#touch button')) {
  const k = b.dataset.k;
  const on = (e) => { e.preventDefault(); touch[k] = true; b.classList.add('on'); audioWake(); };
  const off = (e) => { e.preventDefault(); touch[k] = false; b.classList.remove('on'); };
  b.addEventListener('pointerdown', on);
  b.addEventListener('pointerup', off);
  b.addEventListener('pointercancel', off);
  b.addEventListener('pointerleave', off);
}
document.getElementById('startBtn').onclick = () => { audioWake(); startRun(); };
document.getElementById('againBtn').onclick = () => { audioWake(); startRun(); };

let padWasA = false;
const smooth = { gas: 0, brake: 0, lean: 0 };
function readInput(dt) {
  let gas = 0, brake = 0, lean = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp') || touch.gas) gas = 1;
  if (keys.has('KeyS') || keys.has('ArrowDown') || touch.brake) brake = 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft') || touch.left) lean -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight') || touch.right) lean += 1;
  // digital inputs ramp in so tapping can feather the throttle
  smooth.gas += (gas - smooth.gas) * Math.min(1, dt * 7);
  smooth.brake += (brake - smooth.brake) * Math.min(1, dt * 10);
  smooth.lean += (lean - smooth.lean) * Math.min(1, dt * 8);
  const out = { ...smooth };
  for (const p of navigator.getGamepads ? navigator.getGamepads() : []) {
    if (!p) continue;
    const rt = p.buttons[7]?.value ?? 0, lt = p.buttons[6]?.value ?? 0, ax = p.axes[0] ?? 0;
    if (rt > 0.02) out.gas = Math.max(out.gas, rt);
    if (lt > 0.02) out.brake = Math.max(out.brake, lt);
    if (Math.abs(ax) > 0.12) out.lean = ax;
    const a = !!(p.buttons[0]?.pressed || p.buttons[9]?.pressed);
    if (a && !padWasA && state !== 'riding') startRun();
    padWasA = a;
    if (rt > 0.05 || lt > 0.05) audioWake();
  }
  return out;
}

// ---------------------------------------------------------------- sound
let actx = null, eng = null, muted = store.get('wheelie.muted') === '1';
function audioWake() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    const master = actx.createGain(); master.gain.value = muted ? 0 : 0.35; master.connect(actx.destination);
    const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 3; lp.connect(master);
    const gain = actx.createGain(); gain.gain.value = 0.1; gain.connect(lp);
    const o1 = actx.createOscillator(); o1.type = 'sawtooth';
    const o2 = actx.createOscillator(); o2.type = 'square';
    const g2 = actx.createGain(); g2.gain.value = 0.5;
    o1.connect(gain); o2.connect(g2); g2.connect(gain);
    o1.start(); o2.start();
    // wind noise
    const buf = actx.createBuffer(1, actx.sampleRate * 2, actx.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ns = actx.createBufferSource(); ns.buffer = buf; ns.loop = true;
    const nf = actx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 600; nf.Q.value = 0.6;
    const ng = actx.createGain(); ng.gain.value = 0;
    ns.connect(nf); nf.connect(ng); ng.connect(master); ns.start();
    eng = { master, lp, gain, o1, o2, ng };
  } catch (e) { actx = null; }
}
function toggleMute() {
  muted = !muted;
  store.set('wheelie.muted', muted ? '1' : '0');
  if (eng) eng.master.gain.value = muted ? 0 : 0.35;
  flash(muted ? 'SOUND OFF' : 'SOUND ON', 0.8);
}
function thud(strength) {
  if (!actx || muted) return;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(110, actx.currentTime);
  o.frequency.exponentialRampToValueAtTime(40, actx.currentTime + 0.18);
  g.gain.setValueAtTime(Math.min(0.6, strength), actx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 0.25);
  o.connect(g); g.connect(eng.master); o.start(); o.stop(actx.currentTime + 0.3);
}

// ---------------------------------------------------------------- game state
const GEARS = [11, 18, 26, 34, 47];   // top speed per gear, m/s
let state = 'title';
let s;   // physics state
let best = parseFloat(store.get('wheelie.best') || '0');
let shake = 0, crashT = 0, msgT = 0;
function freshState() {
  return {
    dist: 0, v: 6, x: 0, heading: 0,
    th: 0, om: 0,             // pitch (rad), pitch rate
    ph: 0, pom: 0,            // roll (rad, + = right), roll rate
    distub: 0,                // wandering sideways disturbance
    wheelie: 0, runTotal: 0, runBest: 0, inWheelie: false,
    gear: 0, rpm: 1500, accel: 0,
    crash: null, nextBump: 160,
    wheelSpin: 0,
  };
}
s = freshState();

function startRun() {
  s = freshState();
  state = 'riding';
  crashT = 0;
  for (const b of bumps) { b.d = -1000; b.front = b.rear = true; }
  for (const sg of signs) sg.at = -1;
  for (const p of props) { p.obj.position.z = -(Math.random() * SPAN - 20); p.place(p.obj); }
  document.getElementById('title').classList.add('hidden');
  document.getElementById('over').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  document.getElementById('touch').classList.toggle('hidden', !isTouch);
  flash('GO!', 0.8);
}

function flash(text, secs) {
  const m = document.getElementById('msg');
  m.textContent = text; m.classList.add('show'); msgT = secs;
}

function endWheelie() {
  if (s.wheelie > 3) {
    if (s.wheelie > s.runBest) s.runBest = s.wheelie;
    if (s.wheelie > best) {
      best = s.wheelie; store.set('wheelie.best', best.toFixed(1));
      flash('NEW RECORD ' + best.toFixed(1) + ' m', 1.6);
    } else if (s.wheelie > 25) {
      flash(s.wheelie.toFixed(1) + ' m', 1.1);
    }
  }
  s.wheelie = 0; s.inWheelie = false;
}

function crash(why) {
  if (s.crash) return;
  const w = s.wheelie;
  endWheelie();
  s.crash = why;
  state = 'crashed';
  crashT = 0;
  msgT = 0; document.getElementById('msg').classList.remove('show');
  shake = 1;
  thud(0.7);
  document.getElementById('overTitle').textContent = why === 'loop' ? 'LOOPED IT!' : 'DOWN SHE GOES';
  document.getElementById('overWhy').textContent = why === 'loop'
    ? 'Too far past the balance point: tap the rear brake to bring the nose down.'
    : why === 'side' ? 'Tipped over sideways: shift your weight against the lean.'
    : 'Ran out of road.';
  const rec = s.runBest >= best && s.runBest > 0;
  document.getElementById('overStats').innerHTML =
    `Last wheelie <b>${w.toFixed(1)} m</b><br>` +
    `Longest this run <b>${s.runBest.toFixed(1)} m</b> ${rec ? '<span class="rec">NEW RECORD!</span>' : ''}<br>` +
    `Total wheelie distance ${s.runTotal.toFixed(0)} m · rode ${s.dist.toFixed(0)} m<br>` +
    `All-time best ${best.toFixed(1)} m`;
}

// ---------------------------------------------------------------- physics
function step(dt, inp) {
  if (state === 'crashed') {
    // slide to a stop while the camera tumbles
    s.v = Math.max(0, s.v - 12 * dt);
    s.dist += s.v * dt;
    crashT += dt;
    if (crashT > 1.4 && document.getElementById('over').classList.contains('hidden')) {
      document.getElementById('over').classList.remove('hidden');
      document.getElementById('touch').classList.add('hidden');
    }
    return;
  }
  if (state !== 'riding') {          // title screen: idle cruise
    s.v = 8; s.dist += s.v * dt;
    return;
  }

  const up = s.th > 0.0005;
  // engine and brake (longitudinal)
  const g = GEARS.findIndex(top => s.v < top * 0.97);
  s.gear = g < 0 ? GEARS.length - 1 : g;
  const power = T.maxAccel * Math.max(0, 1 - s.v / T.topSpeed) * (1.15 - s.gear * 0.06);
  const engineA = inp.gas * power;
  const brakeA = inp.brake * T.brakeDecel * (s.v > 0.3 ? 1 : 0);
  const drag = 0.004 * s.v * s.v + 0.25 + (Math.abs(s.x) > T.roadHalf + 0.8 ? 2.5 : 0);
  s.accel = engineA - brakeA - drag;
  s.v = Math.max(0, s.v + s.accel * dt);
  const lo = s.gear === 0 ? 0 : GEARS[s.gear - 1] * 0.8;
  const target = 1400 + 9600 * Math.min(1, Math.max(0, (s.v - lo) / (GEARS[s.gear] - lo)));
  s.rpm += (target + inp.gas * 900 - s.rpm) * Math.min(1, dt * 8);

  // pitch: gravity pulls away from the balance point, drive lifts, rear brake drops
  let al = -T.gravity * Math.cos(s.th + (Math.PI / 2 - T.balance))
    + T.drive * engineA - T.brake * brakeA - T.pitchDamp * s.om;
  if (!up && al < 0) { al = 0; if (s.om < 0) s.om = 0; }   // front wheel takes the load
  s.om += al * dt;
  s.th += s.om * dt;
  if (s.th <= 0) {
    if (s.om < -1.2) { shake = Math.min(1, shake - s.om * 0.25); thud(-s.om * 0.12); }
    s.th = 0; s.om = s.om < -0.6 ? -s.om * 0.15 : 0;
  }
  if (s.th > T.loopOut) return crash('loop');

  // roll: stable on two wheels; on one wheel it tips unless you counter it.
  // A spinning rear wheel helps: more speed, less tip.
  const wheelie = s.th > T.wheelieMin;
  s.distub += (Math.random() - 0.5) * dt * 5;
  s.distub *= Math.pow(0.4, dt);
  let ral;
  if (wheelie) {
    const tip = T.rollTip / (1 + s.v / 18);
    ral = tip * Math.sin(s.ph) + T.rollWeight * inp.lean + s.distub * 1.2 - 1.2 * s.pom;
  } else {
    const lean = inp.lean * 0.3 * Math.min(1, s.v / 15);     // lean into the turn
    ral = 18 * (lean - s.ph) - 7 * s.pom;
  }
  s.pom += ral * dt;
  s.ph += s.pom * dt;
  if (Math.abs(s.ph) > T.rollCrash) return crash('side');

  // steering / lateral movement
  const hTarget = wheelie ? s.ph * 0.35 : inp.lean * 0.07;
  s.heading += (hTarget - s.heading) * Math.min(1, dt * 2.5);
  s.x += Math.sin(s.heading) * s.v * dt;
  if (Math.abs(s.x) > T.roadHalf + 0.8) { s.distub += (Math.random() - 0.5) * dt * 30; shake = Math.max(shake, 0.15); }
  if (Math.abs(s.x) > 28) return crash('road');

  const dd = s.v * dt;
  s.dist += dd;
  s.wheelSpin += dd / WHEEL_R;

  // wheelie distance
  if (wheelie) { s.inWheelie = true; s.wheelie += dd; s.runTotal += dd; }
  else if (s.inWheelie && s.th < 0.01) endWheelie();

  // speed bumps
  if (s.dist + 300 > s.nextBump) {
    const b = bumps.find(b => b.d < s.dist - 10);
    if (b) { b.d = s.nextBump; b.front = b.rear = false; }
    s.nextBump += 110 + Math.random() * 160;
  }
  const frontD = s.dist + WHEELBASE * Math.cos(s.th);
  for (const b of bumps) {
    if (!b.front && frontD >= b.d) {
      b.front = true;
      if (s.th < 0.12) { s.om += 1.2 + s.v * 0.03; shake = Math.max(shake, 0.5); thud(0.3); }
    }
    if (!b.rear && s.dist >= b.d) {
      b.rear = true;
      s.om += (Math.random() * 2.2 - 0.8) * (0.5 + s.v / 40);
      s.pom += (Math.random() - 0.5) * 0.9;
      shake = Math.max(shake, 0.6); thud(0.35);
    }
  }
}

// ---------------------------------------------------------------- per-frame visuals
const eyeW = new THREE.Vector3(), torsoW = new THREE.Vector3(), barsW = new THREE.Vector3(), standW = new THREE.Vector3();
// arms: shoulder -> elbow -> glove, rebuilt each frame between the torso and the grips
const arms = [-1, 1].map(side => {
  const upper = cyl(0.055, 0.05, 1, M.sleeve), lower = cyl(0.048, 0.042, 1, M.sleeve);
  scene.add(upper, lower);
  return { side, upper, lower };
});
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpE = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
function placeRod(m, a, b) {
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.scale.set(1, a.distanceTo(b), 1);
  m.quaternion.setFromUnitVectors(UP, tmpE.copy(b).sub(a).normalize());
}
function updateArms() {
  for (const a of arms) {
    // shoulder: hang off the torso, in torso orientation
    tmpA.set(a.side * 0.2, -0.22, 0.02).applyQuaternion(qPitch).applyQuaternion(qRoll).applyQuaternion(qYaw).add(eyeW);
    tmpB.set(a.side * 0.33, 1.09, -0.98); bike.localToWorld(tmpB);
    const reach = tmpA.distanceTo(tmpB), len = 0.62;
    // bend the elbow out and down when the arm is short of full reach
    const bend = Math.sqrt(Math.max(0, (len / 2) ** 2 - (reach / 2) ** 2));
    const mid = tmpE.copy(tmpA).add(tmpB).multiplyScalar(0.5);
    const out = new THREE.Vector3(a.side * 0.8, -0.6, 0).normalize().applyQuaternion(qRoll).applyQuaternion(qYaw);
    const elbow = mid.clone().addScaledVector(out, bend);
    placeRod(a.upper, tmpA, elbow);
    placeRod(a.lower, elbow, tmpB);
  }
}
const qYaw = new THREE.Quaternion(), qRoll = new THREE.Quaternion(), qPitch = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const gaugeCtx = document.getElementById('gauge').getContext('2d');
let t = 0;

function updateWorld(dt) {
  const z = -s.dist;
  // ground tiles snap to their own repeat so the pattern stays put
  road.position.z = Math.round(z / ROAD_TILE) * ROAD_TILE - ROAD_LEN / 2 + 60;
  for (const sh of shoulders) sh.position.z = road.position.z;
  grass.position.z = Math.round(z / GRASS_TILE) * GRASS_TILE - ROAD_LEN / 2 + 60;
  mountains.position.set(s.x, 0, z);

  for (const p of props) {
    if (p.obj.position.z > z + 20) { p.obj.position.z -= p.spacing; p.place(p.obj); }
  }
  for (const l of lamps) if (l.position.z > z + 20) l.position.z -= 320;
  // signs: each one shows the next free multiple of 100 m
  const nextHundred = Math.ceil((s.dist - 15) / 100) * 100;
  for (let i = 0; i < signs.length; i++) {
    const want = nextHundred + i * 100;
    const sg = signs.find(q => q.at === want);
    if (!sg) {
      const free = signs.find(q => q.at < s.dist - 15 || q.at === -1);
      if (free && want > 0) drawSign(free, want);
    }
  }
  for (const sg of signs) { sg.g.position.z = -sg.at; sg.g.visible = sg.at > 0; }
  for (const b of bumps) b.m.position.z = -b.d;

  // bike pose
  yawG.position.set(s.x, 0, z);
  yawG.rotation.y = -s.heading;
  rollG.rotation.z = -s.ph;
  pitchG.rotation.x = s.th;
  frontWheel.rotation.x = -s.wheelSpin * (s.th > 0.05 ? 1 : 1);
  rearWheel.rotation.x = -s.wheelSpin;
  bike.userData.needle.rotation.z = 2.2 - Math.min(1, s.v / 45) * 4.4;

  // camera: eye rides with the bike, head only partly follows pitch and roll
  bike.updateWorldMatrix(true, false);
  eyeW.copy(HIP); bike.localToWorld(eyeW);
  qYaw.setFromAxisAngle(Y, -s.heading);
  qRoll.setFromAxisAngle(Z, -s.ph * 0.8);
  qPitch.setFromAxisAngle(X, s.th * HEAD_FOLLOW);
  torsoW.copy(TORSO).applyQuaternion(qPitch).applyQuaternion(qRoll).applyQuaternion(qYaw);
  eyeW.add(torsoW);
  // Near the balance point the rider stands on the pegs, arms out, holding the
  // bars at arm's length: blend toward a spot behind and above the bars.
  const k0 = Math.min(1, Math.max(0, (s.th - 0.5) / 0.65)), k = k0 * k0 * (3 - 2 * k0);
  if (k > 0) {
    barsW.set(0, 1.08, -1.02); bike.localToWorld(barsW);
    standW.set(0, 0.3, 0.6).applyQuaternion(qRoll).applyQuaternion(qYaw).add(barsW);
    eyeW.lerp(standW, k);
  }
  updateArms();
  let pitch = s.th * 0.22 - 0.13, roll = -s.ph * 0.8;
  if (state === 'crashed') {
    const k = Math.min(1, crashT / 0.9), e = 1 - Math.pow(1 - k, 3);
    if (s.crash === 'loop') { pitch += e * 1.3; roll += e * 0.6; }
    else { roll += Math.sign(-s.ph || 1) * e * 1.2; pitch -= e * 0.3; }
    eyeW.y += (0.35 - eyeW.y) * e;
  }
  shake = Math.max(0, shake - dt * 1.8);
  const sh = shake * shake * 0.05 + (state === 'riding' ? s.v * 0.00012 : 0);
  eyeW.x += (Math.random() - 0.5) * sh; eyeW.y += (Math.random() - 0.5) * sh;
  camera.position.copy(eyeW);
  qRoll.setFromAxisAngle(Z, roll);
  qPitch.setFromAxisAngle(X, pitch + (Math.random() - 0.5) * sh * 0.6);
  camera.quaternion.copy(qYaw).multiply(qRoll).multiply(qPitch);
  // a touch of speed-zoom
  const fov0 = camera.aspect < 1 ? 90 : 75;
  camera.fov += (fov0 + Math.min(12, s.v * 0.25) - camera.fov) * Math.min(1, dt * 2);
  camera.updateProjectionMatrix();
}

function updateHud(dt, inp) {
  const cur = document.getElementById('cur');
  document.getElementById('curDist').textContent = s.wheelie.toFixed(1);
  cur.classList.toggle('live', s.inWheelie);
  document.getElementById('bestDist').textContent = Math.max(best, s.wheelie).toFixed(1);
  document.getElementById('runDist').textContent = s.runTotal.toFixed(0);
  if (msgT > 0) { msgT -= dt; if (msgT <= 0) document.getElementById('msg').classList.remove('show'); }

  // angle gauge: half dial from 0 to 100 degrees
  const g = gaugeCtx, W = 260, H = 150, cx = W / 2, cy = 128, R = 104;
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(10,12,20,.5)';
  g.beginPath(); g.arc(cx, cy, R + 14, Math.PI, 0); g.lineTo(cx + R + 14, H); g.lineTo(cx - R - 14, H); g.fill();
  const ang = (deg) => Math.PI + (deg / 100) * Math.PI;
  const band = (a, b, col) => { g.strokeStyle = col; g.lineWidth = 14; g.beginPath(); g.arc(cx, cy, R, ang(a), ang(b)); g.stroke(); };
  band(0, 45, 'rgba(255,255,255,.25)');
  band(45, 60, 'rgba(255,210,63,.8)');
  band(60, 80, 'rgba(80,230,110,.95)');
  band(80, 92, 'rgba(255,150,40,.9)');
  band(92, 100, 'rgba(240,50,40,.95)');
  const deg = Math.min(100, s.th * DEG);
  g.save(); g.translate(cx, cy); g.rotate(ang(deg));
  g.strokeStyle = '#fff'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.moveTo(R - 34, 0); g.lineTo(R + 6, 0); g.stroke();
  g.restore();
  // roll level: a little bar that tilts with you
  g.save(); g.translate(cx, cy - 46); g.rotate(s.ph);
  const danger = Math.abs(s.ph) / T.rollCrash;
  g.strokeStyle = danger > 0.6 ? '#ff5a3c' : danger > 0.35 ? '#ffd23f' : '#9ef0ff';
  g.lineWidth = 4; g.beginPath(); g.moveTo(-34, 0); g.lineTo(34, 0); g.moveTo(0, 0); g.lineTo(0, -10); g.stroke();
  g.restore();
  g.fillStyle = '#fff'; g.textAlign = 'center';
  g.font = 'bold 30px Trebuchet MS, sans-serif';
  g.fillText(Math.round(s.v * 3.6), cx, cy - 6);
  g.font = '11px Trebuchet MS, sans-serif';
  g.fillText('KM/H · GEAR ' + (s.gear + 1), cx, cy + 10);
  // input bars
  g.fillStyle = 'rgba(80,230,110,.9)'; g.fillRect(W - 14, H - 4 - inp.gas * 60, 8, inp.gas * 60);
  g.fillStyle = 'rgba(240,60,50,.9)'; g.fillRect(6, H - 4 - inp.brake * 60, 8, inp.brake * 60);
}

function updateAudio(inp) {
  if (!eng) return;
  const now = actx.currentTime;
  const f = s.rpm / 60 * 2 * 0.5;   // twin, firing pulses
  eng.o1.frequency.setTargetAtTime(f, now, 0.03);
  eng.o2.frequency.setTargetAtTime(f * 0.5, now, 0.03);
  eng.lp.frequency.setTargetAtTime(500 + inp.gas * 1600 + s.rpm * 0.05, now, 0.05);
  const run = state === 'riding' ? 1 : state === 'crashed' ? Math.max(0, 1 - crashT * 2) : 0.4;
  eng.gain.gain.setTargetAtTime((0.05 + inp.gas * 0.09) * run, now, 0.05);
  eng.ng.gain.setTargetAtTime(Math.min(0.25, s.v * s.v * 0.0001), now, 0.1);
}

// ---------------------------------------------------------------- loop
let last = performance.now(), acc = 0;
const FIXED = 1 / 120;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now; t += dt;
  const inp = readInput(dt);
  acc += dt;
  while (acc >= FIXED) { step(FIXED, inp); acc -= FIXED; }
  updateWorld(dt);
  if (state !== 'title') updateHud(dt, inp);
  updateAudio(inp);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
for (const p of props) { p.obj.position.z = -(Math.random() * SPAN - 20); p.place(p.obj); }
requestAnimationFrame(frame);

// handle for automated testing / tinkering in the console
window.wheelie = { get state() { return state; }, get s() { return s; }, T, startRun };
