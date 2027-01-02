// Natural features: mesas/rock spires, canyon walls, far mountains, boulders and vegetation.
import {instanceCover,poseSheet} from './collision.js';
import {foliage,species,locate} from './foliage.js';
import * as THREE from 'three';
import { fbm3, noise3, makeRng, smooth, clamp } from '../core/math.js';
import { heightAt } from './terrain.js';
import { TextureFactory } from '../render/textures.js';

const PI = Math.PI;
const ROCK_TINTS = [new THREE.Color(0xf2cdb6), new THREE.Color(0xffe4cc), new THREE.Color(0xe6b496), new THREE.Color(0xfff1e0)];

function rockColors(geo, seed, y0, y1) {
  const pos = geo.attributes.position, n = pos.count, col = new Float32Array(n * 3), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const y = pos.getY(i), x = pos.getX(i), z = pos.getZ(i);
    const band = Math.sin(y * 0.9 + fbm3(x * 0.03, y * 0.05, z * 0.03 + seed) * 5) * 0.5 + 0.5;
    const k = Math.floor(band * 3.99);
    c.copy(ROCK_TINTS[k]).lerp(ROCK_TINTS[(k + 1) % 4], band * 4 - k);
    const base = smooth(y0, y0 + 3.5, y);
    c.multiplyScalar(0.62 + 0.38 * base);
    const topT = smooth(y1 - 2.5, y1, y);
    c.lerp(new THREE.Color(0xc79670), topT * 0.4);
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

// Mesa / spire: displaced cylinder with talus flare, lobes, gullies, terraces and a chipped flat top
export function mesaGeometry(radius, height, seed = 1, o = {}) {
  const radial = o.radial || 48, vseg = o.vseg || 32;
  const topK = o.topK ?? 0.78;
  const geo = new THREE.CylinderGeometry(radius * topK, radius, height, radial, vseg, false);
  geo.translate(0, height / 2, 0);
  const pos = geo.attributes.position, v = new THREE.Vector3();
  const terr = o.terraces ?? 5;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const t = v.y / height;
    const a = Math.atan2(v.z, v.x);
    const r0 = Math.hypot(v.x, v.z);
    const onTop = Math.abs(v.y - height) < 1e-3;
    const ca = Math.cos(a), sa = Math.sin(a);
    // low-frequency lobes (silhouette), mid gullies (vertical grooves), fine roughness
    const lobes = fbm3(ca * 0.9 + seed, t * 0.8, sa * 0.9 - seed, 3);
    const gully = noise3(ca * 7 + seed * 3, t * 1.6, sa * 7);
    const fine = noise3(ca * 18 + seed, t * 12, sa * 18) * 0.03;
    // terraces: stepped ledges
    const tt = t * terr + lobes * 0.9;
    const fr = tt - Math.floor(tt);
    const ledge = Math.floor(tt) + smooth(0.7, 0.95, fr);
    const terrK = 1 - (ledge / terr) * 0.26 - smooth(0.0, 0.08, fr) * (1 - smooth(0.08, 0.3, fr)) * 0.05;
    const talus = 1 + Math.pow(1 - smooth(0, 0.2, t), 2) * (0.28 + 0.2 * gully);
    let k = (1 + lobes * 0.59 + gully * 0.18 + fine) * terrK * talus;
    if (onTop) k = (1 + lobes * .55 + gully*.12) * terrK;
    if(o.broken){
      const facet=Math.max(Math.abs(ca),Math.abs(sa));
      k*=.966/Math.pow(facet,.54);
      k*=1+.055*Math.floor(3*noise3(ca*4.6,seed,sa*4.9));
    }
    // Playable mesas need enough width for the stepped cap. Retain
    // chipped rims, but centre the walkable surface on the support plane.
    if(onTop&&o.crown)k=Math.max(.734,k);
    if (height>15&&!o.crown) {
      v.x+=Math.sin(seed)*t*height*(.086+.057*Math.cos(seed*7));
      v.z+=Math.cos(seed)*t*height*.077;
      v.y+=smooth(.15,1,t)*height*(.089*lobes+.048*gully+.079*Math.sin(a+seed));
    }
    v.x *= k; v.z *= k;
    if (onTop) {
      const rim = r0 / (radius * topK);
      v.y += lobes * height * 0.02 + noise3(v.x * 0.25, seed, v.z * 0.25) * 0.7 - Math.pow(rim, 6) * 0.8;
    } else v.y += noise3(ca * 3, t * 4 + seed, sa * 3) * 0.4;
    if(o.crown){
      if(onTop)v.y=o.crown+(r0?.045*gully-.061:.009);
      else v.y=Math.min(o.crown-.107,v.y*o.crown/height);
    }
    if (t < 0.001) v.y = -4;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  rockColors(geo, seed, 0, height);
  return geo;
}

// Boulder: displaced icosahedron
export function boulderGeometry(r, seed,detail=3) {
  const geo = new THREE.IcosahedronGeometry(1,detail);
  const pos = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const d = 1 + fbm3(v.x * 1.3 + seed, v.y * 1.3, v.z * 1.3 - seed, 4) * 0.55;
    v.multiplyScalar(d * r);
    v.y = v.y * 0.62;
    if (v.y < -r * 0.25) v.y = -r * 0.25 - (v.y + r * 0.25) * 0.15;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  // flat-ish facets: compute flat normals for chiselled look
  const g2 = geo.index ? geo.toNonIndexed() : geo;
  g2.computeVertexNormals();
  rockColors(g2, seed, -r * 0.3, r * 0.6);
  return g2;
}

// Canyon wall ring around the arena
export function canyonGeometry(R0 = 214, seed = 7) {
  const A = 420, prof = [];
  // profile (radial offset, height) : cliff face with ledges then plateau
  const P = [[-14, -6], [-10, 4], [-8, 12], [-3, 14], [-1, 24], [3, 27], [5, 38], [10, 41], [12, 52], [18, 55], [24, 58], [60, 62], [120, 70]];
  const V = P.length;
  const pos = new Float32Array((A + 1) * V * 3);
  for (let i = 0; i <= A; i++) {
    const a = (i / A) * PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    const hk = 0.64 + fbm3(ca * 2.1 + seed, 0, sa * 2.1, 4) * 0.9 + noise3(ca * 9, 3, sa * 9) * 0.12;
    const rk = fbm3(ca * 3.3, 7 + seed, sa * 3.3, 4) * 26;
    for (let j = 0; j < V; j++) {
      let [dr, h] = P[j];
      const nj = noise3(ca * 14 + j * 0.7, j * 1.3, sa * 14) * 4 * (j > 0 && j < V - 2 ? 1 : 0.2);
      const hh = h * (hk + .14*noise3(ca*38,seed,sa*38)) + (j >= V - 3 ? fbm3(ca * 6, 2, sa * 6, 3) * 14 : 0);
      const r = R0 + rk + dr + nj + noise3(ca*43,seed+j*.22,sa*43)*6.;
      const k = (i * V + j) * 3;
      pos[k] = ca * r; pos[k + 1] = hh; pos[k + 2] = sa * r;
    }
  }
  const idx = [];
  for (let i = 0; i < A; i++) for (let j = 0; j < V - 1; j++) {
    const a = i * V + j, b = (i + 1) * V + j;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  // subdivide detail via noise displacement along normal is costly; rely on triplanar rock + normal maps
  geo.computeVertexNormals();
  rockColors(geo, seed, -6, 70);
  return geo;
}

export function farMountains(seed = 3) {
  const A = 640, V = 18, pos = [], col = [], idx = [];
  const c = new THREE.Color();
  for (let i = 0; i <= A; i++) {
    const a = (i / A) * PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    const h = 112 + fbm3(ca * 3 + seed, 1, sa * 3, 5) * 160 + Math.max(0, noise3(ca * 7, 2, sa * 7)) * 60;
    for (let j = 0; j < V; j++) {
      const t = j / (V - 1);
      const r = 420 + t * 260;
      const y = j === 0 ? -10 : 28*fbm3(ca*44, t*6, sa*44)+h * Math.sin(t * PI * 0.85 + 0.25) * (0.7 + 0.3 * noise3(ca * 12, j, sa * 12));
      pos.push(ca * r, y, sa * r);
      c.setRGB(0.17, 0.19, 0.26).multiplyScalar(0.7 + 0.3 * t);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < A; i++) for (let j = 0; j < V - 1; j++) { const a = i * V + j, b = (i + 1) * V + j; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------------------------------------
// Vegetation (instanced, alpha-tested cards with wind sway)
// ---------------------------------------------------------------------------------------------
function grassTexture() {
  return TextureFactory.canvas(256, 256, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    const R = makeRng(5);
    for (let i = 0; i < 70; i++) {
      const x = 66 + R() * (w - 132), lean = (x-128)*.96+(R()-.5)*52, hh = h*(.29+R()*.69)*(1.-Math.abs(x-128)*.005);
      const g = c.createLinearGradient(0, h, 0, h - hh);
      const dry = R();
      g.addColorStop(0, `rgb(${70 + dry * 30},${62 + dry * 20},${34})`);
      g.addColorStop(1, `rgb(${190 + dry * 50},${168 + dry * 30},${92 + dry * 20})`);
      c.strokeStyle = g; c.lineWidth = 2 + R() * 3; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x, h); c.quadraticCurveTo(x + lean * 0.3, h - hh * 0.6, x + lean, h - hh); c.stroke();
    }
  });
}
function leafTexture() {
  // Small sprays on branching stems retain a broken silhouette in the
  // distance and show individual veins when the camera brushes past.
  return TextureFactory.canvas(512,512,(c,w,h)=>{
    const R=makeRng(9);
    c.translate(w/2,h/2);c.scale(1,.866);
    const leaf=(x,y,a,k,b)=>{
      c.save();c.translate(x,y);c.rotate(a);c.scale(k,k);
      const tint=(g,r)=>'rgb('+[g*.645,g*.816,g*r].map(Math.round)+')';
      c.beginPath();c.moveTo(0,0);c.bezierCurveTo(9,-9,16,-8,26,-3);
      c.bezierCurveTo(18,5,10,6,0,0);
      const grad=c.createLinearGradient(0,-6,1,4);
      grad.addColorStop(0,tint(b+.18*b,.386));
      grad.addColorStop(.51,tint(b,.338));
      grad.addColorStop(.54,tint(.72*b,.286));
      grad.addColorStop(1,tint(.884*b,.322));c.fillStyle=grad;c.fill();
      c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(10,-.43,22,-2.58);
      c.lineWidth=.88;c.strokeStyle=tint(b+32,.413);c.stroke();c.restore();
    };
    for(let i=0;i<123;i++){
      const a=i*2.39996+R()*.617,r=Math.sqrt(R())*142;
      const base=72+R()*58+15*r/144;
      c.save();c.rotate(a);c.translate(r,0);c.rotate(R()*1.67-.807);
      c.scale(.64+R()*.54,.96);
      c.beginPath();c.moveTo(-19,3);c.quadraticCurveTo(12,-5,63,3);c.strokeStyle='#503f1e';c.lineWidth=1.86;c.stroke();
      for(let j=0;j<8;j++){
        const x=j*7.88+R()*5;
        leaf(x,.08*x-1,(j%2?-1:1)*(.69+R()*.56),.668+R()*.63,base+R()*32);
      }
      leaf(58,3,R()*.61,.866+R()*.47,base+26);
      c.restore();
    }
  });
}
function windPatch(mat, strength, key) {
  mat.userData.wind = { uTime: { value: 0 } };
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = mat.userData.wind.uTime;
    // Keep smoke and physical cover intact. The near edge of a leaf
    // card can otherwise fill the whole view, even across the muzzle.
    s.fragmentShader=s.fragmentShader.replace('#include <alphatest_fragment>',`
      #include <alphatest_fragment>
      if(vViewPosition.z<5.4){
        float radius=dot(vViewPosition.xy,vViewPosition.xy);
        float w=1.-smoothstep(.01,.246,radius/max(.001,dot(vViewPosition,vViewPosition)));
        float range=length(vViewPosition);
        // Thin the fronds by their own leaf and vein pattern, keeping
        // the transition attached to the plant as the camera turns.
        float mass=texture2D(map,vMapUv).g;
        float blade=clamp(mass*3.6+.038,.09,.95);
        if(range<.398+2.07*w+(1.25+1.28*w)*(1.-blade))discard;
      }
    `);

    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
            vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #else
            vec3 ip = vec3(0.);
          #endif
          float hk = max(position.y, 0.) * ${strength.toFixed(3)};
          float ph = uTime * 1.7 + ip.x * .13 + ip.z * .17;
          transformed.x += (sin(ph) * .6 + sin(ph * 2.3) * .25) * hk;
          transformed.z += (cos(ph * .8) * .4) * hk;
        }`);
  };
  return mat;
}
// crossed quads (n planes) with uvs; height h, width w
function cardGeometry(w, h, planes = 3) {
  const geos = [];
  for (let i = 0; i < planes; i++) {
    const g = new THREE.PlaneGeometry(w, h);
    g.translate(0, h / 2, 0);
    g.rotateY((i / planes) * PI);
    geos.push(g);
  }
  const pos = [], nrm = [], uv = [], idx = [];
  let off = 0;
  for (const g of geos) {
    pos.push(...g.attributes.position.array);
    // bend normals upward for softer foliage shading
    const n = g.attributes.normal.array;
    for (let i = 0; i < n.length; i += 3) { const v = new THREE.Vector3(n[i], n[i + 1] + 1.4, n[i + 2]).normalize(); nrm.push(v.x, v.y, v.z); }
    uv.push(...g.attributes.uv.array);
    idx.push(...g.index.array.map((v) => v + off));
    off += g.attributes.position.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}
function treeGeometry(seed) {
  // trunk + branches (non-instanced parts merged) as simple tapered cylinders
  const R = makeRng(seed);
  const parts = [];
  const trunkH = 3.2 + R() * 1.6;
  const lean = (R() - 0.5) * 0.4;
  const add = (a, b, r0, r1) => {
    const d = new THREE.Vector3().subVectors(b, a), len = d.length();
    const g = new THREE.CylinderGeometry(r1, r0, len, 7, 1, true);
    const {position,uv}=g.attributes;
    for(let k=0;k<position.count;k++){
      const x=uv.getX(k),y=uv.getY(k);
      const r=1+.076*Math.sin(x*18.84956+parts.length*1.29+y*.66);
      position.setXYZ(k,position.getX(k)*r,position.getY(k),position.getZ(k)*r);
      uv.setXY(k,x+parts.length*.124,y*len*.598+parts.length*.387);
    }
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    g.translate(a.x, a.y, a.z);
    parts.push(g);
  };
  const top = new THREE.Vector3(lean, trunkH, lean * 0.5);
  const fork = top.clone().multiplyScalar(.54);
  fork.x += R.range(-.32,.32);
  add(new THREE.Vector3(0,-.35,0),fork,.363,.221);
  add(fork.clone().add(new THREE.Vector3(0,-.12,0)),top,.23,.15);
  for (let i=0;i<8;i++) {
    const a=i*PI/4+R()*.59;
    // Tapered buttresses overlap the lower trunk at different heights.
    const k=.5+.5*Math.sin(seed+i*5.51),r=.532+.44*k;
    const start=fork.clone().multiplyScalar(.146+.244*(1-k));
    start.x+=.095*Math.sin(a+.45);start.z+=.095*Math.cos(a+.45);
    add(start,new THREE.Vector3(Math.sin(a)*r,-.187-k*.05,Math.cos(a)*r),.119+.035*k,.021+.019*k);
  }
  const tips = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2 + R();
    const tip = new THREE.Vector3(top.x + Math.cos(a) * (1.6 + R() * 1.4), top.y + 1.0 + R() * 1.4, top.z + Math.sin(a) * (1.6 + R() * 1.4));
    const elbow=top.clone().lerp(tip,.56);
    elbow.y-=R.range(.05,.48);
    const base=top.clone().lerp(fork,R()*.49);
    add(base,elbow,.138,.093);
    add(elbow,tip,.098,.042);
    tips.push(tip);
    for(let j=0;j<2;j++){
      const sprig=elbow.clone().add(new THREE.Vector3(R.range(-1.3,1.3),R.range(.42,1.4),R.range(-1.3,1.3)));
      add(elbow,sprig,.058,.018);
      tips.push(sprig);
    }
  }
  return { parts, tips };
}

export function buildVegetation(E, spots) {
  const group = new THREE.Group();
  const M = E.M;
  // grass
  const gtex = grassTexture();
  const gmat = windPatch(new THREE.MeshStandardMaterial({ map: gtex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9, metalness: 0, color: 0xd9cfae }), 0.18, 'grass');
  const ggeo = cardGeometry(1.42, .68, 3);
  const grass = new THREE.InstancedMesh(ggeo, gmat, spots.grass.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  spots.grass.forEach((g, i) => {
    q.setFromEuler(new THREE.Euler(0, g.r, 0)); s.set(g.s,g.s*(.55+g.h*.72),g.s);
    m.compose(p.set(g.x, g.y - 0.05, g.z), q, s);
    grass.setMatrixAt(i, m);
    grass.setColorAt(i, c.setHSL(0.08 + g.h * .17, .28 + g.h * .23, .58 + g.h * .2));
  });
  grass.receiveShadow = true; grass.castShadow = false;
  group.add(grass);
  // shrubs
  const ltex = leafTexture(), opacity=foliage(ltex);
  const lmat = windPatch(new THREE.MeshStandardMaterial({ map: ltex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, color: 0xffffff }), 0.05, 'leaf');
  const sgeo = cardGeometry(1.6, 1.2, 4);
  const shrubs = new THREE.InstancedMesh(sgeo, lmat, spots.shrubs.length);
  spots.shrubs.forEach((g, i) => {
    q.setFromEuler(new THREE.Euler(0, g.r, 0)); s.set(g.s, g.s * 0.8, g.s);
    m.compose(p.set(g.x, g.y - 0.15, g.z), q, s);
    shrubs.setMatrixAt(i, m);
    shrubs.setColorAt(i, c.setHSL(0.16 + g.h * 0.06, 0.25, 0.42 + g.h * 0.12));
  });
  shrubs.castShadow = true; shrubs.receiveShadow = true;
  group.add(shrubs);
  // trees: 3 variants, trunks instanced + canopy card clusters
  const variants = [11, 23, 37].map((sd) => treeGeometry(sd));
  const barkMat = M.bark;
  const canopyMat = windPatch(new THREE.MeshStandardMaterial({ map: ltex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, color: 0xffffff }), 0.03, 'canopy');
  const canopyCard = new THREE.PlaneGeometry(2.32,2.1);
  variants.forEach((v, vi) => {
    const list = spots.trees.filter((t) => t.v === vi);
    if (!list.length) return;
    // trunk
    const tg = mergeTree(v.parts,true,false);
    const col = new Float32Array(tg.attributes.position.count * 3).fill(0.42);
    for(let i=0;i<col.length;i+=3){
      const y=tg.attributes.position.getY(i/3);
      const light=.29+.627*smooth(-.12,1.18,y)-.249*smooth(2.8,5.6,y);
      col[i]=light;col[i+1]=light*.743;col[i+2]=light*.537;
    }
    tg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const trunks = new THREE.InstancedMesh(tg, barkMat, list.length);
    const bark=instanceCover([trunks],'trunk');
    // canopy: several flat cards per tip
    const cg = [];
    for (const tip of v.tips) for (let k = 0; k < 3; k++) {
      const g = canopyCard.clone(); g.rotateX(-.38-k*.58); g.rotateY(k * 1.1 + tip.x);
      g.scale(1 + k * 0.2, 1, 1 + k * 0.2);
      g.translate(tip.x + (k - 1) * 0.4, tip.y + 0.15 * k - 0.2, tip.z + (k - 1) * 0.3);
      cg.push(g);
    }
    // big flat crown on top
    const crown = mergeTree(cg, true), shape=species(crown,opacity);
    const canopy = new THREE.InstancedMesh(crown, canopyMat, list.length);
    list.forEach((t, i) => {
      q.setFromEuler(new THREE.Euler(0, t.r, 0)); s.setScalar(t.s);
      m.compose(p.set(t.x, t.y, t.z), q, s);
      trunks.setMatrixAt(i, m); canopy.setMatrixAt(i, m);
      trunks.setColorAt(i,c.setRGB(.93+.192*t.h,.857+.23*t.h,.803+.28*t.h));
      t.frame.tree={i,trunks,canopy,base:m.clone(),point:p.clone(),crown:shape};
      locate(t.frame.tree,m);
      t.frame.boxes[0].noShot=true;
      const wood=t.frame.tree.wood=bark(t.frame);
      wood.scale=t.s;
      wood.pose.copy(m);poseSheet(wood);
      canopy.setColorAt(i, c.setHSL(t.x<-70&&t.z<0&&t.h>.42?.041+t.h*.033:.15+t.h*.12,t.x<-70?.72:.43,.45+t.h*.17));
    });
    trunks.castShadow = trunks.receiveShadow = true;
    canopy.castShadow = true; canopy.receiveShadow = true;
    group.add(trunks, canopy);
    // Same transforms, including broken trees. Allow wind and the
    // largest authored scale (1.57) at the edge of the shadow map.
    E.visibility.register([trunks,canopy],1.68);
  });
  group.userData.windMats = [gmat, lmat, canopyMat];
  return group;
}

// Camera-wrapping GPU volume of wind-drifting desert dust motes (inspired by andrewtdiz/anime-meadow)
export function buildDustMotes(count = 260) {
  const g = new THREE.InstancedBufferGeometry();
  const base = new THREE.PlaneGeometry(1, 1);
  g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
  const spot = new Float32Array(count * 4), R = makeRng(771);
  for (let i = 0; i < count; i++) { spot[i * 4] = R(); spot[i * 4 + 1] = R(); spot[i * 4 + 2] = R(); spot[i * 4 + 3] = R(); }
  g.setAttribute('aSpot', new THREE.InstancedBufferAttribute(spot, 4));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `attribute vec4 aSpot; uniform float uTime; varying vec2 vUv; varying float vA;
      void main(){
        vUv = uv; float s = aSpot.w * 6.2832, t = uTime;
        vec3 span = vec3(28., 9., 28.);
        vec3 p = aSpot.xyz * span + vec3(1.1, .06 * sin(t * .7 + s), .45) * t * (.4 + .6 * fract(aSpot.w * 7.3));
        p += vec3(sin(t * .9 + s), cos(t * .6 + s), cos(t * .8 + s)) * .35;
        vec3 rel = fract((p - cameraPosition) / span + .5) - .5;
        vec3 wp = cameraPosition + rel * span;
        float edge = 1. - smoothstep(.35, .5, max(max(abs(rel.x), abs(rel.y)), abs(rel.z)));
        float sz = (.022 + .032 * fract(aSpot.w * 13.7)) * edge;
        vA = edge * (.22 + .32 * (0.5 + 0.5 * sin(t * 2.1 + s)));
        vec4 mv = viewMatrix * vec4(wp, 1.); mv.xy += position.xy * sz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec2 vUv; varying float vA;
      void main(){ float r = length(vUv * 2. - 1.); float a = exp(-r * r * 5.) * (1. - smoothstep(.8, 1., r)) * vA;
        gl_FragColor = vec4(vec3(1.0, .86, .66) * a * 2.2, a); }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false; mesh.userData.noMap = true;
  mesh.userData.wind = mat.uniforms;
  return mesh;
}
function mergeTree(geos, keepUv = false,leaves=keepUv) {
  const pos = [], nrm = [], uv = [], idx = [];
  let off = 0;
  for (const g0 of geos) {
    const g = g0.index ? g0 : g0;
    pos.push(...g.attributes.position.array);
    const n = g.attributes.normal.array;
    if (leaves) for (let i = 0; i < n.length; i += 3) { const v = new THREE.Vector3(n[i] * 0.4, Math.abs(n[i + 1]) + 1.0, n[i + 2] * 0.4).normalize(); nrm.push(v.x, v.y, v.z); }
    else nrm.push(...n);
    if (keepUv) uv.push(...g.attributes.uv.array);
    idx.push(...g.index.array.map((v) => v + off));
    off += g.attributes.position.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  if (keepUv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}
