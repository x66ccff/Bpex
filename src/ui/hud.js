import {manifest} from './manifest.js';
import {relief,tacticalKey} from './relief.js';
// Bpex 2D HUD rendered on a canvas overlay.
import * as THREE from 'three';
import {insignia} from './insignia.js';
import {clamp} from '../core/math.js';
import { G } from '../game/state.js';
import { LEGENDS, equipped, MEDS, EVO, TIERS, tierOf, PING_KINDS, SQUAD_COLORS, RING } from '../game/defs.js';
import { squadsLeft, unitColor } from '../game/combat.js';
import { smartMed, betweenMags } from '../game/player.js';
import { input } from '../core/input.js';
import { lineOfSight } from '../world/collision.js';

const FONT = 'Bahnschrift, "DIN Alternate", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif';
const RED = '#e8452a', WHITE = '#f2f2ef', GREY = '#a9aeb3', PANEL = 'rgba(16,18,21,0.62)', PANEL2 = 'rgba(16,18,21,0.82)';
const _v = new THREE.Vector3();
const TAU = Math.PI * 2;

export class HUD {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.resize(); addEventListener('resize', () => this.resize());
    this.mapImg = null; this.smooth = { hp: 100, sh: 100 };
  }
  resize() {
    const dpr = Math.min(devicePixelRatio, 2);
    this.w = innerWidth; this.h = innerHeight; this.dpr = dpr;
    this.c.width = this.w * dpr; this.c.height = this.h * dpr;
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
  // ---------- main ----------
  draw() {
    const g = this.g, P = G.player;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    this.c.style.opacity=G.clinch?Math.min(1,(1-G.clinch.age)*3.27):1;
    if (G.mode !== 'play' && G.mode !== 'paused') return;
    if (!P) return;
    const s = this.s;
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
      this.drawDamageDir(s);
      this.drawGrenadeThreat(s);
      this.drawDmgNumbers(s);
      this.drawPrompts(s);
      this.drawWeapon(s);
      this.drawAbilities(s);
    } else this.drawDive(s);
    this.drawSquad(s);
    this.drawMinimap(s);
    this.drawCompass(s);
    this.drawTopRight(s);
    this.drawToasts(s);
    if (P.arc.length) this.drawArc();
    if (G.ui.wheel) this.drawPingWheel(s);
    if (G.ui.healWheel) this.drawHealWheel(s);
    if (G.ui.inv) this.drawInventory(s);
    if (G.ui.map) this.drawBigMap(s);
    if(!input.locked&&!input.touch&&G.mode==='play'&&!G.ui.inv&&!G.ui.map&&!D?.phase){
      this.slant(28*s,260*s,173*s,24*s,PANEL,5*s);
      this.text('点击画面锁定鼠标',114*s,272*s,13*s,WHITE,'center');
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
        const grad=g.createLinearGradient(0,0,width,0);
        grad.addColorStop(0,col);grad.addColorStop(.21,col+'70');grad.addColorStop(1,col+'00');
        this.rect(0,0,width,h,grad);
        for(let j=0;j<13;j++){
          const y=h*((j/13+(broke?t:-t)*.38+1)%1);
          this.slant(0,y,(9+13*Math.sin(j*2.7)**2)*s,17*s,col,5*s);
        }
        g.restore();
      }
      g.restore();
      if(!broke&&!P.down){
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
    if (P.down) return;
    const W = equipped(P);
    const hide = P.swap>.285 || P.ads > 0.8 || P.holster || P.heal >= 0;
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
    } else if (P.gun === 1 && P.ads > 0.45 && !P.grenade && !P.holster && P.heal < 0) {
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
    // Four angled cuts. Contract, hold, then spring apart. Thin dark
    // gutters maintain the edges over bright terrain and armour sparks.
    const H=G.hit,age=G.clinch?Math.max(G.t-H.t,G.clinch.age*.521):G.t-H.t,life=H.kill?.358:H.crack?.26:.17;
    if(age<life){
      const power=H.power||.75, k=age/life;
      const snap=Math.max(0,1-age/.046)**2;
      const gap=5.6+(H.kill?2:0)+snap*4.3*power+6*k*k;
      const size=(H.kill?11.9:H.head?10.4:6.48)+power*(3.7+snap*2.7)-k*k*3.9;
      g.save();g.translate(cx,cy);g.scale(s,s);
      g.globalAlpha=Math.min(1,1.72*(1-k));
      g.beginPath();
      for(let i=0;i<4;i++){
        g.moveTo(gap,gap);g.lineTo(gap+size,gap+size);
        if(H.dead||H.head){
          g.moveTo(gap+size+2.9,gap+size+2.9);
          g.lineTo(gap+size+5.37,gap+size+5.37);
        }
        g.rotate(Math.PI/2);
      }
      const w=1.67+power*1.04+(H.kill?.92:0)+snap*.6;
      g.lineWidth=w+2.06;g.strokeStyle='#091121bc';g.stroke();
      g.lineWidth=w;g.strokeStyle=H.color;g.stroke();
      if(H.crack||H.kill){
        g.beginPath();
        for(let j=0;j<4;j++){
          const a=(j+.5)*Math.PI/2,z=.35*(1-k),r=24+10*(1-(1-k)**3);
          g.moveTo(Math.cos(a-z)*r,Math.sin(a-z)*r);g.arc(0,0,r,a-z,a+z);
        }
        g.lineWidth=1.88;g.stroke();
      }
      g.restore();
    }
    // Keep healing feedback off the bright core of the held item.
    if (P.heal >= 0) {
      const m=MEDS[P.healType], x=cx-110*s, y=cy-182*s;
      this.slant(x,y,220*s,40*s,'rgba(8,15,24,.85)',5*s);
      this.text(m.name,x+15*s,y+15*s,15*s,m.color);
      this.text(P.heal.toFixed(1)+' s',x+205*s,y+15*s,14*s,WHITE,'right');
      this.rect(x+12*s,y+29*s,192*s,4*s,'#344453');
      this.rect(x+12*s,y+29*s,192*s*(1-P.heal/P.healTotal),4*s,m.color);
    } else if (P.reload >= 0) {
      const prog = 1 - P.reload/P.reloadTotal;
      g.lineWidth = 3*s; g.strokeStyle='rgba(0,0,0,.4)'; g.beginPath(); g.arc(cx,cy,26*s,0,TAU); g.stroke();
      g.strokeStyle = WHITE; g.beginPath(); g.arc(cx,cy,26*s,-Math.PI/2,-Math.PI/2+TAU*prog); g.stroke();
      const ready=P.gun?(P.ordnance?prog<.52?'换芯中':P.reloadEmpty&&prog<.86?'闭锁中':'举枪中':'逐发装填'):prog<.655?'装填中':P.reloadEmpty&&prog<.805?'上膛中':'举枪中';
      this.text(ready,cx,cy+46*s,14*s,WHITE,'center');
    } else if (!P.grenade && !P.holster && !W.loose && P.ammo[P.gun] <= Math.ceil(equipped(P).cap * 0.15)) {
      this.text(P.ammo[P.gun] === 0 ? '[R] 装填' : '弹药不足  [R]', cx, cy + 46 * s, 13 * s, P.ammo[P.gun] === 0 ? RED : '#ffc04a', 'center');
    }
  }
  drawDamageDir(s) {
    const g = this.g, P = G.player, cx = this.w / 2, cy = this.h / 2;
    G.dirHits = G.dirHits.filter((d) => d.t > G.t);
    for (const d of G.dirHits) {
      const ang = d.a - P.yaw;
      const k = Math.min(1, (d.t - G.t) / 0.5);
      g.save(); g.translate(cx, cy); g.rotate(-ang + Math.PI);
      const grd = g.createLinearGradient(0, -150 * s, 0, -110 * s);
      grd.addColorStop(0, `rgba(255,40,20,0)`); grd.addColorStop(1, `rgba(255,50,30,${0.85 * k})`);
      g.fillStyle = grd; g.beginPath(); g.arc(0, 0, 150 * s, -Math.PI / 2 - 0.32, -Math.PI / 2 + 0.32); g.arc(0, 0, 112 * s, -Math.PI / 2 + 0.26, -Math.PI / 2 - 0.26, true); g.closePath(); g.fill();
      g.restore();
    }
  }
  drawDmgNumbers(s) {
    const g=this.g,t=G.t,visible=[];
    G.dmgNums=G.dmgNums.filter(d=>t-d.t<1.05);
    g.save();
    g.lineJoin='round';g.lineCap='round';
    for(const d of G.dmgNums){
      const age=t-d.t,p=this.project(d.x,d.y,d.z);
      if(p.behind||p.x<0||p.x>this.w||p.y<0||p.y>this.h)continue;
      const k=Math.max(0,(age-.28)/.77);
      const x=clamp(p.x+(p.x>this.w*.66?-1:1)*(37+9*k)*s,55*s,this.w-55*s);
      let y=Math.min(p.y-(32+12*Math.min(1,(t-d.born)*6)+k*27)*s,
        Math.abs(x-this.w/2)<78*s?this.h/2-58*s:p.y);
      y=Math.max(y,67*s);
      for(const old of visible)if(Math.abs(x-old.x)<85*s&&Math.abs(y-old.y)<38*s)y=old.y-40*s;
      visible.push({x,y});
      g.globalAlpha=Math.min(1,(1-k)*2.65);
      const pop=1+.31*Math.exp(-age*14)*Math.cos(25*age);
      this.font((d.head?27:24)*s*pop,850);
      const label=String(Math.round(d.v)),w=g.measureText(label).width;
      g.textAlign='center';g.textBaseline='middle';
      g.lineWidth=4*s;g.strokeStyle='#06111bed';g.strokeText(label,x,y);
      g.fillStyle=d.color;g.fillText(label,x,y);
      if(d.crack===d.t&&t-d.crack<.53){
        // The total persists, but the break symbol belongs to that round only.
        g.save();g.translate(x-w/2-12*s,y);g.scale(s,s);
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
        this.rect(x-span/2,y+15*s,span,3*s,'#051221d1');
        this.rect(x-span/2,y+15*s,span*(1-age/1.05),1.7*s,d.color);
        this.font(12*s,750);g.textAlign='left';g.lineWidth=2.8*s;
        const mark='×'+d.n;
        g.strokeText(mark,x+w/2+4*s,y+4*s);g.fillStyle='#f3f7ff';g.fillText(mark,x+w/2+4*s,y+4*s);
      }
    }
    g.restore();
  }
  // ---------- world markers ----------
  drawWorldMarkers(s) {
    const g = this.g, P = G.player, cam = G.E.camera;
    // Preserve the line of fire when two squadmates and a target share a bearing.
    const tags=[];
    const w=this.w,h=this.h,cx=w*.5,cy=h*.5;
    G.my.forEach((u,i)=>{
      if(u===P||!u.alive)return;
      const dx=u.x-P.x,dz=u.z-P.z,dy=u.y-P.y,d=Math.hypot(dx,dy,dz);
      const p=this.project(u.x,u.y+(u.down?1.16:2.16),u.z);
      const side=dx*Math.cos(P.yaw)-dz*Math.sin(P.yaw);
      const front=-dx*Math.sin(P.yaw)-dz*Math.cos(P.yaw);
      const a=Math.atan2(side,front);
      const col=u.down?'#ff6848':SQUAD_COLORS[i];
      const talk=G.radio?.speaker===u&&G.radio.voiceUntil>G.t;
      const dist=Math.round(d)+'m'+(dy>3?' ↑':dy<-3?' ↓':'');
      const tick=u.down?'  '+Math.max(0,Math.ceil(u.downUntil-G.t))+'s':'';
      let x=p.x,y=p.y-16*s;
      const middle=this.project(u.x,u.y+(u.down?.52:1.02),u.z);
      const visible=!middle.behind&&middle.x>0&&middle.x<w&&middle.y>0&&middle.y<h;
      if(visible) {
        x=Math.min(w-74*s,Math.max(74*s,middle.x));
        y=Math.max(82*s,Math.min(y,middle.y-35*s));
      }
      const edge=!visible&&(p.behind||x<76*s||x>w-76*s||y<70*s||y>h-118*s);
      if(edge) {
        // Off-screen teammates sit in the margin, with a true relative bearing.
        x=(side<0?83*s:w-83*s);
        y=cy-Math.cos(a)*h*.21;
        if(front>0&&Math.abs(a)<.46){x=cx+Math.sin(a)*w*.72;y=p.y<cy?128*s:h-158*s}
        if(x<230*s)y=Math.max(y,310*s);
        if(x<390*s)y=Math.min(y,h-270*s);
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
      const label=u.name+'  '+dist+tick;
      const bw=this.measure(label,13*s)+32*s,bh=23*s;
      if(tags.some(t=>Math.abs(x-t.x)<124*s&&Math.abs(y-t.y)<31*s))y+=y<cy?32*s:-32*s;
      y=Math.max(78*s,Math.min(h-116*s,y));
      if(G.radio?.until>G.t&&x<419*s&&Math.abs(h-279*s-y)<37*s)y=h-323*s;
      if(visible&&!u.down&&d<3.9&&p.y<96*s&&middle.y<cy+58*s){
        x=Math.max(74*s,Math.min(w-74*s,middle.x+(middle.x>cx?-1:1)*Math.min(147*s,279*s/d)));
        y=Math.max(92*s,middle.y-52*s);
      }
      tags.push({x,y});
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
      if(edge) {
        g.translate(x+(x<cx?-1:1)*(bw*.5+9*s),y);g.rotate(a);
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
      if (revealed && !feet.behind) {
        // Short corners leave the silhouette and sight line visible.
        const l=Math.min(half*.6,11*s);
        g.beginPath();
        for(const sign of [-1,1]) for(const side of [-1,1]){
          const x=p.x+sign*half,y=side<0?top:bottom;
          g.moveTo(x-l*sign,y);g.lineTo(x,y);g.lineTo(x,y-l*side);
        }
        g.strokeStyle='rgba(58,9,1,.55)';g.lineWidth=3.5*s;g.stroke();
        g.strokeStyle='#ff5936';g.lineWidth=1.9*s;g.stroke();
        if (!recent && !tags.some(t=> Math.abs(t.x-p.x)<85*s && Math.abs(t.y-p.y)<37*s)){
          tags.push(p);
          this.slant(p.x-19*s,top-18*s,38*s,15*s,'#992615dc',3*s);
          this.text(Math.round(d)+'m',p.x,top-10*s,11*s,WHITE,'center');
        }
      }
      if (recent) {
        const w=52*s,x=p.x-w/2;
        let y=top-12*s;
        if(Math.abs(p.x-cx)<48*s&&Math.abs(y-cy)<31*s)y=cy-36*s;
        if(tags.some(t=>Math.abs(t.x-p.x)<85*s&&Math.abs(t.y-y)<22*s))y-=25*s;
        this.rect(x - 1, y - 1, w + 2, 9 * s + 2, 'rgba(0,0,0,0.55)');
        if (u.down) { this.rect(x, y, w * (u.hp / 100), 7 * s, RED); continue; }
        const shc = TIERS[tierOf(u.shieldMax)].color;
        this.rect(x, y, w * (u.shield / u.shieldMax), 3.5 * s, shc);
        this.rect(x, y + 4 * s, w * (u.hp / 100), 3.5 * s, '#f2f2f2');
      }
    }
    for(const c of G.supplies) {
      if(c.open)continue;
      const dx=c.x-P.x,dz=c.z-P.z,d=Math.hypot(dx,dz);
      if(P.interact?.pod===c)continue;
      const reveal=c.destroyed?Math.min(1,Math.max(0,(G.t-c.burstTime-.391)/.652)):0;
      const p=this.project(c.x,c.y+3.24-1.859*reveal*reveal*(3-2*reveal),c.z);
      const visible=!p.behind&&p.x>88*s&&p.x<w-88*s&&p.y>123*s&&p.y<h-131*s;
      const a=Math.atan2(dx,-dz)+P.yaw;
      const x=visible?p.x:Math.sin(a)<0?97*s:w-97*s;
      let y=visible?p.y-45*s:cy+(Math.cos(a)<0?.16:-.099)*h;
      if(Math.abs(x-cx)<128*s&&Math.abs(y-cy)<104*s)y=cy-117*s;
      y=Math.max(117*s,y);
      if(tags.some(z=>Math.abs(z.x-x)<115*s&&Math.abs(z.y-y)<45*s))y+=55*s;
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
      tags.push({x,y:y+16*s});
      g.restore();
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
      const x=clamp(anchorX+direction*(edge?0:(d<12?83:51))*s,67*s,w-67*s);
      let y=clamp(anchorY-(edge?0:47)*s,111*s,h-132*s);
      if(Math.abs(x-cx)<111*s)y=Math.min(y,cy-95*s);
      for(const tag of tags)if(Math.abs(x-tag.x)<105*s&&Math.abs(y-tag.y)<32*s)y-=35*s;
      const stale=G.t-f.seen>.38,col=stale?'#e3b981':f.n>=2?'#ff8066':'#ffb361';
      g.save();g.globalAlpha=clamp((f.until-G.t)*2.85,0,1);
      g.translate(x,y);g.scale(s,s);
      // The centre remains clear even when sights are on the tagged enemy.
      if(!edge){
        const sx=(anchorX-x)/s,sy=(anchorY-y)/s;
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
      this.text((edge?Math.round(d)+'m':'集火'),14,-.5,13,WHITE,'left',800);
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
      if(b.empty||b.age<.27||P.down||P.ads>.48)continue;
      const d=Math.hypot(b.x-P.x,b.z-P.z,b.y-P.y);
      if(d>31||d<2.34)continue;
      const q=this.project(b.x,b.y+.762,b.z);
      if(Math.abs(q.x-cx)<92*s&&Math.abs(q.y-cy)<144*s&&
        (G.t-P.lastShot<1.12||G.t-P.lastHit<.78||G.focus||P.ads>.04))continue;
      if(q.behind||q.x<16*s||q.x>w-16*s||q.y<81*s||q.y>h-98*s)continue;
      if(!lineOfSight(P.x,P.y+P.eye,P.z,b.x,b.y+.483,b.z,b))continue;
      const selected=P.interact?.box===b;
      const col=[0,'#eff8fc','#66caff','#de8fff','#ff6861'][b.tier],x=q.x,y=q.y+(Math.abs(q.x-cx)<34*s&&Math.abs(q.y-cy)<32*s?39*s:0);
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
    const g=this.g,p=G.player,w=this.w,h=this.h,cx=w*.5,cy=h*.5;
    for(const bomb of G.grenades){
      if(!bomb.end||bomb.owner!==p&&bomb.owner.team===p.team)continue;
      const end=bomb.end,dx=end.x-p.x,dz=end.z-p.z,dy=end.y-p.y;
      const dist=Math.hypot(dx,dz,dy);
      if(dist>11.1||!lineOfSight(end.x,end.y+.24,end.z,p.x,p.y+.935,p.z))continue;
      const at=this.project(end.x,end.y+.39,end.z);
      const dir=Math.atan2(dx*Math.cos(p.yaw)-dz*Math.sin(p.yaw),-dx*Math.sin(p.yaw)-dz*Math.cos(p.yaw));
      const edge=at.behind||at.x<44*s||at.x>w-44*s||at.y<125*s||at.y>h-157*s;
      const x=edge?cx+Math.sin(dir)*121*s:at.x;
      const y=edge?cy-Math.cos(dir)*98*s:at.y;
      const t=bomb.ticks/60, danger=dist<8;
      g.save();g.translate(x,y);g.scale(s,s);
      if(edge){
        g.save();g.rotate(dir);g.fillStyle='#ff5939';
        g.beginPath();g.moveTo(0,-33);g.lineTo(-7,-23);g.lineTo(7,-23);g.closePath();g.fill();g.restore();
      }
      g.fillStyle='rgba(31,10,9,.91)';g.beginPath();g.arc(0,0,18,0,Math.PI*2);g.fill();
      g.lineWidth=3.7;g.strokeStyle=danger?'#ff4e2f':'#ffb747';
      g.beginPath();g.arc(0,0,17,-Math.PI*.5,Math.PI*(bomb.ticks*2/117-.5));g.stroke();
      g.rotate(-.41);g.fillStyle='#ffede1';g.fillRect(-3,-10,6,5);g.fillRect(2,-10,6,2);g.fillRect(7,-10,2,8);
      g.beginPath();g.ellipse(0,2,6.3,7.2,0,0,Math.PI*2);g.fill();
      g.rotate(.41);
      if(t<.86){
        g.strokeStyle='rgba(255,64,26,'+(.53+.42*Math.cos(t*28))+')';g.lineWidth=2.1;
        g.beginPath();g.arc(0,0,22+2*Math.cos(t*28),0,Math.PI*2);g.stroke();
      }
      g.restore();
      this.text(t.toFixed(1)+' s',x,y+31*s,13*s,WHITE,'center',800);
    }
  }
  drawPrompts(s) {
    const P = G.player, cx = this.w / 2, y = this.h * (P.interact?.unit?.alive?.727:P.interact?.kind==='hoist'?.746:.64);
    if (P.down) {
      const left = Math.max(0, P.downUntil - G.t);
      this.slant(cx - 170 * s, y - 22 * s, 340 * s, 44 * s, PANEL2, 10 * s);
      this.text(P.recover > 0 ? `正在被救援  ${(3 - P.recover).toFixed(1)}s` : `已倒地  ·  流血 ${Math.ceil(left)}s`, cx, y, 16 * s, P.recover > 0 ? '#7fffb0' : RED, 'center', 700);
      this.rect(cx - 150 * s, y + 26 * s, 300 * s, 4 * s, 'rgba(255,255,255,0.15)');
      this.rect(cx - 150 * s, y + 26 * s, 300 * s * (P.recover > 0 ? P.recover / 3 : left / 30), 4 * s, P.recover > 0 ? '#7fffb0' : RED);
      return;
    }
    const it = P.interact;
    if(it?.unit&&P.cut?.age<.53)return;
    if(it?.pod){
      const top=this.h*.633;
      this.slant(cx-139*s,top-49*s,278*s,32*s,'#14202aee',5*s);
      this.text('[E]   '+it.text,cx,top-33*s,16*s,'#ffd393','center',800);
      manifest(this,it.pod,cx,top,s,true);
      return;
    }
    if(it?.box?.death){
      const col=TIERS[it.box.tier].color;
      const w=Math.max(276,this.measure(it.text,15)+53,this.measure(it.sub,12)+38)*s;
      const top=this.h*(P.reload>=0?.411:.704);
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
    const g=this.g;
    g.save();
    this.slant(x,y,w,h,PANEL2,w*.11);
    g.clip();
    if(this.faces?.[id])g.drawImage(this.faces[id],x,y,w,h);
    this.rect(x,y+h-3*this.s,w,3*this.s,col);
    g.restore();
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
    const size=s*(cinema?17:16),label=this.measure(name,15*s);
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
    this.text(R.text,tx+label+25*s,y,size,WHITE,'left',650);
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
    this.text(L.name,bx,py+11*s,15*s,WHITE,'left',700);
    this.text(TIERS[tier].name[0]+'甲',bx+42*s,py+12*s,12*s,shc,'left',800);
    this.text(next?'进化还需  '+Math.ceil(EVO[tier+1]-P.evo):'进化完成',bx+bw+28*s,py+11*s,13*s,next?.color||shc,'right',800);
    this.slant(bx,py+21*s,bw,3*s,'#5e6a78',1*s);
    if(progress>0)this.slant(bx,py+21*s,bw*Math.min(1,progress),3*s,next?.color||shc,1*s);
    if(age<1.42){
      g.save();g.globalAlpha=(1-age/1.42)*.65;
      this.slant(bx-4*s,py+24*s,bw+8*s,18*s,shc,4*s);
      g.restore();
    }
    if(this.smooth.player!==P)this.smooth={player:P,hp:P.hp,sh:P.shield};
    this.smooth.sh += (P.shield - this.smooth.sh) * 0.12; this.smooth.hp += (P.hp - this.smooth.hp) * 0.08;
    const segW = (bw - (segs - 1) * 3 * s) / segs;
    for (let i = 0; i < segs; i++) {
      const sx = bx + i * (segW + 3 * s), v = Math.max(0, Math.min(1, (P.shield - i * 25) / 25));
      this.slant(sx, py + 27 * s, segW, 11 * s, 'rgba(0,0,0,0.5)', 3 * s);
      const lag=Math.min(1,(this.smooth.sh-i*25)/25);
      if(lag>v)this.slant(sx,py+27*s,segW*lag,11*s,'#ff683f',3*s);
      if (v > 0) this.slant(sx, py + 27 * s, segW * v, 11 * s, shc, 3 * s);
    }
    // health
    const hpW = bw * Math.max(0, P.hp) / 100, lagW = bw * Math.max(0, this.smooth.hp) / 100;
    this.slant(bx, py + 44 * s, bw, 13 * s, 'rgba(0,0,0,0.5)', 3 * s);
    if (lagW > hpW) this.rect(bx + hpW, py + 44 * s, lagW - hpW, 13 * s, 'rgba(232,69,42,0.85)');
    this.slant(bx, py + 44 * s, hpW, 13 * s, P.down ? RED : P.hp < 35 ? '#ff6a4a' : WHITE, 3 * s);
    this.text(`${Math.ceil(Math.max(0, P.shield))}`, bx + bw + 8 * s, py + 33 * s, 11 * s, shc, 'left', 700);
    this.text(`${Math.ceil(Math.max(0, P.hp))}`, bx + bw + 8 * s, py + 51 * s, 11 * s, WHITE, 'left', 700);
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
      const status = !u.alive ? P.beacons?'可召回':'已淘汰' : u.action?.finish?(u.action.a===u?'处决敌人':'遭到处决'):u.down ? (u.recover > 0 ? '救援中' : `倒地 ${Math.ceil(u.downUntil - G.t)}s`) : u.air ? '跳伞中' : u.ai?.reviving ? '救援队友' : u.ai?.guarding ? '火力掩护' : u.ai?.healT > 0 ? (u.ai.healKind === 1 ? '打电中' : '打药中') : u.ai?.target ? '交战中' : G.ping && G.ping.until > G.t ? PING_KINDS[G.ping.kind] : '跟随';
      this.text(status, x0 + 257 * s, ty + 11 * s, 11 * s, !u.alive ? GREY : u.down ? RED : u.ai?.healT > 0 ? (u.ai.healKind === 1 ? '#38c8ff' : '#5eff8a') : u.ai?.target ? '#ffc04a' : GREY, 'right');
      if (u.alive) {
        const w = 202 * s, bx2 = x0 + 50 * s;
        this.rect(bx2, ty + 22 * s, w, 4 * s, 'rgba(0,0,0,0.5)');
        if (!u.down) this.rect(bx2, ty + 22 * s, w * u.shield / u.shieldMax, 4 * s, TIERS[tierOf(u.shieldMax)].color);
        this.rect(bx2, ty + 28 * s, w, 5 * s, 'rgba(0,0,0,0.5)');
        this.rect(bx2, ty + 28 * s, w * Math.max(0, u.hp) / 100, 5 * s, u.down ? RED : WHITE);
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
    if (G.buffs.healUntil > G.t) buffs.push(['生命链接', G.buffs.healUntil - G.t]);
    if(!buffs.length&&G.legend===1&&G.reveal.scanUntil>G.t)buffs.push(['声呐探测',G.reveal.scanUntil-G.t]);
    buffs.forEach(([n,t],i)=>{
      const v=clamp(t/({'极速领域':12,'天眼追踪':16,'生命链接':10,'声呐探测':5}[n]||1),0,1);
      const x=cx-73*s,yy=y-(86+i*31)*s;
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
      this.text('破片手雷', cx + 22 * s, cy + 22 * s, 15 * s, WHITE, 'left', 700);
      this.text(P.frags>1?'左键投掷  ·  按住 G 备好下一枚':'左键投掷  ·  G 收起', cx + 22 * s, cy + 49 * s, 13 * s, '#cce0e9','left',600);
    } else {
      if(loading)this.text('装填',x1-64*s,cy+38*s,24*s,'#ffd28a','right',800);
      else if(W.loose)this.text(W.id==='GL-60'?'∞':'200',x1-25*s,cy+38*s,44*s,W.color,'right',800);
      else this.text(String(ammo).padStart(2, '0'), x1 - 64 * s, cy + 38 * s, 46 * s, low ? '#ff5a3c' : WHITE, 'right', 700);
      if(!W.loose)this.text(`/ ${W.cap}`, x1 - 18 * s, cy + 46 * s, 15 * s, GREY, 'right', 600);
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
    const sw = 200 * s, sy = cy - 34 * s;
    this.slant(x1 - sw, sy, sw, 28 * s, 'rgba(16,18,21,0.45)', 6 * s);
    this.text(`[${2 - selected}]`, x1 - sw + 14 * s, sy + 14 * s, 11 * s, GREY);
    this.text(`${O.name}  ${O.id}`, x1 - sw + 44 * s, sy + 14 * s, 12 * s, '#d6d8da');
    this.text(O.loose?P.kit===2?'∞':'200':`${P.ammo[1 - selected]}`, x1 - 14 * s, sy + 14 * s, 12 * s, GREY, 'right');
    if(P.beacons) {
      const lost=G.my.some(u=>u.eliminated),y=sy-32*s;
      this.slant(x1-sw,y,sw,26*s,lost?'#104039ed':'#0c1822bb',6*s);
      this.text(lost?'[H] 长按召回队友':'[H] 便携式复活器',x1-sw+12*s,y+13*s,13*s,'#84ffd7','left',700);
      this.text('×'+P.beacons,x1-14*s,y+13*s,13*s,WHITE,'right');
    }
    // Current smart heal and grenade. Full stock remains in the wheel / inventory.
    const med=MEDS[P.heal>=0?P.healType:smartMed(P)];
    const bx=cx-104*s;
    for(const [i,key,label,n,col] of [[0,'4',med.name,P.items[med.key],med.color],[1,'G','手雷',P.frags,'#ffa766']]){
      const y=cy+41*i*s;
      this.slant(bx,y,100*s,37*s,PANEL2,5*s);
      this.slant(bx+6*s,y+8*s,22*s,21*s,col,3*s);
      this.text(key,bx+17*s,y+19*s,13*s,'#0b1621','center',800,false);
      this.text(label,bx+34*s,y+19*s,13*s,WHITE);
      this.text(n,bx+90*s,y+19*s,18*s,col,'right',800);
    }
  }
  // ---------- minimap ----------
  packageGlyph(x,y,r,a=0) {
    const g=this.g;
    g.save();g.translate(x,y);g.rotate(a);
    g.strokeStyle='#391009';g.lineWidth=1.8;
    g.fillStyle='#ff7137';g.beginPath();g.moveTo(0,1.23*r);g.lineTo(-r,.13*r);
    g.lineTo(-.84*r,-.88*r);g.lineTo(.84*r,-.88*r);g.lineTo(r,.13*r);g.closePath();g.stroke();g.fill();
    g.strokeStyle=WHITE;g.lineWidth=r*.22;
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
        const f=g.createRadialGradient(cx,h*.48,h*.18,cx,h*.48,w*.56);
        f.addColorStop(0,'#0000');f.addColorStop(1,you?'#fff2b7':'#d63012');
        g.globalAlpha=light*(end?.61:you?.129:.347);this.rect(0,0,w,h,f);g.globalAlpha=1;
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
    this.rect(cx-133*s,y+42*s,288*s*u.hp/100,6*s,WHITE);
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
    const g=this.g,P=G.watch?.unit||G.player,R=G.ring;
    const size = 190 * s, x = 30 * s, y = 30 * s, cx = x + size / 2, cy = y + size / 2;
    const ship=G.drop?.phase==='ship';
    const span = ship ? 360 : P.air ? 230 : 110; // meters across
    const k = size / span;
    g.save();
    this.rect(x - 3, y - 3, size + 6, size + 6, 'rgba(10,12,14,0.6)');
    g.beginPath(); g.rect(x, y, size, size); g.clip();
    g.translate(cx, cy);
    g.rotate(P.air && G.drop?.phase === 'ship' ? 0 : P.yaw);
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
    for(const pod of G.supplies)if(!pod.open){
      const ux=(pod.x-px)*k,uz=(pod.z-pz)*k;
      const xx=ux*Math.cos(P.yaw)-uz*Math.sin(P.yaw),zz=ux*Math.sin(P.yaw)+uz*Math.cos(P.yaw);
      const f=Math.min(1,(size*.5-10*s)/Math.max(.001,Math.abs(xx),Math.abs(zz)));
      this.packageGlyph(ux*f,uz*f,7.7*s,-P.yaw);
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
    const na = P.air && G.drop?.phase === 'ship' ? 0 : P.yaw;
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
    if (P.outside && !P.air) {
      this.slant(x - 3, ry + 38 * s, size + 6, 24 * s, 'rgba(200,40,25,0.9)', 6 * s);
      this.text(`在信号圈外！距离 ${Math.round(Math.hypot(P.x - R.x, P.z - R.z) - R.r)}m`, x + size / 2, ry + 50 * s, 12 * s, WHITE, 'center', 700);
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
    const heading = ((-(G.watch?.yaw??P.yaw) * 180 / Math.PI) % 360 + 360) % 360;
    const pxPerDeg = W / 120;
    const shade=g.createLinearGradient(cx-W/2,0,cx+W/2,0);
    for(const [i,a] of [[0,0],[.24,.34],[.5,.52],[.76,.34],[1,0]])shade.addColorStop(i,'rgba(7,14,22,'+a+')');
    this.rect(cx-W/2,y-3*s,W,35*s,shade);
    this.rect(cx-s,y-3*s,2*s,11*s,'#ffd472');
    g.save(); g.beginPath(); g.rect(cx - W / 2, y - 6, W, 40 * s); g.clip();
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
      const b=Math.atan2(u.x-P.x,P.z-u.z)+P.yaw;
      const dx=Math.atan2(Math.sin(b),Math.cos(b))*180/Math.PI;
      if(Math.abs(dx)<58)this.text(u.down?'+':i+1,cx+dx*pxPerDeg,y+4*s,12*s,u.down?RED:SQUAD_COLORS[i],'center',800);
    }
    for(const c of G.supplies)if(!c.open){
      const a=Math.atan2(c.x-P.x,P.z-c.z)+P.yaw;
      const dx=Math.atan2(Math.sin(a),Math.cos(a))*180/Math.PI;
      if(Math.abs(dx)<61)this.packageGlyph(cx+dx*pxPerDeg,y+5*s,6*s);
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
      const icon = k.kind === 'knock' ? '击倒' : '淘汰';
      this.font(12 * s, 700);
      const wa = this.g.measureText(k.a).width, wb = this.g.measureText(k.b).width, wi = 34 * s;
      const total = wa + wb + wi + 30 * s;
      this.slant(x1 - total, ky, total, 24 * s, k.mine ? 'rgba(200,50,30,0.75)' : PANEL, 6 * s);
      this.text(k.b, x1 - 10 * s, ky + 12 * s, 12 * s, k.mine?WHITE:k.bColor, 'right', 700);
      this.text(icon, x1 - 14 * s - wb - wi / 2, ky + 12 * s, 11 * s, k.mine?'#ffedba':k.kind === 'knock' ? '#ffb25c' : '#ff8a72', 'center', 700);
      this.text(k.a, x1 - 18 * s - wb - wi, ky + 12 * s, 12 * s, k.aColor, 'right', 700);
      this.g.globalAlpha = 1;
      ky += 28 * s;
    }
  }
  // ---------- toasts, banner, radio ----------
  drawToasts(s) {
    const cx = this.w / 2;
    const r=G.receipt;
    if(r&&G.t>r.start+.622&&G.t<r.start+3.12&&!G.player?.down&&G.player.ads<.34){
      const t=G.t-r.start,n=r.n;
      const msg=(r.auto?'自动回收':'回收')+'   ·   小电 ×'+2*n+'   大电 ×'+2*n+'   小药 ×'+2*n+
        '   大血 ×'+n+'   凤凰 ×'+n+(r.grenades?'   手雷 ×'+r.grenades:'')+
        (r.shield?'   护盾 +'+Math.floor(r.shield):'');
      const w=this.measure(msg,13*s)+38*s,y=this.h*.794;
      this.g.globalAlpha=Math.min(1,(t-.622)*9,(3.12-t)*3.8);
      this.slant(cx-w/2,y-14*s,w,28*s,'rgba(7,16,25,.82)',6*s);
      this.rect(cx-w/2+5*s,y-9*s,3*s,18*s,TIERS[r.tier].color);
      this.text(msg,cx,y,13*s,WHITE,'center',700);
      this.g.globalAlpha=1;
    }
    const T = G.toast;
    if (T && T.until > G.t) {
      const a = Math.min(1, (T.until - G.t) / 0.4, .57+(G.t - T.start) * 6);
      this.g.globalAlpha = a;
      const w = Math.max(260 * s, this.measure(T.text, 15 * s) + 60 * s), y = 96 * s;
      const grd = this.g.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
      grd.addColorStop(0, 'rgba(14,16,18,0)'); grd.addColorStop(0.2, 'rgba(14,16,18,0.78)'); grd.addColorStop(0.8, 'rgba(14,16,18,0.78)'); grd.addColorStop(1, 'rgba(14,16,18,0)');
      this.g.fillStyle = grd; this.g.fillRect(cx - w / 2, y - 15 * s, w, 30 * s);
      this.text(T.text, cx, y, 15 * s, T.kind === 'kill' ? '#ff6a4a' : T.kind === 'knock' ? '#ffb25c' : T.kind === 'ult' ? LEGENDS[G.legend].color : WHITE, 'center', 700);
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
    if(R?.until>G.t)this.caption(s,R,this.h-279*s);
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
    const P = G.player, cx = this.w / 2, cy = this.h / 2;
    const alt = Math.max(0, P.y - (G.groundAt?.(P.x, P.z) ?? 0));
    for (const sx of [-1, 1]) {
      const x = cx + sx * this.w * 0.24;
      this.rect(x - 1, cy - 110 * s, 2, 220 * s, 'rgba(255,255,255,0.5)');
      for (let i = 0; i <= 20; i++) this.rect(x, cy - 110 * s + i * 11 * s, sx * (i % 5 ? 6 : 14) * s, 1, 'rgba(255,255,255,0.6)');
      const speed=Math.round((P.diveSpeed||0)*3.6);
      const my=cy+110*s-Math.min(1,sx===1?alt/112:speed/140)*220*s;
      this.slant(x + (sx > 0 ? 6 : -60) * s, my - 9 * s, 54 * s, 18 * s, '#38c8ff', 4 * s);
      this.text(sx===1?`${Math.round(alt)}m`:`${speed} km/h`, x + (sx > 0 ? 33 : -33) * s, my, 11 * s, '#0b1418', 'center', 800, false);
    }
    this.text(`${Math.round((P.diveSpeed || 0) * 3.6)} km/h`, cx, this.h - 120 * s, 16 * s, WHITE, 'center', 700);
    this.text('视角向下加速俯冲', cx, this.h - 98 * s, 12 * s, GREY, 'center');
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
  drawHealWheel(s) {
    const g = this.g, cx = this.w / 2, cy = this.h / 2, w = G.ui.healWheel, P = G.player;
    const sel = Math.hypot(w.x, w.y) < 9 ? -1 : Math.floor(((Math.atan2(w.x, -w.y) + TAU + Math.PI / 5) % TAU) / (TAU / 5)) % 5;
    g.fillStyle = 'rgba(12,14,16,0.78)'; g.beginPath(); g.arc(cx, cy, 152 * s, 0, TAU); g.arc(cx, cy, 52 * s, 0, TAU, true); g.fill('evenodd');
    for (let i = 0; i < 5; i++) {
      const a = i * TAU / 5 - Math.PI / 2;
      const m = MEDS[i], cnt = P.items?.[m.key] || 0;
      if (i === sel) { g.fillStyle = cnt > 0 ? 'rgba(232,69,42,0.85)' : 'rgba(60,60,65,0.75)'; g.beginPath(); g.arc(cx, cy, 152 * s, a - Math.PI / 5, a + Math.PI / 5); g.arc(cx, cy, 52 * s, a + Math.PI / 5, a - Math.PI / 5, true); g.closePath(); g.fill(); }
      this.text(`${m.name} ×${cnt}`, cx + Math.cos(a) * 102 * s, cy + Math.sin(a) * 102 * s - 8 * s, 13.5 * s, cnt > 0 ? m.color : GREY, 'center', 700);
      this.text(`${m.time}s`, cx + Math.cos(a) * 102 * s, cy + Math.sin(a) * 102 * s + 10 * s, 10 * s, GREY, 'center');
    }
    this.text('松开使用', cx, cy, 12 * s, WHITE, 'center');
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
      this.text(`[${i + 1}]  ${W.name}`, bx + 26 * s, y + 28 * s, 20 * s, WHITE, 'left', 800);
      this.text(`${W.id}  ·  ${W.type}  ·  ${W.ammo}弹药`, bx + 26 * s, y + 56 * s, 12 * s, GREY);
      this.text(W.loose?P.kit===2?'∞   无限':'200   /   斩击':`${P.ammo[i]} / ${W.cap}`, bx + 26 * s, y + 88 * s, 24 * s, W.color, 'left', 700);
      this.text(`伤害 ${W.dmg}${W.pellets > 1 ? '×' + W.pellets : ''}  ·  射速 ${Math.round(60 / W.delay)}`, bx + bw - 14 * s, y + 92 * s, 11 * s, GREY, 'right');
    }
    const iy = y + 140 * s;
    const it = P.items || {};
    const items = [...MEDS.map((m) => [m.name, `×${it[m.key] || 0}`, m.color]), ['手雷', `×${P.frags}`, '#ffb25c']];
    const bw = (w - 5 * 6 * s) / 6;
    items.forEach(([n, v, c], i) => {
      const bx = x + i * (bw + 6 * s);
      this.slant(bx, iy, bw, 80 * s, PANEL2, 7 * s);
      this.text(n, bx + 12 * s, iy + 22 * s, 12 * s, c, 'left', 700);
      this.text(String(v), bx + 12 * s, iy + 54 * s, 21 * s, WHITE, 'left', 700);
    });
    this.text('单击 [4] 智能选择最优治疗   ·   长按 [4] 呼出五向治疗轮盘', x, iy + 110 * s, 12 * s, GREY);
    if(P.beacons)this.text('[H] 便携式复活器 ×'+P.beacons+'   ·   长按 2.5 秒召回已淘汰队友',x,iy+143*s,14*s,'#79ffd4','left',700);
    this.text('[TAB] 关闭', x + w, iy + 110 * s, 12 * s, GREY, 'right');
  }
  drawBigMap(s) {
    const g = this.g, P = G.watch?.unit||G.player, R = G.ring;
    this.rect(0, 0, this.w, this.h, 'rgba(8,10,12,0.8)');
    const size = Math.min(this.w, this.h) * 0.8, x = this.w / 2 - size / 2, y = this.h / 2 - size / 2;
    const S = this.mapS || 360, k = size / S;
    if (this.mapImg) g.drawImage(this.mapImg, x, y, size, size);
    g.save(); g.beginPath(); g.rect(x, y, size, size); g.clip(); g.translate(x + size / 2, y + size / 2);
    this.scars(k);
    this.ringPath(g, R.x * k, R.z * k, R.r * k, size);
    this.liftMarks(s,k,0,0,0,true);
    if (R.tr !== undefined) { g.setLineDash([8, 6]); g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 2; g.beginPath(); g.arc(R.tx * k, R.tz * k, R.tr * k, 0, TAU); g.stroke(); g.setLineDash([]); }
    if (G.drop?.phase) { g.strokeStyle = 'rgba(120,220,255,0.9)'; g.setLineDash([10, 8]); g.lineWidth = 3; g.beginPath(); g.moveTo(0, 160 * k); g.lineTo(0, -200 * k); g.stroke(); g.setLineDash([]); }
    const markers=G.my.filter(u=>u.alive).map(u=>[u.x*k,u.z*k]);
    for(const pod of G.supplies)if(!pod.open){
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
      this.packageGlyph(ax,ay,9*s);manifest(this,pod,x,y,.84*s);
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
