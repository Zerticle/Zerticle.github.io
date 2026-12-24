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
  topSpeed: 46,                  // m/s: where the low-speed pull (what pops it up) fades out
  vTop: 40,                      // m/s: real top speed, hit on the limiter in top gear
  hiAccel: 2.2,
  groundAccel: 2.6,              // speed gain multiplier with both wheels on the ground                  // m/s²: how hard it still pulls at 30 mph, fading to vTop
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
  coastV: 1.2,                   // m/s (6 mph): slower than this in the window and it sinks back
  overPull: 0.6,                 // past the coasting window it always tips over unless braked
  greenW: 12 * Math.PI / 180,    // the green balance zone below 12 o'clock
  coastVLo: 5.4,                 // m/s (12 mph): same for the bottom half of the window
  coastPullLo: 0.7,
  coastPull: 0.06,               // how gently it sinks
  coastDrag: 0.04,               // share of rolling drag in the top half of the window
  clutchSink: 0.01,              // steady drift down the window with the clutch in and no gas
  clutchSinkLo: 0.12,            // same, bottom half of the window
  burnout: 0,                    // chance a launch lights up the back tyre instead of lifting
  burnV: 3.0,                    // m/s the bike creeps along at while the tyre's spinning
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
scene.add(new THREE.HemisphereLight(0xffe4c4, 0x55524c, 1.4));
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

// ---------------------------------------------------------------- industrial lot
// Everything here repeats, so it can be slid along with you forever:
// ground and walls snap to their own repeat, bay details live in groups that
// snap to the bay pattern, and parked trucks and cars are recycled props.
const ROAD_TILE = 12, ROAD_LEN = 720;
const BAY = 4.2, BAYS = 4, TILE = BAY * BAYS;   // dock doors every 4.2 m, every 4th bay is a plain wall
const WALL = 42, WALL_H = 10;                    // building face, metres from the middle of the aisle
const STALL = 2.7, STALL_IN = 5.1, STALL_OUT = 10.4;
const isBlank = m => ((m % BAYS) + BAYS) % BAYS === 3;

// drive aisle: worn asphalt, faded centre dashes, white stall-end lines
const roadTex = canvasTex(256, 512, (g, w, h) => {
  // poured concrete: pale grey, fine speckle, saw-cut joints every 3 m
  g.fillStyle = '#a3a19b'; g.fillRect(0, 0, w, h);
  noise(g, w, h, 9000, ['#9a9892', '#adaba5', '#94928c', '#b3b1ab']);
  for (let i = 0; i < 4; i++) {          // faint tyre and water stains
    const x = Math.random() * w, y = Math.random() * h, r = 20 + Math.random() * 40;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(80,78,72,0.18)'); gr.addColorStop(1, 'rgba(80,78,72,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.fillStyle = 'rgba(70,68,64,0.55)';
  for (let y = 0; y < h; y += h / 4) g.fillRect(0, y, w, 2);   // cross joints
  g.fillRect(w / 2 - 1, 0, 2, h);                                // centre joint
  g.fillStyle = '#e4e3df';
  g.fillRect(6, 0, 6, h); g.fillRect(w - 12, 0, 6, h);}, 1, ROAD_LEN / ROAD_TILE);
const road = new THREE.Mesh(
  new THREE.PlaneGeometry(10.4, ROAD_LEN),
  new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.95 }));
road.rotation.x = -Math.PI / 2;
road.position.y = 0.01;
scene.add(road);

// the rest of the lot: lighter, patched asphalt with oil stains
const LOT_TILE = 12;
const lotTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#48484a'; g.fillRect(0, 0, w, h);
  noise(g, w, h, 7000, ['#404043', '#545457', '#3a3a3d', '#5c5c5e'], 2);
  for (let i = 0; i < 3; i++) {
    const x = Math.random() * w, y = Math.random() * h, r = 10 + Math.random() * 22;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(18,18,20,0.55)'); gr.addColorStop(1, 'rgba(18,18,20,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.fillStyle = 'rgba(70,70,72,0.8)';
  g.fillRect(Math.random() * w * 0.6, Math.random() * h * 0.6, 60 + Math.random() * 40, 40 + Math.random() * 30);
}, 200 / LOT_TILE, ROAD_LEN / LOT_TILE);
const lot = new THREE.Mesh(
  new THREE.PlaneGeometry(200, ROAD_LEN),
  new THREE.MeshStandardMaterial({ map: lotTex, roughness: 1 }));
lot.rotation.x = -Math.PI / 2;
scene.add(lot);

// warehouse walls: tilt-up concrete panels with a painted band and grime at the bottom
const WALL_LEN = TILE * 44;
const wallTex = canvasTex(256, 320, (g, w, h) => {
  g.fillStyle = '#c4beb2'; g.fillRect(0, 0, w, h);
  noise(g, w, h, 5000, ['#bab4a8', '#cdc7bb', '#b2ac9f'], 2);
  const gr = g.createLinearGradient(0, h * 0.8, 0, h);
  gr.addColorStop(0, 'rgba(90,84,74,0)'); gr.addColorStop(1, 'rgba(90,84,74,0.55)');
  g.fillStyle = gr; g.fillRect(0, h * 0.8, w, h * 0.2);
  g.fillStyle = '#9a958b'; g.fillRect(0, h * 0.88, w, h * 0.12);      // dock face below the doors
  g.fillStyle = '#3f5f7a'; g.fillRect(0, h * 0.06, w, h * 0.035);      // painted band
  g.fillStyle = '#8d877c';
  g.fillRect(w * 0.25 - 1, 0, 2, h); g.fillRect(w * 0.75 - 1, 0, 2, h);   // panel joints, between the doors
  g.fillRect(0, h * 0.5, w, 1);
}, WALL_LEN / (BAY * 2), 1);
const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.9 });
const capMat = new THREE.MeshStandardMaterial({ color: 0x6f6c66, roughness: 0.8 });
const walls = [];
for (const side of [-1, 1]) {
  const g = new THREE.Group();
  const face = new THREE.Mesh(new THREE.PlaneGeometry(WALL_LEN, WALL_H), wallMat);
  face.rotation.y = -side * Math.PI / 2;
  face.position.set(side * WALL, WALL_H / 2, 0);
  g.add(face);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, WALL_LEN), capMat);
  cap.position.set(side * (WALL + 0.1), WALL_H + 0.2, 0);
  g.add(cap);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(60, 0.4, WALL_LEN), capMat);
  roof.position.set(side * (WALL + 30), WALL_H - 0.3, 0);
  g.add(roof);
  scene.add(g); walls.push(g);
}

// per-bay details, instanced so the whole row is a handful of draw calls
const BAY_FROM = -10, BAY_TO = 82;   // bays from 42 m behind to 344 m ahead of the snap point
const dummy = new THREE.Object3D();
function instRow(geo, mat, side, want, place) {
  const list = [];
  for (let i = BAY_FROM; i < BAY_TO; i++) if (want(i)) list.push(i);
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((i, n) => {
    dummy.position.set(0, 0, -i * BAY); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
    place(dummy, side, i);
    dummy.updateMatrix(); im.setMatrixAt(n, dummy.matrix);
  });
  return im;
}
const doorTex = canvasTex(64, 128, (g, w, h) => {
  g.fillStyle = '#d4d6d6'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 8) { g.fillStyle = '#a9adae'; g.fillRect(0, y, w, 2); }
  g.fillStyle = '#7d8284'; g.fillRect(w * 0.3, h * 0.42, w * 0.4, h * 0.08);   // vision panel
});
const DOOR_W = 2.8, DOOR_H = 3, DOCK_H = 1.2;
const dockRows = [];
{
  const blackM = new THREE.MeshStandardMaterial({ color: 0x1c1c1d, roughness: 0.95 });
  const doorM = new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.6, metalness: 0.2 });
  const metalM = new THREE.MeshStandardMaterial({ color: 0x8f9396, roughness: 0.5, metalness: 0.5 });
  const lightM = new THREE.MeshStandardMaterial({ color: 0xfff3cf, emissive: 0xffdb8a, emissiveIntensity: 0.7 });
  const manM = new THREE.MeshStandardMaterial({ color: 0x3f5f7a, roughness: 0.6 });
  const door = i => !isBlank(i), blank = i => isBlank(i);
  for (const side of [-1, 1]) {
    const g = new THREE.Group();
    const out = -side;   // direction from the wall towards the aisle
    // dock shelter: a black frame the trailer backs into
    g.add(instRow(new THREE.BoxGeometry(0.5, DOOR_H + 0.7, DOOR_W + 0.7), blackM, side, door,
      (d, sd) => d.position.set(sd * WALL + out * 0.25, DOCK_H + DOOR_H / 2 + 0.1, d.position.z)));
    // roll-up door, set into the shelter
    g.add(instRow(new THREE.PlaneGeometry(DOOR_W, DOOR_H), doorM, side, door,
      (d, sd) => { d.position.set(sd * WALL + out * 0.52, DOCK_H + DOOR_H / 2, d.position.z); d.rotation.y = -sd * Math.PI / 2; }));
    // rubber bumpers either side of the dock plate
    for (const dz of [-0.95, 0.95]) {
      g.add(instRow(new THREE.BoxGeometry(0.16, 0.45, 0.28), blackM, side, door,
        (d, sd) => d.position.set(sd * WALL + out * 0.08, DOCK_H - 0.15, d.position.z + dz)));
    }
    // dock light on a short arm
    g.add(instRow(new THREE.BoxGeometry(0.35, 0.22, 0.3), lightM, side, door,
      (d, sd) => d.position.set(sd * WALL + out * 0.5, DOCK_H + DOOR_H + 0.75, d.position.z + 1.75)));
    // little steel canopy over each door
    g.add(instRow(new THREE.BoxGeometry(1.1, 0.12, DOOR_W + 1.1), metalM, side, door,
      (d, sd) => { d.position.set(sd * WALL + out * 0.55, DOCK_H + DOOR_H + 1.15, d.position.z); d.rotation.z = sd * 0.18; }));
    // plain bays get a people door at ground level
    g.add(instRow(new THREE.PlaneGeometry(1.0, 2.15), manM, side, blank,
      (d, sd) => { d.position.set(sd * WALL + out * 0.02, 1.075, d.position.z); d.rotation.y = -sd * Math.PI / 2; }));
    scene.add(g); dockRows.push(g);
  }
}

// parking stalls along the aisle: painted lines and concrete wheel stops
const stallRows = [];
{
  const paint = new THREE.MeshStandardMaterial({ color: 0xdcdcd8, roughness: 0.8 });
  const concrete = new THREE.MeshStandardMaterial({ color: 0xa5a29b, roughness: 0.95 });
  for (const side of [-1, 1]) {
    const g = new THREE.Group();
    const n = 142, lines = new THREE.InstancedMesh(new THREE.BoxGeometry(STALL_OUT - STALL_IN, 0.01, 0.1), paint, n);
    const stops = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.13, 1.8), concrete, n);
    for (let k = 0; k < n; k++) {
      const z = -(k - 16) * STALL;
      dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
      dummy.position.set(side * (STALL_IN + STALL_OUT) / 2, 0.015, z); dummy.updateMatrix(); lines.setMatrixAt(k, dummy.matrix);
      dummy.position.set(side * (STALL_OUT - 0.75), 0.065, z - STALL / 2); dummy.updateMatrix(); stops.setMatrixAt(k, dummy.matrix);
    }
    g.add(lines, stops);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.01, n * STALL), paint);
    back.position.set(side * STALL_OUT, 0.015, -(n / 2 - 16) * STALL);
    g.add(back);
    scene.add(g); stallRows.push(g);
  }
}

// ---------------------------------------------------------------- recycled props: trucks, cars, lights
const SPAN = 320;  // props live from 20 m behind you to 300 m ahead
const props = [];
function addProp(obj, spacing, place) {
  const p = { obj, spacing, place };
  props.push(p);
  scene.add(obj);
  return p;
}
// put a prop on a free slot of a repeating grid near where it already is
function claimSlot(o, list, step, offset, ok = () => true) {
  let m = Math.round((-o.position.z - offset) / step);
  for (let tries = 0; tries < 40; tries++, m++) {
    if (!ok(m)) continue;
    const z = -(m * step + offset);
    if (!list.some(q => q !== o && q.userData.side === o.userData.side && Math.abs(q.position.z - z) < 0.1)) {
      o.position.z = z; return;
    }
  }
  o.position.z = -(m * step + offset);
}
const box = (w, h, d, mat, x, y, z) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); return m;
};
const tyreM = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.9 });
const steelM = new THREE.MeshStandardMaterial({ color: 0x2b2c2e, roughness: 0.7, metalness: 0.4 });
const chromeM = new THREE.MeshStandardMaterial({ color: 0xd8dadc, roughness: 0.2, metalness: 1 });
const glassM = new THREE.MeshStandardMaterial({ color: 0x1d2530, roughness: 0.15, metalness: 0.6 });
function axle(len, r, x, y) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 18), tyreM);
  m.rotation.x = Math.PI / 2; m.position.set(x, y, 0); return m;
}
const ribTex = canvasTex(256, 64, (g, w, h) => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 10) { g.fillStyle = '#c9cacb'; g.fillRect(x, 0, 2, h); }
  g.fillStyle = '#b4b5b6'; g.fillRect(0, 0, w, 3); g.fillRect(0, h - 4, w, 4);
});
const trailerCols = [0xf2f2ef, 0xf2f2ef, 0xe6e8ea, 0xdcdedf, 0xf4f1e6, 0x8a2f2a, 0x2f4a6b, 0x6a6e72];
const cabCols = [0xb8231e, 0xf2f2ef, 0x1f2f4f, 0x232323, 0x2f6a3a, 0xd99a1e, 0x6d7780];
// a 53 ft box trailer, its back doors at x = 0 and its nose towards -x, with an optional tractor
function makeTrailer() {
  const g = new THREE.Group();
  const col = trailerCols[(Math.random() * trailerCols.length) | 0];
  const plain = new THREE.MeshStandardMaterial({ color: col, roughness: 0.6, metalness: 0.2 });
  const ribbed = new THREE.MeshStandardMaterial({ color: col, map: ribTex, roughness: 0.55, metalness: 0.2 });
  const L = 16.1, W = 2.6, H = 4.0, floor = DOCK_H + 0.05;
  const body = new THREE.Mesh(new THREE.BoxGeometry(L, H, W), [plain, plain, plain, plain, ribbed, ribbed]);
  body.position.set(-L / 2 - 0.15, floor + H / 2, 0); g.add(body);
  g.add(box(L - 0.6, 0.35, 1.0, steelM, -L / 2, floor - 0.2, 0));                 // frame rails
  g.add(box(0.1, 0.12, 2.4, steelM, -0.35, 0.55, 0));                             // under-ride bar
  g.add(axle(2.45, 0.5, -1.9, 0.5), axle(2.45, 0.5, -3.2, 0.5));                  // tandems
  for (const z of [-0.85, 0.85]) g.add(box(0.14, 0.95, 0.14, steelM, -L + 3.6, 0.55, z));   // landing gear
  const reefer = box(0.5, 1.7, 2.2, new THREE.MeshStandardMaterial({ color: 0xc9ccce, roughness: 0.5 }), -L - 0.4, floor + H - 1.0, 0);
  g.add(reefer);
  // tractor
  const cab = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: cabCols[(Math.random() * cabCols.length) | 0], roughness: 0.35, metalness: 0.4 });
  const x0 = -L + 1.1;                                     // kingpin
  cab.add(box(6.8, 0.35, 1.0, steelM, x0 - 2.6, 0.95, 0));
  cab.add(box(2.4, 2.6, 2.45, paint, x0 - 3.9, 2.55, 0));                              // sleeper cab
  cab.add(box(2.0, 1.25, 2.25, paint, x0 - 6.0, 1.75, 0));                             // hood
  cab.add(box(0.25, 0.4, 2.45, chromeM, x0 - 7.05, 0.95, 0));                          // bumper
  cab.add(box(0.06, 0.9, 1.8, chromeM, x0 - 7.0, 1.7, 0));                             // grille
  const ws = box(0.05, 0.9, 2.2, glassM, x0 - 5.1, 3.15, 0); ws.rotation.z = -0.25; cab.add(ws);
  for (const z of [-1.0, 1.0]) {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.6, 10), chromeM);
    st.position.set(x0 - 2.55, 3.0, z); cab.add(st);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 1.3, 14), chromeM);
    tank.rotation.z = Math.PI / 2; tank.position.set(x0 - 3.8, 0.75, z * 1.05); cab.add(tank);
  }
  cab.add(axle(2.45, 0.52, x0 - 6.1, 0.52), axle(2.45, 0.52, x0 + 0.1, 0.52), axle(2.45, 0.52, x0 - 1.2, 0.52));
  g.add(cab);
  g.userData = { cab, reefer };
  return g;
}
const trailers = [];
for (let i = 0; i < 40; i++) {
  const t = makeTrailer();
  trailers.push(t);
  addProp(t, SPAN, (o) => {
    const side = Math.random() < 0.5 ? -1 : 1;
    o.userData.side = side;
    o.position.x = side * (WALL - 0.55);
    o.rotation.y = side < 0 ? Math.PI : 0;
    o.userData.cab.visible = Math.random() < 0.3;
    o.userData.reefer.visible = Math.random() < 0.25;
    claimSlot(o, trailers, BAY, 0, m => !isBlank(m));
  });
}
// parked cars, nose in to the stalls
const carCols = [0xe9e9e6, 0xb9bcbf, 0x2a2b2d, 0x7d8186, 0x9c1f1d, 0x1f3e6e, 0x4a5a3a, 0xc9b48a];
function makeCar() {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: carCols[(Math.random() * carCols.length) | 0], roughness: 0.3, metalness: 0.5 });
  const truck = Math.random() < 0.3;
  const L = truck ? 5.4 : 4.5;
  g.add(box(L, 0.7, 1.82, paint, 0, 0.62, 0));
  if (truck) {
    g.add(box(2.0, 0.78, 1.72, glassM, 0.75, 1.36, 0));
    g.add(box(2.0, 0.06, 1.74, paint, 0.75, 1.76, 0));
    g.add(box(2.2, 0.35, 1.82, paint, -1.6, 1.1, 0));
  } else {
    g.add(box(2.4, 0.62, 1.66, glassM, -0.15, 1.27, 0));
    g.add(box(2.1, 0.06, 1.68, paint, -0.2, 1.6, 0));
  }
  g.add(axle(1.86, 0.34, L / 2 - 0.95, 0.34), axle(1.86, 0.34, -L / 2 + 0.95, 0.34));
  g.userData.L = L;
  return g;
}
const cars = [];
for (let i = 0; i < 34; i++) {
  const c = makeCar();
  cars.push(c);
  addProp(c, SPAN, (o) => {
    const side = Math.random() < 0.5 ? -1 : 1;
    o.userData.side = side;
    o.position.x = side * (STALL_OUT - 0.55 - o.userData.L / 2 - Math.random() * 0.25);
    o.rotation.y = (Math.random() < 0.8 ? 0 : Math.PI) + (side < 0 ? Math.PI : 0) + (Math.random() - 0.5) * 0.06;
    claimSlot(o, cars, STALL, -STALL / 2);
  });
}
// lot lights: tall poles on concrete bases, two heads, alternating sides every 40 m
const poleMat = new THREE.MeshStandardMaterial({ color: 0x8e9196, metalness: 0.6, roughness: 0.4 });
function makeLamp(side) {
  const g = new THREE.Group();
  g.add(box(0.6, 0.7, 0.6, new THREE.MeshStandardMaterial({ color: 0xa8a49c, roughness: 0.95 }), 0, 0.35, 0));
  const p = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 10), poleMat);
  p.position.y = 5.5; g.add(p);
  const head = new THREE.MeshStandardMaterial({ color: 0xfff1c0, emissive: 0xffd27a, emissiveIntensity: 0.6 });
  for (const d of [-1, 1]) {
    g.add(box(1.2, 0.08, 0.08, poleMat, d * 0.6, 10.4, 0));
    g.add(box(0.7, 0.16, 0.45, head, d * 1.3, 10.35, 0));
  }
  return g;
}
const lamps = [];
for (let i = 0; i < 8; i++) {
  const side = i % 2 ? 1 : -1;
  const l = makeLamp(side);
  l.position.set(side * (STALL_OUT + 0.9), 0, -i * 40);
  scene.add(l); lamps.push(l);
}
// distance signs every 100 m, at the ends of the stalls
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
  g.position.x = STALL_OUT + 0.9; g.rotation.y = -0.25;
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
  bestScore = parseFloat(store.get('wheelie.score.' + B.id) || '0');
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
    // tyre squeal: noise squeezed into a narrow, wavering band
    const ss = actx.createBufferSource(); ss.buffer = buf; ss.loop = true;
    const sf = actx.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 2100; sf.Q.value = 6;
    const sg = actx.createGain(); sg.gain.value = 0;
    ss.connect(sf); sf.connect(sg); sg.connect(hp); ss.start();
    eng = { master, meter, hp, lp, gain, shaper, o1, rf, rg, ng, sf, sg, node: null };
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
let best = 0, bestScore = 0;
const BURN_PTS = 12;  // points a second for a burnout at full throttle (a wheelie earns more)
const SLOW_PTS = 20;  // points a second for a wheelie held under 10 mph
const RED_PTS = 50;   // points a second for holding redline in the orange window
let shake = 0, crashT = 0, msgT = 0;
function freshState() {
  return {
    dist: 0, v: 0, x: 0, heading: 0,
    th: 0, om: 0,             // pitch (rad), pitch rate
    ph: 0, pom: 0,            // roll (rad, + = right), roll rate
    distub: 0,                // wandering sideways disturbance
    wheelie: 0, runTotal: 0, runBest: 0, inWheelie: false, redPts: 0, onRed: false, burnPts: 0, slowPts: 0, onSlow: false,
    gear: manual ? -1 : 0, rpm: 1100, accel: 0,
    up: false, dropping: false,  // wheelie established / front coming down
    fk: 0, fkv: 0,               // fork compression and its rate
    gasA: 0, offT: 1, fkSnap: 0, prevGas: 0, lastPop: -1,
    lever: 0, leverPrev: 0, inT: 1, dumpRpm: 0, dumpHead: 1, stalled: false, cutT: 0,
    crash: null,
    wheelSpin: 0,
  };
}
s = freshState();

function startRun() {
  s = freshState();
  state = 'riding';
  crashT = 0;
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

// score: one point per foot wheelied, plus RED_PTS a second while the
// engine is on redline with the bike up in the orange coasting window
const runScore = () => Math.round(s.runTotal * 3.281) + Math.floor(s.redPts + s.burnPts + s.slowPts);
function saveScore() {
  const sc = runScore();
  if (sc > bestScore) { bestScore = sc; store.set('wheelie.score.' + B.id, String(sc)); return true; }
  return false;
}

function endWheelie() {
  saveScore();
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
  const prevBest = bestScore;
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
  saveScore();
  const sc = runScore(), newBest = sc > prevBest;
  const rec = s.runBest >= best && s.runBest > 0, u = distUnit();
  document.getElementById('overStats').innerHTML =
    `Score <b>${sc}</b> ${newBest ? '<span class="rec">NEW BEST!</span>' : ''}<br>` +
    `Longest wheelie <b>${fmtDist(s.runBest)} ${u}</b> ${rec ? '<span class="rec">NEW RECORD!</span>' : ''}`;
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
  if (s.onLimit) { s.limPh = ((s.limPh || 0) + dt) % B.limiter.period; if (s.limPh < B.limiter.period / 2) s.cutT = Math.max(s.cutT, dt * 2); s.limiter = 0.4; }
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
      s.rpm += (s.revCut > 0 ? -1 : 1) * B.limiter.rate * B.redline * dt;
      if (s.rpm >= B.redline) { s.rpm = B.redline; s.revCut = B.limiter.cut; }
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
  if (coasting && driveA < 0 && !(s.limiter > 0)) driveA *= coastHi ? 0.04 : 0.35;
  // on the back wheel the rear brake mostly brings the nose down; it only
  // scrubs off a little speed, so a catch doesn't kill the wheelie
  const brakeA = inp.brake * T.brakeDecel * (s.v > 0.3 ? 1 : 0) * (s.up ? 0.35 : 1);
  const brakeP = inp.brake * T.brakeDecel * (s.v > 0.3 || up ? 1 : 0);   // nose-down moment, even rolling slowly
  const drag = (0.004 * s.v * s.v + (s.v > 0.1 ? 0.25 : 0)) * (coastHi ? T.coastDrag : 1) + (Math.abs(s.x) > T.roadHalf + 0.8 ? 2.5 : 0);   // floating in the window it rolls on
  s.accel = driveA - brakeA - drag;
  // in the green the drive holds the nose up instead of adding speed past ~97% revs
  const speedA = greenUp && inGear && lever < 0.1 && wheelRpm >= B.redline * 0.97 ? Math.min(0, driveA) : driveA;
  // past 30 mph the wheelie model is done with lifting; this just carries the
  // bike on up to its real top speed (the top gear's limiter caps it)
  // with both wheels down the drive goes into speed much harder; on the back
  // wheel (and in pitch) nothing changes
  // it builds in over a second after the clutch is out and the front is down,
  // so a clutch-up or pop is never sped away before it can lift
  s.gripT = s.th <= 0.002 && !s.up && lever < 0.1 ? (s.gripT || 0) + dt : 0;
  // and only past throttle-pop speeds (10 mph), so the slow end where you
  // snap it up pulls just like it always did
  const gripV = Math.max(0, Math.min(1, (s.v - T.snapMax) / 3));
  const grip = 1 + (T.groundAccel - 1) * gripV * Math.max(0, Math.min(1, (s.gripT - 0.5) / 0.6));
  let net = (speedA > 0 ? speedA * grip : speedA) * T.speedGain - drag;
  const V0 = 13.41;
  if (s.v > V0 && inGear && lever < 0.1 && speedA > 0 && gasE > 0)
    net = Math.max(net, grip * T.hiAccel * gasE * Math.max(0, 1 - (s.v - V0) / (T.vTop + 4 - V0)));
  s.v = held ? 0 : Math.max(0, s.v + (net - brakeA) * dt);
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
    if (T.burnout && pop > 0.25 && canLift && !s.up && s.th < 0.05 && s.v < 3 && Math.random() < T.burnout) {
      // the back tyre breaks loose instead: burnout
      s.burnout = true; s.burnRpm = Math.max(s.rpm, B.redline * 0.7); s.burnCut = 0; s.lastPop = 0;
      flash('BURNOUT!', 1.2);
    } else if (canLift && !s.up && !s.dropping && s.th < T.dropLine) s.om += T.popK * pop;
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
    const sink = coasting ? (coastHi ? T.coastPull : T.coastPullLo) * Math.max(0, 1 - s.v / (coastHi ? T.coastV : T.coastVLo)) * Math.max(0, 1 - inp.gas * (1 - lever) / 0.25) : 0;   // gas only holds it if the clutch is out
    // clutch pulled (revving or not), nothing is driving it: it drifts steadily
    // down out of the window instead of hanging there until the speed bleeds off
    const freeSink = coasting && lever > 0.5
      ? (s.th >= T.balance + T.coastWin / 2 ? T.clutchSink : T.clutchSinkLo) : 0;
    if (s.th > top) {
      // past the coasting window: only the rear brake brings it back. Rolling
      // off or running out of speed won't; leave it and it loops.
      al = (gTerm + T.overPull + T.drive * Math.max(0, engineA) - T.brake * brakeP
        - T.pitchDamp * s.om) / T.inertia;
    } else
    al = (gTerm + T.drive * engineA - T.brake * brakeP
      - (T.pitchDamp + T.topDamp * near + (coasting ? T.coastDamp : 0)) * s.om - sink - freeSink - dropP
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

  // burnout: the front stays planted, the tyre spins and smokes and the bike
  // only creeps forward. Roll off (or pull the clutch) and it hooks up again.
  if (s.burnout) {
    if (inp.gas < 0.3 || lever > 0.5 || s.stalled) s.burnout = false;
    else {
      s.th = 0; s.om = 0; s.up = false; s.dropping = false;
      s.burnCut = Math.max(0, s.burnCut - dt);
      if (inp.gas > 0.9) {
        s.burnRpm += (s.burnCut > 0 ? -1 : 1) * B.limiter.rate * B.redline * dt;
        if (s.burnRpm >= B.redline) { s.burnRpm = B.redline; s.burnCut = B.limiter.cut; }
      } else s.burnRpm += (B.redline * (0.45 + 0.55 * inp.gas) - s.burnRpm) * Math.min(1, dt * 6);
      s.rpm = s.burnRpm;
      s.v = Math.min(T.burnV, s.v + (T.burnV - s.v) * Math.min(1, dt * 4));
      s.wheelSpin += s.rpm / B.redline * 90 * dt;
      shake = Math.max(shake, 0.12);
      s.burnPts += BURN_PTS * inp.gas * dt;
    }
  }

  const dd = s.v * dt;
  s.dist += dd;
  s.wheelSpin += dd / B.wheelR;

  // wheelie distance
  // it counts the whole time the front wheel is off the ground, from the pop to touchdown
  if (s.th > 0.002) { s.inWheelie = true; s.wheelie += dd; s.runTotal += dd; }
  else if (s.inWheelie) endWheelie();
  s.onRed = s.up && s.th >= T.balance && s.th <= T.balance + T.coastWin && !s.stalled &&
    (s.freeRed || s.limiter > 0 || s.rpm >= B.redline * 0.95);
  if (s.onRed) s.redPts += RED_PTS * dt;
  // slow wheelies are harder to hold: under 10 mph they earn extra
  s.onSlow = s.up && s.v < T.snapMax && s.v > 0.3;
  if (s.onSlow) s.slowPts += SLOW_PTS * dt;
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

// burnout smoke: a pool of soft sprites that billow out round the back tyre
const smokeTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(215,215,218,1)'); gr.addColorStop(0.5, 'rgba(190,190,195,0.55)'); gr.addColorStop(1, 'rgba(180,180,185,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const smoke = [];
for (let i = 0; i < 70; i++) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: 0 }));
  sp.visible = false; scene.add(sp);
  smoke.push({ sp, age: 9, life: 1, vel: new THREE.Vector3() });
}
let smokeAcc = 0, smokeNext = 0;
const tyreW = new THREE.Vector3();
function updateSmoke(dt) {
  if (s.burnout && state === 'riding') {
    smokeAcc += dt * 45;
    P.rear.getWorldPosition(tyreW);
    while (smokeAcc >= 1) {
      smokeAcc -= 1;
      const p = smoke[smokeNext]; smokeNext = (smokeNext + 1) % smoke.length;
      p.age = 0; p.life = 1.8 + Math.random() * 1.4;
      p.sp.position.set(tyreW.x + (Math.random() - 0.5) * 0.5, 0.25, tyreW.z + Math.random() * 0.3);
      p.vel.set((Math.random() - 0.5) * 4.5, 0.35 + Math.random() * 0.8, -s.v - 0.6 - Math.random() * 2.2);   // rolls forward round the rider
      p.sp.visible = true;
    }
  }
  for (const p of smoke) {
    if (p.age >= p.life) { p.sp.visible = false; continue; }
    p.age += dt;
    const k = p.age / p.life;
    p.sp.position.addScaledVector(p.vel, dt);
    p.vel.multiplyScalar(1 - dt * 0.8);
    p.sp.scale.setScalar(0.6 + k * 5);
    p.sp.material.opacity = 0.8 * (1 - k) ** 1.3 * Math.min(1, p.age * 6);
  }
}

function updateWorld(dt) {
  updateSmoke(dt);
  const z = -s.dist;
  // ground tiles snap to their own repeat so the pattern stays put
  road.position.z = Math.round(z / ROAD_TILE) * ROAD_TILE - ROAD_LEN / 2 + 60;
  lot.position.z = Math.round(z / LOT_TILE) * LOT_TILE - ROAD_LEN / 2 + 60;
  const wz = Math.round(z / TILE) * TILE;
  for (const w of walls) w.position.z = wz - 16 * TILE;
  for (const r of dockRows) r.position.z = wz;
  for (const r of stallRows) r.position.z = Math.round(z / STALL) * STALL;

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
  const sc = runScore();
  document.getElementById('score').textContent = sc;
  document.getElementById('curDist').textContent = fmtDist(s.wheelie, 0);
  document.querySelectorAll('.u').forEach(e => e.textContent = ' ' + distUnit());
  cur.classList.toggle('live', s.inWheelie);
  cur.classList.toggle('red', s.onRed);
  cur.classList.toggle('slow', !!s.onSlow && state === 'riding');
  cur.classList.toggle('burn', !!s.burnout && state === 'riding');
  document.getElementById('bestScore').textContent = Math.max(bestScore, sc);
  document.getElementById('bestDist').textContent = fmtDist(Math.max(best, s.wheelie), 0);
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
    const why = s.burnout ? 'BURNOUT · ROLL OFF TO HOOK UP' : s.stalled ? 'STALLED · PULL CLUTCH' : s.gear < 0 ? 'NEUTRAL · ' + (isTouch ? '▲' : 'E') + ' FOR 1ST'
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
  // tyre squeal while it's lit up
  eng.sg.gain.setTargetAtTime(s.burnout && state === 'riding' ? 0.35 + 0.25 * inp.gas : 0, now, 0.04);
  eng.sf.frequency.setTargetAtTime(1900 + 500 * Math.random(), now, 0.03);
  if (eng.node) {                                    // exhaust model
    const P = eng.node.parameters;
    const bouncing = s.revCut > 0 || (s.onLimit && s.cutT > 0) || (s.burnout && s.burnCut > 0);
    P.get('rpm').setTargetAtTime(s.stalled ? 0 : s.rpm * (s.onLimit && s.cutT > 0 ? B.limiter.dip : 1), now, 0.008);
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
