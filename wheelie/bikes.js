// Wheelie © 2026 Zerticle. All rights reserved. See LICENSE.
// Bike models and their handling. Coordinates: metres, origin on the ground
// under the rear axle, forward is -Z, up is +Y.
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });

export const M = {
  black: mat(0x141414, { roughness: 0.85 }),
  satin: mat(0x1c1c1e, { roughness: 0.5, metalness: 0.3 }),
  rubber: mat(0x2a2a2c, { roughness: 0.95 }),
  chrome: mat(0xd8d8dc, { metalness: 0.9, roughness: 0.25 }),
  alu: mat(0xbfc3c8, { metalness: 0.85, roughness: 0.35 }),
  gold: mat(0xc9a13b, { metalness: 0.8, roughness: 0.3 }),
  red: mat(0xd3141c, { roughness: 0.35, metalness: 0.1 }),
  white: mat(0xf2f2f2, { roughness: 0.45 }),
  silver: mat(0xc8ccd0, { metalness: 0.75, roughness: 0.3 }),
  yellow: mat(0xe6f02a, { roughness: 0.4 }),
  pants: mat(0x2b2a26, { roughness: 0.95 }),
  sleeve: mat(0x1d1f24, { roughness: 0.9 }),
  glove: mat(0x161616, { roughness: 0.8 }),
  knuckle: mat(0xeeeeee, { roughness: 0.6 }),
  lens: mat(0xfff6d0, { emissive: 0xfff2b0, emissiveIntensity: 0.8 }),
  ledG: new THREE.MeshBasicMaterial({ color: 0x29ff5a }),
  ledR: new THREE.MeshBasicMaterial({ color: 0xff2a2a }),
  glass: new THREE.MeshStandardMaterial({ color: 0x334455, transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.2 }),
};

const UP = V(0, 1, 0);
export function cyl(r1, r2, len, m, seg = 12) { return new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, seg), m); }
// cylinder from a to b
export function rod(a, b, r, m, r2 = r) {
  const c = cyl(r2, r, a.distanceTo(b), m);
  c.position.copy(a).add(b).multiplyScalar(0.5);
  c.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
  return c;
}
// tube through a list of points
function tube(points, r, m, seg = 24) {
  const curve = new THREE.CatmullRomCurve3(points);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, seg, r, 8), m);
}
// a side panel: 2D outline in (forward, up) extruded sideways, then placed on one side
function panel(outline, depth, m, side, x, toe = 0) {
  const shape = new THREE.Shape(outline.map(([f, u]) => new THREE.Vector2(f, u)));
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 });
  g.translate(0, 0, side < 0 ? -depth : 0);
  const p = new THREE.Mesh(g, m);
  p.rotation.y = Math.PI / 2 - side * toe;   // shape +X (forward) -> world -Z; toe flares the front outward
  p.position.x = x * side;
  return p;
}

function wheel(r, { spokes = 0, cast = 0, rim = M.alu, width = 0.07, disc = 0.15 }) {
  const w = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.TorusGeometry(r - width * 0.9, width, 12, 40), M.rubber);
  tire.rotation.y = Math.PI / 2; tire.scale.z = 1.25; w.add(tire);
  const rimR = r - width * 1.85;
  const rimM = new THREE.Mesh(new THREE.TorusGeometry(rimR, 0.016, 6, 40), rim);
  rimM.rotation.y = Math.PI / 2; w.add(rimM);
  const hub = cyl(0.045, 0.045, 0.14, M.alu); hub.rotation.z = Math.PI / 2; w.add(hub);
  for (let i = 0; i < spokes; i++) {        // laced wheel
    const a = (i / spokes) * Math.PI * 2, side = i % 2 ? 0.05 : -0.05;
    w.add(rod(V(side, Math.sin(a + 0.3) * 0.04, Math.cos(a + 0.3) * 0.04), V(0, Math.sin(a) * rimR, Math.cos(a) * rimR), 0.0035, M.chrome));
  }
  for (let i = 0; i < cast; i++) {          // cast wheel
    const a = (i / cast) * Math.PI * 2;
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.03, rimR - 0.04, 0.045), rim);
    s.geometry.translate(0, (rimR - 0.04) / 2 + 0.03, 0);
    s.rotation.x = a; w.add(s);
  }
  if (disc) {
    const d = cyl(disc, disc, 0.006, M.chrome, 28); d.rotation.z = Math.PI / 2; d.position.x = 0.065; w.add(d);
  }
  return w;
}

function rider(b, { hip, knee, gloveAt }) {
  for (const s of [-1, 1]) {
    // thigh and knee: what you see of your legs either side of the tank
    b.add(rod(V(s * 0.15, hip.y + 0.02, hip.z + 0.05), V(s * knee.x, knee.y, knee.z), 0.085, M.pants, 0.075));
    const k = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), M.pants);
    k.position.set(s * knee.x, knee.y, knee.z); b.add(k);
    // glove on the grip: black with white knuckles
    const [gx, gy, gz] = gloveAt;
    const g = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), M.glove);
    g.scale.set(1.5, 0.95, 1.05); g.position.set(s * gx, gy + 0.012, gz); b.add(g);
    const kn = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 6), M.knuckle);
    kn.scale.set(1.7, 0.45, 0.9); kn.position.set(s * gx, gy + 0.052, gz - 0.012); b.add(kn);
  }
}

// small canvas screen on the dash, redrawn a few times a second
function screen(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return { c, g: c.getContext('2d'), tex, draw };
}

// ------------------------------------------------------------------ red supermoto
function buildMoto(b) {
  const R = 0.31, WB = 1.48;
  const front = wheel(R, { spokes: 32, rim: M.black, width: 0.065, disc: 0.16 });
  front.position.set(0, R, -WB); b.add(front);
  const rear = wheel(R, { spokes: 32, rim: M.black, width: 0.075, disc: 0.11 });
  rear.position.set(0, R, 0); b.add(rear);

  // upside-down fork: fat black outer tubes up top, gold stanchions below
  const top = V(0, 1.07, -1.14), axle = V(0, R, -WB);
  for (const s of [-0.095, 0.095]) {
    const a = V(s, top.y + 0.03, top.z), c = V(s, axle.y, axle.z);
    const mid = a.clone().lerp(c, 0.5);
    b.add(rod(a, mid, 0.034, M.satin));
    b.add(rod(mid, c, 0.024, M.gold));
  }
  const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.045, 0.13), M.alu);
  clamp.position.set(0, top.y + 0.02, top.z); b.add(clamp);
  const cap = cyl(0.03, 0.03, 0.02, M.black); cap.position.set(0, top.y + 0.05, top.z + 0.03); b.add(cap);
  for (const s of [-1, 1]) {                         // bar risers + clamp
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.05), M.alu);
    r.position.set(s * 0.055, top.y + 0.08, top.z + 0.06); b.add(r);
  }
  const barClamp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 0.06), M.alu);
  barClamp.position.set(0, 1.175, -1.08); b.add(barClamp);

  // tapered motard bar: wide, a little sweep back and up at the ends
  const bar = tube([V(-0.43, 1.17, -1.01), V(-0.28, 1.17, -1.06), V(0, 1.16, -1.08), V(0.28, 1.17, -1.06), V(0.43, 1.17, -1.01)], 0.016, M.black, 40);
  b.add(bar);
  const brace = rod(V(-0.13, 1.215, -1.07), V(0.13, 1.215, -1.07), 0.009, M.black); b.add(brace);
  const grips = [];
  for (const s of [-1, 1]) {
    const g = rod(V(s * 0.31, 1.17, -1.05), V(s * 0.43, 1.17, -1.01), 0.022, M.rubber); b.add(g);
    grips.push(V(s * 0.37, 1.17, -1.03));
    // switch housing with a red button
    const sw = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.045, 0.05), M.black); sw.position.set(s * 0.27, 1.175, -1.06); b.add(sw);
    const btn = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.014), M.ledR); btn.position.set(s * 0.27, 1.2, -1.05); b.add(btn);
    // lever
    b.add(rod(V(s * 0.24, 1.18, -1.08), V(s * 0.42, 1.165, -1.13), 0.007, M.alu));
    // handguard: black loop from the clamp, round the front of the lever, to the bar end
    b.add(tube([V(s * 0.2, 1.165, -1.07), V(s * 0.28, 1.19, -1.17), V(s * 0.4, 1.2, -1.17), V(s * 0.455, 1.18, -1.08), V(s * 0.45, 1.17, -1.01)], 0.012, M.satin, 24));
    // the guard's shell: a thin curved plate in front of the lever
    const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 16, 1, true, -0.9, 1.8), M.black);
    shield.material.side = THREE.DoubleSide;
    shield.position.set(s * 0.33, 1.19, -1.05); b.add(shield);
  }
  // clutch cable hoop like the photo
  b.add(tube([V(-0.05, 1.185, -1.1), V(-0.02, 1.27, -1.06), V(0.08, 1.24, -1.0), V(0.12, 1.19, -1.03)], 0.004, M.white, 16));

  // dash: black housing, small blue-backlit LCD, green and red tell-tales
  const dashG = new THREE.Group(); dashG.position.set(0, 1.245, -1.15); dashG.rotation.x = -0.75; b.add(dashG);
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.11, 0.05), M.black); housing.position.z = -0.02; dashG.add(housing);
  const brow = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.012, 0.06), M.black); brow.position.set(0, 0.058, -0.01); dashG.add(brow);
  const scr = screen(128, 80, drawLcd);
  const lcd = new THREE.Mesh(new THREE.PlaneGeometry(0.085, 0.056), new THREE.MeshBasicMaterial({ map: scr.tex })); lcd.position.set(0.02, 0, 0.006); dashG.add(lcd);
  for (const [m, y] of [[M.ledG, 0.03], [M.ledR, -0.01]]) {
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.016, 0.004), m); led.position.set(-0.05, y, 0.006); dashG.add(led);
  }
  // white headlight mask with the lamp
  const mask = panel([[0, 0], [0.05, 0.2], [0.1, 0.27], [0.14, 0.2], [0.14, 0], [0.07, -0.1]], 0.2, M.white, 1, -0.1);
  mask.rotation.set(0, Math.PI / 2, 0.15); mask.position.set(-0.1, 0.86, -1.2); b.add(mask);
  const lamp = cyl(0.05, 0.05, 0.02, M.lens, 16); lamp.rotation.x = Math.PI / 2; lamp.position.set(0, 0.98, -1.355); b.add(lamp);
  // front fender: low supermoto style
  const fender = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.03, R + 0.03, 0.13, 20, 1, true, -0.5, 1.6), M.white);
  fender.material = M.white; fender.rotation.z = Math.PI / 2; fender.position.copy(front.position); b.add(fender);

  // tank: black centre cover with the fuel cap, red side shrouds flaring forward
  const tank = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), M.black);
  tank.scale.set(0.75, 0.42, 1.45); tank.position.set(0, 0.97, -0.8); b.add(tank);
  const fuel = cyl(0.035, 0.035, 0.015, M.satin, 16); fuel.position.set(0, 1.055, -0.84); b.add(fuel);
  for (const s of [-1, 1]) {
    // the shrouds lean outward like wings, so from the seat you see their red faces
    const wing = new THREE.Group(); wing.position.set(s * 0.13, 0.74, 0); wing.rotation.z = -s * 0.75; b.add(wing);
    const H = -0.74;
    const outline = [[0.4, 0.74], [0.55, 0.92], [0.8, 1.06], [1.0, 1.15], [1.05, 1.11], [0.98, 0.98], [0.86, 0.8], [0.62, 0.66]].map(([f, u]) => [f, u + H]);
    wing.add(panel(outline, 0.016, M.red, s, 0, 0.12));
    // a plain white graphic stripe (no logo)
    wing.add(panel([[0.6, 0.88], [0.92, 1.03], [0.95, 0.99], [0.63, 0.83]].map(([f, u]) => [f, u + H]), 0.004, M.white, s, 0.018, 0.12));
  }
  // long flat seat, frame, engine, pipe
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 1.0), M.black);
  seat.position.set(0, 0.93, -0.18); seat.rotation.x = -0.04; b.add(seat);
  const seatNose = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 0.2), M.black); seatNose.position.set(0, 0.95, -0.66); b.add(seatNose);
  b.add(rod(V(0, 1.02, -1.12), V(0, 0.62, -0.45), 0.035, M.satin));
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.42), M.satin); engine.position.set(0, 0.44, -0.72); b.add(engine);
  b.add(tube([V(0.08, 0.45, -0.95), V(0.18, 0.3, -0.7), V(0.2, 0.45, -0.25), V(0.18, 0.78, 0.1)], 0.025, M.chrome));
  const muffler = cyl(0.055, 0.05, 0.4, M.alu, 14); muffler.rotation.x = -1.1; muffler.position.set(0.17, 0.82, 0.18); b.add(muffler);
  b.add(rod(V(0.11, R, 0), V(0.11, 0.42, -0.55), 0.028, M.alu));
  b.add(rod(V(-0.11, R, 0), V(-0.11, 0.42, -0.55), 0.028, M.alu));
  const tail = panel([[-0.6, 0.86], [-0.15, 0.88], [-0.15, 0.78], [-0.55, 0.82]], 0.13, M.white, 1, -0.065);
  b.add(tail);

  rider(b, { hip: V(0, 0.98, -0.42), knee: V(0.2, 0.9, -0.8), gloveAt: [0.37, 1.17, -1.03] });
  return { front, rear, screen: scr, grips, lampAt: V(0, 0.98, -1.37) };
}

function drawLcd(g, info) {
  const w = 128, h = 80;
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#2a5bff'); gr.addColorStop(1, '#1336c8');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(0,0,40,.18)'; for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
  g.fillStyle = '#e8f0ff'; g.textAlign = 'right'; g.textBaseline = 'alphabetic';
  g.font = 'bold 46px monospace'; g.fillText(String(info.speed), 104, 52);
  g.font = 'bold 12px monospace'; g.fillText(info.unit.toUpperCase(), 124, 30);
  g.textAlign = 'left'; g.font = 'bold 14px monospace'; g.fillText(String(info.gear), 6, 22);
  // rpm bar along the left
  const k = Math.min(1, info.rpm / info.redline);
  for (let i = 0; i < 10; i++) { g.fillStyle = i / 10 < k ? '#e8f0ff' : 'rgba(232,240,255,.2)'; g.fillRect(6, 70 - i * 4.4, 10, 3); }
  g.textAlign = 'right'; g.font = 'bold 11px monospace'; g.fillText(String(Math.round(info.rpm / 100) * 100), 124, 74);
}

// ------------------------------------------------------------------ silver sport bike
function buildSport(b) {
  const R = 0.31, WB = 1.4;
  const front = wheel(R, { cast: 3, rim: M.white, width: 0.06, disc: 0.15 });
  front.position.set(0, R, -WB); b.add(front);
  const rear = wheel(R, { cast: 3, rim: M.white, width: 0.085, disc: 0.1 });
  rear.position.set(0, R, 0); b.add(rear);

  const top = V(0, 0.98, -1.06), axle = V(0, R, -WB);
  for (const s of [-0.1, 0.1]) {
    const a = V(s, top.y + 0.02, top.z), c = V(s, axle.y, axle.z), mid = a.clone().lerp(c, 0.45);
    b.add(rod(a, mid, 0.026, M.gold)); b.add(rod(mid, c, 0.034, M.satin));
  }
  const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.035, 0.12), M.alu); clamp.position.set(0, top.y + 0.02, top.z); b.add(clamp);
  const nut = cyl(0.03, 0.03, 0.025, M.chrome, 10); nut.position.set(0, top.y + 0.045, top.z); b.add(nut);
  const grips = [];
  for (const s of [-1, 1]) {
    // clip-on: clamps the fork tube under the top clamp, angles out, back and down
    const a = V(s * 0.1, 0.94, -1.06), e = V(s * 0.36, 0.91, -0.98);
    b.add(rod(a, e, 0.016, M.black));
    b.add(rod(V(s * 0.25, 0.925, -1.01), e, 0.022, M.rubber));
    grips.push(V(s * 0.3, 0.92, -0.99));
    const bend = cyl(0.023, 0.023, 0.03, M.yellow); bend.rotation.z = Math.PI / 2; bend.position.copy(e); b.add(bend);   // bar-end weights
    const sw = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.045, 0.05), M.black); sw.position.set(s * 0.2, 0.94, -1.03); b.add(sw);
    b.add(rod(V(s * 0.19, 0.95, -1.06), V(s * 0.34, 0.93, -1.1), 0.007, M.alu));
    // reservoir on the right
    if (s > 0) { const res = cyl(0.022, 0.022, 0.05, M.black); res.position.set(0.15, 1.0, -1.04); b.add(res); }
    // mirror on the fairing
    b.add(rod(V(s * 0.26, 1.08, -1.27), V(s * 0.33, 1.12, -1.22), 0.008, M.black));
    const mir = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.065, 0.03), M.black); mir.position.set(s * 0.36, 1.13, -1.21); b.add(mir);
  }
  // upper fairing + screen + cockpit
  const fairing = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.26, 0.34, 24, 1, true, Math.PI * 0.5, Math.PI), M.black);
  fairing.material = M.black; fairing.material.side = THREE.DoubleSide;
  fairing.rotation.x = 0.35; fairing.position.set(0, 0.97, -1.21); fairing.scale.set(1, 1, 0.6); b.add(fairing);
  const screenG = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.26, 0.2, 20, 1, true, Math.PI * 0.55, Math.PI * 0.9), M.glass);
  screenG.rotation.x = 0.7; screenG.position.set(0, 1.18, -1.28); screenG.scale.set(1, 1, 0.55); b.add(screenG);
  const pod = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.08), M.black); pod.position.set(0, 1.04, -1.18); pod.rotation.x = -0.6; b.add(pod);
  const dashG = new THREE.Group(); dashG.position.set(0, 1.07, -1.15); dashG.rotation.x = -0.6; b.add(dashG);
  const scr = screen(192, 96, drawTach);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.11), new THREE.MeshBasicMaterial({ map: scr.tex })); face.position.z = 0.002; dashG.add(face);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.06, 0.04), M.lens); lamp.position.set(0, 0.83, -1.42); lamp.rotation.x = 0.4; b.add(lamp);
  const fender = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.025, R + 0.025, 0.12, 20, 1, true, -0.6, 1.5), M.black);
  fender.rotation.z = Math.PI / 2; fender.position.copy(front.position); b.add(fender);

  // big silver tank with black knee pads, fuel cap
  const tank = new THREE.Mesh(new THREE.SphereGeometry(0.22, 28, 18), M.silver);
  tank.scale.set(1.05, 0.62, 1.45); tank.position.set(0, 0.9, -0.7); b.add(tank);
  const cap = cyl(0.05, 0.05, 0.02, M.black, 18); cap.position.set(0, 1.03, -0.78); cap.rotation.x = 0.15; b.add(cap);
  for (const s of [-1, 1]) {
    const pad = panel([[0.4, 0.78], [0.66, 0.84], [0.7, 0.98], [0.46, 0.93]], 0.01, M.black, s, 0.2, 0.15); b.add(pad);
    // side fairing panels, black lower
    b.add(panel([[0.95, 0.5], [1.32, 0.66], [1.36, 0.95], [1.1, 0.9], [0.95, 0.75]], 0.02, M.black, s, 0.2, 0.08));
    // yellow crash cage / frame sliders
    b.add(tube([V(s * 0.17, 0.62, -0.95), V(s * 0.32, 0.55, -0.88), V(s * 0.33, 0.35, -0.75), V(s * 0.2, 0.3, -0.6)], 0.018, M.yellow, 20));
    b.add(tube([V(s * 0.15, 0.62, -0.1), V(s * 0.3, 0.55, 0.05), V(s * 0.3, 0.42, 0.15), V(s * 0.15, 0.45, 0.2)], 0.018, M.yellow, 20));
  }
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.42), M.black); seat.position.set(0, 0.84, -0.22); b.add(seat);
  b.add(panel([[-0.55, 0.88], [-0.02, 0.86], [0, 0.72], [-0.5, 0.8]], 0.24, M.silver, 1, -0.12));
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.36, 0.45), M.satin); engine.position.set(0, 0.45, -0.7); b.add(engine);
  b.add(rod(V(0, 0.95, -1.05), V(0, 0.65, -0.35), 0.04, M.alu));
  b.add(rod(V(0.12, R, 0), V(0.12, 0.45, -0.55), 0.03, M.alu));
  b.add(tube([V(0.1, 0.3, -0.9), V(0.15, 0.22, -0.5), V(0.2, 0.3, -0.05), V(0.22, 0.38, 0.15)], 0.03, M.chrome));
  const can = cyl(0.06, 0.06, 0.35, M.satin, 14); can.rotation.x = Math.PI / 2 - 0.2; can.position.set(0.22, 0.42, 0.25); b.add(can);

  rider(b, { hip: V(0, 0.9, -0.36), knee: V(0.25, 0.8, -0.72), gloveAt: [0.31, 0.92, -0.99] });
  return { front, rear, screen: scr, grips, lampAt: V(0, 0.83, -1.44) };
}

function drawTach(g, info) {
  const w = 192, h = 96;
  g.fillStyle = '#0b0b0c'; g.fillRect(0, 0, w, h);
  // analog tach on the left
  const cx = 52, cy = 52, r = 40;
  g.fillStyle = '#f4f4f0'; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  const a0 = Math.PI * 0.75, span = Math.PI * 1.5;
  g.strokeStyle = '#d02020'; g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, r - 5, a0 + span * 0.8, a0 + span); g.stroke();
  g.strokeStyle = '#111'; g.lineWidth = 2;
  for (let i = 0; i <= 14; i++) {
    const a = a0 + span * i / 14; g.beginPath();
    g.moveTo(cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3)); g.lineTo(cx + Math.cos(a) * (r - (i % 2 ? 8 : 12)), cy + Math.sin(a) * (r - (i % 2 ? 8 : 12))); g.stroke();
  }
  const k = Math.min(1, info.rpm / 14000), an = a0 + span * k;
  g.strokeStyle = '#ff3b10'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(an) * (r - 6), cy + Math.sin(an) * (r - 6)); g.stroke();
  g.fillStyle = '#111'; g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.fill();
  // LCD on the right
  g.fillStyle = '#9fb59a'; g.fillRect(104, 18, 80, 56);
  g.fillStyle = '#1a2418'; g.textAlign = 'right'; g.font = 'bold 34px monospace'; g.fillText(String(info.speed), 166, 58);
  g.font = 'bold 10px monospace'; g.fillText(info.unit.toUpperCase(), 180, 70);
  g.textAlign = 'left'; g.fillText('G' + info.gear, 108, 30);
  g.fillStyle = '#2bff5a'; g.fillRect(112, 82, 8, 6); g.fillStyle = '#ffae00'; g.fillRect(126, 82, 8, 6);
}

// ------------------------------------------------------------------ black cruiser
function quiltTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#121212'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#2c2c2c'; g.lineWidth = 3;
  for (let i = -128; i < 256; i += 32) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.stroke();
    g.beginPath(); g.moveTo(i, 128); g.lineTo(i + 128, 0); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 3);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function buildCruiser(b) {
  const RF = 0.34, RR = 0.33, WB = 1.63;
  const gloss = mat(0x050506, { roughness: 0.12, metalness: 0.4 });
  const front = wheel(RF, { cast: 5, rim: M.satin, width: 0.06, disc: 0.15 });
  front.position.set(0, RF, -WB); b.add(front);
  const rear = wheel(RR, { cast: 5, rim: M.satin, width: 0.1, disc: 0.13 });
  rear.position.set(0, RR, 0); b.add(rear);

  // raked chrome fork, wide-ish
  const top = V(0, 0.98, -1.17), axle = V(0, RF, -WB);
  for (const s of [-0.12, 0.12]) {
    const a = V(s, top.y + 0.02, top.z), c = V(s, axle.y, axle.z), mid = a.clone().lerp(c, 0.55);
    b.add(rod(a, mid, 0.024, M.chrome)); b.add(rod(mid, c, 0.034, M.satin));
  }
  const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.12), M.satin); clamp.position.set(0, top.y + 0.02, top.z); b.add(clamp);
  // tall black risers and a wide pulled-back bar
  const grips = [];
  for (const s of [-1, 1]) b.add(rod(V(s * 0.07, top.y + 0.03, top.z + 0.02), V(s * 0.08, 1.27, -1.1), 0.02, M.black));
  b.add(tube([V(-0.43, 1.3, -0.9), V(-0.3, 1.29, -1.0), V(-0.1, 1.28, -1.1), V(0.1, 1.28, -1.1), V(0.3, 1.29, -1.0), V(0.43, 1.3, -0.9)], 0.017, M.black, 40));
  const riserClamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.05), M.black); riserClamp.position.set(0, 1.285, -1.1); b.add(riserClamp);
  for (const s of [-1, 1]) {
    b.add(rod(V(s * 0.3, 1.293, -0.995), V(s * 0.44, 1.302, -0.885), 0.023, M.rubber));
    grips.push(V(s * 0.38, 1.3, -0.94));
    const sw = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.06), M.black); sw.position.set(s * 0.25, 1.29, -1.03); sw.rotation.y = s * 0.5; b.add(sw);
    b.add(rod(V(s * 0.22, 1.3, -1.06), V(s * 0.4, 1.29, -0.99), 0.008, M.black));
  }
  // small round speedo on the risers
  const dashG = new THREE.Group(); dashG.position.set(0, 1.33, -1.1); dashG.rotation.x = -0.9; b.add(dashG);
  const bezel = cyl(0.055, 0.055, 0.04, M.black, 24); bezel.rotation.x = Math.PI / 2; bezel.position.z = -0.02; dashG.add(bezel);
  const scr = screen(128, 128, drawRound);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.048, 24), new THREE.MeshBasicMaterial({ map: scr.tex })); face.position.z = 0.001; dashG.add(face);
  // chrome headlight bucket
  const bucket = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), M.chrome);
  bucket.rotation.x = Math.PI / 2; bucket.position.set(0, 0.95, -1.27); b.add(bucket);
  const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.095, 20), M.lens); lamp.position.set(0, 0.95, -1.375); lamp.rotation.y = Math.PI; b.add(lamp);
  const fender = new THREE.Mesh(new THREE.CylinderGeometry(RF + 0.03, RF + 0.03, 0.14, 20, 1, true, -0.4, 1.4), gloss);
  fender.material.side = THREE.DoubleSide; fender.rotation.z = Math.PI / 2; fender.position.copy(front.position); b.add(fender);

  // fat gloss-black tank, chrome cap off to the right
  const tank = new THREE.Mesh(new THREE.SphereGeometry(0.2, 28, 18), gloss);
  tank.scale.set(1.05, 0.62, 1.55); tank.position.set(0, 0.88, -0.8); b.add(tank);
  const cap = cyl(0.032, 0.032, 0.014, M.chrome, 20); cap.position.set(0.075, 1.0, -0.86); cap.rotation.z = -0.25; b.add(cap);
  // diamond-stitched solo seat
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, 0.5), new THREE.MeshStandardMaterial({ map: quiltTex(), roughness: 0.7 }));
  seat.position.set(0, 0.72, -0.25); b.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.08), M.black); back.position.set(0, 0.78, 0.0); b.add(back);
  // rear fender
  const rf = new THREE.Mesh(new THREE.CylinderGeometry(RR + 0.04, RR + 0.04, 0.24, 20, 1, true, 1.2, 1.6), gloss);
  rf.material.side = THREE.DoubleSide; rf.rotation.z = Math.PI / 2; rf.position.set(0, RR, 0); b.add(rf);

  // V-twin: two finned cylinders in a V, chrome covers, round air cleaner on the right
  for (const [z, tilt] of [[-0.88, 0.4], [-0.55, -0.4]]) {
    const cylG = new THREE.Group(); cylG.position.set(0, 0.48, z); cylG.rotation.x = tilt; b.add(cylG);
    for (let i = 0; i < 6; i++) { const fin = cyl(0.13, 0.13, 0.012, M.satin, 18); fin.position.y = 0.05 + i * 0.035; cylG.add(fin); }
    const head = cyl(0.12, 0.13, 0.08, M.chrome, 18); head.position.y = 0.3; cylG.add(head);
  }
  const crank = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.22, 0.45), M.satin); crank.position.set(0, 0.36, -0.7); b.add(crank);
  const primary = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 24), M.chrome);
  primary.rotation.z = Math.PI / 2; primary.position.set(-0.2, 0.36, -0.5); b.add(primary);
  const air = cyl(0.12, 0.12, 0.06, M.chrome, 28); air.rotation.z = Math.PI / 2; air.position.set(0.2, 0.62, -0.72); b.add(air);
  b.add(rod(V(0, 0.92, -1.15), V(0, 0.6, -0.4), 0.04, M.black));
  // swingarm and the exposed rear shocks
  for (const s of [-1, 1]) {
    b.add(rod(V(s * 0.14, RR, 0), V(s * 0.14, 0.4, -0.6), 0.03, M.black));
    b.add(rod(V(s * 0.15, RR + 0.04, -0.02), V(s * 0.16, 0.78, -0.12), 0.035, M.satin));
  }
  // staggered duals on the right
  for (const [y, len] of [[0.36, 0.9], [0.27, 1.0]]) {
    b.add(tube([V(0.12, 0.55, -0.95), V(0.2, 0.32, -0.8), V(0.22, y, -0.4), V(0.23, y + 0.03, 0.2 + (len - 0.9))], 0.03, M.chrome, 24));
  }
  // forward controls: pegs out front
  for (const s of [-1, 1]) b.add(rod(V(s * 0.2, 0.38, -0.95), V(s * 0.34, 0.38, -0.95), 0.015, M.chrome));

  rider(b, { hip: V(0, 0.8, -0.3), knee: V(0.27, 0.78, -0.82), gloveAt: [0.38, 1.3, -0.94] });
  return { front, rear, screen: scr, grips, lampAt: V(0, 0.95, -1.39) };
}

function drawRound(g, info) {
  const c = 64;
  g.fillStyle = '#0c0c0c'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#f0ede4'; g.beginPath(); g.arc(c, c, 60, 0, Math.PI * 2); g.fill();
  const a0 = Math.PI * 0.8, span = Math.PI * 1.4, max = info.unit === 'mph' ? 120 : 200;
  g.strokeStyle = '#111'; g.fillStyle = '#111'; g.font = 'bold 11px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i <= 12; i++) {
    const a = a0 + span * i / 12, r1 = 56, r2 = i % 2 ? 50 : 46;
    g.lineWidth = i % 2 ? 1.5 : 2.5;
    g.beginPath(); g.moveTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1); g.lineTo(c + Math.cos(a) * r2, c + Math.sin(a) * r2); g.stroke();
    if (!(i % 2)) g.fillText(String(max * i / 12), c + Math.cos(a) * 36, c + Math.sin(a) * 36);
  }
  g.fillStyle = '#9fb59a'; g.fillRect(44, 82, 40, 16);
  g.fillStyle = '#1a2418'; g.font = 'bold 11px monospace'; g.fillText(info.gear + ' ' + info.unit, c, 91);
  const an = a0 + span * Math.min(1, info.speed / max);
  g.strokeStyle = '#e8301a'; g.lineWidth = 3; g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(an) * 52, c + Math.sin(an) * 52); g.stroke();
  g.fillStyle = '#222'; g.beginPath(); g.arc(c, c, 6, 0, Math.PI * 2); g.fill();
}

// ------------------------------------------------------------------ specs
export const BIKES = {
  moto: {
    id: 'moto', name: 'Supermoto', blurb: 'Light single with wide bars. Pops up easily, twitchy on one wheel.',
    wheelbase: 1.48, wheelR: 0.31, build: buildMoto,
    hip: V(0, 0.98, -0.42), torso: V(0, 0.62, -0.14), look: -0.22,
    gears: [12, 19, 26, 33, 40, 48], redline: 9500, pulses: 0.5, tone: 0.9,
    phys: { balance: 72, gravity: 3.1, maxAccel: 9.8, topSpeed: 50, rollTip: 2.8, drive: 0.56 },
  },
  sport: {
    id: 'sport', name: 'Sport 600', blurb: 'Inline four, long and planted. Harder to lift, steadier once it is up.',
    wheelbase: 1.40, wheelR: 0.31, build: buildSport,
    hip: V(0, 0.9, -0.24), torso: V(0, 0.56, -0.2), look: -0.3,
    gears: [17, 25, 33, 41, 50, 70], redline: 13500, pulses: 2, tone: 1.4,
    phys: { balance: 76, gravity: 2.7, maxAccel: 8.6, topSpeed: 72, rollTip: 2.2, drive: 0.5 },
  },
  cruiser: {
    id: 'cruiser', name: 'Cruiser', blurb: 'Heavy V-twin, long and low. Takes real effort to lift, slow and stable once it is up.',
    wheelbase: 1.63, wheelR: 0.33, build: buildCruiser,
    hip: V(0, 0.8, -0.3), torso: V(0, 0.64, -0.06), look: -0.2,
    gears: [14, 22, 30, 40, 54], redline: 5800, pulses: 1, tone: 0.65,
    phys: { balance: 68, gravity: 2.5, maxAccel: 8.2, topSpeed: 54, rollTip: 1.9, drive: 0.46, brakeDecel: 7 },
  },
};
