import {edited} from './assemblies.js';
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

// Ray against the actual heightfield. Walk horizontal cells once and
// reject any whose four corners lie below the whole segment. In a
// candidate cell, clearance is linear on either side of its diagonal.
// The outer rows are wider than one metre, so use their rendered positions.
let axis,vertices;
function cell(x,n){
  if(x>=-HALF&&x<HALF)return Math.floor(x)+n/2;
  let i=x<0?0:n/2+HALF;
  while(i+1<n&&axis[i+1]<=x)i++;
  return i;
}
export function groundHit(o,v,limit){
  if(!axis)return limit;
  const n=axis.length-1,extent=axis[n],row=3*(n+1);
  let t=0;
  const sx=v.x<0?-1:1,sz=v.z<0?-1:1;
  const ix=Math.abs(v.x)<1e-10?0:1/v.x,iz=Math.abs(v.z)<1e-10?0:1/v.z;
  if(Math.abs(o.x)>extent||Math.abs(o.z)>extent){
    if(!ix&&Math.abs(o.x)>extent||!iz&&Math.abs(o.z)>extent)return limit;
    t=Math.max(0,(-sx*extent-o.x)*ix,(-sz*extent-o.z)*iz);
    if(ix&&(sx*extent-o.x)*ix<=t||iz&&(sz*extent-o.z)*iz<=t)return limit;
  }
  let i=cell(o.x+v.x*t,n),j=cell(o.z+v.z*t,n);
  while(i>=0&&j>=0&&i<n&&j<n&&t<limit){
    const x=axis[i],X=axis[i+1],z=axis[j],Z=axis[j+1];
    const tx=ix?((sx>0?X:x)-o.x)*ix:Infinity;
    const tz=iz?((sz>0?Z:z)-o.z)*iz:Infinity;
    const end=Math.min(tx,tz,limit);
    const k=j*row+i*3+1;
    const a=vertices[k],b=vertices[k+3],c=vertices[k+row],d=vertices[k+row+3];
    const low=o.y+v.y*(v.y<0?end:t);
    if(low<Math.max(a,b,c,d)){
      const u=(o.x+v.x*t-x)/(X-x),w=(o.z+v.z*t-z)/(Z-z);
      const U=(o.x+v.x*end-x)/(X-x),W=(o.z+v.z*end-z)/(Z-z);
      const l=u+w-1,r=U+W-1;
      let h=o.y+v.y*t-(l<=0?a+(b-a)*u+(c-a)*w:d+(c-d)*(1-u)+(b-d)*(1-w));
      if(t===0&&h<-.05)return limit;
      if(l*r<0){
        const f=l/(l-r),mid=t+(end-t)*f;
        const g=o.y+v.y*mid-c-(b-c)*(u+(U-u)*f);
        if(g<0)return h<=0?t:t+(mid-t)*h/(h-g);
        t=mid;h=g;
      }
      const g=o.y+v.y*end-(r<=0?a+(b-a)*U+(c-a)*W:d+(c-d)*(1-U)+(b-d)*(1-W));
      if(g<0)return h<=0?t:t+(end-t)*h/(h-g);
    }
    if(tx<=end)i+=sx;
    if(tz<=end)j+=sz;
    t=end;
  }
  return limit;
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
  const plaza=heightAt(0,0)+.07;
  for(let j=-15;j<=15;j++)for(let i=-15;i<=15;i++)elevations[(j+HALF)*COUNT+i+HALF]=plaza;
  for(let j=0;j<COUNT;j++)for(let i=0;i<COUNT;i++)
    pos.setY((j+crop)*(seg+1)+i+crop,elevations[j*COUNT+i]);
  // Use normals of the triangles actually drawn. Additional high frequency relief is in the splat.
  vertices=pos.array;
  axis=Float32Array.from({length:seg+1},(_,i)=>pos.getX(i));
  geo.computeVertexNormals();
  const soil=excavate(geo,seg,crop);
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
      .replace('#include <common>', '#include <common>\nattribute vec3 burn; varying vec3 wound; varying vec3 vWP; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(position, 1.)).xyz; vWN = normal;wound=burn;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 wound; varying vec3 vWP; varying vec3 vWN;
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
          if(max(abs(p.x),abs(p.y))<15.){
            float paint=(1.-smoothstep(.21,.27,abs(mod(p.x+2.,4.)-2.)))*(1.-smoothstep(1.41,1.5,abs(abs(p.y)-11.)));
            path=concrete*(1.+paint*.867*step(abs(p.x),13.))*(.943-.28*breaks);
            paved=1.;
          }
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
          if(wound.z>.002){
            float scorch=wound.z;
            vec2 w=wound.xy;
            float radial=length(w);
            float turns=atan(w.y,w.x+.00001)/6.283185;
            float cut=tn(p*3.13);
            float noise=grit*.12+.18*(cut-.5)+.112*splits.x;
            float crack=abs(fract(turns*11.+radial*.412+noise*.798+.347*tn(p*1.72)+.093*tn(p*9.))-.5);
            float ray=smoothstep(.009,.034,crack)*smoothstep(.07,.14,crack);
            float soil=smoothstep(.03,.23,scorch)*(1.-smoothstep(.57,.9,scorch));
            float ash=smoothstep(.36,.96,scorch+.18*(cut-.5)+noise);
            float fractured=1.-smoothstep(.004,.022,crack+noise*.091);
            float chips=tn(p*13.1);
            float wreck=smoothstep(.12,.36,scorch+noise+.142*(1.-ray)*paved);
            vec3 fresh=mix(vec3(.511,.285,.123),vec3(.188,.129,.092),paved);
            fresh*=.898+splits.y*.42+grit*.68+.21*chips;
            vec3 edge=vec3(.762,.598,.431)*(.77+grit);
            fresh=mix(fresh,edge,.39*smoothstep(.712,.96,cut+.32*grit));
            float wAsh=.052+.042*(1.-paved);
            vec3 carbon=vec3(wAsh,wAsh*.702,wAsh*.47)*(.66+.31*splits.x+chips*.61+.31*grit);
            tA=mix(tA,fresh,wreck*.91*(1.-.33*ash));
            tA*=1.-.182*soil;
            tA=mix(tA,carbon,(.714+.232*paved)*ash);
            float sandFan=soil*(1.-paved)*smoothstep(.32,.867,cut*.73+erode*.51+splits.y*.227);
            tA=mix(tA,vec3(.77,.477,.231)*(.87+.37*grit),sandFan*.56);
            tA*=1.-.84*paved*fractured*soil;
            tA*=1.+.33*(1.-ray)*wound.z*paved;
            tO.g=mix(tO.g,.964,min(1.,ash+soil));
            tNw=normalize(tNw+.59*scorch*vec3(splits.x,0.,splits.y));
          }
          diffuseColor.rgb *= tA;
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(tO.g * 1.05, .3, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tNw, 0.)).xyz);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= tO.r; reflectedLight.indirectSpecular *= tO.r;`);
  };
  // Shadow and eye cameras see different strips. Share the original
  // vertices and wound data across both, selecting only index ranges.
  const mesh=new THREE.Group();
  mesh.name='terrain';mesh.userData.soil=soil;mesh.userData.terrain=uniforms;
  const columns=17,rows=34,projection=new THREE.Matrix4(),view=new THREE.Frustum();
  const point=new THREE.Vector3(),tri=geo.index.array;
  for(let z=0;z<seg;z+=rows){
    const part=new THREE.BufferGeometry(),end=Math.min(z+rows,seg);
    for(const [name,a] of Object.entries(geo.attributes))part.setAttribute(name,a);
    const tiles=[],index=new Uint32Array((end-z)*seg*6),bounds=new THREE.Box3();
    let head=0;
    for(let x=0;x<seg;x+=columns){
      const bb=new THREE.Box3(),first=head,last=Math.min(x+columns,seg);
      for(let j=z;j<=end;j++){
        for(let i=x;i<=last;i++)bb.expandByPoint(point.fromBufferAttribute(pos,j*(seg+1)+i));
        if(j===end)break;
        const from=(seg*j+x)*6,next=(seg*j+last)*6;
        index.set(tri.subarray(from,next),head);head+=next-from;
      }
      // Include the deepest allowed crater, lip and normal bias.
      bb.min.y-=1.41;bb.max.y+=.24;bounds.union(bb);
      tiles.push({first,end:head,bb});
    }
    part.setIndex(new THREE.BufferAttribute(index,1));
    part.boundingSphere=bounds.getBoundingSphere(new THREE.Sphere());
    const strip=new THREE.Mesh(part,mat);
    strip.castShadow=strip.receiveShadow=true;
    const clip=camera=>{
      projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      view.setFromProjectionMatrix(projection);
      let lo=0,hi=tiles.length-1;
      while(lo<=hi&&!view.intersectsBox(tiles[lo].bb))lo++;
      while(hi>lo&&!view.intersectsBox(tiles[hi].bb))hi--;
      if(lo>hi)part.setDrawRange(0,0);
      else part.setDrawRange(tiles[lo].first,tiles[hi].end-tiles[lo].first);
    };
    strip.name='terrain';
    strip.onBeforeRender=(r,s,c)=>clip(c);
    strip.onBeforeShadow=(r,o,c,sun)=>clip(sun);
    mesh.add(strip);
  }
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
  mesh.userData.terrain.tYard.value=yardsTex;
  mesh.userData.terrain.tAO.value = tex;
  mesh.userData.terrain.uAOScale.value = 1 / S;
}

// Blasts edit the same mesh samples used by movement, sweeps and shots.
function excavate(geo,seg,crop){
  const {position:pos,normal:nor}=geo.attributes,row=seg+1;
  const pristine=elevations.slice(),normals=nor.array.slice();
  const burn=new THREE.BufferAttribute(new Float32Array(pos.count*3),3);
  geo.setAttribute('burn',burn);
  for(const a of [pos,nor,burn])a.setUsage(THREE.DynamicDrawUsage);
  let changed=false;
  const upload=(a,start,count)=>{a.addUpdateRange(start*a.itemSize,count*a.itemSize);a.needsUpdate=true};
  return {
    reset(){
      if(!changed)return;
      changed=false;
      elevations.set(pristine);nor.array.set(normals);burn.array.fill(0);
      for(let j=0;j<COUNT;j++)for(let i=0;i<COUNT;i++)
        pos.setY((j+crop)*row+i+crop,elevations[j*COUNT+i]);
      for(const a of [pos,nor,burn]){a.clearUpdateRanges();a.needsUpdate=true}
    },
    blast({x,y,z}){
      const h=y-heightAt(x,z);
      if(h>2.34||h<-.72||Math.abs(x)>177.49||Math.abs(z)>177.49)return 0;
      const compact=pavedAt(x,z),power=1-smooth(.36,2.34,h);
      const r=(compact?2.41:3.09)*(.59+.41*power);
      const m=Math.ceil(r*1.41),cx=Math.round(x)+HALF,cz=Math.round(z)+HALF;
      const depth=power*(compact?.574:.961);
      if(edited)for(let j=cz-m-1;j<=cz+m+1;j++){
        const start=((j+crop)*row+cx-m-1+crop)*3;
        for(const a of [pos,nor,burn])edited(a,start,start+(2*m+3)*3);
      }
      for(let j=cz-m;j<=cz+m;j++){
        for(let i=cx-m;i<=cx+m;i++){
          const k=j*COUNT+i,u=(j+crop)*row+i+crop;
          const dx=i-HALF-x,dz=j-HALF-z;
          const a=Math.atan2(dz,dx), rough=Math.sin(7*a+cx)*.036+Math.sin(4*a-cz)*.046;
          const d=Math.hypot(dx,dz)/r*(1+rough);
          if(d>1.34)continue;
          const basin=1-smooth(.043,.964,d);
          const lip=smooth(.626,.936,d)*(1-smooth(.943,1.284,d))*(.143+rough);
          const v=(lip-basin)*depth,old=elevations[k]-pristine[k];
          const cut=v>0?old<-.02?old:Math.max(old,v):Math.min(old+v*.317,v);
          elevations[k]=pristine[k]+clamp(cut,compact?-.887:-1.36,.173);
          pos.setY(u,elevations[k]);
          const hot=power*(1-smooth(.067,1.37,d));
          if(hot>burn.getZ(u))burn.setXYZ(u,dx/r,dz/r,hot);
        }
        const from=(j+crop)*row+cx-m+crop;
        upload(pos,from,2*m+1);upload(burn,from,2*m+1);
      }
      for(let j=cz-m-1;j<=cz+m+1;j++){
        for(let i=cx-m-1;i<=cx+m+1;i++){
          const k=j*COUNT+i,u=(j+crop)*row+i+crop;
          const dx=elevations[k-1]-elevations[k+1], dz=elevations[k-COUNT]-elevations[k+COUNT];
          const inv=1/Math.hypot(dx,2,dz);
          nor.setXYZ(u,dx*inv,2*inv,dz*inv);
        }
        upload(nor,(j+crop)*row+cx-m-1+crop,2*m+3);
      }
      changed=true;
      return r;
    }
  }
}
