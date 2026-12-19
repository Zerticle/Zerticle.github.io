// Wheelie © 2026 Zerticle. All rights reserved. See LICENSE.
// WHEELIE: a first-person wheelie game.
// The bike pivots about its rear axle; your head only partly follows the pitch,
// so as the nose comes up you watch the bars and front wheel climb into view.
import * as THREE from 'three';
import { BIKES, M, cyl } from './bikes.js';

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
  topDamp: 0,                    // extra steadiness near the balance point
  fallHeavy: 0,                  // extra pull down once the front is already dropping
  slowV: 3.5,                    // m/s (8 mph): below this a wheelie runs out of steam
  slowPull: 2.2,
  inertia: 1,                    // heavier bikes answer slower, both up and down
  gasLag: 0.04,                  // s: how softly the engine answers the throttle on the back wheel
  maxAccel: 9.5,                 // m/s² at standstill, fades toward top speed
  topSpeed: 46,                  // m/s
  brakeDecel: 8,
  rollTip: 2.6,                  // sideways instability while on one wheel
  rollWeight: 3.6,               // how much shifting your weight helps
  rollCrash: 38 * Math.PI / 180,
  roadHalf: 5,
  wheelieMin: 6 * Math.PI / 180, // one wheel off the ground (for side-to-side balance)
  dropLine: 24 * Math.PI / 180,  // once up, falling below this ends the wheelie
  dropPull: 1.4,                 // extra pull down near the drop line, growing with speed
  dropNear: 15 * Math.PI / 180,  // how far above the drop line that pull reaches
  zoneDrop: 2.2,                 // how hard the front falls back before you get it past the drop line
  popK: 2.6,                     // nose-up kick from a perfect pop
  liftMax: 13.41,                // m/s (30 mph): no popping it up above this
  dumpFast: 0,                   // extra clutch-up kick at speed (short-geared bikes need it)
  snapMax: 4.47,                 // m/s (10 mph): above this (or past 1st) only a clutch-up brings it up
  speedGain: 0.5,                // share of engine push that goes into speed (pitch still gets all of it)
  engBrake: 2.2,                 // m/s² of engine braking with the throttle shut
  fkK: 90, fkC: 4,               // fork spring and damping
  fkFull: 1.0,                   // fork dive that counts as a perfect pop
  liftHard: 0.12,                // how much harder a pop gets at 30 mph
  coastWin: 5 * Math.PI / 180,   // just past 12 o'clock: a flat spot where it coasts with no gas or brake
  coastDamp: 2.4,                // how quickly it settles in that window
  coastV: 2.7,                   // m/s (6 mph): slower than this in the window and it sinks back
  overPull: 0.6,                 // past the coasting window it always tips over unless braked
  greenW: 12 * Math.PI / 180,    // the green balance zone below 12 o'clock
  coastVLo: 5.4,                 // m/s (12 mph): same for the bottom half of the window
  coastPullLo: 0.7,
  coastPull: 0.25,               // how gently it sinks
};
const T0 = { ...T };
// The rider's hips ride with the bike; the torso stays more upright, so the
// head (camera) only partly follows the pitch. In a wheelie you sit back with
// straight arms, so the bars rise up the screen but never come into your face.
const HEAD_FOLLOW = 0.42;        // share of bike pitch your head follows
const ARM_REACH = 0.56;          // shoulder-to-grip distance with arms straight
const DEG = 180 / Math.PI;
let B = BIKES[store.get('wheelie.bike')] || BIKES.moto;   // current bike spec
let P = null;                                             // its built parts

// units: mph + feet for US English browsers, km/h + metres elsewhere; U toggles
const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
let manual = (store.get('wheelie.gearbox') || (isTouch ? 'auto' : 'manual')) === 'manual';
let shiftReq = 0;                    // +1 up / -1 down, taken by the next physics step
let imperial = (store.get('wheelie.units') || (navigator.language === 'en-US' ? 'imp' : 'met')) === 'imp';
const fmtSpeed = (v) => Math.round(v * (imperial ? 2.237 : 3.6));
const fmtDist = (m, dp = 1) => imperial ? (m * 3.281).toFixed(dp ? 0 : 0) : m.toFixed(dp);
const distUnit = () => imperial ? 'ft' : 'm';

// ---------------------------------------------------------------- renderer / scene
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const SKY = new THREE.Color(0xf3b77a);
scene.background = makeSkyTexture();
scene.fog = new THREE.Fog(SKY, 70, 300);
// reflections for metal and paint, taken from the sky
{
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromEquirectangular(scene.background).texture;
  scene.environmentIntensity = 0.8;
  pm.dispose();
}

const camera = new THREE.PerspectiveCamera(75, 1, 0.03, 900);
scene.add(new THREE.HemisphereLight(0xffe4c4, 0x3c5a2a, 1.4));
const sun = new THREE.DirectionalLight(0xffd2a0, 2.2);
sun.position.set(-40, 60, -80);
scene.add(sun);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w / h < 1 ? 95 : 82;   // portrait phones need a wider view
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
// headlight: rides with the bike, so in a wheelie the beam swings up off the road
const headlight = new THREE.SpotLight(0xfff1d0, 40, 70, 0.42, 0.55, 1.4);
bike.add(headlight, headlight.target);

function setBike(id) {
  B = BIKES[id] || BIKES.moto;
  store.set('wheelie.bike', B.id);
  for (const c of [...bike.children]) if (c !== headlight && c !== headlight.target) {
    bike.remove(c);
    c.traverse(o => o.geometry && o.geometry.dispose());
  }
  P = B.build(bike);
  pitchG.position.y = B.wheelR;   // pivot at rear axle
  bike.position.y = -B.wheelR;    // parts are in ground coords
  headlight.position.copy(P.lampAt);
  headlight.target.position.copy(P.lampAt).add(new THREE.Vector3(0, -0.9, -8));
  Object.assign(T, T0, B.phys, {
    balance: B.phys.balance * Math.PI / 180,
    dropLine: (B.phys.dropLine || 24) * Math.PI / 180,
    coastWin: (B.phys.coastWin || 5) * Math.PI / 180,
  });
  best = parseFloat(store.get('wheelie.best.' + B.id) || (B.id === 'moto' ? store.get('wheelie.best') : null) || '0');
  engineVoice();                  // each bike sounds like its own engine
  document.querySelectorAll('.bikePick').forEach(b => b.classList.toggle('on', b.dataset.bike === B.id));
}

// ---------------------------------------------------------------- input
const keys = new Set();
const touch = { gas: 0, brake: false, clutch: false };
function setGearbox(m) {
  manual = m;
  store.set('wheelie.gearbox', m ? 'manual' : 'auto');
  document.getElementById('gbBtn').textContent = 'Gearbox: ' + (m ? 'manual + clutch' : 'automatic');
  document.querySelectorAll('#tshift .shiftBtn').forEach(e => e.classList.toggle('hidden', !m));
  document.querySelectorAll('.manualOnly').forEach(e => e.classList.toggle('hidden', !m));
  document.querySelectorAll('.autoOnly').forEach(e => e.classList.toggle('hidden', m));
}
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'KeyU') { imperial = !imperial; store.set('wheelie.units', imperial ? 'imp' : 'met'); flash(imperial ? 'MPH · FEET' : 'KM/H · METRES', 0.8); }
  const pick = { Digit1: 'moto', Digit2: 'sport', Digit3: 'cruiser' }[e.code];
  if (state !== 'riding' && pick) setBike(pick);
  if (e.code === 'KeyG' && state !== 'riding') setGearbox(!manual);
  if (state === 'riding' && !e.repeat) {
    if (e.code === 'KeyE') shiftReq = 1;
    if (e.code === 'KeyQ') shiftReq = -1;
  }
  if ((e.code === 'Space' || e.code === 'Enter') && state !== 'riding' && !e.repeat) startRun();
  audioWake();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => { keys.clear(); touch.brake = touch.clutch = false; touch.gas = 0; });

// Phone controls use raw touch events, each one following its own finger. With
// pointer events, iPhone Safari can read two thumbs as a pinch and cancel both,
// which let the throttle snap shut at the moment you let the clutch out.
// Mouse and pen still go through pointer events.
function hold(el, down, move, up) {
  let tid = null;
  el.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (tid !== null) return;
    const t = e.changedTouches[0]; tid = t.identifier; down(t);
  }, { passive: false });
  el.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) if (t.identifier === tid) move(t);
  }, { passive: false });
  const end = (e) => { for (const t of e.changedTouches) if (t.identifier === tid) { tid = null; up(); } };
  el.addEventListener('touchend', end);
  el.addEventListener('touchcancel', end);
  el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') return; e.preventDefault(); el.setPointerCapture(e.pointerId); down(e); });
  el.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch' && el.hasPointerCapture(e.pointerId)) move(e); });
  el.addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch') up(); });
  el.addEventListener('pointercancel', (e) => { if (e.pointerType !== 'touch') up(); });
}
for (const b of document.querySelectorAll('#touch button')) {
  const k = b.dataset.k;
  hold(b, () => {
    touch[k] = true; b.classList.add('on'); audioWake();
    if (k === 'up') shiftReq = 1;
    if (k === 'down') shiftReq = -1;
  }, () => {}, () => { touch[k] = false; b.classList.remove('on'); });
}
// phone throttle: slide up to open it, let go and it snaps shut
{
  const sl = document.getElementById('gasSlider'), fill = sl.querySelector('.fill');
  const set = (v) => { touch.gas = v; fill.style.height = (v * 100) + '%'; };
  const at = (e) => { const r = sl.getBoundingClientRect(); set(Math.max(0, Math.min(1, (r.bottom - e.clientY) / (r.height * 0.9)))); };
  hold(sl, (e) => { at(e); audioWake(); }, at, () => set(0));
}
// no pinch or double-tap zoom stealing touches from the controls
document.addEventListener('gesturestart', (e) => e.preventDefault());
// phone bike switcher: cycles the three bikes and starts a fresh run
document.getElementById('bikeBtn').onclick = () => {
  const ids = Object.keys(BIKES), next = ids[(ids.indexOf(B.id) + 1) % ids.length];
  setBike(next);
  if (state !== 'title') startRun();
  flash(B.name.toUpperCase(), 1);
};
document.body.classList.toggle('touch', isTouch);
document.querySelectorAll('.bikePick').forEach(b => b.onclick = () => setBike(b.dataset.bike));
document.getElementById('gbBtn').onclick = () => setGearbox(!manual);
document.getElementById('startBtn').onclick = () => { audioWake(); startRun(); };
document.getElementById('againBtn').onclick = () => { audioWake(); startRun(); };

let padWasA = false, padWasX = false, padWasY = false;
const smooth = { gas: 0, brake: 0, lean: 0, clutch: 0 };
function readInput(dt) {
  let gas = 0, brake = 0, lean = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) gas = 1;
  if (keys.has('KeyS') || keys.has('ArrowDown') || touch.brake) brake = 1;
  const clutch = keys.has('Space') || keys.has('ShiftLeft') || touch.clutch ? 1 : 0;
  // lever comes in fast and lets out over a quarter second or so
  smooth.clutch += (clutch - smooth.clutch) * Math.min(1, dt * (clutch ? 16 : 6));
  // digital inputs ramp in so tapping can feather the throttle
  smooth.gas += (gas - smooth.gas) * Math.min(1, dt * 7);
  smooth.brake += (brake - smooth.brake) * Math.min(1, dt * 10);
  smooth.lean += (lean - smooth.lean) * Math.min(1, dt * 8);
  const out = { ...smooth, lean: 0 };
  out.gas = Math.max(out.gas, touch.gas);               // phone throttle slider is analog already
  for (const p of navigator.getGamepads ? navigator.getGamepads() : []) {
    if (!p) continue;
    const rt = p.buttons[7]?.value ?? 0, lt = p.buttons[6]?.value ?? 0, ax = p.axes[0] ?? 0;
    if (rt > 0.02) out.gas = Math.max(out.gas, rt);
    if (lt > 0.02) out.brake = Math.max(out.brake, lt);
    if (p.buttons[4]?.pressed) out.clutch = 1;                       // LB clutch
    const bx = !!p.buttons[2]?.pressed, by = !!p.buttons[3]?.pressed;  // X down, Y up
    if (state === 'riding') { if (by && !padWasY) shiftReq = 1; if (bx && !padWasX) shiftReq = -1; }
    padWasX = bx; padWasY = by;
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
  // iPhone: on silent, web audio is muted unless the page plays as media.
  // Ask for the playback session, and keep a silent media loop running.
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
  try { const keep = new Audio('data:audio/wav;base64,UklGRvQHAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YdAHAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA=='); keep.loop = true; keep.volume = 0.01; keep.setAttribute('playsinline', ''); keep.play().catch(() => {}); } catch (e) {}
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    const master = actx.createGain(); master.gain.value = muted ? 0 : 0.35; master.connect(actx.destination);
    const meter = actx.createAnalyser(); meter.fftSize = 2048; master.connect(meter);   // for checking the sound level
    // engine: one oscillator whose waveform is this bike's firing pattern over a
    // full four-stroke cycle (two crank turns), roughed up by a waveshaper and
    // shaped by an exhaust-like lowpass
    // squeeze the engine so it can be loud on a phone speaker without clipping;
    // the deepest rumble only eats headroom there, so trim it
    const comp = actx.createDynamicsCompressor(); comp.threshold.value = -18; comp.knee.value = 8; comp.ratio.value = 6; comp.attack.value = 0.004; comp.release.value = 0.12;
    const makeup = actx.createGain(); makeup.gain.value = 1.8; comp.connect(makeup); makeup.connect(master);
    const hp = actx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 70; hp.Q.value = 0.7; hp.connect(comp);
    const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.connect(hp);
    const gain = actx.createGain(); gain.gain.value = 0; gain.connect(lp);
    const shaper = actx.createWaveShaper(); shaper.oversample = '2x'; shaper.connect(gain);
    const o1 = actx.createOscillator(); o1.connect(shaper); o1.start();
    // rasp: filtered noise riding on the throttle (intake and mechanical clatter)
    const rbuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
    const rd = rbuf.getChannelData(0); for (let i = 0; i < rd.length; i++) rd[i] = Math.random() * 2 - 1;
    const rs = actx.createBufferSource(); rs.buffer = rbuf; rs.loop = true;
    const rf = actx.createBiquadFilter(); rf.type = 'bandpass'; rf.Q.value = 1.2;
    const rg = actx.createGain(); rg.gain.value = 0;
    rs.connect(rf); rf.connect(rg); rg.connect(lp); rs.start();
    // wind noise
    const buf = actx.createBuffer(1, actx.sampleRate * 2, actx.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ns = actx.createBufferSource(); ns.buffer = buf; ns.loop = true;
    const nf = actx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 600; nf.Q.value = 0.6;
    const ng = actx.createGain(); ng.gain.value = 0;
    ns.connect(nf); nf.connect(ng); ng.connect(master); ns.start();
    eng = { master, meter, hp, lp, gain, shaper, o1, rf, rg, ng, node: null };
    engineVoice();
    // the realistic engine runs in an audio worklet; until it loads (or if the
    // browser can't), the simpler oscillator engine above plays instead
    if (actx.audioWorklet && window.AudioWorkletNode) {
      actx.audioWorklet.addModule(new URL('./engine-worklet.js', import.meta.url)).then(() => {
        const node = new AudioWorkletNode(actx, 'engine', { outputChannelCount: [1], processorOptions: { cfg: { ...B.exhaust, redline: B.redline } } });
        node.connect(hp); eng.node = node;
      }).catch((e) => console.warn('engine worklet failed', e));
    }
  } catch (e) { console.warn('audio failed', e); actx = null; eng = null; }
}
// build this bike's engine voice: its firing pattern as a waveform, plus how hard it's driven
function engineVoice() {
  if (!eng) return;
  if (eng.node) eng.node.port.postMessage({ cfg: { ...B.exhaust, redline: B.redline } });
  const S = B.sound, N = 256, re = new Float32Array(N), im = new Float32Array(N);
  for (let n = 1; n < N; n++) {
    const env = Math.exp(-((Math.PI * n * S.width) ** 2)) * n ** -S.tilt;   // each bang is a short pulse
    for (const [ph, a] of S.fires) { re[n] += a * env * Math.cos(2 * Math.PI * n * ph); im[n] -= a * env * Math.sin(2 * Math.PI * n * ph); }
  }
  eng.o1.setPeriodicWave(actx.createPeriodicWave(re, im));
  const curve = new Float32Array(1024), k = S.drive;
  for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(k * x) / Math.tanh(k); }
  eng.shaper.curve = curve;
  eng.lp.Q.value = S.q;
  eng.rf.frequency.value = S.raspF;
}
function toggleMute() {
  muted = !muted;
  store.set('wheelie.muted', muted ? '1' : '0');
  if (eng) eng.master.gain.value = muted ? 0 : 0.35;
  flash(muted ? 'SOUND OFF' : 'SOUND ON', 0.8);
}
function click() {                  // gear lever clunk
  if (!actx || muted) return;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = 'square'; o.frequency.setValueAtTime(70, actx.currentTime);
  g.gain.setValueAtTime(0.12, actx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 0.06);
  o.connect(g); g.connect(eng.master); o.start(); o.stop(actx.currentTime + 0.08);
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
let state = 'title';
let s;   // physics state
let best = 0;
let shake = 0, crashT = 0, msgT = 0;
function freshState() {
  return {
    dist: 0, v: 0, x: 0, heading: 0,
    th: 0, om: 0,             // pitch (rad), pitch rate
    ph: 0, pom: 0,            // roll (rad, + = right), roll rate
    distub: 0,                // wandering sideways disturbance
    wheelie: 0, runTotal: 0, runBest: 0, inWheelie: false,
    gear: manual ? -1 : 0, rpm: 1100, accel: 0,
    up: false, dropping: false,  // wheelie established / front coming down
    fk: 0, fkv: 0,               // fork compression and its rate
    gasA: 0, offT: 1, fkSnap: 0, prevGas: 0, lastPop: -1,
    lever: 0, leverPrev: 0, inT: 1, dumpRpm: 0, dumpHead: 1, stalled: false, cutT: 0,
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
      best = s.wheelie; store.set('wheelie.best.' + B.id, best.toFixed(1));
      flash('NEW RECORD ' + fmtDist(best) + ' ' + distUnit(), 1.6);
    } else if (s.wheelie > 25) {
      flash(fmtDist(s.wheelie) + ' ' + distUnit(), 1.1);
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
    ? 'Went past 12 o\'clock with no rear brake. Cover the brake and tap it to bring the nose back.'
    : why === 'side' ? 'Tipped over sideways: shift your weight against the lean.'
    : 'Ran out of road.';
  const rec = s.runBest >= best && s.runBest > 0, u = distUnit();
  document.getElementById('overStats').innerHTML =
    `Last wheelie <b>${fmtDist(w)} ${u}</b><br>` +
    `Longest this run <b>${fmtDist(s.runBest)} ${u}</b> ${rec ? '<span class="rec">NEW RECORD!</span>' : ''}<br>` +
    `Total wheelie distance ${fmtDist(s.runTotal, 0)} ${u} · rode ${fmtDist(s.dist, 0)} ${u}<br>` +
    `${B.name} best ${fmtDist(best)} ${u}`;
}

// ---------------------------------------------------------------- physics
// engine torque across the rev range (1 = peak, around two thirds of redline)
function torque(f) {
  return f < 0.65 ? 0.4 + 0.6 * Math.sin(Math.PI / 2 * Math.max(0, f) / 0.65) : 1 - 0.7 * (f - 0.65);
}
const gearSuffix = (g) => ['', 'ST', 'ND', 'RD'][g] || 'TH';
function stall() {
  s.stalled = true; s.lastPop = 0;
  flash('STALLED · PULL THE CLUTCH', 1.2); thud(0.25);
}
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
  const IDLE = 1100, n = B.gears.length;
  const held = inp.brake > 0.5 && s.v < 0.6 && !up;   // brake holding the bike at a stop
  // gearbox: manual (you shift and work the clutch) or auto (it does both)
  let lever;                                            // clutch lever, 1 = pulled in
  if (manual) {
    lever = inp.clutch;
    if (shiftReq) {
      const to = Math.max(-1, Math.min(n - 1, s.gear + shiftReq));
      if (to >= 0 && s.v / B.gears[to] > 1.06) flash('TOO FAST FOR ' + (to + 1) + gearSuffix(to + 1), 0.7);
      else if (to !== s.gear) { s.gear = to; s.cutT = 0.08; click(); }
      shiftReq = 0;
    }
  } else {
    shiftReq = 0;
    if (!up) {                       // on the back wheel it holds its gear: no shifting mid-wheelie
      // shifts up early enough to leave revs for a clutch-up, but holds the
      // highest gear that can still lift it as long as it can
      const g = B.gears.findIndex((top, i) => s.v < top * (i < B.liftGear - 1 ? 0.7 : 0.97));
      s.gear = g < 0 ? n - 1 : g;
    }
    lever = inp.clutch || 0;                            // the clutch still works for popping it
  }
  s.lever = lever;
  const inGear = s.gear >= 0;
  const c = inGear ? 1 - lever : 0;                     // how much the clutch is biting
  const wheelRpm = inGear ? s.v / B.gears[s.gear] * B.redline : 0;
  const gearPower = inGear ? T.maxAccel * Math.max(0, 1 - s.v / T.topSpeed) * (1.15 - s.gear * 0.06) : 0;
  s.cutT = Math.max(0, s.cutT - dt);
  // rev limiter: in gear with the clutch out, hitting redline cuts the engine
  // in bursts. On the back wheel that drops the nose.
  // up in the green (or higher) the bike is balancing, not accelerating: it
  // can't reach the limiter in gear. Only low on the back wheel (or on the
  // ground) does redline cut in and drop it.
  const greenUp = s.up && s.th >= T.balance - T.greenW;
  if (inGear && lever < 0.1 && wheelRpm >= B.redline * 0.995 && !greenUp) s.onLimit = true;
  if (!inGear || lever >= 0.1 || wheelRpm < B.redline * 0.96 || greenUp) s.onLimit = false;   // cut holds till revs fall back
  // in gear the limiter cuts in quick bursts (the bounce you hear)
  if (s.onLimit) { s.limPh = ((s.limPh || 0) + dt) % 0.066; if (s.limPh < 0.033) s.cutT = Math.max(s.cutT, dt * 2); s.limiter = 0.4; }
  s.limiter = Math.max(0, (s.limiter || 0) - dt);
  s.gasA = s.up ? s.gasA + (inp.gas - s.gasA) * Math.min(1, dt / T.gasLag) : inp.gas;
  const gasE = s.stalled || s.cutT > 0 || s.rpm >= B.redline ? 0 : s.gasA;   // rev limiter / shift cut

  let driveA = 0;
  if (!manual && lever < 0.05) {
    // auto: clutch always does the right thing, never stalls
    const floor = s.gear === 0 ? IDLE + inp.gas * 0.22 * B.redline : IDLE;
    const target = Math.min(B.redline * 0.995, Math.max(wheelRpm, floor) + inp.gas * 500);
    s.rpm += (target - s.rpm) * Math.min(1, dt * 8);
    driveA = held ? 0 : gasE * gearPower * torque(Math.max(wheelRpm, floor) / B.redline)
      - Math.max(0, 1 - gasE / 0.2) * T.engBrake * Math.min(1, s.v / 3) * (1.2 - s.gear * 0.12);   // engine braking: throttle nearly shut
  } else if (manual && s.stalled) {
    s.rpm = Math.max(0, s.rpm - 4000 * dt);
    if (lever > 0.8 || !inGear) { s.stalled = false; s.rpm = IDLE; }   // clutch in: it fires back up
  } else if (manual && c > 0.97 && Math.abs(s.rpm - wheelRpm) < 400) {
    // clutch out and locked: engine turns with the back wheel
    s.rpm = wheelRpm;
    driveA = gasE * gearPower * torque(wheelRpm / B.redline)
      - Math.max(0, 1 - gasE / 0.2) * T.engBrake * Math.min(1, s.v / 3) * (1.2 - s.gear * 0.12);   // engine braking: throttle nearly shut
    if (wheelRpm < 600) stall();
  } else {
    // clutch slipping (or in neutral): engine revs freely, the clutch drags it toward the wheel
    // free revving answers the throttle straight away (no load on it)
    const free = IDLE + (s.stalled || s.cutT > 0 ? 0 : inp.gas) * (B.redline * 0.99 - IDLE);
    const slip = s.rpm - wheelRpm;
    // revs build quicker when they're already up (rolling), so a clutch-up at speed has time to flare
    const riseK = 2.2 + 3 * Math.min(1, wheelRpm / B.redline);
    s.rpm += ((free - s.rpm) * (free > s.rpm ? riseK : 2) - c * 14 * slip) * dt;
    // pinned with no load on it: it bounces off the limiter, cutting and
    // catching about fifteen times a second
    s.revCut = Math.max(0, (s.revCut || 0) - dt);
    if (inp.gas > 0.9 && c < 0.15 && !s.stalled && s.rpm > B.redline * 0.93) {
      s.rpm += (s.revCut > 0 ? -1.6 : 1.6) * B.redline * dt;
      if (s.rpm >= B.redline) { s.rpm = B.redline; s.revCut = 0.032; }
    }
    driveA = c * Math.max(-1, Math.min(1, slip / 700)) * gearPower * 1.25 * torque(s.rpm / B.redline);
    if (s.rpm < 550 && c > 0.3) { if (manual) stall(); else s.rpm = 550; }
  }
  if (held) driveA = Math.max(0, driveA);
  // in the coasting window just past 12 o'clock the bike floats: rolling off
  // doesn't tip the nose and engine braking only bleeds speed off gently
  const coasting = s.up && s.th >= T.balance && s.th <= T.balance + T.coastWin;
  // the top half of the window floats a long time; the bottom half bleeds
  // speed and sinks back sooner
  const coastHi = coasting && s.th >= T.balance + T.coastWin / 2;
  if (coasting && driveA < 0 && !(s.limiter > 0)) driveA *= coastHi ? 0.05 : 0.35;
  // on the back wheel the rear brake mostly brings the nose down; it only
  // scrubs off a little speed, so a catch doesn't kill the wheelie
  const brakeA = inp.brake * T.brakeDecel * (s.v > 0.3 ? 1 : 0) * (s.up ? 0.35 : 1);
  const brakeP = inp.brake * T.brakeDecel * (s.v > 0.3 || up ? 1 : 0);   // nose-down moment, even rolling slowly
  const drag = (0.004 * s.v * s.v + (s.v > 0.1 ? 0.25 : 0)) * (coastHi ? 0.3 : 1) + (Math.abs(s.x) > T.roadHalf + 0.8 ? 2.5 : 0);   // floating in the window it rolls on
  s.accel = driveA - brakeA - drag;
  // in the green the drive holds the nose up instead of adding speed past ~97% revs
  const speedA = greenUp && inGear && lever < 0.1 && wheelRpm >= B.redline * 0.97 ? Math.min(0, driveA) : driveA;
  s.v = held ? 0 : Math.max(0, s.v + (speedA * T.speedGain - brakeA - drag) * dt);
  // clutch in, free revving into redline: dump it now and it goes over
  s.freeRed = lever > 0.5 && s.rpm >= B.redline * 0.95;
  // engine braking (throttle shut, or the limiter cutting) pulls the nose down a bit
  // bouncing off the limiter gives no lift at all: the nose comes down
  const engineA = s.limiter > 0 ? Math.min(0, driveA) * 0.5 : driveA > 0 ? driveA : coasting ? 0 : driveA * 0.5;

  // forks: rolling off (or braking) dives the front, snapping the throttle back
  // on unloads it. Popping right as the fork bottoms out gives the biggest lift.
  const fkTarget = Math.max(-0.4, Math.min(1, -s.accel / 5));
  s.fkv += (T.fkK * (fkTarget - s.fk) - T.fkC * s.fkv) * dt;
  s.fk += s.fkv * dt;

  // the pop: a quick snap of the throttle after rolling off, or dumping the
  // clutch with the engine revved.
  if (inp.gas >= 0.3 && s.offT === 0) s.fkSnap = s.fk;   // fork as the snap starts
  s.offT = inp.gas < 0.3 ? 0 : s.offT + dt;
  if (lever > 0.85) { s.inT = 0; s.dumpRed = s.rpm >= B.redline * 0.95; s.dumpRpm = s.rpm - wheelRpm; s.dumpHead = Math.max(0.05, 1 - wheelRpm / B.redline); } else s.inT += dt;
  let pop = 0;
  const canLift = inGear && s.gear < B.liftGear && s.v <= T.liftMax && !s.stalled;
  const harder = 1 - T.liftHard * Math.min(1, s.v / T.liftMax) ** 1.3;   // faster = harder
  const pf = gearPower / (T.maxAccel * 1.15);
  // the revs stored in the engine do the work, even if you roll off as you let it out
  const dumped = inGear && s.leverPrev >= 0.3 && lever < 0.3 && s.inT < 0.3;
  // spare revs over what the back wheel is turning: the more you let out the
  // clutch with, the harder it kicks. Too many and it goes over backwards.
  const dumpHit = dumped ? Math.min(1.7, Math.max(0, s.dumpRpm / B.redline) / (0.6 * s.dumpHead ** 0.75)) : 0;
  if (dumped && s.up) s.om += s.dumpRed ? 4 : T.popK * 0.9 * dumpHit * Math.min(1, pf * 1.1);   // clutch dumped mid-wheelie: at redline it goes over
  if (dumped && !s.up) {
    pop = dumpHit * Math.min(1, pf * 1.1) * harder ** 1.4 * (1 + T.dumpFast * Math.min(1, s.v / T.liftMax));
  } else if (c > 0.9 && s.prevGas < 0.8 && inp.gas >= 0.8 && s.offT < 0.45 && s.v <= T.snapMax && s.gear === 0) {
    pop = Math.min(1, Math.max(0, s.fkSnap) / T.fkFull) * pf * harder * Math.min(1, torque(s.rpm / B.redline) / 0.9);
  }
  if (!inGear && s.leverPrev >= 0.3 && lever < 0.3 && s.inT < 0.3) flash('IN NEUTRAL · ' + (isTouch ? '▲' : 'E') + ' FOR 1ST', 1);
  s.leverPrev = lever; s.prevGas = inp.gas;
  if (pop > 0) {
    s.lastPop = canLift ? Math.min(1, pop) : 0;
    if (canLift && !s.up && !s.dropping && s.th < T.dropLine) s.om += T.popK * pop;
  }

  // pitch: gravity pulls away from the balance point, drive lifts, rear brake drops
  let al;
  if (s.dropping) {
    al = -4 - T.brake * brakeP;                     // past saving: the front comes down
  } else if (!s.up) {
    // not up yet: the engine alone can't hold it, only a good pop gets it past the drop line
    al = up ? -T.zoneDrop * (2 - inp.gas) - T.brake * brakeP - T.pitchDamp * s.om : 0;
  } else {
    const near = Math.max(0, 1 - Math.abs(s.th - T.balance) / 0.3);
    // below 12 o'clock it takes real throttle to climb back; past it the bike
    // tips over at its own (gentler) rate
    const grav = s.th < T.balance ? T.gravity : (T.gravityTop || T.gravity);
    // a heavy bike that's already falling carries that momentum: harder to catch
    const fall = s.th < T.balance && s.om < 0 ? 1 + T.fallHeavy * Math.min(1, -s.om / 0.4) : 1;
    // just past 12 o'clock there's a flat spot (the coasting window): no pull either
    // way, so it floats there with no gas or brake. Past the window it goes over.
    const top = T.balance + T.coastWin;
    const gTerm = s.th < T.balance ? -grav * fall * Math.cos(s.th + (Math.PI / 2 - T.balance))
      : s.th <= top ? 0 : -grav * Math.cos(s.th - T.coastWin + (Math.PI / 2 - T.balance));
    // nearing the drop line it gets harder to save, and harder the faster you're going
    const nearDrop = Math.max(0, 1 - (s.th - T.dropLine) / T.dropNear);
    const dropP = T.dropPull * nearDrop * Math.max(0, Math.min(1, (s.v - 3) / 10));
    // coasting too slow in the window, it sinks back down unless you give it gas
    const sink = coasting ? (coastHi ? T.coastPull : T.coastPullLo) * Math.max(0, 1 - s.v / (coastHi ? T.coastV : T.coastVLo)) * Math.max(0, 1 - inp.gas / 0.25) : 0;
    if (s.th > top) {
      // past the coasting window: only the rear brake brings it back. Rolling
      // off or running out of speed won't; leave it and it loops.
      al = (gTerm + T.overPull + T.drive * Math.max(0, engineA) - T.brake * brakeP
        - T.pitchDamp * s.om) / T.inertia;
    } else
    al = (gTerm + T.drive * engineA - T.brake * brakeP
      - (T.pitchDamp + T.topDamp * near + (coasting ? T.coastDamp : 0)) * s.om - sink - dropP
      - T.slowPull * Math.max(0, 1 - s.v / T.slowV)) / T.inertia;    // run out of speed and it settles down
  }
  if (!up && al < 0) { al = 0; if (s.om < 0) s.om = 0; }   // front wheel takes the load
  s.om += al * dt;
  s.th += s.om * dt;
  // a front wheel resting a hair off the ground counts as down. Without this
  // a brake catch could leave the bike stuck "coming down" with no pops allowed.
  if (s.th <= 0.0005 && s.om <= 0) {
    if (s.om < -1.2) { shake = Math.min(1, shake - s.om * 0.25); thud(-s.om * 0.12); }
    s.th = 0; s.om = s.om < -0.6 ? -s.om * 0.15 : 0;
    s.dropping = false;
  }
  if (!s.up && !s.dropping && s.th > T.dropLine) s.up = true;
  if (s.up && s.th < T.dropLine) { s.up = false; s.dropping = true; }
  // past 12 o'clock (the balance point) only the rear brake brings it back
  if (s.th > T.loopOut) return crash('loop');

  // steering is off for now: the bike runs dead straight down the middle
  s.ph = s.pom = s.heading = s.x = 0;

  const dd = s.v * dt;
  s.dist += dd;
  s.wheelSpin += dd / B.wheelR;

  // wheelie distance
  if (s.up) { s.inWheelie = true; s.wheelie += dd; s.runTotal += dd; }
  else if (s.inWheelie) endWheelie();

  // speed bumps
  if (s.dist + 300 > s.nextBump) {
    const b = bumps.find(b => b.d < s.dist - 10);
    if (b) { b.d = s.nextBump; b.front = b.rear = false; }
    s.nextBump += 110 + Math.random() * 160;
  }
  const frontD = s.dist + B.wheelbase * Math.cos(s.th);
  for (const b of bumps) {
    if (!b.front && frontD >= b.d) {
      b.front = true;
      if (s.th < 0.12) { s.om += Math.min(1, 0.6 + s.v * 0.03); shake = Math.max(shake, 0.5); thud(0.3); }
    }
    if (!b.rear && s.dist >= b.d) {
      b.rear = true;
      s.om += (Math.random() * 2.2 - 0.8) * (0.5 + s.v / 40) * (s.up ? 1 : 0.4);
      s.pom += (Math.random() - 0.5) * 0.9;
      shake = Math.max(shake, 0.6); thud(0.35);
    }
  }
}

// ---------------------------------------------------------------- per-frame visuals
const eyeW = new THREE.Vector3(), torsoW = new THREE.Vector3(), gripW = new THREE.Vector3(), shW = new THREE.Vector3();
const SHOULDER = new THREE.Vector3(0, -0.22, 0.04);   // from the eye, in torso orientation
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
    tmpA.set(a.side * 0.2, SHOULDER.y, SHOULDER.z).applyQuaternion(qPitch).applyQuaternion(qRoll).applyQuaternion(qYaw).add(eyeW);
    tmpB.copy(P.grips[a.side < 0 ? 0 : 1]); tmpB.z += 0.03; bike.localToWorld(tmpB);
    const reach = tmpA.distanceTo(tmpB), len = ARM_REACH + 0.06;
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
let t = 0, dashT = 0;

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
  pitchG.rotation.x = s.th - (s.th < 0.02 ? s.fk * 0.025 : 0);   // fork dive when you roll off
  P.front.rotation.x = -s.wheelSpin;
  P.rear.rotation.x = -s.wheelSpin;
  dashT -= dt;
  if (dashT <= 0) {
    dashT = 0.08;
    P.screen.draw(P.screen.g, { speed: fmtSpeed(s.v), unit: imperial ? 'mph' : 'km/h', rpm: s.rpm, redline: B.redline, gear: s.gear < 0 ? 'N' : s.gear + 1 });
    P.screen.tex.needsUpdate = true;
  }

  // camera: hips ride with the bike, torso and head partly follow its pitch
  bike.updateWorldMatrix(true, false);
  eyeW.copy(B.hip); bike.localToWorld(eyeW);
  qYaw.setFromAxisAngle(Y, -s.heading);
  qRoll.setFromAxisAngle(Z, -s.ph * 0.8);
  qPitch.setFromAxisAngle(X, s.th * HEAD_FOLLOW);
  torsoW.copy(B.torso).applyQuaternion(qPitch).applyQuaternion(qRoll).applyQuaternion(qYaw);
  eyeW.add(torsoW);
  // as the nose comes up you sit back on straight arms: keep the shoulders at
  // arm's length from the grips, which keeps the bars out of your face
  const k0 = Math.min(1, Math.max(0, (s.th - 0.15) / 0.6)), straighten = k0 * k0 * (3 - 2 * k0);
  if (straighten > 0) {
    shW.copy(SHOULDER).applyQuaternion(qPitch).applyQuaternion(qRoll).applyQuaternion(qYaw).add(eyeW);
    gripW.copy(P.grips[0]).add(P.grips[1]).multiplyScalar(0.5); bike.localToWorld(gripW);
    const d = shW.distanceTo(gripW), want = ARM_REACH * straighten + d * (1 - straighten);
    if (d < want) {
      // lean back, never duck: on tall bars the grips can end up above your shoulders
      tmpE.copy(shW).sub(gripW); if (tmpE.y < 0) tmpE.y = 0;
      if (tmpE.lengthSq() > 1e-6) eyeW.addScaledVector(tmpE.normalize(), want - d);
    }
  }
  // keep your head out of the bike: in the bike's own frame the eye has to stay
  // above a line from the seat, over the tank, to just above the bars. At big
  // angles that means lying back over the seat instead of sitting in the tank.
  tmpA.copy(eyeW); bike.worldToLocal(tmpA);
  {
    const gz = P.grips[0].z, gy = P.grips[0].y, hz = B.hip.z, hy = B.hip.y;
    if (tmpA.z > gz - 0.35) {
      const u = Math.max(0, Math.min(1, (hz - tmpA.z) / (hz - gz)));
      const floorY = hy + 0.36 + (gy + 0.3 - hy - 0.36) * u;
      if (tmpA.y < floorY) { tmpA.y = floorY; bike.localToWorld(tmpA); eyeW.copy(tmpA); }
    }
  }
  updateArms();
  let pitch = s.th * HEAD_FOLLOW + B.look, roll = -s.ph * 0.8;
  if (state === 'crashed') {
    const k = Math.min(1, crashT / 0.9), e = 1 - Math.pow(1 - k, 3);
    if (s.crash === 'loop') { pitch += e * 1.1; roll += e * 0.5; eyeW.z += e * 1.8; }   // thrown off the back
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
  // title screen: showroom orbit round the chosen bike, rider hidden
  const show = state === 'title';
  const riderG = bike.getObjectByName('rider');
  if (riderG) riderG.visible = !show;
  for (const a of arms) a.upper.visible = a.lower.visible = !show;
  if (show) {
    const a = t * 0.25 + 0.9;
    tmpA.set(s.x, 0.75, z - 0.7);
    camera.position.set(tmpA.x + Math.sin(a) * 3.1, 1.45, tmpA.z + Math.cos(a) * 3.1);
    camera.lookAt(tmpA);
  }
  // a touch of speed-zoom
  const fov0 = camera.aspect < 1 ? 95 : 82;   // wide, like a helmet cam
  camera.fov += (fov0 + Math.min(12, s.v * 0.25) - camera.fov) * Math.min(1, dt * 2);
  camera.updateProjectionMatrix();
}

function updateHud(dt, inp) {
  const cur = document.getElementById('cur');
  document.getElementById('curDist').textContent = fmtDist(s.wheelie);
  document.querySelectorAll('.u').forEach(e => e.textContent = ' ' + distUnit());
  cur.classList.toggle('live', s.inWheelie);
  document.getElementById('bestDist').textContent = fmtDist(Math.max(best, s.wheelie));
  document.getElementById('runDist').textContent = fmtDist(s.runTotal, 0);
  if (msgT > 0) { msgT -= dt; if (msgT <= 0) document.getElementById('msg').classList.remove('show'); }

  // angle gauge: flat on the left, this bike's balance point at 12 o'clock,
  // going over backwards on the right
  const g = gaugeCtx, W = 260, H = 150, cx = W / 2, cy = 128, R = 104;
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(10,12,20,.5)';
  g.beginPath(); g.arc(cx, cy, R + 14, Math.PI, 0); g.lineTo(cx + R + 14, H); g.lineTo(cx - R - 14, H); g.fill();
  const bp = T.balance * DEG, lo = T.loopOut * DEG, dl = T.dropLine * DEG;
  const ang = (d) => d <= bp ? Math.PI + (d / bp) * Math.PI / 2
    : 1.5 * Math.PI + Math.min(1, (d - bp) / (lo - bp)) * Math.PI / 2;
  const band = (a, b, col) => { g.strokeStyle = col; g.lineWidth = 14; g.beginPath(); g.arc(cx, cy, R, ang(a), ang(b)); g.stroke(); };
  // plain white dial: green is the balance zone, red is going over backwards
  band(0, lo, 'rgba(255,255,255,.3)');
  band(bp - T.greenW * DEG, bp, 'rgba(80,230,110,.95)');
  band(bp + T.coastWin * DEG, lo, 'rgba(240,50,40,.95)');   // past the orange: brake or it loops
  const tick = (d, len) => { const a = ang(d); g.beginPath();
    g.moveTo(cx + Math.cos(a) * (R - len), cy + Math.sin(a) * (R - len));
    g.lineTo(cx + Math.cos(a) * (R + len), cy + Math.sin(a) * (R + len)); g.stroke(); };
  band(bp, bp + T.coastWin * DEG, 'rgba(255,154,46,.95)');   // coasting window: floats with no gas or brake
  g.strokeStyle = '#fff'; g.lineWidth = 2;
  tick(bp, 10);                                      // 12 o'clock
  tick(dl, 9);                                       // drop height: below it the front comes down
  // tach: its own thinner arc inside the angle dial. Revs sweep left to right,
  // red at the end is redline (separate from how high the front is).
  const rR = R - 17, rf = Math.min(1, Math.max(0, s.rpm / B.redline));
  const rarc = (f0, f1, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(cx, cy, rR, Math.PI * (1 + f0), Math.PI * (1 + f1)); g.stroke(); };
  rarc(0, 0.92, 'rgba(255,255,255,.18)', 6);
  rarc(0.92, 1, 'rgba(240,50,40,.95)', 6);
  if (rf > 0.005) rarc(0, Math.min(rf, 0.92), 'rgba(255,255,255,.85)', 3);
  if (rf > 0.92) rarc(0.92, rf, '#fff', 3);
  const deg = Math.min(lo, s.th * DEG);
  g.save(); g.translate(cx, cy); g.rotate(ang(deg));
  g.strokeStyle = '#fff'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.moveTo(R - 34, 0); g.lineTo(R + 6, 0); g.stroke();
  g.restore();
  g.fillStyle = '#fff'; g.textAlign = 'center';
  g.font = 'bold 30px Trebuchet MS, sans-serif';
  g.fillText(fmtSpeed(s.v), cx, cy - 6);
  g.font = '11px Trebuchet MS, sans-serif';
  g.fillText((imperial ? 'MPH' : 'KM/H') + ' · GEAR ' + (s.gear < 0 ? 'N' : s.gear + 1), cx, cy + 10);
  if (s.limiter > 0 || (s.freeRed && state === 'riding')) {
    g.font = 'bold 12px Trebuchet MS, sans-serif'; g.fillStyle = '#ff5a3c'; g.fillText('REDLINE', cx, cy - 74);
  }
  // can it be popped right now?
  if (!s.up && !(s.limiter > 0)) {
    const ok = s.gear >= 0 && s.gear < B.liftGear && s.v <= T.liftMax && !s.stalled;
    const revving = s.lever > 0.5 && s.v < 0.6;
    const why = s.stalled ? 'STALLED · PULL CLUTCH' : s.gear < 0 ? 'NEUTRAL · ' + (isTouch ? '▲' : 'E') + ' FOR 1ST'
      : ok ? (revving ? 'REV IT · DUMP IT' : s.v > T.snapMax || s.gear > 0 ? 'CLUTCH UP ONLY' : 'POP READY')
      : s.gear >= B.liftGear ? 'GEAR TOO HIGH' : 'TOO FAST';
    g.font = 'bold 11px Trebuchet MS, sans-serif';
    g.fillStyle = ok ? '#fff' : 'rgba(255,255,255,.45)';
    g.fillText(why, cx, cy - 74);
  }
  // input bars
  g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(W - 14, H - 4 - inp.gas * 60, 8, inp.gas * 60);
  g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(6, H - 4 - inp.brake * 60, 8, inp.brake * 60);
  g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(18, H - 4 - s.lever * 60, 8, s.lever * 60);   // clutch lever
}

function updateAudio(inp) {
  if (!eng) return;
  const now = actx.currentTime;
  const S = B.sound;
  const run = s.stalled && state === 'riding' ? 0 : state === 'riding' ? 1 : state === 'crashed' ? Math.max(0, 1 - crashT * 2) : 0.4;
  eng.ng.gain.setTargetAtTime(Math.min(0.25, s.v * s.v * 0.0001), now, 0.1);
  if (eng.node) {                                    // exhaust model
    const P = eng.node.parameters;
    const bouncing = s.revCut > 0 || (s.onLimit && s.cutT > 0);
    P.get('rpm').setTargetAtTime(s.stalled ? 0 : s.rpm * (s.onLimit && s.cutT > 0 ? 0.96 : 1), now, 0.008);
    P.get('gas').setTargetAtTime(inp.gas, now, 0.02);
    P.get('cut').setValueAtTime(bouncing ? 1 : 0, now);
    P.get('run').setTargetAtTime(run, now, 0.05);
    eng.gain.gain.setTargetAtTime(0, now, 0.05); eng.rg.gain.setTargetAtTime(0, now, 0.05);
    return;
  }
  // one cycle = two crank turns; lumpy cams make the idle lope
  const idle = Math.max(0, 1 - s.rpm / (B.redline * 0.35));
  const f = s.rpm / 120 * (1 + S.lope * idle * (Math.random() - 0.5) * 2);
  eng.o1.frequency.setTargetAtTime(Math.max(4, f), now, 0.025);
  const rf = s.rpm / B.redline;
  eng.lp.frequency.setTargetAtTime(S.lp + inp.gas * S.lpGas + s.rpm * S.lpRpm, now, 0.05);
  const cut = s.cutT > 0 ? 0.35 : 1;                              // limiter / shift cut stutters it
  eng.gain.gain.setTargetAtTime((0.06 + inp.gas * 0.08 + rf * 0.03) * S.gain * 3.5 * run * cut, now, 0.03);
  eng.rg.gain.setTargetAtTime(S.rasp * (0.15 + inp.gas * 0.6 + rf * 0.4) * run * cut, now, 0.05);
}

// ---------------------------------------------------------------- loop
let last = performance.now(), acc = 0;
// handle for automated testing / tinkering in the console
const api = { get audio() { return { ctx: actx && actx.state, eng: !!eng, worklet: !!(eng && eng.node), level: eng ? (() => { const d = new Float32Array(2048); eng.meter.getFloatTimeDomainData(d); return Math.sqrt(d.reduce((a, x) => a + x * x, 0) / d.length); })() : 0, muted, gain: eng && eng.gain.gain.value, freq: eng && eng.o1.frequency.value }; }, get state() { return state; }, get s() { return s; }, get B() { return B; }, T, startRun, setBike, setGearbox, step, frozen: false, shift(d) { shiftReq = d; } };
const FIXED = 1 / 120;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now; t += dt;
  const inp = readInput(dt);
  acc += dt;
  while (acc >= FIXED) { if (!api.frozen) step(FIXED, inp); acc -= FIXED; }
  updateWorld(dt);
  if (state !== 'title') updateHud(dt, inp);
  updateAudio(inp);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
for (const p of props) { p.obj.position.z = -(Math.random() * SPAN - 20); p.place(p.obj); }
setBike(B.id);
setGearbox(manual);
requestAnimationFrame(frame);

window.wheelie = api;
