/** The working iron: drilling rig, pumpjack, tank battery, trucks. Each animates in place. */
import * as THREE from "three";
import { Baker, FLAT, FLAT_METAL, GLASS, clamp01, easeInOut, glows } from "./kit";
import { Flame } from "./fire";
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
  private guys: THREE.LineSegments;
  private crownY: number;
  private floorY = 0.62;
  private raise = 0;
  private blockFrac = 1;
  private shake = 0;

  constructor() {
    const fy = this.floorY;
    // Substructure, floor, drawworks, doghouse, pits, engines, pipe racks: one static mesh.
    const b = new Baker();
    const RAIL = 0xe0b03a, DECK = 0x6a625a, PIT = 0x59704f;
    // Boxed-in substructure: legs, girts and cross-bracing you can see through.
    for (const sx of [-0.66, 0.66]) {
      for (const z of [-0.8, 0, 0.8]) b.box(PALETTE.oxblood, 0.11, fy, 0.11, sx, fy / 2, z);
      b.box(PALETTE.oxblood, 0.14, 0.09, 1.8, sx, 0.05, 0);
      b.box(PALETTE.oxblood, 0.14, 0.11, 1.8, sx, fy - 0.05, 0);
      for (const z of [-0.8, 0]) {
        b.strut(0x8f3a30, 0.022, V(sx, 0.08, z), V(sx, fy - 0.08, z + 0.8), 4);
        b.strut(0x8f3a30, 0.022, V(sx, fy - 0.08, z), V(sx, 0.08, z + 0.8), 4);
      }
    }
    // Blowout preventer stack under the floor.
    b.cyl(0xc23a2c, 0.12, 0.3, 0, 0.2, 0, 10).cyl(0xc23a2c, 0.16, 0.07, 0, 0.38, 0, 10).box(0xc23a2c, 0.52, 0.1, 0.12, 0, 0.26, 0).cyl(0x7d8183, 0.05, 0.6, 0, 0.3, 0, 8);
    b.box(DECK, 1.62, 0.06, 1.9, 0, fy + 0.03, 0);
    b.cyl(0x3a3836, 0.19, 0.05, 0, fy + 0.085, 0, 12);
    // Drawworks under its guard.
    b.box(0x9c3a2f, 0.62, 0.2, 0.42, -0.32, fy + 0.16, 0.62);
    b.box(PALETTE.darkSteel, 0.66, 0.06, 0.46, -0.32, fy + 0.28, 0.62);
    // Rails round the floor, open at the V-door; stairs down the off side.
    b.rail(RAIL, V(0.8, fy + 0.06, -0.93), V(0.8, fy + 0.06, 0.93), 0.17, 6).rail(RAIL, V(-0.8, fy + 0.06, -0.93), V(-0.8, fy + 0.06, 0.93), 0.17, 6);
    b.rail(RAIL, V(0.3, fy + 0.06, -0.93), V(0.8, fy + 0.06, -0.93), 0.17, 3).rail(RAIL, V(-0.8, fy + 0.06, -0.93), V(-0.3, fy + 0.06, -0.93), 0.17, 3);
    for (let i = 0; i < 7; i++) b.box(DECK, 0.09, 0.02, 0.26, 0.86 + i * 0.085, fy - 0.02 - i * 0.09, -0.6);
    b.rail(RAIL, V(0.84, fy + 0.02, -0.47), V(1.42, 0.02, -0.47), 0.17, 3);
    // Doghouse: company cream with an oxblood band, tin roof, on its own stilts at floor height.
    b.box(PALETTE.cream, 1.1, 0.46, 0.56, 1.42, fy + 0.27, 0.55);
    b.box(PALETTE.oxblood, 1.11, 0.09, 0.57, 1.42, fy + 0.1, 0.55);
    b.box(0x8d9294, 1.22, 0.035, 0.68, 1.42, fy + 0.52, 0.55, 0.05);
    for (const x of [0.95, 1.9]) for (const z of [0.33, 0.77]) b.box(0x5d5650, 0.05, fy, 0.05, x, fy / 2, z);
    b.box(0x7d2f27, 0.17, 0.32, 0.01, 1.42, fy + 0.2, 0.835);
    // Mud pits with their walkway, shaker and pumps.
    for (const [x, z, l] of [[-1.42, 0.2, 1.9], [-2.05, 0.4, 1.5]] as const) {
      b.box(PIT, 0.52, 0.4, l, x, 0.24, z);
      b.box(0x6b4a30, 0.44, 0.02, l - 0.08, x, 0.442, z);
      for (let k = 0; k < 5; k++) b.box(0x46593f, 0.55, 0.34, 0.025, x, 0.22, z - l / 2 + 0.1 + (k * (l - 0.2)) / 4);
    }
    b.box(DECK, 0.14, 0.03, 1.9, -1.735, 0.48, 0.3).rail(RAIL, V(-1.67, 0.49, -0.6), V(-1.67, 0.49, 1.2), 0.15, 5);
    b.box(0xc7a24a, 0.36, 0.16, 0.4, -1.42, 0.55, 0.9, 0.12);
    for (const x of [-1.42, -2.1]) {
      b.box(0x9c3a2f, 0.32, 0.2, 0.62, x, 0.14, -1.25).cyl(0x9c3a2f, 0.1, 0.34, x, 0.28, -1.02, 8, 0, 0, Math.PI / 2);
      b.cyl(0x2c2a28, 0.055, 0.2, x, 0.32, -1.42, 8).box(0x44484a, 0.36, 0.05, 0.72, x, 0.03, -1.25);
    }
    b.strut(0x3a3c3d, 0.022, V(-1.42, 0.3, -0.98), V(-0.7, 0.5, -0.4), 5).strut(0x3a3c3d, 0.022, V(-0.7, 0.5, -0.4), V(-0.52, fy + 0.9, -0.3), 5);
    // Engines on skids, with stacks.
    for (const z of [-0.95, -1.42]) {
      b.box(0x44484a, 1.0, 0.06, 0.36, 1.5, 0.05, z).box(0xd9a62e, 0.72, 0.26, 0.26, 1.42, 0.22, z).box(0x2f3133, 0.05, 0.3, 0.32, 1.83, 0.24, z).box(0xb78722, 0.5, 0.07, 0.16, 1.42, 0.38, z);
      b.cyl(0x2c2a28, 0.03, 0.42, 1.24, 0.58, z, 6);
    }
    // V-door slide, catwalk and pipe racks.
    b.box(0x8b8379, 0.34, 0.04, 1.0, 0, 0.47, -1.32, -0.42);
    b.box(0x7a7168, 0.4, 0.26, 2.2, 0, 0.13, -2.75);
    for (const x of [-0.95, 0.95]) for (const z of [-1.9, -2.75, -3.6]) b.box(0x5d5650, 0.72, 0.05, 0.07, x, 0.22, z).box(0x5d5650, 0.07, 0.2, 0.07, x - 0.28, 0.1, z).box(0x5d5650, 0.07, 0.2, 0.07, x + 0.28, 0.1, z);
    for (let i = 0; i < 16; i++) {
      const row = i % 8, x = (i < 8 ? -1 : 1) * (0.66 + row * 0.078);
      b.cyl(row % 3 === 0 ? 0x9a6a48 : row % 2 ? 0x8a8d8e : 0x74777a, 0.033, 2.3, x, 0.28, -2.75, 6, Math.PI / 2);
    }
    // Water tank, light plant, fuel tank, and the toolpusher's trailer.
    b.cyl(0xd8cfbb, 0.27, 1.1, -2.1, 0.36, -2.3, 12, Math.PI / 2).box(0x5d5650, 0.4, 0.12, 0.9, -2.1, 0.06, -2.3);
    b.box(PALETTE.cream, 0.62, 0.42, 1.5, 2.45, 0.31, 0.5).box(PALETTE.oxblood, 0.63, 0.07, 1.51, 2.45, 0.2, 0.5).box(0x8d9294, 0.7, 0.03, 1.58, 2.45, 0.535, 0.5);
    b.box(0x8d9294, 0.2, 0.1, 0.24, 2.45, 0.6, 0.2);
    this.group.add(b.mesh());
    const gl = new Baker();
    gl.box(0xffffff, 0.2, 0.15, 0.01, 1.12, fy + 0.31, 0.836).box(0xffffff, 0.2, 0.15, 0.01, 1.74, fy + 0.31, 0.836).box(0xffffff, 0.01, 0.17, 0.3, 0.865, fy + 0.31, 0.55);
    for (const z of [0.05, 0.5, 0.95]) gl.box(0xffffff, 0.01, 0.13, 0.22, 2.13, 0.36, z);
    this.group.add(gl.mesh(GLASS, false, 0));
    this.group.add(glows([
      [1.12, fy + 0.36, 0.95, 0.7, 0xffb860], [2.0, 0.4, 0.5, 0.8, 0xffb860], [-0.78, fy + 0.42, -0.9, 0.95, 0xffdca0], [0.78, fy + 0.42, -0.9, 0.95, 0xffdca0],
      [0.78, fy + 0.42, 0.9, 0.95, 0xffdca0], [-1.73, 0.75, 1.2, 0.8, 0xffdca0], [-1.73, 0.75, -0.6, 0.8, 0xffdca0], [0, 0.55, -3.8, 0.8, 0xffdca0],
    ]));

    // Mast: hinged at the drill floor's back edge, raised like the real thing by the drawworks.
    const H = 4.7;
    this.crownY = H;
    const mb = new Baker();
    const legs = [[-0.42, 0.32], [0.42, 0.32], [0.42, -0.32], [-0.42, -0.32]] as const;
    const topW = 0.13;
    for (const [lx, lz] of legs) mb.strut(0xf0e8d6, 0.04, V(lx, 0, lz), V(Math.sign(lx) * topW, H, Math.sign(lz) * topW), 4);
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
    // Crown block and its rail, the derrickman's monkey board, and stands of pipe racked behind him.
    mb.box(PALETTE.oxblood, 0.42, 0.2, 0.36, 0, H + 0.08, 0).cyl(0x3c3d3e, 0.1, 0.3, 0, H + 0.2, 0, 10, 0, 0, Math.PI / 2);
    mb.box(0xc7a24a, 0.52, 0.04, 0.46, 0, H - 0.04, 0);
    for (const s of [-1, 1]) mb.rail(0xe0b03a, V(s * 0.26, H - 0.02, -0.23), V(s * 0.26, H - 0.02, 0.23), 0.15, 3);
    const my = H * 0.6;
    mb.box(0xc7a24a, 0.66, 0.03, 0.34, 0, my, 0.36).rail(0xe0b03a, V(-0.33, my, 0.53), V(0.33, my, 0.53), 0.16, 4);
    mb.box(0x9c3a2f, 0.66, 0.16, 0.01, 0, my + 0.1, 0.54);
    for (let i = 0; i < 9; i++) mb.strut(i % 3 ? 0x6c7073 : 0x8b6248, 0.014, V(-0.28 + (i % 5) * 0.06, 0.05, 0.12 + Math.floor(i / 5) * 0.06), V(-0.13 + (i % 5) * 0.03, my + 0.14, 0.16 + Math.floor(i / 5) * 0.04), 4);
    // Ladder up the off side.
    mb.strut(0xe0b03a, 0.008, V(0.46, 0, 0.05), V(0.15, H, 0.03), 3).strut(0xe0b03a, 0.008, V(0.46, 0, -0.05), V(0.15, H, -0.03), 3);
    mb.box(0xd8504a, 0.05, 0.07, 0.05, 0, H + 0.33, 0);
    const mastMesh = mb.mesh(FLAT);
    // Move the hinge to the floor's back edge (+z), so the mast lies down behind the rig.
    mastMesh.position.z = -0.32;
    this.mast.add(mastMesh);
    // Lights all the way up the derrick, and the red one on top.
    const bulbs: [number, number, number, number, number][] = [[0, H + 0.36, -0.32, 1.0, 0xff4030]];
    for (let i = 0; i < 5; i++) {
      const y = 0.75 + i * 0.86, x = w(y, 0.42) + 0.03, z = w(y, 0.32) + 0.03;
      bulbs.push([-x, y, -z - 0.32, 0.62, 0xffe2ae], [x, y, z - 0.32, 0.62, 0xffe2ae]);
    }
    this.mast.add(glows(bulbs));
    this.mast.position.set(0, fy, 0.32);
    this.group.add(this.mast);

    // Traveling block, kelly, drum.
    const bb = new Baker();
    bb.box(0xe2ad2c, 0.21, 0.3, 0.13, 0, 0, 0).cyl(0xb78722, 0.105, 0.14, 0, 0.13, 0, 10, Math.PI / 2).box(0x2c2a28, 0.215, 0.04, 0.135, 0, -0.04, 0);
    bb.cyl(0x3c3d3e, 0.025, 0.16, 0, -0.24, 0, 6).box(0x9c3a2f, 0.12, 0.12, 0.09, 0, -0.32, 0);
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
    // Guy lines from the crown to deadmen at the corners of the pad.
    const gy = new THREE.BufferGeometry(), top = fy + H * 0.98;
    gy.setAttribute("position", new THREE.Float32BufferAttribute([[-2.6, 2.5], [2.6, 2.5], [2.6, -2.5], [-2.6, -2.5]].flatMap(([x, z]) => [Math.sign(x!) * 0.12, top, Math.sign(z!) * 0.12, x!, 0.02, z!]), 3));
    this.guys = new THREE.LineSegments(gy, new THREE.LineBasicMaterial({ color: 0x4b4540, transparent: true, opacity: 0.55 }));
    this.group.add(this.guys);
    this.setRaise(0);
  }

  /** 0 = mast lying back on its headache rack, 1 = standing. */
  setRaise(t: number): void {
    this.raise = clamp01(t);
    this.mast.rotation.x = (1 - easeInOut(this.raise)) * (Math.PI / 2 - 0.08);
    const up = this.raise > 0.995;
    this.block.visible = this.kelly.visible = this.lines.visible = this.guys.visible = up;
  }

  /** The tops of the engine stacks, in the rig's own frame, for their smoke. */
  static readonly STACKS: [number, number, number][] = [[1.24, 0.82, -0.95], [1.24, 0.82, -1.42]];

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
    const STEEL = 0x4a5054, RED = 0xa03a2c, CREAM = 0xeadfc6;
    // Concrete base and steel skid.
    b.box(0xb3aa98, 2.5, 0.07, 0.72, -0.2, 0.035, 0);
    for (const z of [-0.2, 0.2]) b.box(STEEL, 2.3, 0.07, 0.06, -0.2, 0.1, z);
    for (const x of [-1.25, -0.6, 0.1, 0.8]) b.box(STEEL, 0.06, 0.05, 0.46, x, 0.1, 0);
    // Samson post: four legs, girts and a ladder.
    for (const s of [-1, 1]) {
      b.strut(RED, 0.034, V(-0.3, 0.1, s * 0.23), V(-0.02, this.pivotY, s * 0.06), 4);
      b.strut(RED, 0.034, V(0.36, 0.1, s * 0.23), V(0.02, this.pivotY, s * 0.06), 4);
      b.strut(RED, 0.018, V(-0.19, 0.42, s * 0.17), V(0.23, 0.42, s * 0.17), 3);
      b.strut(RED, 0.016, V(-0.3, 0.1, s * 0.23), V(0.23, 0.42, s * 0.17), 3);
    }
    for (const x of [-0.19, 0.23]) b.strut(RED, 0.018, V(x, 0.42, -0.17), V(x, 0.42, 0.17), 3);
    for (let i = 0; i < 7; i++) b.box(0xe0b03a, 0.02, 0.012, 0.12, 0.33 - i * 0.043, 0.2 + i * 0.1, 0);
    b.box(STEEL, 0.16, 0.08, 0.2, 0, this.pivotY + 0.01, 0);
    // Gearbox, belt guard, prime mover, brake.
    b.box(0x5b6165, 0.36, 0.32, 0.26, -0.95, 0.3, 0).box(0x6d7377, 0.4, 0.05, 0.3, -0.95, 0.47, 0).box(STEEL, 0.44, 0.1, 0.34, -0.95, 0.15, 0);
    b.box(0xe0b03a, 0.62, 0.2, 0.05, -1.2, 0.3, 0.3, 0, 0, 0.12).cyl(0xe0b03a, 0.13, 0.05, -0.94, 0.34, 0.3, 12, Math.PI / 2).cyl(0xe0b03a, 0.09, 0.05, -1.5, 0.26, 0.3, 10, Math.PI / 2);
    b.box(0x3f6b52, 0.3, 0.2, 0.24, -1.5, 0.24, 0.12).cyl(0x3f6b52, 0.09, 0.2, -1.5, 0.36, 0.12, 8, 0, 0, Math.PI / 2);
    // Wellhead: casing head, valves, stuffing box, flowline.
    b.cyl(0x8b2f26, 0.1, 0.12, 1.3, 0.1, 0, 10).cyl(STEEL, 0.06, 0.2, 1.3, 0.22, 0, 8).box(0xa03a2c, 0.26, 0.07, 0.08, 1.3, 0.26, 0).cyl(0xe0b03a, 0.05, 0.015, 1.3, 0.26, 0.1, 10, Math.PI / 2);
    b.cyl(0xb99a4c, 0.035, 0.12, 1.3, 0.38, 0, 8).strut(0x3a3c3d, 0.022, V(1.3, 0.26, 0), V(1.3, 0.08, 0.42), 5);
    // Lease sign and a rail round the works.
    b.box(0x5e4a38, 0.025, 0.44, 0.025, 0.95, 0.22, 0.62).box(0x5e4a38, 0.025, 0.44, 0.025, 1.35, 0.22, 0.62).box(CREAM, 0.5, 0.2, 0.02, 1.15, 0.38, 0.63).box(RED, 0.5, 0.05, 0.022, 1.15, 0.455, 0.631);
    for (const z of [-0.42, 0.46]) b.rail(0xe0b03a, V(-1.7, 0.02, z), V(-0.5, 0.02, z), 0.2, 4);
    this.group.add(b.mesh());

    const bb = new Baker();
    // Walking beam: an I-section, tapered to the ends.
    const web: [number, number][] = [[-0.85, 0.0], [-0.1, -0.055], [0.3, -0.055], [1.08, 0.0], [1.08, 0.1], [0.3, 0.13], [-0.1, 0.13], [-0.85, 0.09]];
    bb.plate(RED, web, 0.035, 0, 0, 0);
    bb.box(RED, 1.95, 0.02, 0.12, 0.12, 0.115, 0).box(RED, 1.3, 0.02, 0.12, 0.12, -0.05, 0);
    bb.box(CREAM, 0.5, 0.075, 0.042, 0.42, 0.04, 0);
    bb.box(STEEL, 0.16, 0.1, 0.16, 0, 0, 0).box(STEEL, 0.1, 0.08, 0.56, -0.72, 0.0, 0);
    // Horse head: an arc struck from the saddle, so the bridle always hangs plumb over the hole.
    const arc: [number, number][] = [];
    for (let i = 0; i <= 9; i++) { const t = 0.27 - (i / 9) * 0.62; arc.push([Math.cos(t) * 1.3, Math.sin(t) * 1.3 + 0.02]); }
    const head: [number, number][] = [...arc, [1.12, -0.3], [1.02, -0.02], [1.02, 0.12], [1.12, 0.28]];
    bb.plate(RED, head, 0.15, 0, 0, 0).plate(CREAM, head.map(([x, y]) => [1.15 + (x - 1.15) * 0.45, (y - 0.0) * 0.5]), 0.156, 0, 0, 0);
    this.beam.add(bb.mesh(FLAT_METAL, true, 0.12));
    this.beam.position.set(0, this.pivotY + 0.06, 0);
    this.group.add(this.beam);

    const cb = new Baker();
    // Cranks with their counterweights: heavy half-moons, painted at the edge so you see them swing.
    for (const s of [-1, 1]) {
      cb.box(0x3a3f42, 0.62, 0.09, 0.05, 0.2, 0, s * 0.21);
      const moon: [number, number][] = [[0.1, 0.06]];
      for (let i = 0; i <= 8; i++) { const t = 1.25 - (i / 8) * 2.5; moon.push([0.2 + Math.cos(t) * 0.33, Math.sin(t) * 0.25]); }
      moon.push([0.1, -0.06]);
      cb.plate(0x2c3032, moon, 0.075, 0, 0, s * 0.275).plate(0xe0b03a, moon.map(([x, y]) => [0.1 + (x - 0.1) * 0.62, y * 0.45]), 0.08, 0.06, 0, s * 0.276);
    }
    cb.cyl(0x2f3133, 0.05, 0.62, 0, 0, 0, 8, Math.PI / 2);
    this.crank.add(cb.mesh(FLAT_METAL, true, 0));
    this.crank.position.set(-0.95, 0.42, 0);
    this.group.add(this.crank);

    const pg = new THREE.CylinderGeometry(0.022, 0.022, 1, 5);
    pg.translate(0, 0.5, 0);
    const pm = new THREE.MeshStandardMaterial({ color: 0xa03a2c, flatShading: true, roughness: 0.6 });
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(pg, pm);
      m.position.z = s * 0.24;
      m.castShadow = true;
      this.pitman.push(m);
      this.group.add(m);
    }
    const rg = new THREE.CylinderGeometry(0.014, 0.014, 1, 5);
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
  /** The flare tip, in the battery's own frame. */
  static readonly FLARE = new THREE.Vector3(2.75, 2.12, 1.0);
  private flame = new Flame(0.62);

  constructor(label: THREE.Texture | null) {
    const b = new Baker();
    const GREEN = 0x66785a, TRIM = 0xeadfc6, STEEL = 0x8b8f90, RAIL = 0xe0b03a;
    // Gravel, and the firewall round it.
    b.box(0xcdb58c, 4.5, 0.05, 2.5, 0, 0.02, 0);
    const berm = (l: number, x: number, z: number, ry: number) => b.plate(0xb08a5e, [[-0.16, 0], [0.16, 0], [0.06, 0.17], [-0.06, 0.17]], l, x, 0, z, 0, ry);
    berm(4.5, 0, -1.2, Math.PI / 2);
    berm(4.5, 0, 1.2, Math.PI / 2);
    berm(2.5, -2.2, 0, 0);
    berm(2.5, 2.2, 0, 0);
    for (let i = 0; i < 3; i++) {
      const x = -1.25 + i * 1.02;
      // Bolted tanks: shell, chimes, seams, a coned roof and its hatch.
      b.cyl(GREEN, 0.45, 1.12, x, 0.6, -0.25, 18);
      for (const y of [0.07, 0.44, 0.8, 1.15]) b.cyl(y === 0.8 ? TRIM : 0x55654b, 0.463, y === 0.8 ? 0.13 : 0.03, x, y, -0.25, 18);
      b.cyl(0x5b6c51, 0.47, 0.13, x, 1.225, -0.25, 18, 0, 0, 0, 0.06);
      b.cyl(STEEL, 0.07, 0.05, x + 0.18, 1.26, -0.1, 8).cyl(STEEL, 0.022, 0.2, x, 1.38, -0.25, 5);
      b.strut(STEEL, 0.026, V(x, 0.14, 0.2), V(x, 0.14, 0.72), 6).cyl(0xa03a2c, 0.05, 0.03, x, 0.24, 0.48, 8).cyl(STEEL, 0.012, 0.1, x, 0.19, 0.48, 4);
    }
    b.strut(STEEL, 0.03, V(-1.5, 0.13, 0.72), V(1.7, 0.13, 0.72), 6);
    // Walkway along the tank tops, with its stair.
    b.box(0x8a857a, 2.85, 0.025, 0.24, -0.23, 1.2, 0.3).rail(RAIL, V(-1.65, 1.21, 0.42), V(1.19, 1.21, 0.42), 0.17, 8);
    for (const x of [-1.62, -0.7, 0.3, 1.16]) b.strut(STEEL, 0.014, V(x, 0, 0.42), V(x, 1.2, 0.42), 4);
    for (let i = 0; i < 12; i++) b.box(0x8a857a, 0.1, 0.016, 0.2, -1.7 - i * 0.045, 1.14 - i * 0.095, 0.3);
    b.rail(RAIL, V(-1.66, 1.2, 0.41), V(-2.22, 0.02, 0.41), 0.17, 4);
    // Heater-treater, separator, and the pipe between.
    b.cyl(0xb4b8b8, 0.19, 1.2, 1.72, 0.68, 0.42, 12).cyl(0xb4b8b8, 0.19, 0.09, 1.72, 1.32, 0.42, 12, 0, 0, 0, 0.08).cyl(0xa03a2c, 0.195, 0.09, 1.72, 0.95, 0.42, 12);
    b.cyl(0x55585a, 0.045, 0.62, 1.95, 1.3, 0.42, 7).cyl(0x55585a, 0.075, 0.05, 1.95, 1.63, 0.42, 7);
    b.cyl(0xb4b8b8, 0.15, 0.85, 1.7, 0.42, -0.6, 12, 0, 0, Math.PI / 2).box(STEEL, 0.06, 0.3, 0.24, 1.42, 0.16, -0.6).box(STEEL, 0.06, 0.3, 0.24, 1.98, 0.16, -0.6);
    b.strut(STEEL, 0.02, V(1.72, 0.4, -0.45), V(1.72, 0.4, 0.24), 5);
    // Flare stack, guyed, off to the side.
    b.cyl(0x8d9091, 0.045, 2.0, 2.75, 1.0, 1.0, 8).cyl(0x3f4243, 0.085, 0.14, 2.75, 2.03, 1.0, 8).strut(STEEL, 0.02, V(1.72, 0.1, 0.72), V(2.75, 0.1, 1.0), 5);
    for (const [x, z] of [[2.3, 1.5], [3.25, 1.3], [2.8, 0.4]] as const) b.strut(0x4b4540, 0.005, V(2.75, 1.7, 1.0), V(x, 0, z), 3);
    this.group.add(b.mesh());
    if (label) {
      // Wrapped on the tanks' own curve would be lost at this size: a signboard along the walkway instead.
      const board = new Baker();
      board.box(PALETTE.oxblood, 2.5, 0.36, 0.03, -0.23, 0.97, 0.44).box(0xeadfc6, 2.56, 0.02, 0.036, -0.23, 1.15, 0.44).box(0xeadfc6, 2.56, 0.02, 0.036, -0.23, 0.79, 0.44);
      this.group.add(board.mesh(FLAT, true, 0));
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.4), new THREE.MeshStandardMaterial({ map: label, transparent: true, roughness: 0.8 }));
      m.position.set(-0.23, 0.965, 0.458);
      this.group.add(m);
    }
    this.flame.mesh.position.copy(Battery.FLARE);
    this.group.add(this.flame.mesh, glows([[-1.6, 1.5, 0.42, 0.8, 0xffdca0], [0.3, 1.5, 0.42, 0.8, 0xffdca0], [1.16, 1.5, 0.42, 0.8, 0xffdca0]]));
  }

  update(dt: number): void {
    this.flame.update(dt);
  }
}

// ── Trucks

export type TruckKind = "pickup" | "tanker" | "flatbed" | "vibe";

const PAINT = [0xefe9dc, 0x9c3a2f, 0x4f7f8c, 0xc79a4c, 0x7c8a5a];
let sent = 0;

export function truckMesh(kind: TruckKind): THREE.Group {
  const g = new THREE.Group();
  const b = new Baker(), gl = new Baker();
  const turn = sent++;
  const wheel = (x: number, z: number, r = 0.09) => b.cyl(0x201f1e, r, 0.075, x, r, z, 10, Math.PI / 2).cyl(0xa9aaa6, r * 0.5, 0.08, x, r, z, 8, Math.PI / 2);
  let nose = 0.36;
  if (kind === "pickup") {
    // A square-body half-ton in two-tone.
    const c = PAINT[turn % PAINT.length]!;
    b.plate(c, [[-0.36, 0.12], [0.36, 0.12], [0.37, 0.2], [0.35, 0.265], [0.12, 0.28], [-0.36, 0.28]], 0.31, 0, 0, 0);
    b.box(0xeadfc6, 0.725, 0.045, 0.316, 0, 0.195, 0);
    b.box(0x2a2725, 0.33, 0.02, 0.25, -0.185, 0.275, 0);
    b.plate(c, [[-0.03, 0.28], [0.13, 0.28], [0.08, 0.41], [-0.02, 0.41]], 0.28, 0, 0, 0);
    gl.plate(0xffffff, [[0.0, 0.29], [0.115, 0.29], [0.075, 0.385], [0.0, 0.385]], 0.29, 0, 0, 0).box(0xffffff, 0.02, 0.085, 0.24, 0.107, 0.335, 0, 0, 0, 0.36);
    b.box(0xc9cccc, 0.03, 0.04, 0.31, 0.375, 0.14, 0).box(0xc9cccc, 0.03, 0.04, 0.31, -0.375, 0.14, 0).box(0x2a2725, 0.01, 0.06, 0.24, 0.365, 0.21, 0);
    if (turn % 2) b.cyl(0x74777a, 0.05, 0.22, -0.2, 0.32, 0.05, 8).box(0xd9a62e, 0.1, 0.08, 0.2, -0.3, 0.32, 0);
    for (const x of [-0.23, 0.23]) for (const z of [-0.15, 0.15]) wheel(x, z);
  } else {
    nose = 0.86;
    const cab = kind === "tanker" ? 0x9c3a2f : kind === "vibe" ? 0xd9a62e : turn % 3 === 0 ? 0x4f7f8c : 0xefe9dc;
    // A long-nosed tractor: hood, cab, stacks, fuel tanks.
    b.plate(cab, [[0.42, 0.18], [0.84, 0.18], [0.84, 0.36], [0.62, 0.4], [0.6, 0.56], [0.3, 0.58], [0.3, 0.18]], 0.3, 0, 0, 0);
    b.box(0xc9cccc, 0.02, 0.17, 0.22, 0.85, 0.27, 0).box(0xc9cccc, 0.03, 0.05, 0.36, 0.86, 0.15, 0).box(0x2c2a28, 0.34, 0.05, 0.4, 0.66, 0.2, 0);
    gl.box(0xffffff, 0.02, 0.12, 0.26, 0.605, 0.475, 0, 0, 0, 0.12).box(0xffffff, 0.16, 0.1, 0.305, 0.46, 0.48, 0);
    for (const z of [-0.17, 0.17]) b.cyl(0xc9cccc, 0.018, 0.42, 0.29, 0.55, z, 6).cyl(0xb4b8b8, 0.055, 0.24, 0.4, 0.16, z, 8, 0, 0, Math.PI / 2);
    b.box(0x2f2d2b, 1.72, 0.06, 0.2, -0.05, 0.18, 0);
    if (kind === "tanker") {
      b.cyl(0xd4d7d6, 0.19, 1.12, -0.4, 0.41, 0, 14, 0, 0, Math.PI / 2);
      for (const x of [-0.95, -0.58, -0.22, 0.15]) b.cyl(0x9c3a2f, 0.196, 0.03, x, 0.41, 0, 14, 0, 0, Math.PI / 2);
      b.box(0x8a857a, 0.9, 0.02, 0.1, -0.4, 0.61, 0).cyl(0x8a857a, 0.05, 0.04, -0.4, 0.62, 0, 8);
    }
    if (kind === "flatbed") {
      b.box(0x6a5140, 1.2, 0.045, 0.38, -0.42, 0.235, 0);
      // What the rig came as: substructure, pipe, then the doghouse.
      const load = turn % 3;
      if (load === 0) for (let i = 0; i < 12; i++) b.cyl(i % 3 ? 0x7f8385 : 0x9a6a48, 0.032, 1.25, -0.42, 0.29 + Math.floor(i / 5) * 0.058, -0.13 + (i % 5) * 0.065, 6, 0, 0, Math.PI / 2);
      else if (load === 1) b.box(0xeadfc6, 0.74, 0.32, 0.34, -0.4, 0.42, 0).box(PALETTE.oxblood, 0.75, 0.06, 0.345, -0.4, 0.32, 0).box(0x8d9294, 0.8, 0.025, 0.4, -0.4, 0.59, 0);
      else {
        for (const z of [-0.12, 0.12]) for (const y of [0.29, 0.5]) b.box(0xeadfc6, 1.3, 0.03, 0.03, -0.45, y, z);
        for (let i = 0; i < 6; i++) for (const z of [-0.12, 0.12]) b.strut(0xeadfc6, 0.012, V(-1.08 + i * 0.21, i % 2 ? 0.29 : 0.5, z), V(-0.87 + i * 0.21, i % 2 ? 0.5 : 0.29, z), 3);
      }
    }
    if (kind === "vibe") {
      b.box(0xd9a62e, 0.95, 0.2, 0.32, -0.35, 0.34, 0).box(0x2c2a28, 0.4, 0.08, 0.34, -0.35, 0.09, 0).cyl(0xc9cccc, 0.04, 0.3, -0.35, 0.25, 0.12, 8).cyl(0xc9cccc, 0.04, 0.3, -0.35, 0.25, -0.12, 8);
    }
    for (const x of [-0.88, -0.66, 0.16, 0.7]) for (const z of [-0.16, 0.16]) wheel(x, z, 0.1);
  }
  g.add(b.mesh(FLAT_METAL, true, 0.3), gl.mesh(GLASS, false, 0));
  g.add(glows([[nose + 0.03, 0.22, 0.11, 0.55, 0xfff0c8], [nose + 0.03, 0.22, -0.11, 0.55, 0xfff0c8], [kind === "pickup" ? -0.4 : -1.05, 0.24, 0.12, 0.24, 0xff3a28], [kind === "pickup" ? -0.4 : -1.05, 0.24, -0.12, 0.24, 0xff3a28]]));
  return g;
}

export { FLAT };
