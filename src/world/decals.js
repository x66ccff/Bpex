import {frame,range} from './assemblies.js';
// Signage/decal atlas: draws text & graphics into one canvas atlas and emits textured quads,
// shelves are packed by height and spill over to another texture when full.
import * as THREE from 'three';

export class Decals {
  constructor(size = 2048) {
    this.size = size;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = size;
    this.ctx = this.canvas.getContext('2d');
    this.shelves=[]; this.bottom=0; this.next=null;
    this.cache = new Map();
    this.pos = []; this.nrm = []; this.uv = []; this.col = [];
  }
  alloc(w, h) {
    let shelf=null;
    for (const row of this.shelves) if(row.x+w+4<=this.size && row.h>=h && (!shelf||row.h<shelf.h))shelf=row;
    if(!shelf && this.bottom+h+4<=this.size){
      shelf={x:2,y:this.bottom+2,h};this.shelves.push(shelf);this.bottom+=h+4;
    }
    if(!shelf)return null;
    const r={x:shelf.x,y:shelf.y,w,h};shelf.x+=w+4;
    return r;
  }
  region(key, w, h, draw) {
    if (this.cache.has(key)) return this.cache.get(key);
    const r = this.alloc(w, h), c = this.ctx;
    if(!r){
      const extra=this.next||(this.next=new Decals(this.size));
      const region=extra.region(key,w,h,draw);
      this.cache.set(key,region);
      return region;
    }
    c.save(); c.translate(r.x, r.y); c.beginPath(); c.rect(0, 0, w, h); c.clip();
    draw(c, w, h);
    c.restore();
    const S = this.size;
    const reg = { owner:this,u0: (r.x + 0.5) / S, v0: 1 - (r.y + h - 0.5) / S, u1: (r.x + w - 0.5) / S, v1: 1 - (r.y + 0.5) / S, aspect: w / h };
    this.cache.set(key, reg);
    return reg;
  }
  // standard sign styles
  text(str, { bg = '#1c2126', fg = '#f1ece2', font = '900 italic 120px Bahnschrift, "Arial Narrow", Impact, sans-serif', w = 512, h = 160, align = 'center', stripe = null, border = null, sub = null } = {}) {
    return this.region(`t:${str}:${bg}:${fg}:${w}:${h}:${stripe}:${sub}:${font}`, w, h, (c) => {
      if (bg) { c.fillStyle = bg; c.fillRect(0, 0, w, h); }
      if (stripe) { c.fillStyle = stripe; c.fillRect(0, 0, w * 0.06, h); }
      if (border) { c.strokeStyle = border; c.lineWidth = 6; c.strokeRect(6, 6, w - 12, h - 12); }
      c.fillStyle = fg; c.textBaseline = 'middle'; c.textAlign = align; c.font = font;
      const x = align === 'center' ? w / 2 : align === 'left' ? w * 0.1 : w * 0.92;
      c.fillText(str, x, sub ? h * 0.42 : h * 0.54, w * 0.86);
      if (sub) { c.font = '600 ' + Math.round(h * 0.17) + 'px Bahnschrift, Arial, sans-serif'; c.globalAlpha = 0.75; c.fillText(sub, x, h * 0.8, w * 0.86); c.globalAlpha = 1; }
      // grime
      for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(40,30,20,${Math.random() * 0.08})`; c.fillRect(Math.random() * w, Math.random() * h, Math.random() * 60, Math.random() * 30); }
    });
  }
  hazard(w = 512, h = 64) {
    return this.region('hazard' + w + h, w, h, (c) => {
      c.fillStyle = '#e7b416'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#1b1b1b';
      for (let x = -h; x < w + h; x += h) { c.beginPath(); c.moveTo(x, h); c.lineTo(x + h * 0.5, h); c.lineTo(x + h, 0); c.lineTo(x + h * 0.5, 0); c.fill(); }
      for (let i = 0; i < 30; i++) { c.fillStyle = `rgba(60,40,20,${Math.random() * 0.25})`; c.fillRect(Math.random() * w, Math.random() * h, Math.random() * 40, Math.random() * 10); }
    });
  }
  chevron(color = '#e0482a') {
    return this.region('chev' + color, 256, 256, (c, w, h) => {
      c.fillStyle = '#1e2328'; c.fillRect(0, 0, w, h);
      c.fillStyle = color;
      for (let k = 0; k < 2; k++) { const y = 40 + k * 80; c.beginPath(); c.moveTo(40, y + 60); c.lineTo(128, y); c.lineTo(216, y + 60); c.lineTo(216, y + 100); c.lineTo(128, y + 40); c.lineTo(40, y + 100); c.fill(); }
    });
  }
  logo() {
    return this.region('logo', 512, 512, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.fillStyle = '#e8452a';
      c.beginPath(); c.moveTo(40, 110); c.lineTo(170, 110); c.lineTo(256, 300); c.lineTo(342, 110); c.lineTo(472, 110); c.lineTo(300, 440); c.lineTo(212, 440); c.fill();
      c.fillStyle = '#f2eee6'; c.beginPath(); c.moveTo(186, 60); c.lineTo(326, 60); c.lineTo(296, 120); c.lineTo(216, 120); c.fill();
    });
  }
  // emit a quad using a builder transform matrix (local position, facing local +Z rotated by ry)
  quad(matrix, x, y, z, ry, w, h, reg, color = 0xffffff, rx = 0) {
    if(reg.owner!==this)return reg.owner.quad(matrix,x,y,z,ry,w,h,reg,color,rx);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
    if (matrix) m.premultiply(matrix);
    const n = new THREE.Vector3(0, 0, 1).transformDirection(m);
    const corners = [[-w / 2, -h / 2, reg.u0, reg.v0], [w / 2, -h / 2, reg.u1, reg.v0], [w / 2, h / 2, reg.u1, reg.v1], [-w / 2, -h / 2, reg.u0, reg.v0], [w / 2, h / 2, reg.u1, reg.v1], [-w / 2, h / 2, reg.u0, reg.v1]];
    if(frame)(this.spans??=[]).push([frame,this.pos.length]);
    const c = new THREE.Color(color);
    for (const [px, py, u, v] of corners) {
      const p = new THREE.Vector3(px, py, 0).applyMatrix4(m);
      this.pos.push(p.x, p.y, p.z); this.nrm.push(n.x, n.y, n.z); this.uv.push(u, v); this.col.push(c.r, c.g, c.b);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    const tex = new THREE.CanvasTexture(this.canvas);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.7, metalness: 0.05, transparent: false, alphaTest: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    if(this.spans)for(const [part,start] of this.spans){
      range(part,g.attributes.position,start,start+18);
      if(part.shell||part.kind==='house'||part.kind==='hangar'){
        const r=part.ranges.at(-1);
        r.geometry=g;r.material=mat;r.normal=g.attributes.normal;
        (r.indices??=[]).push(start/3,start/3+6);
      }
    }
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true;
    mesh.name = 'decals';
    if(this.next)mesh.add(this.next.build());
    return mesh;
  }
}
