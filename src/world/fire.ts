/** Flame: one card that always faces the camera, burning in its shader. The flare stack, and a well on test. */
import * as THREE from "three";
import { NOISE } from "./noise";

const vert = /* glsl */ `
varying vec2 vUv;
uniform float uSize;
void main() {
  vUv = uv;
  // Upright, turned to the camera about its own foot.
  vec3 at = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float s = uSize * length(modelMatrix[1].xyz);
  vec3 to = cameraPosition - at;
  vec3 right = normalize(vec3(to.z, 0.0, -to.x) + 1e-5);
  vec3 up = normalize(mix(vec3(0.0, 1.0, 0.0), normalize(cross(to, right)), 0.35));
  vec3 p = at + (right * (uv.x - 0.5) * 0.95 + up * (uv.y - 0.08) * 1.55) * s;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const frag = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uNoise;
uniform float uT, uK;
void main() {
  vec2 p = vec2((vUv.x - 0.5) * 2.0, (vUv.y - 0.08) / 0.92);
  float y = max(p.y, 0.0);
  float n = texture2D(uNoise, vec2(p.x * 0.10 + 0.2, y * 0.16 - uT * 0.42)).r + (texture2D(uNoise, vec2(p.x * 0.3, y * 0.36 - uT * 0.9)).g - 0.5) * 0.5;
  float x = p.x + (n - 0.5) * 1.5 * y + 0.22 * y * y * sin(uT * 0.9);
  float w = 0.40 * pow(max(0.0, 1.0 - y), 0.62) * smoothstep(-0.03, 0.14, p.y) + 0.02;
  float body = smoothstep(w, w * 0.25, abs(x)) * smoothstep(1.0, 0.45, y + (0.5 - n) * 0.9) * step(0.0, p.y);
  float core = smoothstep(w * 0.6, 0.0, abs(x)) * smoothstep(0.72, 0.1, y);
  vec3 c = mix(vec3(0.95, 0.20, 0.03), vec3(1.0, 0.58, 0.14), body);
  c = mix(c, vec3(1.0, 0.93, 0.66), core);
  float halo = exp(-dot(p - vec2(0.0, 0.25), p - vec2(0.0, 0.25)) * 4.2) * 0.34 * smoothstep(1.0, 0.7, max(abs(p.x), abs(p.y * 1.05 - 0.05)));
  gl_FragColor = vec4((c * body * 1.25 + vec3(1.0, 0.42, 0.12) * halo) * uK, body * 0.55 * uK);
  #include <colorspace_fragment>
}`;

export class Flame {
  readonly mesh: THREE.Mesh;
  private u: { uNoise: typeof NOISE; uT: { value: number }; uK: { value: number }; uSize: { value: number } };

  constructor(size: number) {
    this.u = { uNoise: NOISE, uT: { value: Math.random() * 10 }, uK: { value: 1 }, uSize: { value: size } };
    const m = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, uniforms: this.u, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /** How hard it burns, 0..1. */
  set strength(k: number) {
    this.u.uK.value = Math.min(1, k * 1.4);
    this.mesh.scale.setScalar(Math.max(0.001, 0.35 + 0.65 * k));
    this.mesh.visible = k > 0.01;
  }

  update(dt: number): void {
    this.u.uT.value += dt;
  }
}
