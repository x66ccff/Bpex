import {feedMark,kitMark} from './feed.js';
import {manifest} from './manifest.js';
import {relief,tacticalKey} from './relief.js';
// Bpex 2D HUD rendered on a canvas overlay.
import * as THREE from 'three';
import {insignia} from './insignia.js';
import {clamp} from '../core/math.js';
import { G } from '../game/state.js';
import { LEGENDS, ORDNANCE, weaponSlot, equipped, EVO, TIERS, tierOf, PING_KINDS, SQUAD_COLORS, RING, RING_DPS } from '../game/defs.js';
import { squadsLeft, unitColor,blastDistance } from '../game/combat.js';
import { betweenMags } from '../game/player.js';
import { input } from '../core/input.js';
import { lineOfSight } from '../world/collision.js';

const FONT = 'Bahnschrift, "DIN Alternate", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif';
const RED = '#e8452a', WHITE = '#f2f2ef', GREY = '#a9aeb3', PANEL = 'rgba(16,18,21,0.62)', PANEL2 = 'rgba(16,18,21,0.82)';
const _v = new THREE.Vector3();
const TAU = Math.PI * 2;

// Build small masks once. Rasterizing a new gradient on the GPU canvas
// in the middle of the first impact can stall the following frames.
function mask(w,h,paint){
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  paint(c.getContext('2d',{willReadFrequently:true}),w,h);
  return c;
}
function band(rgb,stops){
  return mask(512,1,(ctx,w)=>{
    const g=ctx.createLinearGradient(0,0,w,0);
    for(const [u,a] of stops)g.addColorStop(u,'rgba('+rgb+','+a+')');
    ctx.fillStyle=g;ctx.fillRect(0,0,w,1);
  });
}

// Rasterize the coloured glow once. Only the opaque figures are typeset
// at screen resolution. A long burst can reuse the same ten masks.
function tallyLight(){
  const colors={'#ffffff':'#ff8757','#ffd260':'#ffb010','#ff4a3a':'#ff3829'};
  const light=['#a0eaff','#109bff','#b442ff','#ff2634'];
  for(let i=1;i<TIERS.length;i++)colors[TIERS[i].color]=light[i-1];
  for(const key in colors){
    const hue=colors[key];
    colors[key]=mask(960,96,g=>{
      g.font=`850 44px ${FONT}`;g.textBaseline='middle';g.textAlign='center';
      g.fillStyle=g.strokeStyle=g.shadowColor=hue;g.lineJoin='round';
      for(let j=0;j<10;j++){
        const x=48+j*96;
        g.shadowBlur=20;g.lineWidth=7;g.strokeText(j,x,48);
        g.shadowBlur=11;g.lineWidth=3.8;g.strokeText(j,x,48);
      }
    });
  }
  return colors;
}

export class HUD {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.resize(); addEventListener('resize', () => this.resize());
    this.headingBand=band('7,14,22',[[0,0],[.24,.34],[.5,.52],[.76,.34],[1,0]]);
    this.toastBand=band('14,16,18',[[0,0],[.2,.78],[.8,.78],[1,0]]);
    this.rims={};this.figures=tallyLight();
    this.incoming=mask(216,68,g=>{
      g.translate(108,34);g.scale(2,2);
      const f=g.createLinearGradient(0,-17,0,14);
      f.addColorStop(0,'#ff3c1700');f.addColorStop(.54,'#ff2316eb');f.addColorStop(1,'#fe180cff');
      g.fillStyle=f;
      g.beginPath();g.moveTo(-52,-10);g.quadraticCurveTo(0,-23,52,-10);
      g.lineTo(41,12);g.quadraticCurveTo(0,-.2,-41,12);g.fill();
      g.beginPath();g.moveTo(-39,11);g.quadraticCurveTo(0,-1,39,11);
      g.strokeStyle='#35080ae8';g.lineWidth=6.25;g.stroke();
      g.strokeStyle='#ff472c';g.lineWidth=3.57;g.stroke();
      g.fillStyle='#ffeacb';g.beginPath();g.moveTo(-16,3);g.lineTo(0,9.5);g.lineTo(16,3);g.fill();
    });
    this.mapImg = null; this.smooth = { hp: 100, sh: 100 };
  }
  resize() {
    const dpr = Math.min(devicePixelRatio, 2);
    this.w = innerWidth; this.h = innerHeight; this.dpr = dpr;
    this.c.width = this.w * dpr; this.c.height = this.h * dpr;
    this.contactRims=['#d63012','#fff2b7'].map(col=>mask(320,Math.min(640,Math.max(1,Math.round(320*this.h/Math.max(1,this.w)))),(g,w,h)=>{
      const f=g.createRadialGradient(w*.5,h*.48,Math.min(h*.18,w*.5),w*.5,h*.48,w*.56);
      f.addColorStop(0,'#0000');f.addColorStop(1,col);
      g.fillStyle=f;g.fillRect(0,0,w,h);
    }));
    this.s = Math.max(0.62, Math.min(1.5, Math.min(this.w / 1600, this.h / 900)));
  }
  // capture a top-down render of the arena for the minimap / big map
  captureMap(E) {
    const N = 1024, S = 360;
    const rt = new THREE.WebGLRenderTarget(N, N, { samples: 4 });
    const cam = new THREE.OrthographicCamera(-S / 2, S / 2, S / 2, -S / 2, 1, 600);
    cam.position.set(0, 300, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0);
    const fog = E.scene.fog; E.scene.fog = null;
    const vis = []; E.scene.traverse((o) => { if (o.userData.noMap && o.visible) { vis.push(o); o.visible = false; } });
    const tm = E.renderer.toneMapping; E.renderer.toneMapping = THREE.ACESFilmicToneMapping; E.renderer.toneMappingExposure = 0.9;
    const prevOut = E.renderer.outputColorSpace;
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    E.renderer.setRenderTarget(rt); E.renderer.setClearColor(0x6b5a48, 1); E.renderer.clear(); E.renderer.render(E.scene, cam);
    const px = new Uint8Array(N * N * 4);
    E.renderer.readRenderTargetPixels(rt, 0, 0, N, N, px);
    E.renderer.setRenderTarget(null); E.renderer.toneMapping = tm; E.scene.fog = fog; E.renderer.outputColorSpace = prevOut;
    for (const o of vis) o.visible = true;
    rt.dispose();
    const cv = document.createElement('canvas'); cv.width = cv.height = N;
    const cx = cv.getContext('2d'); const img = cx.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const si = ((N - 1 - y) * N + x) * 4, di = (y * N + x) * 4;
      let r = px[si], g = px[si + 1], b = px[si + 2];
      const l = 0.3 * r + 0.59 * g + 0.11 * b;
      r = l + (r - l) * 0.7; g = l + (g - l) * 0.7; b = l + (b - l) * 0.7;
      img.data[di] = Math.min(255, r * 1.05); img.data[di + 1] = Math.min(255, g * 1.02); img.data[di + 2] = Math.min(255, b); img.data[di + 3] = 255;
    }
    relief(img.data,N,S);
    cx.putImageData(img, 0, 0);
    // grid overlay
    cx.strokeStyle = 'rgba(255,255,255,0.07)'; cx.lineWidth = 1;
    for (let i = 0; i <= 12; i++) { const p = (i / 12) * N; cx.beginPath(); cx.moveTo(p, 0); cx.lineTo(p, N); cx.moveTo(0, p); cx.lineTo(N, p); cx.stroke(); }
    this.mapImg = cv; this.mapS = S;
  }
  // ---------- primitives ----------
  font(size, weight = 600) { this.g.font = `${weight} ${size}px ${FONT}`; }
  text(t, x, y, size, color = WHITE, align = 'left', weight = 600, shadow = true) {
    const g = this.g; this.font(size, weight); g.textAlign = align; g.textBaseline = 'middle';
    if (shadow) { g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillText(t, x + 1, y + 1.5); }
    g.fillStyle = color; g.fillText(t, x, y);
  }
  rect(x, y, w, h, c) { this.g.fillStyle = c; this.g.fillRect(x, y, w, h); }
  slant(x, y, w, h, c, k = 6) { const g = this.g; g.fillStyle = c; g.beginPath(); g.moveTo(x + k, y); g.lineTo(x + w, y); g.lineTo(x + w - k, y + h); g.lineTo(x, y + h); g.closePath(); g.fill(); }
  project(x, y, z) {
    _v.set(x, y, z).project(G.E.camera);
    return { x: (_v.x * 0.5 + 0.5) * this.w, y: (-_v.y * 0.5 + 0.5) * this.h, behind: _v.z > 1, z: _v.z };
  }
  // Align scissor edges to physical pixels. A fractional edge needs an
  // antialiasing mask again for each new map/compass draw on some GPUs.
  clip(x,y,w,h){
    const g=this.g,d=this.dpr;
    const l=Math.round(x*d),t=Math.round(y*d);
    g.beginPath();
    g.rect(l/d,t/d,(Math.round((x+w)*d)-l)/d,(Math.round((y+h)*d)-t)/d);
    g.clip();
  }
  // ---------- main ----------
  draw() {
    const g = this.g, P = G.player;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    this.c.style.opacity=G.clinch?Math.min(1,(1-G.clinch.age)*3.27):1;
    if (G.mode !== 'play' && G.mode !== 'paused') return;
    if (!P) return;
    const s = this.s;
    (this.occupied??=[]).length=0;
    const D = G.drop;
    this.signal=G.radio?.voiceUntil>G.t?G.A?.speechBars():null;
    if(G.pair){this.drawAction(s,G.pair);return}
    if(G.watch?.unit){
      this.drawSpectator(s);
      this.drawMinimap(s);this.drawCompass(s);this.drawTopRight(s);this.drawToasts(s);
      if(G.ui.map)this.drawBigMap(s);
      return;
    }
    if (D && D.phase === 'ship') { this.drawShip(s); this.drawTopRight(s); this.drawMinimap(s); this.drawToasts(s); if (G.ui.map) this.drawBigMap(s); return; }
    if (!D?.phase) this.armorEffects(s,P);
    this.drawWorldMarkers(s);
    if (!D?.phase) {
      this.drawCrosshair(s);
      this.drawGrenadeThreat(s);
      this.drawDmgNumbers(s);
      this.drawDamageDir(s);
      this.drawPrompts(s);
      if(!P.down){this.drawWeapon(s);this.drawAbilities(s)}
    } else this.drawDive(s);
    this.drawSquad(s);
    this.drawMinimap(s);
    this.drawCompass(s);
    this.drawTopRight(s);
    this.drawToasts(s);
    if (P.arc.length) this.drawArc();
    if (G.ui.wheel) this.drawPingWheel(s);
    if (G.ui.inv) this.drawInventory(s);
    if (G.ui.map) this.drawBigMap(s);
    if(!input.locked&&!input.touch&&G.mode==='play'&&!G.ui.inv&&!G.ui.map&&!D?.phase){
      const hint=P.outside||G.ring.closing?306:266;
      this.slant(28*s,hint*s,173*s,24*s,PANEL,5*s);
      this.text('点击画面锁定鼠标',114*s,(hint+12)*s,13*s,WHITE,'center');
    }
  }

  // ---------- crosshair & hit feedback ----------
  armorEffects(s,P) {
    const g=this.g,w=this.w,h=this.h,cx=w*.5,cy=h*.5;
    const restored=G.t-(P.restored??-8);
    const age=Math.min(G.t-P.evoAt,restored), hurt=G.t-(P.crackedAt??-9);
    if(age<1.84 || hurt<.52) {
      const sh=TIERS[tierOf(P.shieldMax)].color;
      const broke=hurt<.52;
      const t=broke?hurt/.52:Math.max(0,(age-.18)/1.66);
      const col=broke?'#ff7744':sh;
      g.save();
      g.globalAlpha=(broke?.67:.54)*Math.min(t*13,1)*(1-t);
      // Narrow peripheral reflection. The target stays clear.
      if(broke||P.shieldMax<125)for(const side of [1,-1]) {
        g.save();
        if(side<0){g.translate(w,0);g.scale(-1,1)}
        const width=Math.min(w*.16,(40+172*t)*s);
        const rim=this.rims[col]??=mask(192,1,(ctx,w)=>{
          const f=ctx.createLinearGradient(0,0,w,0);
          f.addColorStop(0,col);f.addColorStop(.21,col+'70');f.addColorStop(1,col+'00');
          ctx.fillStyle=f;ctx.fillRect(0,0,w,1);
        });
        g.drawImage(rim,0,0,width,h);
        for(let j=0;j<13;j++){
          const y=h*((j/13+(broke?t:-t)*.38+1)%1);
          this.slant(0,y,(9+13*Math.sin(j*2.7)**2)*s,17*s,col,5*s);
        }
        g.restore();
      }
      g.restore();
      if(!broke&&!P.down&&!this.compactArmor()){
        const x=32*s,y=h-240*s;
        g.save();g.globalAlpha=Math.min(1,t*10,(1-t)*6);
        this.slant(x,y,258*s,31*s,'#081323de',6*s);
        this.slant(x+3*s,y,6*s,31*s,col,5*s);
        this.text(age===restored?'处决成功  ·  生命护甲回满':P.evoLoot?'红甲已装备':'进化护甲  ↑  '+TIERS[tierOf(P.shieldMax)].name[0]+'甲',x+19*s,y+15*s,16*s,WHITE,'left',800);
        this.text(age===restored?'KO':P.shieldMax+'  上限',x+241*s,y+16*s,13*s,col,'right',800);
        g.restore();
      }
    }
    const f=P.fracture;
    if(!f||G.t-f.t>.33)return;
    const k=(G.t-f.t)/.33;
    g.save();g.translate(cx,cy);
    g.globalAlpha=(1-k)**1.12;
    for(let i=0;i<10;i++){
      const a=i*2.4,r=(18+(i%4*6+20)*(1-(1-k)**3))*s;
      g.save();g.rotate(a);
      g.fillStyle=i%3?f.color:WHITE;
      g.beginPath();g.moveTo(r,0);g.lineTo(r+10*s,2*s);g.lineTo(r+5*s,-3*s);g.fill();g.restore();
    }
    g.restore();
  }
  drawCrosshair(s) {
    const g = this.g, P = G.player, cx = this.w / 2, cy = this.h / 2;
    if(P.down){
      this.rect(cx-1.8*s,cy-1.8*s,3.6*s,3.6*s,WHITE);
      return;
    }
    const W = equipped(P);
    const hide = P.swap>.285 || P.ads > 0.8 || P.holster;
    if (!hide) {
      const a = 1 - P.ads;
      g.globalAlpha = a * 0.92;
      if (P.grenade) {
        if(!P.arc.length){this.rect(cx-1.3,cy-1.3,2.6,2.6,WHITE);}
      } else if(P.gun&&P.ordnance&&P.kit===3){
        const t=1-clamp(P.fireT/W.delay,0,1);
        g.lineWidth=2.38*s;
        for(const k of [-1,1]){
          g.strokeStyle=t<1?'#ff6a54':'#ffe4dc';
          g.beginPath();g.arc(cx,cy-7*s,25*s,Math.PI*.5+k*.244,Math.PI*.5+k*(.27+t*.596),k<0);g.stroke();
        }
        this.rect(cx-1.3,cy-1.3,2.6,2.6,'#fff2e9');
      } else if (P.gun === 1 && !P.ordnance) {
        const r = (30 + P.kick * 10 + P.speed * 0.6) * s;
        g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.8 * s;
        for (let i = 0; i < 4; i++) { const a0 = i * Math.PI / 2 + Math.PI / 4; g.beginPath(); g.arc(cx, cy, r, a0 - 0.32, a0 + 0.32); g.stroke(); }
        this.rect(cx - 1.5, cy - 1.5, 3, 3, WHITE);
      } else {
        const gap=(8.2+P.kick*8.7+P.speed*.53+(P.ground?0:6))*s,L=6.35*s;
        const h=Math.max(.612,.805*s);
        g.beginPath();
        for(let t=-1;t<=1;t+=2){
          g.moveTo(cx+t*gap,cy);g.lineTo(cx+t*(gap+L),cy);
          g.moveTo(cx,cy+t*gap);g.lineTo(cx,cy+t*(gap+L));
        }
        g.strokeStyle='rgba(0,0,0,.47)';g.lineWidth=2*h+1.18;g.stroke();
        g.strokeStyle=WHITE;g.lineWidth=2*h;g.stroke();
        const dot=Math.max(.8,s);
        this.rect(cx-dot,cy-dot,dot*2,dot*2,WHITE);
      }
      g.globalAlpha = 1;
    } else if (P.gun === 1 && P.ads > 0.45 && !P.grenade && !P.holster) {
      if(P.ordnance&&P.kit===2){
        // Elevation ladder for the 41 m/s low-velocity round.
        g.save();g.translate(cx,cy);
        g.lineWidth=1.9*s;g.strokeStyle=P.fireT>0?'#f37839':'#ffcb65';
        g.beginPath();g.arc(0,0,12*s,0,TAU);g.stroke();
        this.rect(-1.45*s,-1.45*s,2.9*s,2.9*s,'#ffe9bf');
        const focus=this.h*.5/Math.tan(G.E.camera.fov*Math.PI/360);
        for(const d of [10,20,30,40]){
          const t=d/41,y=focus*(9.5*(t+1/60)-.54)/41;
          const l=(d%20?6:10)*s;
          this.rect(-l-.95,y-.95,2*l+1.9,1.8*s+1.9,'#321b13aa');
          this.rect(-l,y,2*l,1.8*s,'#ffcf67');
          this.text(''+d,14*s,y,12*s,'#ffebbe');
        }
        g.restore();
      }else if(P.ordnance) {
        g.save();g.translate(cx,cy);
        const c=P.fireT>0?'#ff9460':'#85eeff';
        for(const k of [-1,1]){
          this.rect(k*34*s-7*s,-.84*s,14*s,1.68*s,c);
          for(let j=0;j<3;j++)this.rect(k*(47+8*j)*s,-2*s,1.3*s,4*s,c);
        }
        this.rect(-1.11*s,-1.11*s,2.22*s,2.22*s,c);
        g.restore();
      } else {
      // Bpex Precision Choke ADS reticle: contracts & turns electric cyan as choke charges
      const ch = P.choke || 0, r = (26 - 16 * ch) * s;
      g.strokeStyle = ch > 0.15 ? `rgba(${Math.round(255 - 200 * ch)},${Math.round(240 - 20 * ch)},255,0.92)` : 'rgba(255,255,255,0.75)';
      g.lineWidth = (1.6 + ch * 1.0) * s;
      for (let i = 0; i < 4; i++) { const a0 = i * Math.PI / 2 + Math.PI / 4; g.beginPath(); g.arc(cx, cy, r, a0 - 0.28, a0 + 0.28); g.stroke(); }
      if (ch > 0.85) { g.beginPath(); g.arc(cx, cy, 4 * s, 0, TAU); g.stroke(); }
    }
    }
    // The centre is the actual shot ray. The outer lines follow the
    // canted glass and recede with its rim, independent of render scale.
    if(!P.gun&&P.ads>.48&&G.VM.visible&&G.VM.rig.visible){
      const rifle=G.VM.guns[0],lens=rifle.reticle;
      if(rifle.root.visible&&lens.visible){
        const cam=G.E.vmCamera,r=Math.max(1.18,s*1.55);
        const m=lens.matrixWorld;
        _v.set(.005426,0,0).applyMatrix4(m).project(cam);
        const x=_v.x*cx/23,y=-_v.y*cy/23;
        _v.set(0,-.005426,0).applyMatrix4(m).project(cam);
        g.save();
        g.transform(x,y,_v.x*cx/23,-_v.y*cy/23,cx,cy);
        g.lineCap='round';
        g.beginPath();
        for(const a of [0,Math.PI]){
          g.moveTo(23*Math.cos(a-.221),23*Math.sin(a-.221));
          g.arc(0,0,23,a-.221,a+.221);
          const side=a?-1:1;
          g.moveTo(side*23,0);g.lineTo(side*29,0);
        }
        const w=clamp(1.19/Math.max(.25,this.dpr*Math.hypot(x,y)),1.52,2.06);
        g.globalAlpha=lens.ink*clamp((P.ads-.48)*4,0,1);
        for(let i=0;i<2;i++){
          if(i){
            // A range tick can sit on the target at medium distance.
            g.globalAlpha*=.677+.16*lens.ink;
            g.beginPath();
            g.moveTo(-3,22);g.lineTo(3,22);g.moveTo(-1.7,27);g.lineTo(1.7,27);
          }
          g.strokeStyle='#1a0e0cdc';g.lineWidth=w+2.04;g.stroke();
          g.strokeStyle='#ffa932';g.lineWidth=w;g.stroke();
        }
        g.restore();
        g.save();g.globalAlpha=(lens.point??0)*clamp((P.ads-.48)*4,0,1);
        g.beginPath();g.arc(cx,cy,r+Math.max(.914,s*1.12),0,TAU);g.fillStyle='#0d1016';g.fill();
        g.beginPath();g.arc(cx,cy,r,0,TAU);g.fillStyle='#fff7c2';g.fill();g.restore();
      }
    }
    // Four angled cuts. Contract, hold, then spring apart. Thin dark
    // gutters maintain the edges over bright terrain and armour sparks.
    const H=G.hit,close=H.kill?clamp((12-(H.range||0))/7,0,1)*P.ads:0;
    const age=G.clinch?Math.max(G.t-H.t,G.clinch.age*(.754+close*.145)):G.t-H.t;
    const life=H.kill?.358:H.crack?.26:.17;
    if(age<life&&!(H.dead&&H.t===P.restored&&P.lastShotT>=H.t)){
      const power=H.power||.75, k=age/life;
      const snap=Math.max(0,1-age/.046)**2;
      const far=clamp(((H.range||0)-5)/13,0,1)*P.ads;
      const gap=5.6+P.ads*(H.crack?7.53:4.77)+far*5.14+(H.kill?2+far*5.27+close*6.37:0)+snap*4.3*power+6*k*k;
      const size=(H.kill?11.9:H.head?10.4:6.48)+power*(3.7+snap*2.7)-k*k*3.9-far*(H.kill?3.68:2.37)-close*2.62-P.ads*(H.kill?1.32:1.93);
      g.save();g.translate(cx,cy);g.scale(s,s);
      g.globalAlpha=Math.min(1,(G.clinch?2.43:1.72)*(1-k));
      g.beginPath();
      for(let i=0;i<4;i++){
        g.moveTo(gap,gap);g.lineTo(gap+size,gap+size);
        if(H.dead||H.head){
          g.moveTo(gap+size+2.9,gap+size+2.9);
          g.lineTo(gap+size+5.37,gap+size+5.37);
        }
        g.rotate(Math.PI/2);
      }
      const w=1.67+power*1.04+(H.kill?.92:0)+snap*.6-far*(H.kill?.47:.38)-P.ads*.15;
      g.lineWidth=w+(H.dead?2.81:2.06);g.strokeStyle=H.dead?'#290c10ea':'#091121bc';g.stroke();
      g.lineWidth=w;g.strokeStyle=H.color;g.stroke();
      if(H.crack||H.kill&&far<.71){
        g.beginPath();
        for(let j=0;j<4;j++){
          const a=(j+.5)*Math.PI/2,z=(.35-.105*P.ads)*(1-k),r=24+P.ads*5+10*(1-(1-k)**3);
          g.moveTo(Math.cos(a-z)*r,Math.sin(a-z)*r);g.arc(0,0,r,a-z,a+z);
        }
        g.lineWidth=1.88;g.stroke();
      }
      g.restore();
    }
    if (P.reload >= 0) {
      const prog = 1 - P.reload/P.reloadTotal;
      g.lineWidth = 3*s; g.strokeStyle='rgba(0,0,0,.4)'; g.beginPath(); g.arc(cx,cy,26*s,0,TAU); g.stroke();
      g.strokeStyle = WHITE; g.beginPath(); g.arc(cx,cy,26*s,-Math.PI/2,-Math.PI/2+TAU*prog); g.stroke();
      const ready=P.gun?(P.ordnance?prog<.52?'换芯中':P.reloadEmpty&&prog<.86?'闭锁中':'举枪中':'逐发装填'):prog<.655?'装填中':P.reloadEmpty&&prog<.805?'上膛中':'举枪中';
      this.text(ready,cx,cy+46*s,14*s,WHITE,'center');
    } else if (P.climb?.load||P.shove?.load) {
      const k=Math.max(.837,s),y=cy+this.h*.196;
      this.slant(cx-54*k,y-13*k,108*k,26*k,'#08121dd6',5*k);
      this.text(P.climb?'翻越后装填':'起身后装填',cx,y,15*k,'#ffce86','center',700,false);
    } else if (!P.grenade && !P.holster && !W.loose && P.ammo[P.gun] <= Math.ceil(equipped(P).cap * 0.15)) {
      this.text(P.ammo[P.gun] === 0 ? '[R] 装填' : '弹药不足  [R]', cx, cy + 46 * s, 13 * s, P.ammo[P.gun] === 0 ? RED : '#ffc04a', 'center');
    }
  }
  drawDamageDir(s) {
    const g = this.g, P = G.player, cx = this.w / 2, cy = this.h / 2;
    // Refresh repeated hits in one narrow sector. Keep the other sides
    // of a crossfire distinct even while the player turns.
    G.dirHits=G.dirHits.filter((d,i,hits)=>d.t>G.t&&
      !hits.some((h,j)=>j>i&&Math.cos(h.a-d.a)>.979));
    if(!G.dirHits.length)return;
    g.save();g.globalCompositeOperation='destination-over';
    for(const d of G.dirHits){
      const a=Math.PI+P.yaw-d.a,x=Math.sin(a),z=Math.cos(a);
      const k=Math.min(1,(d.t-G.t)/.52),hit=clamp(1-(G.t-d.start)/.154,0,1);
      const home=this.h*(.199+.086*x*x+(z>0?.026:.046)*z);
      let best=home,scale=s,score=Infinity;
      for(const f of [s,s*.73,s*.562]){
        const rw=f*(49*Math.abs(z)+14*Math.abs(x)),rh=f*(49*Math.abs(x)+14*Math.abs(z));
        for(const offset of [0,17,-17,33,-33,50,-50,68,-68,86,105,127,-85]){
          const r=home+offset*s;
          if(r<this.h*.119||r>this.h*.389||-z*r+rh>this.h*.211&&Math.abs(x)*r-rw<this.h*.092)continue;
          let cost=Math.abs(offset)*.022+(s-f)*3.74;
          for(const o of this.occupied){
            const dx=rw+o.w+(o.call?26*s:0)-Math.abs(cx+x*r-o.x-(o.call?25*s:0));
            const dy=rh+(o.danger?o.h*.81:o.h)-Math.abs(cy-z*r-o.y);
            if(dx>0&&dy>0)cost+=Math.min(dx,dy);
          }
          if(cost<score){score=cost;best=r;scale=f}
          if(!score)break;
        }
        if(score<1.36)break;
      }
      g.save();g.translate(cx,cy);g.rotate(a);
      g.globalAlpha=k*(.89+.11*hit);
      g.drawImage(this.incoming,-54*scale,-best-17*scale,108*scale,34*scale);g.restore();
    }
    g.restore();
  }
  vitals(u,x,y,w,s){
    if(u.down){
      // Do not make a knock look like the opponent just healed to full.
      const f=Math.max(.792,s),cx=x+w/2,cy=y+4*s;
      this.slant(cx-33*f,cy-10*f,66*f,20*f,'#22150def',5*f);
      const g=this.g;
      g.save();g.translate(cx-17*f,cy-4*f);g.scale(f,f);
      g.strokeStyle='#ffaf4c';g.lineWidth=2.3;
      g.beginPath();
      for(const t of [0,5]){g.moveTo(-5,t);g.lineTo(0,t+4);g.lineTo(5,t)}
      g.stroke();g.restore();
      this.text('倒地',cx+8*f,cy+f,14*f,'#ffe4b4','center',850,false);
      if(u.hp<100)this.rect(cx-30*f,cy+9*f,56*f*clamp(u.hp/100,0,1),2.4*f,'#ff8658');
      return;
    }
    this.rect(x-1,y-1,w+2,9*s+2,'rgba(0,0,0,0.55)');
    this.rect(x,y,w*u.shield/(u.shieldMax||1),3.5*s,TIERS[tierOf(u.shieldMax)].color);
    this.rect(x,y+4*s,w*clamp(u.hp,0,100)/100,3.5*s,'#f2f2f2');
  }
  // In a tight group, keep the order across the frame. Reserve the lowest
  // lane for the impact nearest the reticle when the group was hit. Recapturing
  // that priority every frame would make adjacent values flicker while turning.
  arrangePairs(s){
    const marks=this.barPairs;
    if(!marks||marks.length<2)return;
    marks.sort((a,b)=>a.x-b.x);
    for(let i=0;i<marks.length;){
      let j=i,f=i,gap=Infinity,top=marks[i].y;
      while(++j<marks.length){
        const a=marks[j],dx=a.x-marks[j-1].x;
        if(dx>62*s||Math.abs(a.y-marks[i].y)>49*s)break;
        top=Math.min(top,a.y);gap=Math.min(gap,dx);
        const last=marks[f].hit;
        if(a.hit.t>last.t||a.hit.t===last.t&&a.hit.aim<last.aim)f=j;
      }
      if(j>i+1){
        const levels=gap<29*s&&j-i>2?3:2;
        const anchor=marks[f].x;
        // Three short lanes only when two ordinary lanes cannot fit. Keep
        // a common baseline instead of shifting individual pairs at the scope.
        const eye=this.h*(.424-.116*clamp((G.player.ads-.26)*1.42,0,1));
        let base=top-38*s;
        if(Math.abs(anchor-this.w*.5)<this.h*.242)base=Math.min(base,eye);
        for(const sign of [-1,1]){
          let x=anchor;
          for(let k=f;k>=i&&k<j;k+=sign){
            const a=marks[k];
            x=sign<0?Math.min(x,a.x):Math.max(x,a.x);
            a.place=x;
            a.main=k===f;
            a.lift=base-((k-f+24)%levels)*49*s;
            x+=sign*75*s/levels;
          }
        }
      }
      i=j;
    }
  }
  drawDmgNumbers(s) {
    const g=this.g,t=G.t,visible=this.occupied;
    G.dmgNums=G.dmgNums.filter(d=>t-d.t<1.05);
    this.arrangePairs(Math.max(.71,s));
    let latest=-1;
    for(const d of G.dmgNums)latest=Math.max(latest,d.t);
    g.save();
    g.lineJoin='round';g.lineCap='round';
    for(const d of G.dmgNums){
      const age=t-d.t,p=this.project(d.x,d.y,d.z);
      if(p.behind||p.x<0||p.x>this.w||p.y<0||p.y>this.h)continue;
      const k=Math.max(0,(age-.28)/.77);
      const sx=Math.max(s,.71),burst=d.n>1,broken=d.crack===d.t&&age<.53;
      const pop=1+.31*Math.exp(-age*14)*Math.cos(25*age),numSize=sx;
      this.font((d.head?27:24)*sx*pop,850);
      const label=String(Math.round(d.v)),w=g.measureText(label).width;
      // Keep the full group centered over its own bar even as the total grows.
      const left=broken?20:0,right=burst?(d.n>9?40:32):0;
      const pair=this.barPairs?.find(o=>o.hit===d);
      const crowded=d.group||=G.dmgNums.length>1;
      const hw=Math.max(crowded?28:0,label.length*(d.head?8:7.15)+3+(left+right)*.5)*sx;
      const hh=(pair?23:burst?18:15)*sx,rowH=(pair?49:38)*sx;
      const bar=pair||visible.find(o=>o.hp&&o.hp===d.target?.name&&Math.abs(o.x-p.x)<31*s);
      const shoulder=crowded?0:clamp((this.w*.742-p.x)/(this.w*.105),-1,1)*(34+6*k)*s;
      let x=clamp(pair?.place??p.x+shoulder,hw,this.w-hw);
      let y=p.y-(32+12*Math.min(1,(t-d.born)*6)+k*27)*s;
      if(pair)y=Math.min(y,p.y-(43+7*k)*sx);
      else if(bar)y=Math.min(y,bar.y-10*s-19*sx);
      const center=this.w*.5;
      const near=clamp(2-Math.abs(x-center)/(84*s),0,1);
      if(near)y=Math.min(y,this.h*.5-58*s+(1-near)*108*s);
      if(!G.player.gun&&Math.abs(x-center)<this.h*.24){
        const sight=clamp((G.player.ads-.26)*1.42,0,1);
        const rim=clamp((Math.abs(x-center)/this.h-.16)/.08,0,1);
        y=Math.min(y,this.h*(.424-.116*sight+rim*rim*.26));
      }
      if(pair?.lift!=null)y=pair.lift-5*k*sx;
      y=Math.max(67*s,y);
      let lane=0;
      if(visible.length){
        let cost=Infinity,bx=x,by=y;
        for(let dy=0;dy<=6&&dy*rowH<cost;dy++){
          const pos=y-dy*rowH;
          if(pos<58*s)break;
          const row=visible.filter(o=>Math.abs(o.y-pos)<hh+((pos>o.y?o.below:o.above)??o.h)+1);
          const tryAt=u=>{
            const score=dy*rowH+1.15*Math.abs(u-x)+(crowded?2.18:.348)*Math.abs(u-(pair?.place??p.x))+(d.lane!=null&&d.lane!==dy?26*sx:0);
            if(score>=cost||u<hw||u>this.w-hw||Math.abs(u-this.w*.5)<82*s&&Math.abs(pos-this.h*.5)<48*s)return;
            if(row.some(o=>Math.abs(o.x-u)<o.w+hw))return;
            bx=u;by=pos;cost=score;lane=dy;
          };
          tryAt(x);
          if(cost<=.35*Math.abs(x-p.x))break;
          for(const o of row){
            tryAt(o.x-o.w-hw-2);tryAt(o.x+o.w+hw+2);
          }
        }
        x=bx;y=by;
      }
      d.lane=lane;
      visible.push({x,y,w:hw,h:hh,damage:true});
      const stale=latest-d.t>.026?clamp((age-.04)*5.4,0,1):0;
      // A held trigger can move off the target before this tally expires.
      // Forget only its visual emphasis, never its effective damage.
      if((G.player.fireNo||0)-d.fireNo>=2&&latest<=d.t)d.faded??=t;
      const cold=d.faded==null?0:clamp((t-d.faded+.019)*7.35,0,1);
      const intensity=Math.min(pair?.main===false?.847:1,1-.428*stale,1-.72*cold);
      g.globalAlpha=intensity;
      if(pair)this.vitals(d.target,x-21*sx,y+18*sx,42*sx,.83*sx);
      g.globalAlpha=intensity*Math.min(1,(1-k)*2.65);
      // Only draw a leader when the normal association with a bar is lost.
      if(G.dmgNums.length>1&&(pair?.main||(pair?.main==null&&(Math.abs(x-p.x)>16*s||p.y-y>87*s)))){
        const end=Math.min(y+hh+48*sx,p.y-10*s,!pair&&bar?bar.y-8*s:Infinity);
        if(end>y+hh+7*sx&&Math.abs(p.x-center)+Math.abs(end-this.h*.5)>35*s){
          g.save();g.globalCompositeOperation='destination-over';
          g.beginPath();g.moveTo(x,y+hh+1);g.lineTo(p.x,end);
          g.lineWidth=1.45*sx;g.strokeStyle=d.color+'bf';g.stroke();
          g.lineWidth=3*sx;g.strokeStyle='#06121b99';g.stroke();g.restore();
        }
      }
      x-=(right-left)*sx*.5;
      g.textAlign='center';g.textBaseline='middle';
      const fade=g.globalAlpha,heat=Math.exp(-age*7.8),rise=clamp(1-age/.918,0,1);
      const dz=(d.head?27:24)*numSize*pop*96/44;
      const mask=this.figures[d.color]||this.figures['#ffffff'];
      const dx=w/label.length;
      g.globalAlpha=fade*(1-cold)*Math.min(1,.34*rise+.768*heat+(broken?.157:0));
      for(let i=0;i<label.length;i++){
        g.drawImage(mask,96*label[i],0,96,96,x-w*.5+(i+.5)*dx-dz*.5,y-dz*.5,dz,dz);
      }
      g.globalAlpha=fade;
      g.lineWidth=3.53*sx;g.strokeStyle='#031021ee';g.strokeText(label,x,y);
      g.fillStyle=d.color;g.fillText(label,x,y);
      g.globalAlpha=fade*(.113+.523*heat);
      g.fillStyle='#fff';g.fillText(label,x,y);
      g.globalAlpha=fade;
      if(broken){
        // The total persists, but the break symbol belongs to that round only.
        g.save();g.translate(x-w/2-12*sx,y);g.scale(sx,sx);
        for(const sign of [-1,1]){
          g.save();g.translate(sign*(1.1+Math.min(1,(t-d.crack)*8)*1.1),sign*1);
          g.beginPath();g.moveTo(0,-7);g.lineTo(sign*6,-5);g.lineTo(sign*5,2);g.lineTo(0,7);
          g.lineTo(sign*1,1);g.lineTo(-sign,-1);g.closePath();
          g.strokeStyle='#091426';g.lineWidth=2;g.stroke();g.fillStyle=d.armor;g.fill();g.restore();
        }
        g.restore();
      }
      if(d.n>1){
        const span=clamp(w/s+1,25,56)*s;
        if(!pair){this.rect(x-span/2,y+15*s,span,3*s,'#051221d1');
        this.rect(x-span/2,y+15*s,span*(1-age/1.05),1.7*s,d.color);}
        this.font(Math.max(11.5,14.85*numSize),800);g.textAlign='left';g.lineWidth=3.2*sx;
        const mark=d.n+'次';
        g.strokeText(mark,x+w/2+4*sx,y+4*sx);g.fillStyle='#f3f7ff';g.fillText(mark,x+w/2+4*sx,y+4*sx);
      }
    }
    g.restore();
  }
  compactArmor(){
    return G.radio?.until>G.t||G.player.summaryUntil>G.t;
  }
  // All heights here are shared with the final draw calls. Reserve the
  // newest receipt before a delayed combo pulse reaches the screen.
  stackScale(s){
    return Math.min(Math.max(.776,s),this.w/927,this.h/677);
  }
  stackBase(s,k){
    return Math.min(this.h*.685,this.h-264*s-18*k);
  }
  mapScale(s){
    return Math.min(s,this.h/868);
  }
  // ---------- world markers ----------
  drawWorldMarkers(s) {
    const g = this.g, P = G.player, cam = G.E.camera;
    (this.barPairs??=[]).length=0;
    // Preserve the line of fire when two squadmates and a target share a bearing.
    const tags=[];
    const k=this.stackScale(s),m=this.mapScale(s);
    const heads=[];
    for(const v of G.my){
      if(v===P||!v.alive||!v.char?.root.visible)continue;
      const head=v.char.headWorld(_v);
      const d=Math.hypot(head.x-P.x,head.y-P.y-P.eye,head.z-P.z);
      const pos=this.project(head.x,head.y,head.z);
      if(pos.behind||d<.2)continue;
      pos.r=Math.min(76*s,.096*this.h*cam.projectionMatrix.elements[5]/d)+3*s;
      heads.push(pos);
    }
    let count=0;
    if(P.summaryUntil>G.t)for(const r of P.receipts)if(G.t-r.at<2.65)count++;
    const w=this.w,h=this.h,cx=w*.5,cy=h*.5;
    G.my.forEach((u,i)=>{
      if(u===P||!u.alive)return;
      const dx=u.x-P.x,dz=u.z-P.z,dy=u.y-P.y,d=Math.hypot(dx,dy,dz);
      const kneel=u.char?.s.down??(u.down?1:0);
      const p=this.project(u.x,u.y+2.16-kneel,u.z);
      const side=dx*Math.cos(P.yaw)-dz*Math.sin(P.yaw);
      const front=-dx*Math.sin(P.yaw)-dz*Math.cos(P.yaw);
      const a=Math.atan2(side,front);
      const col=u.down?'#ff6848':SQUAD_COLORS[i];
      const talk=G.radio?.speaker===u&&G.radio.voiceUntil>G.t;
      const short=w<1480*s,back=front<0&&Math.abs(side)<-.52*front;
      const dist=Math.round(d)+'m'+(dy>3?' ↑':dy<-3?' ↓':'');
      const tick=u.down?'  '+Math.max(0,Math.ceil(u.downUntil-G.t))+'s':'';
      let x=p.x,y=p.y-16*s;
      const middle=this.project(u.x,u.y+1.02-.5*kneel,u.z);
      const visible=!middle.behind&&middle.x>0&&middle.x<w&&middle.y>0&&middle.y<h;
      if(visible) {
        x=Math.min(w-74*s,Math.max(74*s,middle.x));
        y=Math.max(82*s,Math.min(y,middle.y-35*s));
      }
      const edge=!visible&&(p.behind||x<76*s||x>w-76*s||y<70*s||y>h-118*s);
      const trail=(this.tagSide??=[])[i];
      if(edge) {
        // Sweep the rear arc across the lower sight rather than
        // teleporting a name between margins at exactly 180 degrees.
        // A cramped view has no continuous route between the receiver
        // and the sight. Keep a short turn at the margin on its entry side.
        const keep=short&&trail?.u===u&&front<0&&Math.abs(side)<-.368*front;
        const left=keep?trail.x<cx:side<0;
        x=front<0&&!short?clamp(cx+Math.sin(a)*w*.689,83*s,w-83*s):left?83*s:w-83*s;
        y=cy-Math.cos(a)*h*.21;
        if(front>0&&!p.behind){
          const side=clamp((Math.abs(p.x-cx)-cx)/(.41*w),0,1);
          y+=(clamp(p.y-16*s,82*s,h-122*s)-y)*(1-side);
        }
        if(front>0&&Math.abs(a)<.46){x=cx+Math.sin(a)*w*.72;y=p.y<cy?128*s:h-158*s}
      } else {
        if(Math.abs(x-cx)<98*s&&Math.abs(y-cy)<92*s)y=cy-104*s;
        if(x<266*s&&y<285*s)x=284*s;
      }
      const pg=G.ping;
      if(pg&&pg.until>G.t&&!edge){
        const a=pg.target?.alive?pg.target:pg;
        const q=this.project(a.x,a.y+(a===pg?.6:2.4),a.z);
        if(!q.behind&&Math.abs(x-q.x)<97*s&&Math.abs(y-q.y)<48*s)y=q.y-56*s;
      }
      const label=u.name+(edge&&back?'  后 ':'  ')+dist+tick;
      const bw=this.measure(label,13*s)+32*s,bh=23*s;

      if(visible&&!u.down&&d<3.9&&p.y<96*s&&middle.y<cy+58*s){
        x=Math.max(74*s,Math.min(w-74*s,middle.x+(middle.x>cx?-1:1)*Math.min(147*s,279*s/d)));
        y=Math.max(92*s,middle.y-52*s);
      }
      // Place labels *after* the near-camera and ping adjustments. Only
      // move the label, keep the triangle on the true heading.
      const half=bw*.5+(edge?19:6)*s;
      x=clamp(x,half+6*s,w-half-6*s);
      let high=80*s,low=h-122*s;
      if(x-half<231*m)high=(P.outside||G.ring.closing?303:265)*m+16*s;
      const rear=edge&&front<0;
      const pad=rear&&!short?bw*.5+3*s:half;
      const card=rear?Math.max(390*s,34*s+(P.receipts?.[0]?.bonus?486:392)*k):472*s;
      let floor=h-(G.radio?.until>G.t?278:229)*s;
      if(count)floor=Math.min(floor,this.stackBase(s,k)-k*(count===3?79:count===2?52:21)-16*s);
      if(x-half<card)low=floor;
      if(x+half>w-386*s){
        low=Math.min(low,h-165*s);
        const size=Math.max(s,Math.min(.82,w/1024));
        if(x+half>w-30*s-264*size)high=Math.max(high,(G.king?126:90)*s+30*size*G.killfeed.length);
      }
      const rail=h*.609,it=P.interact;
      const ui=Math.min(Math.max(s,.842),w/865,h/531);
      const startX=Math.min(cx+h*.359,w-355*ui);
      const prompt=it&&x+half>startX;
      const reserve=it?(it.progress||P.ads<=.19&&G.t-P.lastShot>=.422&&P.reload<0?28:16)*ui+17*s:0;
      // Project onto available intervals directly, avoiding several pixels
      // of jitter as the next frame changes the spacing between two tags.
      const t=tags[0],gap=30*s;
      // Reserve a pair of slots before choosing a side of the E prompt.
      // On short screens there is room for only one name on either side.
      if(rear&&!short){
        // The rear lane bends before the prompt and the lower-left
        // notification stack. Keep both roles ordered through each bend.
        const reach=Math.max(16*s,cx-card-half-5*s);
        const bend=clamp((cx-x)/reach,0,1);
        const right=clamp((x-cx)/Math.max(16*s,startX-half-cx-5*s),0,1);
        const off=i===1?gap:0;
        const mid=h*.635;
        const target=mid-Math.max(0,mid-floor)*bend-
          (it?Math.max(0,mid-rail+reserve)*right:0);
        // Ease into the rear lane when crossing either shoulder.
        y+=(target-off-y)*clamp(-front*2.16/(Math.abs(side)+.001),0,1);
        if(t&&Math.abs(t.x-x)<t.pad+pad+9*s&&t.y+gap<=low)y=Math.max(y,t.y+gap);
      }
      if(edge&&x>cx&&(!rear||short||-front<Math.abs(side)*.464)){
        const ceiling=Math.min(low,prompt?rail-reserve:low);
        if(prompt&&ceiling-high<gap*2.44&&rail+reserve<=low){
          if(i===1)low=Math.max(high,ceiling);
          else high=rail+reserve;
        }else if(ceiling-high>=gap){
          low=ceiling;
          if(i===1)low-=gap;
          else if(t&&t.x>cx&&t.y+gap<=low)high=Math.max(high,t.y+gap);
        }
      }
      const above=pos=>pos.y-pos.r-15*s;
      const free=v=>v>=high&&v<=low&&(!prompt||Math.abs(v-rail)>=reserve-.01)&&
        !heads.some(pos=>Math.abs(x-pos.x)<half+pos.r&&v>above(pos)+.01&&v<pos.y+pos.r+15*s-.01)&&
        (!t||Math.abs(x-t.x)>=pad+t.pad||Math.abs(v-t.y)>=gap-.01);
      if(edge&&trail?.u===u&&Math.abs(x-trail.x)<w*.16&&(!rear||short)){
        const step=Math.max(1,h*(G.dt||1/60)*.46);
        y=clamp(y,trail.y-step,trail.y+step);
      }
      const aim=clamp(y,high,low);
      if(free(aim))y=aim;
      else{
        let score=Infinity;
        const book=v=>{
          const d=Math.abs(v-aim);
          if(d<score&&free(v)){score=d;y=v}
        };
        for(const pos of heads){
          book(above(pos));book(pos.y+pos.r+15*s);
        }
        book(high);book(low);
        if(t){book(t.y-gap);book(t.y+gap)}
        if(prompt){book(rail-reserve);book(rail+reserve)}
        if(score===Infinity){
          // A short window may leave room for one label between map and
          // receipts. Use the adjacent column, keeping the facing arrow.
          x=x<cx?Math.max(235*m+half,t?t.x+t.half+half:0):Math.min(w-272*s-half,t?t.x-t.half-half:w);
          y=clamp(aim,80*s,low);
        }
      }
      const tag=trail?.u===u?trail:(this.tagSide[i]={u});
      tag.x=x;tag.y=y;tag.half=half;tag.pad=pad;
      tags.push(tag);
      if(!edge)this.occupied.push({x,y,w:bw*.54,h:bh*.57,marker:true});
      g.save();
      if(!u.down&&!talk)g.globalAlpha=edge?.92:P.ads>.62?.68:.9;
      if(!edge&&!p.behind&&p.y>65*s&&p.y<h-110*s){
        const ty=p.y-3*s;
        if(Math.abs(y+13*s-ty)>9*s&&Math.hypot(p.x-cx,ty-cy)>43*s){
          g.beginPath();g.moveTo(x,y+10*s);g.lineTo(p.x,ty);g.strokeStyle=col+'b0';g.lineWidth=s;g.stroke();
        }
        if(Math.hypot(p.x-cx,ty-cy)>30*s){
          g.fillStyle=col;g.beginPath();g.moveTo(p.x-5*s,ty);g.lineTo(p.x+5*s,ty);g.lineTo(p.x,ty+5*s);g.fill();
        }
      }
      if(visible&&d<3.9&&Math.abs(x-middle.x)>75*s){
        g.beginPath();g.moveTo(x,y+3*s);
        g.lineTo(middle.x+(x>middle.x?1:-1)*52*s,y+14*s);
        g.strokeStyle=col+'c7';g.lineWidth=1.28*s;g.stroke();
      }
      const left=x-bw*.5;
      this.slant(left,y-bh*.5,bw,bh,u.down?'#450e12eb':'#081520c7',5*s);
      this.slant(left+4*s,y-bh*.5,bw-4*s,1.6*s,col,1*s);
      if(u.down) {
        this.text('+',left+14*s,y,18*s,WHITE,'center',800);
        if(u.recover>0){g.strokeStyle=col;g.lineWidth=2*s;g.beginPath();g.arc(left+14*s,y,9*s,-Math.PI/2,-Math.PI/2+TAU*u.recover/3);g.stroke()}
      } else if(talk) {
        this.meter(left+7*s,y,s,col);
      } else this.text(i+1,left+13*s,y,13*s,col,'center',800);
      this.text(label,left+23*s,y,13*s,col,'left',700);
      if(!u.down&&(u.hp<35&&!u.shield||u.hitBy?.team>0&&G.t-u.lastHit<1.08)){
        const t=clamp((u.hp+u.shield)/(100+u.shieldMax),0,1);
        this.rect(left+2*s,y+bh*.5-2*s,bw-4*s,2.7*s,'#100e16');
        this.rect(left+2*s,y+bh*.5-2*s,(bw-4*s)*t,2.7*s,u.hp<42?'#ff7455':col);
      }
      if(edge) {
        const marker=clamp((x-cx)/(.217*w),-1,1);
        g.translate(x+marker*(bw*.5+9*s),y+(1-marker**4)*20*s);g.rotate(a);
        g.beginPath();g.moveTo(0,-9*s);g.lineTo(6*s,6*s);g.lineTo(0,2*s);g.lineTo(-6*s,6*s);g.closePath();
        g.strokeStyle='#05111c';g.lineWidth=2*s;g.stroke();g.fillStyle=col;g.fill();
      }
      g.restore();
    });
    // enemies: overhead bars when recently hit, revealed markers
    const scanning = G.reveal.scanUntil > G.t, ult = G.reveal.ultUntil > G.t;
    for (const u of G.units) {
      if (!u.alive || u.team === 0 || u.air) continue;
      const d = Math.hypot(u.x - P.x, u.z - P.z);
      const revealed = ult || (scanning && G.reveal.scanned.has(u));
      const recent = G.t - u.lastHit < 2.5 && u.hitBy === P;
      if (!revealed && !recent) continue;
      if (!revealed && d > 80) continue;
      const height = u.down ? .93 : 1.93 - .39*(u.char?.s.crouch || 0);
      const p = this.project(u.x,u.y+height,u.z);
      if (p.behind || p.x < -50 || p.x > this.w+50) continue;
      const feet = this.project(u.x,u.y,u.z);
      const top = p.y-3*s, bottom = feet.y+2*s;
      const hh = Math.max(12*s,bottom-top), half = Math.max(5*s,hh*(u.down ? .55 : .26));
      // Keep scan brackets off the point of aim and the rifle's housing.
      const sight=clamp((P.ads-.22)*1.5,0,1);
      const near=Math.abs(p.x-cx)<h*.168 && top<cy+h*.13 && bottom>cy-h*.148;
      if(revealed&&!feet.behind&&!(near&&recent&&sight>.72)){
        const l=Math.min(half*.58,10*s);
        g.save();
        if(near)g.globalAlpha=1-.424*sight;
        g.beginPath();
        for(const sign of [-1,1])for(const side of [-1,1]){
          const x=p.x+sign*half,y=side<0?top:bottom;
          if(Math.hypot(x-cx,y-cy)<h*(.037+.052*sight)||
             sight>.7&&y>cy+.076*h&&Math.abs(x-cx)<h*.201)continue;
          g.moveTo(x-l*sign,y);g.lineTo(x,y);g.lineTo(x,y-l*side);
        }
        g.strokeStyle='rgba(58,9,1,.55)';g.lineWidth=3.5*s;g.stroke();
        g.strokeStyle='#ff5936';g.lineWidth=1.9*s;g.stroke();
        g.restore();
        if (!recent && !(near&&sight>.55) && !tags.some(t=> Math.abs(t.x-p.x)<85*s && Math.abs(t.y-p.y)<37*s)){
          tags.push(p);
          this.occupied.push({x:p.x,y:top-10*s,w:21*s,h:10*s,marker:true});
          this.slant(p.x-19*s,top-18*s,38*s,15*s,'#992615dc',3*s);
          this.text(Math.round(d)+'m',p.x,top-10*s,11*s,WHITE,'center');
        }
      }
      if(recent){
        const w=52*s,x=p.x-w/2;
        let y=top-12*s;
        // Only pair a bar with its original impact. A new knock belongs
        // at ground level and a running target must not drag an old total along.
        const hit=G.dmgNums.find(q=>q.target===u&&!u.down&&G.t-q.t<1.05);
        if(hit&&(hit.group||G.dmgNums.length>1)&&!G.drop?.phase){
          const mark=this.project(hit.x,hit.y,hit.z);
          if(!mark.behind&&mark.x>0&&mark.x<this.w&&mark.y>0&&mark.y<this.h&&Math.abs(mark.x-p.x)<28*s&&Math.abs(mark.y-top)<43*s){
            hit.aim??=Math.abs(p.x-cx)+.35*Math.abs(p.y-cy);
            this.barPairs.push({hit,x:mark.x,y:y+4*s});
            continue;
          }
        }
        const edge=Math.abs(p.x-cx)/s;
        if(edge<109&&y>cy-h*.083&&y<cy+h*.09)y+=(cy-Math.max(42*s,h*.083)-y)*clamp((109-edge)/62,0,1);
        const pad=u.down?Math.max(12*s,10):0;
        if(u.down&&Math.abs(p.x-cx)<h*.174&&Math.abs(y-cy)<h*.153)
          y=cy-h*(.104+.057*sight)-pad;
        for(let i=0;i<3&&tags.some(t=>Math.abs(t.x-p.x)<(t.hp?57:85)*s&&Math.abs(t.y-y)<(t.hp?12:22)*s+pad);i++)y-=15*s+pad;
        tags.push({x:p.x,y,hp:true});
        this.occupied.push({x:p.x,y:y+4*s,w:29*s+pad,h:8*s+pad,marker:true,hp:u.name});
        this.vitals(u,x,y,w,s);
      }
    }
    for(const c of G.supplies) {
      if(c.open)continue;
      const dx=c.x-P.x,dz=c.z-P.z,d=Math.hypot(dx,dz);
      if(P.interact?.pod===c)continue;
      const reveal=c.destroyed?Math.min(1,Math.max(0,(G.t-c.burstTime-.391)/.652)):0;
      const p=this.project(c.x,c.y+(3.24-1.859*reveal*reveal*(3-2*reveal)),c.z);
      const visible=!p.behind&&p.x>88*s&&p.x<w-88*s&&p.y>123*s&&p.y<h-131*s;
      const a=Math.atan2(dx,-dz)+P.yaw;
      const x=visible?p.x:Math.sin(a)<0?97*s:w-97*s;
      let y=visible?p.y-45*s:cy+(Math.cos(a)<0?.16:-.099)*h;
      if(Math.abs(x-cx)<128*s&&Math.abs(y-cy)<104*s)y=cy-117*s;
      y=Math.max(117*s,y);
      for(let i=0;i<4&&tags.some(z=>Math.abs(z.x-x)<115*s&&Math.abs(z.y-y)<52*s);i++)y+=y>cy?-64*s:64*s;
      if(!visible&&G.t-c.eta>10&&d>70)continue;
      const color=c.landed?'#ffaf65':'#ffcd76';
      const label=(c.destroyed?'掉落物资':c.landed?'空投':'空投 '+Math.ceil(c.eta-G.t)+'s')+'  '+Math.round(d)+'m';
      const bw=Math.max(132*s,this.measure(label,13*s)+38*s);
      g.save();
      if(P.ads>.25&&Math.hypot(cx-x,cy-y)<140*s)g.globalAlpha=.28;
      if(c.destroyed)g.globalAlpha*=.34+.66*Math.min(1,Math.max(0,(G.t-c.burstTime-.081)/.189));
      this.slant(x-bw*.5,y-12*s,bw,24*s,'#1d1414da',4*s);
      this.slant(x-bw*.5+4*s,y-12*s,bw-4*s,1.9*s,color,1*s);
      this.packageGlyph(x-bw*.5+15*s,y,7*s,visible?0:a+Math.PI);
      this.text(label,x-bw*.5+29*s,y,13*s,color,'left',800);
      manifest(this,c,x,y+27*s,s);
      this.occupied.push({x,y:y+14*s,w:bw*.54,h:30*s,marker:true});
      tags.push({x,y:y+16*s});
      g.restore();
    }
    // Red beams use their own compact strip. Sort left-to-right, then
    // spread neighbouring bearings before drawing their leaders.
    const racks=[];
    for(const c of G.salvage){
      if(c.open||c===P.interact?.pod)continue;
      const d=Math.hypot(c.x-P.x,c.z-P.z);
      if(d>76)continue;
      const p=this.project(c.x,c.y+.55,c.z);
      if(p.behind||p.x<19*s||p.x>w-19*s||p.y<122*s||p.y>h-46*s)continue;
      let y=p.y-(d>22?52:82)*s;
      if(Math.abs(p.x-cx)<181*s)y=Math.min(y,cy-112*s);
      racks.push({c,d,p,x:clamp(p.x,69*s,w-69*s),y:clamp(y,111*s,h-163*s)});
    }
    racks.sort((a,b)=>a.x-b.x||b.d-a.d);
    for(let i=1;i<racks.length;i++){
      const r=racks[i],prev=racks[i-1];
      if(r.x-prev.x>119*s||Math.abs(prev.y-r.y)>40*s)continue;
      let start=i-1;
      while(start>0&&prev.x-racks[start-1].x<121*s*(i-start)&&Math.abs(racks[start-1].y-r.y)<40*s)start--;
      let x=0;
      for(let j=start;j<=i;j++)x+=racks[j].p.x;
      x=clamp(x/(i-start+1)-60*s*(i-start),68*s,w-(68+120*(i-start))*s);
      for(let j=start;j<=i;j++)racks[j].x=x+120*s*(j-start);
    }
    for(const r of racks){
      const {p,x,c,d}=r;
      let y=r.y;
      for(let j=0;j<6&&tags.some(a=>Math.abs(a.x-x)<(a.rack?116:130)*s&&Math.abs(a.y-y)<(a.rack?36:54)*s);j++)
        y=y>157*s?y-42*s:r.y+(j+1)*42*s;
      const contact=Math.hypot(p.x-cx,p.y-cy)<70*s;
      if(y>h-112*s)continue;
      const col='#ff5868';
      g.save();
      g.globalAlpha=P.ads>.18&&Math.abs(p.x-cx)<217*s?.23:.97;
      const end=contact?Math.min(p.y-14*s,cy-55*s):p.y;
      g.beginPath();g.moveTo(x,y+13*s);g.lineTo(p.x,end);
      g.lineWidth=2.85*s;g.strokeStyle='#2f0a12bd';g.stroke();
      g.lineWidth=1.5*s;g.strokeStyle=col;g.stroke();
      g.beginPath();g.moveTo(p.x-5*s,end-2*s);g.lineTo(p.x,end+4*s);g.lineTo(p.x+5*s,end-2*s);
      g.strokeStyle='#ff9e9c';g.lineWidth=2.6*s;g.stroke();
      this.slant(x-56*s,y-15*s,112*s,30*s,'#370f19f3',4*s);
      this.slant(x-54*s,y-16*s,110*s,2*s,col,s);
      manifest(this,c,x-22*s,y,s);
      this.text(Math.round(d)+'m',x+32*s,y,14*s,'#fff0ee','center',810);
      g.restore();
      tags.push({x,y,rack:true});
      this.occupied.push({x,y,w:58*s,h:17*s,marker:true});
    }
    const f=G.focus;
    if(f&&f.until>G.t){
      const dx=f.x-P.x,dz=f.z-P.z;
      const front=-dx*Math.sin(P.yaw)-dz*Math.cos(P.yaw);
      const side=dx*Math.cos(P.yaw)-dz*Math.sin(P.yaw);
      const a=Math.atan2(side,front),d=Math.hypot(dx,dz);
      const pos=this.project(f.x,f.y,f.z);
      const edge=pos.behind||pos.x<70*s||pos.x>w-70*s||pos.y<108*s||pos.y>h-100*s;
      const direction=edge?(side<0?-1:1):(pos.x>cx?-1:1);
      const anchorX=edge?cx+Math.sin(a)*w*.424:pos.x;
      const anchorY=edge?cy-Math.cos(a)*h*.292:pos.y;
      const phase=clamp((G.t-(f.pulseAt??G.t))/.31,0,1);
      // The damage tally rises on the right of a centred target. Put a
      // squad call on its left shoulder, even as the target crosses the dot.
      const centred=!edge&&Math.abs(pos.x-cx)<124*s&&Math.abs(pos.y-cy)<111*s;
      const x=clamp(centred?anchorX-157*s:anchorX+direction*(edge?0:(d<12?83:51))*s,78*s,w-88*s);
      let y=clamp(anchorY-(edge?0:47)*s,111*s,h-132*s);
      if(centred)y=Math.min(y,cy-Math.max(78*s,h*(.092+.073*P.ads)));
      else if(Math.abs(x-cx)<111*s)y=Math.min(y,cy-95*s);
      for(const tag of tags)if(Math.abs(x-tag.x)<105*s&&Math.abs(y-tag.y)<32*s)y-=35*s;
      const stale=G.t-f.seen>.38,peek=!edge&&!stale&&!f.side&&f.blocked&&f.peek;
      const col=stale?'#e3b981':f.n>=2?'#ff8066':'#ffb361';
      g.save();g.globalAlpha=clamp((f.until-G.t)*2.85,0,1);
      const unit=Math.max(s,.755);
      this.occupied.push({x,y,w:72*unit,h:16*unit,call:true});
      g.translate(x,y);g.scale(unit,unit);
      // The centre remains clear even when sights are on the tagged enemy.
      if(!edge){
        const sx=(anchorX-x)/unit,sy=(anchorY-y)/unit;
        g.strokeStyle=col;g.lineWidth=1.5;g.beginPath();g.moveTo(0,12);
        g.lineTo(sx*.44,Math.max(16,sy*.58));g.lineTo(sx*.79,Math.max(16,sy*.74));g.stroke();
        g.beginPath();g.arc(sx*.79,Math.max(16,sy*.74),2.25,0,TAU);g.fillStyle=col;g.fill();
      }
      this.slant(-55,-13,110,25,'#0c151eee',5);
      this.slant(-55,-13,6,25,col,5);
      const age=1-phase;
      g.save();g.translate(-37,-.5);g.rotate(.785);
      g.fillStyle=col;g.fillRect(-4,-4,8,8);
      g.strokeStyle=col;g.globalAlpha*=age;g.lineWidth=1.8;
      const r=5+phase*10;g.strokeRect(-r,-r,2*r,2*r);g.restore();
      this.text(stale?'目击':f.label,-24,-.5,14,col,'left',800);
      const cue=f.side===10?'身后':f.side===9?'右侧':f.side===8?'左侧':
          stale||edge?Math.round(d)+'m':!f.blocked?'集火':f.peek<0?'左移':f.peek?'右移':'遮挡';
      if(peek){
        // Blue arrows are movement advice. Only the orange leader points to the enemy.
        this.slant(6,-13,66,25,'#103a48',5);
        g.save();g.translate(peek>0?54:18,-1);g.scale(peek,1);
        g.strokeStyle='#82edff';g.lineWidth=2.8;g.lineJoin='round';
        for(let i=-6;i<5;i+=7){
          g.beginPath();g.moveTo(i-1,-6);g.lineTo(i+4,0);g.lineTo(i-1,6);g.stroke();
        }
        g.restore();
      }
      this.text(cue,peek?(peek>0?13:31):14,-.5,peek?15:13,peek?'#c5faff':WHITE,'left',800);
      g.restore();
    }
    // ping marker
    const pg = G.ping;
    if (pg && pg.until > G.t) {
      const tx = pg.target && pg.target.alive ? pg.target.x : pg.x, ty = pg.target && pg.target.alive ? pg.target.y + 2.4 : pg.y + 0.6, tz = pg.target && pg.target.alive ? pg.target.z : pg.z;
      const p = this.project(tx, ty, tz);
      let { x, y } = p; if (p.behind) { x = x < this.w / 2 ? this.w - 40 : 40; y = this.h / 2; }
      x = Math.max(40, Math.min(this.w - 40, x)); y = Math.max(70, Math.min(this.h - 90, y));
      const col = pg.kind === 1 ? '#ff4a2e' : '#ffc24a';
      const pulse = 1 + 0.15 * Math.sin(G.rt * 8);
      g.save(); g.translate(x, y); g.rotate(Math.PI / 4);
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(-9 * s * pulse, -9 * s * pulse, 18 * s * pulse, 18 * s * pulse);
      g.strokeStyle = col; g.lineWidth = 2.5 * s; g.strokeRect(-8 * s * pulse, -8 * s * pulse, 16 * s * pulse, 16 * s * pulse);
      g.restore();
      const ack=pg.ack>G.t&&G.my.some(u=>u!==P&&u.alive&&!u.down);
      this.text(PING_KINDS[pg.kind]+(ack?' · 收到':''), x, y - 20 * s, 12 * s, col, 'center', 700);
      this.text(`${Math.round(Math.hypot(tx - P.x, tz - P.z))}m`, x, y + 20 * s, 11 * s, WHITE, 'center');
    }
    // Small shape-coded markers survive fog without lighting up the
    // whole silhouette. Distance text is reserved for the closest bearing.
    let labelled=false;
    for(const b of G.deathBoxes){
      if(b.empty||b.age<.27||P.down||P.ads>.48||P.frags>=4&&P.interact?.box!==b)continue;
      const d=Math.hypot(b.x-P.x,b.z-P.z,b.y-P.y);
      if(d>31||d<2.34)continue;
      const q=this.project(b.x,b.y+.762,b.z);
      if(Math.abs(q.x-cx)<92*s&&Math.abs(q.y-cy)<144*s&&
        (G.t-P.lastShot<1.12||G.t-P.lastHit<.78||G.focus||P.ads>.04))continue;
      if(q.behind||q.x<16*s||q.x>w-16*s||q.y<81*s||q.y>h-98*s)continue;
      if(!lineOfSight(P.x,P.y+P.eye,P.z,b.x,b.y+.483,b.z,b))continue;
      const selected=P.interact?.box===b;
      const col=[0,'#eff8fc','#66caff','#de8fff','#ff6861'][b.tier],x=q.x,y=q.y+(Math.abs(q.x-cx)<34*s&&Math.abs(q.y-cy)<32*s?39*s:0);
      if(!selected&&tags.some(a=>a.rack&&Math.abs(a.x-x)<78*s&&Math.abs(a.y-y)<31*s))continue;
      const close=!labelled&&Math.hypot(q.x-cx,q.y-cy)<88*s&&d>3.28;
      const scale=s*(d>15?.819:selected?1.25:1);
      g.save();g.globalAlpha=Math.min(.97,(31-d)/10);
      g.translate(x,y);g.scale(scale,scale);
      g.fillStyle='rgba(5,14,22,.88)';
      g.beginPath();g.moveTo(-13,-9);g.lineTo(13,-9);g.lineTo(13,7);g.lineTo(4,7);
      g.lineTo(0,11);g.lineTo(-4,7);g.lineTo(-13,7);g.closePath();g.fill();
      g.strokeStyle=selected?'white':col;g.lineWidth=selected?2:1.5;g.stroke();
      if(selected){
        g.fillStyle=col;
        g.fillRect(-18,-9,2.5,16);g.fillRect(15.5,-9,2.5,16);
        g.fillRect(-1,14,2,9);
      }
      g.fillStyle=col;
      for(let j=0;j<b.tier;j++)g.fillRect(4*j-2*b.tier+.57,-5,2.84,8);
      g.restore();
      if(close){
        this.slant(x+17*s,y-10*s,43*s,18*s,'rgba(5,14,22,.84)',3*s);
        this.text(Math.round(d)+' m',x+38*s,y-s,12*s,WHITE,'center',700);labelled=true;
      }
    }
  }
  drawGrenadeThreat(s){
    if(!G.grenades.length)return;
    const signals=[],g=this.g,p=G.player,w=this.w,h=this.h,cx=w*.5,cy=h*.5;
    for(const bomb of G.grenades){
      if(!bomb.end||bomb.owner!==p&&bomb.owner.team===p.team)continue;
      const end=bomb.end,dx=end.x-p.x,dz=end.z-p.z;
      const dist=blastDistance(end,p);
      if(dist>11.1)continue;
      const dir=Math.atan2(dx*Math.cos(p.yaw)-dz*Math.sin(p.yaw),-dx*Math.sin(p.yaw)-dz*Math.cos(p.yaw));
      signals.push({bomb,dir,dist,angle:dir});
    }
    if(!signals.length)return;
    const size=Math.max(s,Math.min(.778,h/571));
    const ry=Math.max(94*s,Math.min(267*s,cy-114*s-37*size)),rx=Math.max(106*s,Math.min(388*s,ry*1.72,cx-92*s));
    const rear=Math.min(ry,h*(.21-(p.gun?0:.068*clamp(p.ads*1.38,0,1))));
    // Vary the radius only. Projecting the two axes separately points
    // a rear threat sideways, especially on a wide screen.
    const set=(pin,angle)=>{
      const sx=Math.sin(angle),sy=Math.cos(angle),k=sx*sx;
      const front=ry+(rx-ry)*k*(.68+.32*k);
      const f=sy>0?1:clamp((Math.abs(sx)-.28)/.676,0,1);
      const r=rear+(front-rear)*f*f*(3-2*f);
      pin.x=cx+sx*r;pin.y=cy-sy*r;
    };
    const gap=65*size;
    for(const pin of signals)set(pin,pin.dir);
    if(signals.length>1){
      // Open the circular list at the largest space. Bearings of close
      // threats now stay in the same order even across the rear seam.
      signals.sort((a,b)=>a.dir-b.dir);
      let cut=0,space=signals[0].dir+Math.PI*2-signals.at(-1).dir;
      for(let i=1;i<signals.length;i++){
        const d=signals[i].dir-signals[i-1].dir;
        if(d>space){space=d;cut=i}
      }
      for(const pin of signals.splice(0,cut)){
        pin.angle+=Math.PI*2;
        signals.push(pin);
      }
      for(let pass=0;pass<9;pass++){
        let done=true;
        for(let j=1;j<signals.length;j++){
          const a=signals[j-1],b=signals[j],mid=(a.angle+b.angle)*.5;
          if(b.angle>a.angle&&Math.hypot(a.x-b.x,a.y-b.y)>=gap)continue;
          let lo=0,hi=.793;
          for(let k=0;k<8;k++){
            const span=(lo+hi)/2;
            set(a,mid-span);set(b,mid+span);
            if(Math.hypot(a.x-b.x,a.y-b.y)<gap+.6)lo=span;else hi=span;
          }
          set(a,a.angle=mid-hi);set(b,b.angle=mid+hi);done=false;
        }
        if(done)break;
      }
    }
    for(const pin of signals){
      const {bomb,dist,dir}=pin;
      const spacing=Math.min(.664,85*size/ry);
      for(const slot of [0,1,-1,2,-2,3,-3]){
        if(slot)set(pin,pin.angle+slot*spacing);
        if(this.occupied.every(o=>o.marker||(o.danger?Math.hypot(pin.x-o.x,pin.y-o.y)>=gap-3:
             Math.abs(o.x-pin.x)>o.w+34*size||Math.abs(o.y-pin.y)>o.h+43*size)))break;
      }
      const {x,y}=pin;
      const tip=39*size*Math.cos(dir);
      this.occupied.push({x,y,w:33*size,h:40*size,danger:true,
        above:Math.max(29.5*size,tip),below:Math.max(29.5*size,-tip)});
      const ticks=bomb.eta??bomb.ticks,t=ticks/60,danger=dist<8;
      const urgent=t<=.5,heat=clamp((.86-t)/.59,0,1);
      g.save();g.translate(x,y);g.scale(size,size);
      {
        g.save();g.rotate(dir);g.fillStyle=urgent?'#ffe5a7':'#ff5939';
        g.beginPath();g.moveTo(0,-38);g.lineTo(-7.4,-27);g.lineTo(7.4,-27);g.closePath();g.lineWidth=2.5;g.strokeStyle='#3c0c08';g.stroke();g.fill();g.restore();
      }
      g.fillStyle=urgent?'#7a160c':'#200907f6';g.beginPath();g.arc(0,0,23,0,Math.PI*2);g.fill();
      g.lineWidth=3.7;g.strokeStyle=urgent?'#fff2cc':danger?'#ff4e2f':'#ffb747';
      g.beginPath();g.arc(0,0,22,-Math.PI*.5,Math.PI*(Math.min(1,ticks/(bomb.cannon?60:117))*2-.5));g.stroke();
      g.save();g.translate(0,-8.5);g.scale(.805,.805);g.rotate(-.41);g.fillStyle='#ffede1';g.fillRect(-3,-10,6,5);g.fillRect(2,-10,6,2);g.fillRect(7,-10,2,8);
      g.beginPath();g.ellipse(0,2,6.3,7.2,0,0,Math.PI*2);g.fill();
      g.restore();
      if(t<.86){
        // The last half second must stay stronger than any earlier pulse.
        g.strokeStyle='rgba(255,64,26,'+(.19+.68*heat+.11*Math.cos(t*28))+')';g.lineWidth=1.74+1.45*heat;
        g.beginPath();g.arc(0,0,26.5+1.22*Math.cos(t*28),0,Math.PI*2);g.stroke();
      }
      g.restore();
      this.text((Math.ceil(ticks/6)/10).toFixed(1)+'s',x,y+8*size,16*size,WHITE,'center',800,false);
    }
  }
  drawPrompts(s) {
    const P = G.player, cx = this.w / 2, y = this.h * (P.interact?.kind==='hoist'?.746:.64);
    if(P.down){
      const life=Math.max(0,P.downUntil-G.t),g=this.g;
      const aid=G.my.find(u=>u!==P&&u.alive&&!u.down&&u.ai?.reviving===P);
      const cover=G.my.find(u=>u!==P&&u.alive&&!u.down&&u.ai?.guarding===P);
      const f=Math.min(s,this.w/1170);
      const y=this.h-79*f,x=cx-214*f;
      const active=G.t-P.downPing<.813;
      const red=life<7?'#ff533a':'#ff745b';
      this.slant(x,y-33*f,428*f,68*f,'#060f1ee8',9*f);
      this.slant(x,y-33*f,119*f,68*f,'#702025d9',9*f);
      this.slant(x+6*f,y-33*f,13*f,68*f,red,9*f);
      this.text('倒地',x+27*f,y-14*f,14*f,WHITE,'left',800);
      this.text(life.toFixed(1)+'s',x+21*f,y+10*f,24*f,WHITE,'left',800);
      const rate=(G.A?._hb||0);
      g.save();g.translate(x+68*f,y-12*f);g.scale(f,f);
      g.strokeStyle=rate>.64?'#fff':'#ff816b';g.lineWidth=2.2;
      g.beginPath();g.moveTo(0,0);g.lineTo(6,0);g.lineTo(9,-7);g.lineTo(13,5);g.lineTo(17,-11);g.lineTo(21,0);g.lineTo(29,0);g.stroke();g.restore();
      const a=aid||cover;
      if(a){
        const dx=a.x-P.x,dz=a.z-P.z;
        const dist=Math.ceil(Math.hypot(dx,dz,a.y-P.y));
        const col=SQUAD_COLORS[G.my.indexOf(a)];
        g.save();g.translate(x+144*f,y-10*f);g.scale(f,f);
        g.rotate(Math.atan2(dx*Math.cos(P.yaw)-dz*Math.sin(P.yaw),-dx*Math.sin(P.yaw)-dz*Math.cos(P.yaw)));
        g.fillStyle=col;g.beginPath();g.moveTo(0,-10);g.lineTo(7,7);g.lineTo(0,4);g.lineTo(-7,7);g.closePath();g.fill();g.restore();
        this.text(a.name+(aid?' 正赶来救援':' 正在掩护')+'   '+dist+' m',x+162*f,y-10*f,16*f,col,'left',800);
      }else this.text('爬向掩体，等待救援',x+136*f,y-10*f,16*f,WHITE,'left',750);
      this.text(cover&&aid?cover.name+' 掩护中':'WASD  爬行',x+136*f,y+14*f,13*f,WHITE,'left',600);
      this.text(active?'已标记':'[E]  标记威胁',x+396*f,y+14*f,14*f,active?'#ffc072':WHITE,'right',800);
      this.rect(x+7*f,y+34*f,401*f,4*f,'#050b14');
      this.rect(x+7*f,y+34*f,401*f*clamp(life/30,0,1),4*f,red);
      return;
    }
    const it=P.interact;
    if(!it||it.unit&&P.cut?.age<.53)return;
    // Leave the glass, trigger hand and receiver clear when moving
    // across a prompt. Keep the key at one bearing during a hold.
    const k=Math.min(Math.max(s,.842),this.w/865,this.h/531);
    const save=it.kind==='revive';
    const col=save?'#69efce':it.box?.death?TIERS[it.box.tier].color:'#ffb256';
    const slot=width=>Math.min(cx+this.h*.369,this.w-width-24*k);
    const rail=this.h*.609;
    if(!it.progress&&(P.ads>.19||G.t-P.lastShot<.422||P.reload>=0)&&(it.unit||it.pod||it.box)){
      const g=this.g,q=it.pod;
      let label;
      if(it.unit)label='按住  '+it.text;
      else if(q)label=(q.salvaged?(P.ordnance?'交换':'拾取'):'空投')+'  '+ORDNANCE[q.kit||1].name;
      else if(it.box.death)label=(it.box.name?it.box.name+' 的':'')+'死亡箱';
      else label=it.box.destroyed?'散落物资':'补给箱';
      const sub=it.unit?save?'3 秒':'6秒 满血满甲':P.frags>=4?'手雷已满':'手雷 +1';
      const a=Math.max(212,59+this.measure(label,15)+(q?q.salvaged?68:132:this.measure(sub,14)));
      g.save();g.translate(slot(a*k),rail);g.scale(k,k);
      g.globalAlpha=save?1:.913;
      this.slant(0,-15,a,30,'#08121ddc',6);
      this.slant(6,-11,25,22,col,3);
      this.text('E',18.5,1,17,'#0a1621','center',900,false);
      this.text(label,38,.6,15,WHITE,'left',760,false);
      if(q)manifest(this,q,a-(q.salvaged?39:72),0,1);
      else this.text(sub,a-12,.6,14,col,'right',700,false);
      g.restore();
      return;
    }
    if(it.unit){
      const w=Math.max(216*k,this.measure(it.text,16*k)+98*k);
      const x=slot(w),y=rail;
      const g=this.g;
      g.save();g.translate(x,y);g.scale(k,k);
      const a=w/k;
      this.slant(0,-26,a,52,'#08121ddb',8);
      this.slant(1,-26,12,52,col,8);
      this.rect(18,-15,29,29,col);
      this.text('E',32,.5,19,'#0a1621','center',900,false);
      this.text('按住',56,-9,13,col,'left',750,false);
      this.text(it.text,89,-9,16,WHITE,'left',800,false);
      this.text(it.sub,56,11,14,'#dfe8f3','left',650,false);
      if(it.progress){
        this.rect(4,24,a-12,4,'#061017');
        this.rect(4,24,(a-12)*it.progress,4,col);
      }
      g.restore();
      return;
    }
    if(it?.pod){
      const top=this.h*.633;
      const w=Math.max(278*s,this.measure(it.text,16*s)+76*s);
      this.slant(cx-w*.5,top-49*s,w,32*s,'#14202aee',5*s);
      this.text('[E]   '+it.text,cx,top-33*s,16*s,'#ffd393','center',800);
      manifest(this,it.pod,cx,top,s,true);
      return;
    }
    if(it?.box?.death){
      const col=TIERS[it.box.tier].color;
      const w=Math.max(276,this.measure(it.text,15)+53,this.measure(it.sub,12)+38)*s;
      const top=this.h*(P.reload>=0?.411:G.t<P.summaryUntil?.642:.704);
      this.slant(cx-w/2,top-29*s,w,57*s,'rgba(5,13,22,.89)',8*s);
      this.rect(cx-w/2+13*s,top-24*s,3*s,46*s,col);
      this.text(it.text,cx+4*s,top-10*s,15*s,WHITE,'center',800);
      this.text(it.sub,cx+4*s,top+11*s,13*s,'#e4edf4','center',600);
      return;
    }
    if (it) {
      const w = Math.max(220, this.measure(it.text, 16) + 60) * s;
      this.slant(cx - w / 2, y - 20 * s, w, 40 * s, PANEL2, 10 * s);
      this.text(it.text, cx, y, 16 * s, WHITE, 'center', 700);
      if (it.sub) this.text(it.sub, cx, y + 32 * s, 12 * s, GREY, 'center');
      if (it.progress) { this.rect(cx - w / 2 + 10 * s, y + 22 * s, (w - 20 * s) * it.progress, 3 * s, '#7fffb0'); }
    }
  }
  measure(t, size) { this.font(size); return this.g.measureText(t).width; }

  portrait(id,x,y,w,h,col){
    const d=this.s*3,k=w*.11;
    if(this.faces?.[id])this.g.drawImage(this.faces[id],x,y,w,h);
    else this.slant(x,y,w,h,PANEL2,k);
    this.slant(x,y+h-d,w-k+d*k/h,d,col,d*k/h);
  }
  meter(x,y,s,col){
    for(let i=0;i<4;i++){
      const h=(2+11*(this.signal?.[i]||0))*s;
      this.rect(x+i*3.6*s,y-h/2,2*s,h,col);
    }
  }
  caption(s,R,y,cinema=false){
    const g=this.g,u=R.speaker,live=R.voiceUntil>G.t;
    const color=R.color,face=u&&!u.team;
    const name=u?.team?'敌方  '+R.name:R.name;
    const size=cinema?17*s:Math.max(13.5,17*s),label=this.measure(name,15*s);
    const w=(face?90:45)*s+label+this.measure(R.text,size);
    const fade=Math.min(1,(R.until-G.t)/.273);
    const x=cinema?(this.w-w)*.5:(34-9*clamp(1-(G.t-R.start)*8,0,1))*s;
    const tx=x+(face?54:13)*s;
    g.save();g.globalAlpha=fade;
    this.slant(x,y-21*s,w,42*s,u?.team?'#2a1012ea':'#07121fe8',7*s);
    if(face)this.portrait(u.legend,x,y-21*s,44*s,42*s,color);
    else this.slant(x,y-21*s,10*s,42*s,color,7*s);
    this.text(name,tx,y,15*s,color,'left',800);
    if(live)this.meter(tx+label+6*s,y,s,color);
    else this.rect(tx+label+11*s,y-6*s,1*s,12*s,color);
    const seen=R.faced!=null&&R.az!=null&&!cinema?clamp((G.t-R.faced)/.156,0,1):0;
    let start=tx+label+25*s;
    if(seen){
      // Leave time to read, giving the rotating arrow priority after the turn.
      R.parts??=R.text.split(/(左边，左边|看左手边|[左右]边|身后|后面|背后)/);
      for(let i=0;i<R.parts.length;i++){
        const part=R.parts[i];
        if(!part)continue;
        g.globalAlpha=fade*(i%2?1-.462*seen:1);
        this.text(part,start,y,size,WHITE,'left',650);
        start+=this.measure(part,size);
      }
      g.globalAlpha=fade;
    }else this.text(R.text,start,y,size,WHITE,'left',650);
    if(R.az!=null&&!cinema&&(!R.targetPing||R.targetPing===G.focus&&R.targetPing.side)){
      const a=R.az+(G.watch?.yaw??G.player.yaw);
      // A left/right cue is useful even when the recorded line says 'behind'.
      if(R.flank&&!seen&&Math.cos(a)<-.706&&Math.abs(Math.sin(a))>.262){
        this.text(Math.sin(a)>0?'右后':'左后',x+w+30*s,y,size,'#ffd59c','left',800);
      }
      g.translate(x+w+15*s,y);g.rotate(a);
      g.beginPath();g.moveTo(0,-11*s);g.lineTo(9*s,7*s);g.lineTo(0,3*s);g.lineTo(-9*s,7*s);g.closePath();
      g.strokeStyle='#1a1111';g.lineWidth=4*s;g.lineJoin='round';g.stroke();g.fillStyle='#ffad64';g.fill();
    }
    g.restore();
  }
  // ---------- bottom left: squad + self ----------
  drawSquad(s) {
    const g = this.g, P = G.player, L = LEGENDS[G.legend];
    const x0 = 34 * s, yb = this.h - 34 * s;
    // self panel
    const pw = 320 * s, ph = 70 * s, py = yb - ph;
    this.slant(x0+45*s,py,323*s,ph,'rgba(6,15,26,.79)',10*s);
    this.portrait(G.legend,x0,py,72*s,ph,L.color);
    const bx=x0+80*s,bw=236*s;
    const tier=tierOf(P.shieldMax),shc=TIERS[tier].color,segs=P.shieldMax/25;
    const next=TIERS[tier+1],progress=next?(P.evo-EVO[tier])/(EVO[tier+1]-EVO[tier]):1;
    const age=G.t-P.evoAt;
    const delay=P.damagedAt+5-G.t, link=G.buffs.linkUntil>G.t;
    const hurt=P.alive&&!P.down&&P.hp<100, growing=hurt&&delay<=0;
    const pulse=G.t-P.returnAt;
    const returned=P.returned-(P.bonusSum||0);
    // A wipe may promote both knock notices before their bonus can be
    // read. Keep the paid amount by the shield until the exchange clears.
    const paid=P.bonusSum||0;
    const tight=this.w<1194*s,credit=x0+(tight?80:368)*s,bonus=x0+(tight?204:368)*s;
    const base=py+(tight?75:20)*s,extra=py+(tight?75:48)*s;
    if(paid&&!P.down&&pulse<1.24&&P.summaryUntil>G.t&&
      !P.receipts.find(r=>r.at<=G.t&&G.t-r.at<2.65)?.bonus){
      g.save();g.globalAlpha=Math.min(1,(1.24-pulse)*4.75);
      this.slant(bonus,extra,120*s,25*s,'#0a293bee',5*s);
      this.text((paid>30?'击倒合计 +':'击倒回甲 +')+paid,bonus+59*s,extra+13*s,14*s,'#91fbff','center',850);
      g.restore();
    }
    if(!P.down&&pulse<1.3&&returned>0){
      g.save();g.globalAlpha=Math.min(1,(1.3-pulse)*3.7);
      this.slant(credit,base,120*s,25*s,'rgba(6,32,46,.94)',5*s);
      this.text('伤害回甲 +'+returned,credit+59*s,base+13*s,14*s,'#82f2ff','center',850);
      g.restore();
    }
    if(hurt){
      this.text(growing?'回血 +'+(link?10:5)+'/秒':'回血 '+(Math.ceil(delay*10)*.1).toFixed(1)+'s',bx+117*s,py+11*s,13*s,growing?'#81ffc5':'#ffd792','center',760);
    }
    const restore=G.t-(P.restored??-8);
    if(this.compactArmor()&&!P.down&&Math.min(age,restore)<1.84){
      const title=restore<age?'处决回满':TIERS[tier].name[0]+'甲上限 '+P.shieldMax;
      this.text(title,bx,py+11*s,13*s,shc,'left',850);
    }else{
      this.text(L.name,bx,py+11*s,15*s,WHITE,'left',700);
      this.text(TIERS[tier].name[0]+'甲',bx+42*s,py+12*s,12*s,shc,'left',800);
    }
    this.text(next?'进化还需  '+Math.ceil(EVO[tier+1]-P.evo):'进化完成',bx+bw+28*s,py+11*s,13*s,next?.color||shc,'right',800);
    this.slant(bx,py+21*s,bw,3*s,'#5e6a78',1*s);
    if(progress>0)this.slant(bx,py+21*s,bw*Math.min(1,progress),3*s,next?.color||shc,1*s);
    if(age<1.42){
      g.save();g.globalAlpha=(1-age/1.42)*.65;
      this.slant(bx-4*s,py+24*s,bw+8*s,18*s,shc,4*s);
      g.restore();
    }
    if(this.smooth.player!==P)this.smooth={player:P,hp:P.hp,sh:P.shield};
    const follow=(b,u)=>{
      const dt=Math.max(0,G.t-(b.at??G.t));
      b.sh=u.shield+Math.max(0,b.sh-u.shield)*Math.exp(-7.66*dt);
      b.hp=u.hp+Math.max(0,b.hp-u.hp)*Math.exp(-5.1*dt);
      b.at=G.t;
    };
    follow(this.smooth,P);
    const segW = (bw - (segs - 1) * 3 * s) / segs;
    for (let i = 0; i < segs; i++) {
      const sx = bx + i * (segW + 3 * s), v = Math.max(0, Math.min(1, (P.shield - i * 25) / 25));
      this.slant(sx, py + 27 * s, segW, 11 * s, 'rgba(0,0,0,0.5)', 3 * s);
      const lag=Math.min(1,(this.smooth.sh-i*25)/25);
      if(lag>v)this.slant(sx,py+27*s,segW*lag,11*s,'#ff683f',3*s);
      if (v > 0) {
        this.slant(sx, py + 27 * s, segW * v, 11 * s, shc, 3 * s);
        if(!P.down&&pulse<.48){
          const start=clamp((P.shield-P.returned-i*25)/25,0,1);
          if(v>start)this.rect(sx+segW*start,py+27*s,segW*(v-start),11*s,'rgba(68,230,255,'+(.87-1.8*pulse)+')');
        }
      }
    }
    // health
    const hpW = bw * clamp(P.hp,0,100) / 100, lagW = bw * clamp(this.smooth.hp,0,100) / 100;
    this.slant(bx, py + 44 * s, bw, 13 * s, 'rgba(0,0,0,0.5)', 3 * s);
    if (lagW > hpW) this.rect(bx + hpW, py + 44 * s, lagW - hpW, 13 * s, 'rgba(232,69,42,0.85)');
    this.slant(bx, py + 44 * s, hpW, 13 * s, P.down ? RED : growing ? '#76f6bb' : P.hp < 35 ? '#ff6a4a' : WHITE, 3 * s);
    if(hurt&&!growing)this.slant(bx,py+61*s,bw*clamp(1-delay/5,0,1),2*s,'#efc579',1);
    const digit=Math.max(10.5,15*s),edge=bx+bw+37*s;
    this.slant(bx+bw+3*s,py+24*s,39*s,37*s,'#040b13ed',2*s);
    this.text(Math.ceil(Math.max(0,P.shield)),edge,py+32.5*s,digit,
      !P.shield?'#ffa28a':tier===3?'#ffb0ae':tier===2?'#e2c4ff':tier?'#a2e4ff':WHITE,'right',850,false);
    this.text(Math.ceil(clamp(P.hp,0,100)),edge,py+51.5*s,digit,growing?'#86ffbe':WHITE,'right',850,false);
    // teammates
    let ty = py - 14 * s;
    G.my.forEach((u, i) => {
      if (u === P) return;
      const h = 38 * s; ty -= h + 6 * s;
      const col = SQUAD_COLORS[i];
      this.slant(x0,ty,270*s,h,PANEL,7*s);
      this.portrait(u.legend,x0,ty,41*s,h,col);
      this.text(u.name,x0+50*s,ty+11*s,13*s,u.alive?WHITE:GREY,'left',700);
      if(u.alive){
        const d=Math.round(Math.hypot(P.x-u.x,P.y-u.y,P.z-u.z));
        const a=Math.atan2(u.x-P.x,P.z-u.z)+P.yaw;
        g.save();g.translate(x0+102*s,ty+11*s);g.rotate(a);g.fillStyle=col;
        g.beginPath();g.moveTo(0,-6*s);g.lineTo(4*s,5*s);g.lineTo(0,3*s);g.lineTo(-4*s,5*s);g.fill();g.restore();
        this.text(d+'m'+(u.y-P.y>3?' ↑':P.y-u.y>3?' ↓':''),x0+113*s,ty+11*s,12*s,col);
        if(G.radio?.speaker===u&&G.radio.voiceUntil>G.t)this.meter(x0+168*s,ty+11*s,s,col);
      }
      const age=G.t-u.lastHit,hit=u.hitBy?.team>0&&age<1.13;
      const stripped=u.shield<1&&G.t-u.crackedAt<1.47;
      const danger=u.shield<6&&u.hp<35;
      const restoring=u.hp<100&&G.t-u.damagedAt>=5;
      const warn=u.alive&&!u.air&&!u.down&&!u.action&&!u.ai?.reviving&&
        (stripped||danger&&!restoring||hit);
      const status = warn?(danger?Math.ceil(u.hp)+' HP':stripped?'碎甲':'受击'):!u.alive ? P.beacons?'可召回':'已淘汰' : u.action?.finish?(u.action.a===u?'处决敌人':'遭到处决'):u.down ? (u.recover > 0 ? '救援中' : `倒地 ${Math.ceil(u.downUntil - G.t)}s`) : u.air ? '跳伞中' : u.ai?.reviving ? '救援队友' : u.ai?.guarding ? '火力掩护' : restoring ? '生命恢复' : u.ai?.target ? '交战中' : G.ping && G.ping.until > G.t ? PING_KINDS[G.ping.kind] : '跟随';
      this.text(status, x0 + 257 * s, ty + 11 * s, warn?Math.max(10,12.5*s):11 * s, warn?'#ff9570':!u.alive ? GREY : u.down ? RED : restoring ? '#80ffd1' : u.ai?.target ? '#ffc04a' : GREY, 'right');
      // Ability feedback stays with the caster. Radio remains available
      // for the grenade warning or target call in that same moment.
      const hq=u.ai?.assist;
      if(hq&&G.t<hq.at+hq.life){
        const age=G.t-hq.at,remaining=hq.life-age,scan=hq.contacts!=null;
        const xx=x0+276*s,ww=(scan||hq.personal?98:132)*s,tint=scan?'#86efff':'#9cffd7';
        let armed=0;
        if(scan)for(const enemy of G.reveal.scanned)if(enemy.alive&&!enemy.air&&!enemy.down)armed++;
        const label=scan?'扫描  '+armed+'人':(hq.personal?'回盾  +':'队友回盾  +')+Math.ceil(hq.repair);
        g.save();g.globalAlpha=Math.min(1,remaining*4);
        this.slant(xx,ty,ww,h,scan?'#041929ea':'#002726ed',7*s);
        this.slant(xx+3*s,ty+h-4*s,(ww-7*s)*remaining/hq.life,2.5*s,tint,s);
        this.text(label,xx+ww*.5,ty+17*s,Math.max(11,15*s),age<.24?WHITE:tint,'center',800);
        if(hq.personal&&age<.56){
          g.globalAlpha=.64*(1-age/.56);
          this.slant(bx,py+26*s,bw*Math.min(P.shield/P.shieldMax,age*4.4),13*s,tint,3*s);
        }
        g.restore();
      }
      if (u.alive) {
        const w = 202 * s, bx2 = x0 + 50 * s;
        this.rect(bx2, ty + 22 * s, w, 4 * s, 'rgba(0,0,0,0.5)');
        this.rect(bx2, ty + 28 * s, w, 5 * s, 'rgba(0,0,0,0.5)');
        const lag=this.smooth[i]??={sh:u.shield,hp:u.hp};
        follow(lag,u);
        if(!u.down){
          if(hit||stripped){
            this.rect(bx2,ty+22*s,w*lag.sh/u.shieldMax,4*s,'#ff875d');
            this.rect(bx2,ty+28*s,w*clamp(lag.hp,0,100)/100,5*s,'#ff6146');
          }
          this.rect(bx2,ty+22*s,w*u.shield/u.shieldMax,4*s,TIERS[tierOf(u.shieldMax)].color);
        }
        this.rect(bx2, ty + 28 * s, w * clamp(u.hp,0,100) / 100, 5 * s, u.down ? RED : WHITE);
      }
    });
  }
  // ---------- abilities ----------
  drawAbilities(s) {
    const g = this.g, P = G.player, L = LEGENDS[G.legend];
    const cx = this.w / 2, y = this.h - 58 * s;
    const ability = (x, r, key, name, cd, max, isUlt) => {
      const ready = cd <= 0;
      g.fillStyle = PANEL2; g.beginPath();
      if (isUlt) { for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + Math.PI / 6; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath(); }
      else g.arc(x, y, r, 0, TAU);
      g.fill();
      if (!ready) {
        g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 3 * s; g.beginPath(); g.arc(x, y, r - 3 * s, 0, TAU); g.stroke();
        g.strokeStyle = WHITE; g.beginPath(); g.arc(x, y, r - 3 * s, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - cd / max)); g.stroke();
        this.text(isUlt ? `${Math.floor((1 - cd / max) * 100)}%` : `${Math.ceil(cd)}`, x, y, (isUlt ? 15 : 17) * s, GREY, 'center', 700);
      } else {
        g.strokeStyle = L.color; g.lineWidth = 2.5 * s; g.beginPath();
        if (isUlt) { for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + Math.PI / 6; g.lineTo(x + Math.cos(a) * (r - 2), y + Math.sin(a) * (r - 2)); } g.closePath(); }
        else g.arc(x, y, r - 2, 0, TAU);
        g.stroke();
        if (isUlt) { g.globalAlpha = 0.25 + 0.2 * Math.sin(G.rt * 4); g.fillStyle = L.color; g.fill(); g.globalAlpha = 1; }
        insignia(g,G.legend,isUlt,x,y,r*(isUlt?.631:.668),L.color);
      }
      this.slant(x - 12 * s, y + r + 3 * s, 24 * s, 16 * s, 'rgba(230,230,225,0.92)', 3 * s);
      this.text(key, x, y + r + 11 * s, 11 * s, '#16191c', 'center', 800, false);
      this.text(name, x, y - r - 10 * s, 11 * s, ready ? WHITE : GREY, 'center');
    };
    ability(cx - 46 * s, 22 * s, 'Q', L.q.name, P.dash, G.buffs.speedUntil > G.t && G.legend === 0 ? 2 : L.q.cd, false);
    ability(cx + 22 * s, 28 * s, 'Z', L.z.name, P.ult, L.z.cd, true);
    // active buff timers
    const buffs = [];
    if (G.buffs.speedUntil > G.t) buffs.push(['极速领域', G.buffs.speedUntil - G.t]);
    if (G.reveal.ultUntil > G.t) buffs.push(['天眼追踪', G.reveal.ultUntil - G.t]);
    if (G.buffs.linkUntil > G.t) buffs.push(['生命链接', G.buffs.linkUntil - G.t]);
    if(!buffs.length&&G.legend===1&&G.reveal.scanUntil>G.t)buffs.push(['声呐探测',G.reveal.scanUntil-G.t]);
    buffs.forEach(([n,t],i)=>{
      const v=clamp(t/({'极速领域':12,'天眼追踪':16,'生命链接':10,'声呐探测':5}[n]||1),0,1);
      const x=cx+(G.t<G.player.summaryUntil?213:-73)*s,yy=y-(86+i*31)*s;
      this.slant(x,yy,122*s,23*s,PANEL2,4*s);
      this.rect(x+3*s,yy+21*s,v*116*s,2*s,L.color);
      this.text(n,x+11*s,yy+11*s,12*s,WHITE,'left',700);
      this.text(t.toFixed(1)+'s',x+112*s,yy+11*s,13*s,L.color,'right',700);
    });
  }
  // ---------- bottom right: weapons ----------
  drawWeapon(s) {
    const g = this.g, P = G.player;
    const x1 = this.w - 34 * s, yb = this.h - 34 * s;
    const selected=P.swap>0&&G.VM?.cur>=0?G.VM.cur:P.gun;
    const W = equipped(P,selected), O = equipped(P,1-selected);
    // main weapon card
    const cw = 300 * s, ch = 78 * s, cx = x1 - cw, cy = yb - ch;
    this.slant(cx,cy,cw,ch,'rgba(6,15,26,.85)',10*s);
    this.slant(cx+8*s,cy,cw-8*s,2*s,W.color,1);
    this.rect(cx + cw - 6 * s, cy + 8 * s, 3 * s, ch - 16 * s, W.color);
    const ammo=P.ammo[selected], loading=selected===P.gun&&betweenMags(P), low=!W.loose&&ammo<=Math.ceil(W.cap*.2);
    if (P.grenade) {
      this.text(String(P.frags), x1 - 18 * s, cy + 38 * s, 44 * s, WHITE, 'right', 700);
      kitMark(g,6,cx+122*s,cy+22*s,1.063*s,'#ffbd62');
      this.text('破片手雷', cx + 22 * s, cy + 22 * s, 15 * s, WHITE, 'left', 700);
      this.text(P.frags>1?'左键投掷  ·  按住 G 备好下一枚':'左键投掷  ·  G 收起', cx + 22 * s, cy + 49 * s, 13 * s, '#cce0e9','left',600);
    } else {
      if(loading)this.text('装填',x1-64*s,cy+38*s,24*s,'#ffd28a','right',800);
      else if(W.loose)this.text(W.id==='GL-60'?'∞':'200',x1-25*s,cy+38*s,44*s,W.color,'right',800);
      else this.text(String(ammo).padStart(2, '0'), x1 - 64 * s, cy + 38 * s, 46 * s, low ? '#ff5a3c' : WHITE, 'right', 700);
      if(!W.loose)this.text(`/ ${W.cap}`, x1 - 18 * s, cy + 46 * s, 15 * s, GREY, 'right', 600);
      kitMark(g,weaponSlot(P,selected),cx+107*s,cy+22*s,1.183*s,W.color);
      this.text(W.name, cx + 22 * s, cy + 22 * s, 17 * s, WHITE, 'left', 700);
      this.text(`${W.id}  ·  ${W.type}`, cx + 22 * s, cy + 43 * s, 11 * s, GREY);
      const mode=selected===0?(P.semi?'单发':P.ordnance?'高速连射':'全自动'):W.loose?(P.kit===2?'触爆':'斩击'):P.ordnance?'磁轨':'泵动';
      this.slant(cx + 22 * s, cy + 54 * s, 52 * s, 15 * s, W.color, 3 * s);
      this.text(mode, cx + 48 * s, cy + 61.5 * s, 10 * s, '#121416', 'center', 800, false);
      const count=W.loose?10:W.cap>40?20:W.cap,bars=(cw-144*s)/count;
      const steps=W.loose?1-clamp(P.fireT/W.delay,0,1):loading?clamp((.765-P.reload/P.reloadTotal)/.42,0,1)*W.cap:ammo;
      for(let i=0;i<count;i++){
        const x=x1-165*s+i*bars,w=bars-s,k=clamp(steps*count/W.cap-i,0,1);
        this.rect(x,cy+64*s,w,5*s,'#414955');
        if(k)this.rect(x,cy+64*s,k*w,5*s,loading?'#ffbd62':low?'#ff653a':W.color);
      }
      if (P.holster) this.text('已收枪', cx + 90 * s, cy + 61 * s, 11 * s, GREY);
    }
    // secondary weapon slot
    const sw = 216 * s, sy = cy - 34 * s;
    this.slant(x1 - sw, sy, sw, 28 * s, 'rgba(16,18,21,0.45)', 6 * s);
    this.text(`[${2 - selected}]`, x1 - sw + 14 * s, sy + 14 * s, 11 * s, GREY);
    this.text(`${O.name}  ${O.id}`, x1 - sw + 44 * s, sy + 14 * s, 12 * s, '#d6d8da');
    kitMark(g,weaponSlot(P,1-selected),x1-76*s,sy+14*s,.853*s,O.color);
    this.text(O.loose?P.kit===2?'∞':'200':`${P.ammo[1 - selected]}`, x1 - 14 * s, sy + 14 * s, 12 * s, GREY, 'right');
    if(P.beacons) {
      const lost=G.my.some(u=>u.eliminated),y=sy-32*s;
      this.slant(x1-sw,y,sw,26*s,lost?'#104039ed':'#0c1822bb',6*s);
      this.text(lost?'[H] 长按召回队友':'[H] 便携式复活器',x1-sw+12*s,y+13*s,13*s,'#84ffd7','left',700);
      this.text('×'+P.beacons,x1-14*s,y+13*s,13*s,WHITE,'right');
    }
    const x=cx-100*s,y=cy+41*s;
    this.slant(x,y,96*s,37*s,PANEL2,5*s);
    this.slant(x+7*s,y+8*s,22*s,21*s,'#ffa766',3*s);
    this.text('G',x+18*s,y+19*s,13*s,'#0b1621','center',800,false);
    kitMark(g,6,x+47*s,y+19*s,.795*s,'#ffd09c');
    this.text(P.frags,x+84*s,y+19*s,18*s,'#ffa766','right',800);
  }
  // ---------- minimap ----------
  packageGlyph(x,y,r,a=0,gear=false) {
    const g=this.g;
    g.save();g.translate(x,y);g.rotate(a);
    g.strokeStyle='#391009';g.lineWidth=1.8;
    g.fillStyle=gear?'#ff2348':'#ff7137';g.beginPath();g.moveTo(0,1.23*r);g.lineTo(-r,.13*r);
    g.lineTo(-.84*r,-.88*r);g.lineTo(.84*r,-.88*r);g.lineTo(r,.13*r);g.closePath();g.stroke();g.fill();
    g.strokeStyle=WHITE;g.lineWidth=r*.22;
    if(gear)g.rotate(Math.PI);
    g.beginPath();g.moveTo(-r*.52,-r*.24);g.lineTo(0,r*.355);g.lineTo(r*.52,-r*.24);g.stroke();g.restore();
  }
  drawAction(s,r){
    const {a,b,time:t,finish:f,span}=r;
    const col=f?'#ff734e':'#59f5c6',w=this.w,h=this.h,cx=w*.5,g=this.g;
    const edge=15*s;
    const y=h-86*s;
    const you=a===G.player;
    const move=t<1.77?'螺旋暴风踢':t<4.44?'连击  × '+(r.hits||0):'升龙拳';
    const label=f?(you?move:'正在被处决'):(you?'拉起队友':'正在被救援');
    const partner=you?b:a;
    this.slant(cx-182*s,y-27*s,364*s,49*s,'#07121bde',11*s);
    this.text(label,cx-158*s,y-9*s,16*s,col,'left',800);
    this.text(partner.name,cx-49*s,y-9*s,14*s,WHITE);
    this.text((span-t).toFixed(1)+' s',cx+157*s,y-9*s,16*s,WHITE,'right',750);
    this.rect(cx-157*s,y+8*s,314*s,3*s,'#8191a4');
    this.rect(cx-157*s,y+8*s,314*s*t/span,3*s,col);
    const help=Math.max(12,16*s),baseline=h-29*s;
    this.slant(cx-104*s,baseline-17*s,208*s,34*s,'#081523cc',7*s);
    if(you){
      this.rect(cx-12*s,baseline-12*s,24*s,24*s,WHITE);
      this.text('E',cx,baseline,help,'#0a151b','center',850,false);
      this.text('松开',cx-19*s,baseline,help,WHITE,'right',750);
      this.text('中止',cx+19*s,baseline,help,WHITE,'left',750);
    }else this.text(f?'队友可射击对手打断':'救援中  ·  已止血',cx,baseline,help,WHITE,'center',750);
    if(G.player.outside||G.t-a.lastHit<2.4||G.t-b.lastHit<2.4){
      const risk=(f&&!you)?b:a;
      this.slant(cx-139*s,edge+8*s,278*s,31*s,'#0a131de0',8*s);
      const x=cx-8*s,ry=edge+16*s;
      this.text(G.player.outside?'圈外  ·  持续失血':'交火中  ·  '+Math.ceil(risk.hp)+' HP',cx-123*s,ry+7*s,14*s,'#ffad88','left',750);
      this.rect(x,ry,131*s,5*s,'#4b5261');
      this.rect(x,ry,131*s*risk.shield/Math.max(1,risk.shieldMax),5*s,'#94ddff');
      this.rect(x,ry+8*s,131*s,6*s,'#4b5261');
      this.rect(x,ry+8*s,131*s*clamp(risk.hp/100,0,1),6*s,risk.hp<40?RED:WHITE);
    }
    const R=G.radio;
    if(R?.action===r&&R.until>G.t)this.caption(s,R,y-58*s,true);
    if(f){
      const light=clamp(1-(t-(r.impact??-3))*9,0,1);
      if(light>0){
        const end=r.hits===13;
        g.globalAlpha=light*(end?.61:you?.129:.347);
        g.drawImage(this.contactRims[+you],0,0,w,h);g.globalAlpha=1;
      }
    }
    this.drawGrenadeThreat(s);
  }
  drawSpectator(s){
    const w=G.watch,u=w.unit,g=this.g,cx=this.w*.5,y=this.h-101*s;
    const color=SQUAD_COLORS[G.my.indexOf(u)]||'#6dffd1';
    const all=G.my.filter(v=>v.alive&&!v.down);
    this.slant(cx-235*s,y,470*s,83*s,'#07131cef',12*s);
    this.slant(cx-235*s,y,8*s,83*s,color,12*s);
    if(this.faces?.[u.legend])g.drawImage(this.faces[u.legend],cx-207*s,y+11*s,61*s,61*s);
    this.text('观战中',cx-133*s,y+19*s,13*s,GREY);
    this.text(u.name,cx-79*s,y+19*s,17*s,color,'left',800);
    if(all.length>1)this.text('[E] 切换队友',cx+208*s,y+19*s,12*s,WHITE,'right');
    this.rect(cx-133*s,y+34*s,288*s,5*s,'#66717d');
    this.rect(cx-133*s,y+34*s,288*s*u.shield/u.shieldMax,5*s,TIERS[tierOf(u.shieldMax)].color);
    this.rect(cx-133*s,y+42*s,288*s,6*s,'#405163');
    this.rect(cx-133*s,y+42*s,288*s*clamp(u.hp,0,100)/100,6*s,WHITE);
    this.text(Math.ceil(u.hp+u.shield)+'',cx+207*s,y+40*s,16*s,WHITE,'right',700);
    this.text(w.status||'等待队友召回',cx-133*s,y+64*s,13*s,'#ffcb68');
    if(w.stage>0)this.slant(cx-224*s,y+80*s,448*s*w.stage,3*s,'#5ff8c5',2*s);
    const pod=w.pod;
    if(pod&&!pod.open){
      const q=this.project(pod.x,pod.y+3,pod.z);
      if(!q.behind&&q.x>32*s&&q.x<this.w-32*s&&q.y<this.h-123*s){
        this.packageGlyph(q.x,Math.max(77*s,q.y),15*s,0);
        manifest(this,pod,q.x,Math.max(77*s,q.y)+34*s,s);
        this.text('召回器  '+Math.round(Math.hypot(u.x-pod.x,u.z-pod.z))+'m',q.x,Math.max(77*s,q.y)-26*s,14*s,'#ffc466','center');
      }
    }
    for(const v of G.my)if(v!==u&&v.alive){
      const q=this.project(v.x,v.y+(v.down?1:2.2),v.z);
      if(!q.behind)this.text(v.name+(v.down?' · 倒地':''),q.x,q.y,14*s,v.down?RED:SQUAD_COLORS[G.my.indexOf(v)],'center',700);
    }
  }
  liftMarks(s,k,x=0,z=0,angle=0,big=false){
    const g=this.g;
    g.save();
    g.lineJoin='round';g.lineWidth=1.94*s;g.strokeStyle='#ffd779';g.fillStyle='#172331';
    for(const l of G.MAP.lifts){
      const dx=l.base.x-x,dz=l.base.z-z;
      if(!big&&dx*dx+dz*dz>39*39)continue;
      g.save();g.translate(dx*k,dz*k);g.rotate(-angle);
      g.fillRect(-5.4*s,-6*s,10.8*s,12*s);
      g.beginPath();
      for(const h of [-1.28,2.89]){
        g.moveTo(-3.16*s,h*s);g.lineTo(0,(h-2.39)*s);g.lineTo(3.16*s,h*s);
      }
      g.stroke();g.restore();
    }
    g.restore();
  }
  scars(k,x=0,z=0){
    const g=this.g;
    g.save();g.scale(k,k);g.translate(-x,-z);g.lineWidth=.754;
    for(const f of G.fracture.scars){
      const {min,max}=f.bounds;
      g.fillStyle='#463732d9';g.strokeStyle='#dbab76';
      g.fillRect(min.x,min.z,max.x-min.x,max.z-min.z);
      g.beginPath();
      for(const s of [1,-1]){
        const a=s>0?min.x:max.x,b=s>0?min.z:max.z;
        g.moveTo(a,b+2*s);g.lineTo(a,b);g.lineTo(a+3*s,b);
        g.moveTo(a+s,b+s);g.lineTo(f.center.x-.72*s,f.center.z-.72*s);
      }
      g.stroke();
    }
    g.restore();
  }
  drawMinimap(s) {
    s=this.mapScale(s);
    const g=this.g,P=G.watch?.unit||G.player,R=G.ring;
    const size = 190 * s, x = 30 * s, y = 30 * s, cx = x + size / 2, cy = y + size / 2;
    const ship=G.drop?.phase==='ship';
    const view=G.watch?.yaw??(G.pair?G.E.camera.rotation.y:P.yaw);
    const span = ship ? 360 : P.air ? 230 : 110; // meters across
    const k = size / span;
    g.save();
    this.rect(x - 3, y - 3, size + 6, size + 6, 'rgba(10,12,14,0.6)');
    this.clip(x,y,size,size);
    g.translate(cx, cy);
    g.rotate(P.air && G.drop?.phase === 'ship' ? 0 : view);
    const px = ship?0:P.x, pz = ship?0:P.z;
    if (this.mapImg) {
      const S = this.mapS, iw = this.mapImg.width;
      g.globalAlpha = .87;
      g.drawImage(this.mapImg, (-S / 2 - px) * k, (-S / 2 - pz) * k, S * k, S * k);
      g.globalAlpha = 1;
    }
    this.scars(k,px,pz);
    // ring
    this.ringPath(g, (R.x - px) * k, (R.z - pz) * k, R.r * k, size * 3);
    if (R.tr !== undefined && R.tr < R.r) {
      g.setLineDash([5, 4]); g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1.5;
      g.beginPath(); g.arc((R.tx - px) * k, (R.tz - pz) * k, R.tr * k, 0, TAU); g.stroke(); g.setLineDash([]);
    }
    if(!ship&&!P.air)this.liftMarks(s,k,px,pz,P.yaw);
    // drop path
    if (G.drop?.phase) { g.strokeStyle = 'rgba(120,220,255,0.8)'; g.setLineDash([6, 5]); g.lineWidth = 2; g.beginPath(); g.moveTo((0 - px) * k, (160 - pz) * k); g.lineTo((0 - px) * k, (-200 - pz) * k); g.stroke(); g.setLineDash([]); }
    // ping
    if (G.ping && G.ping.until > G.t) { const pg = G.ping; g.strokeStyle = pg.kind === 1 ? '#ff4a2e' : '#ffc24a'; g.lineWidth = 2; g.beginPath(); g.arc((pg.x - px) * k, (pg.z - pz) * k, 5, 0, TAU); g.stroke(); }
    for(const pod of G.supplies.concat(G.salvage))if(!pod.open){
      const ux=(pod.x-px)*k,uz=(pod.z-pz)*k;
      const xx=ux*Math.cos(P.yaw)-uz*Math.sin(P.yaw),zz=ux*Math.sin(P.yaw)+uz*Math.cos(P.yaw);
      const f=Math.min(1,(size*.5-10*s)/Math.max(.001,Math.abs(xx),Math.abs(zz)));
      this.packageGlyph(ux*f,uz*f,7.7*s,-P.yaw,pod.salvaged);
    }
    if(G.focus){
      const f=G.focus,x=(f.x-px)*k,z=(f.z-pz)*k;
      const pulse=clamp((G.t-(f.pulseAt??G.t))/.31,0,1);
      g.fillStyle='#ff553b';g.strokeStyle='#fff0ce';g.lineWidth=1.5;
      g.beginPath();g.arc(x,z,4.9*s,0,TAU);g.fill();g.stroke();
      g.globalAlpha=1-pulse;g.beginPath();g.arc(x,z,(7+15*pulse)*s,0,TAU);g.stroke();g.globalAlpha=1;
    }
    // enemies revealed or firing nearby
    const tags = [];
    const scanning = G.reveal.scanUntil > G.t, ult = G.reveal.ultUntil > G.t;
    for (const u of G.units) {
      if (!u.alive || u.team === 0 || u.air) continue;
      const near = Math.hypot(u.x - px, u.z - pz) < 40 && G.t - (u.lastShot || -9) < 0.6;
      if (!(ult || (scanning && G.reveal.scanned.has(u)) || near)) continue;
      g.fillStyle = '#ff3a26'; g.beginPath(); g.arc((u.x - px) * k, (u.z - pz) * k, 3.2, 0, TAU); g.fill();
    }
    // teammates
    G.my.forEach((u, i) => {
      if (ship || u === P || !u.alive) return;
      g.save(); g.translate((u.x - px) * k, (u.z - pz) * k); g.rotate(-u.yaw);
      g.fillStyle = u.down ? RED : SQUAD_COLORS[i]; g.beginPath(); g.moveTo(0, -5); g.lineTo(4, 4); g.lineTo(-4, 4); g.closePath(); g.fill();
      g.restore();
    });
    g.restore();
    g.save();
    g.translate(cx,cy+(ship?P.z*k:0));
    if (G.drop?.phase === 'ship') g.rotate(-P.yaw);
    const cone = g.createRadialGradient(0, 0, 0, 0, 0, 60 * s);
    cone.addColorStop(0, 'rgba(255,255,255,0.22)'); cone.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = cone; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 60 * s, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); g.closePath(); g.fill();
    g.fillStyle = WHITE; g.beginPath(); g.moveTo(0, -7 * s); g.lineTo(5.5 * s, 6 * s); g.lineTo(0, 3 * s); g.lineTo(-5.5 * s, 6 * s); g.closePath(); g.fill();
    g.restore();
    // N marker
    const na = P.air && G.drop?.phase === 'ship' ? 0 : view;
    const nx = cx + Math.sin(na) * (size / 2 - 10 * s), ny = cy - Math.cos(na) * (size / 2 - 10 * s);
    this.text('N', Math.max(x + 8, Math.min(x + size - 8, nx)), Math.max(y + 8, Math.min(y + size - 8, ny)), 12 * s, '#ffc24a', 'center', 800);
    // ring status under minimap
    const ry = y + size + 10 * s;
    const closing = R.closing, left = Math.max(0, R.end - G.t);
    this.slant(x - 3, ry, size + 6, 30 * s, closing ? 'rgba(200,50,30,0.85)' : PANEL2, 6 * s);
    const label = R.end === Infinity ? '最终决战' : closing ? `信号圈收缩中` : `第 ${Math.min(5, R.index + 1)} 轮 · 收缩倒计时`;
    this.text(label, x + 8 * s, ry + 15 * s, 12 * s, WHITE, 'left', 700);
    if (R.end !== Infinity) this.text(fmt(left), x + size - 4 * s, ry + 15 * s, 15 * s, WHITE, 'right', 700);
    // progress bar
    if (R.end !== Infinity) {
      const ph = RING[R.index] || [0, 1, 1];
      const tot = closing ? ph[2] : ph[1];
      this.rect(x - 3, ry + 30 * s, (size + 6) * (1 - left / tot), 2 * s, closing ? '#ffb09a' : 'rgba(255,255,255,0.5)');
    }
    if(!ship&&!P.air){
      const dx=R.x-P.x,dz=R.z-P.z,off=Math.hypot(dx,dz)-R.r;
      const hot=off>0,final=R.r<=.5;
      if(hot||closing&&!final&&off>-8){
        const bearing=Math.atan2(dx,-dz)+view;
        const col=hot?'#ff5932':'#f2ac4a',yb=ry+52*s;
        this.slant(x-3,yb-15*s,size+6,32*s,'rgba(9,16,23,.91)',5*s);
        this.slant(x-3,yb-15*s,36*s,32*s,hot?'#bb321e':'#996022',5*s);
        if(!final){
          g.save();g.translate(x+15*s,yb+s);g.rotate(bearing);
          g.fillStyle='#fff6da';g.scale(s,s);
          g.beginPath();g.moveTo(0,-12);g.lineTo(9,9);g.lineTo(0,5);g.lineTo(-9,9);g.fill();g.restore();
        }else this.text('!',x+15*s,yb,19*s,WHITE,'center',900);
        const label=final?'全域危险':hot?'回圈 '+Math.ceil(off)+'m':'圈壁逼近';
        this.text(label,x+39*s,yb+s,15*s,WHITE,'left',800);
        const risk=P.down?'倒地':!hot?Math.ceil(-off)+'m':'−'+RING_DPS[Math.min(R.index,RING_DPS.length-1)]+' HP/s';
        this.text(risk,x+size-5*s,yb+s,13*s,col,'right',700);
      }
    }
  }
  ringPath(g, x, y, r, big) {
    g.fillStyle = 'rgba(200,40,20,0.32)';
    g.beginPath(); g.rect(-big, -big, big * 2, big * 2); g.arc(x, y, Math.max(0.1, r), 0, TAU, true); g.fill('evenodd');
    g.strokeStyle = '#ff5a2e'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, Math.max(0.1, r), 0, TAU); g.stroke();
  }
  // ---------- compass ----------
  drawCompass(s) {
    const g=this.g,P=G.watch?.unit||G.player;
    const cx = this.w / 2, y = 9 * s, W = Math.min(520 * s, this.w * 0.4);
    const yaw=G.watch?.yaw??(G.pair?G.E.camera.rotation.y:P.yaw);
    const heading = ((-yaw * 180 / Math.PI) % 360 + 360) % 360;
    const pxPerDeg = W / 120;
    g.drawImage(this.headingBand,cx-W/2,y-3*s,W,35*s);
    this.rect(cx-s,y-3*s,2*s,11*s,'#ffd472');
    g.save(); this.clip(cx-W/2,y-6,W,40*s);
    for (let d = Math.floor(heading - 70); d <= heading + 70; d++) {
      if (d % 5) continue;
      const x = cx + (d - heading) * pxPerDeg;
      const a = 1 - Math.abs(x - cx) / (W / 2);
      g.globalAlpha = Math.min(1,Math.max(0, a*1.9));
      const dd = ((d % 360) + 360) % 360;
      if (dd % 45 === 0) this.text(['北', '东北', '东', '东南', '南', '西南', '西', '西北'][dd / 45], x, y + 20 * s, 14 * s, dd === 0 ? '#ffc24a' : WHITE, 'center', 700);
      else if (dd % 15 === 0) { this.rect(x - 0.5, y + 2, 1.5, 7 * s, WHITE); this.text(String(dd), x, y + 20 * s, 12 * s, WHITE, 'center'); }
      else this.rect(x - 0.5, y + 4, 1, 4 * s, 'rgba(255,255,255,0.6)');
    }
    g.globalAlpha = 1;
    for(const [i,u] of G.my.entries()){
      if(u===P||!u.alive)continue;
      const b=Math.atan2(u.x-P.x,P.z-u.z)+yaw;
      const dx=Math.atan2(Math.sin(b),Math.cos(b))*180/Math.PI;
      if(Math.abs(dx)<58)this.text(u.down?'+':i+1,cx+dx*pxPerDeg,y+4*s,12*s,u.down?RED:SQUAD_COLORS[i],'center',800);
    }
    for(const c of G.supplies.concat(G.salvage))if(!c.open){
      const a=Math.atan2(c.x-P.x,P.z-c.z)+yaw;
      const dx=Math.atan2(Math.sin(a),Math.cos(a))*180/Math.PI;
      if(Math.abs(dx)<61)this.packageGlyph(cx+dx*pxPerDeg,y+5*s,6*s,0,c.salvaged);
    }
    const call=P.air?G.radio:G.comms?.heading;
    const az=P.air?call?.bearing:call?.az;
    if(az!=null&&call.until>G.t&&(!call.targetPing||call.targetPing===G.focus&&call.targetPing.side)){
      const b=az+yaw;
      const dx=Math.atan2(Math.sin(b),Math.cos(b))*180/Math.PI*pxPerDeg;
      const x=cx+clamp(dx,10*s-W*.5,W*.5-10*s),edge=Math.abs(dx)>W*.5-10*s;
      const flash=Math.max(0,1-(G.t-call.start)*2.17);
      const size=Math.max(6.8,8.3*s)*(1+.36*flash);
      g.save();g.globalAlpha=Math.min(1,(call.until-G.t)*4);
      g.translate(x,y+4*s);
      if(edge)g.rotate(dx>0?-Math.PI/2:Math.PI/2);
      g.scale(size,size);
      g.lineJoin='round';g.strokeStyle='#2d110b';g.lineWidth=.27;
      g.fillStyle=flash>.42?'#ffda81':'#ff8147';
      g.beginPath();g.moveTo(0,.99);g.lineTo(1,-.54);g.lineTo(0,-.21);g.lineTo(-1,-.54);g.closePath();
      g.stroke();g.fill();
      g.restore();
    }
    // ping on compass
    if (G.ping && G.ping.until > G.t) {
      const b = ((Math.atan2(G.ping.x - P.x, -(G.ping.z - P.z)) * 180 / Math.PI) + 360) % 360;
      let dd = b - heading; if (dd > 180) dd -= 360; if (dd < -180) dd += 360;
      const x = cx + dd * pxPerDeg;
      this.text('◆', Math.max(cx - W / 2 + 6, Math.min(cx + W / 2 - 6, x)), y + 4 * s, 11 * s, G.ping.kind === 1 ? '#ff4a2e' : '#ffc24a', 'center');
    }
    g.restore();
    this.slant(cx-22*s,y+29*s,44*s,17*s,'rgba(7,13,23,.54)',4*s);
    this.text(String(Math.round(heading) % 360).padStart(3, '0'), cx, y + 39 * s, 12 * s, WHITE, 'center', 700);
    // Relative to the view, including when the safe boundary is behind us.
    const r=G.ring,rx=r.x-P.x,rz=r.z-P.z;
    if(!P.air&&r.r>.5&&Math.hypot(rx,rz)>r.r){
      const a=Math.atan2(rx,-rz)+yaw,angle=Math.atan2(Math.sin(a),Math.cos(a));
      const pos=clamp(angle*180/Math.PI*pxPerDeg,12*s-W*.5,W*.5-12*s);
      g.save();g.translate(cx+pos,y+26*s);g.scale(s,s);
      if(Math.abs(angle)>.995)g.rotate(angle);
      g.lineWidth=4;g.lineJoin='round';g.strokeStyle='#172531';
      g.beginPath();g.moveTo(-7,4);g.lineTo(0,-3);g.lineTo(7,4);g.stroke();
      g.lineWidth=2.5;g.strokeStyle='#89ffdf';g.stroke();g.restore();
    }
  }
  // ---------- top right (Bpex competitive stats: Squads / Alive / Kills / Damage) ----------
  drawTopRight(s) {
    const P = G.player;
    const x1 = this.w - 30 * s, y = 30 * s;
    const sq = squadsLeft();
    const aliveN = G.units.filter((u) => u.alive).length;
    this.slant(x1 - 356 * s, y, 92 * s, 36 * s, PANEL2, 7 * s);
    this.text('小队', x1 - 344 * s, y + 18 * s, 11 * s, GREY);
    this.text(String(sq), x1 - 274 * s, y + 18 * s, 20 * s, WHITE, 'right', 700);
    this.slant(x1 - 260 * s, y, 86 * s, 36 * s, PANEL2, 7 * s);
    this.text('存活', x1 - 248 * s, y + 18 * s, 11 * s, GREY);
    this.text(String(aliveN), x1 - 184 * s, y + 18 * s, 20 * s, WHITE, 'right', 700);
    this.slant(x1 - 170 * s, y, 76 * s, 36 * s, 'rgba(200,50,30,0.86)', 7 * s);
    this.text('淘汰', x1 - 158 * s, y + 18 * s, 11 * s, '#ffd8cf');
    this.text(String(P.kills), x1 - 104 * s, y + 18 * s, 20 * s, WHITE, 'right', 700);
    this.slant(x1 - 90 * s, y, 90 * s, 36 * s, PANEL2, 7 * s);
    this.text('伤害', x1 - 78 * s, y + 18 * s, 11 * s, GREY);
    this.text(String(Math.round(P.damage || 0)), x1 - 10 * s, y + 18 * s, 18 * s, '#ffc24a', 'right', 700);
    // kill feed
    let ky=y+44*s;
    const king=G.king;
    if(king){
      const g=this.g,age=G.t-G.crownAt,gold='#ffd071';
      const mine=king===P,label=mine?'你':king.name;
      this.font(14*s,700);
      const wide=Math.max(206*s,g.measureText(label).width+149*s);
      const x=x1-wide;
      this.slant(x,ky,wide,30*s,mine?'#452607f5':'#14191eef',6*s);
      this.slant(x,ky,89*s,30*s,gold,6*s);
      this.slant(x+83*s,ky+28*s,(wide-89*s),2*s,'#ffbf47aa',2*s);
      g.save();g.translate(x+19*s,ky+14*s);
      const z=s*(1+.24*Math.exp(-age*3.7)*Math.sin(age*18));g.scale(z,z);
      g.beginPath();g.moveTo(-9,-6);g.lineTo(-4,-2);g.lineTo(0,-8);g.lineTo(4,-2);
      g.lineTo(9,-6);g.lineTo(6,4);g.lineTo(-6,4);g.closePath();
      g.fillStyle='#281d11';g.fill();g.fillRect(-6,5.5,12,2);g.restore();
      this.text('击杀王',x+35*s,ky+15*s,14*s,'#2a1e09','left',850,false);
      this.text(label,x+98*s,ky+15*s,14*s,mine?gold:WHITE,'left',700);
      this.text(String(king.kills),x1-13*s,ky+15*s,18*s,gold,'right',850);
      ky+=36*s;
    }
    G.killfeed = G.killfeed.filter((k) => k.until > G.t);
    for (const k of G.killfeed) {
      const a = Math.min(1, (k.until - G.t) / 0.6, (G.t - k.start) * 6);
      this.g.globalAlpha = a;
      const u=Math.max(s,Math.min(.82,this.w/1024));
      this.font(13*u,700);
      const wa=this.g.measureText(k.a).width,wb=this.g.measureText(k.b).width;
      const short=k.item===6||k.item===7||k.item===9;
      const wi=(short?46:70)*u,total=wa+wb+wi+36*u;
      this.slant(x1-total,ky,total,26*u,k.mine?'rgba(179,44,24,.92)':PANEL,6*u);
      this.text(k.b,x1-11*u,ky+13*u,13*u,k.mine?WHITE:k.bColor,'right',700);
      if(k.confirmed&&G.t-k.confirmed<.38){
        const pulse=1-(G.t-k.confirmed)/.38;
        this.g.globalAlpha=a*pulse;
        this.slant(x1-total,ky+24*u,total*(1-pulse*.55),2*u,'#ffe2a1',2*u);
        this.g.globalAlpha=a;
      }
      feedMark(this.g,k,x1-wb-(short?48:60)*u,ky+13*u,u);
      this.text(k.a,x1-24*u-wb-wi,ky+13*u,13*u,k.aColor,'right',700);
      this.g.globalAlpha = 1;
      ky += 30 * u;
    }
  }
  // ---------- toasts, banner, radio ----------
  takedowns(s,p){
    const g=this.g,k=this.stackScale(s);
    const now=G.t,rows=p.receipts.filter(a=>now>=a.at&&now-a.at<2.65);
    // Build upward from a fixed gap above the radio. An ADS transition
    // must never sweep the counter, contact badges or squad vitals.
    let y=this.stackBase(s,k);
    for(let i=0;i<rows.length;i++){
      const a=rows[i],age=now-a.at,fresh=i===0;
      const w=clamp(age/.16,0,1),pop=(1-w)**3;
      const h=fresh?18:14,rank=fresh&&a.n>1&&now-a.born<2.677;
      const ink=a.kill?'#ff6a4b':'#ffb251';
      const label=a.finish?'处决':a.wipe?'灭队':a.kill?a.damage?'淘汰':'补杀':'击倒';
      const extra=fresh&&a.bonus>0?119:0;
      const x=-((a.damage?285:197)+extra)*.5;
      g.save();
      g.globalAlpha=Math.min(1,(2.65-age)*3.6,.53+age*10)*(fresh?1:i===1?.813:.754);
      const f=k*(fresh?1+.041*pop:.866);
      g.translate(34*s+((rank?69:0)-x)*f,y-4*pop*f);
      g.scale(f,f);
      this.slant(x,-h,-2*x,2*h,'#07111ee8',9);
      this.slant(x+1,-h,14,2*h,ink,9);
      this.slant(x+10,-h,64,2*h,a.kill?'#76281e':'#78451a',9);
      this.text(label,x+42,1,17,'#fff6eb','center',850,false);
      this.text(a.name,x+79,1,18,WHITE,'left',780);
      if(a.damage){
        const r=-x-14-extra;
        this.rect(r-79,-8,1,16,'#71808a');
        this.text(a.damage,r-36,1,20,ink,'right',900,false);
        this.text('伤害',r,1,15,'#dce5ed','right',700,false);
      }
      if(extra)this.text(a.paid>a.bonus?'击倒合计 +'+a.paid:'击倒回甲 +'+a.bonus,-x-14,1,16,'#85f3ff','right',850,false);
      if(fresh){
        this.slant(x+2,h-2,(-2*x-8)*(1-age/2.65),2,ink,1);
        if(rank){
          this.slant(x-69,-h,72,2*h,'#ffcc6b',9);
          this.text(a.n,x-48,1,24,'#261910','center',950,false);
          this.text('连击',x-20,1,14,'#261910','center',850,false);
        }
        if(pop>.01)this.slant(x+(-2*x-44)*w,-h,12+pop*25,h*2,'rgba(255,246,212,'+pop*.72+')',9);
      }
      g.restore();
      y-=(fresh?34:27)*k;
    }
  }
  drawToasts(s) {
    const cx = this.w / 2;
    const r=G.receipt;
    const p=G.player;
    const summary=G.mode==='play'&&p?.alive&&G.t<p.summaryUntil;
    if(summary)this.takedowns(s,p);
    if(r&&G.t>r.start+.457&&G.t<r.start+3.17&&p?.alive&&!p.down&&p.ads<.34){
      const t=G.t-r.start,n=r.n,k=Math.min(Math.max(s,.803),this.w/447);
      const x=cx-105*k,y=this.h*(summary?.344:.787)+6*k*Math.max(0,1-(t-.457)*5.1);
      this.g.globalAlpha=Math.min(1,(t-.457)*8,(3.17-t)*3.8)*clamp((G.t-(p.lastShot??-1))*2.34,.36,1);
      this.slant(x,y-19*k,210*k,38*k,'rgba(6,15,23,.86)',6*k);
      this.rect(x+5*k,y-12*k,3*k,24*k,TIERS[r.tier].color);
      this.text(r.auto?'自动回收':'回收完成',x+53*k,y,15*k,WHITE,'center',700);
      kitMark(this.g,6,x+109*k,y,.812*k,'#ffa766');
      this.text('手雷 +'+n,x+165*k,y,16*k,'#ffd09c','center',800);
      this.g.globalAlpha=1;
    }
    const T = G.toast;
    if (T && T.until > G.t) {
      const a = Math.min(1, (T.until - G.t) / 0.4, .57+(G.t - T.start) * 6);
      this.g.globalAlpha = a;
      const w = Math.max(260 * s, this.measure(T.text, 15 * s) + 60 * s);
      let x=cx,y=96*s;
      if(T.kind==='break'||G.dmgNums.length){
        const gap=w*.5+71*s;
        const clear=dx=>this.occupied.every(o=>!o.damage||Math.abs(o.x-cx-dx)>o.w+w*.47||Math.abs(o.y-y)>o.h+19*s);
        // Keep the notification still throughout a burst when possible.
        const next=[T.side??(T.kind==='break'?1:0),0,1,-1].find(side=>
          (!side||cx>gap+w*.5+(side>0?362:242)*s)&&clear(gap*side));
        if(next!=null){T.side=next;x+=next*gap}
        else if(!clear(0))this.g.globalAlpha=0;
      }
      this.g.drawImage(this.toastBand,x-w/2,y-15*s,w,30*s);
      this.text(T.text, x, y, 15 * s, T.kind==='cover'?'#95f7dc':T.kind === 'kill' ? '#ff6a4a' : T.kind === 'knock' ? '#ffb25c' : T.kind === 'ult' ? LEGENDS[G.legend].color : WHITE, 'center', 700);
      this.g.globalAlpha = 1;
    }
    const B = G.banner;
    if (B && B.until > G.t) {
      const age = G.t - B.start, a = Math.min(1, (B.until - G.t) / 0.5, age * 5);
      this.g.globalAlpha = a;
      const y = this.h * (G.drop?.phase==='ship'?.135:.22), w = 400 * s * Math.min(1, age * 4);
      this.slant(cx-w/2,y-26*s,w,74*s,'rgba(8,17,27,.78)',16*s);
      this.slant(cx-w/2+14*s,y-26*s,w-16*s,3*s,B.color,1*s);
      this.text(B.title, cx, y - 2 * s, 24 * s, WHITE, 'center', 800);
      if (B.sub) this.text(B.sub, cx, y + 27 * s, 13 * s, '#f0d8d0', 'center', 600);
      this.g.globalAlpha = 1;
    }
    const R=G.radio;
    if(R?.until>G.t)this.caption(s,R,this.h-238*s);
  }
  // ---------- drop HUD ----------
  drawShip(s) {
    const D = G.drop, cx = this.w / 2, y = this.h - 150 * s;
    this.slant(cx - 220 * s, y - 30 * s, 440 * s, 60 * s, PANEL2, 12 * s);
    this.text('跳伞指挥官  ·  你', cx, y - 12 * s, 13 * s, '#ffc24a', 'center', 700);
    this.text(`按 [E] 跳伞     ${Math.max(0, D.left).toFixed(1)}s`, cx, y + 12 * s, 20 * s, WHITE, 'center', 800);
    this.text('[M] 战术地图  ·  中键标记落点  ·  鼠标环视', cx, y + 48 * s, 12 * s, GREY, 'center');
  }
  drawDive(s) {
    const P=G.player,D=G.drop,g=this.g,cx=this.w*.5,cy=this.h*.499;
    const height=D.indicated??D.alt??0;
    const speed=(P.diveSpeed||0)*3.6;
    const light=height<7.6?'#ffce74':'#adf2ff';
    const arm=clamp((D.viewAlt??15)/2.3,.24,1);
    const font=Math.max(.78,s),span=96*s;
    g.save();g.globalAlpha=arm;
    for(const dir of [-1,1]){
      const x=cx+dir*this.w*.235;
      const val=dir>0?height:speed;
      const a=clamp(val/(dir>0?112:140),0,1);
      const y=cy+span*(1-2*a),mid=x+dir*44*font;
      const txt=dir>0?'距落点  m':'航速  km/h';
      this.text(txt,mid,cy-span-17*font,12*font,WHITE,'center',700);
      this.rect(x-1,cy-span,2,span*2,'#10273188');
      this.rect(x-1,y,2,cy+span-y,light);
      for(let i=0;i<=16;i++){
        const ty=cy+span*(1-i/8);
        this.rect(x,ty,dir*(i%4?5:12)*s,i%4?1:1.6,'#e2faffaa');
      }
      this.slant(mid-31*font,y-13*font,62*font,26*font,'#091822cc',4*font);
      g.fillStyle=light;
      g.beginPath();g.moveTo(x,y);g.lineTo(x+9*font*dir,y-5*font);
      g.lineTo(x+9*font*dir,y+5*font);g.fill();
      this.text(String(Math.round(val)),mid,y+.5*font,18*font,light,'center',800);
    }
    if(!D.ready){
      const label=D.reentry?'正在重返战场':height<13?'低空自动制动':
        D.t-D.jumpT<3.2?'W A S D   调整航向     ·     视角向下俯冲':'';
      if(label){
        const y=this.h-98*s,w=this.measure(label,13*font)+84*font;
        g.drawImage(this.toastBand,cx-w/2,y-13*font,w,26*font);
        this.text(label,cx,y,13*font,WHITE,'center',700);
      }
    }
    g.restore();
  }
  drawArc() {
    const g=this.g,arc=G.player.arc,s=this.s, tip=arc[arc.length-1];
    const hit=this.project(tip.x,tip.y,tip.z);
    const hx=hit.x,hy=hit.y,show=!hit.behind&&hit.z>=-1;
    let bounced=false,lastX=-1000,lastY=-1000;
    g.save();
    g.shadowColor='#241409';g.shadowBlur=2;
    for (let i=0;i<arc.length-1;i++){
      const p=arc[i],q=this.project(p.x,p.y,p.z);
      bounced||=p.bounce;
      if(q.behind||q.z< -1||show&&Math.hypot(q.x-hx,q.y-hy)<16*s) continue;
      if(!p.bounce&&Math.hypot(q.x-lastX,q.y-lastY)<5*s)continue;
      lastX=q.x;lastY=q.y;
      g.strokeStyle=g.fillStyle=bounced?'#ffbd59':'#ffefc7';
      if(p.bounce) {
        g.lineWidth=1.6*s;
        g.beginPath();g.arc(q.x,q.y,5*s,0,TAU);g.stroke();
      } else {
        const rad=(1.55+.64*Math.sin(i*.67-G.t*6))*s;
        g.beginPath();g.arc(q.x,q.y,Math.max(1,rad),0,TAU);g.fill();
      }
    }
    if(show){
      g.lineWidth=2.2*s;
      g.fillStyle='#ff743d';g.strokeStyle='#ff633a';
      for(let i=0;i<3;i++){
        const a=TAU*i/3+.26;
        g.beginPath();g.arc(hx,hy,10.4*s,a,a+1.57);g.stroke();
      }
      g.beginPath();g.arc(hx,hy,3*s,0,TAU);g.fill();
      const c=G.E.camera.position, metres=Math.round(Math.hypot(tip.x-c.x,tip.y-c.y,tip.z-c.z));
      this.text(metres+' m',hx+18*s,hy,13*s,'#fff2d1','left',700);
    }
    g.restore();
  }
  // ---------- wheels ----------
  drawPingWheel(s) {
    const g = this.g, cx = this.w / 2, cy = this.h / 2, w = G.ui.wheel;
    const sel = Math.hypot(w.x, w.y) < 11 ? -1 : ((Math.round(Math.atan2(w.x, -w.y) / (Math.PI / 2)) % 4) + 4) % 4;
    g.fillStyle = 'rgba(12,14,16,0.72)'; g.beginPath(); g.arc(cx, cy, 140 * s, 0, TAU); g.arc(cx, cy, 52 * s, 0, TAU, true); g.fill('evenodd');
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 - Math.PI / 2;
      if (i === sel) { g.fillStyle = 'rgba(232,69,42,0.85)'; g.beginPath(); g.arc(cx, cy, 140 * s, a - Math.PI / 4, a + Math.PI / 4); g.arc(cx, cy, 52 * s, a + Math.PI / 4, a - Math.PI / 4, true); g.closePath(); g.fill(); }
      this.text(PING_KINDS[i], cx + Math.cos(a) * 96 * s, cy + Math.sin(a) * 96 * s, 16 * s, WHITE, 'center', 700);
    }
    this.text(sel < 0 ? '取消' : '松开下令', cx, cy, 12 * s, GREY, 'center');
  }
  drawInventory(s) {
    const g = this.g, P = G.player, L = LEGENDS[G.legend];
    this.rect(0, 0, this.w, this.h, 'rgba(8,10,12,0.72)');
    const w = 640 * s, h = 340 * s, x = this.w / 2 - w / 2, y = this.h / 2 - h / 2;
    this.text('背包', x, y - 20 * s, 26 * s, WHITE, 'left', 800);
    this.text(`${L.name}  ·  ${L.role}`, x + w, y - 18 * s, 14 * s, L.color, 'right', 700);
    for (let i = 0; i < 2; i++) {
      const W = equipped(P,i), bx = x + i * (w / 2 + 6 * s), bw = w / 2 - 6 * s;
      this.slant(bx, y, bw, 120 * s, i === P.gun ? 'rgba(40,46,52,0.95)' : PANEL2, 10 * s);
      this.rect(bx + 10 * s, y + 10 * s, 4 * s, 100 * s, W.color);
      kitMark(g,weaponSlot(P,i),bx+bw-64*s,y+27*s,1.544*s,W.color);
      this.text(`[${i + 1}]  ${W.name}`, bx + 26 * s, y + 28 * s, 20 * s, WHITE, 'left', 800);
      this.text(`${W.id}  ·  ${W.type}  ·  ${W.ammo}弹药`, bx + 26 * s, y + 56 * s, 12 * s, GREY);
      this.text(W.loose?P.kit===2?'∞   无限':'200   /   斩击':`${P.ammo[i]} / ${W.cap}`, bx + 26 * s, y + 88 * s, 24 * s, W.color, 'left', 700);
      this.text(`伤害 ${W.dmg}${W.pellets > 1 ? '×' + W.pellets : ''}  ·  射速 ${Math.round(60 / W.delay)}`, bx + bw - 14 * s, y + 92 * s, 11 * s, GREY, 'right');
    }
    const iy = y + 140 * s;
    const linked=G.buffs.linkUntil>G.t;
    const items=[['生命',P.hp+' / 100','#73ffc4'],['护甲',P.shield+' / '+P.shieldMax,'#75dfff'],['破片手雷',P.frags+' / 4','#ffb25c']];
    const bw=(w-12*s)/3;
    items.forEach(([n,v,c],i)=>{
      const bx=x+i*(bw+6*s);
      this.slant(bx,iy,bw,80*s,PANEL2,7*s);
      this.text(n,bx+17*s,iy+22*s,15*s,c,'left',720);
      this.text(v,bx+17*s,iy+54*s,23*s,WHITE,'left',740);
    });
    this.text('5 秒未受伤后，每秒恢复 '+(linked?10:5)+' 点生命   ·   有效伤害的 '+(linked?50:25)+'% 回甲   ·   击倒再回 30 甲',x,iy+110*s,14*s,'#d3e8f4');
    if(P.beacons)this.text('[H] 便携式复活器 ×'+P.beacons+'   ·   长按 2.5 秒召回已淘汰队友',x,iy+143*s,14*s,'#79ffd4','left',700);
    this.text('[TAB] 关闭', x + w, iy + 110 * s, 12 * s, GREY, 'right');
  }
  drawBigMap(s) {
    const g = this.g, P = G.watch?.unit||G.player, R = G.ring;
    this.rect(0, 0, this.w, this.h, 'rgba(8,10,12,0.8)');
    const size = Math.min(this.w, this.h) * 0.8, x = this.w / 2 - size / 2, y = this.h / 2 - size / 2;
    const S = this.mapS || 360, k = size / S;
    if (this.mapImg) g.drawImage(this.mapImg, x, y, size, size);
    g.save(); this.clip(x,y,size,size); g.translate(x + size / 2, y + size / 2);
    this.scars(k);
    this.ringPath(g, R.x * k, R.z * k, R.r * k, size);
    this.liftMarks(s,k,0,0,0,true);
    if (R.tr !== undefined) { g.setLineDash([8, 6]); g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 2; g.beginPath(); g.arc(R.tx * k, R.tz * k, R.tr * k, 0, TAU); g.stroke(); g.setLineDash([]); }
    if (G.drop?.phase) { g.strokeStyle = 'rgba(120,220,255,0.9)'; g.setLineDash([10, 8]); g.lineWidth = 3; g.beginPath(); g.moveTo(0, 160 * k); g.lineTo(0, -200 * k); g.stroke(); g.setLineDash([]); }
    const markers=G.my.filter(u=>u.alive).map(u=>[u.x*k,u.z*k]);
    for(const pod of G.supplies.concat(G.salvage))if(!pod.open){
      const ax=pod.x*k,ay=pod.z*k;
      let x=ax,y=ay;
      for(const [dx,dy] of [[0,28],[0,-28],[78,0],[-78,0],[0,61],[0,-61],[72,-38],[-72,38]]){
        x=clamp(ax+dx*s,-size/2+60*s,size/2-60*s);
        y=clamp(ay+dy*s,-size/2+16*s,size/2-16*s);
        if(!markers.some(([a,b])=>Math.abs(a-x)<71*s&&Math.abs(b-y)<29*s)&&
          !G.MAP.names.some(n=>Math.abs(n.x*k-x)<95*s&&Math.abs(n.z*k-16*s-y)<24*s))break;
      }
      g.strokeStyle='#ffaf4c';g.lineWidth=1.67*s;
      g.beginPath();g.moveTo(ax,ay);g.lineTo(x,y);g.stroke();
      this.packageGlyph(ax,ay,9*s,0,pod.salvaged);manifest(this,pod,x,y,.84*s);
      markers.push([x,y]);
    }
    // names
    for(const n of G.MAP.names){
      const X=n.x*k,Z=n.z*k-(n.x||n.z?16:19)*s;
      const sz=Math.min(13*s,7.04*k),w=this.measure(n.name,sz)+11*s;
      this.rect(X-w/2,Z-9*s,w,18*s,'rgba(10,16,24,.73)');
      this.text(n.name,X,Z,sz,WHITE,'center',700,false);
    }
    // squad
    G.my.forEach((u, i) => { if (!u.alive) return; g.fillStyle = SQUAD_COLORS[i]; g.beginPath(); g.arc(u.x * k, u.z * k, u === P ? 6 : 4.5, 0, TAU); g.fill(); });
    if (G.ping && G.ping.until > G.t) { g.strokeStyle = '#ffc24a'; g.lineWidth = 2.5; g.beginPath(); g.arc(G.ping.x * k, G.ping.z * k, 8, 0, TAU); g.stroke(); }
    g.restore();
    // cursor
    const cu = G.ui.cursor;
    cu.x = Math.max(-size / 2, Math.min(size / 2, cu.x)); cu.y = Math.max(-size / 2, Math.min(size / 2, cu.y));
    const clip=Math.min(1,167*k/Math.max(.001,Math.hypot(cu.x,cu.y)));
    const mx=this.w/2+cu.x*clip,my=this.h/2+cu.y*clip;
    g.strokeStyle = WHITE; g.lineWidth = 1.5; g.beginPath(); g.moveTo(mx - 10, my); g.lineTo(mx + 10, my); g.moveTo(mx, my - 10); g.lineTo(mx, my + 10); g.stroke();
    this.text('赤砂峡谷  RED SAND CANYON', x, y - 18 * s, 18 * s, WHITE, 'left', 800);
    const point=G.ui.mapCursorWorld={x:cu.x*clip/k,z:cu.y*clip/k};
    this.text(x>245*s?'M   /   战术地图':'[M] 关闭',x+size,y-16*s,14*s,'#ffd779','right',800);
    tacticalKey(this,s,x,y,size,P,point);
  }
}
export function fmt(t) { t = Math.max(0, Math.ceil(t)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; }
