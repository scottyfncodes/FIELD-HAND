/** The working iron: drilling rig, pumpjack, tank battery, trucks. Each animates in place. */
import * as THREE from "three";
import { Baker, FLAT, FLAT_METAL, clamp01, easeInOut } from "./kit";
import { PALETTE } from "./coords";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
/** Scratch vectors for per-frame animation, so a field of pumpjacks makes no garbage. */
const S = { tail: new THREE.Vector3(), pin: new THREE.Vector3(), d: new THREE.Vector3(), head: new THREE.Vector3() };

// ── Drilling rig

export class Rig {
  readonly group = new THREE.Group();
  private mast = new THREE.Group();
  private block: THREE.Mesh;
  private kelly: THREE.Mesh;
  private drum: THREE.Mesh;
  private lines: THREE.LineSegments;
  private crownY: number;
  private floorY = 0.62;
  private raise = 0;
  private blockFrac = 1;
  private shake = 0;

  constructor() {
    const fy = this.floorY;
    // Substructure, floor, drawworks, doghouse, pits, engines, pipe racks: one static mesh.
    const b = new Baker();
    for (const sx of [-0.62, 0.62]) b.box(PALETTE.oxblood, 0.22, fy, 1.7, sx, fy / 2, 0);
    for (let z = -0.7; z <= 0.71; z += 0.35) for (const sx of [-0.62, 0.62]) b.strut(PALETTE.oxblood, 0.02, V(sx - 0.1, 0.05, z), V(sx + 0.1, fy - 0.05, z + 0.3), 3);
    b.box(0x5d5650, 1.5, 0.06, 1.75, 0, fy + 0.03, 0);
    b.box(0x3a3836, 0.34, 0.04, 0.34, 0, fy + 0.08, 0);
    b.box(PALETTE.darkSteel, 0.55, 0.32, 0.4, -0.32, fy + 0.22, 0.6);
    // Doghouse.
    b.box(PALETTE.cream, 1.1, 0.48, 0.52, 1.35, 0.42, 0.55);
    b.box(PALETTE.oxblood, 1.11, 0.08, 0.53, 1.35, 0.5, 0.55);
    b.box(0x4f5a62, 0.18, 0.14, 0.01, 1.15, 0.48, 0.82);
    b.box(0x4f5a62, 0.18, 0.14, 0.01, 1.55, 0.48, 0.82);
    // Mud pits and pumps.
    b.box(PALETTE.olive, 0.5, 0.42, 1.7, -1.35, 0.21, 0.1);
    b.box(PALETTE.olive, 0.5, 0.42, 1.2, -1.95, 0.21, 0.35);
    b.box(0x8b2f26, 0.55, 0.3, 0.42, -1.7, 0.15, -1.1);
    b.cyl(0x2c2a28, 0.06, 0.32, -1.7, 0.45, -1.1, 6);
    // Engines.
    for (const z of [-0.85, -1.25]) b.box(0xc7a24a, 0.9, 0.34, 0.32, 0.6, 0.17, z);
    b.cyl(0x2c2a28, 0.04, 0.4, 0.98, 0.5, -0.85, 5);
    b.cyl(0x2c2a28, 0.04, 0.4, 0.98, 0.5, -1.25, 5);
    // Catwalk and pipe racks out front of the V-door.
    b.box(0x6e6862, 0.36, 0.3, 2.2, 0, 0.15, -2.0);
    for (const x of [-0.85, 0.85]) for (const z of [-1.4, -2.6]) b.box(0x5d5650, 0.08, 0.28, 0.08, x, 0.14, z);
    for (let i = 0; i < 9; i++) {
      const x = (i < 5 ? -0.55 - i * 0.07 : 0.55 + (i - 5) * 0.07);
      b.cyl(i % 2 ? 0x7b7d7e : 0x6c6e70, 0.03, 2.4, x, 0.31, -2.0, 6, Math.PI / 2);
    }
    // Water tank and light plant.
    b.cyl(0xd8cfbb, 0.28, 1.2, -1.9, 0.3, -1.9, 10, 0, 0, Math.PI / 2);
    b.box(0xc7a24a, 0.3, 0.22, 0.24, 1.7, 0.11, -1.3);
    b.cyl(0x55524c, 0.015, 1.1, 1.7, 0.66, -1.3, 4);
    this.group.add(b.mesh());

    // Mast: hinged at the drill floor's back edge, raised like the real thing by the drawworks.
    const H = 4.7;
    this.crownY = H;
    const mb = new Baker();
    const legs = [[-0.42, 0.32], [0.42, 0.32], [0.42, -0.32], [-0.42, -0.32]] as const;
    const topW = 0.13;
    for (const [lx, lz] of legs) mb.strut(PALETTE.cream, 0.035, V(lx, 0, lz), V(Math.sign(lx) * topW, H, Math.sign(lz) * topW), 4);
    const w = (yy: number, base: number) => base + (topW - base) * (yy / H);
    for (let lv = 0, k = 0; lv < H - 0.3; lv += 0.42, k++) {
      const y0 = lv, y1 = lv + 0.42;
      const x0 = w(y0, 0.42), x1 = w(y1, 0.42), z0 = w(y0, 0.32), z1 = w(y1, 0.32);
      // Back and sides; the front (V-door, -z) is open low down.
      mb.strut(PALETTE.cream, 0.014, V(-x0, y0, z0), V(x1, y1, z1), 3);
      mb.strut(PALETTE.cream, 0.014, V(-x1, y1, z1), V(x1, y1, z1), 3);
      for (const s of [-1, 1]) {
        mb.strut(PALETTE.cream, 0.014, V(s * x0, y0, k % 2 ? -z0 : z0), V(s * x1, y1, k % 2 ? z1 : -z1), 3);
        mb.strut(PALETTE.cream, 0.014, V(s * x1, y1, -z1), V(s * x1, y1, z1), 3);
      }
      if (y0 > 1.4) {
        mb.strut(PALETTE.cream, 0.014, V(-x0, y0, -z0), V(x1, y1, -z1), 3);
        mb.strut(PALETTE.cream, 0.014, V(-x1, y1, -z1), V(x1, y1, -z1), 3);
      }
    }
    mb.box(PALETTE.oxblood, 0.42, 0.22, 0.36, 0, H + 0.08, 0);
    mb.box(0xc7a24a, 0.5, 0.04, 0.44, 0, H - 0.04, 0);
    mb.box(PALETTE.cream, 0.4, 0.03, 0.3, 0, H * 0.62, 0.18);
    mb.box(0xd8504a, 0.06, 0.06, 0.06, 0, H + 0.23, 0);
    const mastMesh = mb.mesh(FLAT);
    // Move the hinge to the floor's back edge (+z), so the mast lies down behind the rig.
    mastMesh.position.z = -0.32;
    this.mast.add(mastMesh);
    this.mast.position.set(0, fy, 0.32);
    this.group.add(this.mast);

    // Traveling block, kelly, drum.
    const bb = new Baker();
    bb.box(0xd9a62e, 0.2, 0.32, 0.12, 0, 0, 0);
    bb.cyl(0x3c3d3e, 0.02, 0.16, 0, -0.24, 0, 5);
    this.block = bb.mesh(FLAT_METAL);
    this.group.add(this.block);
    const kb = new Baker();
    kb.cyl(0x55585a, 0.04, 1.0, 0, -0.5, 0, 6);
    this.kelly = kb.mesh(FLAT_METAL);
    this.group.add(this.kelly);
    const db = new Baker();
    db.cyl(0x2c2a28, 0.11, 0.42, 0, 0, 0, 8, 0, 0, Math.PI / 2);
    db.box(0xd9a62e, 0.04, 0.04, 0.24, 0.12, 0, 0);
    this.drum = db.mesh(FLAT_METAL);
    this.drum.position.set(-0.32, fy + 0.3, 0.6);
    this.group.add(this.drum);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    this.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x2a2826 }));
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
    this.setRaise(0);
  }

  /** 0 = mast lying back on its headache rack, 1 = standing. */
  setRaise(t: number): void {
    this.raise = clamp01(t);
    this.mast.rotation.x = (1 - easeInOut(this.raise)) * (Math.PI / 2 - 0.08);
    const up = this.raise > 0.995;
    this.block.visible = this.kelly.visible = this.lines.visible = up;
  }

  /** Where the traveling block hangs, 1 at the crown, 0 at the floor (a stand drilled down). */
  setBlock(frac: number): void {
    this.blockFrac = clamp01(frac);
  }

  update(dt: number, rotary: number, shake: number): void {
    this.shake += (shake - this.shake) * Math.min(1, dt * 6);
    if (this.raise < 0.995) return;
    const fy = this.floorY;
    const y = fy + 1.25 + this.blockFrac * (this.crownY - 1.6);
    const jit = this.shake * 0.02 * Math.sin(performance.now() * 0.09);
    this.block.position.set(jit, y, 0);
    this.kelly.position.set(jit, y - 0.28, 0);
    this.kelly.scale.y = Math.max(0.2, Math.min(1, (y - 0.28 - fy - 0.08) / 1.0));
    this.kelly.rotation.y += rotary * dt * 9;
    this.drum.rotation.x += dt * (rotary > 0 ? 1.5 : 0.2);
    const p = this.lines.geometry.getAttribute("position") as THREE.BufferAttribute;
    const top = fy + this.crownY;
    p.setXYZ(0, -0.05, top, 0);
    p.setXYZ(1, -0.05 + jit, y + 0.16, 0);
    p.setXYZ(2, 0.05, top, 0);
    p.setXYZ(3, 0.05 + jit, y + 0.16, 0);
    p.setXYZ(4, -0.1, top, 0.05);
    p.setXYZ(5, -0.32, fy + 0.4, 0.6);
    p.needsUpdate = true;
  }
}

// ── Pumpjack

export class Pumpjack {
  readonly group = new THREE.Group();
  private beam = new THREE.Group();
  private crank = new THREE.Group();
  private pitman: THREE.Mesh[] = [];
  private rod: THREE.Mesh;
  private angle: number;
  private speed: number;
  private pivotY = 0.92;

  constructor(phase = 0, speed = 1) {
    this.angle = phase;
    this.speed = speed;
    const b = new Baker();
    b.box(0x6c6c68, 2.3, 0.08, 0.5, -0.2, 0.04, 0);
    b.box(0x5b5b58, 0.42, 0.34, 0.36, -0.95, 0.25, 0);
    for (const s of [-1, 1]) {
      b.strut(0x7a7c7a, 0.03, V(-0.25, 0.08, s * 0.22), V(0, this.pivotY, s * 0.04));
      b.strut(0x7a7c7a, 0.03, V(0.3, 0.08, s * 0.22), V(0, this.pivotY, s * 0.04));
    }
    b.box(0x3c3d3e, 0.12, 0.16, 0.16, 1.18, 0.12, 0);
    b.cyl(0x3c3d3e, 0.07, 0.2, 1.18, 0.3, 0, 6);
    b.box(0x8a5d2e, 0.3, 0.3, 0.2, 0.6, 0.15, 0.45);
    this.group.add(b.mesh());

    const bb = new Baker();
    bb.box(0x3f4447, 1.95, 0.1, 0.1, 0.2, 0.05, 0);
    // Horse head: a curved face approximated by three plates.
    bb.box(PALETTE.oxblood, 0.14, 0.42, 0.16, 1.18, -0.02, 0);
    bb.box(PALETTE.oxblood, 0.1, 0.3, 0.16, 1.27, -0.08, 0, 0, 0, 0.25);
    bb.box(PALETTE.oxblood, 0.12, 0.24, 0.16, 1.06, 0.06, 0, 0, 0, -0.3);
    bb.box(0x3f4447, 0.2, 0.08, 0.36, -0.72, 0.03, 0);
    const beamMesh = bb.mesh(FLAT_METAL);
    this.beam.add(beamMesh);
    this.beam.position.set(0, this.pivotY + 0.06, 0);
    this.group.add(this.beam);

    const cb = new Baker();
    for (const s of [-1, 1]) {
      cb.box(0x2f3133, 0.5, 0.06, 0.04, 0.16, 0, s * 0.21);
      cb.box(0x2f3133, 0.28, 0.24, 0.06, 0.32, 0, s * 0.22);
    }
    cb.cyl(0x2f3133, 0.04, 0.48, 0, 0, 0, 6, Math.PI / 2);
    this.crank.add(cb.mesh(FLAT_METAL));
    this.crank.position.set(-0.95, 0.42, 0);
    this.group.add(this.crank);

    const pg = new THREE.CylinderGeometry(0.018, 0.018, 1, 4);
    pg.translate(0, 0.5, 0);
    const pm = new THREE.MeshStandardMaterial({ color: 0x2f3133, flatShading: true, roughness: 0.6 });
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(pg, pm);
      m.position.z = s * 0.24;
      m.castShadow = true;
      this.pitman.push(m);
      this.group.add(m);
    }
    const rg = new THREE.CylinderGeometry(0.012, 0.012, 1, 4);
    rg.translate(0, -0.5, 0);
    this.rod = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ color: 0xb9bcbc, metalness: 0.7, roughness: 0.3 }));
    this.group.add(this.rod);
    this.update(0);
  }

  update(dt: number): void {
    this.angle += dt * 1.25 * this.speed;
    this.crank.rotation.z = -this.angle;
    const tilt = 0.24 * Math.sin(this.angle);
    this.beam.rotation.z = tilt;
    // The beam's tail and the crank pin, joined by the pitman arms.
    const tail = S.tail.set(-0.72, -0.02, 0).applyAxisAngle(Z_AXIS, tilt).add(this.beam.position);
    const pin = S.pin.set(Math.cos(-this.angle) * 0.36, Math.sin(-this.angle) * 0.36, 0).add(this.crank.position);
    const d = S.d.copy(tail).sub(pin);
    for (const m of this.pitman) {
      m.position.x = pin.x;
      m.position.y = pin.y;
      m.scale.y = d.length();
      m.rotation.z = Math.atan2(-d.x, d.y);
    }
    const head = S.head.set(1.3, -0.2, 0).applyAxisAngle(Z_AXIS, tilt).add(this.beam.position);
    this.rod.position.set(1.18 + 0.12, head.y, 0);
    this.rod.scale.y = Math.max(0.1, head.y - 0.35);
  }
}

// ── Tank battery

export class Battery {
  readonly group = new THREE.Group();
  private flame: THREE.Mesh;
  private t = 0;

  constructor(label: THREE.Texture | null) {
    const b = new Baker();
    // Firewall berm.
    b.box(0xb89a70, 4.2, 0.14, 0.18, 0, 0.07, -1.05);
    b.box(0xb89a70, 4.2, 0.14, 0.18, 0, 0.07, 1.05);
    b.box(0xb89a70, 0.18, 0.14, 2.1, -2.1, 0.07, 0);
    b.box(0xb89a70, 0.18, 0.14, 2.1, 2.1, 0.07, 0);
    for (let i = 0; i < 3; i++) {
      const x = -1.2 + i * 1.0;
      b.cyl(PALETTE.olive, 0.44, 1.15, x, 0.58, -0.2, 14);
      b.cyl(0x4b513b, 0.46, 0.04, x, 1.16, -0.2, 14);
      b.cyl(PALETTE.cream, 0.445, 0.1, x, 0.95, -0.2, 14);
    }
    b.box(0x7c7f80, 2.4, 0.03, 0.2, -0.2, 1.2, 0.28);
    for (const x of [-1.4, 1.0]) b.box(0x7c7f80, 0.03, 1.2, 0.03, x, 0.6, 0.38);
    // Heater-treater and separator.
    b.cyl(0x9fa3a3, 0.18, 1.25, 1.55, 0.62, 0.5, 10);
    b.cyl(0x9fa3a3, 0.13, 0.7, 1.55, 0.4, -0.45, 8, 0, 0, Math.PI / 2);
    for (let i = 0; i < 3; i++) b.cyl(0x3c3d3e, 0.03, 0.9, -1.2 + i, 0.15, 0.45, 5, Math.PI / 2);
    // Flare stack.
    b.cyl(0x8d9091, 0.04, 2.0, 2.6, 1.0, 0.9, 6);
    b.cyl(0x5c5f60, 0.08, 0.08, 2.6, 2.0, 0.9, 6);
    this.group.add(b.mesh());
    if (label) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.3), new THREE.MeshStandardMaterial({ map: label, transparent: true, roughness: 0.8 }));
      m.position.set(-0.2, 0.62, 0.36);
      this.group.add(m);
    }
    const fg = new THREE.ConeGeometry(0.09, 0.36, 6);
    fg.translate(0, 0.18, 0);
    this.flame = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85 }));
    this.flame.position.set(2.6, 2.04, 0.9);
    this.group.add(this.flame);
  }

  update(dt: number): void {
    this.t += dt;
    const f = 0.8 + 0.25 * Math.sin(this.t * 13) + 0.15 * Math.sin(this.t * 29);
    this.flame.scale.set(1, f, 1);
    this.flame.rotation.z = Math.sin(this.t * 2) * 0.12;
  }
}

// ── Trucks

export type TruckKind = "pickup" | "tanker" | "flatbed" | "vibe";

export function truckMesh(kind: TruckKind): THREE.Group {
  const g = new THREE.Group();
  const b = new Baker();
  const wheel = (x: number, z: number) => b.cyl(0x232221, 0.09, 0.07, x, 0.09, z, 8, Math.PI / 2);
  if (kind === "pickup") {
    b.box(0xefe9dc, 0.62, 0.14, 0.3, 0, 0.19, 0);
    b.box(0xefe9dc, 0.26, 0.15, 0.28, 0.08, 0.33, 0);
    b.box(0x51646e, 0.02, 0.1, 0.24, 0.215, 0.33, 0);
    b.box(PALETTE.oxblood, 0.62, 0.03, 0.305, 0, 0.2, 0);
    for (const x of [-0.2, 0.2]) for (const z of [-0.15, 0.15]) wheel(x, z);
  } else {
    b.box(kind === "tanker" ? PALETTE.oxblood : 0xefe9dc, 0.3, 0.3, 0.32, 0.55, 0.28, 0);
    b.box(0x51646e, 0.02, 0.12, 0.26, 0.705, 0.34, 0);
    b.box(0x2f2d2b, 1.3, 0.06, 0.24, -0.1, 0.16, 0);
    if (kind === "tanker") b.cyl(0xc9cccc, 0.17, 0.95, -0.25, 0.36, 0, 10, 0, 0, Math.PI / 2);
    if (kind === "flatbed") {
      b.box(0x5d5650, 1.0, 0.04, 0.34, -0.2, 0.21, 0);
      b.box(PALETTE.oxblood, 0.5, 0.22, 0.3, -0.35, 0.34, 0);
    }
    if (kind === "vibe") {
      b.box(0xd9a62e, 0.7, 0.18, 0.32, -0.15, 0.3, 0);
      b.box(0x3c3d3e, 0.3, 0.08, 0.3, -0.15, 0.12, 0);
    }
    for (const x of [-0.55, -0.3, 0.55]) for (const z of [-0.16, 0.16]) wheel(x, z);
  }
  const m = b.mesh(FLAT_METAL);
  g.add(m);
  return g;
}

export { FLAT };
