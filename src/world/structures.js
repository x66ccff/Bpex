import {jersey} from './jersey.js';
import {caseSkin,frame,assemble} from './assemblies.js';
import {coreCargo,registry,portColor} from './freight.js';
// Bpex architecture kit: enterable buildings, containers, crates, towers, relay,
// turbines, billboards, masts, pads, poles. Everything merges into the static world builder.
import * as THREE from 'three';
import { addBox,traceSurface,floorAt,query } from './collision.js';
import {decks,roofs} from './access.js';
import { rng } from '../core/math.js';

const PI = Math.PI;
const _v = new THREE.Vector3();
export const PAL = {
  concrete: 0xc9c3b8, concreteDark: 0x8d877d, interior: 0x8f8a82, core: 0x3b3e41,
  rust: 0xb6492b, ochre: 0xc8923a, teal: 0x3f7f86, slate: 0x5d6b72, offwhite: 0xe2ddd2, black: 0x1b1e21,
  steel: 0x6d7378, darkSteel: 0x34393d, yellow: 0xdcaa22, red: 0xc23a26, glass: 0x10181c,
};

// register a local-space box as world AABB using the builder's current matrix
export function solid(W, lx, ly0, lz, w, h, d, o = {}) {
  const m = W.B.top;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const sx of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) for (const sy of [0, 1]) {
    _v.set(lx + sx * w, ly0 + sy * h, lz + sz * d).applyMatrix4(m);
    minX = Math.min(minX, _v.x); maxX = Math.max(maxX, _v.x); minZ = Math.min(minZ, _v.z); maxZ = Math.max(maxZ, _v.z); minY = Math.min(minY, _v.y); maxY = Math.max(maxY, _v.y);
  }
  return addBox(minX, minZ, maxX, maxZ, minY, maxY, o);
}
const local2world = (W, x, y, z) => _v.set(x, y, z).applyMatrix4(W.B.top).clone();

// ---------------------------------------------------------------------------------------------
// Enterable building
// ---------------------------------------------------------------------------------------------
export function building(W, x, z, y, w, d, h, o = {}) {
  return assemble('house',()=>{
  const { B, D } = W;
  const rot = o.rot || 0, accent = o.accent ?? PAL.rust, wall = o.wall ?? PAL.offwhite, num = o.num ?? 1;
  frame.accent=accent;
  const floors = o.floors || (h >= 6.4 ? 2 : 1);
  const doorSides = o.doors || ['S', 'N'];
  const T = 0.3; // wall thickness
  B.push(x, y, z, rot);
  // foundation plinth (sinks into terrain)
  B.box(w + 0.8, 1.4, d + 0.8, 0, -0.55, 0, PAL.concreteDark, 'concrete', { grad: 0.4 });
  B.box(w + 0.9, 0.08, d + 0.9, 0, 0.13, 0, 0x76726b, 'concrete');
  solid(W, 0, -1.2, 0, w + 0.8, 1.35, d + 0.8, { kind: 'floor' });
  const H1 = floors === 2 ? Math.min(3.5, h / 2) : h;
  const sides = { S: [0, w, d / 2], E: [PI / 2, d, w / 2], N: [PI, w, d / 2], W: [-PI / 2, d, w / 2] };
  const interiorPts = [];
  for (const [key, [ang, L, off]] of Object.entries(sides)) {
    B.push(0, 0, 0, ang);
    const doors = doorSides.includes(key) ? [{ x: (o.doorOffset?.[key] ?? 0), w: 2.34, h: 2.65 }] : [];
    // Real sightlines, with identical masonry and hitscan openings. A low
    // sill protects a crouched player. The high lintel keeps it a firing port.
    const bays=Math.max(1,Math.round(L/2.4)),bay=L/bays;
    const cut=!doors.length&&(floors===2||key==='W'||key==='N');
    const half=cut?(bays%2?.5:1)*bay:0;
    const sill=(floors-1)*H1+(floors===1?1.207:1.065),head=sill+1.052;
    const wallPiece=(a,b,base,top)=>{
      const width=b-a;
      B.box(width,top-base,T,(a+b)*.5,(base+top)*.5,off-T/2,PAL.interior,'concrete');
      return solid(W,(a+b)/2,base,off-T/2,width,top-base,T,{kind:'wall'});
    };
    if(cut){
      wallPiece(-L/2,-half,0,h);wallPiece(half,L/2,0,h);
      wallPiece(-half,half,0,sill);wallPiece(-half,half,head,h);
      for(const sign of [-1,1]){
        B.box(.19,1.43,.51,(half+.094)*sign,(sill+head)*.5,off-.148,PAL.darkSteel,'metal');
        B.box(.108,.764,.048,(half+.083)*sign,head-.297,off-.422,accent,'paint');
        B.box(.037,.242,.022,(half+.08)*sign,head-.32,off-.451,0,'glow:ffbe6b:5');
      }
      for(const y of [sill-.062,head+.062]){
        B.box(2*half+.39,.124,.62,0,y,off-.103,PAL.darkSteel,'metal');
        B.box(2*half+.41,.035,.651,0,y,off-.103,PAL.steel,'metal');
      }
      B.box(2*half,.084,.061,0,sill-.179,off-.374,PAL.yellow,'paint');
    }
    // wall segments (collision + core)
    const cuts = [-L / 2, ...doors.flatMap((dd) => [dd.x - dd.w / 2, dd.x + dd.w / 2]), L / 2];
    for (let i = 0; i < cuts.length; i += 2) {
      const a = cuts[i], b = cuts[i + 1], sw = b - a;
      if (sw <= 0.01) continue;
      if(cut)continue;
      const wall=wallPiece(a,b,0,h);
      if(doors.length) {
        const jamb=local2world(W,i===0?b:a,0,off-T/2);
        wall.jambX=jamb.x;wall.jambZ=jamb.z;
      }
    }
    for (const dd of doors) {
      // lintel
      B.box(dd.w, h - dd.h, T, dd.x, dd.h + (h - dd.h) / 2, off - T / 2, PAL.interior, 'concrete');
      solid(W, dd.x, dd.h, off - T / 2, dd.w, h - dd.h, T, { kind: 'wall' });
      // frame
      B.box(0.16, dd.h + 0.16, T + 0.14, dd.x - dd.w / 2 - 0.08, (dd.h + 0.16) / 2, off - T / 2, PAL.darkSteel, 'metal', { bevel: 0.02 });
      B.box(0.16, dd.h + 0.16, T + 0.14, dd.x + dd.w / 2 + 0.08, (dd.h + 0.16) / 2, off - T / 2, PAL.darkSteel, 'metal', { bevel: 0.02 });
      B.box(dd.w + 0.32, 0.16, T + 0.14, dd.x, dd.h + 0.08, off - T / 2, PAL.darkSteel, 'metal', { bevel: 0.02 });
      // retracted sliding door panel
      B.box(dd.w * 0.55, dd.h - 0.05, 0.07, dd.x - dd.w * 0.783, dd.h / 2, off + 0.06, PAL.slate, 'paint');
      B.box(dd.w * 0.5, 0.05, 0.02, dd.x - dd.w * 0.783, 1.1, off + 0.1, PAL.yellow, 'paint');
      D.quad(B.top, dd.x - dd.w * 0.783, 0.22, off + 0.1, 0, dd.w * 0.52, 0.18, D.hazard());
      // awning + light
      B.box(dd.w + 1.2, 0.14, 1.1, dd.x, dd.h + 0.55, off + 0.55, accent, 'paint', { bevel: 0.03 });
      B.box(dd.w + 1.2, 0.05, 0.08, dd.x, dd.h + 0.47, off + 1.08, PAL.darkSteel, 'metal');
      B.box(dd.w * 0.7, 0.04, 0.1, dd.x, dd.h + 0.46, off + 0.6, 0, 'glow:ffd9a0:6');
      for (const s of [-1, 1]) B.rod(new THREE.Vector3(dd.x + s * (dd.w / 2 + 0.5), dd.h + 0.5, off + 1.0), new THREE.Vector3(dd.x + s * (dd.w / 2 + 0.5), dd.h + 1.25, off + 0.02), 0.025, PAL.darkSteel);
      // number plaque
      D.quad(B.top, dd.x + dd.w / 2 + 0.75, 2.05, off + 0.07, 0, 0.9, 0.45, D.text('0' + num, { bg: '#22282d', fg: '#f3efe6', w: 256, h: 128, stripe: '#e0482a' }));
      // floor threshold
      B.box(dd.w, 0.06, T + 0.3, dd.x, 0.15, off - T / 2, PAL.steel, 'plate');
    }
    // Mark industrial bays with a deep projecting service hood and external conduits.
    if(!doors.length && (num%3!==0 || h>6)){
      const level = h-.45;
      const hood = Math.min(1.62, L*.13);
      B.box(L*.82,.31,hood,0,level,off+hood/2,accent,'paint');
      B.box(L*.82,.065,.065,0,level-.15,off+hood,PAL.black,'metal');
      for (const s of [-1,1]) {
        const px=s*L*.34;
        B.rod(new THREE.Vector3(px,level-1.18,off),new THREE.Vector3(px,level-.12,off+hood*.96),.093,PAL.darkSteel);
        B.box(1.05,.04,.08,px*.6,level-.166,off+.55,0,'glow:b6e8ff:4');
      }
      if(num%2===0)for(const n of [0,1]){
        const x=.5*L-1.19-n*.26;
        B.cyl(.095,.095,h-.45,x,(h-.45)/2,off+.16,n?accent:PAL.darkSteel,'paint',{seg:8});
        for(let j=0;j<3;j++) B.cyl(.126,.126,.11,x,.82+j*1.43,off+.16,PAL.steel,'metal',{seg:8});
      }
    }
    // facade: base band
    for (let i = 0; i < cuts.length; i += 2) {
      const a = cuts[i], b = cuts[i + 1], sw = b - a;
      if (sw <= 0.05) continue;
      B.box(sw, 1.05, 0.08, (a + b) / 2, 0.68, off + 0.04, PAL.concrete, 'concrete', { grad: 0.35 });
    }
    // cladding panels by bay

    for (let bx = -L / 2; bx < L / 2 - 0.01; bx += bay) {
      const cx = bx + bay / 2;
      const hitsDoor = doors.some((dd) => Math.abs(cx - dd.x) < dd.w / 2 + bay / 2 - 0.05);
      const y0 = hitsDoor ? doors[0].h + 0.2 : 1.2;
      const y1 = h - 0.55;
      if(cut&&Math.abs(cx)<half){
        for(const [lo,hi] of [[y0,sill-.076],[head+.076,y1]])if(hi>lo)
          B.box(bay-.07,hi-lo,.06,cx,(hi+lo)*.5,off+.03,wall,'paint');
        continue;
      }
      if (y1 - y0 > 0.3) {
        B.box(bay - 0.07, y1 - y0, 0.06, cx, (y0 + y1) / 2, off + 0.03, wall, 'paint', { vary: 0.06 });
        // windows on non-door bays
        if (!hitsDoor && o.windows !== false) {
          for (let f = 0; f < floors; f++) {
            const wy = f * H1 + 1.55, wh = Math.min(1.25, H1 - 2.0);
            if (wy + wh > y1 - 0.2 || (bx === -L / 2 && L > 6)) continue;
            const ww = bay * 0.62;
            B.box(ww, wh, 0.04, cx, wy + wh / 2, off + 0.065, PAL.glass, 'glass');
            B.box(ww + 0.12, 0.09, 0.12, cx, wy - 0.02, off + 0.09, PAL.darkSteel, 'metal');
            B.box(ww + 0.12, 0.07, 0.1, cx, wy + wh + 0.03, off + 0.08, PAL.darkSteel, 'metal');
            B.box(0.07, wh, 0.1, cx - ww / 2 - 0.03, wy + wh / 2, off + 0.08, PAL.darkSteel, 'metal');
            B.box(0.07, wh, 0.1, cx + ww / 2 + 0.03, wy + wh / 2, off + 0.08, PAL.darkSteel, 'metal');
            B.box(0.04, wh, 0.06, cx, wy + wh / 2, off + 0.09, PAL.darkSteel, 'metal');
          }
        }
      }
    }
    // mid-floor trim for 2 floors
    if (floors === 2) B.box(L + 0.08, 0.22, 0.12, 0, H1 + 0.05, off + 0.06, accent, 'paint');
    // parapet band + industrial corner steel buttresses & cantilevered sun-louvers
    B.box(L + 0.14, 0.62, 0.16, 0, h - 0.25, off + 0.06, accent, 'paint', { bevel: 0.02 });
    for(const sg of [-1,1]){
      const x=sg*(L*.5-.63);
      B.box(.56,h-1.56,.19,x,(h-.61)*.5+.42,off+.13,accent,'paint');
      for(let j=0;j<5;j++)B.box(.54,.16,.054,x,1.55+j*.33,off+.26,0x303841,'paint',{rz:sg*.44});
      B.box(.13,1.4,.08,x,h-1.52,off+.25,0,'glow:ffd695:4');
    }
    B.box(L-.6,.16,.33,0,h-.72,off+.1,PAL.darkSteel,'metal');
    B.box(L + 0.2, 0.07, 0.3, 0, h + 0.09, off, PAL.darkSteel, 'metal');
    const link=o.linkSide===key;
    for(const sg of [-1,1]){
      const w=link?L*.5-1.75:L*.5, x=sg*(L-w)*.5;
      B.box(w,.55,.16,x,h+.3,off-.08,wall,'paint');
      solid(W,x,h,off-.12,w,.605,.24,{kind:'parapet',noAO:true});
    }
    // angled steel corner buttress columns (breaks rectangular box silhouette)
    for (const sx of [-1, 1]) {
      B.box(0.38, h * 0.88, 0.38, sx * (L / 2 - 0.15), h * 0.44, off + 0.12, PAL.darkSteel, 'metal', { bevel: 0.04 });
      B.box(0.42, 1.35, 0.62, sx * (L / 2 - 0.15), 0.65, off + 0.28, PAL.concreteDark, 'concrete', { bevel: 0.05 });
    }
    // cantilevered steel roof louver canopy along top edge
    if (L >= 9) {
      B.box(L * 0.72, 0.08, 0.9, 0, h - 0.42, off + 0.52, PAL.darkSteel, 'metal', { rx: 0.22 });
      for (const sx of [-L * 0.3, 0, L * 0.3]) B.rod(new THREE.Vector3(sx, h - 0.48, off + 0.88), new THREE.Vector3(sx, h - 1.15, off + 0.08), 0.035, PAL.darkSteel);
    }
    // downpipe
    if (key === 'E' || key === 'W') {
      const px = L / 2 - 0.35;
      B.cyl(0.07, 0.07, h + 0.2, px, h / 2, off + 0.14, PAL.steel, 'metal', { seg: 8 });
      for (let yy = 1; yy < h; yy += 1.6) B.box(0.2, 0.05, 0.12, px, yy, off + 0.08, PAL.darkSteel, 'metal');
      // electrical box
      B.box(0.6, 0.8, 0.22, -L / 2 + 1.2, 1.7, off + 0.14, PAL.slate, 'paint', { bevel: 0.03 });
      B.box(0.5, 0.06, 0.05, -L / 2 + 1.2, 1.95, off + 0.26, PAL.yellow, 'paint');
      B.cyl(0.04, 0.04, h - 2.1, -L / 2 + 1.05, 2.1 + (h - 2.1) / 2, off + 0.12, PAL.darkSteel, 'metal', { seg: 6 });
      if(!doors.length && h>5.2)D.quad(B.top, 0, floors===2?H1+.75:h-1.62, off + 0.081, 0, Math.min(L*.32,3.24),.69, D.text('SEC ' + String(num).padStart(2, '0'), { bg: null, fg: '#2a2f33', w: 512, h: 160, font: '900 140px Bahnschrift, Impact, sans-serif' }));
    }
    if (key === 'N' && o.logo !== false) D.quad(B.top, L * 0.28, h * 0.62, off + 0.065, 0, 1.6, 1.6, D.logo());
    B.pop();
  }
  // floor slab
  B.box(w - 0.2, 0.2, d - 0.2, 0, 0.05, 0, 0x7a766f, 'concrete');
  // interior wall darkening skin (inner faces)
  // Outer roof sections retain their actual meshes through the impact.
  // Adjacent faces meet on the intact roof so the silhouette is unchanged.
  frame.slabs=[];
  const ax=Math.min(4.362,w*.384),az=Math.min(3.51,d*.348);
  for(const i of [-1,0,1])for(const j of [-1,0,1]){
    const width=i?ax:w-ax*2,b=j?az:d-az*2,Z=j*(d-b)/2;
    const xo=i*(w-width)/2;
    const corner=i&&j?[]:null;
    if(corner)frame.slabs.push(corner);
    for(const side of corner?[-1,1]:[0]){
      const edge=side===i?i:0,offset=width*side*.25;
      const l=side?width*.5:width,X=xo+offset;
      const slab=side&&{kind:'wreck',ranges:[],objects:[],rests:[],bits:[],boxes:[],bounds:new THREE.Box3(),
        start:local2world(W,X,h-.18,Z),l,b,i,j,offset,accent};
      const take=g=>{if(slab)g.frame=slab};
      take(B.box(l,.36,b,X,h-.18,Z,PAL.interior,'concrete'));
      take(B.box(l-Math.abs(edge)*.15,.06,b-Math.abs(j)*.15,X-edge*.075,h+.03,Z-j*.075,0x6f6c66,'asphalt'));
      if(slab){
        corner.push(slab);
        take(B.box(l,.38,.213,X,h-.162,j*(d*.5-.105),accent,'metal'));
        if(edge)take(B.box(.214,.366,b-.14,i*(w*.5-.127),h-.14,Z,accent,'paint'));
        take(B.box(l-.037,.035,.164,X,h+.063,Z+j*(b*.5-.21),accent,'paint'));
        take(B.box(l-.13,.082,.106,X,h-.384,Z-j*.292,PAL.steel,'metal'));
      }
    }
  }
  // The asphalt skin extends six centimetres above the structural slab.
  solid(W, 0, h - .36, 0, w, .42, d, { kind: 'roof' });
  for (let i=0;i<floors;i++) {
    const floor = i*H1, ceiling = i===floors-1 ? h : H1;
    W.rooms.push({x,z, w:w/2, d:d/2, y0:y+floor, y1:y+ceiling, lightY:y+ceiling-.64, tint:i?0xb0e3ff:0xffdeb5});
  }
  // ceiling lights
  for (let i = -1; i <= 1; i += 2) B.box(Math.min(w * 0.5, 3), 0.05, 0.18, 0, h - 0.39, i * d * 0.2, 0, 'glow:fff1d6:5');
  // 2nd floor
  if (floors === 2) {
    const sw=1.57, stepH=.255, steps=Math.ceil(H1/stepH),run=.33;
    const sx0 = -w / 2 + T + sw / 2 + 0.05, sz0 = -d / 2 + T + 1.05;
    const holeLen=steps*run+1.22;
    // slab with stair hole along -X wall
    B.box(w - 2 * T - sw - 0.1, 0.25, d - 2 * T, sw / 2 + 0.05, H1 - 0.12, 0, PAL.interior, 'concrete');
    solid(W, sw / 2 + 0.05, H1 - 0.25, 0, w - 2 * T - sw - 0.1, 0.25, d - 2 * T, { kind: 'floor' });
    const rest = d - 2 * T - holeLen;
    if (rest > 0.3) {
      B.box(sw + 0.1, 0.25, rest, sx0, H1 - 0.12, d / 2 - T - rest / 2, PAL.interior, 'concrete');
      solid(W, sx0, H1 - 0.25, d / 2 - T - rest / 2, sw + 0.1, 0.25, rest, { kind: 'floor' });
    }
    for (let i = 0; i < steps; i++) {
      const top=(i+1)*H1/steps;
      const zc = sz0 + i * run + run / 2;
      B.box(sw, top, run, sx0, top / 2, zc, i % 2 ? 0x77736c : 0x807b73, 'concrete');
      B.box(sw, 0.03, 0.05, sx0, top + 0.01, zc - run / 2 + 0.03, PAL.yellow, 'paint');
      solid(W, sx0, 0, zc, sw, top, run, { kind: 'stair' });
    }
    // Full lower and upper landings. The stair markers and geometry are
    // produced from the same dimensions, including the opening in the slab.
    const entry=sz0-.312,exit=sz0+steps*run+.81,sx=sx0+sw/2+.052;
    const marker=(x,y,z)=>local2world(W,x,y,z);
    decks.push({x,z,w:w*.5,d:d*.5,y:y+H1,turns:[[
      marker(sx+.728,.15,entry),marker(sx0,.15,entry),
      marker(sx0,H1,exit),marker(sx+.735,H1,exit)
    ]]});
    for(let i=0;i<4;i++){
      const dz=sz0-1.005+i*(holeLen-.11)/3;
      B.box(.062,.963,.063,sx,H1+.476,dz,PAL.darkSteel,'metal');
      B.box(.073,.159,.075,sx,H1+.757,dz,PAL.yellow,'paint');
    }
    const end=sz0+holeLen*.5-1.05;
    B.box(.088,.065,holeLen,sx,H1+.937,end,PAL.yellow,'paint');
    B.box(.058,.045,holeLen,sx,H1+.424,end,PAL.darkSteel,'metal');
    B.box(.098,.15,holeLen,sx,H1+.075,end,PAL.darkSteel,'metal');
    solid(W,sx,H1,end,.09,.97,holeLen,{kind:'metal',noAO:true});
    interiorPts.push(local2world(W, w / 4, H1, 0));
    for (let i = -1; i <= 1; i += 2) B.box(Math.min(w * 0.4, 2.4), 0.05, 0.16, w * 0.15, H1 - 0.27, i * d * 0.22, 0, 'glow:fff1d6:4');
  }
  // interior props
  const R = rng;
  const ix = w / 2 - T - 0.6, iz = d / 2 - T - 0.6;
  // shelving along +X wall
  if (w > 7 && !doorSides.includes('E')) {
    const sh = Math.min(2.2, H1 - 0.6), len = Math.min(d - 2.5, 4);
    B.push(ix - 0.05, 0.15, 0);
    const shot={kind:'metal',ghost:true,shot:true,noAO:true};
    for(const yy of [.45,1.15,1.85]) if(yy<sh){
      B.box(.6,.05,len,0,yy,0,PAL.steel,'metal');
      solid(W,0,yy-.025,0,.6,.05,len,shot);
      B.box(.012,.043,len-.056,-.303,yy,0,accent,'paint');
    }
    for(const zz of [-len/2,len/2])for(const xx of [-.28,.28]){
      B.box(.05,sh,.05,xx,sh/2,zz,PAL.darkSteel,'metal');
      solid(W,xx,0,zz,.05,sh,.05,shot);
    }
    for(let k=0;k<5;k++){
      const px=R.range(-.08,.08),py=.475+(k%3)*.7,pz=-len/2+.43+k*len/5;
      const hh=k%2?.32:.235;
      B.box(.409,hh,.46,px,py+hh*.5,pz,[PAL.ochre,PAL.teal,0x6b6258][k%3],'paint',{bevel:.02});
      B.box(.42,.04,.47,px,py+hh-.036,pz,PAL.darkSteel,'metal');
      B.box(.022,.067,.19,px-.201,py+hh*.5,pz,0xc7bba0,'paint');
      solid(W,px,py,pz,.409,hh,.46,shot);
    }
    B.pop();
    solid(W, ix - 0.05,.15,0,.65,sh,len,{kind:'prop',noShot:true});
  }
  // Keep a two-way lane clear between opposite doors.
  const deskX = doorSides.includes('S') ? w * .215 : -.17*w;
  B.push(deskX,0,iz-.36);
  B.box(1.6,.08,.8,0,.95,0,PAL.slate,'paint');
  for (const sx of [-.72,.72]) for (const sz of [-.32,.32])
    B.box(.05,.8,.05,sx,.55,sz,PAL.darkSteel,'metal');
  B.box(.45,.3,.32,.3,1.14,0,0x2a3035,'metal',{bevel:.02});
  B.box(.38,.22,.01,.3,1.15,-.165,0,'glow:5fe8ff:2.5');
  B.box(.54,.45,.74,-.35,.38,0,accent,'paint');
  solid(W,0,.15,0,1.6,.84,.8,{kind:'prop',noShot:true});
  const metal={kind:'metal',ghost:true,shot:true,noAO:true};
  solid(W,0,.91,0,1.6,.08,.8,metal);
  solid(W,.3,.99,0,.45,.3,.32,metal);
  solid(W,-.35,.155,0,.54,.45,.74,metal);
  B.pop();
  // Shadowed lower wall panels and recessed overhead cable runs.
  for(const [key,[ang,L,off]] of Object.entries(sides)){
    B.push(0,0,0,ang);
    const gap=doorSides.includes(key)?1.15:.05;
    for(const side of [-1,1]){
      const width=L*.5-gap-.32, mid=side*(gap+width*.5);
      B.box(width,.78,.044,mid,.56,off-T-.018,0x293542,'paint');
      B.box(width,.09,.047,mid,.93,off-T-.023,accent,'paint');
    }
    for(let f=0;f<floors;f++){
      const ceil=f===floors-1?h-.4:H1-.28;
      B.box(L-.6,.16,.16,0,ceil-.11,off-T-.12,0x242c35,'metal');
      B.box(L-.7,.041,.04,0,ceil-.13,off-T-.215,accent,'paint');
      if(f){
        const back=off-T, col=0x273742;
        B.box(L-.62,.789,.052,0,H1+.442,back-.02,col,'paint');
        B.box(L-.65,.103,.065,0,H1+.793,back-.029,accent,'paint');
        B.box(L-.62,.132,.122,0,H1+.091,back-.052,0x21282e,'metal');
        for(const side of [-1,1]){
          const px=side*(L*.5-1.01);
          B.box(.22,h-H1-.63,.076,px,(H1+h)*.5-.143,back-.051,col,'metal');
          B.box(.143,1.3,.035,px,H1+1.46,back-.104,accent,'paint');
          for(let i=0;i<3;i++)B.box(.074,.09,.04,px,H1+1.92-i*.147,back-.119,0xd3dacd,'paint');
        }
        if(doorSides.includes(key)){
          const sz=L*.5-1.71;
          B.box(2*sz,1.37,.052,0,H1+1.62,back-.03,0x3d4a52,'paint');
          B.box(.17,1.37,.03,sz-.09,H1+1.62,back-.067,accent,'paint');
          D.quad(B.top,sz*.57,H1+1.576,back-.076,PI,sz*.583,1.03,D.text('02',{bg:null,fg:'#ffefbf',font:'900 131px Bahnschrift,Arial',w:176,h:132}));
          D.quad(B.top,-sz*.258,H1+1.578,back-.08,PI,Math.min(4,sz*1.15),.942,
            D.text(['REFINERY','GANTRY','LOOKOUT','CRYO'][W.district??num%4],{w:384,h:108,font:'900 60px Bahnschrift,Arial',bg:'#28333b',stripe:'#daa036',sub:'LEVEL 02    /    OPERATIONS'}));
          B.box(2*sz,.046,.132,0,H1+2.328,back-.061,PAL.steel,'metal');
          B.box(sz*.96,.05,.151,0,H1+2.301,back-.062,0,'glow:e6fffd:4');
        }else{
          for(const side of [-1,1]){
            B.box(1.34,.45,.07,side*L*.271,H1+.45,back-.061,PAL.darkSteel,'metal');
            for(let j=0;j<4;j++)B.box(1.22,.034,.066,side*L*.271,H1+.31+.091*j,back-.107,0x798687,'metal');
          }
        }
      }
      if(!doorSides.includes(key)){
        for(const px of [-.24*L,.24*L]) {
          B.box(1.4,.14,.15,px,ceil-.26,off-T-.1,PAL.darkSteel,'metal');
          B.box(1.22,.064,.024,px,ceil-.26,off-T-.19,0,f?'glow:9aeaff:4':'glow:ffdd94:4');
        }
      }
    }
    B.pop();
  }
  for(const side of [-1,1]){
    const east=doorSides.includes('E');
    B.box(east?w-1:.07,.009,east ? .07 : d-1,east?0:side*1.18,.175,east?side*1.18:0,0xd99233,'paint');
  }
  if(floors===2){
    // Grounded trim around the landing and two suspended work lamps.
    const edge=-w/2+2.34;
    for(const dz of [-1,1]){
      B.box(w-2.94,.012,.059,1,H1+.014,dz*(d*.5-1.11),0xcca557,'paint');
      B.box(.053,.012,d-2.27,dz<0?edge:w*.5-1.13,H1+.014,0,0xcca557,'paint');
      B.box(w*.5,.102,.252,.56,h-.408,dz*d*.202,0x263444,'metal');
      B.box(w*.41,.048,.191,.56,h-.469,dz*d*.202,0,'glow:cbf5ff:4');
    }
    D.quad(B.top,edge+.602,H1+.021,d*.22,PI/2,1.49,.32,D.hazard(),0xffffff,-PI/2);
  }
  interiorPts.push(local2world(W, -w * 0.15, 0.15, -d * 0.15), local2world(W, w * 0.12, 0.15, d * 0.1));
  // roof details
  const acN = Math.max(1, Math.floor(w * d / 45));
  for (let i = 0; i < acN; i++) {
    const ax = R.range(-w / 2 + 1.5, w / 2 - 1.5), az = R.range(-d / 2 + 1.5, d / 2 - 1.5);
    if(o.linkSide && Math.abs(az)<2.2)continue;
    acUnit(W, ax, h + 0.06, az, R() < 0.5 ? 0 : PI / 2);
  }
  // vents
  for (let i = 0; i < 3; i++) {
    const vx = R.range(-w / 2 + 0.8, w / 2 - 0.8), vz = R.range(-d / 2 + 0.8, d / 2 - 0.8);
    if(o.linkSide && Math.abs(vz)<1.83)continue;
    B.cyl(0.18, 0.2, 0.7, vx, h + 0.4, vz, PAL.steel, 'metal', { seg: 10 });
    B.cyl(0.28, 0.28, 0.06, vx, h + 0.78, vz, PAL.darkSteel, 'metal', { seg: 10 });
  }
  // rooftop solar array + communications radome for Frontier silhouette
  if (w >= 10 && num%3===0) {
    const sx = w * 0.22, sz = -d * 0.16;
    B.box(3.4, 0.08, 2.1, sx, h + 0.95, sz, 0x162434, 'glass', { rx: 0.32 });
    B.box(3.52, 0.1, 2.22, sx, h + 0.91, sz, PAL.darkSteel, 'metal', { rx: 0.32 });
    for (const px of [-1.3, 1.3]) {
      B.box(0.09, 1.15, 0.09, sx + px, h + 0.58, sz - 0.7, PAL.darkSteel, 'metal');
      B.box(0.09, 0.62, 0.09, sx + px, h + 0.32, sz + 0.7, PAL.darkSteel, 'metal');
    }
    // Frontier radar dome
    B.cyl(0.95, 1.05, 0.55, -w * 0.26, h + 0.32, d * 0.18, PAL.darkSteel, 'metal', { seg: 14 });
    B.sphere(0.92, -w * 0.26, h + 0.68, d * 0.18, 0xd8d3c8, 'paint', { seg: 14 });
  }
  // antenna with beacon
  if (h > 5) {
    const axn = -w / 2 + 1, azn = -d / 2 + 1;
    B.cyl(0.05, 0.08, 4.5, axn, h + 2.3, azn, PAL.steel, 'metal', { seg: 6 });
    for (let k = 0; k < 3; k++) B.box(1.2 - k * 0.25, 0.04, 0.04, axn, h + 3 + k * 0.5, azn, PAL.steel, 'metal');
    B.sphere(0.09, axn, h + 4.6, azn, 0, 'glow:ff2a14:8');
    W.beacons?.push(local2world(W, axn, h + 4.6, azn));
  }
  roofs.push({x,z,w:w*.5,d:d*.5,y:y+h+.06,doors:doorSides,link:o.linkSide});
  B.pop();
  const lootPts = interiorPts;
  W.loot.push(...lootPts.map((p) => ({ x: p.x, y: p.y, z: p.z, indoor: true })));
  return { lootPts };
  });
}

export function acUnit(W, x, y, z, ry = 0) {
  const { B } = W;
  B.push(x, y, z, ry);
  B.box(1.6, 0.9, 1.0, 0, 0.45, 0, 0xb8b4aa, 'paint', { bevel: 0.04 });
  B.box(1.65, 0.08, 1.05, 0, 0.04, 0, PAL.darkSteel, 'metal');
  for (const s of [-0.4, 0.4]) {
    B.cyl(0.32, 0.32, 0.04, s, 0.92, 0, 0x2b2f33, 'metal', { seg: 16 });
    B.torus(0.33, 0.025, s, 0.94, 0, PAL.steel, 'metal', { rx: PI / 2 });
    B.box(0.6, 0.02, 0.04, s, 0.95, 0, PAL.steel, 'metal', { ry: 0.6 });
    B.box(0.6, 0.02, 0.04, s, 0.95, 0, PAL.steel, 'metal', { ry: -0.6 });
  }
  for (let k = 0; k < 6; k++) B.box(1.4, 0.03, 0.03, 0, 0.2 + k * 0.1, 0.51, 0x4a4f53, 'metal');
  B.pop();
}

// ---------------------------------------------------------------------------------------------
// Shipping container
// ---------------------------------------------------------------------------------------------
const CONT_COLORS = [0xa8432a, 0x2f6f8a, 0xc58f2e, 0x4f6b4a, 0x8a2f2f, 0x5a7a7c, 0xd2cfc5, 0x34506e];
export function container(W, x, z, y, alongX = true, color = null, o = {}) {
  return assemble('container',()=>{
  const { B, D } = W;
  const L = 7.2, Wd = 2.8, H = 2.9;
  if(W.district!=null)color=portColor(W.district);
  color = color ?? CONT_COLORS[(Math.abs(Math.round(x * 7 + z * 13))) % CONT_COLORS.length];
  B.push(x, y, z, alongX ? 0 : PI / 2);
  // body (corrugated)
  caseSkin(B,L-.2,H-.22,Wd-.1,0,H/2,0,color,'corrugated',{grad:.24});
  // frame
  const fr = new THREE.Color(color).multiplyScalar(0.55).getHex();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box(0.16, H, 0.16, sx * (L / 2 - 0.08), H / 2, sz * (Wd / 2 - 0.08), fr, 'paint');
  for (const yy of [0.08, H - 0.08]) for (const sz of [-1, 1]) B.box(L, 0.16, 0.14, 0, yy, sz * (Wd / 2 - 0.07), fr, 'paint');
  for (const yy of [0.08, H - 0.08]) for (const sx of [-1, 1]) B.box(0.14, 0.16, Wd, sx * (L / 2 - 0.07), yy, 0, fr, 'paint');
  // corner castings
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const yy of [0.09, H - 0.09]) B.box(0.2, 0.18, 0.2, sx * (L / 2 - 0.1), yy, sz * (Wd / 2 - 0.1), 0x2a2c2e, 'metal');
  // doors (+X end)
  B.box(0.06, H - 0.3, Wd - 0.3, L / 2 - 0.07, H / 2, 0, color, 'paint');
  B.box(0.07, H - 0.3, 0.03, L / 2 - 0.04, H / 2, 0, fr, 'metal');
  for (const zz of [-0.9, -0.45, 0.45, 0.9]) {
    B.cyl(0.03, 0.03, H - 0.35, L / 2 - 0.01, H / 2, zz, 0x9a9a92, 'metal', { seg: 6 });
    for (const yy of [0.4, H - 0.4]) B.box(0.06, 0.1, 0.12, L / 2, yy, zz, 0x55595c, 'metal');
    B.box(0.05, 0.05, 0.3, L / 2 + 0.03, 1.2, zz + 0.12, 0x9a9a92, 'metal');
  }
  for (const zz of [-1, 1]) for (const yy of [0.5, 1.45, 2.4]) B.box(0.08, 0.16, 0.08, L / 2 - 0.02, yy, zz * (Wd / 2 - 0.2), 0x2c2e30, 'metal');
  // markings
  if(W.district!=null)registry(W,x,z,L,H,Wd);
  else {
  const id = 'BPXU ' + String(100000 + Math.abs(Math.round(x * 997 + z * 131)) % 899999) + ' ' + (Math.abs(Math.round(x + z)) % 9);
  for (const sz of [-1, 1]) {
    D.quad(B.top, -L * 0.18, H * 0.62, sz * (Wd / 2 + 0.005), sz > 0 ? 0 : PI, 3.6, 0.8, D.text('BPEX', { bg: null, fg: '#ece6da', w: 512, h: 120, font: '900 italic 104px Bahnschrift, Impact, sans-serif', sub: 'LOGISTICS // 07' }));
    D.quad(B.top, L * 0.32, H * 0.82, sz * (Wd / 2 + 0.005), sz > 0 ? 0 : PI, 1.5, 0.25, D.text(id, { bg: null, fg: '#e8e2d6', w: 512, h: 80, font: '700 60px Bahnschrift, Arial, sans-serif' }));
  }
  D.quad(B.top, L / 2 + 0.04, H * 0.78, -0.55, PI / 2, 0.9, 0.22, D.text(id.slice(0, 11), { bg: null, fg: '#e8e2d6', w: 384, h: 80, font: '700 56px Bahnschrift, Arial, sans-serif' }));
  }
  B.pop();
  if (!o.noSolid) solid(W, x, y, z, alongX ? L : Wd, H, alongX ? Wd : L, { kind: 'container' });
  return H;
  });
}

// ---------------------------------------------------------------------------------------------
// Supply crate (metal-framed) and barrels, barriers
// ---------------------------------------------------------------------------------------------
export function crate(W, x, z, y, h = 1.4, s = 2.0, ry = 0) {
  return assemble('crate',()=>{
  const { B } = W;
  if(W.district!=null) {
    coreCargo(W,x,z,y,h,s,ry);
    solid(W,x,y,z,s,h,s,{kind:'crate'});
    return;
  }
  const col = [0x5b6a5a, 0x4c5b66, 0x6e6455, 0x5f5248][Math.abs(Math.round(x * 3 + z)) % 4];
  B.push(x, y, z, ry);
  caseSkin(B,s-.12,h-.12,s-.12,0,h*.5,0,col,'paint',{grad:.39});
  const e = 0.12, fc = 0x2b2f32;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box(e, h, e, sx * (s / 2 - e / 2), h / 2, sz * (s / 2 - e / 2), fc, 'metal', { bevel: 0.02 });
  for (const yy of [e / 2, h - e / 2]) {
    for (const sz of [-1, 1]) B.box(s, e, e, 0, yy, sz * (s / 2 - e / 2), fc, 'metal', { bevel: 0.02 });
    for (const sx of [-1, 1]) B.box(e, e, s, sx * (s / 2 - e / 2), yy, 0, fc, 'metal', { bevel: 0.02 });
  }
  // ribs & diagonal braces
  for (const f of [0, 1, 2, 3]) {
    B.push(0, 0, 0, (f * PI) / 2);
    B.box(s - 0.3, 0.06, 0.05, 0, h / 2, s / 2 - 0.04, fc, 'metal');
    const dlen = Math.hypot(s - 0.3, h - 0.3);
    B.box(dlen, 0.07, 0.04, 0, h / 2, s / 2 - 0.035, new THREE.Color(col).multiplyScalar(0.75).getHex(), 'paint', { rz: Math.atan2(h - 0.3, s - 0.3) });
    for(const sg of [-1,1]){
      const x=sg*(s*.5-.23);
      B.box(.18,h-.24,.09,x,h*.5,s*.5-.007,0x555963,'metal');
      for(const yy of [.29,h-.29]){
        B.box(.22,.24,.1,x,yy,s*.5+.025,0xba651b,'paint');
        B.box(.12,.065,.1,x,yy,s*.5+.036,0x161f29,'metal');
      }
    }
    B.box(.57,.15,.04,0,h-.25,s*.5-.04,0x131b22,'metal');
    B.box(0.3, 0.06, 0.03, 0, h - 0.25, s / 2 - 0.02, 0, 'glow:58f0ff:3');
    B.pop();
  }
  for (const sx of [-0.4, 0.4]) B.box(0.3, 0.06, 0.08, sx * s * 0.6, h + 0.02, 0, 0x8b8f92, 'metal');
  B.pop();
  solid(W, x, y, z, s, h, s, { kind: 'crate' });
  });
}
export function barrels(W,x,z,y,n=3){
  const {B}=W;
  const colors=[0x2b5d8c,0xb03a26,0xc7962c,0x4d6a4b];
  // Reserve room around the whole cluster. The edge of an apron or step
  // may be above the terrain height returned at the centre of the group.
  const ox=x,oz=z;
  let score=Infinity;
  search:for(const radius of [0,.38,.79,1.19,1.61,2.03]){
    for(let j=0;j<(radius?12:1);j++){
      const a=PI*j/6,px=ox+radius*Math.cos(a),pz=oz+radius*Math.sin(a);
      let rough=0;
      for(let k=0;k<n;k++){
        const yaw=2*PI*k/n+ox,d=n>1?.42:0;
        const xx=px+Math.cos(yaw)*d,zz=pz+Math.sin(yaw)*d;
        const h=floorAt(xx,zz,y-.124,.022);
        if(query(xx-.396,zz-.396,xx+.396,zz+.396).some(b=>!b.ghost&&b.y1>h+.048&&b.y0<h+1.14&&
           b.maxX>xx-.396&&b.minX<xx+.396&&b.maxZ>zz-.396&&b.minZ<zz+.396)){rough+=8;continue}
        for(const i of [0,1,2,3]){
          const test=floorAt(xx+.31*Math.cos(i*PI/2),zz+.31*Math.sin(i*PI/2),h-.062,.012);
          rough=Math.max(rough,Math.abs(test-h));
        }
      }
      const cost=radius*.128+rough;
      if(cost<score){score=cost;x=px;z=pz}
      if(!radius&&rough<.079)break search;
    }
  }
  for(let i=0;i<n;i++)assemble('drum',()=>{
    const a=i/n*2*PI+ox,dist=n>1?.42:0;
    const c=colors[Math.abs(i+Math.round(ox))%colors.length];
    const edge=new THREE.Color(c).multiplyScalar(.46).getHex();
    const bx=x+Math.cos(a)*dist,bz=z+Math.sin(a)*dist;
    frame.drum={color:c};
    const at=floorAt(bx,bz,y-.124,.022);
    B.push(bx,at,bz,a);
    const wall=new THREE.CylinderGeometry(.3,.3,.914,24,8,true);
    B.add(wall,'paint',c,0,.461,0,{vary:.074,grad:.33});
    // Inner wall remains visible through the open rim when the cap comes off.
    const inner=new THREE.CylinderGeometry(.283,.283,.879,24,6,true);
    const ix=inner.index.array;
    for(let j=0;j<ix.length;j+=3){const v=ix[j];ix[j]=ix[j+2];ix[j+2]=v}
    inner.computeVertexNormals();
    B.add(inner,'metal',0x303033,0,.47,0,{grad:.65});
    B.cyl(.303,.303,.044,0,.026,0,0x3c4146,'metal',{seg:20});
    for(const yy of [.052,.218,.69,.902]){
      B.torus(.301,.014,0,yy,0,yy>.87?0x626462:edge,'metal',{rx:PI*.5});
    }
    for(const sign of [-1,1]){
      B.cyl(.302,.302,.039,0,.459+sign*.157,0,edge,'paint',{seg:24,open:true});
      B.push(0,.451,0,sign===1?0:PI);
      B.box(.17,.179,.019,0,0,.292,0xe3ded1,'paint',{grad:.245});
      B.box(.146,.027,.009,0,.066,.304,0x202732,'paint');
      B.box(.067,.067,.009,-.018,-.014,.304,0xd38016,'paint',{rz:PI/4});
      B.box(.011,.038,.008,-.018,-.006,.311,0x262420,'metal');
      for(let j=0;j<4;j++)B.box(.025,.007,.007,.052,.017-j*.018,.303,0x383c43,'paint');
      B.pop();
    }
    B.cyl(.302,.307,.025,0,.92,0,0x373c40,'metal',{seg:24});
    B.cyl(.277,.28,.011,0,.938,0,c,'paint',{seg:24});
    B.cyl(.047,.057,.029,.166,.956,-.084,0x7d7770,'metal',{seg:8});
    B.cyl(.028,.028,.02,.166,.97,-.084,0x252c31,'metal',{seg:8});
    B.pop();
    solid(W,bx,at,bz,.546,.949,.546,{kind:'barrel'});
  });
}
export function barrier(W,x,z,y,ry=0,L=3){
  const {B}=W;
  B.push(x,y,z,ry);
  jersey(B,L,(cx,w)=>solid(W,cx,0,0,w,.82,.59,{kind:'barrier',noShot:true}));
  B.pop();
}

// ---------------------------------------------------------------------------------------------
// Comm tower / silo
// ---------------------------------------------------------------------------------------------
export function tower(W, x, z, y, h, o = {}) {
  return assemble('tower',()=>{
  const { B, D } = W;
  const accent = o.accent ?? PAL.rust;
  B.push(x, y, z);
  B.box(4.2, 3.6, 4.2, 0, -.8, 0, PAL.concreteDark, 'concrete', { bevel: 0.08, grad: 0.3 });
  B.cyl(1.55, 1.75, h - 1.8, 0, 1 + (h - 1.8) / 2, 0, PAL.offwhite, 'paint', { seg: 28 });
  for (let yy = 3; yy < h - 2; yy += 3.2) B.cyl(1.6, 1.6, 0.25, 0, yy, 0, accent, 'paint', { seg: 28 });
  B.cyl(1.82, 1.82, 0.5, 0, h - 0.6, 0, PAL.darkSteel, 'metal', { seg: 28 });
  // platform with railing
  B.cyl(2.5, 2.5, 0.18, 0, h - 0.25, 0, PAL.steel, 'plate', { seg: 28 });
  for (let k = 0; k < 16; k++) { const a = (k / 16) * PI * 2; B.box(0.05, 1.0, 0.05, Math.cos(a) * 2.42, h + 0.35, Math.sin(a) * 2.42, PAL.darkSteel, 'metal'); }
  B.torus(2.42, 0.035, 0, h + 0.85, 0, PAL.yellow, 'paint', { rx: PI / 2 });
  B.torus(2.42, 0.03, 0, h + 0.4, 0, PAL.darkSteel, 'metal', { rx: PI / 2 });
  // dome + mast
  B.sphere(1.3, 0, h, 0, PAL.offwhite, 'paint', { seg: 20, sy: 0.6 });
  B.cyl(0.08, 0.14, 7, 0, h + 4, 0, PAL.steel, 'metal', { seg: 8 });
  for (let k = 0; k < 3; k++) B.box(1.6 - k * 0.4, 0.05, 0.05, 0, h + 2.5 + k * 1.3, 0, PAL.steel, 'metal', { ry: k * 0.8 });
  B.sphere(0.14, 0, h + 7.6, 0, 0, 'glow:ff2a14:9');
  W.beacons?.push(new THREE.Vector3(x, y + h + 7.6, z));
  // dish
  B.push(1.2, h + 1.6, 0.4, -0.6, -0.3);
  B.lathe([[0, 0], [0.4, 0.04], [0.7, 0.16], [0.75, 0.2]], 0, 0, 0, 0xdedad0, 'paint', { rx: PI / 2, seg: 18 });
  B.rod(new THREE.Vector3(0, 0, 0.1), new THREE.Vector3(0, 0, 0.6), 0.02, PAL.darkSteel);
  B.pop();
  // ladder
  for (const s of [-0.22, 0.22]) B.box(0.05, h - 1, 0.05, s, h / 2 + 0.2, 1.85, PAL.darkSteel, 'metal');
  for (let yy = 1.2; yy < h - 0.3; yy += 0.34) B.box(0.44, 0.035, 0.035, 0, yy, 1.85, PAL.steel, 'metal');
  // decal
  D.quad(B.top, 0, h * 0.45, 1.79, 0, 1.6, 0.55, D.text(o.label || 'RELAY', { bg: '#1f252a', fg: '#f2ede4', w: 384, h: 128, stripe: '#e0482a' }));
  B.pop();
  solid(W,x,y-2.6,z,4.2,3.6,4.2,{kind:'base'});
  solid(W,x,y+.99,z,3.42,h-.99,3.42,{kind:'tower'});
  // platform is walkable (reachable via jump pads): thin collision ring approximated by a slab
  solid(W, x, y + h - 0.34, z, 4.8, 0.2, 4.8, { kind: 'platform', noAO: true });
  });
}

// ---------------------------------------------------------------------------------------------
// Central relay — hero landmark: twin lattice towers, bridge with BPEX sign, cables
// ---------------------------------------------------------------------------------------------
export function relay(W, y) {
  return assemble('relay',()=>{
  const { B, D } = W;
  const H = 20;
  for (const sx of [-1, 1]) {
    const cx = sx * 7;
    B.push(cx, y, 0);
    // base
    B.box(6, 1.4, 6, 0, 0.2, 0, PAL.concreteDark, 'concrete', { bevel: 0.1, grad: 0.3 });
    B.box(5.2, 0.4, 5.2, 0, 1.1, 0, PAL.darkSteel, 'metal', { bevel: 0.05 });
    // core
    B.cyl(1.4, 1.7, H, 0, H / 2 + 1, 0, PAL.offwhite, 'paint', { seg: 24 });
    for (let yy = 4; yy < H; yy += 4) B.cyl(1.55, 1.55, 0.4, 0, yy, 0, PAL.rust, 'paint', { seg: 24 });
    for(let side=0;side<4;side++){
      B.push(0,0,0,side*PI/2);
      B.box(2.98,11.6,.22,0,10.2,1.81,0x282e36,'metal');
      B.box(2.76,11.44,.08,0,10.2,1.98,sx>0?0xc33118:0x096179,'paint');
      for(let j=0;j<3;j++)for(const dir of [-1,1]){
        B.box(1.49,.37,.05,dir*.58,7.3+j*.83,2.06,0xf9efe0,'paint',{rz:dir*.59});
      }
      for(const dir of [-1,1]){
        B.box(.076,9.8,.09,dir*1.43,10.18,2.06,0,'glow:ffa651:4');
        B.box(.33,4.6,.42,dir*1.21,3.09,1.82,0x444c53,'paint');
        for(let j=0;j<6;j++)B.box(.31,.13,.12,dir*1.21,2.7+j*.31,2.06,0xf6a327,'paint',{rz:dir*.33});
      }
      D.quad(B.top,0,12.4,2.07,0,2.45,2.79,D.text(sx>0?'02':'01',{fg:'#fff1d9',w:512,h:512,font:'900 410px Bahnschrift, sans-serif'}));
      B.pop();
    }
    // lattice legs
    const legs = [[-2.2, -2.2], [2.2, -2.2], [2.2, 2.2], [-2.2, 2.2]];
    for (const [lx, lz] of legs) B.rod(new THREE.Vector3(lx, 1.2, lz), new THREE.Vector3(lx * 0.45, H + 1, lz * 0.45), 0.12, PAL.darkSteel, 'metal', 8);
    for (let yy = 2; yy < H; yy += 2.5) {
      const k = 1 - (yy - 1.2) / (H - 0.2) * 0.55;
      for (let i = 0; i < 4; i++) {
        const [ax, az] = legs[i], [bx, bz] = legs[(i + 1) % 4];
        B.rod(new THREE.Vector3(ax * k, yy, az * k), new THREE.Vector3(bx * k, yy, bz * k), 0.05, PAL.steel, 'metal', 6);
        const k2 = 1 - (yy + 2.5 - 1.2) / (H - 0.2) * 0.55;
        if (yy + 2.5 < H) B.rod(new THREE.Vector3(ax * k, yy, az * k), new THREE.Vector3(bx * k2, yy + 2.5, bz * k2), 0.035, PAL.steel, 'metal', 6);
      }
    }
    // top housing
    B.box(4.2, 2.4, 4.2, 0, H + 2.2, 0, PAL.slate, 'paint', { bevel: 0.08 });
    B.box(4.4, 0.25, 4.4, 0, H + 3.5, 0, PAL.darkSteel, 'metal');
    for (let i = 0; i < 4; i++) { B.push(0, 0, 0, (i * PI) / 2); B.box(3.2, 0.12, 0.05, 0, H + 2.6, 2.12, 0, 'glow:5fe8ff:5'); B.pop(); }
    B.cyl(0.12, 0.2, 9, 0, H + 8, 0, PAL.steel, 'metal', { seg: 8 });
    B.sphere(0.2, 0, H + 12.6, 0, 0, 'glow:ff2a14:10');
    W.beacons?.push(new THREE.Vector3(cx, y + H + 12.6, 0));
    B.pop();
    solid(W, cx, y - 0.5, 0, 4.6, H + 4, 4.6, { kind: 'tower' });
    solid(W, cx, y - 0.5, 0, 6, 1.4, 6, { kind: 'base' });
  }
  // bridge truss at height 14
  const by = y + 14;
  B.push(0, by, 0);
  B.box(10.4, 0.3, 2.6, 0, 0, 0, PAL.darkSteel, 'plate');
  for (const sz of [-1.2, 1.2]) {
    B.box(10.4, 0.2, 0.2, 0, 2.6, sz, PAL.steel, 'metal');
    B.box(10.4, 0.2, 0.2, 0, 0.1, sz, PAL.steel, 'metal');
    for (let i = 0; i <= 6; i++) {
      const xx = -5.2 + i * (10.4 / 6);
      B.box(0.12, 2.6, 0.12, xx, 1.3, sz, PAL.steel, 'metal');
      if (i < 6) B.rod(new THREE.Vector3(xx, 0.1, sz), new THREE.Vector3(xx + 10.4 / 6, 2.6, sz), 0.05, PAL.steel, 'metal', 6);
    }
  }
  // sign panel
  for (const sz of [-1, 1]) {
    B.box(8.2, 2.2, 0.15, 0, 4.1, sz * 1.25, 0x1d2227, 'paint');
    D.quad(B.top, 0, 4.1, sz * 1.34, sz > 0 ? 0 : PI, 7.8, 2.0, D.text('BPEX', { bg: '#c73a22', fg: '#fff5e6', w: 1024, h: 260, font: '900 italic 230px Bahnschrift, Impact, sans-serif' }));
    B.box(8.0, 0.08, 0.06, 0, 2.95, sz * 1.35, 0, 'glow:ff6a2a:6');
  }
  B.pop();
  solid(W, 0, by - 0.15, 0, 10.4, 0.3, 2.6, { kind: 'bridge', noAO: true });
  });
}

// sagging cable as thin tube
export function cable(W, a, b, sag = 2, r = 0.035, color = 0x1b1d1f) {
  return assemble('wire',()=>{
  frame.ends=[a,b];
  const pts = [];
  for (let i = 0; i <= 16; i++) { const t = i / 16; const p = a.clone().lerp(b, t); p.y -= Math.sin(t * PI) * sag; pts.push(p); }
  for (let i = 0; i < 16; i++) traceSurface(W.B.rod(pts[i], pts[i + 1], r, color, 'metal', 5),'metal');
  });
}

// ---------------------------------------------------------------------------------------------
// Wind turbine — returns rotor object for animation
// ---------------------------------------------------------------------------------------------
export function turbine(W, x, z, y, h, M, GeoBuilderCls) {
  return assemble('tower',()=>{
  const { B } = W;
  B.push(x, y, z);
  B.box(4, 1.2, 4, 0, 0, 0, PAL.concreteDark, 'concrete', { bevel: 0.1 });
  B.lathe([[0, 0], [1.05, 0], [0.95, h * 0.3], [0.62, h], [0, h]], 0, 0.5, 0, 0xe6e2d9, 'paint', { seg: 24 });
  B.cyl(0.98, 0.98, 0.4, 0, 2.5, 0, PAL.rust, 'paint', { seg: 24 });
  B.box(1.1, 1.5, 0.08, 0, 1.4, 1.0, PAL.darkSteel, 'metal');
  B.box(1.5, 1.6, 4.2, 0, h + 0.9, -0.4, 0xdedad0, 'paint', { bevel: 0.35, seg: 3 });
  B.box(0.06, 0.25, 3.2, 0.77, h + 1.2, -0.4, PAL.rust, 'paint');
  B.sphere(0.12, 0, h + 1.85, -1.8, 0, 'glow:ff2a14:8');
  B.pop();
  solid(W, x, y - 0.5, z, 2.2, h, 2.2, { kind: 'pole' });
  // rotor
  const R = new GeoBuilderCls(M);
  R.sphere(0.75, 0, 0, 0.35, 0xe6e2d9, 'paint', { seg: 16, sz: 1.5 });
  const blade = [[0, -0.1], [0.65, -0.32], [1.0, -0.2], [11.5, 0.12], [11.5, 0.22], [1.0, 0.35], [0, 0.22]];
  for (let i = 0; i < 3; i++) R.extrude(blade, 0.18, 0, 0, 0.25, 0xebe7de, 'paint', { rz: (i * PI * 2) / 3, bevel: 0.05 });
  for (let i = 0; i < 3; i++) R.box(1.2, 0.2, 0.2, 10.6 * Math.cos((i * PI * 2) / 3), 10.6 * Math.sin((i * PI * 2) / 3), 0.25, PAL.rust, 'paint', { rz: (i * PI * 2) / 3 });
  const rotor = R.build();
  rotor.position.set(x, y + h + 0.9, z + 1.85);
  return rotor;
  });
}

// ---------------------------------------------------------------------------------------------
// Billboard scaffold with big '07' chevron banner
// ---------------------------------------------------------------------------------------------
export function billboard(W, x, z, y, ry, index=0) {
  return assemble('billboard',()=>{
  const { B, D } = W;
  B.push(x, y, z, ry);
  const Hb = 15;
  for (const sx of [-3.6,3.6]) for(const sz of [-.8,.8]){
    B.box(.51,.67,.51,sx,.24,sz,0x484c4d,'concrete');
    solid(W,sx,-.1,sz,.51,.67,.51,{kind:'base'});
    solid(W,sx,.56,sz,.18,Hb-.56,.18,{kind:'metal'});
  }
  solid(W,0,Hb-1.6,0,9.4,5.6,.25,{kind:'metal',noAO:true});
  for (const sx of [-3.6, 3.6]) for (const sz of [-0.8, 0.8]) B.box(0.18, Hb, 0.18, sx, Hb / 2, sz, PAL.darkSteel, 'metal');
  for (let yy = 3.5; yy < Hb; yy += 2.2) {
    for (const sz of [-0.8, 0.8]) B.box(7.4, 0.1, 0.1, 0, yy, sz, PAL.steel, 'metal');
    for (const sx of [-3.6, 3.6]) B.box(0.1, 0.1, 1.7, sx, yy, 0, PAL.steel, 'metal');
  }
  B.box(9.4, 5.6, 0.25, 0, Hb + 1.2, 0, 0x1e2328, 'paint');
  B.box(9.6, 0.2, 0.4, 0, Hb + 4.1, 0, PAL.darkSteel, 'metal');
  for (const s of [1, -1]) {
    D.quad(B.top, -2.4, Hb + 1.2, s * 0.14, s > 0 ? 0 : PI, 4.2, 4.2, D.chevron(['#e0a026','#3ba7b8','#e0482a','#47b77b'][index]));
    D.quad(B.top, 2.2, Hb + 1.9, s * 0.14, s > 0 ? 0 : PI, 4.6, 2.4, D.text(['04','12','08','36'][index], { bg: null, fg: '#f2ede4', w: 384, h: 200, font: '900 italic 200px Bahnschrift, Impact, sans-serif' }));
    D.quad(B.top, 2.2, Hb - 0.4, s * 0.14, s > 0 ? 0 : PI, 4.6, 0.7, D.text(['CARGO DISTRICT','OBSERVATORY','REFINERY','CRYO STATION'][index], { bg: null, fg: '#f9e6c4', w: 768, h: 110, font: '800 84px Bahnschrift, Arial, sans-serif' }));
  }
  for (const sx of [-4, 0, 4]) { B.box(0.4, 0.25, 0.5, sx, Hb + 4.4, 0.5, PAL.darkSteel, 'metal'); B.box(0.3, 0.05, 0.3, sx, Hb + 4.28, 0.6, 0, 'glow:fff0d0:6'); }
  B.pop();

  });
}

// floodlight mast
export function mast(W, x, z, y, h = 42) {
  return assemble('tower',()=>{
  const { B } = W;
  B.push(x, y, z);
  B.box(2.4, 1, 2.4, 0, 0, 0, PAL.concreteDark, 'concrete', { bevel: 0.08 });
  const legs = [[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]];
  for (const [lx, lz] of legs) B.rod(new THREE.Vector3(lx, 0.5, lz), new THREE.Vector3(lx * 0.35, h, lz * 0.35), 0.07, PAL.steel, 'metal', 6);
  for (let yy = 2; yy < h; yy += 3) {
    const k = 1 - (yy / h) * 0.65, k2 = 1 - ((yy + 3) / h) * 0.65;
    for (let i = 0; i < 4; i++) {
      const [ax, az] = legs[i], [bx, bz] = legs[(i + 1) % 4];
      B.rod(new THREE.Vector3(ax * k, yy, az * k), new THREE.Vector3(bx * k2, Math.min(h, yy + 3), bz * k2), 0.025, PAL.steel, 'metal', 4);
    }
  }
  B.box(3.6, 1.8, 0.4, 0, h + 0.6, 0, PAL.darkSteel, 'metal');
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) B.box(0.9, 0.6, 0.08, -1.2 + i * 1.2, h + 0.25 + j * 0.75, 0.22, 0, 'glow:fff3dc:7');
  B.pop();
  solid(W,x,y-.5,z,2.4,1,2.4,{kind:'base'});
  solid(W,x,y+.5,z,2.05,h-.5,2.05,{kind:'pole',noShot:true,noAO:true});
  solid(W,x,y+h-.3,z,3.6,1.8,.4,{kind:'metal',noAO:true});
  });
}

// launch pad (jump pad)
export function jumpPad(W, x, z, y) {
  return assemble('pad',()=>{
  const { B } = W;
  B.push(x, y, z);
  B.cyl(1.95, 2.1, 0.3, 0, 0.1, 0, PAL.darkSteel, 'metal', { seg: 32 });
  B.cyl(1.7, 1.7, 0.06, 0, 0.27, 0, 0x2a3136, 'plate', { seg: 32 });
  B.torus(1.55, 0.06, 0, 0.29, 0, 0, 'glow:39d4ff:6', { rx: PI / 2 });
  B.torus(0.7, 0.04, 0, 0.29, 0, 0, 'glow:39d4ff:4', { rx: PI / 2 });
  for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2; B.box(0.5, 0.05, 0.12, Math.cos(a) * 1.15, 0.3, Math.sin(a) * 1.15, 0, 'glow:39d4ff:3', { ry: -a }); }
  for (let i = 0; i < 4; i++) { const a = (i / 4) * PI * 2 + PI / 4; B.box(0.3, 0.5, 0.3, Math.cos(a) * 2.05, 0.25, Math.sin(a) * 2.05, PAL.yellow, 'paint', { ry: -a, bevel: 0.04 }); }
  B.pop();
  addBox(x-1.46,z-1.46,x+1.46,z+1.46,y,y+.312,{kind:'metal',ghost:true,shot:true,noAO:true});
  W.pads.push({ x, y: y + 0.3, z });
  });
}

// power pole along roads
export function pole(W, x, z, y, ry) {
  return assemble('pole',()=>{
  const { B } = W;
  B.push(x, y, z, ry);
  B.cyl(0.13, 0.17, 9, 0, 4.5, 0, 0x5a4a3a, 'paint', { seg: 8 });
  B.box(2.2, 0.14, 0.14, 0, 8.4, 0, 0x4a3d30, 'paint');
  for (const s of [-0.9, 0, 0.9]) B.cyl(0.05, 0.05, 0.22, s, 8.6, 0, 0xd8d2c4, 'paint', { seg: 6 });
  B.pop();
  addBox(x-.109,z-.109,x+.109,z+.109,y,y+8.61,{kind:'metal',ghost:true,shot:true,noAO:true});
  return [-0.9, 0, 0.9].map((s) => new THREE.Vector3(x + Math.cos(ry) * s, y + 8.62, z - Math.sin(ry) * s));
  });
}

// Roof silhouettes double as navigation cues for the four industrial districts.
export function facility(W,x,y,z,kind,accent){
  return assemble(roofs.find(s=>s.x===x&&s.z===z)?.frame||'facility',()=>{
  const {B}=W, steel=0x263440, white=0xe1e4db, amber=0xff9f10;
  B.push(x,y,z);
  const deck=(w,d,h,px,pz,col)=>{
    B.box(w,h,d,px,h/2,pz,col,'paint',{bevel:.085,seg:1});
    solid(W,px,0,pz,w,h,d,{kind:'platform'});
  };
  if(kind===0){ // distillery
    for(const i of [-1,0,1]){
      const h=7+3*Math.cos(i*2)+i*1.4;
      W.vents.push({x:x+i*2.8, y:y+h, z:z-1});
      B.push(i*2.8,0,-1);
      B.cyl(.68,1.07,h,0,h/2,0,white,'paint');
      solid(W,0,0,0,1.57,h,1.57,{kind:'tower'});
      for(const j of [.36,.66,.91]){
        const r=1.1-.39*j;
        B.cyl(r,r,.63,0,h*j,0,accent,'paint');
        B.cyl(r+.04,r+.04,.12,0,h*j-.36,0,steel,'metal');
      }
      B.cyl(.75,.75,.22,0,h,0,steel,'metal');
      B.cyl(.69,.69,.065,0,h-.22,0,0,'glow:ff9732:4');
      B.pop();
    }
  } else if(kind===1){ // gantry crane
    const yellow=0xf29b16;
    deck(2.4,2.4,5,-2,0,steel);
    B.push(-2,0,0,.22);
    for(const i of [-1,1]){
      B.box(1.16,5.6,.28,0,2.83,i*1.19,yellow,'paint');
      for(let j=0;j<9;j++) B.box(1.08,.24,.15,0,.52+j*.54,i*1.36,steel,'paint',{rz:.41});
      for(const h of [5.38,6.78]) B.box(15,.28,.23,2.7,h,i*.6,yellow,'paint');
      for(let j=0;j<13;j++) B.box(.15,1.78,.14,-4.16+j*1.13,6.08,i*.61,steel,'metal',{rz:j%2?.67:-.67});
      B.rod(new THREE.Vector3(0,9.4,i*.44),new THREE.Vector3(9,6.77,i*.5),.044,steel);
      B.rod(new THREE.Vector3(0,9.4,i*.44),new THREE.Vector3(-4.3,6.77,i*.5),.044,steel);
      B.box(.19,3,.17,0,8,i*.43,yellow,'paint');
    }
    B.box(2.7,2.3,2.26,-3.52,5.79,0,steel,'paint',{bevel:.12});
    B.box(1.64,1.26,1.7,1.48,5.25,0,steel,'glass');
    B.box(1.85,.3,1.94,1.48,4.52,0,yellow,'paint');
    B.cyl(.047,.047,3,8,3.96,0,steel);
    B.box(.81,.67,.56,8,2.4,0,yellow,'paint',{bevel:.12});
    B.sphere(.13,0,9.67,0,0,'glow:ff2a14:10');
    B.pop();
  } else if(kind===2){ // observatory
    deck(5,5,2.1,0,0,steel);
    B.cyl(3,3,.54,0,2.16,0,accent,'paint',{seg:32});
    const dome=new THREE.IcosahedronGeometry(2.94,3);
    const pos=dome.attributes.position,colors=[];
    for(let i=0;i<pos.count;i+=3){
      const color=new THREE.Color(i%21?white:0x9aaab1);
      for(let j=0;j<3;j++)colors.push(color.r,color.g,color.b);
    }
    dome.computeVertexNormals();
    dome.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    B.geo(dome,0,2.43,0,0xffffff,'paint',{keepColor:true});
    solid(W,0,2,0,4.37,3.35,4.37,{kind:'tower'});
    B.torus(2.99,.045,0,2.47,0,0,'glow:5fe8ff:5',{rx:PI/2});
  } else { // cryogenics
    for(const side of [-1,1]){
      B.push(side*2.14,0,0);
      B.cyl(1.63,1.63,4.3,0,2.15,0,accent,'paint',{seg:24});
      B.sphere(1.62,0,4.22,0,white,'paint',{sy:.57,seg:24});
      for(const y of [.4,1.9,3.78,4.2]) B.cyl(1.73,1.73,.2,0,y,0,steel,'metal',{seg:24});
      for(let i=0;i<8;i++){B.push(0,0,0,i*PI/4);B.box(.13,3.9,.2,0,2,1.64,white,'paint');B.pop();}
      solid(W,0,0,0,2.95,5,2.95,{kind:'tower'});
      B.pop();
    }
  }
  B.pop();
  });
}

// North rim solar collector. All supports and vanes stay outside the walkable circle.
export function collector({B}) {
  return assemble('facility',()=>{
  const steel=0x1c3440, orange=0xe75521, ivory=0xe9e6d5;
  B.push(79,0,-171,-.43);
  for (const side of [-1,1]) {
    const x=side*22;
    traceSurface(B.box(11,60,11,x,22,0,steel,'metal',{bevel:.7,seg:1}),'metal');
    B.box(7,48,12,x,22,0,ivory,'paint',{bevel:.4,seg:1});
    B.box(4,27,.5,x,24,6,orange,'paint');
    for(let j=0;j<9;j++) B.box(9,1,12.6,x,4+4*j,0,steel,'metal');
    B.cyl(5,5,13,x,52,0,orange,'paint',{rx:PI/2});
    B.cyl(3.78,3.78,13.4,x,52,0,steel,'metal',{rx:PI/2});
    B.cyl(2.61,2.61,14,x,52,0,ivory,'paint',{rx:PI/2});
    B.torus(1.97,.21,x,52,7.06,0,'glow:58dcff:4');
    B.cyl(1.53,1.53,14.22,x,52,0,steel,'metal',{rx:PI/2});
    B.box(16,23,14,x,1,0,0x575863,'concrete',{bevel:.7,seg:1});
    for(const k of [-1,1]){
      B.rod(new THREE.Vector3(x+side*14,0,k*4),new THREE.Vector3(x,47,k*4),1.44,steel);
      B.rod(new THREE.Vector3(x+side*21,0,k*4),new THREE.Vector3(x,46,k*4),.28,steel);
    }
    B.rod(new THREE.Vector3(0,54,0),new THREE.Vector3(side*20,54,0),.7,steel);
  }
  B.push(0,54,0,0,-.24);
  for(const z of [-2,2]) traceSurface(B.torus(27,1.3,0,0,z,steel),'metal');
  B.torus(23,.43,0,0,2,0,'glow:59eaff:4');
  for(let i=0;i<36;i++){
    B.push(0,0,0,0,0,i*PI/18);
    const col=i%9<3?orange:ivory;
    traceSurface(B.box(4.54,4.3,5.8,0,26.4,0,col,'paint',{bevel:.22,seg:1}),'metal');
    B.box(3.7,1.2,.62,0,26.9,2.96,steel,'metal');
    if(i%3===0){
      B.box(1.7,7,6.8,0,26.7,0,steel,'metal');
      B.box(1.1,3,.31,0,27.5,3.43,0,'glow:ffad53:5');
      B.rod(new THREE.Vector3(0,24,1),new THREE.Vector3(0,3,1),.14,steel);
    }
    if(i%9>0) B.box(3.26,6,.52,0,20.7,0,0x276e88,'glass',{ry:.39});
    B.pop();
  }
  for (const [r,d,c] of [[5,3,steel],[3.6,4,orange],[2.6,5,ivory]]) B.cyl(r,r,d,0,0,0,c,'paint',{rx:PI/2});
  B.cyl(1.75,1.75,5.4,0,0,0,0,'glow:65efff:8',{rx:PI/2});
  B.pop(); B.pop();
  });
}

// Cross the north road on a service deck. Both approaches clear the traffic lane.
export function northSpan(W){
  return assemble('bridge',()=>{
  const {B,D}=W, h=5.34;
  const steel=0x28333b, trim=0xb6c5bd, paint=0xb8451a, yellow=0xe1a12c;
  const beam=(a,b,r=.055,c=steel)=>B.rod(new THREE.Vector3(...a),new THREE.Vector3(...b),r,c,'metal',8);
  B.push(0,0,-48);
  const span={x:0,z:-48,y:h,w:6.72,d:1.92,turns:[]};decks.push(span);
  B.box(13.44,.26,3.84,0,h-.13,0,0x717a78,'plate');
  solid(W,0,h-.26,0,13.44,.26,3.84,{kind:'bridge',noAO:true});
  for(const side of [-1,1]){
    const x=side*5.21;
    for(const dz of [-1.53,1.53]){
      B.box(.49,h+.37,.49,x,h*.5-.15,dz,steel,'metal',{bevel:.029});
      B.box(.84,1.36,.82,x,.41,dz,0x878178,'concrete',{grad:.5});
      B.box(.88,.18,.86,x,1.1,dz,yellow,'paint');
      B.box(.8,.1,.8,x,h-.62,dz,trim,'metal');
      solid(W,x,-.38,dz,.84,1.55,.82,{kind:'base'});
      solid(W,x,1,dz,.49,h-1,.49,{kind:'metal'});
      beam([x,h-2,dz],[x*.61,h-.38,dz],.185);
    }
    const z=side*1.85;
    B.box(13.42,.47,.24,0,h-.29,z,steel,'metal');
    B.box(13.52,.105,.264,0,h-.425,z,paint,'paint');
    B.box(13.46,.095,.264,0,h-.087,z,yellow,'paint');
    B.box(7.84,.78,.135,0,h+.345,z,0x3b464b,'paint',{bevel:.037});
    B.box(7.55,.05,.025,0,h+.69,z+side*.079,0,'glow:9aeaff:4');
    solid(W,0,h-.5,z,7.84,1.23,.16,{kind:'metal',noAO:true});
    for(let i=-3;i<=3;i++){
      B.box(.088,1.03,.088,i*1.25,h+.52,z,steel,'metal');
      B.box(.29,.085,.16,i*1.25,h-.213,z,trim,'metal');
    }
    B.box(7.7,.067,.09,0,h+1.02,z,yellow,'paint');
    solid(W,0,h+.986,z,7.7,.067,.09,{kind:'metal',ghost:true,shot:true,noAO:true});
    D.quad(B.top,0,h+.32,z+side*.082,side>0?0:PI,4.84,.58,D.text('R-02    NORTH LINK',{w:640,h:80,font:'900 64px Bahnschrift,Arial',bg:'#21313e',stripe:'#e58429'}));
    for(const dx of [-3.25,3.25])D.quad(B.top,dx,h+.325,z+side*.082,side>0?0:PI,.88,.53,D.hazard(192,96));
    for(const dx of [-2.42,0,2.42]){
      B.box(1.8,.14,.41,dx,h-.314,z*.59,steel,'metal');
      B.box(1.71,.067,.32,dx,h-.37,z*.59,0,'glow:fff1d6:5');
    }
    // The stairs climb in opposite directions. A solid steel stringer supports each tread.
    const n=22, run=.385, dz=-side, approach=1.92+n*run;
    const floor=-.027;
    span.turns.push([local2world(W,x,floor,dz*(approach+.84)),local2world(W,x,h,dz*.47)]);
    for(let i=0;i<n;i++){
      const z=dz*(approach-(i+.5)*run), top=floor+(i+1)*(h-floor)/n;
      B.box(2.03,.14,run+.022,x,top-.07,z,0x707879,'plate');
      B.box(2.02,.048,.059,x,top-.023,z+dz*(run-.052)*.5,i%4?trim:yellow,'paint');
      B.box(1.94,.196,.043,x,top-.176,z+dz*(run-.045)*.5,steel,'metal');
      solid(W,x,top-.239,z,2.03,.239,run,{kind:'tread',noAO:true});
      for(const hor of [-1,1])if(i%4===0||i===n-1){
        B.box(.064,1.17,.064,x+hor*.972,top+.388,z,steel,'metal');
        B.box(.088,.15,.081,x+hor*.972,top+.7,z,paint,'paint');
      }
      if(i===10){
        B.box(.23,top+.25,1.07,x,top*.5-.17,z,steel,'metal');
        solid(W,x,-.28,z,.23,top+.19,1.07,{kind:'metal'});
      }
    }
    for(const hor of [-1,1]){
      const xx=x+hor*.972;
      for(const hh of [-.25,.94])beam([xx,floor+hh+.15,dz*approach],[xx,h+hh+.11,dz*1.92],hh<0?.124:.045,hh<0?steel:yellow);
    }
    // Bridge landings step through the opening cut into each parapet.
    const curb=side<0?5.29:5.91;
    const stepX=side<0?-7.035:6.175, top=side<0?4.97:5.63;
    B.box(.69,.32,3.0,stepX,top-.16,0,0x717371,'plate');
    B.box(.054,.036,2.94,stepX-.315,top,0,yellow,'paint');
    solid(W,stepX,top-.32,0,.69,.32,3.0,{kind:'stair',noAO:true});
    for(const dz of [-1.6,1.6]){
      B.box(.25,1.15,.24,side*6.44,curb+.49,dz,steel,'paint');
      B.box(.268,.16,.246,side*6.44,curb+1,dz,0,'glow:ff9e2a:6');
    }
  }
  B.pop();
  });
}
