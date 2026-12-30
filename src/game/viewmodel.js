// First-person viewmodel: AR-30 "疾隼", SG-08 "碎岩", frag grenade, heal cell and skinned gloved arms.
// Everything is procedural (GeoBuilder + canvas textures). Hands are skinned to a 17-bone rig and
// placed every frame by blending "sockets" (Object3Ds parented to weapon parts), forearms auto-aim at elbows.
import * as THREE from 'three';
import {Emitter} from './emitter.js';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { dressHands } from './gloves.js';
import { GeoBuilder } from '../world/geo.js';
import { TextureFactory } from '../render/textures.js';
import { triplanar } from '../render/materials.js';

// ---------------------------------------------------------------- math
const PI = Math.PI, HP = PI / 2, TAU = PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sat = (x) => clamp(x, 0, 1);
const ss = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const win = (x, a, b, c, d) => ss(a, b, x) * (1 - ss(c, d, x));
const crossed = (p0, p1, th) => p0 < th && p1 >= th;
const damp = (c, t, k, dt) => c + (t - c) * (1 - Math.exp(-k * dt));
const approach = (c, t, d) => (c < t ? Math.min(t, c + d) : Math.max(t, c - d));
const rnd = (a, b) => a + Math.random() * (b - a);
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

class Spring3 {
  constructor(k, c) { this.k = k; this.c = c; this.x = V3(); this.v = V3(); this.t = V3(); }
  step(dt) {
    const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n, { x, v, t, k, c } = this;
    for (let i = 0; i < n; i++) {
      v.x += ((t.x - x.x) * k - v.x * c) * h; v.y += ((t.y - x.y) * k - v.y * c) * h; v.z += ((t.z - x.z) * k - v.z * c) * h;
      x.addScaledVector(v, h);
    }
  }
  reset() { this.x.set(0, 0, 0); this.v.set(0, 0, 0); }
}

// ---------------------------------------------------------------- 2D profiles
function rrect(cx, cy, w, h, r, n = 3) {
  r = Math.max(1e-4, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4));
  const pts = [], x0 = cx - w / 2 + r, x1 = cx + w / 2 - r, y0 = cy - h / 2 + r, y1 = cy + h / 2 - r;
  const c = (x, y, a0) => { for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * HP; pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); } };
  c(x1, y0, -HP); c(x1, y1, 0); c(x0, y1, HP); c(x0, y0, PI);
  return pts;
}
function circle(cx, cy, r, n = 16) { const p = []; for (let i = 0; i < n; i++) { const a = (i / n) * TAU; p.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } return p; }
function band(ro, ri, a0, a1, n = 14) {
  const p = [];
  for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); p.push([Math.cos(a) * ro, Math.sin(a) * ro]); }
  for (let i = n; i >= 0; i--) { const a = lerp(a0, a1, i / n); p.push([Math.cos(a) * ri, Math.sin(a) * ri]); }
  return p;
}
const exCache = new Map();
function exGeo(pts, depth, bevel = 0.002, holes = null, crease = 0.75) {
  const key = JSON.stringify([pts, depth, bevel, holes, crease]);
  let g = exCache.get(key);
  if (!g) {
    const sh = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));
    if (holes) for (const h of holes) sh.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p[0], p[1]))));
    const b = Math.min(bevel, depth * 0.4);
    g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(depth - 2 * b, 1e-5), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 8 });
    g.translate(0, 0, -(depth - 2 * b) / 2);
    g.deleteAttribute('uv');
    g = toCreasedNormals(g, crease);
    exCache.set(key, g);
  }
  return g;
}
// gun-space helpers: f = forward (−Z), u = up (Y), x = right
const side = (B, pts, w, x, col, mat, o = {}) => B.geo(exGeo(pts, w, o.bevel ?? 0.0025, o.holes || null), x, 0, 0, col, mat, { ry: HP });
const xsec = (B, pts, len, f, col, mat, o = {}) => B.geo(exGeo(pts, len, o.bevel ?? 0.002, o.holes || null), o.x || 0, 0, -f, col, mat, {});
const plan = (B, pts, th, u, col, mat, o = {}) => B.geo(exGeo(pts, th, o.bevel ?? 0.0015, o.holes || null), 0, u, 0, col, mat, { rx: -HP });
const bx = (B, w, h, len, x, u, f, col, mat, bev = 0, o = {}) => B.box(w, h, len, x, u, -f, col, mat, bev ? { bevel: bev, ...o } : { ...o });
const cz = (B, rF, rR, len, x, u, f, col, mat, seg = 20) => B.cyl(rR, rF, len, x, u, -f, col, mat, { rx: HP, seg });
const cx = (B, r, len, x, u, f, col, mat, seg = 14) => B.cyl(r, r, len, x, u, -f, col, mat, { rz: HP, seg });

// hand orientation from intuitive axes: f = finger direction, p = palm normal (towards the gripped object)
function basisQ(f, p, q = new THREE.Quaternion()) {
  const Z = V3(-f[0], -f[1], -f[2]).normalize();
  const Y = V3(-p[0], -p[1], -p[2]); Y.addScaledVector(Z, -Y.dot(Z)).normalize();
  const X = V3().crossVectors(Y, Z);
  return q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
}
// socket = wrist transform such that the point `grab` (hand space) lands on `c` (parent space)
function sock(parent, c, e, grab, pose) {
  const o = new THREE.Object3D();
  if (e.f) basisQ(e.f, e.p, o.quaternion);
  else o.quaternion.setFromEuler(new THREE.Euler(e[0], e[1], e[2], 'YXZ'));
  const g = V3(grab[0], grab[1], grab[2]).applyQuaternion(o.quaternion);
  o.position.set(c[0] - g.x, c[1] - g.y, c[2] - g.z);
  o.userData.pose = pose;
  parent.add(o);
  return o;
}

const COL = {
  steel: 0x383c42, steelD: 0x222529, steelL: 0x626872, bright: 0x969ca6, black: 0x121416, poly: 0x202226, polyL: 0x2e3136,
  tan: 0x8d7654, orange: 0x9c4620, warm: 0x7c5a38, white: 0xffffff, glove: 0x2f3236, gloveD: 0x1e2023, sleeve: 0x46443e, plate: 0x282c32,
};

// hand poses: [index×3, middle×3, ring×3, pinky×3, spread, thumb yaw, pitch, roll, curl1, curl2]
const POSE = {
  grip: [0.42, 1.0, 0.5, 1.15, 1.4, 0.8, 1.2, 1.4, 0.8, 1.25, 1.35, 0.75, 0.04, 0.5, 0.55, 0.9, 0.35, 0.25],
  signal:[.154,.173,.107,.22,.213,.183,1.08,1.31,.84,1.24,1.4,.97,.107,.78,.432,.798,.281,.29],
  jog: [1.22,1.4,.82,1.28,1.44,.91,1.36,1.5,.98,1.41,1.38,.99,.024,.21,.87,1.22,.89,.51],
  guard: [.557,.802,.546,.625,1.089,.415,.654,1.01,.455,.661,.659,.525,.057,1.225,.773,1.456,.145,.719],
  open: [0.12, 0.12, 0.08, 0.1, 0.12, 0.08, 0.12, 0.14, 0.1, 0.18, 0.16, 0.1, 0.12, 0.85, 0.15, 0.4, 0.1, 0.05],
  fist: [1.5, 1.65, 1.1, 1.55, 1.7, 1.1, 1.55, 1.7, 1.1, 1.5, 1.65, 1.0, 0.0, 0.35, 0.9, 1.3, 0.7, 0.45],
  mag: [0.65, 0.75, 0.45, 0.75, 0.8, 0.5, 0.8, 0.85, 0.5, 0.85, 0.85, 0.5, 0.05, 0.55, 0.45, 0.8, 0.25, 0.2],
  pinch: [0.7, 0.85, 0.45, 1.25, 1.4, 0.9, 1.35, 1.45, 0.9, 1.4, 1.4, 0.85, 0.02, 0.6, 0.6, 1.0, 0.35, 0.3],
  frag: [.69,1.13,.87,.52,1.13,.87,.65,1.16,.98,.92,1.18,1.02,.065,.78,.88,1.4,.62,.57],
  hold: [0.8, 0.9, 0.6, 0.85, 0.95, 0.6, 0.9, 0.95, 0.6, 0.95, 0.9, 0.55, 0.1, 0.5, 0.6, 0.9, 0.3, 0.25],
  catch: [.174,.2,.157,.334,.432,.246,.492,.618,.317,.725,.854,.5,.083,.86,.289,.72,.268,.196],
  relax: [0.35, 0.45, 0.3, 0.4, 0.5, 0.35, 0.45, 0.55, 0.35, 0.5, 0.55, 0.35, 0.08, 0.7, 0.25, 0.5, 0.15, 0.1],
};
for (const k in POSE) POSE[k] = Float32Array.from(POSE[k]);

// ---------------------------------------------------------------- canvas art
function wear(g, w, h, n = 50) {
  g.save(); g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < n; i++) { g.globalAlpha = Math.random() * 0.7; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, Math.random() * 1.8 + 0.3, 0, TAU); g.fill(); }
  g.restore();
}
function label(lines, opt = {}) {
  return (g, w, h) => {
    g.fillStyle = opt.color || 'rgba(222,216,204,0.92)';
    g.textBaseline = 'middle'; g.textAlign = opt.align || 'left';
    for (const [txt, font, x, y] of lines) { g.font = font; g.fillText(txt, x * w, y * h); }
    wear(g, w, h, opt.wear ?? 60);
  };
}
function hazard(col = '#ffb25c') {
  return (g, w, h) => {
    g.fillStyle = col; g.fillRect(0, 0, w, h);
    g.fillStyle = '#16171a';
    for (let x = -h; x < w + h; x += h * 0.9) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + h * 0.45, h); g.lineTo(x + h * 0.45 + h, 0); g.lineTo(x + h, 0); g.fill(); }
    wear(g, w, h, 90);
  };
}
class Decals {
  constructor(W = 1024, H = 512) { this.c = document.createElement('canvas'); this.c.width = W; this.c.height = H; this.g = this.c.getContext('2d'); this.geos = []; this.x = 2; this.y = 2; this.row = 0; }
  add(pw, ph, draw, qw, qh, pos, rot) {
    if (this.x + pw > this.c.width) { this.x = 2; this.y += this.row + 4; this.row = 0; }
    const x = this.x, y = this.y; this.x += pw + 4; this.row = Math.max(this.row, ph);
    const g = this.g; g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, pw, ph); g.clip(); draw(g, pw, ph); g.restore();
    const geo = new THREE.PlaneGeometry(qw, qh), uv = geo.attributes.uv, W = this.c.width, H = this.c.height;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * pw) / W, 1 - (y + (1 - uv.getY(i)) * ph) / H);
    geo.applyMatrix4(new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], 'YXZ')), V3(1, 1, 1)));
    this.geos.push(geo);
    return this;
  }
  build() {
    const tex = new THREE.CanvasTexture(this.c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.62, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const m = new THREE.Mesh(mergeGeometries(this.geos), mat); m.renderOrder = 2; m.receiveShadow = true;
    return m;
  }
}
const LEFT = [0, -HP, 0], RIGHT = [0, HP, 0];
const RGRIP = { f: [-0.4, -0.18, -1], p: [-1, 0, -0.3] };
const LGUARD = { f:[.957,-.158,-.243], p:[.165,.986,.008] };

export class ViewModel {
  constructor(E) {
    this.E = E;
    const M = E.M, std = (o) => new THREE.MeshStandardMaterial(o);
    this.mat = {
      gun: triplanar(std({ color: 0xffffff, roughness: .73, metalness: .74, vertexColors: true }), M.sets.gunmetal, { scale: 8, normalScale: .46, extra:`
        float edge=1.-max(max(abs(tn.x),abs(tn.y)),abs(tn.z));
        float polish=smoothstep(.018,.22,edge)*.32+smoothstep(.47,.91,triOrm.b)*.5;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.32,.36,.39),polish);
        triOrm.g*=1.-.42*polish;
      ` }),
      paint: M.gunPaint, glove: M.glove, fabric: M.fabric, rubber: M.rubber,
      poly: triplanar(std({ color: 0xffffff, roughness: 1, metalness: 0, vertexColors: true }), M.sets.gunmetal, { scale: 7, normalScale: 0.6, metalMix: 0, roughMul: 1.15 }),
      accent: triplanar(std({ color: 0xff762c, roughness: 1, metalness: 0.1, vertexColors: true }), M.sets.paint, { scale: 6, normalScale: 0.35 }),
      accentGlow: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      brass: std({ color: 0xd4a24e, metalness: 1, roughness: 0.28 }),
      copper: std({ color: 0xb8653a, metalness: 1, roughness: 0.32 }),
      hull: std({ color: 0xa82c1a, metalness: 0, roughness: 0.42 }),
      lens: new THREE.MeshPhysicalMaterial({ color: 0x9fdcec, metalness: 0, roughness: 0.03, transparent: true, opacity: 0.14, depthWrite: false, envMapIntensity: 2.2, clearcoat: 1 }),
      warmGlow: M.glow(0xffb25c, 4),
      warmHot: M.glow(0xffc070, 9),
      redGlow: M.glow(0xff3a22, 6),
    };
    this.root = new THREE.Group(); this.root.name = 'viewmodel';
    E.vmScene.add(this.root);
    this.rig = new THREE.Group(); this.rig.rotation.order = 'YXZ'; this.root.add(this.rig);

    this.reticleTex = TextureFactory.canvas(256, 256, (g, w) => {
      const c = w / 2;
      // A low-luminance backing keeps the glass readable against bright terrain.
      for(const border of [true,false]){
        g.strokeStyle=g.fillStyle=border?'rgba(15,10,13,.61)':'#ff551b';
        const w=g.lineWidth=border?9.4:4.9;
        for(let j=0;j<4;j++){
          g.beginPath();g.arc(c,c,77,j*HP+.24,(j+1)*HP-.24);g.stroke();
          g.save();g.translate(c,c);g.rotate(j*HP);g.fillRect(-w/2,-111,w,34);g.restore();
        }
        g.beginPath();g.arc(c,c,border?5.64:3.79,0,TAU);g.fill();
      }
    });
    this.reticleMat = new THREE.MeshBasicMaterial({ map: this.reticleTex, color: new THREE.Color(2.52, 2.57, 2.44), transparent: true, blending: THREE.NormalBlending, depthWrite: false, toneMapped: false, fog: false });

    this.guns = [this.buildAR(), this.buildSG()];
    for (const g of this.guns) { g.root.visible = false; this.rig.add(g.root); }
    this.gren = this.buildGrenade(); this.root.add(this.gren.root);
    this.heal = this.buildHeal(); this.root.add(this.heal.root);
    // Keep the point light count constant across gun, heal and grenade poses.
    this.root.add(this.heal.light);
    this.hands = [this.buildHand(1), this.buildHand(-1)];
    for (const h of this.hands) this.root.add(h.grp);
    // free sockets in camera space
    this.fist = sock(this.root, [-0.05, -0.1, -0.42], [0, 0, 0], [0, 0, 0], POSE.fist);
    this.projector=new Emitter(this.root);
    this.closedFist=POSE.fist;this.carryGrip=POSE.mag;
    this.trolley=this.buildBrake();
    this.root.add(this.trolley);
    this.castL=sock(this.root,[-.161,-.12,-.38],[0,0,0],[0,0,0],POSE.relax);
    this.lowL = sock(this.root, [-0.22, -0.55, -0.25], { f: [0.2, 0.3, -1], p: [0.5, -0.8, 0] }, [0, 0, 0], POSE.relax);
    this.lowR = sock(this.root, [0.25, -0.55, -0.25], { f: [-0.2, 0.3, -1], p: [-0.5, -0.8, 0] }, [0, 0, 0], POSE.relax);
    this.running=[1,-1].map(sd=>sock(this.root,[sd*.2,-.18,-.32],
      {f:[-sd*.36,.55,-.81],p:[-sd,-.4,.15]},[0,0,0],POSE.jog));
    this.aimL = sock(this.root, [-0.12, -0.07, -0.42], { f: [0.15, 0.25, -1], p: [0.35, -0.9, -0.2] }, [0, 0, 0], POSE.open);

    this.buildFX();
    this.setupLights();
    this.setLegend(0);

    // state
    this.cur = -1; this.time = 0; this.ev = [];
    this.st = { spr: 0, slide: 0, crouch: 0, move: 0, air: 0, gm: 0, hol: 0, lvx: 0, lvy: 0, prevCrouch: false, prevGround: true, prevLand: 0 };
    this.sway = new Spring3(110, 13);
    this.bounce = new Spring3(150, 11);
    this.recP = new Spring3(420, 30);
    this.recR = new Spring3(380, 26);
    this.prev = { reload: -1, heal: -1, inspect: -1, punch: -1, throwT: -1 };
    this.rl = null; this.leverT = 9; this.flashT = 9; this.trigT = 9;
    this._P = V3(); this._R = V3(); this._v = V3(); this._v2 = V3(); this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion(); this._m = new THREE.Matrix4();
    this._lookQ = new THREE.Quaternion(); this._e = new THREE.Euler();
    this._pose = new Float32Array(18);
    this.fov = 54;
    this.setGun(0);
  }

  // -------------------------------------------------------------- materials / lights
  setLegend(i) {
    const c = [0xff762c, 0x55def2, 0x8ef6bb][((i | 0) % 3 + 3) % 3];
    this.legend = i;
    this.mat.accent.color.setHex(c);
    this.mat.accentGlow.color.setHex(c).multiplyScalar(3.5);
  }
  setupLights() {
    const L = this.E.vmSun;
    if (L) {
      L.castShadow = true;
      L.shadow.mapSize.set(2048, 2048);
      Object.assign(L.shadow.camera, { left: -0.7, right: 0.7, top: 0.7, bottom: -0.7, near: 8.6, far: 11.4 });
      L.shadow.camera.updateProjectionMatrix();
      L.shadow.bias = -0.0003; L.shadow.normalBias = 0.0012; L.shadow.radius = 2;
    }
    // soft camera-side fill so the faces turned towards the player read in back-lit situations
    const fill = new THREE.DirectionalLight(0xffe7c5,1.17);this.fill=fill;
    fill.position.set(-1.2,.45,.53); this.root.add(fill);
    const rim = new THREE.DirectionalLight(0xc7efff,1.29);
    rim.position.set(.2,.53,-.83); this.root.add(rim);
  }

  // -------------------------------------------------------------- AR-30 "疾隼"
  buildBrake(){
    // Spring-loaded rollers and the insulated grip of a removable ascender.
    const m=this.mat,B=new GeoBuilder(this.E.M),iron=0x232931,gold=0xd78722;
    B.box(.114,.173,.102,0,0,0,iron,m.gun,{bevel:.014});
    B.box(.093,.129,.034,0,-.005,.052,0x515b65,m.paint,{bevel:.006});
    for(const s of [-1,1]){
      B.box(.138,.037,.116,0,s*.071,0,gold,m.paint,{bevel:.006});
      B.box(.116,.009,.041,-.104,.064*s,.019,iron,m.gun,{bevel:.003});
      B.box(.045,.038,.056,-.142,s*.067,.021,gold,m.paint,{bevel:.007});
      B.cyl(.059,.059,.018,0,s*.085,0,iron,m.gun,{seg:18});
      cz(B,.011,.011,.009,.027,.038*s,-.073,0x1f242b,m.gun,8);
      cz(B,.006,.006,.01,.027,.038*s,-.074,0x8d9695,m.gun,6);
      for(let i=0;i<4;i++)B.box(.012,.019,.006,-.045+i*.028,.071*s,.058,iron,m.poly,{rz:.41});
    }
    B.cyl(.019,.019,.123,-.144,0,.021,0x181b1e,m.rubber,{seg:14});
    for(let i=-4;i<=4;i++)B.cyl(.021,.021,.003,-.144,i*.012,.021,0x353535,m.poly,{seg:14});
    for(let j=0;j<4;j++)B.box(.026,.005,.004,-.016,-.03+.014*j,.069,0,m.warmHot);
    B.box(.045,.027,.005,-.016,.034,.07,0x21282b,m.gun);
    for(let i=0;i<5;i++)B.box(.0027,.018,.004,-.03+i*.007,.034,.072,0x8b9299,m.gun);
    for(const i of [-1,1]){
      cz(B,.005,.005,.008,-.042,.042*i,-.073,0x161819,m.rubber,9);
      B.box(.007,.033,.008,.039,.006*i,.069,0xcb8e47,m.gun);
      B.box(.056,.004,.012,-.005,.048*i,.073,0x27292b,m.gun);
    }
    const root=B.build({name:'brake'});
    root.visible=false;root.scale.setScalar(.675);
    root.left=sock(root,[-.144,0,.02],{f:[.324,-.1,-1],p:[.988,.096,.29]},[0,-.034,-.083],POSE.jog);
    root.hold=V3();
    return root;
  }

  buildAR() {
    const m = this.mat, C = COL, B = new GeoBuilder(this.E.M);
    const G = { id: 0, root: new THREE.Group() };
    // --- upper receiver
    side(B, [[-0.118, 0.017], [0.128, 0.017], [0.128, 0.066], [0.12, 0.071], [-0.106, 0.071], [-0.118, 0.063]], 0.05, 0, C.steel, m.gun, { bevel: 0.003 });
    side(B, [[-0.1, 0.019], [0.112, 0.019], [0.112, 0.029], [0.088, 0.034], [-0.08, 0.034], [-0.1, 0.03]], 0.0535, 0, C.steelD, m.gun, { bevel: 0.0012 });
    side(B, [[0.02, 0.04], [0.11, 0.04], [0.11, 0.062], [0.035, 0.062]], 0.0515, 0, C.steelD, m.gun, { bevel: 0.0008 }); // machined pocket panel
    bx(B, 0.044, 0.04, 0.006, 0, 0.044, -0.119, C.steelD, m.gun, 0.002);
    // --- lower receiver + magwell
    side(B, [[-0.112, 0.0195], [0.11, 0.0195], [0.11, 0.008], [0.097, 0.0], [0.093, -0.046], [0.025, -0.046], [0.023, -0.012], [-0.03, -0.013], [-0.052, -0.006], [-0.1, 0.0], [-0.112, 0.008]], 0.046, 0, C.steelD, m.gun, { bevel: 0.0028 });
    bx(B, 0.05, 0.011, 0.074, 0, -0.042, 0.059, C.steelD, m.gun, 0.003);
    for (let i = 0; i < 4; i++) bx(B, 0.047, 0.0028, 0.004, 0, -0.014 - i * 0.008, 0.096, C.black, m.poly, 0.001);
    // --- pistol grip
    const grip = [[0.004, -0.006], [-0.004, -0.03], [0.0, -0.042], [-0.01, -0.056], [-0.006, -0.068], [-0.017, -0.083], [-0.013, -0.095], [-0.024, -0.11], [-0.03, -0.122], [-0.072, -0.124], [-0.074, -0.114], [-0.062, -0.07], [-0.053, -0.03], [-0.05, -0.006]];
    side(B, grip, 0.031, 0, C.poly, m.poly, { bevel: 0.0065 });
    side(B, [[-0.012, -0.036], [-0.022, -0.1], [-0.058, -0.104], [-0.05, -0.036]], 0.0335, 0, C.polyL, m.poly, { bevel: 0.0015 });
    side(B, [[-0.045, 0.008], [-0.076, 0.006], [-0.085, 0.0], [-0.074, -0.01], [-0.05, -0.008]], 0.03, 0, C.poly, m.poly, { bevel: 0.004 });
    // trigger guard
    bx(B, 0.011, 0.0045, 0.042, 0, -0.04, 0.006, C.poly, m.poly, 0.0018);
    bx(B, 0.011, 0.032, 0.0055, 0, -0.027, 0.026, C.poly, m.poly, 0.0018);
    // pins, selector, catches
    cx(B, 0.0038, 0.05, 0, 0.011, -0.095, C.steelL, m.gun); cx(B, 0.0038, 0.05, 0, 0.011, 0.103, C.steelL, m.gun);
    cx(B, 0.0068, 0.0495, 0, 0.004, -0.032, C.steelD, m.gun, 16);
    bx(B, 0.004, 0.0065, 0.022, -0.0265, 0.003, -0.039, C.orange, m.paint, 0.0016, { rx: 0.35 });
    bx(B, 0.003, 0.014, 0.009, -0.0245, -0.004, 0.018, C.steelL, m.gun, 0.001);
    cx(B, 0.0052, 0.004, 0.0245, 0.004, 0.03, C.orange, m.paint);
    // ejection port (right) + deflector
    bx(B, 0.0024, 0.019, 0.056, 0.0252, 0.046, 0.03, C.black, m.poly);
    bx(B, 0.002, 0.012, 0.046, 0.0262, 0.047, 0.03, C.bright, m.gun, 0.001);
    cz(B, 0.0018, 0.0018, 0.062, 0.0262, 0.034, 0.03, C.steelD, m.gun, 8);
    bx(B, 0.007, 0.016, 0.014, 0.0285, 0.054, -0.004, C.steel, m.gun, 0.003);
    // charging slot (left)
    bx(B, 0.0016, 0.0055, 0.2, -0.0252, 0.052, 0.01, C.black, m.poly);
    // --- top rail
    bx(B, 0.0215, 0.0075, 0.478, 0, 0.0745, 0.1265, C.steel, m.gun, 0.0015);
    for (let f = -0.106; f < 0.362; f += 0.0095) bx(B, 0.0245, 0.0045, 0.0052, 0, 0.0805, f, C.steel, m.gun, 0.0012);
    bx(B, 0.016, 0.008, 0.022, 0, 0.0855, 0.344, C.steelD, m.gun, 0.002); // folded BUIS
    // --- handguard (slotted, octagonal)
    bx(B, 0.047, 0.05, 0.238, 0, 0.043, 0.249, C.black, m.poly);
    const slots = [0.17, 0.225, 0.28];
    const sideHoles = [...slots.map((f) => rrect(f, 0.043, 0.032, 0.0078, 0.0038)), ...[0.328, 0.352].flatMap((f) => [circle(f, 0.053, 0.0034, 10), circle(f, 0.033, 0.0034, 10)])];
    for (const sx of [-1, 1]) side(B, rrect(0.249, 0.043, 0.238, 0.048, 0.004), 0.005, sx * 0.0265, C.tan, m.paint, { bevel: 0.0012, holes: sideHoles });
    plan(B, rrect(0, 0.249, 0.044, 0.238, 0.004), 0.005, 0.0155, C.tan, m.paint, { bevel: 0.0012, holes: slots.map((f) => rrect(0, f, 0.0078, 0.032, 0.0038)) });
    bx(B, 0.044, 0.006, 0.238, 0, 0.0685, 0.249, C.steel, m.gun, 0.0015);
    for (const sx of [-1, 1]) {
      bx(B, 0.011, 0.011, 0.238, sx * 0.0232, 0.0178, 0.249, C.tan, m.paint, 0.002, { rz: PI / 4 });
      bx(B, 0.011, 0.011, 0.238, sx * 0.0232, 0.0682, 0.249, C.steel, m.gun, 0.002, { rz: PI / 4 });
    }
    xsec(B, rrect(0, 0.043, 0.058, 0.058, 0.009), 0.008, 0.372, C.steelD, m.gun, { holes: [circle(0, 0.045, 0.0115, 16)], bevel: 0.0015 });
    xsec(B, rrect(0, 0.043, 0.06, 0.06, 0.01), 0.006, 0.128, C.steelD, m.gun, { bevel: 0.0015 });
    bx(B, 0.014, 0.01, 0.024, 0, 0.0095, 0.335, C.orange, m.paint, 0.003); // hand stop
    cx(B, 0.0068, 0.004, -0.03, 0.03, 0.34, C.steelL, m.gun, 12); // QD cup
    // --- barrel + muzzle brake
    cz(B, 0.0095, 0.0095, 0.1, 0, 0.045, 0.42, C.steelD, m.gun);
    cz(B, 0.0118, 0.0118, 0.096, 0, 0.045, 0.507, C.black, m.poly);
    for (const f of [0.467, 0.496, 0.525]) cz(B, 0.0165, 0.0165, 0.012, 0, 0.045, f, C.steel, m.gun, 20);
    cz(B, 0.0152, 0.0163, 0.01, 0, 0.045, 0.55, C.steel, m.gun, 20);
    for (const s of [-1, 1]) bx(B, 0.0075, 0.0042, 0.088, 0, 0.045 + s * 0.0145, 0.509, C.steel, m.gun, 0.0012);
    cz(B, 0.0168, 0.0168, 0.003, 0, 0.045, 0.459, C.orange, m.paint, 20);
    // --- stock
    cz(B, 0.0145, 0.0145, 0.17, 0, 0.045, -0.2, C.steel, m.gun);
    cz(B, 0.018, 0.018, 0.008, 0, 0.045, -0.123, C.steelD, m.gun, 12);
    side(B, [[-0.162, 0.074], [-0.29, 0.081], [-0.305, 0.075], [-0.305, -0.058], [-0.295, -0.067], [-0.262, -0.065], [-0.178, 0.008], [-0.162, 0.032]], 0.034, 0, C.tan, m.paint,
      { bevel: 0.004, holes: [[[-0.205, 0.036], [-0.283, 0.038], [-0.283, -0.04], [-0.27, -0.043]]] });
    bx(B, 0.037, 0.142, 0.016, 0, 0.007, -0.313, C.black, m.rubber, 0.005);
    bx(B, 0.03, 0.006, 0.105, 0, 0.0815, -0.235, C.poly, m.poly, 0.0025);
    bx(B, 0.008, 0.006, 0.03, 0, 0.022, -0.17, C.steelD, m.gun, 0.002);
    B.torus(0.0075, 0.0017, -0.019, -0.045, 0.285, C.steelL, m.gun, { ry: HP });
    // machined lightening ribs on left receiver + forward assist + side tactical PEQ-15 laser module
    for (let i = 0; i < 4; i++) bx(B, 0.0025, 0.004, 0.042, -0.0258, 0.034 + i * 0.007, -0.055, C.steelL, m.gun, 0.0008);
    bx(B, 0.006, 0.014, 0.018, -0.0268, 0.025, -0.005, C.steel, m.gun, 0.0018);
    bx(B, 0.016, 0.017, 0.068, 0.032, 0.046, 0.275, C.tan, m.paint, 0.0025);
    cz(B, 0.0045, 0.0045, 0.01, 0.035, 0.046, 0.312, C.black, m.poly, 10);
    B.sphere(0.0022, 0.035, 0.046, -0.316, 0xff3020, 'glow:ff3020:4', { seg: 8 });
    // --- HCOG-Classic sleek open-window holographic sight
    bx(B, 0.034, 0.011, 0.102, 0, 0.085, 0.02, C.steelD, m.gun, 0.002);
    cx(B, 0.0062, 0.008, 0.021, 0.085, -0.002, C.steelL, m.gun, 16);
    bx(B, 0.004, 0.006, 0.018, 0.026, 0.085, 0.014, C.steelD, m.gun, 0.0015);
    bx(B, 0.035, 0.017, 0.044, 0, 0.087, -0.0125, C.poly, m.poly, 0.003);
    bx(B, 0.039, 0.0045, 0.042, 0, 0.093, 0.041, C.steelD, m.gun, 0.0015);
    xsec(B, rrect(0, 0.112, 0.043, 0.036, 0.006), 0.038, 0.041, C.steelD, m.gun, { holes: [rrect(0, 0.112, 0.0365, 0.0295, 0.0035)], bevel: 0.0016 });
    bx(B, 0.028, 0.003, 0.034, 0, 0.131, 0.041, C.steelL, m.gun, 0.0012);
    for (const f of [0.028, 0.042]) cx(B, 0.0032, 0.004, -0.0228, 0.106, f, C.black, m.rubber, 10);
    bx(B, 0.03, 0.0035, 0.004, 0, 0.0955, -0.0352, C.black, m.poly); // counter visor
    // Protective sight cage, knurled windage wheel and heat spreader.
    for(const d of [-1,1]){
      bx(B,.0048,.028,.04,d*.022,.111,.042,0xb7bdbd,m.paint,.0014);
      bx(B,.006,.016,.039,d*.021,.121,.042,0xffffff,m.accent,.0015,{rz:d*.27});
      bx(B,.005,.008,.032,d*.023,.1,.044,C.steel,m.gun,.001);
      for(const y of [.103,.121]){
        cz(B,.0017,.0017,.004,d*.021,y,.021,C.black,m.gun,8);
        cz(B,.001,.001,.004,d*.021,y,.0206,C.steelL,m.gun,6);
      }
      bx(B,.006,.015,.044,d*.018,.086,-.013,C.steelL,m.gun,.0015);
      bx(B,.004,.003,.004,d*.018,.087,-.036,0xffffff,m.accentGlow);
    }
    cx(B,.0076,.007,-.025,.113,.045,C.black,m.gun,16);
    cx(B,.006,.008,-.025,.113,.045,0xceb084,m.paint,12);
    cx(B,.004,.009,-.025,.113,.045,C.steelD,m.gun,12);
    bx(B,.031,.002,.015,0,.132,.041,0xffffff,m.accent,.0008);
    bx(B,.003,.014,.112,-.026,.044,-.035,0xe4ded3,m.paint,.001);
    for(let j=0;j<6;j++) bx(B,.004,.013,.005,-.027,.044,-.079+j*.009,C.steelD,m.gun,.0008,{rx:.28});
    bx(B,.002,.019,.049,-.028,.047,.057,0xffffff,m.accent,.0008);
    for(let j=0;j<3;j++) bx(B,.002,.018,.004,-.029,.047,.046+j*.01,C.steelD,m.gun,0,{rx:.31});
    for(const f of [.147,.197,.303,.35]){
      bx(B,.008,.009,.019,-.028,.066,f,0xffffff,m.accent,.001);
      cx(B,.0035,.006,-.03,.046,f,C.steelD,m.gun,8);
    }
    G.root.add(B.build({ name: 'ar' }));

    // glass / reticle / ammo counter
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.0325, 0.0265), m.lens); glass.position.set(0, 0.112, -0.066); glass.renderOrder = 3;
    const ret = new THREE.Mesh(new THREE.PlaneGeometry(0.0175, 0.0175), this.reticleMat); ret.position.set(0, 0.112, -0.0645); ret.renderOrder = 4;
    G.root.add(glass, ret);
    G.reticle=ret;
    G.sightInverse=new THREE.Matrix4();
    const cc = document.createElement('canvas'); cc.width = 128; cc.height = 64;
    const ctex = new THREE.CanvasTexture(cc); ctex.colorSpace = THREE.SRGBColorSpace; ctex.anisotropy = 4;
    const cmesh = new THREE.Mesh(new THREE.PlaneGeometry(0.0235, 0.0115), new THREE.MeshBasicMaterial({ map: ctex, color: new THREE.Color(1.18, 1.18, 1.18), toneMapped: false }));
    cmesh.position.set(0, 0.0875, 0.0356); G.root.add(cmesh);
    G.counter = { g: cc.getContext('2d'), tex: ctex, last: '' };

    // decals
    const D = new Decals(1024, 256);
    D.add(400, 128, label([['AR-30', 'bold 78px Arial, sans-serif', 0.02, 0.36], ['FALCON  疾隼  ·  5.56×45', 'bold 30px Arial, sans-serif', 0.025, 0.8]]), 0.05, 0.016, V3(-0.0234, -0.024, -0.059), LEFT);
    D.add(512, 40, label([['BPEX ARMS  ◆  SN BP30-047113  ◆  AUTO / SEMI', 'bold 26px Arial, sans-serif', 0.01, 0.55]]), 0.092, 0.0072, V3(-0.0254, 0.0625, -0.005), LEFT);
    D.add(300, 70, label([['BPEX-ARMORY', 'bold 40px Arial, sans-serif', 0.04, 0.35], ['⚠ CHECK CHAMBER', '22px Arial, sans-serif', 0.04, 0.8]]), 0.052, 0.012, V3(-0.0173, 0.058, 0.232), LEFT);
    D.add(200, 30, label([['FALCON OPTICS 1×', 'bold 22px Arial, sans-serif', 0.03, 0.55]]), 0.036, 0.0055, V3(-0.0212, 0.104, -0.048), LEFT);
    D.add(160, 32, hazard('#ff7a2e'), 0.03, 0.006, V3(-0.0172, -0.04, 0.29), LEFT);
    G.root.add(D.build());

    // magazine
    const mg = new THREE.Group(); mg.position.set(0, -0.012, -0.059); G.root.add(mg);
    const BM = new GeoBuilder(this.E.M);
    side(BM, [[-0.027, 0.004], [0.026, 0.004], [0.027, -0.04], [0.031, -0.08], [0.038, -0.118], [0.047, -0.15], [0.049, -0.158], [-0.01, -0.164], [-0.014, -0.155], [-0.018, -0.12], [-0.022, -0.08], [-0.025, -0.04]], 0.024, 0, C.poly, m.poly, { bevel: 0.0032 });
    for (const [u, f0, f1] of [[-0.062, -0.019, 0.027], [-0.092, -0.017, 0.031], [-0.122, -0.013, 0.036]]) bx(BM, 0.0258, 0.0035, f1 - f0, 0, u, (f0 + f1) / 2, C.polyL, m.poly, 0.0012);
    side(BM, [[-0.014, -0.156], [0.052, -0.15], [0.055, -0.162], [0.05, -0.172], [-0.012, -0.176], [-0.017, -0.168]], 0.03, 0, C.tan, m.paint, { bevel: 0.003 });
    for (const [x, u, f] of [[0.0045, 0.0085, 0.0], [-0.0045, 0.0045, -0.004]]) { cz(BM, 0.0045, 0.0045, 0.022, x, u, f, C.white, m.brass, 12); cz(BM, 0.0012, 0.0045, 0.012, x, u, f + 0.017, C.white, m.copper, 12); }
    for (let i = 0; i < 3; i++) cx(BM, 0.0022, 0.0242, 0, -0.035 - i * 0.025, -0.002 + i * 0.0035, C.black, m.poly, 8);
    mg.add(BM.build({ name: 'arMag' }));
    const DM = new Decals(256, 64);
    DM.add(200, 50, label([['5.56 · 30RD', 'bold 30px Arial, sans-serif', 0.04, 0.5]]), 0.034, 0.0085, V3(-0.0123, -0.055, -0.006), LEFT);
    mg.add(DM.build());
    G.mag = mg; G.magRest = mg.position.clone();

    // charging handle
    const ch = new THREE.Group(); ch.position.set(-0.026, 0.052, -0.098); G.root.add(ch);
    const BC = new GeoBuilder(this.E.M);
    bx(BC, 0.01, 0.0065, 0.012, -0.004, 0, 0, C.steelD, m.gun, 0.002);
    bx(BC, 0.007, 0.013, 0.016, -0.011, 0.001, -0.001, C.orange, m.paint, 0.0025);
    ch.add(BC.build({ name: 'arCH' }));
    G.ch = ch; G.chRest = ch.position.clone();

    // trigger
    const tg = new THREE.Group(); tg.position.set(0, -0.012, -0.013); G.root.add(tg);
    const BT = new GeoBuilder(this.E.M);
    side(BT, [[0.0, 0.0], [0.004, -0.008], [0.0045, -0.016], [0.001, -0.024], [-0.003, -0.026], [-0.0025, -0.02], [-0.001, -0.011], [-0.004, 0.0]], 0.0055, 0, C.steelL, m.gun, { bevel: 0.0012 });
    tg.add(BT.build()); G.trig = tg;

    // sockets
    G.muzzle = new THREE.Object3D(); G.muzzle.position.set(0, 0.045, -0.558); G.root.add(G.muzzle);
    G.eject = new THREE.Object3D(); G.eject.position.set(0.03, 0.047, -0.03); G.root.add(G.eject);
    G.rGrip = sock(G.root, [0, -0.064, 0.036], RGRIP, [0, -0.026, -0.066], POSE.grip);
    G.lGuard = sock(G.root, [0, 0.043, -0.217], LGUARD,[.0079,-.0453,-.0755], POSE.guard);
    G.lMag = sock(mg, [0, -0.075, -0.012], { f: [0, -0.25, -1], p: [1, 0, 0] }, [0, -0.022, -0.05], POSE.mag);
    G.lCharge = sock(G.root, [-0.034, 0.053, -0.097], { f: [0.05, 0.35, -1], p: [1, 0.15, 0] }, [0, -0.02, -0.074], POSE.pinch);
    G.lChargeRest = G.lCharge.position.clone();

    G.hip = { p: V3(0.14, -0.152, -0.36), r: V3(0.025, 0.06, 0.0) };
    G.adsP = V3(0, -0.112, -0.15);
    G.fovAds = 42;
    G.rec = { k: [420, 30, 380, 26] };
    return G;
  }

  // -------------------------------------------------------------- SG-08 "碎岩"
  buildSG() {
    const m = this.mat, C = COL, B = new GeoBuilder(this.E.M);
    const G = { id: 1, root: new THREE.Group() };
    // --- receiver
    side(B, [[-0.125, -0.026], [0.125, -0.026], [0.136, -0.012], [0.136, 0.068], [0.122, 0.078], [-0.085, 0.078], [-0.112, 0.071], [-0.125, 0.05]], 0.06, 0, C.steel, m.gun, { bevel: 0.004 });
    side(B, [[-0.07, 0.032], [0.062, 0.032], [0.09, 0.058], [0.09, 0.069], [-0.052, 0.069], [-0.07, 0.056]], 0.0635, 0, C.warm, m.paint, { bevel: 0.0015 });
    side(B, [[-0.112, -0.022], [0.122, -0.022], [0.122, 0.012], [-0.1, 0.012], [-0.112, 0.0]], 0.0625, 0, C.steelD, m.gun, { bevel: 0.0012 });
    for (const sx of [-1, 1]) bx(B, 0.0012, 0.0024, 0.13, sx * 0.0318, 0.0295, 0.0, C.white, m.warmGlow);
    for (const sx of [-1, 1]) for (const f of [-0.095, 0.105]) cx(B, 0.0035, 0.0645, 0, 0.055, f, C.steelL, m.gun, 10);
    // loading gate (left) + pip strip + tactical 4-shell side-saddle carrier
    bx(B, 0.002, 0.017, 0.052, -0.0305, -0.006, 0.07, C.black, m.poly);
    bx(B, 0.0015, 0.013, 0.044, -0.0312, -0.006, 0.072, C.steelD, m.gun, 0.0006);
    bx(B, 0.002, 0.008, 0.11, -0.031, 0.021, -0.045, C.black, m.poly);
    bx(B, 0.009, 0.028, 0.092, -0.035, 0.045, 0.032, C.poly, m.poly, 0.002);
    for (let i = 0; i < 4; i++) {
      const f = -0.004 + i * 0.023;
      B.cyl(0.0072, 0.0072, 0.034, -0.040, 0.046, -f, 0x8c2420, m.paint, { seg: 10 });
      B.cyl(0.0076, 0.0076, 0.010, -0.040, 0.064, -f, 0xc29e4a, m.gun, { seg: 10 });
    }
    // ejection port (right top)
    bx(B, 0.002, 0.016, 0.05, 0.0305, 0.05, 0.02, C.black, m.poly);
    // rear sight
    bx(B, 0.022, 0.004, 0.014, 0, 0.08, -0.07, C.steelD, m.gun, 0.001);
    for (const sx of [-1, 1]) {
      bx(B, 0.005, 0.012, 0.008, sx * 0.0058, 0.087, -0.07, C.steelD, m.gun, 0.001);
      bx(B, 0.002, 0.002, 0.0012, sx * 0.0058, 0.0905, -0.0745, C.white, m.warmGlow);
    }
    bx(B, 0.011, 0.004, 0.44, 0, 0.0795, 0.33, C.steelD, m.gun, 0.0012);
    // --- grip + lever housing
    const grip = [[0.004, -0.006], [-0.004, -0.03], [0.0, -0.042], [-0.01, -0.056], [-0.006, -0.068], [-0.017, -0.083], [-0.013, -0.095], [-0.024, -0.11], [-0.03, -0.122], [-0.072, -0.124], [-0.074, -0.114], [-0.062, -0.07], [-0.053, -0.03], [-0.05, -0.006]]
      .map(([f, u]) => [f * 1.1 - 0.05, u * 1.08 - 0.022]);
    side(B, grip, 0.035, 0, C.poly, m.poly, { bevel: 0.007 });
    side(B, [[-0.064, -0.06], [-0.074, -0.124], [-0.112, -0.128], [-0.104, -0.06]], 0.0375, 0, C.polyL, m.poly, { bevel: 0.0015 });
    // --- barrel shroud
    cz(B, 0.016, 0.016, 0.4, 0, 0.045, 0.33, C.steelD, m.gun, 24);
    cz(B, 0.012, 0.012, 0.38, 0, 0.012, 0.32, C.steel, m.gun, 18);
    const coils = [0.2, 0.29, 0.38];
    this.chokeMat = new THREE.MeshBasicMaterial({ color: 0xffaa44, toneMapped: false });
    for (const f of coils) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(0.0195, 0.0028, 8, 24), this.chokeMat);
      t.position.set(0, 0.045, -f); G.root.add(t);
    }
    for (let f = 0.165; f < 0.44; f += 0.018) if (!coils.some((c) => Math.abs(c - f) < 0.012)) cz(B, 0.0212, 0.0212, 0.0028, 0, 0.045, f, C.steel, m.gun, 20);
    const wnd = (f0, f1) => [[f0, 0.014], [f1 - 0.014, 0.014], [f1, 0.058], [f0 + 0.014, 0.058]];
    const sh = [wnd(0.16, 0.235), wnd(0.252, 0.327), wnd(0.344, 0.419), circle(0.455, 0.036, 0.0075, 12), circle(0.485, 0.036, 0.0055, 12)];
    for (const sx of [-1, 1]) side(B, rrect(0.3275, 0.036, 0.385, 0.072, 0.006), 0.006, sx * 0.03, C.steel, m.gun, { bevel: 0.0015, holes: sh });
    plan(B, rrect(0, 0.3275, 0.056, 0.385, 0.006), 0.005, 0.0715, C.steel, m.gun, { bevel: 0.0012, holes: Array.from({ length: 8 }, (_, i) => rrect(0, 0.165 + i * 0.037, 0.03, 0.013, 0.0055)) });
    bx(B, 0.056, 0.006, 0.385, 0, 0.001, 0.3275, C.steelD, m.gun, 0.002);
    for (const sx of [-1, 1]) {
      bx(B, 0.01, 0.01, 0.385, sx * 0.0285, 0.0705, 0.3275, C.steel, m.gun, 0.002, { rz: PI / 4 });
      bx(B, 0.01, 0.01, 0.385, sx * 0.0285, 0.0015, 0.3275, C.steelD, m.gun, 0.002, { rz: PI / 4 });
      bx(B, 0.0015, 0.0055, 0.37, sx * 0.0332, 0.0655, 0.33, C.warm, m.paint);
    }
    xsec(B, rrect(0, 0.036, 0.07, 0.08, 0.009), 0.012, 0.138, C.steelD, m.gun, { bevel: 0.002 });
    // --- choke
    xsec(B, rrect(0, 0.038, 0.074, 0.082, 0.011), 0.065, 0.5525, C.steel, m.gun,
      { bevel: 0.003, holes: [circle(0, 0.045, 0.0145, 20), rrect(-0.025, 0.04, 0.009, 0.042, 0.0035), rrect(0.025, 0.04, 0.009, 0.042, 0.0035), rrect(0, 0.009, 0.034, 0.008, 0.0035)] });
    cz(B, 0.0146, 0.0146, 0.06, 0, 0.045, 0.553, C.black, m.poly, 20);
    bx(B, 0.07, 0.078, 0.004, 0, 0.038, 0.522, C.black, m.poly);
    xsec(B, rrect(0, 0.038, 0.077, 0.085, 0.012), 0.006, 0.521, C.warm, m.paint, { holes: [rrect(0, 0.038, 0.066, 0.074, 0.008)], bevel: 0.001 });
    bx(B, 0.0045, 0.007, 0.007, 0, 0.0825, 0.566, C.steelD, m.gun, 0.001);
    B.sphere(0.0042, 0, 0.0875, -0.566, C.white, m.warmHot, { seg: 12 });
    // --- stock
    side(B, [[-0.12, 0.068], [-0.2, 0.062], [-0.36, 0.072], [-0.373, 0.066], [-0.373, -0.074], [-0.36, -0.082], [-0.3, -0.078], [-0.15, -0.032], [-0.122, -0.026]], 0.04, 0, C.poly, m.poly,
      { bevel: 0.005, holes: [[[-0.2, 0.036], [-0.335, 0.044], [-0.338, -0.048], [-0.292, -0.05], [-0.215, -0.01]]] });
    bx(B, 0.042, 0.152, 0.018, 0, -0.004, -0.381, C.black, m.rubber, 0.005);
    bx(B, 0.0405, 0.008, 0.13, 0, 0.061, -0.27, C.warm, m.paint, 0.002);
    for(const side of [-1,1]){
      bx(B,.006,.027,.16,side*.032,.036,-.014,0xe8ded0,m.paint,.002);
      for(let j=0;j<4;j++) bx(B,.007,.031,.008,side*.033,.036,-.071+j*.017,C.steelD,m.gun,.001,{rx:.26});
      bx(B,.008,.009,.17,side*.026,.075,-.012,C.orange,m.paint,.002);
      for(let j=0;j<3;j++)bx(B,.008,.004,.024,side*.026,.08,-.06+j*.04,0,m.warmGlow,.001);
    }
    G.root.add(B.build({ name: 'sg' }));

    const D = new Decals(1024, 256);
    D.add(360, 110, label([['SG-08', 'bold 76px Arial, sans-serif', 0.03, 0.38], ['碎岩 · SHATTER-ROCK 12GA', 'bold 26px Arial, sans-serif', 0.035, 0.82]]), 0.064, 0.0195, V3(-0.0315, -0.005, 0.04), LEFT);
    D.add(512, 36, label([['THERMAL CHOKE  ◆  12 GAUGE  ◆  DO NOT TOUCH HOT', 'bold 24px Arial, sans-serif', 0.01, 0.55]]), 0.1, 0.007, V3(-0.0332, 0.0062, -0.29), LEFT);
    D.add(200, 60, hazard('#ffb25c'), 0.04, 0.012, V3(-0.0372, 0.062, -0.552), LEFT);
    D.add(200, 60, hazard('#ffb25c'), 0.04, 0.012, V3(0.0372, 0.062, -0.552), RIGHT);
    D.add(260, 60, label([['BPEX-ARMORY', 'bold 40px Arial, sans-serif', 0.05, 0.5]]), 0.05, 0.0115, V3(-0.0202, 0.05, 0.26), LEFT);
    G.root.add(D.build());

    // lever (pivot at front of the loop)
    const lv = new THREE.Group(); lv.position.set(0, -0.026, -0.07); G.root.add(lv);
    const BL = new GeoBuilder(this.E.M);
    side(BL, [[0.012, 0.004], [0.015, -0.01], [0.006, -0.03], [-0.018, -0.042], [-0.1, -0.045], [-0.117, -0.037], [-0.116, -0.02], [-0.106, -0.006], [-0.094, 0.002]], 0.014, 0, C.steelD, m.gun,
      { bevel: 0.0025, holes: [rrect(-0.055, -0.023, 0.08, 0.024, 0.0075)] });
    bx(BL, 0.0148, 0.004, 0.06, 0, -0.0425, -0.055, C.warm, m.paint, 0.0012);
    cx(BL, 0.0045, 0.064, 0, 0, 0, C.steelL, m.gun, 12);
    lv.add(BL.build({ name: 'sgLever' }));
    G.lever = lv;
    const tg = new THREE.Group(); tg.position.set(0, -0.026, -0.03); G.root.add(tg);
    const BT = new GeoBuilder(this.E.M);
    side(BT, [[0.0, 0.0], [0.004, -0.008], [0.0045, -0.016], [0.001, -0.024], [-0.003, -0.026], [-0.0025, -0.02], [-0.001, -0.011], [-0.004, 0.0]], 0.006, 0, C.steelL, m.gun, { bevel: 0.0012 });
    tg.add(BT.build()); G.trig = tg;

    // shell pips (loaded shells indicator)
    G.pips = [];
    this.pipOn = this.mat.warmHot; this.pipOff = new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.4 });
    const pg = new THREE.BoxGeometry(0.0012, 0.0045, 0.009);
    for (let i = 0; i < 8; i++) { const p = new THREE.Mesh(pg, this.pipOff); p.position.set(-0.0322, 0.021, 0.0 + 0.09 - i * 0.0125); p.visible = false; G.root.add(p); G.pips.push(p); }

    // loading shell (moves with the left hand during reload)
    const ls = new THREE.Group(); G.root.add(ls); ls.visible = false;
    ls.add(this.makeShell());
    G.lshell = ls;

    G.muzzle = new THREE.Object3D(); G.muzzle.position.set(0, 0.045, -0.59); G.root.add(G.muzzle);
    G.eject = new THREE.Object3D(); G.eject.position.set(0.034, 0.05, -0.02); G.root.add(G.eject);
    G.rGrip = sock(G.root, [0, -0.09, 0.083], RGRIP, [0, -0.028, -0.066], POSE.grip);
    G.rLever = new THREE.Object3D(); G.rLever.position.copy(G.rGrip.position).sub(lv.position); G.rLever.quaternion.copy(G.rGrip.quaternion); G.rLever.userData.pose = POSE.grip; lv.add(G.rLever);
    G.lGuard = sock(G.root, [0, 0.036, -0.222], LGUARD,[.0079,-.052,-.0755], POSE.guard);
    G.lShell = sock(ls, [0, 0, 0], { f: [0.35, 0.15, -1], p: [0.6, 0.8, 0] }, [0, -0.016, -0.086], POSE.pinch);
    G.gate = V3(-0.032, -0.006, -0.07);

    G.hip = { p: V3(0.145, -0.148, -0.37), r: V3(0.03, 0.06, 0.0) };
    G.adsP = V3(0, -0.0875, -0.31);
    G.fovAds = 47;
    G.rec = { k: [240, 19, 200, 16] };
    return G;
  }

  makeShell() {
    const B = new GeoBuilder(this.E.M);
    cz(B, 0.0092, 0.0092, 0.046, 0, 0, 0.008, COL.white, this.mat.hull, 16);
    cz(B, 0.0095, 0.0095, 0.012, 0, 0, -0.021, COL.white, this.mat.brass, 16);
    cz(B, 0.0102, 0.0102, 0.002, 0, 0, -0.027, COL.white, this.mat.brass, 16);
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; bx(B, 0.003, 0.003, 0.002, Math.cos(a) * 0.0055, Math.sin(a) * 0.0055, 0.031, 0x6a1a10, this.mat.hull); }
    return B.build({ shadow: true });
  }

  // -------------------------------------------------------------- grenade
  buildGrenade() {
    const m = this.mat, C = COL, B = new GeoBuilder(this.E.M);
    const root = new THREE.Group(); root.rotation.order = 'YXZ';
    const body = new THREE.Group(); root.add(body);
    B.lathe([[0, -0.04], [0.012, -0.039], [0.022, -0.034], [0.029, -0.024], [0.032, -0.01], [0.032, 0.004], [0.03, 0.018], [0.024, 0.029], [0.016, 0.035], [0.011, 0.036], [0, 0.036]], 0, 0, 0, 0x343a34, m.paint, { seg: 28 });
    for (const [y, r] of [[-0.016, 0.0308], [0.0, 0.0322], [-0.03, 0.025]]) B.torus(r, 0.0017, 0, y, 0, C.black, m.poly, { rx: HP });
    for (let i = 0; i < 10; i++) { B.push(0, 0, 0, (i / 10) * TAU); B.box(0.0024, 0.046, 0.0026, 0, -0.008, 0.0315, C.black, m.poly); B.pop(); }
    B.cyl(0.0286, 0.0298, 0.007, 0, 0.021, 0, C.orange, m.paint, { seg: 28 });
    B.cyl(0.0095, 0.011, 0.016, 0, 0.043, 0, C.steel, m.gun, { seg: 16 });
    B.cyl(0.006, 0.0065, 0.006, 0, 0.054, 0, C.steelD, m.gun, { seg: 12 });
    B.box(0.003, 0.05, 0.011, 0.0335, 0.018, 0, C.steelL, m.gun, { rz: -0.14 });
    B.box(0.028, 0.003, 0.011, 0.02, 0.0505, 0, C.steelL, m.gun);
    B.torus(0.0105, 0.0016, -0.019, 0.047, 0, C.steelL, m.gun);
    B.cyl(0.0012, 0.0012, 0.02, -0.006, 0.047, 0, C.steelL, m.gun, { rz: HP, seg: 6 });
    B.sphere(0.0024, 0, 0.0575, 0, C.white, m.redGlow, { seg: 8 });
    for(let j=0;j<12;j++){
      B.push(0,0,0,j*TAU/12);
      B.box(.012,.01,.002,0,.009,.0315,0x646656,m.paint,{bevel:.0008});
      B.box(.006,.002,.001,0,.021,.0296,0xffd657,m.paint);
      B.pop();
    }
    body.add(B.build({ name: 'frag' }));
    const rHold = sock(root, [0, 0, 0], { f: [-.8,-.24,-.58], p: [-.72,.12,.83] }, [0,-.036,-.079], POSE.frag);
    return { root, body, rHold };
  }

  // -------------------------------------------------------------- Bpex heal items (0: Shield Cell, 1: Syringe, 2: Phoenix Kit)
  buildHeal() {
    const m = this.mat, C = COL;
    const root = new THREE.Group(); root.rotation.order = 'YXZ';
    const light = new THREE.PointLight(0x38c8ff, 0, 1.1, 2);
    light.position.set(0, 0.04, 0.08);
    root.add(light);

    // ---- 0: Shield Cell (glowing cyan battery) ----
    const cell = new THREE.Group();
    const BC = new GeoBuilder(this.E.M);
    BC.cyl(0.036, 0.038, 0.026, 0, -0.062, 0, C.steelD, m.gun, { seg: 24 });
    BC.cyl(0.032, 0.036, 0.012, 0, -0.08, 0, C.steel, m.gun, { seg: 24 });
    BC.cyl(0.036, 0.036, 0.022, 0, 0.062, 0, C.steelD, m.gun, { seg: 24 });
    for (let i = 0; i < 4; i++) {
      BC.push(0, 0, 0, (i / 4) * TAU + 0.4);
      BC.box(0.011, 0.115, 0.008, 0, 0, 0.034, C.steel, m.gun, { bevel: 0.002 });
      BC.pop();
    }
    BC.cyl(0.037, 0.037, 0.008, 0, -0.044, 0, 0x1b6ea8, m.paint, { seg: 24 });
    BC.cyl(0.037, 0.037, 0.007, 0, 0.046, 0, 0x1b6ea8, m.paint, { seg: 24 });
    cell.add(BC.build({ name: 'shieldCell' }));
    const cellGlow = new THREE.MeshBasicMaterial({ color: 0x38c8ff, toneMapped: false });
    const cellCore = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.095, 20), cellGlow);
    cell.add(cellCore);
    const cellRings = new THREE.Group();
    for (const yy of [-0.028, 0, 0.028]) {
      const rg = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.0032, 8, 24), cellGlow);
      rg.rotation.x = HP; rg.position.y = yy; cellRings.add(rg);
    }
    cell.add(cellRings);
    const cellGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.096, 20, 1, true), m.lens);
    cell.add(cellGlass);
    const cellCap = new THREE.Group(); cellCap.position.y = 0.08; cell.add(cellCap);
    const BCC = new GeoBuilder(this.E.M);
    BCC.cyl(0.03, 0.033, 0.016, 0, 0, 0, C.steel, m.gun, { seg: 12 });
    BCC.cyl(0.017, 0.017, 0.008, 0, 0.01, 0, 0x38c8ff, m.glow ? m.glow : 'glow:38c8ff:5', { seg: 16 });
    cellCap.add(BCC.build());
    root.add(cell);

    // ---- 1: Syringe (green medical injector with draining fluid & pushing plunger) ----
    const syr = new THREE.Group();
    const BS = new GeoBuilder(this.E.M);
    BS.cyl(0.022, 0.022, 0.022, 0, -0.055, 0, C.steelD, m.gun, { seg: 18 });
    BS.cyl(0.022, 0.022, 0.018, 0, 0.058, 0, C.steelD, m.gun, { seg: 18 });
    BS.cyl(0.008, 0.014, 0.028, 0, -0.078, 0, C.steel, m.gun, { seg: 12 });
    BS.cyl(0.0028, 0.0028, 0.052, 0, -0.115, 0, 0xd8dfe6, m.gun, { seg: 8 }); // needle
    for (const s of [-1, 1]) BS.box(0.007, 0.11, 0.007, s * 0.022, 0, 0, 0xd8e0dc, m.paint, { bevel: 0.0018 });
    BS.box(0.062, 0.008, 0.024, 0, 0.064, 0, C.steel, m.gun, { bevel: 0.002 }); // finger flange
    syr.add(BS.build({ name: 'syringe' }));
    const syrGlow = new THREE.MeshBasicMaterial({ color: 0x5eff8a, toneMapped: false });
    const syrFluid = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.095, 16), syrGlow);
    syr.add(syrFluid);
    const syrGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.096, 18, 1, true), m.lens);
    syr.add(syrGlass);
    const plunger = new THREE.Group(); plunger.position.y = 0.09; syr.add(plunger);
    const BP = new GeoBuilder(this.E.M);
    BP.cyl(0.007, 0.007, 0.085, 0, -0.01, 0, C.steel, m.gun, { seg: 10 });
    BP.cyl(0.024, 0.022, 0.012, 0, 0.036, 0, 0x38d86a, m.paint, { seg: 14 });
    plunger.add(BP.build());
    root.add(syr);

    // ---- 2: Phoenix Kit (unfolding purple-gold core) ----
    const phx = new THREE.Group();
    const BPH = new GeoBuilder(this.E.M);
    BPH.box(0.095, 0.07, 0.052, 0, 0, 0, C.steelD, m.gun, { bevel: 0.012 });
    BPH.box(0.102, 0.014, 0.056, 0, -0.03, 0, 0xd8a82e, m.paint, { bevel: 0.003 });
    BPH.box(0.102, 0.014, 0.056, 0, 0.03, 0, 0xd8a82e, m.paint, { bevel: 0.003 });
    phx.add(BPH.build({ name: 'phoenix' }));
    const phxGlow = new THREE.MeshBasicMaterial({ color: 0xc47dff, toneMapped: false });
    const phxCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.032, 1), phxGlow);
    phx.add(phxCore);
    const wings = [];
    for (const s of [-1, 1]) {
      const wg = new THREE.Group(); wg.position.set(s * 0.05, 0, 0);
      const BW = new GeoBuilder(this.E.M);
      BW.box(0.016, 0.085, 0.044, s * 0.012, 0, 0, 0x382848, m.paint, { bevel: 0.004 });
      BW.box(0.005, 0.062, 0.012, s * 0.022, 0, -0.008, 0xc47dff, 'glow:c47dff:5');
      wg.add(BW.build()); phx.add(wg); wings.push(wg);
    }
    root.add(phx);

    const lHold = sock(root, [-0.052, -0.048, -0.01], { f: [0.65, 0.15, -1], p: [1, 0.1, 0] }, [0, -0.032, -0.055], POSE.hold);
    const rPress = sock(root, [0.065, 0.038, -0.02], { f: [-0.75, -0.1, -1], p: [-1, -0.2, 0] }, [0, -0.022, -0.048], POSE.open);
    return { root, light, cell, cellCap, cellGlow, cellRings, syr, syrFluid, syrGlow, plunger, phx, phxCore, phxGlow, wings, lHold, rPress };
  }

  // -------------------------------------------------------------- gloved hand + forearm (skinned)
  buildHand(sd) {
    const m = this.mat, C = COL;
    const bones = [];
    const mk = (p, x, y, z) => { const b = new THREE.Bone(); b.position.set(x, y, z); b.rotation.order = 'YXZ'; if (p) p.add(b); bones.push(b); return b; };
    const hand = mk(null, 0, 0, 0);
    const fore = mk(hand, 0, 0, 0.004);
    const KX = [-0.027, -0.009, 0.009, 0.026], KZ = [-0.086, -0.091, -0.087, -0.079], KY = [0.002, 0.003, 0.002, 0.0];
    const LEN = [[0.04, 0.025, 0.021], [0.044, 0.028, 0.022], [0.041, 0.026, 0.021], [0.033, 0.02, 0.018]];
    const WID = [0.0185, 0.019, 0.018, 0.0165];
    const fingers = [];
    for (let i = 0; i < 4; i++) { const b0 = mk(hand, KX[i] * sd, KY[i], KZ[i]); const b1 = mk(b0, 0, 0, -LEN[i][0]); const b2 = mk(b1, 0, 0, -LEN[i][1]); fingers.push([b0, b1, b2]); }
    const TL = [0.044, 0.032, 0.026];
    const t0 = mk(hand, -0.024 * sd, -0.009, -0.024), t1 = mk(t0, 0, 0, -TL[0]), t2 = mk(t1, 0, 0, -TL[1]);
    hand.updateMatrixWorld(true);
    const skel = new THREE.Skeleton(bones);
    const B = new GeoBuilder(this.E.M, { skinned: true });
    const bi = (b) => bones.indexOf(b);
    dressHands(B,m,sd,fingers.map(row=>row.map(bi)),[bi(t0),bi(t1),bi(t2)],KX,KY,KZ,LEN,WID,TL);
    const grp = B.buildSkinned(skel, hand, { shadow: true });
    return { grp, hand, fore, fingers, thumb: [t0, t1, t2], sd };
  }

  // -------------------------------------------------------------- effects
  buildFX() {
    const star = TextureFactory.canvas(256, 256, (g, w) => {
      g.translate(w / 2, w / 2);
      const rg = g.createRadialGradient(0, 0, 0, 0, 0, w / 2);
      rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.1, 'rgba(255,235,190,0.95)'); rg.addColorStop(0.3, 'rgba(255,150,60,0.35)'); rg.addColorStop(1, 'rgba(255,90,20,0)');
      g.fillStyle = rg; g.beginPath(); g.arc(0, 0, w / 2, 0, TAU); g.fill();
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU + rnd(-0.25, 0.25), L = w * rnd(0.3, 0.5);
        g.save(); g.rotate(a);
        const lg = g.createLinearGradient(0, 0, L, 0); lg.addColorStop(0, 'rgba(255,240,205,0.95)'); lg.addColorStop(1, 'rgba(255,120,30,0)');
        g.fillStyle = lg; g.beginPath(); g.moveTo(0, -w * 0.04); g.lineTo(L, 0); g.lineTo(0, w * 0.04); g.fill(); g.restore();
      }
    });
    const flame = TextureFactory.canvas(256, 128, (g, w, h) => {
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 26; i++) {
        const x = rnd(0.05, 0.85) * w, r = (1 - x / w) * h * rnd(0.25, 0.45), y = h / 2 + rnd(-0.12, 0.12) * h * (x / w);
        const rg = g.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, 'rgba(255,220,160,0.5)'); rg.addColorStop(0.5, 'rgba(255,140,50,0.22)'); rg.addColorStop(1, 'rgba(255,80,20,0)');
        g.fillStyle = rg; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      }
      const lg = g.createLinearGradient(0, 0, w, 0); lg.addColorStop(0, 'rgba(255,255,255,0.9)'); lg.addColorStop(0.5, 'rgba(255,200,120,0.4)'); lg.addColorStop(1, 'rgba(255,120,40,0)');
      g.fillStyle = lg; g.beginPath(); g.moveTo(0, h * 0.4); g.lineTo(w, h / 2); g.lineTo(0, h * 0.6); g.fill();
    });
    const puff = TextureFactory.canvas(128, 128, (g, w) => {
      for (let i = 0; i < 14; i++) {
        const x = w / 2 + rnd(-0.18, 0.18) * w, y = w / 2 + rnd(-0.18, 0.18) * w, r = rnd(0.15, 0.32) * w;
        const rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, 'rgba(255,255,255,0.22)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = rg; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      }
    });
    const mk = (tex, col) => new THREE.MeshBasicMaterial({ map: tex, color: col, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, fog: false });
    this.flashMats = [mk(star, new THREE.Color(1, 0.8, 0.55).multiplyScalar(6)), mk(flame, new THREE.Color(1, 0.72, 0.42).multiplyScalar(5))];
    const fl = new THREE.Group();
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), this.flashMats[0]); front.renderOrder = 6; fl.add(front);
    const sg = new THREE.PlaneGeometry(0.17, 0.06); sg.translate(0.075, 0, 0); sg.rotateY(HP);
    const s1 = new THREE.Mesh(sg, this.flashMats[1]); s1.renderOrder = 6; const s2 = s1.clone(); s2.rotation.z = HP; fl.add(s1, s2);
    fl.visible = false; this.flash = fl; this.flashFront = front;
    this.light = new THREE.PointLight(0xffa457, 0, 2.5, 2); this.root.add(this.light);

    // brass + shell casings
    const BB = new GeoBuilder(this.E.M);
    // Drawn cup with a rebated rim, darkened mouth, neck and struck primer.
    BB.lathe([[0,-.0135],[.0035,-.0135],[.0036,-.0133],[.0036,-.0126],[.0031,-.0123],
      [.0031,-.0117],[.00355,-.0114],[.00337,.0067],[.0024,.009],[.00237,.0126],
      [.00198,.0126],[.00198,.0091],[.0029,.006],[.0029,0],[0,0]],0,0,0,0xffdb94,this.mat.brass,{rx:-HP,seg:16});
    cz(BB,.00195,.00195,.0004,0,0,.0119,0x271819,this.mat.brass,16);
    cz(BB,.00137,.00137,.0005,0,0,-.0136,0xa05b36,this.mat.brass,14);
    cz(BB,.0005,.0005,.0003,0,0,-.01392,0x482b21,this.mat.brass,10);
    const brassGeo = BB.build().children[0].geometry;
    const alloy=this.mat.brass.clone();
    alloy.vertexColors=true; alloy.roughness=.34; alloy.metalness=.79;
    this.brass = []; this.brass.i = 0;
    for(let i=0;i<14;i++){
      const mesh=new THREE.Mesh(brassGeo,alloy);
      mesh.visible=false; this.root.add(mesh);
      this.brass.push({mesh,p:V3(),v:V3(),w:V3(),life:9});
    }
    this.shells = []; this.shells.i = 0;
    for (let i = 0; i < 4; i++) { const mesh = this.makeShell(); mesh.visible = false; this.root.add(mesh); this.shells.push({ mesh, p: V3(), v: V3(), w: V3(), life: 9 }); }
    // smoke
    this.smoke = []; this.smoke.i = 0;
    const pg = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: puff, color: 0x9c958c, transparent: true, depthWrite: false, opacity: 0, fog: false });
      const mesh = new THREE.Mesh(pg, mat); mesh.visible = false; mesh.renderOrder = 5; this.root.add(mesh);
      this.smoke.push({ mesh, p: V3(), v: V3(), life: 9, rot: 0, s: 0 });
    }
    // dropped magazine
    this.drop = { obj: this.guns[0].mag.clone(true), p: V3(), v: V3(), w: V3(), life: 9 };
    this.drop.obj.visible = false; this.root.add(this.drop.obj);
  }

  fitOrdnance(gun) {
    const m=this.mat,b=new GeoBuilder(this.E.M),tube=new GeoBuilder(this.E.M);
    const rail=gun.id===1;
    const shell=rail?0xc1c6c9:0x922319,edge=rail?0x28516a:0xc28a42;
    const light=rail?this.E.M.glow(0x49ebff,3.2):m.redGlow;
    // Cassette shoulders, toothed feed covers and a copper power bus.
    for(const s of [-1,1]){
      b.box(.014,.039,.198,s*.033,.04,-.008,shell,m.paint,{bevel:.0045});
      b.box(.016,.017,.131,s*.036,.039,-.01,0x1d2329,m.gun,{bevel:.003});
      for(let i=0;i<7;i++){
        b.box(.0034,.011,.007,s*.045,.039,-.061+i*.017,edge,m.paint,{rx:-.22,bevel:.0011});
      }
      b.box(.008,.011,.103,s*.04,.057,-.014,0x161c24,m.gun,{bevel:.002});
      b.box(.008,.003,.074,s*.041,.057,-.022,0,light);
      b.cyl(.01,.01,.053,s*.036,.043,-.142,0xb87344,m.gun,{rx:HP});
      b.cyl(.013,.013,.023,s*.036,.043,-.164,0x2d363d,m.gun,{rx:HP});
      b.box(.012,.035,.045,s*.029,.065,.014,edge,m.paint,{bevel:.003});
      for(let j=0;j<5;j++)b.box(.011,.003,.005,s*.029,.084,.028-.008*j,0x262f39,m.gun);
      // Forward housing stays below the line through the sights.
      b.box(.016,.037,.084,s*.026,.047,-.365,shell,m.paint,{bevel:.005});
      if(rail){
        b.box(.018,.041,.257,s*.027,.045,-.503,0x191f29,m.gun,{bevel:.004});
        b.box(.011,.027,.239,s*.037,.049,-.503,shell,m.paint,{bevel:.003});
        b.box(.007,.018,.188,s*.041,.047,-.503,edge,m.paint,{bevel:.0015});
        for(let j=0;j<9;j++){
          b.box(.004,.006,.012,s*.044,.045,-.424-j*.02,0,light);
          b.box(.014,.009,.011,s*.026,.067,-.424-j*.02,0xc07839,m.gun,{bevel:.0011});
        }
      }else{
        b.box(.011,.029,.025,s*.025,.111,-.044,shell,m.paint,{bevel:.003});
        b.box(.006,.012,.027,s*.029,.116,-.046,edge,m.paint,{bevel:.0014});
        b.box(.002,.003,.021,s*.032,.113,-.046,0,light);
        b.cyl(.0018,.0018,.0035,s*.025,.102,-.031,0x14171d,m.gun,{rx:HP,seg:8});
        b.cyl(.0018,.0018,.0035,s*.025,.12,-.031,0x2b3037,m.gun,{rx:HP,seg:8});
      }
    }
    if(!rail) {
      for(let j=0;j<5;j++) {
        const x=.027*Math.cos(TAU*j/5),y=.027*Math.sin(TAU*j/5);
        tube.cyl(.0075,.0075,.221,x,y,-.502,0x3a424b,m.gun,{rx:HP,seg:12});
        tube.cyl(.0085,.0085,.034,x,y,-.593,0x252831,m.gun,{rx:HP,seg:12});
      }
      for(const z of [-.423,-.535,-.566]){
        tube.cyl(.039,.039,.022,0,0,z,0x474f5c,m.gun,{rx:HP,seg:16});
        tube.cyl(.0393,.0393,.004,0,0,z+.005,0,light,{rx:HP,seg:16});
      }
      gun.rotor=tube.build({shadow:false});gun.rotor.position.y=.045;
    }
    gun.payload=b.build({shadow:false});gun.root.add(gun.payload);
    if(gun.rotor)gun.payload.add(gun.rotor);
  }
  setGun(i) {
    i = i === 1 ? 1 : 0;
    this.cur = i;
    this.guns.forEach((g, k) => (g.root.visible = k === i));
    const G = this.guns[i];
    G.muzzle.add(this.flash);
    const [kp, cp, kr, cr] = G.rec.k;
    this.recP.k = kp; this.recP.c = cp; this.recR.k = kr; this.recR.c = cr;
    this.rl = null; this.leverT = 9;
  }

  set visible(v) { this.root.visible = !!v; }
  get visible() { return this.root.visible; }

  getMuzzleNDC(out = new THREE.Vector2()) {
    const G = this.guns[this.cur];
    this.root.updateMatrixWorld(true);
    const v = G.muzzle.getWorldPosition(this._v2).project(this.E.vmCamera);
    return out.set(v.x, v.y);
  }

  // -------------------------------------------------------------- per-frame
  update(dt, s) {
    const ev = this.ev; ev.length = 0;
    dt = clamp(dt || 0, 0, 0.05);
    this.time += dt;
    const T = this.time, st = this.st, pv = this.prev;
    this.fill.intensity=damp(this.fill.intensity,this.E.inShade?1.71:1.08,10,dt);
    const lowering=this.cur>=0 && (s.gun|0)!==this.cur && s.swap>.69 && !s.fired && st.hol<.06;
    if (!lowering && (s.gun | 0) !== this.cur) { this.setGun(s.gun | 0); ev.push('draw'); }
    const G = this.guns[this.cur], isAR = this.cur === 0;
    if(s.ordnance&&!G.payload)this.fitOrdnance(G);
    if(G.payload){
      G.payload.visible=!!s.ordnance;
      G.muzzle.position.z=s.ordnance?(isAR?-.628:-.649):(isAR?-.558:-.59);
      if(s.ordnance && G.rotor){
        if(s.fired)G.spin=29;
        G.spin=(G.spin||0)*Math.exp(-dt*3.75);
        G.rotor.rotation.z+=dt*G.spin;
      }
    }
    const ads = sat(s.ads || 0), k = 1 - ads;
    const speed = s.speed || 0, step = s.step || 0, grounded = s.grounded !== false;
    const reload = s.reload ?? -1, swap = s.swap || 0, heal = s.heal ?? -1, insp = s.inspect ?? -1, punch = s.punch ?? -1, throwT = s.throwT ?? -1;
    const ammo = lowering ? (this.prevCount??0) : s.ammo??0;
    const cap=lowering ? (isAR?30:8) : s.cap??(isAR?30:8);
    this.prevCount=ammo;

    // ---- smoothed locomotion states
    st.spr = damp(st.spr, s.sprint && reload < 0 && heal < 0 && insp < 0 && ads < 0.4 ? 1 : 0, 9, dt);
    st.slide = damp(st.slide, s.slide || 0, 12, dt);
    st.crouch = damp(st.crouch, s.crouch ? 1 : 0, 10, dt);
    st.move = damp(st.move, grounded ? clamp(speed / 6.5, 0, 1.4) : 0, 8, dt);
    st.air = damp(st.air, grounded ? 0 : 1, 5, dt);
    st.gm = approach(st.gm, s.grenade ? 1 : 0, dt / 0.34);
    st.hol = s.fired?0:approach(st.hol, s.holster ? 1 : 0, dt / (s.holster?.223:.161));
    if (!!s.crouch !== st.prevCrouch) { this.bounce.v.x -= 0.22; this.bounce.v.y -= 0.5; st.prevCrouch = !!s.crouch; }
    if (!grounded && st.prevGround) { this.bounce.v.x -= 0.3; this.bounce.v.y += 0.6; }
    st.prevGround = grounded;
    const land = s.land || 0;
    if (land > st.prevLand + 0.05) { this.bounce.v.x -= 0.75 * land; this.bounce.v.y -= 2.2 * land; this.bounce.v.z += 0.2 * land; }
    st.prevLand = land;

    // ---- look inertia
    const ldx = s.lookDX || 0, ldy = s.lookDY || 0;
    st.lvx = damp(st.lvx, ldx / Math.max(dt, 1e-3), 16, dt);
    st.lvy = damp(st.lvy, ldy / Math.max(dt, 1e-3), 16, dt);
    const sk = lerp(1, 0.14, ads), sw = this.sway;
    sw.t.set(clamp(-st.lvy * 0.012, -0.1, 0.1) * sk, clamp(st.lvx * 0.014, -0.12, 0.12) * sk, clamp(-st.lvx * 0.02, -0.14, 0.14) * sk);
    sw.step(dt); this.bounce.step(dt);

    // ---- firing
    this.flashT += dt; this.trigT += dt;
    if (s.fired) this.onFire(G, isAR, ads);
    this.recP.step(dt); this.recR.step(dt);
    const lt0 = this.leverT; this.leverT += dt;

    // ================= compose rig pose
    const P = this._P.copy(G.hip.p).lerp(G.adsP, ads);
    const R = this._R.copy(G.hip.r).multiplyScalar(k);
    const arc = Math.sin(ads * PI);
    P.y -= 0.01 * arc; P.x += 0.012 * arc; R.z -= 0.07 * arc;
    if(s.flare){P.y-=.32*s.flare;P.z+=.08*s.flare;R.x-=.68*s.flare;R.z-=.26*s.flare;}
    // breathing
    P.y += Math.sin(T * 1.7) * 0.0016 * k; P.x += Math.sin(T * 0.83) * 0.001 * k;
    R.x += Math.sin(T * 1.7 + 0.7) * 0.006 * k; R.z += Math.sin(T * 0.71) * 0.006 * k; R.y += Math.sin(T * 0.53) * 0.004 * k;
    // walk bob
    const wa = st.move * (1 - st.spr) * lerp(1, 0.14, ads);
    const s1 = Math.sin(step), c2 = 0.5 + 0.5 * Math.cos(2 * step);
    P.x += s1 * 0.011 * wa; P.y -= c2 * 0.01 * wa; R.z += s1 * 0.022 * wa; R.x += (c2 - 0.5) * 0.024 * wa; R.y += s1 * 0.012 * wa;
    // sprint pose + bounce
    const sp = st.spr*k, sa = sp * (grounded ? clamp(speed / 7, 0.4, 1.25) : 0.2);
    P.x += -0.035 * sp + s1 * 0.02 * sa; P.y += -0.012 * sp - c2 * 0.024 * sa; P.z += 0.02 * sp;
    R.x += 0.06 * sp + (c2 - 0.5) * 0.08 * sa; R.y += 0.5 * sp + s1 * 0.05 * sa; R.z += 0.55 * sp + s1 * 0.07 * sa;
    // slide / crouch / air
    P.y -= (0.022*st.slide + 0.007*st.crouch)*k; P.x -= 0.012*st.slide*k; R.z += (0.32*st.slide - 0.03*st.crouch)*k;
    // Arms lag the take-off impulse, separate in free fall and square back
    // up before landing. Suppress the pose for ADS, fire and scripted moves.
    const floating=!s.cable&&!s.mantle&&!s.flare&&reload<0&&heal<0&&insp<0&&punch<0;
    const vz=floating&&!grounded?clamp((s.vertical||0)/8,-1,1):0;
    st.lag=damp(st.lag||0,vz,grounded?23:12,dt);
    const jump=k*(floating?1:0)*(1-st.gm)*(1-st.slide);
    const curl=st.lag*jump,hang=st.air*jump*(.53+.47*st.spr);
    P.x+=.026*hang-.014*curl;P.y+=.009*hang-.033*curl;P.z+=.047*hang-.011*curl;
    R.x+=.046*hang-.126*curl;R.y-=.079*hang;R.z-=.154*hang+.058*curl;
    // sway / bounce springs
    R.x += sw.x.x; R.y += sw.x.y; R.z += sw.x.z;
    P.x -= sw.x.y * 0.09; P.y += sw.x.x * 0.06;
    P.y += this.bounce.x.x * 0.06; R.x += this.bounce.x.y * 0.06; P.z += this.bounce.x.z * 0.06;
    // recoil
    const kick = s.kick || 0;
    P.addScaledVector(this.recP.x,1-ads*.19); R.addScaledVector(this.recR.x,1-ads*.32);
    P.z += 0.011 * kick * (1 - 0.4 * ads); R.x += 0.032 * kick * (1 - 0.75 * ads);

    st.bank=damp(st.bank||0,s.strafe||0,11,dt);
    R.z-=st.bank*.06*k;
    P.x-=st.bank*.014*k;
    const wall=(s.nearWall||0)*k*(reload<0&&insp<0&&punch<0?1:.18)*(1-.63*st.spr);
    R.x-=.28*wall;R.y+=.29*wall;R.z-=.37*wall;
    P.x+=.029*wall;P.y-=.017*wall;P.z+=.046*wall;
    if(s.cable){
      const m=s.cable.w;
      P.y-=.093*m; P.x+=.034*m; P.z+=.049*m;
      R.x-=.68*m;R.y-=.093*m;R.z-=.445*m;
    }
    const vault=s.mantle||0;
    R.x-=vault*.55; R.z+=vault*.28; P.y-=vault*.116;
    // SG lever cycle after a shot
    let lev = 0;
    if (!isAR) {
      const t = this.leverT;
      lev = ss(0.11, 0.21, t) * (1 - ss(0.25, 0.4, t));
      if (crossed(lt0, t, 0.11)) ev.push('lever');
      if (crossed(lt0, t, 0.2)) this.spawnCasing(G, true);
      if (crossed(lt0, t, 0.34)) ev.push('leverClose');
    }

    // ---- reload choreography
    const lhand = []; // extra left-hand targets [obj, w, pose]
    let wLeftDefault = 1, magVis = true, counterVal = ammo, pipsVal = ammo, levR = 0;
    if (reload >= 0) {
      const p = reload, p0 = pv.reload;
      if (!this.rl || p0 < 0 || p < p0 - 0.3) this.rl = { ammo0: ammo, empty: ammo <= 0, n: clamp(cap - ammo, 1, cap), k: 0 };
      const rl = this.rl;
      if (isAR) {
        const tl = ss(0, 0.13, p) * (1 - ss(0.83, 1, p));
        P.x -= 0.035 * tl; P.y += 0.024 * tl; P.z += 0.012 * tl; R.x += 0.12 * tl; R.y += 0.2 * tl; R.z -= 0.55 * tl;
        const wMag = rl.empty ? win(p, 0.1, 0.2, 0.66, 0.72) : win(p, 0.1, 0.2, 0.76, 0.86);
        const wCh = rl.empty ? win(p, 0.67, 0.73, 0.84, 0.92) : 0;
        let mu = 0, mf = 0, mrx = 0;
        if (p < 0.235) mu = -0.005 * ss(0.17, 0.235, p);
        else if (p < 0.4) { const q = ss(0.235, 0.4, p); mu = lerp(-0.03, -0.34, q); mf = lerp(0, -0.06, q); mrx = 0.6 * q; magVis = false; }
        else if (p < 0.58) { const q = ss(0.4, 0.58, p); mu = lerp(-0.34, -0.05, q); mf = lerp(-0.06, 0.004, q); mrx = lerp(0.6, 0.16, q); }
        else { const q = ss(0.58, 0.655, p); mu = lerp(-0.05, 0, q); mf = lerp(0.004, 0, q); mrx = lerp(0.16, 0, q); }
        if (!rl.empty) mu += 0.004 * win(p, 0.68, 0.7, 0.71, 0.74); // seat-check push
        G.mag.position.set(G.magRest.x, G.magRest.y + mu, G.magRest.z - mf); G.mag.rotation.set(mrx,0,0);
        if (crossed(p0, p, 0.235)) { ev.push('magOut'); this.spawnDrop(G); }
        if (crossed(p0, p, 0.655)) { ev.push('magIn'); this.recR.v.x += 1.3; this.recP.v.y += 0.12; this.recP.v.z -= 0.1; }
        // charging handle (only on empty)
        const pull = rl.empty ? ss(0.73, 0.775, p) * (1 - ss(0.8, 0.815, p)) : 0;
        const handPull = rl.empty ? ss(0.73, 0.775, p) : 0;
        G.ch.position.z = G.chRest.z + 0.1 * pull;
        G.lCharge.position.z = G.lChargeRest.z + 0.1 * handPull + 0.03 * ss(0.8, 0.88, p);
        if (rl.empty && crossed(p0, p, 0.805)) { ev.push('bolt'); this.recR.v.x += 0.9; this.recP.v.z += 0.15; }
        if (rl.empty) R.z -= 0.15 * win(p, 0.68, 0.74, 0.82, 0.9);
        lhand.push([G.lMag, wMag, POSE.mag], [G.lCharge, wCh, POSE.pinch]);
        wLeftDefault = Math.max(0, 1 - wMag - wCh);
        // Palm pulls down the release, counter-rotates to the well, then seats the mag.
        const tug=win(p,.165,.23,.245,.405), guide=win(p,.31,.49,.54,.645);
        const seat=win(p,.57,.65,.662,.77), catchIt=win(p,.654,.69,.72,.83);
        P.x+=.016*tug-.014*guide+.006*seat; P.z+=.029*guide-.019*seat;
        P.y-=.024*tug+.009*guide-.018*seat+.006*catchIt;
        R.x-=.084*tug-.042*guide-.067*seat+.026*catchIt;
        R.y+=.071*guide-.043*seat; R.z+=.125*tug-.16*guide+.09*seat;
        G.mag.position.x+=-.062*guide-.036*tug;
        G.mag.rotation.z=-.17*guide+.055*seat;
        G.mag.rotation.y=.21*guide;
        if(crossed(p0,p,.22)){this.recR.v.z+=.82;this.recP.v.y-=.11;}
        if(crossed(p0,p,.657)){this.recR.v.z+=1.28;this.recP.v.y+=.135;}
        // arc the hand under the gun while travelling
        this._arcL = 0.05 * (win(p, 0.1, 0.15, 0.15, 0.2) + win(p, 0.76, 0.81, 0.81, 0.86));
      } else {
        const tl = ss(0, 0.1, p) * (1 - ss(0.86, 1, p));
        P.x -= 0.03 * tl; P.y += 0.024 * tl; R.x += 0.1 * tl; R.y += 0.26 * tl; R.z -= 0.5 * tl;
        const a0 = 0.1, a1 = 0.8, slot = (a1 - a0) / rl.n;
        const wSh = win(p, 0.04, 0.11, 0.8, 0.88);
        const below = V3(-0.075, -0.24, -0.02), atGate = V3(-0.056, -0.008, -0.05), inGate = V3(-0.03, -0.006, -0.088);
        const ls = G.lshell; let vis = false, rx = 0;
        if (p < a0) { ls.position.copy(below); vis = true; rx = 0.6; }
        else if (p < a1) {
          const i = Math.floor((p - a0) / slot), q = (p - a0 - i * slot) / slot;
          if (q < 0.4) { ls.position.lerpVectors(below, atGate, ss(0, 0.4, q)); vis = true; rx = lerp(0.6, 0.05, ss(0, 0.4, q)); }
          else if (q < 0.62) { ls.position.lerpVectors(atGate, inGate, ss(0.4, 0.62, q)); vis = q < 0.6; }
          else ls.position.lerpVectors(inGate, below, ss(0.62, 1, q));
          const done = i + (q >= 0.6 ? 1 : 0);
          if (done > rl.k) { rl.k = done; ev.push('shell'); this.recR.v.x += 0.5; this.recP.v.y += 0.05; }
        } else { ls.position.copy(below); vis = false; }
        ls.rotation.set(rx, 0, 0); ls.visible = vis && wSh > 0.01;
        lhand.push([G.lShell, wSh, POSE.pinch]);
        wLeftDefault = 1 - wSh;
        pipsVal = Math.min(cap, rl.ammo0 + rl.k);
        if (rl.empty) {
          levR = win(p, 0.86, 0.9, 0.92, 0.97);
          if (crossed(p0, p, 0.86)) ev.push('lever');
          if (crossed(p0, p, 0.9)) this.spawnCasing(G, true, true);
          if (crossed(p0, p, 0.95)) ev.push('leverClose');
        }
        this._arcL = 0;
      }
    } else {
      this.rl = null; this._arcL = 0;
      if (isAR) { G.mag.position.copy(G.magRest); G.mag.rotation.set(0,0,0); G.ch.position.copy(G.chRest); G.lCharge.position.copy(G.lChargeRest); }
      else G.lshell.visible = false;
    }
    if (isAR) G.mag.visible = magVis;

    // lever pose (shot cycle or reload)
    if (!isAR) {
      lev = Math.max(lev, levR);
      G.lever.rotation.x = 0.85 * lev;
      R.x-=.09*lev*(1-.73*ads); P.y-=.01*lev*(1-.73*ads); R.z+=.14*lev*(1-.58*ads); P.z+=.01*lev;
      if (this.chokeMat) {
        const ch = clamp(s.choke || 0, 0, 1);
        const k = 1.8 + ch * 5.2;
        this.chokeMat.color.setRGB(lerp(1.0, 0.2, ch) * k, lerp(0.55, 0.85, ch) * k, lerp(0.18, 1.0, ch) * k);
      }
    }
    // trigger
    G.trig.rotation.x = -0.32 * (1 - ss(0.0, isAR ? 0.06 : 0.12, this.trigT));

    // ---- inspect
    if (insp >= 0) {
      const t = insp, a = ss(0, 0.45, t) * (1 - ss(1.0, 1.4, t)), b = ss(1.0, 1.4, t) * (1 - ss(1.65, 2.0, t));
      const up = Math.sin(sat((t - 1.0) / 0.4) * PI);
      P.x += -0.07 * a - 0.05 * b; P.y += 0.035 * a + 0.03 * b + 0.025 * up; P.z += -0.02 * a - 0.02 * b;
      R.y += 0.95 * a - 0.85 * b; R.z += 0.25 * a - 0.35 * b; R.x += 0.08 * a + 0.12 * b + 0.15 * up;
      R.x += Math.sin(t * 3.1) * 0.02 * a; R.z += Math.sin(t * 2.3) * 0.03 * a;
      if (crossed(pv.inspect, t, 0.02) || crossed(pv.inspect, t, 1.0)) ev.push('inspectFlip');
    }
    // ---- punch
    let wFist = 0;
    if (punch >= 0) {
      const p = punch, aside = ss(0, 0.14, p) * (1 - ss(0.55, 0.95, p));
      P.x += 0.05 * aside; P.y -= 0.075 * aside; P.z += 0.04 * aside; R.x -= 0.3 * aside; R.y -= 0.45 * aside; R.z -= 0.6 * aside;
      wFist = win(p, 0, 0.1, 0.6, 0.85);
      const S0 = this._v.set(-0.17, -0.32, -0.2), W1 = V3(-0.14, -0.17, -0.17), J = V3(-0.035, -0.085, -0.43);
      const f = this.fist.position;
      if (p < 0.16) f.lerpVectors(S0, W1, ss(0, 0.16, p));
      else if (p < 0.42) f.lerpVectors(W1, J, ss(0.16, 0.27, p));
      else f.lerpVectors(J, S0, ss(0.42, 0.85, p));
      const j = ss(0.14, 0.27, p);
      basisQ([0.25 - 0.2 * j, 0.15 - 0.1 * j, -1], [0.2 + 0.6 * j, -1, 0.1], this.fist.quaternion);
      if (crossed(pv.punch, p, 0.26)) { ev.push('punch'); this.bounce.v.y += 0.8; }
    }
    // ---- heal (Bpex 5-item: 0 小电, 1 大电, 2 小血, 3 大血, 4 凤凰)
    let gunDown = 0, healOn = false;
    if (heal >= 0) {
      const p = heal, ht = s.healType ?? 0;
      const isShield = ht === 0 || ht === 1, isHp = ht === 2 || ht === 3, isBig = ht === 1 || ht === 3;
      gunDown = Math.max(gunDown, ss(0, 0.12, p) * (1 - ss(0.88, 1, p)));
      const dv = ss(0.1, 0.24, p) * (1 - ss(0.8, 0.92, p));
      healOn = p >= 0.1 && p < 0.9;
      const H = this.heal, R0 = H.root;
      R0.visible = dv > 0.002;
      H.cell.visible = isShield; H.syr.visible = isHp; H.phx.visible = ht === 4;
      const pulse = 0.85 + 0.15 * Math.sin(T * (14 + p * 22));
      if (isShield) {
        R0.position.set(0.0, -0.075 - 0.30 * (1 - dv), -0.37 + 0.06 * (1 - dv));
        H.cell.scale.setScalar(isBig ? 1.24 : 1.0);
        const twist = ss(0.24, 0.38, p), surge = ss(0.35, 0.85, p);
        R0.rotation.set(0.22 - 0.1 * twist + Math.sin(T * 2.5) * 0.018, -0.18 + twist * 0.15, 0.08 + Math.sin(T * 1.8) * 0.015);
        R0.position.y += -0.014 * win(p, 0.26, 0.32, 0.38, 0.48);
        H.cellCap.rotation.y = -2.2 * twist;
        H.cellCap.position.y = 0.08 + 0.018 * surge;
        H.cellRings.rotation.y = T * (2 + surge * (isBig ? 12 : 8));
        const glow = (.94 + 2.15 * surge) * pulse;
        H.cellGlow.color.setRGB((isBig ? 0.14 : 0.22) * glow, (isBig ? 0.56 : 0.82) * glow, 1.0 * glow);
        H.light.color.setHex(isBig ? 0x2288ff : 0x38c8ff); H.light.intensity = dv * (.048 + .132 * surge) * pulse;
      } else if (isHp) {
        R0.position.set(0.01, -0.068 - 0.30 * (1 - dv), -0.36 + 0.06 * (1 - dv));
        H.syr.scale.setScalar(isBig ? 1.2 : 1.0);
        const jab = ss(0.22, 0.32, p), inject = ss(0.34, 0.82, p);
        R0.rotation.set(0.28 + 0.12 * jab, -0.25, 0.48 - 0.1 * jab);
        R0.position.y -= 0.02 * jab;
        H.plunger.position.y = 0.095 - 0.068 * inject;
        H.syrFluid.scale.y = Math.max(0.08, 1 - inject * 0.88);
        H.syrFluid.position.y = -0.047 * (1 - H.syrFluid.scale.y);
        const glow = (1.1 + 2.4 * (1 - inject * 0.3)) * pulse;
        H.syrGlow.color.setRGB((isBig ? 0.12 : 0.2) * glow, 1.0 * glow, (isBig ? 0.38 : 0.48) * glow);
        H.light.color.setHex(isBig ? 0x22d86a : 0x5eff8a); H.light.intensity = dv * (.056 + .112 * jab) * pulse;
      } else {
        R0.position.set(0.0, -0.072 - 0.30 * (1 - dv), -0.38 + 0.06 * (1 - dv));
        const open = ss(0.22, 0.44, p), surge = ss(0.32, 0.86, p);
        R0.rotation.set(0.28 + Math.sin(T * 2.2) * 0.02, Math.sin(T * 1.4) * 0.04, 0);
        H.wings[0].rotation.z = open * 0.65; H.wings[1].rotation.z = -open * 0.65;
        H.phxCore.rotation.y = T * (3 + surge * 10); H.phxCore.rotation.x = T * 2.2;
        const glow = (1.12 + 2.6 * surge) * pulse;
        H.phxGlow.color.setRGB(0.82 * glow, 0.42 * glow, 1.0 * glow);
        H.light.color.setHex(0xc47dff); H.light.intensity = dv * (.065 + .154 * surge) * pulse;
      }
      H.light.position.set(0,.04,.08).applyQuaternion(R0.quaternion).add(R0.position);
      if (crossed(pv.heal, p, 0.34)) ev.push('heal');
      if (crossed(pv.heal, p, 0.80)) ev.push('healDone');
    } else { this.heal.root.visible = false; this.heal.light.intensity = 0; }
    // Lower the muzzle while checking a casualty. A held rescue uses the
    // injector low and to the side so that the casualty stays in view.
    const aid=s.rescue>=0;
    st.attend=damp(st.attend||0,s.assist&&ads<.05&&!healOn&&reload<0?1:0,s.assist?11:28,dt);
    if(st.attend>.001){
      P.y-=.122*st.attend;P.x+=.033*st.attend;R.x-=.281*st.attend;
    }
    st.rescue=approach(st.rescue||0,aid?1:0,dt/(aid?.251:.169));
    let dressing=false;
    if(st.rescue>0&&!healOn&&!s.fired){
      const H=this.heal,u=st.rescue,p=aid?s.rescue:1,lift=ss(.3,1,u);
      const press=ss(.192,.31,p),ease=ss(.815,.962,p),flow=ss(.24,.868,p);
      gunDown=Math.max(gunDown,ss(0,.6,u));
      dressing=u>.3;
      healOn=dressing;
      H.root.visible=dressing;
      H.syr.visible=true;H.phx.visible=H.cell.visible=false;
      H.syr.scale.setScalar(1);
      H.root.position.set(-.141-.039*press+.032*ease,-.185-.286*(1-lift)-.031*press+.018*ease+.006*Math.sin(T*4.7),-.353-.061*press+.043*ease);
      H.root.rotation.set(-.19+.28*press-.175*ease,-.443,.707-.298*press+.068*Math.sin(T*2.16));
      H.plunger.position.y=.095-.068*flow;
      H.syrFluid.scale.y=1-.876*flow;
      H.syrFluid.position.y=-.047*(1-H.syrFluid.scale.y);
      const glow=1.78+.63*Math.sin(T*12);
      H.syrGlow.color.setRGB(.14*glow,glow,.603*glow);
      H.light.position.copy(H.root.position);H.light.color.setHex(0x5effb5);H.light.intensity=.073*lift;
    }
    // Lower the outgoing weapon before the model changes below frame.
    // A short upward settle finishes just as the buffered trigger can fire.
    if(swap>0 && st.hol<.025) {
      const e=lowering ? ss(1,.69,swap):ss(.232,.69,swap);
      const bounce=lowering?0:win(swap,.012,.146,.2,.378);
      P.y+=-.266*e+.007*bounce; P.z+=.071*e; P.x+=(lowering?.077:-.023)*e;
      R.x+=-.72*e+.024*bounce; R.z+=(lowering?-.49:.62)*e; R.y+=(lowering?-.15:.42)*e;
    }
    // ---- grenade / holster lowering
    const gm = st.gm;
    gunDown = Math.max(gunDown, ss(0, 0.5, gm), ss(0,.56,st.hol));
    if (gunDown > 0) { P.y -= 0.34 * gunDown; P.z += 0.06 * gunDown; R.x -= 0.75 * gunDown; R.z -= 0.25 * gunDown; }

    this.rig.position.copy(P);
    this.rig.rotation.set(R.x, R.y, R.z);
    this.rig.visible = gunDown < 0.985;

    // ---- grenade in hand
    const Gr = this.gren.root, gUp = ss(0.5, 1, gm) * (1 - st.hol)*(1-st.rescue);
    let grenVis = gUp > 0.002, wAimL = 0, openR = 0;
    if (grenVis) {
      const gp = Gr.position.set(0.133, -0.102, -0.346), gr = this._v2.set(0.20, -0.37, -0.34);
      gp.y -= 0.32 * (1 - gUp); gr.x -= 0.6 * (1 - gUp);
      gp.x += s1 * 0.012 * (wa + sa) - 0.02 * sp; gp.y -= c2 * 0.012 * (wa + sa * 1.6) + 0.03 * sp; gr.z += s1 * 0.04 * (wa + sa) + 0.3 * sp;
      gp.y += Math.sin(T * 1.7) * 0.0016 + this.bounce.x.x * 0.06; gp.x -= sw.x.y * 0.09; gr.x += sw.x.x; gr.y += sw.x.y; gr.z += sw.x.z;
      if (throwT >= 0) {
        const t = throwT;
        const wind = ss(0, 0.3, t) * (1 - ss(0.3, 0.42, t)), fwd = ss(0.3, 0.42, t) * (1 - ss(0.5, 0.75, t)), fol = ss(0.4, 0.55, t) * (1 - ss(0.6, 0.85, t));
        gp.x += 0.05 * wind - 0.07 * fwd - 0.1 * fol; gp.y += 0.13 * wind + 0.07 * fwd - 0.3 * fol; gp.z += 0.12 * wind - 0.25 * fwd - 0.05 * fol;
        gr.x += 0.8 * wind - 1.0 * fwd - 0.4 * fol; gr.z -= 0.3 * wind;
        const rise = ss(0.8, 1, t);
        gr.y-=.56*wind-.32*fwd;
        gp.z-=.015*wind;
        if (t >= 0.42 && t < 0.8) this.gren.body.visible = false;
        else { this.gren.body.visible = true; if (t >= 0.8) gp.y -= 0.3 * (1 - rise); }
        openR = ss(0.4, 0.46, t) * (1 - ss(0.8, 0.9, t));
        wAimL = win(t, 0.0, 0.2, 0.42, 0.62);
        if (crossed(pv.throwT, t, 0.42)) { ev.push('throw');  }
      } else this.gren.body.visible = true;
      Gr.rotation.set(gr.x, gr.y, gr.z);
    }
    if (s.frags===0) this.gren.body.visible=false;
    this.fingerRelease=4*openR*(1-openR);
    Gr.visible = grenVis;

    this.root.updateMatrixWorld(true);

    // The collimator lies on the camera ray, even when the sight housing recoils.
    if (isAR) {
      const r=G.reticle, inv=G.sightInverse.copy(G.root.matrixWorld).invert();
      const eye=this._v.setFromMatrixPosition(inv), dir=this._v2.set(0,0,-1).transformDirection(inv);
      const t=(-.0645-eye.z)/Math.min(-.001,dir.z);
      const x=eye.x+t*dir.x, y=eye.y+t*dir.y;
      const edge=Math.max(Math.abs(x)/.016,Math.abs(y-.112)/.013);
      r.visible=t>0 && edge<.94 && ads>.32;
      if(r.visible){
        r.position.set(x,y,-.0645);
        r.scale.setScalar(clamp((1-edge)*1.66,.35,1));
        r.material.opacity=ss(.32,.72,ads)*(1-ss(.72,.94,edge));
      }
    }
    // ================= hands
    const rList = [], lList = [];
    if (healOn) {
      rList.push([this.heal.rPress, 1, POSE.open]); lList.push([this.heal.lHold, 1, POSE.hold]);
    } else if (gm >= 0.5 && st.hol < 0.5) {
      rList.push([this.gren.rHold, 1 - openR, POSE.frag], [this.gren.rHold, openR, POSE.open]);
      lList.push([this.lowL, 1 - wAimL, POSE.relax], [this.aimL, wAimL, POSE.open]);
    } else {
      if (isAR) rList.push([G.rGrip, 1, POSE.grip]);
      else rList.push([G.rGrip, 1 - 0.65 * lev, POSE.grip], [G.rLever, 0.65 * lev, POSE.grip]);
      const wd = wLeftDefault * (1 - wFist);
      lList.push([G.lGuard, wd, POSE.guard]);
      for (const [o, w, ps] of lhand) lList.push([o, w * (1 - wFist), ps]);
      lList.push([this.fist, wFist, POSE.fist]);
    }
    // The support hand disengages, turns palm-first then meets the new grip.
    this.handSwap=0;
    if(swap>.153&&st.hol<.25&&!healOn&&gm<.4){
      const release=win(swap,.162,.472,.713,.981),turn=ss(.86,.27,swap);
      this.handSwap=swap;
      const o=this.running[1];
      o.position.set(-.121-.017*release-.016*turn,-.176-.042*release+.018*turn,-.331-.047*turn);
      basisQ([.53-.174*turn,.085+.294*turn,-.904],[.91,.064+.526*turn,.28],o.quaternion);
      o.updateMatrixWorld();
      for(const item of lList)item[1]*=1-release;
      lList.push([o,release,POSE.catch]);
    }
    if(st.hol>0&&!dressing){
      const stride=sat(st.move*.85),reach=ss(.26,1,st.hol);
      for(let j=0;j<2;j++){
        const obj=this.running[j],sd=j?-1:1, list=j?lList:rList;
        const pump=sd*stride*Math.cos(step-.14),lift=st.air*.025;
        obj.position.set(sd*(.166-.024*pump-.019*stride+.009*Math.cos(step*2)),
          -.232-.204*(1-reach)+.06*pump+.012*stride+.009*Math.sin(T*2.1+sd)+lift-.017*st.slide,
          -.337-.059*pump-.014*stride+.01*Math.cos(step-.4)*stride);
        basisQ([-sd*(.12+.15*pump),.62+.12*pump,-1],[-sd*.75,-.99-.22*pump,-.37],obj.quaternion);
        obj.updateMatrixWorld();
        const f=ss(.25,.7,st.hol);
        for(const item of list)item[1]*=1-f;
        const spread=sat(st.air*.78+st.slide*.85);
        list.push([obj,f*(1-spread),POSE.jog],[obj,f*spread,POSE.relax]);
      }
    }
    // Tactical commands are non-blocking. The weapon stays on the right
    // hand, and aiming or firing immediately recalls the other hand.
    const cast=s.cast;
    let phase=0,wave=0;
    if(cast&&s.time-cast.t<1.1){
      const {id,ult}=cast,jet=id===0&&!ult;
      phase=sat((s.time-cast.t)/(jet?.31:ult?.897:.624));
      if(ads>.14||healOn||reload>=0||insp>=0||punch>=0||swap>.072||grenVis||s.fired||s.mantle>.22)st.recall=cast;
      let amp=win(phase,0,.237,.614,1);
      if(st.recall===cast)amp=0;
      st.show=damp(st.show||0,amp,amp>.001?39:31,dt);
      wave=st.show;
      const o=this.castL;
      const flex=win(phase,.086,.391,.533,.931);
      const flick=ss(.133,.393,phase);
      const retract=ss(.63,1,phase);
      const touch=Math.sin(phase*Math.PI);
      if(!id){
        o.position.set(-.194+.043*touch,-.153+.054*flex,-.29-.086*flick+.027*retract);
        basisQ([.28,.42-.243*flick,-1],[.58,-.91,-.22],o.quaternion);
      }else if(id===1){
        o.position.set(-.195+.031*flex-.032*retract,-.139+.048*touch,-.331-.054*flex);
        basisQ([.412+.21*flick,.39-.23*flick,-.84],[.122,-.82,-.468],o.quaternion);
      }else{
        o.position.set(-.202+.043*flex,-.149+.031*touch,-.297-.121*flick+.036*retract);
        basisQ([-.239+.327*flick,.83-.28*flick,-.92],[.22,-.64,-.91],o.quaternion);
      }
      o.updateMatrixWorld(true);
      for(const item of lList)item[1]*=1-wave;
      lList.push([o,wave*(1-flex),id?POSE.hold:POSE.relax],[o,wave*flex,id===0?POSE.jog:id===1?POSE.signal:POSE.open]);
    }else st.show=0;
    const brake=this.trolley;
    brake.visible=false;
    if(s.cable?.w>.001){
      // Carry the detached ascender across the parapet. Once the rollers
      // close, the grip follows the actual cable in the world camera.
      const a=s.cable,l=a.l;
      const q=brake.hold.set(l.base.x-l.nx*.45,a.holdY,l.base.z-l.nz*.45).project(this.E.camera);
      const valid=q.z<1&&q.z>-.97;
      const align=valid?a.grab*(1-ss(.69,1.13,Math.abs(q.x)))*(1-ss(.68,1.16,Math.abs(q.y))):0;
      const carry=a.down?ss(.024,.248,a.t)*(1-ss(.55,.74,a.t)):0;
      const v=Math.max(align,carry);
      if(v>.008){
        const proj=this.E.vmCamera.projectionMatrix.elements;
        const latch=align/v,reach=ss(.13,.6,a.t);
        const x=valid?.364*q.x/proj[0]:0,y=valid?.364*q.y/proj[5]:0;
        brake.visible=true;
        brake.position.set(lerp(-.111+.083*reach,x,latch)-.246*(1-v),
          lerp(-.081+.081*reach,y,latch)-.246*(1-v),-.364+.046*(1-v)+.021*(1-latch));
        brake.rotation.set(-.129+.26*(1-latch),.074+.59*(1-latch),-.033+.008*Math.sin(T*28)-.574*(1-v)-.255*(1-latch));
        brake.updateMatrixWorld(true);
        const grip=ss(.005,.305,v);
        for(const item of lList)item[1]*=1-grip;
        lList.push([brake.left,grip,POSE.jog]);
      }
    }
    const elbowR = this._v.set(lerp(0.3, 0.18, ads), lerp(-0.45, -0.4, ads), lerp(0.05, 0.12, ads));
    this.solveHand(this.hands[0], rList, elbowR, 0);
    const elbowL = this._v.set(lerp(-0.24, -0.15, ads), lerp(-0.52, -0.46, ads), lerp(-0.14, -0.04, ads));
    this.solveHand(this.hands[1], lList, elbowL, this._arcL || 0);
    this.projector.update(this.hands[1],cast,phase,cast&&(cast.ult||cast.id)?wave:0);
    const handsVis = st.hol>.24 || !(gunDown >= .985 && !grenVis && !healOn);
    for (const h of this.hands) h.grp.visible = handsVis;

    // ================= effects
    this.updateFX(dt, G, isAR, ldx, ldy);

    // ammo counter / pips
    if (isAR) this.drawCounter(G, counterVal, cap, s.magOut?clamp((reload-.235)/.42,0,1):-1);
    else for (let i = 0; i < G.pips.length; i++) { const p = G.pips[i]; p.visible = i < cap; p.material = i < pipsVal ? this.pipOn : this.pipOff; }

    // fov
    const fov = lerp(54, G.fovAds, ads);
    if (Math.abs(fov - this.E.vmCamera.fov) > 1e-3) { this.E.vmCamera.fov = fov; this.E.vmCamera.updateProjectionMatrix(); }

    pv.reload = reload; pv.heal = heal; pv.inspect = insp; pv.punch = punch; pv.throwT = throwT;
    return ev;
  }

  solveHand(h, list, elbow, arc) {
    const pos = this._hp || (this._hp = V3()), q = this._hq || (this._hq = new THREE.Quaternion());
    const tp = this._tp || (this._tp = V3()), tq = this._tq || (this._tq = new THREE.Quaternion()), ts = this._ts || (this._ts = V3());
    const pose = this._pose; pose.fill(0);
    let W = 0;
    for (const [o, w, ps] of list) {
      if (w <= 1e-4) continue;
      o.matrixWorld.decompose(tp, tq, ts);
      W += w;
      if (W === w) { pos.copy(tp); q.copy(tq); } else { const t = w / W; pos.lerp(tp, t); q.slerp(tq, t); }
      const pp = ps || o.userData.pose || POSE.relax;
      for (let i = 0; i < 18; i++) pose[i] += pp[i] * w;
    }
    if (W <= 1e-4) { pos.set(0, -1, 0); q.identity(); for (let i = 0; i < 18; i++) pose[i] = POSE.relax[i]; W = 1; }
    else for (let i = 0; i < 18; i++) pose[i] /= W;
    pos.y -= arc;
    h.hand.position.copy(pos); h.hand.quaternion.copy(q);
    const sd = h.sd;
    const clench = sat((.16-this.trigT)*6.25);
    const release = this.fingerRelease||0;
    for (let i = 0; i < 4; i++) {
      const [b0, b1, b2] = h.fingers[i];
      if(sd<0 && this.handSwap>0){
        const t=this.handSwap, j=i*3;
        const spread=win(t,.16+.031*i,.393+.039*i,.69-.017*i,1-.032*i);
        for(let k=j;k<j+3;k++)pose[k]=lerp(POSE.guard[k],POSE.catch[k],spread);
      }
      const press=(i===0?.11:.047)*clench;
      const lag=i*.035*release*(sd>0?1:0);
      b0.rotation.set(-pose[i*3]-press-lag, -(i - 1.5)*pose[12]*sd,.04*sd*(1.5-i));
      b1.rotation.set(-pose[i*3+1]-press*.9-lag, 0, 0);
      b2.rotation.set(-pose[i * 3 + 2], 0, 0);
    }
    const [t0, t1, t2] = h.thumb;
    t0.rotation.set(-pose[14], pose[13] * sd, pose[15] * sd);
    t1.rotation.set(-pose[16], 0, 0); t2.rotation.set(-pose[17], 0, 0);
    // forearm aims at the elbow
    const d = this._v2.copy(elbow).sub(pos).normalize().applyQuaternion(this._q.copy(q).invert());
    h.fore.quaternion.setFromUnitVectors(this._zAxis || (this._zAxis = V3(0, 0, 1)), d);
    h.grp.updateMatrixWorld(true);
  }

  onFire(G, isAR, ads) {
    const rp = this.recP, rr = this.recR;
    if (isAR) {
      rp.v.z += lerp(0.5, 0.3, ads); rp.v.y += lerp(0.1, 0.04, ads); rp.v.x += rnd(-0.04, 0.04);
      rr.v.x += lerp(2.3, 0.75, ads); rr.v.z += rnd(-1, 1) * lerp(1.6, 0.5, ads); rr.v.y += rnd(-0.5, 0.5) * lerp(1, 0.35, ads);
      this.spawnCasing(G, false);
    } else {
      rp.v.z += lerp(1.35, 0.85, ads); rp.v.y += lerp(0.3, 0.12, ads);
      rr.v.x += lerp(7.2, 3.0, ads); rr.v.z += rnd(-1, 1) * lerp(2.4, 0.8, ads); rr.v.y += rnd(-1, 1) * 0.6;
      this.leverT = 0;
    }
    this.trigT = 0; this.flashT = 0;
    this.flashRoll = rnd(0, TAU); this.flashScale = rnd(0.85, 1.2);
    this.flashFront.rotation.z = rnd(0, TAU);
    this.root.updateMatrixWorld(true);
    const mp = G.muzzle.getWorldPosition(this._v2);
    for (let i = 0; i < (isAR ? 1 : 3); i++) {
      const sm = this.smoke[this.smoke.i = (this.smoke.i + 1) % this.smoke.length];
      sm.p.copy(mp); sm.v.set(rnd(-0.05, 0.05), rnd(0.05, 0.15), rnd(-0.25, -0.05)); sm.life = 0; sm.rot = rnd(0, TAU); sm.s = isAR ? rnd(0.025, 0.04) : rnd(0.05, 0.07);
      sm.max = isAR ? 0.6 : 1.0; sm.mesh.visible = true;
    }
  }

  spawnCasing(G, shell, live = false) {
    const pool = shell ? this.shells : this.brass;
    const c = pool[pool.i = (pool.i + 1) % pool.length];
    this.root.updateMatrixWorld(true);
    G.eject.getWorldPosition(c.p); G.eject.getWorldQuaternion(this._q2);
    c.v.set(rnd(1.1, 1.7), rnd(0.9, 1.5), rnd(-.28,.045)).multiplyScalar(shell ? 0.8 : 1).applyQuaternion(this._q2);
    c.w.set(rnd(-25, 25), rnd(-8, 8), rnd(10, 30));
    c.mesh.scale.setScalar(shell?.86:.87);
    c.mesh.quaternion.copy(this._q2); c.mesh.position.copy(c.p); c.life = 0; c.mesh.visible = true;
  }
  spawnDrop(G) {
    const d = this.drop;
    this.root.updateMatrixWorld(true);
    G.mag.matrixWorld.decompose(d.obj.position, d.obj.quaternion, d.obj.scale);
    d.p.copy(d.obj.position); d.v.set(rnd(-0.1, 0.1), -0.4, 0.1); d.w.set(rnd(-2, 2), rnd(-1, 1), rnd(-3, 3)); d.life = 0; d.obj.visible = true;
  }
  updateFX(dt, G, isAR, ldx, ldy) {
    // world-anchored particles counter-rotate with the camera look
    this._e.set(-ldy, ldx, 0, 'YXZ'); this._lookQ.setFromEuler(this._e);
    const lq = this._lookQ, hasLook = Math.abs(ldx) + Math.abs(ldy) > 1e-6;
    const g = 9.8;
    const phys = (c, maxLife) => {
      if (c.life > maxLife) return false;
      c.life += dt;
      if (hasLook) { c.p.applyQuaternion(lq); c.v.applyQuaternion(lq); }
      c.v.y -= g * dt; c.p.addScaledVector(c.v, dt);
      return c.life <= maxLife && c.p.y > -2;
    };
    for (const c of this.brass) { if (!c.mesh.visible) continue; if (!phys(c, 1.1)) { c.mesh.visible = false; continue; } c.mesh.position.copy(c.p); c.mesh.rotateX(c.w.x * dt); c.mesh.rotateY(c.w.y * dt); c.mesh.rotateZ(c.w.z * dt); }
    for (const c of this.shells) { if (!c.mesh.visible) continue; if (!phys(c, 1.2)) { c.mesh.visible = false; continue; } c.mesh.position.copy(c.p); c.mesh.rotateX(c.w.x * dt * 0.5); c.mesh.rotateY(c.w.y * dt); c.mesh.rotateZ(c.w.z * dt * 0.4); }
    for (const d of [this.drop]) {
      if (!d.obj.visible) continue;
      if (!phys(d, 1.0)) { d.obj.visible = false; continue; }
      d.obj.position.copy(d.p); d.obj.rotateX(d.w.x * dt); d.obj.rotateY(d.w.y * dt); d.obj.rotateZ(d.w.z * dt);
    }
    for (const sm of this.smoke) {
      if (!sm.mesh.visible) continue;
      sm.life += dt;
      if (sm.life > sm.max) { sm.mesh.visible = false; continue; }
      if (hasLook) sm.p.applyQuaternion(lq);
      sm.v.multiplyScalar(Math.exp(-2 * dt)); sm.v.y += 0.05 * dt;
      sm.p.addScaledVector(sm.v, dt);
      const t = sm.life / sm.max;
      sm.mesh.position.copy(sm.p); sm.mesh.rotation.set(0, 0, sm.rot + t * 0.6);
      sm.mesh.scale.setScalar(sm.s * (1 + 2.5 * t));
      sm.mesh.material.opacity = 0.55 * Math.pow(1 - t, 1.6) * Math.min(1, sm.life * 30);
    }
    // muzzle flash + light
    const fd = isAR ? 0.05 : 0.075, ft = this.flashT;
    const on = ft < fd && this.rig.visible;
    this.flash.visible = on;
    if (on) {
      const f = 1 - ft / fd;
      this.flash.rotation.z = this.flashRoll;
      this.flash.scale.setScalar(this.flashScale * (isAR ? 1 : 1.7) * (0.75 + 0.45 * f));
      this.flashMats[0].opacity = f; this.flashMats[1].opacity = f * f;
    }
    G.muzzle.getWorldPosition(this.light.position);
    this.light.position.z += 0.05;
    this.light.intensity = ft < 0.12 ? (isAR ? 0.5 : 1.1) * Math.exp(-ft * 45) : 0;
  }

  drawCounter(G,n,cap,load=-1) {
    n = Math.max(0, n | 0);
    const key = load<0?n+'/'+cap:'reload'+Math.floor(12*load);
    if (G.counter.last === key) return;
    G.counter.last = key;
    const g = G.counter.g, w = 128, h = 64;
    const low = n < 6, col = low ? '#ff4b3a' : '#70ebff';
    g.fillStyle = '#020a0d'; g.fillRect(0, 0, w, h);
    if(load>=0){
      // The two chevrons climb in step with the magazine, then return
      // to the live count on the same frame as the seating click.
      g.strokeStyle=g.fillStyle='#ffc45f';g.lineWidth=7;
      for(const y of [21,38]){
        const a=y-load*6;
        g.beginPath();g.moveTo(38,a+9);g.lineTo(64,a-3);g.lineTo(90,a+9);g.stroke();
      }
      g.fillRect(11,54,106*load,5);
      G.counter.tex.needsUpdate=true;
      return;
    }
    g.font = 'bold 50px Consolas, "Courier New", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = low ? 'rgba(255,75,58,0.12)' : 'rgba(112,235,255,0.1)'; g.fillText('88', w / 2, h / 2 - 5);
    g.fillStyle = col; g.shadowColor = col; g.shadowBlur = 3; g.fillText(String(Math.min(n, 99)).padStart(2, '0'), w / 2, h / 2 - 5); g.shadowBlur = 0;
    const f = cap ? Math.min(1, n / cap) : 0;
    g.globalAlpha = 0.2; g.fillStyle = col; g.fillRect(12, h - 9, w - 24, 4);
    g.globalAlpha = 0.9; g.fillRect(12, h - 9, (w - 24) * f, 4); g.globalAlpha = 1;
    G.counter.tex.needsUpdate = true;
  }
}
