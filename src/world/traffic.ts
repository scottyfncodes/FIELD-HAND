/** Vehicles that follow roads, and the caliche dust they raise. */
import * as THREE from "three";
import type { Terrain } from "./terrain";
import { densify, type Route } from "./roads";
import { truckMesh, type TruckKind } from "./machines";

const dustVert = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
varying float vAlpha;
uniform float uScale;
void main() {
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const dustFrag = /* glsl */ `
varying float vAlpha;
uniform vec3 uColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.1, d) * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`;

export class Dust {
  readonly points: THREE.Points;
  private n: number;
  private life: Float32Array;
  private vel: Float32Array;
  private next = 0;

  constructor(n = 220) {
    this.n = n;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("aSize", new THREE.Float32BufferAttribute(new Float32Array(n), 1));
    g.setAttribute("aAlpha", new THREE.Float32BufferAttribute(new Float32Array(n), 1));
    this.life = new Float32Array(n);
    this.vel = new Float32Array(n * 3);
    const m = new THREE.ShaderMaterial({
      vertexShader: dustVert,
      fragmentShader: dustFrag,
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color(0xe2cfa8) }, uScale: { value: 300 } },
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
  }

  setScale(px: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale!.value = px;
  }

  emit(x: number, y: number, z: number, vx = 0, vz = 0): void {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    const p = this.points.geometry.getAttribute("position") as THREE.BufferAttribute;
    p.setXYZ(i, x + (Math.random() - 0.5) * 0.15, y + 0.08, z + (Math.random() - 0.5) * 0.15);
    this.vel.set([vx * 0.2 + (Math.random() - 0.5) * 0.15, 0.25 + Math.random() * 0.2, vz * 0.2 + (Math.random() - 0.5) * 0.15], i * 3);
    this.life[i] = 1;
    this.live = true;
  }

  private live = true;

  update(dt: number): void {
    // Nothing in the air and nothing changed: skip the three buffer uploads.
    if (!this.live) return;
    const p = this.points.geometry.getAttribute("position") as THREE.BufferAttribute;
    const s = this.points.geometry.getAttribute("aSize") as THREE.BufferAttribute;
    const a = this.points.geometry.getAttribute("aAlpha") as THREE.BufferAttribute;
    let any = false;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i]! <= 0) {
        a.setX(i, 0);
        continue;
      }
      any = true;
      this.life[i] = this.life[i]! - dt / 2.4;
      const l = Math.max(0, this.life[i]!);
      p.setXYZ(i, p.getX(i) + this.vel[i * 3]! * dt, p.getY(i) + this.vel[i * 3 + 1]! * dt * l, p.getZ(i) + this.vel[i * 3 + 2]! * dt);
      s.setX(i, 0.5 + (1 - l) * 1.6);
      a.setX(i, l * l * 0.55);
    }
    p.needsUpdate = s.needsUpdate = a.needsUpdate = true;
    // One last upload with every alpha at zero, then rest until the next emit.
    this.live = any;
  }
}

export interface Trip {
  mesh: THREE.Group;
  pts: THREE.Vector3[];
  cum: number[];
  s: number;
  speed: number;
  dusty: boolean;
  /** Seconds to pause at the far end before driving back (or vanishing, if no return). */
  dwell: number;
  returns: boolean;
  dir: 1 | -1;
  done?: () => void;
  arrived?: () => void;
  removeOnEnd: boolean;
}

export class Traffic {
  readonly group = new THREE.Group();
  private trips: Trip[] = [];
  private t: Terrain;
  private dust: Dust;
  private emitT = 0;

  constructor(t: Terrain, dust: Dust) {
    this.t = t;
    this.dust = dust;
  }

  get active(): number {
    return this.trips.length;
  }

  /** Send a vehicle along a route (already including any county-road approach). */
  drive(kind: TruckKind, route: Route, opts: Partial<Pick<Trip, "speed" | "dwell" | "returns" | "done" | "arrived" | "removeOnEnd">> & { dustyFrom?: number } = {}): Trip {
    const flat = densify(route, 0.25);
    const pts = flat.map(([x, z]) => new THREE.Vector3(x, this.t.heightAt(x, z) + 0.05, z));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!));
    const mesh = truckMesh(kind);
    mesh.traverse((o) => { o.castShadow = true; });
    this.group.add(mesh);
    const trip: Trip = {
      mesh, pts, cum, s: 0, speed: opts.speed ?? 6, dusty: true, dwell: opts.dwell ?? 0, returns: opts.returns ?? false, dir: 1,
      removeOnEnd: opts.removeOnEnd ?? true,
      ...(opts.done ? { done: opts.done } : {}),
      ...(opts.arrived ? { arrived: opts.arrived } : {}),
    };
    this.trips.push(trip);
    this.place(trip);
    return trip;
  }

  private place(tr: Trip): void {
    const { pts, cum } = tr;
    let i = 1;
    while (i < pts.length - 1 && cum[i]! < tr.s) i++;
    const a = pts[i - 1]!, b = pts[i]!;
    const f = Math.min(1, Math.max(0, (tr.s - cum[i - 1]!) / (cum[i]! - cum[i - 1]! || 1)));
    tr.mesh.position.lerpVectors(a, b, f);
    const dx = (b.x - a.x) * tr.dir, dz = (b.z - a.z) * tr.dir;
    if (Math.abs(dx) + Math.abs(dz) > 1e-5) tr.mesh.rotation.y = Math.atan2(-dz, dx);
    tr.mesh.rotation.z = Math.atan2((b.y - a.y) * tr.dir, Math.hypot(b.x - a.x, b.z - a.z)) * 0.8;
  }

  update(dt: number): void {
    this.emitT += dt;
    const emit = this.emitT > 0.05;
    if (emit) this.emitT = 0;
    for (const tr of [...this.trips]) {
      const len = tr.cum[tr.cum.length - 1]!;
      if (tr.dwell > 0 && (tr.s >= len || (tr.dir === -1 && tr.s <= 0))) {
        tr.dwell -= dt;
        if (tr.dwell <= 0 && tr.returns && tr.dir === 1) tr.dir = -1;
        continue;
      }
      if (tr.speed === 0) continue;
      tr.s += tr.speed * dt * tr.dir;
      if (tr.dir === 1 && tr.s >= len) {
        tr.s = len;
        tr.arrived?.();
        tr.arrived = undefined;
        if (tr.returns) {
          if (tr.dwell <= 0) tr.dir = -1;
        } else this.finish(tr);
      } else if (tr.dir === -1 && tr.s <= 0) {
        tr.s = 0;
        this.finish(tr);
      }
      this.place(tr);
      // Dust off the caliche, not off the county blacktop.
      const p = tr.mesh.position;
      if (emit && p.z < 44.6 && tr.speed > 0) this.dust.emit(p.x - Math.cos(tr.mesh.rotation.y) * 0.4, p.y, p.z + Math.sin(tr.mesh.rotation.y) * 0.4);
    }
  }

  private finish(tr: Trip): void {
    if (tr.removeOnEnd) {
      this.group.remove(tr.mesh);
      this.trips.splice(this.trips.indexOf(tr), 1);
    } else {
      // Parked: it stays where it stopped until removed.
      tr.speed = 0;
    }
    const done = tr.done;
    tr.done = undefined;
    done?.();
  }

  remove(tr: Trip): void {
    const i = this.trips.indexOf(tr);
    if (i >= 0) this.trips.splice(i, 1);
    this.group.remove(tr.mesh);
  }
}
