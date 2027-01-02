// HDR post-processing chain: HDR scene + depth -> half-res SSAO + bilateral blur ->
// dual-filter bloom + anamorphic streak -> composite (SSAO, bloom, streak, flare,
// ACES/AgX tone map, Bpex split-tone grade, gameplay overlays) -> FXAA/sharpen/grain.
import * as THREE from 'three';
import {fields} from './pulses.js';

const VS = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const COMMON = /* glsl */ `
varying vec2 vUv;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float luma(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
`;

const SSAO = /* glsl */ `${COMMON}
uniform sampler2D tDepth; uniform vec2 uTexel; uniform float uNear, uFar, uFov, uAspect, uRadius, uBias, uFront;
float linDepth(vec2 uv){
  float d = texture2D(tDepth, uv).r;
  if (d < uFront) return .1 / (10. - (d/uFront) * 9.99);
  d=(d-uFront)/(1.-uFront);
  float z = d * 2. - 1.;
  return (2. * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
}
vec3 viewPos(vec2 uv, float z){
  float th = tan(uFov * .5);
  vec2 ndc = uv * 2. - 1.;
  return vec3(ndc.x * uAspect * th * z, ndc.y * th * z, -z);
}
void main(){
  // The half-size AO pass otherwise samples between full-resolution
  // depth texels. Roundoff can toggle the nearest column across the face
  // and produce a false slope even on flat geometry.
  vec2 origin=(floor(vUv/uTexel+.001)+.5)*uTexel;
  float d0 = texture2D(tDepth, origin).r;
  if (d0 >= .9999) { gl_FragColor = vec4(1., d0, 0., 1.); return; }
  float z0 = linDepth(origin);
  if (z0 > 130.) { gl_FragColor = vec4(1., d0, 0., 1.); return; }
  vec3 p0 = viewPos(origin, z0);
  // reconstruct view-space normal from depth derivatives (minimum-delta finite diff to avoid halo)
  float zl = linDepth(origin - vec2(uTexel.x, 0.)), zr = linDepth(origin + vec2(uTexel.x, 0.));
  float zd = linDepth(origin - vec2(0., uTexel.y)), zu = linDepth(origin + vec2(0., uTexel.y));
  vec3 px = abs(zr - z0) < abs(z0 - zl) ? viewPos(origin + vec2(uTexel.x, 0.), zr) - p0 : p0 - viewPos(origin - vec2(uTexel.x, 0.), zl);
  vec3 py = abs(zu - z0) < abs(z0 - zd) ? viewPos(origin + vec2(0., uTexel.y), zu) - p0 : p0 - viewPos(origin - vec2(0., uTexel.y), zd);
  vec3 n0 = normalize(cross(px, py));
  float reach=d0<uFront?.035:uRadius;
  float rad = reach / max(z0 * tan(uFov * .5), .25);
  rad = clamp(rad, .004, .065);
  float rot = hash12(gl_FragCoord.xy) * 6.2831853;
  float occ = 0.;
  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    float a = rot + fi * 2.39996323;
    float r = sqrt((fi + .5) / 12.) * rad;
    vec2 suv = origin + vec2(cos(a) / uAspect, sin(a)) * r;
    if (suv.x < 0. || suv.x > 1. || suv.y < 0. || suv.y > 1.) continue;
    suv=(floor(suv/uTexel)+.5)*uTexel;
    float zs = linDepth(suv);
    vec3 diff = viewPos(suv, zs) - p0;
    float dist = length(diff);
    if (dist > .001 && dist < reach * 2.2) {
      float nd = max(0., dot(n0, diff / dist) - uBias);
      float atten = 1. - smoothstep(reach * .4, reach * 2.2, dist);
      occ += nd * atten;
    }
  }
  float ao = 1. - clamp(occ / 12. * 2.5, 0., .82);
  ao = mix(ao, 1., smoothstep(80., 130., z0));
  gl_FragColor = vec4(ao, z0 / 150., 0., 1.);
}`;

const AO_BLUR = /* glsl */ `${COMMON}
uniform sampler2D tSrc; uniform vec2 uDir;
void main(){
  vec2 c0 = texture2D(tSrc, vUv).rg;
  float sum = c0.r * 4., ws = 4.;
  for (int i = -3; i <= 3; i++) {
    if (i == 0) continue;
    vec2 s = texture2D(tSrc, vUv + uDir * float(i)).rg;
    float dw = exp(-abs(s.g - c0.g) * 180.);
    float gw = exp(-float(i * i) / 5.);
    float w = dw * gw;
    sum += s.r * w; ws += w;
  }
  gl_FragColor = vec4(sum / ws, c0.g, 0., 1.);
}`;

const DOWN = /* glsl */ `${COMMON}
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst, uThreshold;
vec3 s(vec2 o){ return texture2D(tSrc, vUv + o * uTexel).rgb; }
float kw(vec3 c){ return 1. / (1. + luma(c)); }
void main(){
  vec3 a = s(vec2(-2, 2)), b = s(vec2(0, 2)), c = s(vec2(2, 2));
  vec3 d = s(vec2(-2, 0)), e = s(vec2(0, 0)), f = s(vec2(2, 0));
  vec3 g = s(vec2(-2, -2)), h = s(vec2(0, -2)), i = s(vec2(2, -2));
  vec3 j = s(vec2(-1, 1)), k = s(vec2(1, 1)), l = s(vec2(-1, -1)), m = s(vec2(1, -1));
  vec3 col;
  if (uFirst > .5) {
    vec3 g0 = (a + b + d + e) * .25, g1 = (b + c + e + f) * .25, g2 = (d + e + g + h) * .25, g3 = (e + f + h + i) * .25, g4 = (j + k + l + m) * .25;
    float w0 = kw(g0) * .125, w1 = kw(g1) * .125, w2 = kw(g2) * .125, w3 = kw(g3) * .125, w4 = kw(g4) * .5;
    col = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4);
    col = max(col - vec3(uThreshold), vec3(0.));
  } else {
    col = e * .125 + (a + c + g + i) * .03125 + (b + d + f + h) * .0625 + (j + k + l + m) * .125;
  }
  gl_FragColor = vec4(col, 1.);
}`;

const UP = /* glsl */ `${COMMON}
uniform sampler2D tLow, tHigh; uniform vec2 uTexel; uniform float uMix;
void main(){
  vec2 o = uTexel;
  vec3 t = texture2D(tLow, vUv).rgb * 4.;
  t += (texture2D(tLow, vUv + vec2(o.x, 0.)).rgb + texture2D(tLow, vUv - vec2(o.x, 0.)).rgb + texture2D(tLow, vUv + vec2(0., o.y)).rgb + texture2D(tLow, vUv - vec2(0., o.y)).rgb) * 2.;
  t += texture2D(tLow, vUv + o).rgb + texture2D(tLow, vUv - o).rgb + texture2D(tLow, vUv + vec2(o.x, -o.y)).rgb + texture2D(tLow, vUv + vec2(-o.x, o.y)).rgb;
  t /= 16.;
  gl_FragColor = vec4(mix(texture2D(tHigh, vUv).rgb, t, uMix), 1.);
}`;

const STREAK = /* glsl */ `${COMMON}
uniform sampler2D tSrc; uniform vec2 uDir; uniform float uThr;
void main(){
  vec3 acc = vec3(0.); float ws = 0.;
  for (int i = -7; i <= 7; i++) {
    float x = float(i); float w = exp(-x * x / 20.);
    vec3 c = max(texture2D(tSrc, vUv + uDir * x).rgb - vec3(uThr), vec3(0.));
    acc += c * w; ws += w;
  }
  gl_FragColor = vec4(acc / ws, 1.);
}`;

const DIRT = /* glsl */ `${COMMON}
uniform float uAspect;
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1,0)), u.x), mix(hash12(i + vec2(0,1)), hash12(i + vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * n2(p); p *= 2.03; a *= .5; } return s; }
void main(){
  vec2 p = vUv * vec2(uAspect, 1.);
  float acc = 0.;
  for (int i = 0; i < 60; i++) {
    float fi = float(i);
    vec2 c = vec2(hash12(vec2(fi, 1.7)), hash12(vec2(fi, 9.2))) * vec2(uAspect, 1.);
    float sz = mix(.01, .08, pow(hash12(vec2(fi, 4.4)), 3.));
    float r = length(p - c) / sz;
    acc += smoothstep(1., .8, r) * (.35 + .65 * smoothstep(.3, .98, r)) * mix(.15, .7, hash12(vec2(fi, 6.1)));
  }
  float smudge = fbm(vUv * vec2(4., 7.) + 3.) * fbm(vUv * 2.3 + 9.);
  float v = acc * .5 + smudge * .9;
  v *= .4 + .9 * smoothstep(.15, .75, length(vUv - .5));
  gl_FragColor = vec4(vec3(v) * vec3(1., .96, .9), 1.);
}`;

// Integrate the apparent disc once per fullscreen vertex. The colour
// pass includes the weapon, hands, moving debris and world depth.
const SUN_VS = /* glsl */ `
varying vec2 vUv;
varying float vLight;
uniform sampler2D tDepth;
uniform float uAspect,uFov,uSunVis;
uniform vec2 uSunUv;
void main(){
  vUv=uv;
  gl_Position=vec4(position.xy,0.,1.);
  vLight=0.;
  if(uSunVis>.002){
    vec2 halfDisc=vec2(1./uAspect,1.)*.0078/tan(.5*uFov);
    for(int i=0;i<24;i++){
      float a=2.4*float(i);
      vec2 at=uSunUv+halfDisc*sqrt((float(i)+.5)/24.)*vec2(cos(a),sin(a));
      float clear=step(.999965,texture2D(tDepth,at).r);
      vLight+=max(clear,step(.5,max(abs(at.x-.5),abs(at.y-.5))))/24.;
    }
  }
}`;
const COMPOSITE = /* glsl */ `${COMMON}
varying float vLight;
uniform sampler2D tScene, tBloom, tBlur, tDirt, tAo, tStreak, tDepth;
uniform vec3 uSunCol, uCamPos, uCamRight, uCamUp, uCamFwd; uniform vec2 uSunUv;
uniform float uTime, uAspect, uNear, uFar, uFov, uBloom, uDirt, uStreak, uFlare, uCA, uVignette, uExposure, uSunVis, uAoStrength, uFront;
uniform float uShock, uDamage, uGuard, uLowHealth, uAds, uFlash, uFade, uSat, uOutside, uBoost, uScan, uDown;
${fields}

float cn2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash12(i), hash12(i + vec2(1,0)), f.x), mix(hash12(i + vec2(0,1)), hash12(i + vec2(1,1)), f.x), f.y); }
float cfbm(vec2 p){ return cn2(p) * .55 + cn2(p * 2.03 + 17.1) * .28 + cn2(p * 4.1 + 5.3) * .17; }

vec3 rrt(vec3 v){ vec3 a = v * (v + .0245786) - .000090537; vec3 b = v * (.983729 * v + .4329510) + .238081; return a / b; }
vec3 aces(vec3 c){
  const mat3 inM = mat3(vec3(.59719, .07600, .02840), vec3(.35458, .90834, .13383), vec3(.04823, .01566, .83777));
  const mat3 outM = mat3(vec3(1.60475, -.10208, -.00327), vec3(-.53108, 1.10813, -.07276), vec3(-.07367, -.00605, 1.07602));
  return clamp(outM * rrt(inM * (c * 1.15)), 0., 1.);
}
vec3 agxC(vec3 x){ vec3 x2 = x * x; vec3 x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + .4298 * x2 + .1191 * x - .00232; }
vec3 agx(vec3 color){
  const mat3 R2S = mat3(vec3(1.6605, -.1246, -.0182), vec3(-.5876, 1.1329, -.1006), vec3(-.0728, -.0083, 1.1187));
  const mat3 S2R = mat3(vec3(.6274, .0691, .0164), vec3(.3293, .9195, .0880), vec3(.0433, .0113, .8956));
  const mat3 inset = mat3(vec3(.856627153315983, .137318972929847, .11189821299995), vec3(.0951212405381588, .761241990602591, .0767994186031903), vec3(.0482516061458583, .101439036467562, .811302368396859));
  const mat3 outset = mat3(vec3(1.1271005818144368, -.1413297634984383, -.14132976349843826), vec3(-.11060664309660323, 1.157823702216272, -.11060664309660294), vec3(-.016493938717834573, -.016493938717834257, 1.2519364065950405));
  color = inset * (S2R * color);
  color = clamp((log2(max(color, 1e-10)) + 12.47393) / 16.5, 0., 1.);
  color = agxC(color);
  float l = luma(color);
  color = pow(max(color, vec3(0.)), vec3(1.18));
  color = l + (color - l) * 1.22;
  color = outset * color;
  color = pow(max(color, vec3(0.)), vec3(2.2));
  return clamp(R2S * color, 0., 1.);
}
vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.)), vec3(1. / 2.4)) - .055, step(vec3(.0031308), c)); }
vec3 flare(vec2 uv, vec2 sun){
  vec2 asp = vec2(uAspect, 1.);
  vec2 p = (uv - .5) * asp, s = (sun - .5) * asp;
  vec2 dv = p - s; float r = length(dv);
  float ang = atan(dv.y, dv.x);
  float spikes = pow(abs(cos(ang * 3. + .4)), 24.) + .6 * pow(abs(cos(ang * 4. - 1.1)), 40.);
  vec3 c = uSunCol * (.022 / (r * r * 8. + .01) + .11 * exp(-r * 2.8));
  c += uSunCol * spikes * .32 * exp(-r * 5.0);
  vec3 g = vec3(0.);
  g += vec3(.30, .75, .55) * smoothstep(.085, .06, length(p + s * .38)) * .05;
  g += vec3(.85, .45, .25) * smoothstep(.045, .03, length(p + s * .82)) * .08;
  float k2 = length(p + s * 1.35); g += vec3(.35, .5, .95) * smoothstep(.17, .12, k2) * (.4 + .6 * smoothstep(.05, .16, k2)) * .045;
  g += vec3(.8, .7, .35) * smoothstep(.03, .018, length(p - s * .45)) * .06;
  float hr = length(p + s * .15);
  g += vec3(.45, .55, .85) * exp(-pow((hr - .52) * 16., 2.)) * .04 * smoothstep(.1, .5, length(s));
  return c + g * uSunCol * 2.6;
}
void main(){
  vec2 c = vUv - .5;
  float r2 = dot(c * vec2(uAspect, 1.), c * vec2(uAspect, 1.)) / (.25 * (uAspect * uAspect + 1.));
  vec2 off = c * r2 * (uCA + uDamage * .006 + uBoost * .01);
  vec3 col = vec3(texture2D(tScene, vUv + off).r, texture2D(tScene, vUv).g, texture2D(tScene, vUv - off).b);
  // Real-time SSAO (preserves bright emissives & sky)
  float ao = mix(1., texture2D(tAo, vUv).r, uAoStrength);
  float emProtect = smoothstep(.7, 2.2, luma(col));
  col *= mix(ao, 1., emProtect);
  // Drifting cloud shadows projected onto world geometry (inspired by andrewtdiz/anime-meadow)
  float dr = (texture2D(tDepth, vUv).r-uFront)/(1.-uFront);
  if (dr>0. && dr < .9998) {
    float z = (2. * uNear * uFar) / (uFar + uNear - (dr * 2. - 1.) * (uFar - uNear));
    if (z > 1.8 && z < 420.) {
      float th = tan(uFov * .5); vec2 ndc = vUv * 2. - 1.;
      vec3 wp = uCamPos + (uCamFwd + uCamRight * (ndc.x * uAspect * th) + uCamUp * (ndc.y * th)) * z;
      vec2 cp = wp.xz * .0062 + vec2(uTime * .009, uTime * .004);
      float csh = smoothstep(.43, .72, cfbm(cp)) * (1. - smoothstep(240., 420., z));
      col *= mix(vec3(1.), vec3(.53, .63, .8), csh * .82 * (1. - emProtect));
      if(uTactical.w>=0.)col+=footprint(uTactical,wp,z,false);
      if(uUltimate.w>=0.)col+=footprint(uUltimate,wp,z,true);
    }
  }
  vec3 soft = texture2D(tBlur, vUv).rgb;
  if(uShock>.001){
    vec2 push=c*(.006*uShock);
    vec3 bloom=texture2D(tBlur,vUv+push).rgb;
    col=mix(col,.62*soft+.38*bloom,clamp(uShock*(.41+.3*smoothstep(.04,.69,r2)),0.,.68));
    col*=1.-uShock*.102*smoothstep(.09,.78,r2);
  }
  col = mix(col, soft, clamp(uAds * .62 * smoothstep(.24, .9, r2) + uBoost * .5 * smoothstep(.2, .8, r2) + uDown * .5 * smoothstep(.1, .7, r2), 0., 1.));
  vec3 bloom = texture2D(tBloom, vUv).rgb;
  vec3 dirt = texture2D(tDirt, vUv).rgb;
  col = mix(col, bloom, uBloom);
  col += bloom * dirt * uDirt;
  col += texture2D(tStreak, vUv).rgb * vec3(.55, .74, 1.) * uStreak;
  if (vLight > .002) col += flare(vUv, uSunUv) * uFlare * uSunVis * vLight * (1. + dirt * 1.4);
  col *= uExposure;
  if (uFlash>.0001) {
    vec2 offset=(vUv-mix(vec2(.624,.374),vec2(.502,.437),uAds))*vec2(uAspect,1.);
    col += vec3(1.,.66,.32)*uFlash*exp(-9.7*dot(offset,offset))*(1.-emProtect*.72);
  }
  col = mix(aces(col), agx(col), .28);
  float l = luma(col);
  // Bpex split tone: cool slate-teal shadows, crisp golden-warm highlights
  col *= mix(vec3(.82, .98, 1.12), vec3(1.08, 1.0, .90), smoothstep(.04, .58, l));
  // subtle filmic S-curve
  col = mix(col, col * col * (3. - 2. * col), .26);
  col = col * .988 + vec3(.004, .006, .009);
  float sat = uSat * (1. - .7 * uLowHealth) * (1. - .4 * uDamage) * (1. - .55 * uDown);
  l = luma(col);
  col = mix(vec3(l), col, sat);
  col = mix(col, col * vec3(.82, 1.02, 1.12), uScan * .35);
  float vig = uVignette + uLowHealth * .5 + uAds * .22;
  float vr = smoothstep(.15 - uAds * .08, 1.05, r2);
  col *= 1. - vig * vr * vr * (3. - 2. * vr);
  float edge = smoothstep(.2, 1., r2);
  vec3 hurt=vec3(.6,.02,.01)*(.3+l);
  col=mix(col,hurt,uLowHealth*edge*edge*.25*(.75+.25*sin(uTime*5.)));
  col=mix(col,mix(hurt,vec3(.044,.353,.638)*(.38+l),uGuard),clamp(uDamage*edge*(.8-.21*uGuard),0.,1.));
  col = mix(col, vec3(.85, .16, .05) * (.35 + l * .8), uOutside * edge * (.45 + .1 * sin(uTime * 4.)));
  col+=slipstream(c,edge);
  if(uTactical.w>0. || uUltimate.w>0.){
    float p=max(uTactical.w>=0.?exp(-uTactical.w*5.2):0.,uUltimate.w>=0.?exp(-uUltimate.w*3.6):0.);
    col+=emitter()*p*.213*edge;
  }
  col *= 1. - uFade;
  col = toSRGB(clamp(col, 0., 1.));
  gl_FragColor = vec4(col, dot(col, vec3(.299, .587, .114)));
}`;

const FINAL = /* glsl */ `${COMMON}
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uTime, uGrain, uSharpen;
void main(){
  vec4 M = texture2D(tSrc, vUv);
  vec3 col = M.rgb;
  vec4 NW = texture2D(tSrc, vUv + vec2(-1., -1.) * uTexel), NE = texture2D(tSrc, vUv + vec2(1., -1.) * uTexel);
  vec4 SW = texture2D(tSrc, vUv + vec2(-1., 1.) * uTexel), SE = texture2D(tSrc, vUv + vec2(1., 1.) * uTexel);
  float lMin = min(M.a, min(min(NW.a, NE.a), min(SW.a, SE.a)));
  float lMax = max(M.a, max(max(NW.a, NE.a), max(SW.a, SE.a)));
  float contrast = lMax - lMin;
  if (contrast > max(.0312, lMax * .1)) {
    vec2 dir = vec2(-((NW.a + NE.a) - (SW.a + SE.a)), (NW.a + SW.a) - (NE.a + SE.a));
    float dr = max((NW.a + NE.a + SW.a + SE.a) * .03125, .0078125);
    float rcp = 1. / (min(abs(dir.x), abs(dir.y)) + dr);
    dir = clamp(dir * rcp, vec2(-8.), vec2(8.)) * uTexel;
    vec4 A = .5 * (texture2D(tSrc, vUv + dir * (1. / 3. - .5)) + texture2D(tSrc, vUv + dir * (2. / 3. - .5)));
    vec4 B = A * .5 + .25 * (texture2D(tSrc, vUv - dir * .5) + texture2D(tSrc, vUv + dir * .5));
    col = (B.a < lMin || B.a > lMax) ? A.rgb : B.rgb;
  }
  vec3 blur = (NW.rgb + NE.rgb + SW.rgb + SE.rgb) * .25;
  col += (M.rgb - blur) * uSharpen * (1. - smoothstep(.04, .22, contrast));
  vec2 seed = gl_FragCoord.xy + fract(uTime * vec2(7.31, 3.17)) * vec2(311.7, 173.3);
  float g = hash12(seed) + hash12(seed + 57.3) - 1.;
  float l = luma(col);
  col += g * uGrain * mix(1., .3, smoothstep(.25, .9, l)) * (.35 + .65 * smoothstep(0., .08, l));
  col += (hash12(gl_FragCoord.xy * 1.37 + 11.) + hash12(gl_FragCoord.xy * .71 + 3.) - 1.) / 255.;
  gl_FragColor = vec4(col, 1.);
}`;

export class Post {
  constructor(renderer) {
    this.r = renderer;
    this.params = {
      bloom: 0.085, bloomMix: 0.66, threshold: 0.0, dirt: 0.14, streak: 0.045, streakThr: 2.0, flare: 0.25, ca: 0.00038, vignette: 0.30,
      exposure: 1.01, sat: 1.17, grain: 0.005, sharpen: 0.32, aoStrength: 0.85, aoRadius: 1.05,
      shock:0, damage: 0, guard:0, lowHealth: 0, ads: 0, flash: 0, fade: 0, outside: 0, boost: 0, scan: 0, down: 0,
      sunUv: new THREE.Vector2(), sunVis: 0, sunCol: new THREE.Color(1, 0.82, 0.62),
    };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(g);
    this.quad.frustumCulled = false;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const mk = (fs, u) => new THREE.ShaderMaterial({ vertexShader: fs===COMPOSITE?SUN_VS:VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false, toneMapped: false });
    const uFront={value:0};
    this.mSSAO = mk(SSAO, { uFront,tDepth: { value: null }, uTexel: { value: new THREE.Vector2() }, uNear: { value: 0.05 }, uFar: { value: 1400 }, uFov: { value: 1.3 }, uAspect: { value: 16 / 9 }, uRadius: { value: 1.05 }, uBias: { value: 0.06 } });
    this.mAoBlur = mk(AO_BLUR, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });
    this.mDown = mk(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 }, uThreshold: { value: 0 } });
    this.mUp = mk(UP, { tLow: { value: null }, tHigh: { value: null }, uTexel: { value: new THREE.Vector2() }, uMix: { value: 0.65 } });
    this.mStreak = mk(STREAK, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() }, uThr: { value: 2.0 } });
    this.mDirt = mk(DIRT, { uAspect: { value: 16 / 9 } });
    this.mComp = mk(COMPOSITE, {uFront,
      tScene: { value: null }, tBloom: { value: null }, tBlur: { value: null }, tDirt: { value: null }, tAo: { value: null }, tStreak: { value: null }, tDepth: { value: null },
      uSunCol: { value: new THREE.Color() }, uCamPos: { value: new THREE.Vector3() }, uCamRight: { value: new THREE.Vector3() }, uCamUp: { value: new THREE.Vector3() }, uCamFwd: { value: new THREE.Vector3() }, uSunUv: { value: new THREE.Vector2() },
      uTime: { value: 0 }, uAspect: { value: 1 }, uNear: { value: 0.05 }, uFar: { value: 1400 }, uFov: { value: 1.3 }, uBloom: { value: 0 }, uDirt: { value: 0 }, uStreak: { value: 0 }, uFlare: { value: 0 }, uCA: { value: 0 }, uVignette: { value: 0 }, uExposure: { value: 1 }, uSunVis: { value: 0 }, uAoStrength: { value: 0.85 },
      uTactical:{value:new THREE.Vector4(0,0,0,-1)},uUltimate:{value:new THREE.Vector4(0,0,0,-1)},uOperator:{value:0},uSurge:{value:0},
      uShock:{value:0},uGuard:{value:0},uDamage: { value: 0 }, uLowHealth: { value: 0 }, uAds: { value: 0 }, uFlash: { value: 0 }, uFade: { value: 0 }, uSat: { value: 1 }, uOutside: { value: 0 }, uBoost: { value: 0 }, uScan: { value: 0 }, uDown: { value: 0 },
    });
    this.mFinal = mk(FINAL, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uTime: { value: 0 }, uGrain: { value: 0 }, uSharpen: { value: 0 } });
    this.down = []; this.up = [];
  }
  rt(w, h, type = THREE.HalfFloatType, o = {}) {
    return new THREE.WebGLRenderTarget(w, h, { type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false, ...o });
  }
  setSize(w, h) {
    w = Math.max(2, Math.floor(w)); h = Math.max(2, Math.floor(h));
    if (this.w === w && this.h === h && this.scene) return;
    this.w = w; this.h = h;
    for (const t of [this.scene, this.ldr, this.dirt, this.aoA, this.aoB, this.streakA, this.streakB, ...this.down, ...this.up]) t && t.dispose();
    const depthTex = new THREE.DepthTexture(w, h);
    depthTex.type = THREE.UnsignedIntType;
    this.scene = this.rt(w, h, THREE.HalfFloatType, { depthBuffer: true, depthTexture: depthTex, samples: 0 });
    this.ldr = this.rt(w, h, THREE.UnsignedByteType);
    const hw = Math.max(2, w >> 1), hh = Math.max(2, h >> 1);
    this.aoA = this.rt(hw, hh, THREE.HalfFloatType);
    this.aoB = this.rt(hw, hh, THREE.HalfFloatType);
    this.streakA = this.rt(Math.max(2, w >> 2), Math.max(2, h >> 2), THREE.HalfFloatType);
    this.streakB = this.rt(Math.max(2, w >> 2), Math.max(2, h >> 2), THREE.HalfFloatType);
    this.down = []; this.up = [];
    let cw = w, ch = h;
    for (let i = 0; i < 6; i++) { cw = Math.max(1, cw >> 1); ch = Math.max(1, ch >> 1); this.down.push(this.rt(cw, ch)); }
    for (let i = 0; i < 5; i++) this.up.push(this.rt(this.down[i].width, this.down[i].height));
    this.dirt = this.rt(512, 288, THREE.UnsignedByteType);
    this.mDirt.uniforms.uAspect.value = w / h;
    this.pass(this.mDirt, this.dirt);
  }
  pass(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.quad, this.cam); }
  render(time, camera,front=0) {
    const P = this.params;
    // 1. Half-res SSAO from world depth
    const au = this.mSSAO.uniforms;
    au.uFront.value=front;
    au.tDepth.value = this.scene.depthTexture;
    au.uTexel.value.set(1 / this.w, 1 / this.h);
    au.uNear.value = camera.near; au.uFar.value = camera.far;
    au.uFov.value = (camera.fov * Math.PI) / 180; au.uAspect.value = camera.aspect;
    au.uRadius.value = P.aoRadius;
    this.pass(this.mSSAO, this.aoA);
    // bilateral blur H + V
    this.mAoBlur.uniforms.tSrc.value = this.aoA.texture; this.mAoBlur.uniforms.uDir.value.set(1 / this.aoA.width, 0);
    this.pass(this.mAoBlur, this.aoB);
    this.mAoBlur.uniforms.tSrc.value = this.aoB.texture; this.mAoBlur.uniforms.uDir.value.set(0, 1 / this.aoA.height);
    this.pass(this.mAoBlur, this.aoA);

    // 2. Bloom downsample + upsample
    let src = this.scene.texture, sw = this.w, sh = this.h;
    for (let i = 0; i < this.down.length; i++) {
      const u = this.mDown.uniforms;
      u.tSrc.value = src; u.uTexel.value.set(1 / sw, 1 / sh); u.uFirst.value = i === 0 ? 1 : 0; u.uThreshold.value = P.threshold;
      this.pass(this.mDown, this.down[i]);
      src = this.down[i].texture; sw = this.down[i].width; sh = this.down[i].height;
    }
    let low = this.down[this.down.length - 1];
    for (let i = this.up.length - 1; i >= 0; i--) {
      const u = this.mUp.uniforms;
      u.tLow.value = low.texture; u.tHigh.value = this.down[i].texture; u.uTexel.value.set(1 / low.width, 1 / low.height); u.uMix.value = P.bloomMix;
      this.pass(this.mUp, this.up[i]);
      low = this.up[i];
    }

    // 3. Anamorphic horizontal streak
    this.mStreak.uniforms.tSrc.value = this.down[1].texture; this.mStreak.uniforms.uDir.value.set(3.5 / this.streakA.width, 0); this.mStreak.uniforms.uThr.value = P.streakThr;
    this.pass(this.mStreak, this.streakA);
    this.mStreak.uniforms.tSrc.value = this.streakA.texture; this.mStreak.uniforms.uDir.value.set(7.5 / this.streakA.width, 0); this.mStreak.uniforms.uThr.value = 0;
    this.pass(this.mStreak, this.streakB);

    // 4. Composite
    const c = this.mComp.uniforms;
    c.tScene.value = this.scene.texture; c.tBloom.value = this.up[0].texture; c.tBlur.value = this.down[1].texture; c.tDirt.value = this.dirt.texture;
    c.tAo.value = this.aoA.texture; c.tStreak.value = this.streakB.texture; c.tDepth.value = this.scene.depthTexture;
    c.uCamPos.value.copy(camera.position);
    camera.matrixWorld.extractBasis(c.uCamRight.value, c.uCamUp.value, c.uCamFwd.value);
    c.uCamFwd.value.negate();
    c.uNear.value = camera.near; c.uFar.value = camera.far; c.uFov.value = (camera.fov * Math.PI) / 180;
    c.uTime.value = time; c.uAspect.value = this.w / this.h;
    c.uBloom.value = P.bloom; c.uDirt.value = P.dirt; c.uStreak.value = P.streak; c.uFlare.value = P.flare; c.uCA.value = P.ca; c.uVignette.value = P.vignette; c.uExposure.value = P.exposure;
    c.uSunUv.value.copy(P.sunUv); c.uSunVis.value = P.sunVis; c.uSunCol.value.copy(P.sunCol); c.uAoStrength.value = P.aoStrength;
    c.uShock.value=P.shock;c.uGuard.value=P.guard;c.uDamage.value = P.damage; c.uLowHealth.value = P.lowHealth; c.uAds.value = P.ads; c.uFlash.value = P.flash; c.uFade.value = P.fade; c.uSat.value = P.sat;
    c.uOutside.value = P.outside; c.uBoost.value = P.boost; c.uScan.value = P.scan; c.uDown.value = P.down;
    c.uOperator.value=P.legend||0;
    c.uSurge.value=P.surge||0;
    const writePulse=(v,wave)=>{
      const age=wave?P.matchTime-wave.t:-1;
      if(age>=0&&age<1.7)v.set(wave.x,wave.y,wave.z,age);
      else v.w=-1;
    };
    writePulse(c.uTactical.value,P.tactical);
    writePulse(c.uUltimate.value,P.ultimate);
    this.pass(this.mComp, this.ldr);

    // 5. FXAA + sharpen + grain
    const f = this.mFinal.uniforms;
    f.tSrc.value = this.ldr.texture; f.uTexel.value.set(1 / this.w, 1 / this.h); f.uTime.value = time; f.uGrain.value = P.grain; f.uSharpen.value = P.sharpen;
    this.pass(this.mFinal, null);
  }
}
