// Heightfield terrain: dunes + flattened plateaus + canyon rise, splat-shaded (sand / road / rock).
import * as THREE from 'three';
import { fbm2, ridge2, smooth, clamp, lerp, hypot } from '../core/math.js';
import { TextureFactory } from '../render/textures.js';

export const ROAD_R = 100;
const flats = []; // {x,z,r,f,h}

export function roadDist(x, z) {
  const w = Math.sin(x * 0.031) * 1.2 + Math.sin(z * 0.027) * 1.2;
  return Math.min(Math.abs(x + w * (Math.abs(z) > 70 ? 1 : 0)), Math.abs(z + w * (Math.abs(x) > 70 ? 1 : 0)), Math.abs(hypot(x, z) - ROAD_R));
}
function baseHeight(x, z) {
  const r = hypot(x, z);
  const dunes = fbm2(x * 0.0105 + 3.1, z * 0.0105 - 1.7, 4) * 9 + (ridge2(x * 0.026, z * 0.026, 3) - 0.55) * 2.2;
  const core = smooth(52, 86, Math.max(Math.abs(x), Math.abs(z)) * 0.65 + r * 0.35);
  let h = dunes * core;
  // canyon rim rises steeply beyond the playable radius
  h += Math.pow(smooth(158, 214, r), 1.6) * 16 + smooth(214, 300, r) * 6;
  return h;
}
export function flatten(x, z, r, f, h = null) {
  flats.push({ x, z, r, f, h: h ?? baseHeight(x, z) });
}
export function heightAt(x, z) {
  let h = baseHeight(x, z);
  for (const F of flats) {
    const d = hypot(x - F.x, z - F.z);
    if (d < F.r + F.f) h = lerp(h, F.h, 1 - smooth(F.r, F.r + F.f, d));
  }
  // roads: soften toward a smoothed height
  const rd = roadDist(x, z);
  if (rd < 9 && hypot(x, z) < 175) h -= (1 - smooth(2, 9, rd)) * 0.18;
  return h;
}
export function normalAt(x, z, out = new THREE.Vector3()) {
  const e = 0.6;
  return out.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
}

export function buildTerrain(M, size = 640, seg = 320) {
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  // warp vertex density: denser in the middle
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), z = pos.getZ(i);
    const k = (v) => Math.sign(v) * Math.pow(Math.abs(v) / (size / 2), 1.35) * (size / 2);
    x = k(x); z = k(z);
    pos.setXYZ(i, x, heightAt(x, z), z);
  }
  const nrm = new Float32Array(pos.count * 3), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) { normalAt(pos.getX(i), pos.getZ(i), n); nrm.set([n.x, n.y, n.z], i * 3); }
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.deleteAttribute('uv');
  geo.computeBoundingSphere();

  const sand = M.sets.sand, rock = M.sets.rock;
  const aoTex = TextureFactory.canvas(4, 4, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 4, 4); }, false);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const uniforms = {
    tSandA: { value: sand.map }, tSandN: { value: sand.normalMap }, tSandO: { value: sand.orm },
    tRockA: { value: rock.map }, tRockN: { value: rock.normalMap }, tRockO: { value: rock.orm },
    tAO: { value: aoTex }, uAOScale: { value: 1 / 420 },
  };
  mat.userData.terrain = uniforms;
  mat.customProgramCacheKey = () => 'terrain';
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(position, 1.)).xyz; vWN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWP; varying vec3 vWN;
        uniform sampler2D tSandA, tSandN, tSandO, tRockA, tRockN, tRockO, tAO; uniform float uAOScale;
        vec3 tA; vec3 tO; vec3 tNw;
        float th(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float tn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f); return mix(mix(th(i), th(i + vec2(1,0)), u.x), mix(th(i + vec2(0,1)), th(i + vec2(1,1)), u.x), u.y); }
        float tf(vec2 p){ return tn(p) * .5 + tn(p * 2.1) * .25 + tn(p * 4.3) * .125 + tn(p * 8.7) * .0625; }
        float roadD(vec2 p){
          float w = sin(p.x * .031) * 1.2 + sin(p.y * .027) * 1.2;
          return min(min(abs(p.x + w * step(70., abs(p.y))), abs(p.y + w * step(70., abs(p.x)))), abs(length(p) - ${ROAD_R.toFixed(1)}));
        }`)
      .replace('#include <map_fragment>', `
        {
          vec3 gn = normalize(vWN);
          float dist = length(vWP - cameraPosition);
          vec2 p = vWP.xz;
          // sand: two scales blended by distance to kill tiling
          vec2 u1 = p * .16, u2 = p * .037 + .37;
          float far = smoothstep(12., 70., dist);
          vec3 a1 = texture2D(tSandA, u1).rgb, a2 = texture2D(tSandA, u2).rgb;
          vec3 o1 = texture2D(tSandO, u1).rgb, o2 = texture2D(tSandO, u2).rgb;
          vec3 n1 = texture2D(tSandN, u1).xyz * 2. - 1., n2 = texture2D(tSandN, u2).xyz * 2. - 1.;
          vec3 sa = mix(a1 * (.75 + .5 * a2.g / max(a2.g, .2) * .5), a2, far * .6);
          vec3 so = mix(o1, o2, far * .6);
          vec3 sn = normalize(mix(n1, n2, far * .7) * vec3(1., 1., 1.));
          // macro variation: sun-bleached desert clay + warm terracotta + dry scrub patches
          float m1 = tf(p * .011), m2 = tf(p * .042 + 9.), m3 = tf(p * .13 - 4.);
          sa *= mix(vec3(.78, .68, .60), vec3(1.16, 1.05, .92), m1);
          sa = mix(sa, sa * vec3(.92, .74, .58), smoothstep(.52, .78, m2) * .55);
          sa = mix(sa, sa * vec3(.86, .88, .76), smoothstep(.62, .85, m3) * .35);
          // roads: packed compacted gravel/dirt with dual tyre ruts & dusty shoulders
          float rd = roadD(p);
          float rmask = (1. - smoothstep(2.8, 4.8 + m2 * 2.2, rd)) * (1. - smoothstep(170., 180., length(p)));
          float track = smoothstep(.38, .0, abs(rd - 1.45)) * (.55 + .45 * tn(p * 3.));
          sa = mix(sa, sa * vec3(.68, .63, .58), rmask * .75);
          sa *= 1. - track * rmask * .26;
          so.g = mix(so.g, .76, rmask);
          sn = normalize(mix(sn, vec3(0., 0., 1.), rmask * .55));
          // rock on slopes (triplanar) with strata by height
          float slope = 1. - gn.y;
          float rk = smoothstep(.22, .42, slope + (m2 - .5) * .15);
          vec3 ra = vec3(0.), ro = vec3(0.), rn = vec3(0., 1., 0.);
          if (rk > .001) {
            vec3 tw = pow(abs(gn), vec3(4.)); tw /= dot(tw, vec3(1.));
            vec3 tp = vWP * .07;
            ra = texture2D(tRockA, tp.zy).rgb * tw.x + texture2D(tRockA, tp.xz).rgb * tw.y + texture2D(tRockA, tp.xy).rgb * tw.z;
            ro = texture2D(tRockO, tp.zy).rgb * tw.x + texture2D(tRockO, tp.xz).rgb * tw.y + texture2D(tRockO, tp.xy).rgb * tw.z;
            vec3 nX = texture2D(tRockN, tp.zy).xyz * 2. - 1., nY = texture2D(tRockN, tp.xz).xyz * 2. - 1., nZ = texture2D(tRockN, tp.xy).xyz * 2. - 1.;
            nX = vec3(nX.xy + gn.zy, abs(nX.z) * gn.x); nY = vec3(nY.xy + gn.xz, abs(nY.z) * gn.y); nZ = vec3(nZ.xy + gn.xy, abs(nZ.z) * gn.z);
            rn = normalize(nX.zyx * tw.x + nY.xzy * tw.y + nZ.xyz * tw.z);
            float strata = sin(vWP.y * 1.3 + tf(vWP.xz * .05) * 4.) * .5 + .5;
            ra *= mix(vec3(.82, .72, .68), vec3(1.12, 1.0, .9), strata);
          }
          vec3 sandN = normalize(vec3(sn.x + gn.x, gn.y, sn.y + gn.z));
          sandN = normalize(gn + vec3(sn.x, 0., sn.y) * 1.1);
          tA = mix(sa, ra, rk);
          tO = mix(so, ro, rk);
          tNw = normalize(mix(sandN, rn, rk));
          // baked contact AO from structures
          float ao = texture2D(tAO, vWP.xz * uAOScale + .5).r;
          tO.r *= ao;
          tA *= mix(.55, 1., ao);
          diffuseColor.rgb *= tA;
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(tO.g * 1.05, .3, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tNw, 0.)).xyz);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= tO.r; reflectedLight.indirectSpecular *= tO.r;`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

// paint contact shadows around structures into the terrain AO map
export function bakeTerrainAO(mesh, boxes) {
  const N = 1024, S = 420;
  const tex = TextureFactory.canvas(N, N, (c) => {
    c.fillStyle = '#fff'; c.fillRect(0, 0, N, N);
    c.translate(N / 2, N / 2); c.scale(N / S, N / S);
    for (const b of boxes) {
      if (b.noAO) continue;
      const hgt = Math.min(b.y1 - b.y0, 12);
      for (let i = 1; i <= 8; i++) {
        const g = i * 0.16 * (0.6 + hgt * 0.06);
        c.fillStyle = `rgba(30,22,16,${(0.16 / Math.pow(i, 0.55)) * Math.min(1, hgt / 2)})`;
        c.fillRect(b.minX - g, b.minZ - g, b.maxX - b.minX + 2 * g, b.maxZ - b.minZ + 2 * g);
      }
    }
  }, false);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.flipY = false;
  tex.generateMipmaps = true;
  mesh.material.userData.terrain.tAO.value = tex;
  mesh.material.userData.terrain.uAOScale.value = 1 / S;
}
