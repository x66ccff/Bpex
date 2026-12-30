import {gradeCore} from './grading.js';
import {paving} from './paving.js';
// Heightfield terrain: dunes + flattened plateaus + canyon rise, splat-shaded (sand / road / rock).
import * as THREE from 'three';
import { fbm2, ridge2, smooth, clamp, lerp, hypot } from '../core/math.js';
import { TextureFactory } from '../render/textures.js';

export const ROAD_R = 100;
const flats = []; // {x,z,r,f,h}

export function roadDist(x,z) {
  const f=smooth(45,93,Math.max(Math.abs(x),Math.abs(z)));
  const w=(Math.sin(x*.052+z*.047)*2.35+Math.sin(z*.094-x*.102)*1.62)*f;
  const a=Math.atan2(z,x), r=hypot(x,z);
  const ring=ROAD_R+6.35*Math.sin(a*3+.45)+4.65*Math.sin(a*5-.6)+5.6*Math.cos(a*2+1.68)-4.24+2.85*Math.sin(a*8-.4);
  return Math.max(0,Math.min(Math.abs(x+w),Math.abs(z+w),Math.abs(r-ring)));
}
// Aprons are shared by the surface shader, footsteps and impact effects.
const yards=[];
export function hardstand(x,z,w,d) { yards.push({x,z,w,d}); }
export function pavedAt(x,z){
  if(roadDist(x,z)<3.68 && hypot(x,z)<141) return true;
  for(const q of yards) if(Math.abs(x-q.x)<q.w*.5 && Math.abs(z-q.z)<q.d*.5) return true;
  return false;
}
// Elongated alluvial ridges break open sightlines without closing the access roads.
const banks=[
  [-66,-31,25,11,.86,5.25], [-46,-54,12,25,-.76,6.3],
  [-22,-75,22,8,.46,-3.5], [27,-69,11,26,.76,6.5],
  [58,-49,23,10,-.54,5.2], [71,-29,15,13,.29,4.1],
  [68,29,20,13,-.36,-3.36], [45,54,17,12,.61,5.2],
  [18,76,13,20,-.23,6.35], [-17,75,14,10,.62,3.6],
  [-60,44,15,31,-.83,4.42], [-75,14,12,23,.38,4.2],
  [-106,13,16,32,-.47,6.83], [-72,-98,24,11,.42,-4.6],
  [-30,-136,8,28,.37,8.22], [49,-122,17,32,.42,8.8],
  [111,-48,21,14,-.18,5.3], [124,6,13,12,-.77,4.3],
  [114,81,14,34,.96,7.5], [67,122,18,33,.71,5.4],
  [8,139,18,31,.57,4.1], [-44,121,13,32,.84,7.2], [-98,74,25,14,-.84,-3.1],
].map(([x,z,l,w,a,h])=>({x,z,h,co:Math.cos(a)/l,si:Math.sin(a)/l,ct:Math.cos(a)/w,st:Math.sin(a)/w,b:Math.max(l,w)+5}));
function baseHeight(x,z,rd) {
  const r = hypot(x, z);
  const dunes = fbm2(x * 0.0105 + 3.1, z * 0.0105 - 1.7, 4) * 9 + (ridge2(x * 0.026, z * 0.026, 3) - 0.55) * 2.2;
  const core = smooth(52, 86, Math.max(Math.abs(x), Math.abs(z)) * 0.65 + r * 0.35);
  let h=dunes*core;
  if (r>48 && r<208) {
    const ramp=smooth(51,76,r)*(1-smooth(177,208,r));
    const warp=fbm2(x*.059,z*.045,3);
    let rise=0;
    const xx=x+warp*6.3, zz=z+Math.sin(x*.16+z*.072)*1.22;
    for(const b of banks){
      const u=xx-b.x,v=zz-b.z;
      if (Math.abs(u)>b.b||Math.abs(v)>b.b)continue;
      const d=(u*b.co+v*b.si)**2+(v*b.ct-u*b.st)**2;
      if (d<1)rise+=b.h*(1-smooth(.035,1,d));
    }
    const rim = (ridge2(x*.052,z*.045,3)-.65)*4.4+warp*3.5;
    h+=ramp*(dunes*.45+(rise+rim)*smooth(3.3,10.,rd));
  }
  // canyon rim rises steeply beyond the playable radius
  h += Math.pow(smooth(158, 214, r), 1.6) * 16 + smooth(214, 300, r) * 6;
  return h;
}
export function flatten(x, z, r, f, h = null) {
  flats.push({ x, z, r, f, h: h ?? baseHeight(x,z,roadDist(x,z)) });
}
const HALF=184, COUNT=HALF*2+1;
let elevations;
export function heightAt(x,z) {
  if(elevations && x>=-HALF && x<HALF && z>=-HALF && z<HALF){
    const i=Math.floor(x),j=Math.floor(z),u=x-i,v=z-j,k=(HALF+j)*COUNT+i+HALF;
    const a=elevations[k],b=elevations[k+1],c=elevations[k+COUNT],d=elevations[k+COUNT+1];
    return u+v<=1 ? a+(b-a)*u+(c-a)*v : d+(c-d)*(1-u)+(b-d)*(1-v);
  }
  return survey(x,z);
}
function survey(x,z) {
  const rd=roadDist(x,z);
  let h=baseHeight(x,z,rd);
  for (const F of flats) {
    const d = hypot(x - F.x, z - F.z);
    if (d < F.r + F.f) h = lerp(h, F.h, 1 - smooth(F.r, F.r + F.f, d));
  }
  // roads: soften toward a smoothed height
  if (rd<9 && hypot(x,z)<175) h-=(1-smooth(3,9,rd))*.13;
  const flat=smooth(15,20,Math.max(Math.abs(x),Math.abs(z)));
  h=h*flat - .055*(1-flat);
  return h;
}
export function normalAt(x, z, out = new THREE.Vector3()) {
  const e = 0.51;
  return out.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
}

export function buildTerrain(M, size=640, seg=408) {
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  // The playable mesh and simulation share the same metre grid and triangle diagonal.
  const crop=seg/2-HALF;
  const coord=i=>Math.abs(i)<=HALF?i:Math.sign(i)*(HALF+(size/2-HALF)*((Math.abs(i)-HALF)/crop)**1.34);
  elevations=new Float32Array(COUNT*COUNT);
  for(let j=0;j<=seg;j++) for(let i=0;i<=seg;i++){
    const x=coord(i-seg/2),z=coord(j-seg/2);
    const y=survey(x,z);
    pos.setXYZ(j*(seg+1)+i,x,y,z);
    if(i>=crop && j>=crop && i<=seg-crop && j<=seg-crop)elevations[(j-crop)*COUNT+i-crop]=y;
  }
  gradeCore(elevations,COUNT,HALF,flats);
  for(let j=0;j<COUNT;j++)for(let i=0;i<COUNT;i++)
    pos.setY((j+crop)*(seg+1)+i+crop,elevations[j*COUNT+i]);
  // Use normals of the triangles actually drawn. Additional high frequency relief is in the splat.
  geo.computeVertexNormals();
  geo.deleteAttribute('uv');
  geo.computeBoundingSphere();

  const sand = M.sets.sand, rock = M.sets.rock;
  const aoTex = TextureFactory.canvas(4, 4, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 4, 4); }, false);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const uniforms = {
    tSandA: { value: sand.map }, tSandN: { value: sand.normalMap }, tSandO: { value: sand.orm },
    tRockA: { value: rock.map }, tRockN: { value: rock.normalMap }, tRockO: { value: rock.orm },
    tCuts:{value:paving()}, tPave: { value:M.sets.asphalt.map }, tPaveN:{value:M.sets.asphalt.normalMap},
    tYard:{ value:aoTex }, tAO: { value: aoTex }, uAOScale: { value: 1 / 420 },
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
        uniform sampler2D tSandA, tSandN, tSandO, tRockA, tRockN, tRockO, tPave, tPaveN, tCuts, tYard, tAO; uniform float uAOScale;
        vec3 tA; vec3 tO; vec3 tNw;
        float th(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float tn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f); return mix(mix(th(i), th(i + vec2(1,0)), u.x), mix(th(i + vec2(0,1)), th(i + vec2(1,1)), u.x), u.y); }
        float tf(vec2 p){ return tn(p) * .5 + tn(p * 2.1) * .25 + tn(p * 4.3) * .125 + tn(p * 8.7) * .0625; }
        vec4 roadFrame(vec2 p) {
          float f=smoothstep(45.,93.,max(abs(p.x),abs(p.y)));
          float w=(sin(p.x*.052+p.y*.047)*2.35+sin(p.y*.094-p.x*.102)*1.62)*f;
          float a=atan(p.y,p.x);
          float d=length(p)-(100.+6.35*sin(a*3.+.45)+4.65*sin(a*5.-.6)+5.6*cos(a*2.+1.68)-4.24+2.85*sin(a*8.-.4));
          float crossD=min(abs(p.x+w),abs(p.y+w));
          vec2 axis=abs(p.x+w)<abs(p.y+w)?p.xy:p.yx;
          vec2 lane=abs(d)<crossD?vec2(d,a*99.949304):vec2(axis.x+w,axis.y);
          return vec4(lane,abs(d),crossD);
        }`)
      .replace('#include <map_fragment>', `
        {
          vec3 gn = normalize(vWN);
          float dist = length(vWP - cameraPosition);
          vec2 p = vWP.xz;
          // sand: two scales blended by distance to kill tiling
          vec2 u1 = p * .19 + .106*vec2(tn(p*.33),tn(p*.24+8.)), u2 = mat2(.072,.046,-.046,.072)*p + .37;
          float far = smoothstep(12., 70., dist);
          vec3 a1 = texture2D(tSandA, u1).rgb, a2 = texture2D(tSandA, u2).rgb;
          vec3 o1 = texture2D(tSandO, u1).rgb, o2 = texture2D(tSandO, u2).rgb;
          vec3 n1 = texture2D(tSandN, u1).xyz * 2. - 1., n2 = texture2D(tSandN, u2).xyz * 2. - 1.;
          vec3 sa=mix(a1*(.69+.66*a2.g),a2,far*.62);
          vec3 so = mix(o1, o2, far * .6);
          vec3 sn = normalize(mix(n1, n2, far * .7) * vec3(1., 1., 1.));
          // macro variation: sun-bleached desert clay + warm terracotta + dry scrub patches
          float m1 = tf(p * .011), m2 = tf(p * .042 + 9.), m3 = tf(p * .13 - 4.);
          sa *= mix(vec3(.78, .68, .60), vec3(1.16, 1.05, .92), m1);
          sa = mix(sa, sa * vec3(.92, .74, .58), smoothstep(.52, .78, m2) * .55);
          sa = mix(sa, sa * vec3(.86, .88, .76), smoothstep(.62, .85, m3) * .35);
          // Chipped stone and coarse gravel at a scale independent of the dune ripples.
          vec2 guv=mat2(.73,.36,-.36,.73)*p;
          vec3 micro=texture2D(tPave,guv).rgb;
          vec2 splits=texture2D(tPaveN,guv).xy*2.-1.;
          float gravelNear=1.-smoothstep(6.,34.,dist);
          float grit=clamp((micro.r-.135)*7.,-.56,.62);
          float clay=smoothstep(.34,.73,m3*.38+m2*.3+tn(p*.6)*.17+a1.r*.19);
          sa*=mix(vec3(.81,.65,.48),vec3(1.22,1.13,1.02),clay);
          sa*=1.+grit*.52*gravelNear;
          float wash=smoothstep(.48,.74,.33*m2+.24*m3+.43*tf(p*.055+vec2(9.,2.)));
          sa*=mix(vec3(1.08,.96,.84),vec3(.47,.56,.49),wash);
          float outcrop=smoothstep(59.,113.,length(p))*smoothstep(.32,.75,m2+.4*sin(p.y*.036+p.x*.063));
          sa=mix(sa,sa*vec3(.69,.42,.28),outcrop*.83);
          float brush=smoothstep(.095,.42,max(-p.x,p.y)/256.)*smoothstep(.45,.77,m3+.22*wash);
          sa=mix(sa,vec3(.19,.145,.068)*(1.+grit*.46),.42*brush);
          sn.xy+=splits*.54*gravelNear;
          // Dust over broken asphalt. Painted markings share its contours and wear.
          vec4 route=roadFrame(p);
          float rd=abs(route.x), radius=length(p);
          float junction=1.-smoothstep(3.9,6.,max(route.z,route.w));
          float erode=tn(p*1.15)*.7+tn(p*4.4)*.3;
          float edge=rd+(erode-.5)*.42+(m3-.46)*.72;
          float endRoad=1.-smoothstep(117.,139.,radius+erode*6.);
          float extent=(1.-smoothstep(3.77,4.13,edge))*endRoad;
          vec2 yardUv=p*uAOScale+.5;
          vec3 apron=texture2D(tYard,yardUv).rgb;
          float yard=apron.r;
          float yardMask=smoothstep(.21,.69,yard+(erode-.52)*.25);
          vec2 pavUV=p*.216;
          vec3 ch=texture2D(tPave,pavUV).rgb;
          vec2 rough=texture2D(tPaveN,pavUV).xy*2.-1.;
          float oil=tn(vec2(p.x*.35+p.y*.07,p.y*.51))*.73+tn(p*.98)*.27;
          float dust=clamp(.11+smoothstep(.45,.79,.57*m3+.32*erode+.11*oil)*.56+
            smoothstep(2.55,4.28,edge)*.52,.0,1.);
          vec3 flaws=texture2D(tCuts,p*.106).rgb;
          vec2 faultUv=mat2(.081,.038,-.038,.081)*p+.283;
          vec3 repair=texture2D(tCuts,faultUv).rgb;
          float breaks=max(flaws.r*(.56+.69*oil),repair.r*.78)*(1.-far*.63);
          float tar=clamp(flaws.b*(.54+.711*erode)+repair.b*.55,0.,1.);
          float lane=route.x+.047*sin(.42*route.y)+.14*sin(.122*route.y);
          float ruts=abs(abs(abs(lane)-1.79)-.86);
          float tracks=1.-smoothstep(.07,.34,ruts);
          vec3 pave=ch*vec3(.49,.58,.66)*(.66+oil*.66);
          float tread=texture2D(tCuts,vec2(lane/7.16,route.y*.123)).g;
          float brake=smoothstep(.24,.85,m3*.4+oil*.6);
          float smear=tread*(.21+.29*brake)+tracks*.189;
          pave*=.86+.464*oil+.13*(erode-.483);
          pave*=1.-.18*tracks;
          float plume=tf(vec2(route.y*.23+route.x*.29,route.x*.42));
          dust=clamp(dust*.89+smoothstep(.38,.819,plume*.65+erode*.247+rd*.046)*.55-.235*smear,0.,1.);
          float chip=smoothstep(.21,.61,erode*.37+.36*o1.r+grit*.76+.05*m2);
          float aa=clamp(fwidth(rd)*.6,.009,.095);
          float shoulder=1.-smoothstep(.065-aa,.065+aa,abs(rd-3.33));
          float stripe=1.-smoothstep(.077-aa,.077+aa,rd);
          float dashes=1.-smoothstep(1.25,1.31,abs(mod(route.y+3.14,6.28)-3.14));
          float wear=clamp(.253+chip*.73+.63*grit+(erode-.38)*.82-.72*breaks,.0,.972)*(1.-junction);
          pave=mix(pave,vec3(.78,.69,.46),stripe*dashes*wear);
          pave=mix(pave,vec3(.94,.42,.077),shoulder*wear);
          pave*=1.-min(.53,smear);
          vec3 concrete=vec3(.247,.227,.193)*(.56+.7*oil+.49*grit);
          vec2 lines=abs(fract(p*.228)-.5);
          float seam=smoothstep(.486,.499,max(lines.x,lines.y))*(1.-smoothstep(10.,32.,dist));
          concrete*=1.-seam*.52;
          float paved=max(extent,yardMask*.91);
          vec3 path=mix(concrete,pave,extent);
          path*=1.-.52*min(1.,breaks);
          path=mix(path,path*vec3(.24,.28,.36),tar*.74);
          path*=1.-.21*smoothstep(.24,.62,breaks+tar);
          float yardWet=yardMask*(1.-extent);
          float seal=clamp(.96+.48*grit-.57*breaks-.29*tar+.42*(erode-.44),.12,1.)*yardWet;
          path=mix(path,vec3(.966,.457,.043),apron.g*seal);
          path=mix(path,vec3(.846,.847,.776),apron.b*seal);
          float mixRoad=paved*(1.-dust*(.81-.51*yardWet));
          sa=mix(sa,path*(1.+grit*.7*gravelNear),mixRoad);
          sn=normalize(mix(sn,vec3(rough*.66+splits*.29*gravelNear,1.),mixRoad));
          so.g=mix(so.g,.749-.084*tracks-.188*tar-.057*tread+.136*grit,mixRoad);
          vec2 cutGrad=flaws.rr-vec2(texture2D(tCuts,p*.106+vec2(.00122,0.)).r,
             texture2D(tCuts,p*.106+vec2(0.,.00122)).r);
          sn.xy+=clamp(cutGrad,-.55,.55)*mixRoad*gravelNear*.41;
          so.r*=1.-.19*tracks*extent;
          // rock on slopes (triplanar) with strata by height
          float slope = 1. - gn.y;
          float rk = smoothstep(.115,.286,slope+(m2-.5)*.17+(m3-.51)*.073)*(1.-.95*yardMask);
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
          vec3 sandN = normalize(gn + vec3(sn.x, 0., sn.y) * .92);
          tA = mix(sa, ra, rk);
          tO = mix(so, ro, rk);
          tNw = normalize(mix(sandN, rn, rk));
          // baked contact AO from structures
          float ao = texture2D(tAO, vWP.xz * uAOScale + .5).r;
          tO.r *= ao;
          tA *= mix(.42, 1., ao);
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
export function bakeTerrainAO(mesh, boxes, spots) {
  const N = 2048, S = 420;
  const tex = TextureFactory.canvas(N, N, (c) => {
    c.fillStyle = '#fff'; c.fillRect(0, 0, N, N);
    c.translate(N / 2, N / 2); c.scale(N / S, N / S);
    const stamp = document.createElement('canvas');
    stamp.width = stamp.height = 48;
    const pen = stamp.getContext('2d'), shade = pen.createRadialGradient(24,24,0,24,24,24);
    shade.addColorStop(0, '#180e08cf'); shade.addColorStop(.42, '#32190056'); shade.addColorStop(1, '#49290000');
    pen.fillStyle = shade; pen.fillRect(0,0,48,48);
    for (const [plants, size] of [[spots.grass,.52], [spots.shrubs,1.1], [spots.trees,2.3]]) {
      for (const {x,z,s} of plants) {
        const r = s * size;
        c.drawImage(stamp, x-r, z-r, 2*r, 2*r);
      }
    }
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
  const yardsTex=TextureFactory.canvas(N,N,(g)=>{
    g.fillStyle='#000';g.fillRect(0,0,N,N);
    g.translate(N/2,N/2);g.scale(N/S,N/S);
    for(const {x,z,w,d} of yards){
      g.fillStyle='#e40000';g.fillRect(x-w/2,z-d/2,w,d);
      g.strokeStyle='#8d0000';g.lineWidth=.54;g.strokeRect(x-w/2,z-d/2,w,d);
    }
    // Spare channels carry worn ochre and white markings. Drawing into
    // this surface keeps every stripe on the slope without decal shimmer.
    const ochre='#ffff00',ivory='#ff00ff';
    for(const sx of [-1,1])for(const sz of [-1,1]){
      g.save();
      g.scale(sx,sz);
      g.fillStyle=ochre;
      for(const x of [24.89,31.11]){
        g.fillRect(x,11.2,.211,7.03);
        g.fillRect(x,29.67,.211,8.82);
      }
      for(const z of [5.66,10.3]){
        g.fillRect(31,z,9.38,.178);
        g.fillRect(51,z,4.45,.178);
      }
      for(const x of [18.65,37.34]){
        g.fillRect(x,18.3,.177,12.07);
        g.fillRect(x<20?x:x-1.85,30.24,2,.177);
      }
      for(const z of [17.81,30.06]){
        g.fillStyle=ivory;
        g.fillRect(25.05,z,5.93,.225);
        g.fillStyle=ochre;
        for(let i=0;i<9;i++){
          g.save();g.translate(25.41+.648*i,z<20?z-.91:z+.52);
          g.transform(1,0,.46,1,0,0);g.fillRect(0,0,.295,.602);g.restore();
        }
      }
      g.fillStyle=ivory;
      for(const z of [33.5,34.58]){
        g.beginPath();g.moveTo(26.9,z+.06);g.lineTo(28,z-.68);g.lineTo(29.1,z+.06);
        g.lineTo(29.1,z+.518);g.lineTo(28,z-.189);g.lineTo(26.9,z+.518);g.fill();
      }
      g.restore();
    }
  },false);
  yardsTex.flipY=false;
  mesh.material.userData.terrain.tYard.value=yardsTex;
  mesh.material.userData.terrain.tAO.value = tex;
  mesh.material.userData.terrain.uAOScale.value = 1 / S;
}
