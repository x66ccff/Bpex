// Procedural sky dome (HDR) + PMREM environment generation.
import * as THREE from 'three';
import { NOISE3 } from './glsl.js';
import { SUN_DIR, SUN_COLOR, SKY, FOG } from './config.js';

const v3 = (v) => `vec3(${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)})`;
const c3 = (c) => `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;

export function skyFragment(forEnv) {
  const fog = new THREE.Color(FOG.color);
  return /* glsl */ `
  varying vec3 vDir; uniform float uTime;
  ${NOISE3}
  const vec3 SUN = ${v3(SUN_DIR)};
  vec3 skyColor(vec3 d){
    float h = d.y;
    float hp = max(h, 0.);
    vec3 zen = ${c3(SKY.zenith)}, hor = ${c3(SKY.horizon)}, fogc = ${c3(fog)};
    float mu = dot(d, SUN);
    // base gradient with a thick warm haze band at the horizon
    vec3 col = mix(hor, zen, pow(smoothstep(-0.02, 0.62, hp), 0.62));
    col = mix(col, fogc * 1.0, exp(-hp * 16.) * .8);
    // sun side brightening (mie)
    float mie = pow(max(mu, 0.), 6.) * .22 + pow(max(mu, 0.), 48.) * .7 + pow(max(mu, 0.), 600.) * 6.;
    col += ${c3(SUN_COLOR)} * mie * (0.55 + 0.45 * exp(-hp * 3.));
    // opposite side slightly cooler / darker
    col *= 1. - .12 * smoothstep(0., -1., mu) * smoothstep(0., .5, hp);
    // below horizon: ground bounce color
    col = mix(col, ${c3(SKY.ground)} * 1.4 + fogc * .5, smoothstep(0., -0.08, h));
    ${forEnv ? '' : `
    // sun disk
    float disk = smoothstep(0.99985, 0.99991, mu);
    col += ${c3(SUN_COLOR)} * disk * 40.;`}
    // clouds: cirrus streaks + soft cumulus patches, projected on a dome
    if (h > 0.0) {
      vec2 p = d.xz / (h + 0.12);
      float t = uTime * .004;
      float ci = fbm2(vec2(p.x * 1.4 + t, p.y * 5.5) * 1.1);
      ci = smoothstep(.52, .85, ci) * .55;
      float cu = fbm3(vec3(p * 1.25 + t * .6, t * .3));
      cu+=.12*(fbm2(p*15.+t)-.5);
      float cuMask = smoothstep(.495, .62, cu);
      float cuDense = smoothstep(.58, .9, cu);
      float fade = smoothstep(0.02, 0.22, h);
      vec3 lit = vec3(1., .97, .93) * (1.55 + mie * .5);
      vec3 shade = mix(hor, zen, .35) * .95;
      float cap=fbm3(vec3(p*1.25+t*.6+SUN.xz*.12,t*.3+.18));
      vec3 cuc=mix(lit,shade,clamp(cuDense*.77+smoothstep(.46,.69,cap)*.56,0.,1.));
      cuc += ${c3(SUN_COLOR)} * pow(max(mu, 0.), 8.) * (1. - cuDense) * 1.5;
      col = mix(col, lit * .95, ci * fade * .5);
      col = mix(col, cuc, cuMask * fade * .95);
    }
    return col;
  }
  void main(){ vec3 d = normalize(vDir); gl_FragColor = vec4(skyColor(d), 1.); }
  `;
}

export class Sky {
  constructor() {
    this.uniforms = { uTime: { value: 0 } };
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 24),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position * 900., 1.); gl_Position = p.xyww; }`,
        fragmentShader: skyFragment(false),
        side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.mesh.onBeforeRender = (r, s, cam) => this.mesh.position.copy(cam.position);
  }
  // Bake environment map for PBR reflections/ambient
  makeEnvironment(renderer, extra) {
    const scene = new THREE.Scene();
    const m = new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: skyFragment(true), side: THREE.BackSide, depthWrite: false,
    }));
    scene.add(m);
    if (extra) scene.add(extra);
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromScene(scene, 0.0, 0.1, 100);
    pm.dispose();
    return rt.texture;
  }
}
