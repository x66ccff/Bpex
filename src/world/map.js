import {stones} from '../render/visibility.js';
import {reserveRoutes,routes} from './crossings.js';
import {track,assemble,linkFrames,frames} from './assemblies.js';
import {decks,roofs} from './access.js';
import {groundDamage} from './debris.js';
import {loadingDock} from './dock.js';
import {buildLifts,lifts} from './access.js';
import {relayDeck} from './apron.js';
import {lift,cooling} from './yard.js';
// Red Sand Canyon (赤砂峡谷) layout: plans flattening, builds terrain, structures, nature and
// registers collision, loot spots, jump pads and animated objects.
import * as THREE from 'three';
import { makeRng, hypot } from '../core/math.js';
import { flatten, hardstand, pavedAt, heightAt, buildTerrain, bakeTerrainAO, roadDist, ROAD_R } from './terrain.js';
import { GeoBuilder } from './geo.js';
import { Decals } from './decals.js';
import { boxes, freeAt, addBox, traceSurface } from './collision.js';
import * as S from './structures.js';
import { geology,groves,shelf,bankStone,screeSkin,footing } from './geology.js';
import { planDistricts, buildDistricts } from './districts.js';
import { mesaGeometry, boulderGeometry, canyonGeometry, farMountains, buildVegetation, buildDustMotes } from './nature.js';

const PI = Math.PI;

export const MAP = {
  loot: [], pads: [], rotors: [], rooms: [], vents: [], beacons: [], spawnSquads: [], windMats: [], footprints: [], names: [],
};

// ---- static layout data (from the original design, mirrored per quadrant) ----
const QUAD_BUILDINGS = [[28, 24, 14, 10, 6.8], [46, 8, 10, 12, 5], [12, 48, 11, 9, 5.5]];
const QUAD_CONTAINERS = [[14, 15, false], [35, 41, false], [49, 30, true], [28, 8.2, false]];
const QUAD_CRATES = [[19, 28, 1.56, 2.1], [18, 31.2, 2.2, 2.1], [26, 33, 1.3, 2.1], [5.9, 22, 1.4, 2.6], [8, 21, 2.65, 2.1], [7, 36, 1.45, 3.1], [36, 13, 1.56, 2.1], [37, 15.2, 2.75, 2.1], [52, 20, 1.3, 3], [14, 7, 1.38, 2.9], [43, 39, 1.56, 2.1]];
const QUAD_LOOT = [[17, 23], [31, 36], [45, 19], [9, 11], [27, 15], [10, 40], [36, 6]];
const TURBINES = [[-76, -43], [52, -75], [74, 37], [-42, 79], [-9, -87], [84, -17]];
const BILLBOARDS = [[-29, 54], [51, -49], [-56, -33], [46, 45]];
const ROCKS = [[-17, 39, 7, 7], [22, 22, 6, 5], [38, -21, 8, 7], [-38, -14, 7, 10], [18, -34, 8, 9], [-16, -8, 6, 6], [-28, -37, 8, 8], [-5, 26, 4, 3], [5, -19, 4, 4], [8, 62, 6, 6], [-55, 32, 7, 11], [51, 21, 6, 7]];
const SETTLEMENT_NAMES = ['南谷聚落', '断桥补给点', '赤岩矿场', '东崖仓库', '日落营地', '风蚀台地', '北岭哨站', '沙丘中转站', '红杉检查站', '西坡雷达站', '枯井哨所', '锈铁工坊'];

function overlaps(x, z, r) {
  return MAP.footprints.some((f) => hypot(f.x - x, f.z - z) < f.r + r);
}
function footprint(x, z, r) { MAP.footprints.push({ x, z, r }); }
function minH(x, z, r) { let m = heightAt(x, z); for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2; m = Math.min(m, heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r)); } return m; }

export function planMap() {
  // core plaza is flat by construction; settlements get flattened pads
  planDistricts(MAP);
  reserveRoutes(MAP);
  for (let e = -1; e <= 1; e += 2) for (let t = -1; t <= 1; t += 2) footprint(32 * e, 26 * t, 30);
  footprint(0, 0, 16);
}

export function buildMap(E, onProgress = () => {}) {
  const M = E.M, scene = E.scene;
  const R = makeRng(4242);
  track(MAP.pads,MAP.rooms,MAP.vents,MAP.beacons,decks,roofs,lifts);
  planMap();
  const terrain = buildTerrain(M);
  scene.add(terrain);
  onProgress(0.25);
  const D = new Decals();
  const clusters = [];
  const newW = () => { const W = { B: new GeoBuilder(M), D, rooms: MAP.rooms, vents: MAP.vents, loot: MAP.loot, pads: MAP.pads, beacons: MAP.beacons }; clusters.push(W); return W; };

  // ---- central relay + plaza ----
  {
    const W = newW();
    // Bake the plaza into the same substrate as its roads. A concrete
    // slab mesh here would conceal the crater and block movement inside it.
    const y=heightAt(0,0)-.07;
    hardstand(0,0,30,30);
    S.relay(W, y);
    assemble(frames.at(-1),()=>relayDeck(W,y));
    for (const [x, z, ry] of [[-11, 9, 0], [11, -9, 0], [-12, -10, PI / 2], [12, 10, PI / 2]]) S.barrier(W, x, z, y + 0.07, ry);
    S.crate(W, 3, 9, y + 0.07, 1.4, 2); S.crate(W, -3.5, -9.5, y + 0.07, 1.6, 2.2); S.barrels(W, 9.5, 4, y + 0.07, 3); S.barrels(W, -9, -4, y + 0.07, 2);
    MAP.loot.push({ x: 4, y: y + 0.07, z: -4 }, { x: -4, y: y + 0.07, z: 4 });
    MAP.names.push({ x: 0, z: 0, name: '中央中继站' });
  }
  onProgress(0.35);
  // ---- quadrant core ----
  let n = 0;
  for (let e = -1; e <= 1; e += 2) for (let t = -1; t <= 1; t += 2) {
    n++;
    const W = newW();
    W.district=n-1;
    const accent = [0xd54b29,0xd99921,0x168cb2,0x12846e][n-1];
    const wall = [S.PAL.offwhite, 0xd6d0c2, 0xc9ccc6, 0xdcd4c4][n - 1];
    hardstand(e*28,t*24,19.8,17);
    hardstand(e*28,t*30,7.5,17.8);
    hardstand(e*27,t*14,11,10);
    hardstand(e*40,t*9,24,14);
    hardstand(e*12,t*48,17,16);
    if(n%2===0) hardstand(e*23,t*40,29,8);
    if(n===1||n===2) hardstand(e*16,t*24,26,5.9);
    else hardstand(e*29,t*13,6,24);
    QUAD_BUILDINGS.forEach(([x, z, w, d, h], i) => {
      S.building(W, x * e, z * t, heightAt(x * e, z * t), w, d, i===0 ? h : (i===1 ? [7.5,4.8,8.1,5.4] : [4.6,7.2,5.9,8.4])[n-1], { accent, wall, num: n * 10 + i, doors: i === 1 ? ['E', 'W'] : ['S', 'N'], linkSide:i===2&&t===-1?(e===-1?"E":"W"):null, logo: i === 0 });
    });
    if(t<0)loadingDock(W,e,accent);
    S.facility(W,28*e,heightAt(28*e,24*t)+6.8,24*t,n-1,accent);
    for (const [x, z, ax] of QUAD_CONTAINERS) S.container(W, x * e, z * t, heightAt(x * e, z * t), ax);
    // stacked container next to the big building for verticality
    S.container(W, 35 * e, 41 * t, heightAt(35 * e, 41 * t) + 2.9, false, null);
    // The freight lane remains clear while each loading bay has a different
    // approach and sight line. Mesh and collision are placed in the same call.
    for (let j=0;j<QUAD_CRATES.length;j++){
      let [x,z,h,s]=QUAD_CRATES[j];
      if(j===3)[x,z]=[[6.09,20.01],[6.58,21.07],[6.58,23.03],[6.51,23.58]][n-1];
      if(j===4)[x,z]=[[8.21,23.2],[8.21,24.13],[7.1,19.95],[7.6,20.52]][n-1];
      if(j===6){x=34.64;z=12.18}
      if(j===7){x=35.76;z=14.06}
      if(j===5)z+=[-2.57,2.68,.92,-1.28][n-1];
      S.crate(W,x*e,z*t,heightAt(x*e,z*t),h,s);
    }
    S.tower(W, 58 * e, 17 * t, heightAt(58 * e, 17 * t), 12, { accent, label: 'RELAY ' + n });
    for (const [at, z] of QUAD_LOOT) {
      const x=t<0&&at===27 ? 23 : n===4&&at===17 ? 18.156 : at;
      MAP.loot.push({ x:x*e, y:heightAt(x*e,z*t), z:z*t });
    }
    S.jumpPad(W, 22 * e, 36 * t, heightAt(22 * e, 36 * t));
    if(n===2)lift(W,heightAt(-18.68,14.047),S);
    if(n===4)cooling(W,heightAt(17.582,16.13),S);
    // extra cover
    S.barrier(W, 20 * e, 12 * t, heightAt(20 * e, 12 * t), 0);
    S.barrier(W, 40 * e, 26 * t, heightAt(40 * e, 26 * t), PI / 2);
    const drums=(t<0?32:31)*e;
    S.barrels(W, drums, 18*t, heightAt(drums,18*t), 3);
    S.barrels(W, 16 * e, 40 * t, heightAt(16 * e, 40 * t), 2);
    // cables from relay to quadrant towers
    const relayTop = new THREE.Vector3(7 * e, heightAt(0, 0) + 21, 0);
    const tw = new THREE.Vector3(58 * e, heightAt(58 * e, 17 * t) + 12.5, 17 * t);
    S.cable(W, relayTop, tw, 5, 0.05);
  }
  MAP.names.push({ x: 32, z: -26, name: '天穹观测站' }, { x: -32, z: -26, name: '赤焰精炼厂' }, { x: 32, z: 26, name: '低温储库' }, { x: -32, z: 26, name: '龙门吊场' });
  S.northSpan(newW());
  onProgress(0.5);
  buildDistricts(MAP,newW,SETTLEMENT_NAMES);
  routes(MAP,newW);
  onProgress(0.62);
  // ---- landmarks ----
  {
    const W = newW();
    S.collector(newW());
    for (const [x, z] of TURBINES) {
      const h = R.range(24, 34);
      MAP.rotors.push(S.turbine(W, x, z, heightAt(x, z), h, M, GeoBuilder));
      footprint(x, z, 4);
    }
    BILLBOARDS.forEach(([x, z], i) => { S.billboard(W, x, z, heightAt(x, z), i % 2 ? PI / 2 : 0,i); footprint(x, z, 5); });
    for (let k = 0; k < 4; k++) {
      const a=k*PI/2+[.47,.296,.32,.32][k], x=Math.cos(a)*68,z=Math.sin(a)*68;
      S.mast(W, x, z, heightAt(x, z), 42); footprint(x, z, 3);
    }
    // power poles along roads
    const poleTops = [];
    for (let i = -150; i <= 150; i += 30) {
      if (Math.abs(i) < 25) continue;
      for (const [px, pz, ry] of [[i,8.4,0],[8.4,i,PI/2]]) {
        if (overlaps(px,pz,2)||roadDist(px,pz)<5.5) { poleTops.push(null); continue; }
        poleTops.push({ key: ry, tops: S.pole(W, px, pz, heightAt(px, pz), ry) });
      }
    }
    for (let i = 0; i + 2 < poleTops.length; i++) {
      const a = poleTops[i], b = poleTops[i + 2];
      if (!a || !b || a.key !== b.key) continue;
      for (let k = 0; k < 3; k++) if (a.tops[k].distanceTo(b.tops[k]) < 34) S.cable(W, a.tops[k], b.tops[k], 1.6, 0.018);
    }
  }
  onProgress(0.7);
  // ---- rocks: cover rocks + mesas + boulders ----
  {
    const W = newW();
    for (const [x, z, s, h] of ROCKS) {
      if(overlaps(x,z,s*.6)||roadDist(x,z)<s*.6+4.44) continue;
      const g = mesaGeometry(s * 0.62, h, x * 0.37 + z, { radial: 28, vseg: 16, terraces: 3 });
      assemble('rock',()=>{
        traceSurface(shelf(W.B.geo(g,x,heightAt(x,z),z,0xffffff,'rock',{keepColor:true,ry:x+z}),x,z,s*.5,h,28,16));
        addBox(x - s / 2, z - s / 2, x + s / 2, z + s / 2, footing(x,z,s*.5,s*.5,heightAt(x,z)-1), heightAt(x, z) + h, { kind: 'rock',noShot:true });
      });
      footprint(x, z, s * 0.7);
    }
    const W2 = newW();
    for (let k = 0; k < 20; k++) {
      const a = (k + 0.49) * (2 * PI) / 20, r = k % 2 ? 94 : 148;
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      if (overlaps(x,z,9)||roadDist(x,z)<12) continue;
      const h = R.range(14, 33), rad = R.range(5.2, 7.2);
      const g = mesaGeometry(rad, h, k * 1.7 + 0.3, { radial: 44, vseg: 28 });
      assemble('rock',()=>{
        traceSurface(shelf((k%2?W:W2).B.geo(g,x,minH(x,z,rad*1.17)-.6,z,0xffffff,'rock',{keepColor:true,ry:k}),x,z,rad*.95,h,44,28));
        addBox(x - rad * 0.95, z - rad * 0.95, x + rad * 0.95, z + rad * 0.95, footing(x,z,rad*.95,rad*.95,heightAt(x,z)-1), heightAt(x, z) + h, { kind: 'rock',noShot:true });
      });
      footprint(x, z, rad + 2);
    }
    // boulders
    const bgeo = [0, 1, 2, 3, 4].map((i) => boulderGeometry(1, i * 5.3 + 1));
    for (let i = 0; i < 160; i++) {
      const x = R.range(-168, 168), z = R.range(-168, 168);
      if (hypot(x, z) > 172 || overlaps(x, z, 2) || roadDist(x, z) < 5) continue;
      const s = Math.pow(R(), 2.2) * 2.2 + 0.35;
      const WW = x > 0 ? W : W2;
      assemble('rock',()=>{
        const model=WW.B.geo(bgeo[i % 5], x, minH(x,z,s*.52), z, 0xffffff, 'rock', { keepColor: true, ry: R() * 6, sx: s, sy: s * R.range(0.7, 1.2), sz: s * R.range(0.8, 1.3) });
        if(s>1)bankStone(model,x,z,s*.8,s*.8,minH(x,z,s*.52),heightAt(x,z)+s*.55);
        else screeSkin(model);
        traceSurface(model);
        if (s > 1.0) addBox(x - s * 0.8, z - s * 0.8, x + s * 0.8, z + s * 0.8, footing(x,z,s*.8,s*.8,heightAt(x,z)-.5), heightAt(x, z) + s * 0.55, { kind: 'rock',noShot:true, noAO: true });
      });
    }
  }
  geology(newW,MAP.footprints);
  onProgress(0.8);
  // ---- canyon walls & far mountains ----
  {
    const cg = canyonGeometry(214, 7);
    const wall = new THREE.Mesh(cg, M.rock);
    wall.receiveShadow = true; wall.castShadow = true;
    scene.add(wall);
    // rock spires in front of the wall for depth
    const W = newW();
    for (let k = 0; k < 46; k++) {
      const sector=Math.floor(k/5), ridge=k%5;
      const a=sector*.694+ridge*.088+R()*.052,r=R.range(198,217)+ridge*1.8;
      const x = Math.cos(a) * r, z = Math.sin(a) * r, h = R.range(22, 58)*(1+.44*Math.cos(a*5)), rad=R.range(9,16)*(ridge===1?1.53:1);
      W.B.geo(mesaGeometry(rad, h, k * 2.3, { radial: 40,vseg:24,terraces:3+k%4,broken:ridge!==3,topK:[.83,1.08,.53,1.02,.45][ridge] }), x, minH(x, z, rad * 1.4) - 1.5, z, 0xffffff, 'rock', { keepColor:true, ry:-a+PI/2,sx:ridge===1?1.56:1,sz:ridge===1?.62:.84 });
    }
    // Clustered buttresses on the rim, outside the play space.
    const rand = makeRng(908);
    for(let i=0;i<54;i++){
      const a=rand()*PI*2, r=rand.range(226,264);
      const height=rand.range(29,94)*(.8+.32*Math.sin(a*4));
      const rad=rand.range(9,29);
      W.B.geo(mesaGeometry(rad,height,rand()*66,{radial:26,vseg:16,topK:rand.range(.38,.97)}),
        r*Math.cos(a),12,r*Math.sin(a),0xffffff,'rock',{keepColor:true,ry:a});
    }
    const fm = new THREE.Mesh(farMountains(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
    scene.add(fm);
  }
  onProgress(0.88);
  // ---- vegetation ----
  {
    const spots = { grass: [], shrubs: [], trees: [] };
    for (let i = 0; i < 8200; i++) {
      const x = R.range(-175, 175), z = R.range(-175, 175);
      if (hypot(x,z)>176 || roadDist(x,z)<4.58 || pavedAt(x,z)) continue;
      if (!freeAt(x, z, 1.2)) continue;
      if (Math.abs(x) < 15 && Math.abs(z) < 15) continue;
      const clump = Math.sin(x * 0.07) * Math.cos(z * 0.06) + Math.sin(x * 0.021 + z * 0.03);
      if (clump < .04 && R() < .93) continue;
      const y = heightAt(x, z);
      const kind = R();
      if (kind < 0.86) spots.grass.push({ x, y, z, r: R() * 6, s: R.range(0.6, 1.4), h: R() });
      else if (kind < 0.985) spots.shrubs.push({ x, y, z, r: R() * 6, s: R.range(0.6, 1.3), h: R() });
      else if (freeAt(x, z, 3) && !overlaps(x, z, 3)) spots.trees.push({ x, y, z, r: R() * 6, s: R.range(0.8, 1.35), h: R(), v: (R() * 3) | 0 });
    }
    // Windrows of lithic fragments, denser near cover and grass roots.
    const rand=makeRng(134);
    // Leave open stretches of wind-scoured ground between dense patches.
    const clusters = spots.grass.filter(({x,z}) =>
      Math.sin(x*.19+z*.13) + .8*Math.cos(z*.21-x*.06) > .59);
    for (const seed of clusters) {
      for (let j=0;j<3;j++) {
        const x=seed.x+rand.range(-1.52,1.52), z=seed.z+rand.range(-.82,.82);
        if (pavedAt(x,z) || roadDist(x,z)<4.2 || !freeAt(x,z,.38)) continue;
        spots.grass.push({x,z,y:heightAt(x,z),s:seed.s*rand.range(.31,.92),r:rand()*6,h:seed.h});
      }
    }
    const scatter=[];
    for(const b of boxes){
      if(b.noAO || !['crate','container','floor','rock','base'].includes(b.kind)) continue;
      if(Math.abs(b.y0-groundLevel(b))>5)continue;
      for(let k=0;k<5;k++){
        const along=rand()<.5, r=rand.range(.19,.76)*rand.sign();
        const x=along?rand.range(b.minX,b.maxX):(r>0?b.maxX:b.minX)+r;
        const z=!along?rand.range(b.minZ,b.maxZ):(r>0?b.maxZ:b.minZ)+r;
        scatter.push([x,z,rand.range(.045,.23)]);
        if(rand()<.42 && !pavedAt(x,z))spots.grass.push({x,z,y:heightAt(x,z),r:rand()*6,s:rand.range(.38,1.12),h:rand()});
      }
    }
    function groundLevel(b){ return heightAt(b.minX,b.minZ); }
    for(let i=0;i<1800;i++) {
      const x=rand.range(-138,138), z=rand.range(-138,138);
      if(!pavedAt(x,z)&&roadDist(x,z)>4.1&&freeAt(x,z,.1))scatter.push([x,z,rand.range(.025,.145)]);
    }
    const g=new THREE.DodecahedronGeometry(1);
    g.computeVertexNormals();
    const stone=new THREE.InstancedMesh(g,new THREE.MeshStandardMaterial({roughness:.95}),scatter.length*4);
    const tmp=new THREE.Object3D(), col=new THREE.Color();
    let idx=0;
    for(const [x,z,r] of scatter) for(let j=0;j<4;j++){
      const a=x+rand.range(-.4,.4),b=z+rand.range(-.4,.4),sz=r/(1+j*.8);
      tmp.position.set(a,heightAt(a,b)-sz*.07,b);
      tmp.rotation.set(rand()*.63,rand()*6.28,rand()*.45);
      tmp.scale.set(sz,sz*rand.range(.36,.73),sz*rand.range(.57,1.32));tmp.updateMatrix();
      stone.setMatrixAt(idx,tmp.matrix);
      stone.setColorAt(idx++,col.setHSL(rand.range(.043,.081),rand.range(.14,.38),rand.range(.29,.66)));
    }
    const tiles=stones(stone);
    scene.add(...tiles);
    groves(spots);
    for(const key of ['grass','shrubs'])
      spots[key]=spots[key].filter(v=>!MAP.pads.some(p=>(p.x-v.x)**2+(p.z-v.z)**2<9.61));
    bakeTerrainAO(terrain, boxes, spots);
    const veg = buildVegetation(E, spots);
    scene.add(veg);
    MAP.groundDamage=groundDamage(scene,terrain,[veg.children[0],veg.children[1],...tiles]);
    MAP.windMats.push(...veg.userData.windMats);
    const motes = buildDustMotes(260);
    scene.add(motes);
    MAP.windMats.push({ userData: { wind: motes.userData.wind } });
  }
  buildLifts(newW(),MAP.pads);MAP.lifts=lifts;
  // ---- finalize ----
  for (const W of clusters) {
    const g = W.B.build();
    scene.add(g);
  }
  scene.add(D.build());
  for (const r of MAP.rotors) scene.add(r);

  linkFrames();
  MAP.frames=frames;
  MAP.terrain = terrain;
  onProgress(1);
  return MAP;
}
