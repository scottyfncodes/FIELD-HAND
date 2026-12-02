/**
 * The drill string in the section: drill pipe from the rig floor to the bottom-hole assembly, its
 * tool joints marching down as the bit makes hole, and the BHA itself laid along the real wellbore:
 * bit, bent-housing mud motor, MWD collar, non-magnetic collars and heavyweight pipe.
 *
 * The BHA is drawn to the screen, not to scale (a 30 ft motor in an 8.5 in hole would be a hair),
 * so its pieces are sized against the view. What it shows is true, though:
 *  - rotating, the whole string turns and the bend at the motor sweeps round;
 *  - sliding, the string is still, the scribe line and the bend hold the toolface, and only the
 *    bit turns, driven by the motor;
 *  - on a trip, the string comes out of the hole and goes back in.
 */
import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import type { Drill } from "../sim/drill";
import { FT } from "./coords";

/** Visual bend of the motor's bent housing (a real one is 1.5 to 2 degrees: too little to see). */
const BEND = (10 * Math.PI) / 180;
/** A stand of drill pipe: three joints, about 93 ft. */
const STAND = 93 / FT;

/** Paint on a piece: a band round it, or a stripe or window on its high side. Positions are fractions of its length. */
interface Mark {
  mat: THREE.Material;
  kind: "band" | "side";
  at: number;
  len: number;
  /** Band: how far it stands proud (radii). Side: its width (radii). */
  size: number;
}

interface Piece {
  group: THREE.Group;
  /** Length as a fraction of the view's smaller side, and radius in screen pixels. */
  len: number;
  px: number;
  body: THREE.Mesh;
  marks: { mark: Mark; mesh: THREE.Mesh }[];
}

// The section is drawn like an illustration (its rock is unlit), and the camera looks at it from the
// shade side of the sun, so the steel carries its own light and the facets add the turn of the pipe.
const metal = (color: number, rough = 0.5, metalness = 0.3) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness: rough, flatShading: true, emissive: new THREE.Color(color).multiplyScalar(0.42) });

export class DrillString {
  readonly group = new THREE.Group();
  /** The pipe: the whole path, shown from the rig floor down to the top of the BHA (a dash as long as the string). */
  readonly pipe: Line2;
  readonly joints: LineSegments2;
  private pipeMat: LineMaterial;
  private jointMat: LineMaterial;
  private pieces: Piece[] = [];
  private bit = new THREE.Group();
  private bitSpin = new THREE.Group();
  private mwdWindow: THREE.MeshStandardMaterial;
  // The hole as arc length from the surface: rebuilt with the path, read every frame.
  private pts: THREE.Vector3[] = [new THREE.Vector3()];
  private cum: number[] = [0];
  private s = 6;
  private pxu = 60;
  private spin = 0;
  private face = 0;
  private pulseT = 0;
  private lastSurvey = 0;
  private flash = 0;
  private jointKey = "";
  private v = {
    a: new THREE.Vector3(), b: new THREE.Vector3(), t: new THREE.Vector3(), n: new THREE.Vector3(), r: new THREE.Vector3(), x: new THREE.Vector3(),
    z: new THREE.Vector3(), right: new THREE.Vector3(), bend: new THREE.Vector3(), tilt: new THREE.Vector3(), down: new THREE.Vector3(), m: new THREE.Matrix4(),
  };

  constructor() {
    this.pipeMat = new LineMaterial({ color: 0x9aa2a8, linewidth: 2.6, worldUnits: false, dashed: true, dashSize: 0, gapSize: 1e6 });
    this.pipe = new Line2(new LineGeometry(), this.pipeMat);
    this.pipe.frustumCulled = false;
    this.pipe.visible = false;
    this.jointMat = new LineMaterial({ color: 0xd3d8dc, linewidth: 5.2, worldUnits: false });
    this.joints = new LineSegments2(new LineSegmentsGeometry(), this.jointMat);
    this.joints.frustumCulled = false;
    this.group.add(this.pipe, this.joints);

    const dark = metal(0x5b6167, 0.55);
    const housing = metal(0x8a9096);
    const brass = metal(0xd8b25a, 0.4, 0.45);
    const monel = metal(0xc9d0d5, 0.35, 0.4);
    const hw = metal(0x949ba1);
    const scribe = new THREE.MeshStandardMaterial({ color: 0xfff3da, emissive: 0xd8c8a6, roughness: 0.6, flatShading: true });
    this.mwdWindow = new THREE.MeshStandardMaterial({ color: 0x4a2a10, emissive: 0xffa53a, emissiveIntensity: 0.2, roughness: 0.4 });
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 10, 1);
    const box = new THREE.BoxGeometry(1, 1, 1);
    const band = (mat: THREE.Material, at: number, len: number, size: number): Mark => ({ mat, kind: "band", at, len, size });
    const side = (mat: THREE.Material, at: number, len: number, size: number): Mark => ({ mat, kind: "side", at, len, size });
    const add = (len: number, px: number, mat: THREE.Material, marks: Mark[] = []) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(cyl, mat);
      g.add(body);
      const ms = marks.map((mark) => {
        const mesh = new THREE.Mesh(mark.kind === "band" ? cyl : box, mark.mat);
        g.add(mesh);
        return { mark, mesh };
      });
      this.pieces.push({ group: g, len, px, body, marks: ms });
      this.group.add(g);
    };
    // From the bit up. Lengths are fractions of the view; radii are pixels.
    add(0.034, 4.4, housing, [band(brass, 0.0, 0.16, 0.28)]); // bit box below the bend
    add(0.08, 4.8, dark, [side(scribe, 0.0, 0.92, 0.22), band(brass, 0.44, 0.1, 0.3), band(brass, -0.44, 0.1, 0.3)]); // power section, scribed on the high side
    add(0.058, 4.5, housing, [side(this.mwdWindow, 0.18, 0.24, 0.5), band(brass, -0.42, 0.08, 0.3)]); // MWD collar and its pulser window
    add(0.048, 4.5, monel, [band(brass, 0.46, 0.06, 0.24)]); // non-mag collars
    add(0.048, 4.5, monel, [band(brass, 0.46, 0.06, 0.24)]);
    for (let i = 0; i < 3; i++) add(0.036, 2.9, hw, [band(hw, 0.0, 0.16, 0.45), band(hw, 0.46, 0.08, 0.55)]); // heavyweight: wear pad, tool joint

    // The bit: a tricone, steel body and brass cones, spinning on the motor.
    const steel = metal(0xb3b7ba, 0.4);
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.1, 8), steel);
    body.rotation.x = Math.PI;
    this.bitSpin.add(body);
    const coneMat = metal(0xd8b25a, 0.45, 0.45);
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.62, 6), coneMat);
      const a = (i / 3) * Math.PI * 2;
      c.position.set(Math.cos(a) * 0.45, -0.3, Math.sin(a) * 0.45);
      c.rotation.set(Math.PI, 0, 0);
      this.bitSpin.add(c);
    }
    this.bit.add(this.bitSpin);
    this.group.add(this.bit);
  }

  /** The hole's centreline, surface first (section units), whenever the path grows. */
  setPath(points: number[]): void {
    const n = points.length / 3;
    while (this.pts.length < n) this.pts.push(new THREE.Vector3());
    this.pts.length = n;
    this.cum.length = n;
    let c = 0;
    for (let i = 0; i < n; i++) {
      this.pts[i]!.set(points[i * 3]!, points[i * 3 + 1]!, 0);
      if (i > 0) c += this.pts[i]!.distanceTo(this.pts[i - 1]!);
      this.cum[i] = c;
    }
    if (n >= 2) {
      const g = new LineGeometry();
      g.setPositions(points.map((v, i) => (i % 3 === 2 ? 0.02 : v)));
      this.pipe.geometry.dispose();
      this.pipe.geometry = g;
      this.pipe.computeLineDistances();
      this.pipe.visible = true;
    }
    this.jointKey = "";
  }

  /** Fit the BHA and the lines to the zoom: view height in units, canvas size in pixels. */
  setZoom(viewH: number, width: number, height: number): void {
    this.s = Math.min(viewH, (viewH * width) / height);
    this.pxu = height / viewH;
    this.pipeMat.resolution.set(width, height);
    this.jointMat.resolution.set(width, height);
  }

  /** Where the hole is `s` units down from the surface, and which way it runs there (downhole). */
  private at(s: number, out: THREE.Vector3, tan: THREE.Vector3): void {
    const { pts, cum } = this;
    const n = pts.length;
    if (n < 2) {
      out.copy(pts[0]!).setY(pts[0]!.y - s);
      tan.set(0, -1, 0);
      return;
    }
    const total = cum[n - 1]!;
    if (s <= 0) {
      tan.subVectors(pts[1]!, pts[0]!).normalize();
      out.copy(pts[0]!).addScaledVector(tan, s);
      return;
    }
    if (s >= total) {
      tan.subVectors(pts[n - 1]!, pts[n - 2]!).normalize();
      out.copy(pts[n - 1]!).addScaledVector(tan, s - total);
      return;
    }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid]! <= s) lo = mid;
      else hi = mid;
    }
    const seg = cum[hi]! - cum[lo]!;
    const f = seg > 1e-9 ? (s - cum[lo]!) / seg : 0;
    out.lerpVectors(pts[lo]!, pts[hi]!, f);
    tan.subVectors(pts[hi]!, pts[lo]!).normalize();
  }

  /** Orient a group so its +Y runs up the hole (opposite `down`) and its +X faces `side`. */
  private orient(g: THREE.Object3D, down: THREE.Vector3, side: THREE.Vector3): void {
    const { m, x, r, z } = this.v;
    const up = r.copy(down).negate();
    x.copy(side).addScaledVector(up, -side.dot(up)).normalize();
    z.crossVectors(x, up);
    m.makeBasis(x, up, z);
    g.quaternion.setFromRotationMatrix(m);
  }

  /** The bend's direction for a toolface (degrees: 0 high side, 90 right) on a hole running `down`. */
  private bendDir(down: THREE.Vector3, tf: number, out: THREE.Vector3): THREE.Vector3 {
    // High side: perpendicular to the hole, in the section plane, pointing up (or ahead, in a vertical hole).
    const n = this.v.n.set(-down.y, down.x, 0);
    if (n.y < 0 || (Math.abs(n.y) < 1e-6 && n.x < 0)) n.negate();
    if (n.lengthSq() < 1e-9) n.set(1, 0, 0);
    n.normalize();
    const right = this.v.right.crossVectors(down, n).normalize();
    const a = (tf * Math.PI) / 180;
    return out.copy(n).multiplyScalar(Math.cos(a)).addScaledVector(right, Math.sin(a)).normalize();
  }

  update(d: Drill, dt: number, bitPos: THREE.Vector3): void {
    const n = this.pts.length;
    const lastCum = this.cum[n - 1] ?? 0;
    const bitS = lastCum + (n ? this.pts[n - 1]!.distanceTo(bitPos) : 0);
    // On a trip the string comes out and goes back in; the bit is that far off bottom.
    let off = 0;
    if (d.status === "tripping" && d.busyTotal > 0) {
      const f = 1 - Math.max(0, d.busyLeft) / d.busyTotal;
      const k = f < 0.5 ? f * 2 : (1 - f) * 2;
      off = bitS * (k * k * (3 - 2 * k)) * 0.985;
    }
    const sBit = bitS - off;
    const turning = d.status === "drilling" && d.wob >= 0.03 && d.wear < 1;
    const rotating = (d.status === "drilling" && !d.slide) || d.status === "tripping";
    if (rotating) this.spin = (this.spin + dt * (d.status === "drilling" ? 60 + d.rpm * 420 : 40)) % 360;
    // Sliding, the bend settles on the toolface; rotating, it sweeps round with the string.
    const want = rotating ? this.spin : d.toolface;
    let delta = ((want - this.face + 540) % 360) - 180;
    if (!rotating) delta *= Math.min(1, dt * 6);
    this.face = (this.face + delta + 360) % 360;
    if (turning) this.bitSpin.rotation.y += dt * (d.slide ? 14 : 14 + d.rpm * 24);

    // MWD: a soft pulse while circulating, and a bright flash when a survey comes in (every stand).
    this.pulseT += dt;
    const stand = Math.floor(d.md / 93);
    if (stand !== this.lastSurvey) {
      this.lastSurvey = stand;
      this.flash = 1;
    }
    this.flash = Math.max(0, this.flash - dt * 1.6);
    const pulsing = d.status === "drilling" ? (Math.sin(this.pulseT * 9) > 0.55 ? 0.6 : 0.15) : 0.08;
    this.mwdWindow.emissiveIntensity = Math.max(pulsing, this.flash * 2.2);

    // Lay the pieces up the hole from the bit.
    const { a, b, t, bend, tilt, down } = this.v;
    let along = 0;
    this.pieces.forEach((p, i) => {
      const len = p.len * this.s;
      const r = p.px / this.pxu;
      if (i === 0) {
        // The bit box hangs off the bend, tilted toward the toolface.
        this.at(sBit - len, a, t);
        this.bendDir(t, this.face, bend);
        tilt.copy(t).multiplyScalar(Math.cos(BEND)).addScaledVector(bend, Math.sin(BEND)).normalize();
        b.copy(a).addScaledVector(tilt, len);
        p.group.position.lerpVectors(a, b, 0.5);
        this.orient(p.group, tilt, bend);
        this.bit.position.copy(b).addScaledVector(tilt, r * 0.75);
        this.orient(this.bit, tilt, bend);
        this.bit.scale.setScalar(r * 1.45);
      } else {
        this.at(sBit - along - len, a, t);
        this.at(sBit - along, b, t);
        p.group.position.lerpVectors(a, b, 0.5);
        down.subVectors(b, a);
        down.divideScalar(down.length() || 1);
        this.orient(p.group, down, this.bendDir(down, this.face, bend));
      }
      along += len;
      p.body.scale.set(r, len, r);
      for (const { mark, mesh } of p.marks) {
        if (mark.kind === "band") {
          const rr = r * (1 + mark.size * 0.35);
          mesh.scale.set(rr, len * mark.len, rr);
          mesh.position.set(0, len * mark.at, 0);
        } else {
          // Standing a little proud of the body, so it still catches the eye seen edge-on.
          mesh.scale.set(r * mark.size, len * mark.len, r * mark.size);
          mesh.position.set(r * (1 + mark.size * 0.25), len * mark.at, 0);
        }
      }
      // Hidden while still above the ground, at spud and on a trip.
      p.group.visible = p.group.position.y < 0.05;
    });
    this.bit.visible = this.bit.position.y < 0.05;

    // The pipe shows from the rig floor down to the top of the BHA.
    const pipeLen = Math.max(0, sBit - along);
    this.pipeMat.dashSize = pipeLen;
    this.pipe.visible = this.pts.length >= 2 && pipeLen > 0.01;

    // Tool joints, one per stand (or every second, fourth... when zoomed out), fixed to the string.
    let stride = STAND;
    while (stride * this.pxu < 16) stride *= 2;
    const key = `${pipeLen.toFixed(3)}|${stride}|${this.pxu.toFixed(1)}`;
    if (key !== this.jointKey) {
      this.jointKey = key;
      const half = 3.2 / this.pxu;
      const pos: number[] = [];
      for (let k = 0; k < 140; k++) {
        const s = pipeLen - k * stride;
        if (s <= 0.02) break;
        this.at(s, a, t);
        pos.push(a.x - t.x * half, a.y - t.y * half, 0.025, a.x + t.x * half, a.y + t.y * half, 0.025);
      }
      if (pos.length >= 6) {
        const g = new LineSegmentsGeometry();
        g.setPositions(pos);
        this.joints.geometry.dispose();
        this.joints.geometry = g;
        this.joints.visible = true;
      } else this.joints.visible = false;
    }
  }

  dispose(): void {
    this.pipe.geometry.dispose();
    this.joints.geometry.dispose();
    this.pipeMat.dispose();
    this.jointMat.dispose();
  }
}
