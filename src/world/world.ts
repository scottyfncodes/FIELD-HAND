/**
 * The lease as a living diorama: renderer, light, camera, land, scenery and everything the company
 * builds on it. Game code tells it what happened; it shows it.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { OFFSETS, PADS, LEASE_HALF_FT, SETBACK_FT, faultSide, ground, prognosedQuality, prognosedThickness, type Knowledge } from "../sim/geology";
import { PLAN_RADIUS, type Drill, type Plan } from "../sim/drill";
import { BLOCK_BOTTOM, LAND_GLSL, buildTable, buildTerrain, mapTitle, plaque, type Terrain } from "./terrain";
import { fence, hawk, herd, plugMarker, powerLine, scatterVegetation, stakes, windmill, type Herd, type Scatter, type Windmill } from "./props";
import { Battery, Pumpjack, Rig } from "./machines";
import { BATTERY_AT, BATTERY_ROUTE, COUNTY_Z, GATE_X, PAD_ROUTES, Road, densify, type Route } from "./roads";
import { Dust, Traffic } from "./traffic";
import { Cutaway } from "./cutaway";
import { FLAT, FLAT_METAL, LAMPS, POINT_SCALE, TIME, clamp01, easeInOut, easeOutBack, setLamps, Baker } from "./kit";
import { Light, Sky, type MoodName } from "./sky";
import { NOISE } from "./noise";
import { Governor } from "./governor";
import { ROCK, warmRock } from "./rock";
import { Flame } from "./fire";
import { BLOCK, FT, LEASE, PALETTE, toWorldX, toWorldZ } from "./coords";

export interface PadView {
  id: string;
  x: number;
  z: number;
  y: number;
  stakes: THREE.Group;
  pick: THREE.Mesh;
  road?: Road;
  rig?: Rig;
  jack?: Pumpjack;
  jackGroup?: THREE.Group;
  plugged?: THREE.Mesh;
  pad?: THREE.Mesh;
  flowline?: THREE.Mesh;
}

interface Tween {
  t: number;
  dur: number;
  step(f: number): void;
  done?: () => void;
}

/** The view the lease is first shown from, looking up from the south-south-east. */
const HOME_DIR = new THREE.Vector3(40, 80, 124).normalize();

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly terrain: Terrain;
  readonly pads = new Map<string, PadView>();
  readonly mobile: boolean;
  readonly cutPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6);
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  /** One lamp for the whole lease: on the rig at night, or on a well's flare. */
  private lamp = new THREE.PointLight(0xffbe78, 0, 17, 1.7);
  private light = new Light("sunset");
  private sky = new Sky();
  /** The table the diorama stands on: hidden while the camera is down in the rock. */
  private table = new THREE.Group();
  private stage: { group: THREE.Group; jack: Pumpjack; rig: Rig } | null = null;
  /** Set on leaving the title: the next flight starts from the usual side of the lease. */
  private fromTitle = false;
  private test: { flame: Flame; k: number; want: number } | null = null;
  private smokeT = 0;
  private shadowR = 0;
  private shadowAt = new THREE.Vector3(1e9, 0, 0);
  private frameN = 0;
  private governor: Governor;
  private overlayU: { value: THREE.Texture };
  private overlayK = { value: 0 };
  private rippleR = { value: -1 };
  private veg: Scatter;
  private windmill: Windmill;
  private herd: Herd;
  private hawk: ReturnType<typeof hawk>;
  private traffic: Traffic;
  private dust: Dust;
  private battery: Battery | null = null;
  private batteryRoad: Road | null = null;
  private tweens: Tween[] = [];
  private ring: THREE.Mesh;
  private preview: Line2;
  private previewCurve: Line2;
  private setback: Line2;
  private lineMats: LineMaterial[] = [];
  private cutaway: Cutaway | null = null;
  private cutOffset = 60;
  private time = 0;
  private flying = false;
  private sectionView = { target: new THREE.Vector3(), pos: new THREE.Vector3(), viewH: 20, init: false };
  private labelTex: THREE.CanvasTexture | null = null;
  private shakeAmt = 0;
  /** Screen pixels the HUD covers at the top and bottom, so the section frames the open middle. */
  insets = { top: 0, bottom: 0 };
  private scratch = new THREE.Vector3();
  private scratch2 = new THREE.Vector3();
  private viewW = innerWidth;
  private viewH = innerHeight;
  /** True while the camera looks only at rock: the surface (and its shadows) cannot be seen. */
  private underground = false;
  /** The same for the surface views: the top bar and the bottom sheet. */
  frame = { top: 0, bottom: 0, left: 0 };
  private offsetY = 0;
  private offsetX = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.mobile = matchMedia("(pointer: coarse)").matches || Math.min(innerWidth, innerHeight) < 600;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
    const sharp = Math.min(devicePixelRatio, this.mobile ? 1.6 : 2);
    this.governor = new Governor([sharp, sharp * 0.8, sharp * 0.64].map((r) => Math.max(Math.min(1, sharp), r)).filter((r, i, all) => all.indexOf(r) === i));
    this.renderer.setPixelRatio(sharp);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.localClippingEnabled = true;
    this.renderer.setClearColor(0x2a1d16, 1);

    this.camera = new THREE.PerspectiveCamera(32, 1, 0.3, 1100);
    this.camera.position.set(40, 80, 126);
    if (innerWidth < innerHeight) this.camera.position.multiplyScalar(2);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0, 2);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 14;
    this.controls.maxDistance = 340;
    this.controls.minPolarAngle = 0.32;
    this.controls.maxPolarAngle = 1.2;
    this.controls.screenSpacePanning = false;
    this.controls.rotateSpeed = 0.6;
    this.controls.zoomSpeed = 0.9;
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

    // Light: a sun (or moon) and a sky-and-dirt fill, set every frame from the mood.
    this.scene.fog = new THREE.Fog(0xe9c9a2, 150, 360);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sun.castShadow = true;
    const sm = this.mobile ? 1536 : 2048;
    this.sun.shadow.mapSize.set(sm, sm);
    const sc = this.sun.shadow.camera;
    sc.near = 10;
    sc.far = 260;
    this.sun.shadow.bias = -0.0005;
    this.renderer.shadowMap.autoUpdate = false;
    this.scene.add(this.hemi, this.sun, this.sun.target, this.lamp, this.sky.mesh);

    this.terrain = buildTerrain();
    this.scene.add(this.terrain.group);
    const blank = document.createElement("canvas");
    blank.width = blank.height = 2;
    this.overlayU = { value: new THREE.CanvasTexture(blank) };
    this.installOverlay();

    const nearRoute = (x: number, z: number) => {
      for (const p of PADS) if (Math.max(Math.abs(x - toWorldX(p.x)), Math.abs(z - toWorldZ(p.y))) < 3.8) return true;
      if (Math.abs(z - COUNTY_Z) < 1.3) return true;
      if (Math.hypot(x - BATTERY_AT[0], z - BATTERY_AT[1]) < 3.4) return true;
      if (Math.hypot(x + 15, z - 34) < 2.6) return true;
      return false;
    };
    this.veg = scatterVegetation(this.terrain, nearRoute, this.mobile);
    for (const m of this.veg.meshes) this.scene.add(m);
    this.scene.add(fence(this.terrain, GATE_X));
    this.scene.add(powerLine(this.terrain, COUNTY_Z + 1.4));
    const county = new Road(this.terrain, [[-BLOCK, COUNTY_Z], [BLOCK, COUNTY_Z]], 1.15, PALETTE.asphalt, 0.05, true);
    this.scene.add(county.mesh);
    this.windmill = windmill(this.terrain, -15, 34);
    this.scene.add(this.windmill.group);
    this.herd = herd(this.terrain, -13, 32, 6);
    this.scene.add(this.herd.group);
    this.hawk = hawk(-38, -36, 14);
    this.scene.add(this.hawk.group);
    for (const o of OFFSETS) this.scene.add(plugMarker(this.terrain, toWorldX(o.x), toWorldZ(o.y)));
    this.scene.add(plaque(["CAPROCK DRAW UNIT", "ECTOR COUNTY, TEXAS  ·  WOLFCAMP TREND  ·  1988"]));
    this.table.add(buildTable(), mapTitle());
    this.scene.add(this.table);
    this.labelTex = stencilLabel("BLACK GOLD PETROLEUM CO.");

    for (const p of PADS) {
      const x = toWorldX(p.x), z = toWorldZ(p.y), y = this.terrain.heightAt(x, z);
      const st = stakes(this.terrain, x, z);
      const pick = new THREE.Mesh(new THREE.BoxGeometry(6, 3, 6), new THREE.MeshBasicMaterial({ visible: false }));
      pick.position.set(x, y + 1, z);
      pick.userData.pad = p.id;
      this.scene.add(st, pick);
      this.pads.set(p.id, { id: p.id, x, z, y, stakes: st, pick });
    }

    const ringGeo = new THREE.RingGeometry(3.34, 3.45, 64);
    ringGeo.rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffe3a6, transparent: true, opacity: 0.85, depthWrite: false }));
    this.ring.visible = false;
    this.scene.add(this.ring);

    this.preview = this.makeLine(0xffd27a, 3, true);
    this.previewCurve = this.makeLine(0xfff0cf, 2, true);
    this.setback = this.makeLine(0xd8504a, 1.6, true);
    this.scene.add(this.preview, this.previewCurve, this.setback);
    this.preview.visible = this.previewCurve.visible = this.setback.visible = false;
    this.drapeSetback();

    this.dust = new Dust(this.mobile ? 160 : 240);
    this.scene.add(this.dust.points);
    this.traffic = new Traffic(this.terrain, this.dust);
    this.scene.add(this.traffic.group);

    this.reflectSky();
    this.adopt(this.scene);
    this.resize();
    this.applyLight();
    // Compiled behind the title, so the ground opens without a hitch.
    this.renderer.compile(warmRock(), this.camera);
  }

  // ── Light

  /** Ease to another hour of the day. */
  setMood(name: MoodName, seconds?: number): void {
    this.light.to(name, seconds);
  }

  /** A small picture of the sky for bright metal and water to reflect: drawn once, at start. */
  private reflectSky(): void {
    const day = new Light("afternoon"), sky = new Sky(), s = new THREE.Scene();
    sky.set(day.now, 0, 0);
    s.add(sky.mesh);
    const gen = new THREE.PMREMGenerator(this.renderer);
    const env = gen.fromScene(s, 0.02, 0.1, 10).texture;
    gen.dispose();
    FLAT_METAL.envMap = env;
    this.scene.traverse((o) => {
      if (o.name === "pond" || o.name === "plaque" || o.name === "plinth") o.traverse((c) => { const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m) m.envMap = env; });
    });
  }

  private applyLight(): void {
    const m = this.light.now;
    this.sun.color.copy(m.sun);
    this.sun.intensity = m.sunI;
    this.hemi.color.copy(m.skyFill);
    this.hemi.groundColor.copy(m.groundFill);
    this.hemi.intensity = m.fillI * 1.35;
    (this.scene.fog as THREE.Fog).color.copy(m.haze);
    this.scene.environmentIntensity = 1;
    const lum = m.mid.r * 0.3 + m.mid.g * 0.5 + m.mid.b * 0.2;
    setLamps(m.lamps, 0.15 + Math.min(1, lum * 2));
    this.dust.light(m.sun, m.sunI, m.skyFill, m.fillI);
    ROCK.uDay.value.copy(m.sun).multiplyScalar(m.sunI * 0.2).add(this.dayFill.copy(m.skyFill).multiplyScalar(m.fillI * 0.3));
  }
  private dayFill = new THREE.Color();

  /**
   * The shadow map covers what the camera is looking at and no more, so a rig up close gets the same
   * texels the whole lease gets from afar. It moves in whole texels, and (on phones) redraws every
   * second frame: the shadows of slow iron don't need more.
   */
  private fitShadow(): void {
    const focus = this.controls.target, dist = this.camera.position.distanceTo(focus);
    const wide = Math.max(1, this.camera.aspect * 0.9);
    const want = Math.min(76, Math.max(11, dist * Math.tan((this.camera.fov * Math.PI) / 360) * 1.75 * wide));
    const r = Math.exp(Math.ceil(Math.log(want) * 5) / 5);
    const step = (r * 2) / this.sun.shadow.mapSize.x * 8;
    const c = this.scratch.set(r > 60 ? 0 : focus.x, 0, r > 60 ? 0 : focus.z);
    c.set(Math.round(c.x / step) * step, 0, Math.round(c.z / step) * step);
    const moved = r !== this.shadowR || c.distanceToSquared(this.shadowAt) > 1e-6;
    if (moved) {
      this.shadowR = r;
      this.shadowAt.copy(c);
      const sc = this.sun.shadow.camera;
      sc.left = sc.bottom = -r;
      sc.right = sc.top = r;
      sc.updateProjectionMatrix();
            this.sun.target.position.copy(c);
    }
    // The lower the sun, the further a texel of shadow smears along the ground.
    this.sun.shadow.normalBias = (0.01 + (this.shadowR / this.sun.shadow.mapSize.x) * 1.9) * Math.min(4, 0.55 / Math.max(0.08, this.light.now.dir.y));
    this.sun.position.copy(this.shadowAt).addScaledVector(this.light.now.dir, 125);
    this.frameN++;
    if (!this.underground && (moved || !this.mobile || this.frameN % 2 === 0)) this.renderer.shadowMap.needsUpdate = true;
  }

  // ── The title: a neighbour's lease at sundown

  showTitle(): void {
    const g = new THREE.Group();
    const jack = new Pumpjack(0.6, 0.8), rig = new Rig();
    const at = (o: THREE.Object3D, x: number, z: number, ry: number, s: number) => {
      o.position.set(x, this.terrain.heightAt(x, z), z);
      o.rotation.y = ry;
      o.scale.setScalar(s);
      g.add(o);
    };
    at(jack.group, 2.6, -14.6, 0.98, 1.35);
    at(rig.group, -14.6, -17.6, 0.7, 1.45);
    rig.setRaise(1);
    this.adopt(g);
    this.scene.add(g);
    this.stage = { group: g, jack, rig };
    this.veg.hide([[2.6, -14.6], [2.61, -14.6]], 2.4);
    this.veg.hide([[2.6, -14.6], [16, -8.6]], 1.6);
    this.resize();
    this.light = new Light("sunset");
    this.flying = true;
    this.controls.enabled = false;
  }

  /** Strike the title's set and hand the camera back, high over the lease. */
  hideTitle(): void {
    if (!this.stage) {
      this.light = new Light("afternoon");
      this.applyLight();
      return;
    }
    this.scene.remove(this.stage.group);
    this.stage = null;
    this.veg.restore();
    this.resize();
    this.flying = false;
    this.controls.enabled = true;
    this.fromTitle = true;
    this.controls.target.set(0, 0, 2);
    this.camera.position.copy(HOME_DIR).multiplyScalar(this.fitDistance(50, 24) * 1.5).add(this.controls.target);
    this.light = new Light("sunset");
    this.setMood("afternoon", 4.5);
  }

  /** The title's camera: low in the brush, drifting, the sun going down behind the mesa. */
  private titleCamera(): void {
    const tall = this.camera.aspect < 0.8, t = this.time * 0.05;
    const x = (tall ? 15.4 : 11.8) + Math.sin(t) * 0.5, z = (tall ? -9 : -8.6) + Math.cos(t * 0.8) * 0.5;
    this.camera.position.set(x, this.terrain.heightAt(x, z) + 1 + 0.1 * Math.sin(t * 1.3), z);
    // The jack stands right of centre, the rig left of it, and the horizon low: the sky is the title's.
    const jack = this.stage!.jack.group.position;
    const az = Math.atan2(jack.z - z, jack.x - x) - (tall ? 0.04 : 0.23), up = tall ? 0.18 : 0.14;
    this.controls.target.set(x + Math.cos(az) * 10, this.camera.position.y + up * 10, z + Math.sin(az) * 10);
    this.camera.lookAt(this.controls.target);
  }

  // ── A well on test

  /** Flare a well's first gas beside the rig: `k` 0 puts it out. */
  flareTest(id: string, k: number): void {
    if (k > 0 && !this.test) {
      const p = this.pads.get(id)!;
      const flame = new Flame(3.6);
      const x = p.x + 3.6, z = p.z + 2.6;
      flame.mesh.position.set(x, this.terrain.heightAt(x, z) + 0.1, z);
      flame.strength = 0;
      this.scene.add(flame.mesh);
      this.test = { flame, k: 0, want: k };
    } else if (this.test) this.test.want = k;
  }

  private updateLamp(dt: number): void {
    const t = this.test;
    if (t) {
      t.k += (t.want - t.k) * Math.min(1, dt * 1.8);
      t.flame.strength = t.k;
      t.flame.update(dt);
      if (t.want === 0 && t.k < 0.02) {
        this.scene.remove(t.flame.mesh);
        t.flame.mesh.geometry.dispose();
        (t.flame.mesh.material as THREE.Material).dispose();
        this.test = null;
      }
    }
    // The one real lamp goes to whatever is burning brightest: a flare, else the working rig, else the battery.
    const rig = this.stage?.rig.group ?? [...this.pads.values()].find((p) => p.rig)?.rig?.group;
    if (this.test) {
      this.lamp.position.copy(this.test.flame.mesh.position).setY(this.test.flame.mesh.position.y + 1.6);
      this.lamp.color.setHex(0xff8a3a);
      this.lamp.intensity = this.test.k * 60 * (0.85 + 0.15 * Math.sin(this.time * 17) * Math.sin(this.time * 7.3));
    } else if (rig) {
      this.lamp.position.copy(rig.position).setY(rig.position.y + 3.1);
      this.lamp.color.setHex(0xffc685);
      this.lamp.intensity = LAMPS.value * 42;
    } else if (this.battery) {
      this.lamp.position.copy(Battery.FLARE).multiplyScalar(this.battery.group.scale.x).add(this.battery.group.position).setY(this.battery.group.position.y + 2.6);
      this.lamp.color.setHex(0xff9a4a);
      this.lamp.intensity = (2 + LAMPS.value * 14) * (0.85 + 0.15 * Math.sin(this.time * 13));
    } else this.lamp.intensity = 0;
  }

  // ── Setup helpers

  private makeLine(color: number, width: number, dashed: boolean): Line2 {
    const m = new LineMaterial({ color, linewidth: width, dashed, dashSize: 0.8, gapSize: 0.5, worldUnits: false, transparent: true, depthTest: true });
    this.lineMats.push(m);
    const l = new Line2(new LineGeometry(), m);
    l.frustumCulled = false;
    l.renderOrder = 3;
    return l;
  }

  private drape(l: Line2, pts: [number, number][], lift = 0.14): void {
    const flat: number[] = [];
    for (const [x, z] of pts) flat.push(x, this.terrain.heightAt(x, z) + lift, z);
    if (flat.length < 6) {
      l.visible = false;
      return;
    }
    const g = new LineGeometry();
    g.setPositions(flat);
    l.geometry.dispose();
    l.geometry = g;
    l.computeLineDistances();
  }

  private drapeSetback(): void {
    const s = (LEASE_HALF_FT - SETBACK_FT) / FT;
    this.drape(this.setback, densify([[-s, -s], [s, -s], [s, s], [-s, s], [-s, -s]], 0.8), 0.12);
  }

  /** Every world material is clipped by the cut plane when the section is open. */
  private adopt(root: THREE.Object3D): void {
    root.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!mat) return;
      for (const m of Array.isArray(mat) ? mat : [mat]) {
        if (m instanceof LineMaterial) continue;
        if (!m.clippingPlanes || m.clippingPlanes.length === 0) {
          m.clippingPlanes = [this.cutPlane];
          m.needsUpdate = true;
        }
      }
    });
  }

  private installOverlay(): void {
    const mesh = this.terrain.group.getObjectByName("terrain") as THREE.Mesh;
    const mat = mesh.material as THREE.MeshLambertMaterial;
    const tex = this.overlayU;
    const k = this.overlayK, ripple = this.rippleR;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uOverlay = tex;
      sh.uniforms.uOverlayK = k;
      sh.uniforms.uRipple = ripple;
      sh.uniforms.uNoise = NOISE;
      sh.uniforms.uTime = TIME;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", `#include <common>${LAND_GLSL.vertex}`)
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWorld = position; vMat = aMat; vTone = aTone;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>${LAND_GLSL.fragment}\nuniform sampler2D uOverlay;\nuniform float uOverlayK;\nuniform float uRipple;`)
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = bumpNormal(-vViewPosition, normal, gH, 1.6);")
        .replace(
          "#include <color_fragment>",
          `diffuseColor.rgb = land();
          vec2 ouv = vec2(vWorld.x / ${(LEASE * 2).toFixed(1)} + 0.5, 0.5 - vWorld.z / ${(LEASE * 2).toFixed(1)});
          vec4 ov = texture2D(uOverlay, ouv);
          // Printed on the land, not floated over it: the ground's grain shows through the ink.
          diffuseColor.rgb = mix(diffuseColor.rgb, ov.rgb * (0.62 + 0.9 * dot(diffuseColor.rgb, vec3(0.4))), ov.a * uOverlayK);
          if (uRipple > 0.0) {
            float rd = length(vWorld.xz) - uRipple;
            diffuseColor.rgb += vec3(1.0, 0.85, 0.55) * (0.75 * exp(-rd * rd * 1.4) + 0.3 * exp(-pow(rd + 2.6, 2.0) * 2.0) + 0.16 * exp(-pow(rd + 5.0, 2.0) * 2.0)) * step(abs(vWorld.x), ${LEASE.toFixed(1)}) * step(abs(vWorld.z), ${LEASE.toFixed(1)});
          }`,
        );
    };
    mat.needsUpdate = true;
  }

  // ── Survey map

  /** Paint the company's picture of the pay (quality × thickness) and the fault if seismic has found it. */
  paintSurvey(seed: string, k: Knowledge): void {
    const S = 256;
    const cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const x = cv.getContext("2d")!;
    const img = x.createImageData(S, S);
    const g = ground(seed);
    const v = new Float32Array(S * S);
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        const fx = ((i + 0.5) / S - 0.5) * LEASE_HALF_FT * 2, fy = (0.5 - (j + 0.5) / S) * LEASE_HALF_FT * 2;
        v[j * S + i] = prognosedQuality(g, k, fx, fy) * (prognosedThickness(g, k, fx, fy) / 44);
      }
    }
    const ramp = [
      [0.0, [96, 104, 104]], [0.35, [150, 140, 110]], [0.55, [226, 186, 104]], [0.75, [222, 120, 48]], [1.0, [164, 36, 22]],
    ] as const;
    const colorOf = (t: number): [number, number, number] => {
      t = Math.min(1, Math.max(0, t));
      for (let r = 1; r < ramp.length; r++) {
        const [t1, c1] = ramp[r]!, [t0, c0] = ramp[r - 1]!;
        if (t <= t1) {
          const f = (t - t0) / (t1 - t0);
          return [c0[0] + (c1[0] - c0[0]) * f, c0[1] + (c1[1] - c0[1]) * f, c0[2] + (c1[2] - c0[2]) * f];
        }
      }
      return [158, 40, 26];
    };
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        const val = v[j * S + i]!;
        const [r, gg, b] = colorOf(val * 1.05);
        const band = Math.floor(val * 10);
        const edge = (i + 1 < S && Math.floor(v[j * S + i + 1]! * 10) !== band) || (j + 1 < S && Math.floor(v[(j + 1) * S + i]! * 10) !== band);
        const o = (j * S + i) * 4;
        // Lean rock barely tinted, the sweet spots glowing: the land stays visible under the map.
        const t = Math.min(1, Math.max(0, (val - 0.3) / 0.5));
        const alpha = 0.12 + 0.72 * t * t * (3 - 2 * t);
        img.data[o] = edge ? 60 : r;
        img.data[o + 1] = edge ? 34 : gg;
        img.data[o + 2] = edge ? 20 : b;
        img.data[o + 3] = Math.round(255 * (edge ? Math.max(0.35, alpha) : alpha));
      }
    }
    x.putImageData(img, 0, 0);
    if (k.seismic) {
      // The interpreted fault trace, dashed, on the downthrown side.
      x.strokeStyle = "rgba(30,18,10,0.9)";
      x.lineWidth = 2.2;
      x.setLineDash([7, 5]);
      x.beginPath();
      let started = false;
      for (let j = 0; j < S; j += 2) {
        for (let i = 0; i < S - 1; i++) {
          const fx = ((i + 0.5) / S - 0.5) * LEASE_HALF_FT * 2, fy = (0.5 - (j + 0.5) / S) * LEASE_HALF_FT * 2;
          const fx2 = ((i + 1.5) / S - 0.5) * LEASE_HALF_FT * 2;
          if (Math.sign(faultSide(g, fx, fy) - 90) !== Math.sign(faultSide(g, fx2, fy) - 90)) {
            if (!started) { x.moveTo(i, j); started = true; } else x.lineTo(i, j);
          }
        }
      }
      x.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    this.overlayU.value.dispose();
    this.overlayU.value = tex;
  }

  showSurvey(on: boolean): void {
    this.tween(0.6, (f) => { this.overlayK.value = on ? Math.max(this.overlayK.value, f) : Math.min(this.overlayK.value, 1 - f); });
  }

  /** The seismic crew's sweep: a ring of light rolling out across the lease. */
  shootSeismic(done: () => void): void {
    const route = (x0: number): Route => [[x0, 44], [x0, -36], [x0 + 3, -36], [x0 + 3, 36]];
    for (const [i, x0] of [-28, -6, 16].entries()) {
      setTimeout(() => this.traffic.drive("vibe", route(x0), { speed: 7.5 }), i * 450);
    }
    this.tween(5.2, (f) => { this.rippleR.value = f >= 1 ? -1 : f * 62; }, () => { this.rippleR.value = -1; done(); });
  }

  // ── Selection and planning

  pickPad(clientX: number, clientY: number): string | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hits = ray.intersectObjects([...this.pads.values()].map((p) => p.pick));
    return (hits[0]?.object.userData.pad as string | undefined) ?? null;
  }

  select(id: string | null): void {
    if (!id) {
      this.ring.visible = false;
      return;
    }
    const p = this.pads.get(id)!;
    this.ring.visible = true;
    this.ring.position.set(p.x, p.y + 0.12, p.z);
  }

  showPlan(plan: Plan | null): void {
    this.preview.visible = this.previewCurve.visible = this.setback.visible = !!plan;
    if (!plan) return;
    const a = (plan.azi * Math.PI) / 180;
    const p = this.pads.get(plan.pad.id)!;
    const dx = Math.sin(a), dz = -Math.cos(a);
    const r = PLAN_RADIUS / FT, end = r + plan.reach / FT;
    const seg = (from: number, to: number): [number, number][] => {
      const out: [number, number][] = [];
      for (let s = from; s <= to + 1e-6; s += 0.5) out.push([p.x + dx * s, p.z + dz * s]);
      return out;
    };
    this.drape(this.previewCurve, seg(0, r), 0.2);
    this.drape(this.preview, seg(r, end), 0.2);
    this.preview.visible = plan.reach > 50;
  }

  /**
   * Distance at which a region `w` units across and `h` units deep (as seen from above, at the
   * camera's tilt) fits in the part of the screen the HUD leaves open, at any aspect ratio.
   */
  fitDistance(w: number, h: number): number {
    const H = this.viewH;
    const open = Math.max(0.3, (H - this.frame.top - this.frame.bottom) / H);
    const tanV = Math.tan(((this.camera.fov * Math.PI) / 180) / 2);
    const wide = Math.max(0.4, (this.viewW - this.frame.left) / this.viewW);
    return Math.max(w / (tanV * this.camera.aspect * wide), h / (tanV * open));
  }

  /** Fly to look at a point, fitting a region `w` × `h` units around it. */
  focus(x: number, z: number, w = 14, h = 9, dur = 1.4): void {
    const y = this.terrain.heightAt(x, z);
    const target = new THREE.Vector3(x, y, z);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    if (this.fromTitle) dir.copy(HOME_DIR);
    this.fromTitle = false;
    if (dir.y < 0.45) dir.y = 0.55;
    dir.normalize();
    this.flyTo(target, target.clone().add(dir.multiplyScalar(this.fitDistance(w, h))), dur);
  }

  overview(dur = 1.6): void {
    const dir = HOME_DIR.clone();
    this.flyTo(new THREE.Vector3(0, 0, 2), dir.multiplyScalar(this.fitDistance(50, 24)).add(new THREE.Vector3(0, 0, 2)), dur);
  }

  private flyTo(target: THREE.Vector3, pos: THREE.Vector3, dur: number, done?: () => void): void {
    const t0 = this.controls.target.clone(), p0 = this.camera.position.clone();
    this.flying = true;
    this.controls.enabled = false;
    this.tween(dur, (f) => {
      const e = easeInOut(f);
      this.controls.target.lerpVectors(t0, target, e);
      this.camera.position.lerpVectors(p0, pos, e);
      // A gentle arc up and over.
      this.camera.position.y += Math.sin(Math.PI * e) * 6;
    }, () => {
      this.flying = false;
      this.controls.enabled = true;
      done?.();
    });
  }

  // ── Building the field

  /** The lease road and the caliche pad, laid out (not yet grown). */
  private roadAndPad(id: string): { road: Road; pad: THREE.Mesh } {
    const p = this.pads.get(id)!;
    const road = Road.caliche(this.terrain, PAD_ROUTES[id]!);
    this.adopt(road.mesh);
    this.scene.add(road.mesh);
    p.road = road;
    this.veg.clear(road.points, 0.8);
    this.veg.clear([[p.x - 3, p.z - 3], [p.x + 3, p.z + 3], [p.x - 3, p.z + 3], [p.x + 3, p.z - 3]], 3.2);
    // The pad: packed caliche, graded square, tracked up, spilling a little at the edges.
    const padGeo = new THREE.BoxGeometry(6.6, 0.12, 6.6);
    const padMat = new THREE.MeshStandardMaterial({ color: 0xe6d2a6, roughness: 1, transparent: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    padMat.onBeforeCompile = (sh) => {
      sh.uniforms.uNoise = NOISE;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vPd;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvPd = position.xz;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vPd;\nuniform sampler2D uNoise;").replace("#include <color_fragment>", `
        vec4 n1 = texture2D(uNoise, vPd * 0.11), n2 = texture2D(uNoise, vPd * 0.7);
        vec2 q = abs(vPd) - 2.35;
        float edge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) + (n1.r - 0.5) * 0.9 + (n2.g - 0.5) * 0.3;
        diffuseColor.a = 1.0 - smoothstep(0.12, 0.5, edge);
        float track = smoothstep(0.05, 0.0, abs(texture2D(uNoise, vec2(vPd.x * 0.02 + 0.3, vPd.y * 0.05)).r - 0.5));
        float oil = smoothstep(0.62, 0.72, n1.r + (n2.r - 0.5) * 0.2) * smoothstep(2.0, 0.3, length(vPd));
        diffuseColor.rgb *= (0.80 + 0.34 * n2.g) * (1.0 - 0.14 * track) * (1.0 - 0.45 * oil);`);
    };
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(p.x, p.y - 0.02, p.z);
    pad.receiveShadow = true;
    this.adopt(pad);
    this.scene.add(pad);
    p.pad = pad;
    return { road, pad };
  }

  buildRoad(id: string, dur: number, done: () => void): void {
    const { road, pad } = this.roadAndPad(id);
    road.setGrowth(0);
    pad.scale.set(0.01, 1, 0.01);
    this.tween(dur, (f) => {
      road.setGrowth(f);
      const s = clamp01((f - 0.6) / 0.4);
      pad.scale.set(Math.max(0.01, s), 1, Math.max(0.01, s));
    }, done);
    // Dozer dust along the growing road.
    let last = 0;
    this.tween(dur, (f) => {
      const i = Math.floor(f * (road.points.length - 1));
      if (i !== last) {
        last = i;
        const [x, z] = road.points[i]!;
        this.dust.emit(x, this.terrain.heightAt(x, z), z);
      }
    });
  }

  /** The rig moves in on trucks, then the mast goes up. */
  rigUp(id: string, done: () => void): void {
    const p = this.pads.get(id)!;
    p.stakes.visible = false;
    this.setMood("sunset", 9);
    const approach: Route = [[-52, COUNTY_Z], [GATE_X - 1, COUNTY_Z], ...PAD_ROUTES[id]!.slice(0)];
    const route: Route = [...approach, [p.x, p.z]];
    let arrived = 0;
    const kinds = ["flatbed", "flatbed", "flatbed", "pickup"] as const;
    kinds.forEach((kind, i) => {
      setTimeout(() => {
        this.traffic.drive(kind, route, {
          speed: 9,
          arrived: () => {
            arrived++;
            if (arrived === kinds.length - 1) this.raiseRig(p, done);
          },
          removeOnEnd: true,
          returns: kind !== "pickup",
          dwell: 1.4,
        });
      }, i * 650);
    });
  }

  private newRig(p: PadView): Rig {
    const rig = new Rig();
    rig.group.position.set(p.x, p.y, p.z);
    rig.group.rotation.y = -Math.PI / 2 + 0.35;
    this.adopt(rig.group);
    this.scene.add(rig.group);
    p.rig = rig;
    return rig;
  }

  private raiseRig(p: PadView, done: () => void): void {
    const rig = this.newRig(p);
    rig.group.scale.setScalar(0.01);
    this.tween(0.6, (f) => rig.group.scale.setScalar(Math.max(0.01, easeOutBack(f))));
    setTimeout(() => this.tween(2.6, (f) => rig.setRaise(f), done), 700);
  }

  /** Rig down; then a producing well's pumpjack and flowline, or a plugged hole's marker. */
  finishWell(id: string, producing: boolean, done: () => void): void {
    const p = this.pads.get(id)!;
    const rig = p.rig;
    if (rig) {
      this.tween(1.6, (f) => rig.setRaise(1 - f), () => {
        this.tween(0.5, (f) => rig.group.scale.setScalar(Math.max(0.001, 1 - f)), () => {
          this.scene.remove(rig.group);
          p.rig = undefined;
        });
        const back: Route = [[p.x, p.z], ...[...PAD_ROUTES[id]!].reverse(), [GATE_X - 1, COUNTY_Z], [52, COUNTY_Z]];
        for (let i = 0; i < 3; i++) setTimeout(() => this.traffic.drive("flatbed", back, { speed: 9 }), i * 600);
        if (producing) this.placeJack(p, done);
        else this.plug(p, done);
      });
    } else if (producing) this.placeJack(p, done);
    else this.plug(p, done);
  }

  private newJack(p: PadView): THREE.Group {
    const jack = new Pumpjack(p.x * 0.7, 0.85 + Math.abs((p.x * 13.7) % 0.3));
    const grp = new THREE.Group();
    grp.add(jack.group);
    grp.position.set(p.x - 1.4, p.y, p.z + 0.3);
    grp.rotation.y = 0.35;
    this.adopt(grp);
    this.scene.add(grp);
    p.jack = jack;
    p.jackGroup = grp;
    return grp;
  }

  private placeJack(p: PadView, done: () => void): void {
    const grp = this.newJack(p);
    grp.scale.setScalar(0.01);
    if (p.pad) this.tween(0.8, (f) => p.pad!.scale.set(1 - 0.25 * f, 1, 1 - 0.25 * f));
    setTimeout(() => this.tween(0.9, (f) => grp.scale.setScalar(Math.max(0.01, easeOutBack(f) * 1.6)), () => {
      this.ensureBattery(() => this.layFlowline(p, done));
    }), 600);
  }

  private newPlug(p: PadView): THREE.Mesh {
    const b = new Baker();
    b.cyl(0x6c6a66, 0.08, 0.28, 0, 0.14, 0, 6);
    b.cyl(0x6c6a66, 0.12, 0.05, 0, 0.29, 0, 6);
    b.box(0x5e4a38, 0.05, 0.7, 0.05, 0.5, 0.35, 0);
    b.box(0xe9e0cc, 0.42, 0.24, 0.02, 0.5, 0.64, 0);
    const m = b.mesh();
    m.position.set(p.x, p.y, p.z);
    this.adopt(m);
    this.scene.add(m);
    p.plugged = m;
    return m;
  }

  private plug(p: PadView, done: () => void): void {
    const m = this.newPlug(p);
    m.scale.setScalar(0.01);
    this.tween(0.8, (f) => m.scale.setScalar(Math.max(0.01, easeOutBack(f) * 1.3)), done);
  }

  private ensureBattery(done: () => void, instant = false): void {
    if (this.battery) return done();
    const road = Road.caliche(this.terrain, BATTERY_ROUTE);
    this.adopt(road.mesh);
    this.scene.add(road.mesh);
    this.batteryRoad = road;
    this.veg.clear(road.points, 0.8);
    const bat = new Battery(this.labelTex);
    const [x, z] = BATTERY_AT;
    bat.group.position.set(x, this.terrain.heightAt(x, z), z);
    bat.group.scale.setScalar(0.01);
    this.adopt(bat.group);
    this.scene.add(bat.group);
    this.battery = bat;
    if (instant) {
      bat.group.scale.setScalar(1);
      return done();
    }
    this.tween(1.2, (f) => { road.setGrowth(f); bat.group.scale.setScalar(Math.max(0.01, easeOutBack(clamp01((f - 0.3) / 0.7)))); }, done);
  }

  private layFlowline(p: PadView, done: () => void, instant = false): void {
    // Along the lease road, a little to one side, to the battery.
    const route = densify([...PAD_ROUTES[p.id]!].reverse().slice(0, -2).concat([BATTERY_AT]), 0.4);
    const pts = [new THREE.Vector3(p.x - 0.2, p.y + 0.12, p.z + 0.4), ...route.map(([x, z]) => new THREE.Vector3(x + 0.45, this.terrain.heightAt(x + 0.45, z) + 0.07, z + 0.2))];
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.TubeGeometry(curve, Math.min(400, pts.length * 2), 0.045, 5, false);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x2f2d2b, roughness: 0.6, metalness: 0.3 }));
    mesh.castShadow = true;
    this.adopt(mesh);
    this.scene.add(mesh);
    p.flowline = mesh;
    const total = geo.index ? geo.index.count : geo.getAttribute("position").count;
    if (instant) return done();
    this.tween(1.6, (f) => geo.setDrawRange(0, Math.floor((total * f) / 6) * 6), done);
  }

  /**
   * Put a pad's works on the lease at once, as a saved company left them: the road and pad, and the
   * rig on it, or the pumpjack, flowline and battery, or a plugged hole's marker. No trucks, no tweens.
   */
  restorePad(id: string, state: "rig" | "producing" | "plugged"): void {
    const p = this.pads.get(id)!;
    if (p.road) return;
    this.roadAndPad(id);
    p.stakes.visible = false;
    if (state === "rig") {
      this.newRig(p).setRaise(1);
    } else if (state === "producing") {
      this.newJack(p).scale.setScalar(1.6);
      p.pad!.scale.set(0.75, 1, 0.75);
      this.ensureBattery(() => this.layFlowline(p, () => {}, true), true);
    } else {
      this.newPlug(p).scale.setScalar(1.3);
    }
  }

  /** Pull back to take in a pad and the battery together. */
  showField(id: string): void {
    const p = this.pads.get(id)!;
    const [bx, bz] = BATTERY_AT;
    const cx = (p.x + bx) / 2, cz = (p.z + bz) / 2;
    const span = Math.hypot(p.x - bx, p.z - bz);
    this.focus(cx, cz, span / 2 + 9, span / 3 + 7, 1.8);
  }

  /** A tanker run to the battery: the field's heartbeat. */
  tankerRun(): void {
    if (!this.battery) return;
    const east = Math.random() < 0.5;
    const route: Route = [[east ? 52 : -52, COUNTY_Z], [GATE_X + (east ? 1 : -1), COUNTY_Z], ...BATTERY_ROUTE.slice(1)];
    this.traffic.drive("tanker", route, { speed: 7, returns: true, dwell: 3 });
  }

  countyTraffic(): void {
    const east = Math.random() < 0.5;
    this.traffic.drive("pickup", [[east ? 52 : -52, COUNTY_Z + (east ? -0.28 : 0.28)], [east ? -52 : 52, COUNTY_Z + (east ? -0.28 : 0.28)]], { speed: 11 });
  }

  setBatteryLabel(tex: THREE.CanvasTexture): void {
    this.labelTex = tex;
  }

  // ── The cutaway

  openSection(seed: string, k: Knowledge, plan: Plan, done: () => void): Cutaway {
    const p = this.pads.get(plan.pad.id)!;
    const cut = new Cutaway(seed, k, plan, this.terrain, p.y);
    this.cutaway = cut;
    this.scene.add(cut.group);
    this.cutOffset = 70;
    cut.updatePlane(this.cutOffset);
    this.cutPlane.copy(cut.plane);
    this.controls.enabled = false;
    this.flying = true;
    // Side-on, at the pad, then the slice sweeps in.
    const az = (plan.azi * Math.PI) / 180;
    const along = new THREE.Vector3(Math.sin(az), 0, -Math.cos(az));
    const side = new THREE.Vector3(0, 0, 1).applyQuaternion(cut.group.quaternion);
    const target = new THREE.Vector3(p.x, p.y - 4, p.z).add(along.clone().multiplyScalar(4));
    const pos = target.clone().add(side.clone().multiplyScalar(46)).add(new THREE.Vector3(0, 9, 0));
    const t0 = this.controls.target.clone(), p0 = this.camera.position.clone();
    this.tween(1.5, (f) => {
      const e = easeInOut(f);
      this.controls.target.lerpVectors(t0, target, e);
      this.camera.position.lerpVectors(p0, pos, e);
    }, () => {
      this.tween(1.3, (f) => {
        this.cutOffset = 70 * (1 - easeInOut(f));
        cut.updatePlane(this.cutOffset);
        this.cutPlane.copy(cut.plane);
      }, () => {
        this.sectionView.init = false;
        // Rigs drill round the clock: by the time she's making hole it is dark, and the derrick is lit.
        this.setMood("night", 6);
        done();
      });
    });
    return cut;
  }

  closeSection(done: () => void): void {
    const cut = this.cutaway;
    if (!cut) return done();
    this.setMood("dawn", 0.5);
    this.tween(1.0, (f) => {
      cut.updatePlane(70 * easeInOut(f));
      this.cutPlane.copy(cut.plane);
    }, () => {
      this.cutPlane.set(new THREE.Vector3(0, 1, 0), 1e6);
      this.setUnderground(false);
      this.scene.remove(cut.group);
      cut.dispose();
      this.cutaway = null;
      this.flying = false;
      this.controls.enabled = true;
      done();
    });
  }

  /** Follow the bit: wide in the vertical, close in the curve and lateral. */
  followBit(d: Drill, phase: "vertical" | "curve" | "lateral", dt: number, surface = false): void {
    const cut = this.cutaway;
    if (!cut) return;
    cut.update(d, dt);
    // The window we want to see must fit in the part of the screen the HUD leaves open.
    const H = this.viewH;
    const open = Math.max(0.3, (H - this.insets.top - this.insets.bottom) / H);
    const want = surface ? 30 : phase === "vertical" ? 22 : phase === "curve" ? 8.5 : 4.2;
    const viewH = want / open;
    const shiftY = (viewH * (this.insets.bottom - this.insets.top)) / 2 / H;
    const aspect = this.camera.aspect;
    // Lead the bit into the open part of the screen: rock ahead of it, and the string behind it in view.
    const openH = viewH * open;
    const lead = phase === "vertical" ? new THREE.Vector2(0, -openH * 0.22) : phase === "curve" ? new THREE.Vector2(viewH * aspect * 0.1, -openH * 0.12) : new THREE.Vector2(viewH * aspect * 0.13, 0);
    const local = surface ? new THREE.Vector3(4, 3, 0) : new THREE.Vector3(d.h / FT + lead.x, -d.tvd / FT + lead.y - shiftY, 0);
    // Never look past the ends of the block.
    const [h0, h1] = cut.extent;
    const half = (viewH * aspect) / 2;
    local.x = h1 - h0 > 2 * half ? Math.min(h1 - half, Math.max(h0 + half, local.x)) : (h0 + h1) / 2;
    const target = local.clone().applyMatrix4(cut.group.matrixWorld);
    const fov = (this.camera.fov * Math.PI) / 180;
    const dist = viewH / 2 / Math.tan(fov / 2);
    const side = new THREE.Vector3(0, 0, 1).applyQuaternion(cut.group.quaternion);
    const pos = target.clone().add(side.multiplyScalar(dist)).add(new THREE.Vector3(0, surface ? dist * 0.35 : 0, 0));
    const sv = this.sectionView;
    if (!sv.init) {
      sv.target.copy(this.controls.target);
      sv.pos.copy(this.camera.position);
      sv.viewH = viewH;
      sv.init = true;
    }
    const k = 1 - Math.exp(-dt * 2.2);
    sv.target.lerp(target, k);
    sv.pos.lerp(pos, k);
    sv.viewH += (viewH - sv.viewH) * k;
    this.controls.target.copy(sv.target);
    this.camera.position.copy(sv.pos);
    if (this.shakeAmt > 0.01) {
      const s = this.shakeAmt * sv.viewH * 0.004;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
    }
    this.camera.lookAt(this.controls.target);
    cut.setZoom(sv.viewH, this.viewW, this.viewH);
    // Deep in the section the whole view is below the diorama's base: the sun's shadow map can't be
    // seen, so stop redrawing it (it is drawn fresh the moment the view comes back up).
    this.setUnderground(!surface && sv.target.y + sv.viewH * 0.75 < BLOCK_BOTTOM - 1);
  }

  private setUnderground(u: boolean): void {
    if (u === this.underground) return;
    this.underground = u;
  }

  setShake(s: number): void {
    this.shakeAmt = s;
  }

  rig(id: string): Rig | undefined {
    return this.pads.get(id)?.rig;
  }

  /** Screen position of a world point (for HTML labels), or null if behind the camera. */
  project(v: THREE.Vector3): { x: number; y: number } | null {
    const p = this.scratch.copy(v).project(this.camera);
    if (p.z > 1) return null;
    // The canvas fills the window; its size is cached on resize so labels never force a layout.
    return { x: ((p.x + 1) / 2) * this.viewW, y: ((1 - p.y) / 2) * this.viewH };
  }

  sectionToScreen(h: number, y: number): { x: number; y: number } | null {
    if (!this.cutaway) return null;
    return this.project(this.scratch2.set(h, y, 0).applyMatrix4(this.cutaway.group.matrixWorld));
  }

  get section(): Cutaway | null {
    return this.cutaway;
  }

  // ── Frame

  private tween(dur: number, step: (f: number) => void, done?: () => void): void {
    this.tweens.push({ t: 0, dur, step, ...(done ? { done } : {}) });
  }

  /** The real time since the last frame, for keeping the frame rate up. */
  pace(ms: number): void {
    const r = this.governor.frame(ms);
    if (r === null) return;
    this.renderer.setPixelRatio(r);
    this.resize();
  }

  resize(): void {
    const c = this.renderer.domElement;
    const w = c.clientWidth || innerWidth, h = c.clientHeight || innerHeight;
    this.viewW = w;
    this.viewH = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Keep the whole lease in frame on a tall phone.
    this.camera.fov = this.stage || w / h < 0.8 ? 44 : 32;
    this.camera.updateProjectionMatrix();
    for (const m of this.lineMats) m.resolution.set(w, h);
    POINT_SCALE.value = h * 0.9 * this.renderer.getPixelRatio();
  }

  update(dt: number, opts: { rotary?: number; block?: number; shake?: number; padId?: string } = {}): void {
    this.time += dt;
    for (const tw of [...this.tweens]) {
      tw.t += dt;
      const f = Math.min(1, tw.t / tw.dur);
      tw.step(f);
      if (f >= 1) {
        this.tweens.splice(this.tweens.indexOf(tw), 1);
        tw.done?.();
      }
    }
    TIME.value = this.time;
    if (this.stage) {
      this.stage.jack.update(dt);
      this.stage.rig.update(dt, 0.4, 0);
      this.stage.rig.setBlock(0.5 + 0.5 * Math.sin(this.time * 0.11));
      this.titleCamera();
    } else if (!this.flying && !this.cutaway) this.controls.update();
    this.windmill.update(dt);
    this.herd.update(dt, this.time);
    this.hawk.update(this.time);
    this.traffic.update(dt);
    this.dust.update(dt);
    this.battery?.update(dt);
    for (const p of this.pads.values()) {
      p.jack?.update(dt);
      if (p.rig) {
        const active = p.id === opts.padId;
        if (active && opts.block !== undefined) p.rig.setBlock(opts.block);
        p.rig.update(dt, active ? opts.rotary ?? 0 : 0, active ? opts.shake ?? 0 : 0);
      }
    }
    this.exhaust(dt, opts.padId);
    this.updateLamp(dt);
    if (this.light.update(dt)) this.applyLight();
    if (this.ring.visible) {
      const s = 1 + 0.04 * Math.sin(this.time * 3);
      this.ring.scale.set(s, 1, s);
      (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.3 * Math.sin(this.time * 3);
    }
    for (const m of this.lineMats) if (m.dashed) m.dashOffset = -this.time * 1.2;
    // Shift the picture clear of the sheet, up or across (the section frames itself instead).
    const across = this.cutaway || this.stage ? 0 : -this.frame.left / 2;
    this.offsetX += (across - this.offsetX) * Math.min(1, dt * 4);
    const want = this.cutaway ? 0 : (this.frame.bottom - this.frame.top) / 2;
    this.offsetY += (want - this.offsetY) * Math.min(1, dt * 4);
    const w = this.viewW, h = this.viewH;
    if (Math.abs(this.offsetY) + Math.abs(this.offsetX) > 0.5) this.camera.setViewOffset(w, h, this.offsetX, this.offsetY, w, h);
    else this.camera.clearViewOffset();
    // Haze scales with the view so a far phone camera doesn't drown the lease.
    const dist = this.camera.position.distanceTo(this.controls.target);
    const fog = this.scene.fog as THREE.Fog;
    fog.near = dist * 1.3;
    fog.far = dist * 3.6;
    const deep = this.cutaway ? clamp01((-this.controls.target.y - 9) / 8) : 0;
    this.sky.set(this.light.now, this.time, deep);
    this.table.visible = !this.underground;
    this.fitShadow();
    this.renderer.render(this.scene, this.camera);
  }

  /** The rig's engines, working: a breath of smoke from each stack. */
  private exhaust(dt: number, working?: string): void {
    this.smokeT += dt;
    if (this.smokeT < 0.16 || this.underground) return;
    this.smokeT = 0;
    const rig = this.stage?.rig ?? (working ? this.pads.get(working)?.rig : undefined);
    if (!rig) return;
    for (const [x, y, z] of Rig.STACKS) {
      const v = rig.group.localToWorld(this.scratch.set(x, y, z));
      this.dust.emit(v.x, v.y, v.z, 0.9, 0.3, 1);
    }
  }

  /** Set the clip plane directly (exposed for the section transition). */
  get clipActive(): boolean {
    return this.cutPlane.constant < 1e5;
  }
}

export { FLAT, FLAT_METAL };

/** Stencilled lettering for the tank battery. */
function stencilLabel(text: string): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 86;
  const x = cv.getContext("2d")!;
  x.fillStyle = "#eadfc6";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.font = "800 52px 'Big Shoulders Stencil Display', sans-serif";
  x.fillText(text, 256, 46, 500);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
