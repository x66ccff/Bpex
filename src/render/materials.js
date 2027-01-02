// Material library: PBR materials using object-space triplanar procedural texture sets,
// plus a global aerial-perspective height fog patch.
import * as THREE from 'three';
import { SUN_DIR, FOG } from './config.js';

// ---- Global fog patch (height fog + sun in-scattering), applies to every built-in material ----
export function patchFog() {
  const C = THREE.ShaderChunk;
  const v3 = (v) => `vec3(${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)})`;
  const sc = new THREE.Color(FOG.sunColor);
  C.fog_pars_vertex = `#ifdef USE_FOG\n varying vec3 vFogRel;\n#endif`;
  C.fog_vertex = `#ifdef USE_FOG\n vFogRel = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; varying vec3 vFogRel;\n #ifdef FOG_EXP2\n uniform float fogDensity;\n #else\n uniform float fogNear; uniform float fogFar;\n #endif\n#endif`;
  C.fog_fragment = `#ifdef USE_FOG
  {
    float fD = length(vFogRel); vec3 fDir = vFogRel / max(fD, 1e-4);
    float fK = ${FOG.falloff.toFixed(4)};
    float fDy = fDir.y * fD;
    float fH = max(cameraPosition.y - ${FOG.base.toFixed(2)}, 0.);
    float fLine = abs(fDy) > 0.01 ? (1. - exp(-fK * fDy)) / (fK * fDy) : 1.;
    #ifdef FOG_EXP2
      float fInt = fogDensity * exp(-fK * fH) * fD * fLine;
    #else
      float fInt = fD / max(fogFar, 1.);
    #endif
    float fogFactor = 1. - exp(-fInt - .0000032*fD*fD);
    fogFactor *= smoothstep(0., 18., fD);
    float sunAmt = pow(max(dot(fDir, ${v3(SUN_DIR)}), 0.), 5.);
    vec3 fc = mix(fogColor, vec3(${sc.r.toFixed(3)}, ${sc.g.toFixed(3)}, ${sc.b.toFixed(3)}), sunAmt * .75);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fc, clamp(fogFactor, 0., ${FOG.max.toFixed(2)}));
  }
#endif`;
}

// ---- Triplanar patch ----
let triId = 0;
export function triplanar(mat, set, { scale = 1, normalScale = 1, aoStrength = 1, roughMul = 1, metalMix = 1, sharp = 4, extra = '' } = {}) {
  const uniforms = {
    tAlb: { value: set.map }, tNrm: { value: set.normalMap }, tOrm: { value: set.orm },
    uTri: { value: new THREE.Vector4(scale, normalScale, aoStrength, roughMul) },
    uMetalMix: { value: metalMix },
  };
  const key = 'tri' + (extra ? '-' + (++triId) : '') + sharp;
  mat.userData.tri = uniforms;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTriP; varying vec3 vTriN; varying vec3 vTriM0; varying vec3 vTriM1; varying vec3 vTriM2; varying vec3 vTriW;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vTriP = position; vTriN = normal;
        #ifdef USE_INSTANCING
          mat3 triM = normalMatrix * mat3(instanceMatrix);
          vTriW = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz;
        #else
          mat3 triM = normalMatrix;
          vTriW = (modelMatrix * vec4(position, 1.)).xyz;
        #endif
        #ifdef USE_SKINNING
          triM = triM * mat3(skinMatrix);
        #endif
        vTriM0 = triM[0]; vTriM1 = triM[1]; vTriM2 = triM[2];`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D tAlb, tNrm, tOrm; uniform vec4 uTri; uniform float uMetalMix;
        varying vec3 vTriP; varying vec3 vTriN; varying vec3 vTriM0; varying vec3 vTriM1; varying vec3 vTriM2; varying vec3 vTriW;
        vec3 triAlbedo; vec3 triOrm; vec3 triNw;`)
      .replace('#include <map_fragment>', `
        {
          vec3 tn = normalize(vTriN);
          vec3 tw = pow(abs(tn), vec3(${sharp.toFixed(1)})); tw /= dot(tw, vec3(1.));
          vec3 tp = vTriP * uTri.x;
          vec2 uvX = tp.zy, uvY = tp.xz, uvZ = tp.xy;
          triAlbedo = texture2D(tAlb, uvX).rgb * tw.x + texture2D(tAlb, uvY).rgb * tw.y + texture2D(tAlb, uvZ).rgb * tw.z;
          triOrm = texture2D(tOrm, uvX).rgb * tw.x + texture2D(tOrm, uvY).rgb * tw.y + texture2D(tOrm, uvZ).rgb * tw.z;
          vec3 nX = texture2D(tNrm, uvX).xyz * 2. - 1.; vec3 nY = texture2D(tNrm, uvY).xyz * 2. - 1.; vec3 nZ = texture2D(tNrm, uvZ).xyz * 2. - 1.;
          nX.xy *= uTri.y; nY.xy *= uTri.y; nZ.xy *= uTri.y;
          nX = vec3(nX.xy + tn.zy, abs(nX.z) * tn.x);
          nY = vec3(nY.xy + tn.xz, abs(nY.z) * tn.y);
          nZ = vec3(nZ.xy + tn.xy, abs(nZ.z) * tn.z);
          triNw = normalize(nX.zyx * tw.x + nY.xzy * tw.y + nZ.xyz * tw.z);
          ${extra}
          diffuseColor.rgb *= triAlbedo;
        }`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = clamp(roughness * mix(1., triOrm.g * 1.25, uTri.w), .03, 1.);`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = mix(metalness, max(metalness, triOrm.b), uMetalMix);`)
      .replace('#include <normal_fragment_maps>', `
        normal = normalize(mat3(vTriM0, vTriM1, vTriM2) * triNw);
        #ifdef DOUBLE_SIDED
          normal *= faceDirection;
        #endif`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float triAo = mix(1., triOrm.r, uTri.z);
        reflectedLight.indirectDiffuse *= triAo; reflectedLight.indirectSpecular *= triAo;
        reflectedLight.directDiffuse *= mix(1., triAo, .5);
        // subtle Bpex Fresnel rim highlight for crisp competitive silhouette readability
        float triRim = pow(1. - max(dot(normal, normalize(vViewPosition)), 0.), 3.6);
        reflectedLight.indirectSpecular += vec3(.22, .26, .31) * triRim * (.14 + .28 * metalnessFactor);`);
  };
  return mat;
}

export class Materials {
  constructor(tex, quality = 1) {
    const S = quality < 0.9 ? 512 : 1024;
    this.tex = tex;
    const T = (n, ns = 4, size = S) => tex.set(n, size, ns);
    const std = (o) => new THREE.MeshStandardMaterial(o);
    this.sets = {
      bark:T('bark',.156,512), shell: T('shell',3,512), sand: T('sand', 4), rock: T('rock', 6), concrete: T('concrete', 3), paint: T('paint', 2),
      corrugated: T('corrugated', 7), gunmetal: T('gunmetal', 2, 512), fabric: T('fabric', 3, 512), plate: T('plate', 5, 512), asphalt: T('asphalt', 3, 512),
    };
    const s = this.sets;
    this.bark=std({map:s.bark.map,normalMap:s.bark.normalMap,roughnessMap:s.bark.orm,
      normalScale:new THREE.Vector2(.78,.698),roughness:1,metalness:0,vertexColors:true});
    this.bark.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        // Fine fibres sit in the material UVs so they stay attached to
        // the wood when a limb peels away or rotates on a hillside.
        vec2 strand=vMapUv*vec2(4.,7.23);
        float pore=texture2D(map,strand).r;
        float scale=texture2D(map,strand*vec2(3.,2.41)).g;
        float fibre=clamp(.61+2.06*pore+1.23*scale,.483,1.38);
        diffuseColor.rgb*=mix(1.,fibre,1.-smoothstep(1.8,15.,vViewPosition.z));
      `);
    };
    this.concrete = triplanar(std({ color: 0xd9d4cc, roughness: 1, metalness: 0, vertexColors: true }), s.concrete, { scale: 0.25, normalScale: 0.8 });
    this.paint = triplanar(std({ color: 0xffffff, roughness: 0.78, metalness: 0.24, vertexColors: true }), s.paint, { scale: 0.35, normalScale: 0.55 });
    this.metal = triplanar(std({ color: 0xffffff, roughness: 0.58, metalness: 0.88, vertexColors: true }), s.gunmetal, { scale: 0.6, normalScale: 0.45 });
    this.corrugated = triplanar(std({ color: 0xffffff, roughness: 0.86, metalness: 0.4, vertexColors: true }), s.corrugated, { scale: 0.18, normalScale: 1.3, sharp: 8 });
    this.rock = triplanar(std({ color: 0xffffff, roughness: 1, metalness: 0, vertexColors: true }), s.rock, { scale: .054, normalScale: 1.48, aoStrength: 1, extra:`
      // A second out-of-phase strata field masks large repeating bands.
      vec2 cliffUV=vec2(vTriP.x*.76+vTriP.z*.63, vTriP.y)*.018;
      vec3 sediment=texture2D(tAlb,cliffUV).rgb;
      triAlbedo=mix(triAlbedo,sediment,.38)*vec3(1.13,.86,.76);
      triAlbedo*=.74+.39*smoothstep(-.1,.8,tn.y)+.22*triOrm.r;
      // Close-range flakes use the same baked stone field at grain scale.
      // World anchoring keeps them fixed during a lean or an assisted rise.
      float detail=1.-smoothstep(3.,18.,length(vViewPosition));
      if(detail>.001){
        vec2 uv=vec2(vTriP.x*.866+vTriP.z*.72,vTriP.y+.27*vTriP.z-.17*vTriP.x);
        vec4 flake=texture2D(tAlb,uv*vec2(.417,.669)+sediment.gr*.083);
        vec3 fleck=texture2D(tNrm,uv*1.821).xyz*2.-1.;
        float vein=max(0.,.53-flake.r);
        triAlbedo*=1.+detail*clamp(1.07*(flake.r-.52)+.148*fleck.x,-.365,.32);
        triAlbedo+=detail*(.83+.64*flake.r)*vec3(.026,.015,.011);
        triOrm.r*=1.-detail*.54*vein;
        vec3 grain=vec3(fleck.x,fleck.y,fleck.x*.8+fleck.y*.26);
        triNw=normalize(triNw+detail*.48*(grain-tn*dot(tn,grain)));
      }
    ` },);
    this.plate = triplanar(std({ color: 0xffffff, roughness: 0.72, metalness: 0.95, vertexColors: true }), s.plate, { scale: 0.5, normalScale: 0.8 });
    this.asphalt = triplanar(std({ color: 0xffffff, roughness: 1, metalness: 0, vertexColors: true }), s.asphalt, { scale: 0.12, normalScale: 0.6 });
    this.fabric = triplanar(std({ color: 0xffffff, roughness: 0.96, metalness: 0, vertexColors: true }), s.fabric, { scale: 2.0, normalScale: 0.7 });
    this.gun = triplanar(std({ color: 0xffffff, roughness: 0.62, metalness: 0.82, vertexColors: true }), s.gunmetal, { scale: 9, normalScale: 0.4, roughMul: 0.85 });
    this.gunPaint = triplanar(std({ color: 0xffffff, roughness: 0.72, metalness: 0.22, vertexColors: true }), s.paint, { scale: 6, normalScale: 0.35 });
    this.glove = triplanar(std({ color: 0xffffff, roughness: 1, metalness: 0, vertexColors: true }), s.fabric, { scale: 14, normalScale: 0.8 });
    this.rubber = std({ color: 0x1c1d1f, roughness: 0.82, metalness: 0 });
    this.glass = new THREE.MeshPhysicalMaterial({ color: 0x174959, roughness: 0.14, metalness: 0.63, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.6 });
    this.glassBlue = new THREE.MeshPhysicalMaterial({ color: 0x2a4c5c, roughness: 0.08, metalness: 0.2, clearcoat: 1, envMapIntensity: 1.4 });
    this.white = std({ color: 0xffffff, roughness: 0.6, vertexColors: true });
    this.emissive = {};
  }
  // HDR unlit glow material (drives bloom)
  glow(hex, intensity = 4) {
    const k = hex + ':' + intensity;
    if (!this.emissive[k]) {
      const c = new THREE.Color(hex).multiplyScalar(intensity);
      this.emissive[k] = new THREE.MeshBasicMaterial({ color: c, toneMapped: false, fog: true });
    }
    return this.emissive[k];
  }
}
