// Bpex 2D HUD rendered on a canvas overlay.
import * as THREE from 'three';
import {insignia} from './insignia.js';
import {clamp} from '../core/math.js';
import { G } from '../game/state.js';
import { LEGENDS, WEAPONS, MEDS, TIERS, tierOf, PING_KINDS, SQUAD_COLORS, RING } from '../game/defs.js';
import { squadsLeft, unitColor } from '../game/combat.js';
import { smartMed, displayedRounds } from '../game/player.js';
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
    if (G.mode !== 'play' && G.mode !== 'paused') return;
    if (!P) return;
    const s = this.s;
    const D = G.drop;
    if (D && D.phase === 'ship') { this.drawShip(s); this.drawTopRight(s); this.drawMinimap(s); this.drawToasts(s); if (G.ui.map) this.drawBigMap(s); return; }
    this.drawWorldMarkers(s);
    if (!D?.phase) {
      this.drawCrosshair(s);
      this.drawDamageDir(s);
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
    if (!input.locked && !input.touch && G.mode === 'play') this.text('点击画面锁定鼠标', this.w / 2, this.h * 0.62, 15 * s, GREY, 'center');
  }

  // ---------- crosshair & hit feedback ----------
  drawCrosshair(s) {
    const g = this.g, P = G.player, cx = this.w / 2, cy = this.h / 2;
    if (P.down) return;
    const W = WEAPONS[P.gun];
    const hide = P.swap>.285 || P.ads > 0.8 || P.holster || P.heal >= 0;
    if (!hide) {
      const a = 1 - P.ads;
      g.globalAlpha = a * 0.92;
      if (P.grenade) {
        if(!P.arc.length){this.rect(cx-1.3,cy-1.3,2.6,2.6,WHITE);}
      } else if (P.gun === 1) {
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
      // Bpex Precision Choke ADS reticle: contracts & turns electric cyan as choke charges
      const ch = P.choke || 0, r = (26 - 16 * ch) * s;
      g.strokeStyle = ch > 0.15 ? `rgba(${Math.round(255 - 200 * ch)},${Math.round(240 - 20 * ch)},255,0.92)` : 'rgba(255,255,255,0.75)';
      g.lineWidth = (1.6 + ch * 1.0) * s;
      for (let i = 0; i < 4; i++) { const a0 = i * Math.PI / 2 + Math.PI / 4; g.beginPath(); g.arc(cx, cy, r, a0 - 0.28, a0 + 0.28); g.stroke(); }
      if (ch > 0.85) { g.beginPath(); g.arc(cx, cy, 4 * s, 0, TAU); g.stroke(); }
    }
    // hit marker
    const H = G.hit, age = G.t - H.t, life = H.kill ? 0.42 : 0.2;
    if (age < life) {
      const k = 1 - age / life, sz = (H.kill ? 13 : 9) * s, gap = (H.kill ? 7 : 5) * s + (1 - k) * 3;
      g.strokeStyle = H.color; g.lineWidth = (H.kill ? 3 : 2.2) * s; g.globalAlpha = Math.min(1, k * 1.6);
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.beginPath(); g.moveTo(cx + sx * gap, cy + sy * gap); g.lineTo(cx + sx * (gap + sz), cy + sy * (gap + sz)); g.stroke(); }
      if (H.kill) { g.beginPath(); g.arc(cx, cy, 22 * s * (1.3 - k * 0.3), 0, TAU); g.lineWidth = 1.5; g.stroke(); }
      g.globalAlpha = 1;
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
      this.text('装填中',cx,cy+46*s,13*s,WHITE,'center');
    } else if (!P.grenade && !P.holster && P.ammo[P.gun] <= Math.ceil(WEAPONS[P.gun].cap * 0.15)) {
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
    G.dmgNums = G.dmgNums.filter((d) => G.t - d.t < 0.9);
    for (const d of G.dmgNums) {
      const age = G.t - d.t, p = this.project(d.x, d.y, d.z);
      if (p.behind) continue;
      const k = age / 0.9;
      this.g.globalAlpha = Math.min(1, (1 - k) * 2);
      const pop = age < 0.08 ? 1.35 - age * 4 : 1;
      this.text(String(d.v), p.x + d.ox * s + k * 26 * s, p.y - (33 + k * 55) * s, (d.head ? 26 : 21) * s * pop, d.color, 'center', 700);
      this.g.globalAlpha = 1;
    }
  }
  // ---------- world markers ----------
  drawWorldMarkers(s) {
    const g = this.g, P = G.player, cam = G.E.camera;
    // teammates
    G.my.forEach((u, i) => {
      if (u === P || !u.alive) return;
      const p = this.project(u.x, u.y + (u.down ? 1.0 : 2.25), u.z);
      const d = Math.hypot(u.x - P.x, u.z - P.z);
      const col = SQUAD_COLORS[i];
      let { x, y } = p;
      const edge = p.behind || x < 30 || x > this.w - 30 || y < 30 || y > this.h - 30;
      if (p.behind) { x = this.w - x; y = this.h - 40; }
      x = Math.max(30, Math.min(this.w - 30, x)); y = Math.max(40, Math.min(this.h - 40, y));
      if (u.down) {
        const pulse = 0.6 + 0.4 * Math.sin(G.rt * 6);
        g.fillStyle = `rgba(232,69,42,${pulse})`; g.beginPath(); g.arc(x, y, 9 * s, 0, TAU); g.fill();
        this.text('+', x, y, 15 * s, WHITE, 'center', 800, false);
        this.text(`${u.name}  ${Math.round(d)}m`, x, y - 18 * s, 12 * s, RED, 'center');
        if (u.recover > 0) { g.strokeStyle = WHITE; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 13 * s, -Math.PI / 2, -Math.PI / 2 + TAU * u.recover / 3); g.stroke(); }
      } else {
        g.fillStyle = col; g.beginPath(); g.moveTo(x - 6 * s, y - 5 * s); g.lineTo(x + 6 * s, y - 5 * s); g.lineTo(x, y + 4 * s); g.closePath(); g.fill();
        if (!edge && d > 6) this.text(`${u.name}  ${Math.round(d)}m`, x, y - 13 * s, 11 * s, col, 'center');
      }
    });
    // enemies: overhead bars when recently hit, revealed markers
    const tags = [];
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
        if (!recent && !tags.some(t=> Math.abs(t.x-p.x)<48*s && Math.abs(t.y-p.y)<22*s)){
          tags.push(p);
          this.slant(p.x-19*s,top-18*s,38*s,15*s,'#992615dc',3*s);
          this.text(Math.round(d)+'m',p.x,top-10*s,11*s,WHITE,'center');
        }
      }
      if (recent) {
        const w = 52 * s, x = p.x - w / 2, y = top-12*s;
        this.rect(x - 1, y - 1, w + 2, 9 * s + 2, 'rgba(0,0,0,0.55)');
        if (u.down) { this.rect(x, y, w * (u.hp / 100), 7 * s, RED); continue; }
        const shc = TIERS[tierOf(u.shieldMax)].color;
        this.rect(x, y, w * (u.shield / u.shieldMax), 3.5 * s, shc);
        this.rect(x, y + 4 * s, w * (u.hp / 100), 3.5 * s, '#f2f2f2');
      }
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
      this.text(PING_KINDS[pg.kind], x, y - 20 * s, 12 * s, col, 'center', 700);
      this.text(`${Math.round(Math.hypot(tx - P.x, tz - P.z))}m`, x, y + 20 * s, 11 * s, WHITE, 'center');
    }
    // death boxes nearby
    for (const b of G.deathBoxes) {
      if (b.empty) continue;
      const d = Math.hypot(b.x - P.x, b.z - P.z);
      if (d > 30) continue;
      const p = this.project(b.x, b.y + 1.3, b.z);
      if (p.behind) continue;
      this.g.globalAlpha = 1 - d / 30;
      this.text('◆', p.x, p.y, 12 * s, '#ff8a5c', 'center');
      this.g.globalAlpha = 1;
    }
  }
  drawPrompts(s) {
    const P = G.player, cx = this.w / 2, y = this.h * 0.64;
    if (P.down) {
      const left = Math.max(0, P.downUntil - G.t);
      this.slant(cx - 170 * s, y - 22 * s, 340 * s, 44 * s, PANEL2, 10 * s);
      this.text(P.recover > 0 ? `正在被救援  ${(3 - P.recover).toFixed(1)}s` : `已倒地  ·  流血 ${Math.ceil(left)}s`, cx, y, 16 * s, P.recover > 0 ? '#7fffb0' : RED, 'center', 700);
      this.rect(cx - 150 * s, y + 26 * s, 300 * s, 4 * s, 'rgba(255,255,255,0.15)');
      this.rect(cx - 150 * s, y + 26 * s, 300 * s * (P.recover > 0 ? P.recover / 3 : left / 30), 4 * s, P.recover > 0 ? '#7fffb0' : RED);
      return;
    }
    const it = P.interact;
    if (it) {
      const w = Math.max(220, this.measure(it.text, 16) + 60) * s;
      this.slant(cx - w / 2, y - 20 * s, w, 40 * s, PANEL2, 10 * s);
      this.text(it.text, cx, y, 16 * s, WHITE, 'center', 700);
      if (it.sub) this.text(it.sub, cx, y + 32 * s, 12 * s, GREY, 'center');
      if (it.progress) { this.rect(cx - w / 2 + 10 * s, y + 22 * s, (w - 20 * s) * it.progress, 3 * s, '#7fffb0'); }
    }
  }
  measure(t, size) { this.font(size); return this.g.measureText(t).width; }

  // ---------- bottom left: squad + self ----------
  drawSquad(s) {
    const g = this.g, P = G.player, L = LEGENDS[G.legend];
    const x0 = 34 * s, yb = this.h - 34 * s;
    // self panel
    const pw = 320 * s, ph = 70 * s, py = yb - ph;
    const face=(id,x,y,w,h,color)=>{
      g.save();
      this.slant(x,y,w,h,PANEL2,w*.11);
      g.clip();
      if (this.faces?.[id]) g.drawImage(this.faces[id],x,y,w,h);
      this.rect(x,y+h-3*s,w,3*s,color);
      g.restore();
    };
    this.slant(x0+45*s,py,323*s,ph,'rgba(6,15,26,.79)',10*s);
    face(G.legend,x0,py,72*s,ph,L.color);
    // name
    this.text(L.name, x0 + 80 * s, py + 12 * s, 15 * s, WHITE, 'left', 700);
    this.text(L.roleEn, x0 + 80 * s + this.measure(L.name, 15 * s) + 8 * s, py + 13 * s, 10 * s, GREY, 'left', 600);
    // shield segments
    const bx = x0 + 80 * s, bw = 236 * s;
    const tier = tierOf(P.shieldMax), shc = TIERS[tier].color, segs = Math.round(P.shieldMax / 25);
    this.smooth.sh += (P.shield - this.smooth.sh) * 0.12; this.smooth.hp += (P.hp - this.smooth.hp) * 0.08;
    const segW = (bw - (segs - 1) * 3 * s) / segs;
    for (let i = 0; i < segs; i++) {
      const sx = bx + i * (segW + 3 * s), v = Math.max(0, Math.min(1, (P.shield - i * 25) / 25));
      this.slant(sx, py + 27 * s, segW, 11 * s, 'rgba(0,0,0,0.5)', 3 * s);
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
      face(u.legend,x0,ty,41*s,h,col);
      this.text(u.name,x0+50*s,ty+11*s,13*s,u.alive?WHITE:GREY,'left',700);
      const status = !u.alive ? '已淘汰' : u.down ? (u.recover > 0 ? '救援中' : `倒地 ${Math.ceil(u.downUntil - G.t)}s`) : u.air ? '跳伞中' : u.ai?.reviving ? '救援队友' : u.ai?.healT > 0 ? (u.ai.healKind === 1 ? '打电中' : '打药中') : u.ai?.target ? '交战中' : G.ping && G.ping.until > G.t ? PING_KINDS[G.ping.kind] : '跟随';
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
    const W = WEAPONS[selected], O = WEAPONS[1 - selected];
    // main weapon card
    const cw = 300 * s, ch = 78 * s, cx = x1 - cw, cy = yb - ch;
    this.slant(cx,cy,cw,ch,'rgba(6,15,26,.85)',10*s);
    this.slant(cx+8*s,cy,cw-8*s,2*s,W.color,1);
    this.rect(cx + cw - 6 * s, cy + 8 * s, 3 * s, ch - 16 * s, W.color);
    const ammo = selected===P.gun?displayedRounds(P):P.ammo[selected], low = ammo <= Math.ceil(W.cap * 0.2);
    if (P.grenade) {
      this.text(String(P.frags), x1 - 18 * s, cy + 38 * s, 44 * s, WHITE, 'right', 700);
      this.text('破片手雷', cx + 22 * s, cy + 22 * s, 15 * s, WHITE, 'left', 700);
      this.text(P.frags>1?'左键投掷  ·  按住 G 备好下一枚':'左键投掷  ·  G 收起', cx + 22 * s, cy + 49 * s, 13 * s, '#cce0e9','left',600);
    } else {
      this.text(String(ammo).padStart(2, '0'), x1 - 64 * s, cy + 38 * s, 46 * s, low ? '#ff5a3c' : WHITE, 'right', 700);
      this.text(`/ ${W.cap}`, x1 - 18 * s, cy + 46 * s, 15 * s, GREY, 'right', 600);
      this.text(W.name, cx + 22 * s, cy + 22 * s, 17 * s, WHITE, 'left', 700);
      this.text(`${W.id}  ·  ${W.type}`, cx + 22 * s, cy + 43 * s, 11 * s, GREY);
      const mode = selected === 0 ? (P.semi ? '单发' : '全自动') : '泵动';
      this.slant(cx + 22 * s, cy + 54 * s, 52 * s, 15 * s, W.color, 3 * s);
      this.text(mode, cx + 48 * s, cy + 61.5 * s, 10 * s, '#121416', 'center', 800, false);
      const bars=(cw-144*s)/W.cap;
      for(let i=0;i<W.cap;i++)this.rect(x1-165*s+i*bars,cy+64*s,bars-1*s,5*s,i<ammo?(low?'#ff653a':W.color):'#414955');
      if (P.holster) this.text('已收枪', cx + 90 * s, cy + 61 * s, 11 * s, GREY);
    }
    // secondary weapon slot
    const sw = 200 * s, sy = cy - 34 * s;
    this.slant(x1 - sw, sy, sw, 28 * s, 'rgba(16,18,21,0.45)', 6 * s);
    this.text(`[${2 - selected}]`, x1 - sw + 14 * s, sy + 14 * s, 11 * s, GREY);
    this.text(`${O.name}  ${O.id}`, x1 - sw + 44 * s, sy + 14 * s, 12 * s, '#d6d8da');
    this.text(`${P.ammo[1 - selected]}`, x1 - 14 * s, sy + 14 * s, 12 * s, GREY, 'right');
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
  drawMinimap(s) {
    const g = this.g, P = G.player, R = G.ring;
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
    // ring
    this.ringPath(g, (R.x - px) * k, (R.z - pz) * k, R.r * k, size * 3);
    if (R.tr !== undefined && R.tr < R.r) {
      g.setLineDash([5, 4]); g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1.5;
      g.beginPath(); g.arc((R.tx - px) * k, (R.tz - pz) * k, R.tr * k, 0, TAU); g.stroke(); g.setLineDash([]);
    }
    // drop path
    if (G.drop?.phase) { g.strokeStyle = 'rgba(120,220,255,0.8)'; g.setLineDash([6, 5]); g.lineWidth = 2; g.beginPath(); g.moveTo((0 - px) * k, (160 - pz) * k); g.lineTo((0 - px) * k, (-200 - pz) * k); g.stroke(); g.setLineDash([]); }
    // ping
    if (G.ping && G.ping.until > G.t) { const pg = G.ping; g.strokeStyle = pg.kind === 1 ? '#ff4a2e' : '#ffc24a'; g.lineWidth = 2; g.beginPath(); g.arc((pg.x - px) * k, (pg.z - pz) * k, 5, 0, TAU); g.stroke(); }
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
    const g = this.g, P = G.player;
    const cx = this.w / 2, y = 9 * s, W = Math.min(520 * s, this.w * 0.4);
    const heading = ((-P.yaw * 180 / Math.PI) % 360 + 360) % 360;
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
    let ky = y + 50 * s;
    G.killfeed = G.killfeed.filter((k) => k.until > G.t);
    for (const k of G.killfeed) {
      const a = Math.min(1, (k.until - G.t) / 0.6, (G.t - k.start) * 6);
      this.g.globalAlpha = a;
      const icon = k.kind === 'knock' ? '击倒' : '淘汰';
      this.font(12 * s, 700);
      const wa = this.g.measureText(k.a).width, wb = this.g.measureText(k.b).width, wi = 34 * s;
      const total = wa + wb + wi + 30 * s;
      this.slant(x1 - total, ky, total, 24 * s, k.mine ? 'rgba(200,50,30,0.75)' : PANEL, 6 * s);
      this.text(k.b, x1 - 10 * s, ky + 12 * s, 12 * s, k.bColor, 'right', 700);
      this.text(icon, x1 - 14 * s - wb - wi / 2, ky + 12 * s, 11 * s, k.kind === 'knock' ? '#ffb25c' : '#ff6a4a', 'center', 700);
      this.text(k.a, x1 - 18 * s - wb - wi, ky + 12 * s, 12 * s, k.aColor, 'right', 700);
      this.g.globalAlpha = 1;
      ky += 28 * s;
    }
  }
  // ---------- toasts, banner, radio ----------
  drawToasts(s) {
    const cx = this.w / 2;
    const T = G.toast;
    if (T && T.until > G.t) {
      const a = Math.min(1, (T.until - G.t) / 0.4, (G.t - T.start) * 8);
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
    const R = G.radio;
    if (R && R.until > G.t) {
      const a = Math.min(1, (R.until - G.t) / 0.4);
      this.g.globalAlpha = a;
      const x = 34 * this.s, y = this.h - 300 * this.s;
      this.slant(x, y, 300 * s, 30 * s, PANEL, 6 * s);
      this.rect(x + 4 * s, y + 4 * s, 3 * s, 22 * s, R.color);
      this.text(R.name, x + 14 * s, y + 15 * s, 12 * s, R.color, 'left', 700);
      this.text(R.text, x + 14 * s + this.measure(R.name, 12 * s) + 10 * s, y + 15 * s, 12 * s, WHITE);
      this.g.globalAlpha = 1;
    }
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
      const W = WEAPONS[i], bx = x + i * (w / 2 + 6 * s), bw = w / 2 - 6 * s;
      this.slant(bx, y, bw, 120 * s, i === P.gun ? 'rgba(40,46,52,0.95)' : PANEL2, 10 * s);
      this.rect(bx + 10 * s, y + 10 * s, 4 * s, 100 * s, W.color);
      this.text(`[${i + 1}]  ${W.name}`, bx + 26 * s, y + 28 * s, 20 * s, WHITE, 'left', 800);
      this.text(`${W.id}  ·  ${W.type}  ·  ${W.ammo}弹药`, bx + 26 * s, y + 56 * s, 12 * s, GREY);
      this.text(`${P.ammo[i]} / ${W.cap}`, bx + 26 * s, y + 88 * s, 24 * s, W.color, 'left', 700);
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
    this.text('[TAB] 关闭', x + w, iy + 110 * s, 12 * s, GREY, 'right');
  }
  drawBigMap(s) {
    const g = this.g, P = G.player, R = G.ring;
    this.rect(0, 0, this.w, this.h, 'rgba(8,10,12,0.8)');
    const size = Math.min(this.w, this.h) * 0.8, x = this.w / 2 - size / 2, y = this.h / 2 - size / 2;
    const S = this.mapS || 360, k = size / S;
    if (this.mapImg) g.drawImage(this.mapImg, x, y, size, size);
    g.save(); g.beginPath(); g.rect(x, y, size, size); g.clip(); g.translate(x + size / 2, y + size / 2);
    this.ringPath(g, R.x * k, R.z * k, R.r * k, size);
    if (R.tr !== undefined) { g.setLineDash([8, 6]); g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 2; g.beginPath(); g.arc(R.tx * k, R.tz * k, R.tr * k, 0, TAU); g.stroke(); g.setLineDash([]); }
    if (G.drop?.phase) { g.strokeStyle = 'rgba(120,220,255,0.9)'; g.setLineDash([10, 8]); g.lineWidth = 3; g.beginPath(); g.moveTo(0, 160 * k); g.lineTo(0, -200 * k); g.stroke(); g.setLineDash([]); }
    // names
    for (const n of G.MAP.names) this.text(n.name, n.x * k, n.z * k - 10, 12 * s, 'rgba(255,255,255,0.85)', 'center', 700);
    // squad
    G.my.forEach((u, i) => { if (!u.alive) return; g.fillStyle = SQUAD_COLORS[i]; g.beginPath(); g.arc(u.x * k, u.z * k, u === P ? 6 : 4.5, 0, TAU); g.fill(); });
    if (G.ping && G.ping.until > G.t) { g.strokeStyle = '#ffc24a'; g.lineWidth = 2.5; g.beginPath(); g.arc(G.ping.x * k, G.ping.z * k, 8, 0, TAU); g.stroke(); }
    g.restore();
    // cursor
    const cu = G.ui.cursor;
    cu.x = Math.max(-size / 2, Math.min(size / 2, cu.x)); cu.y = Math.max(-size / 2, Math.min(size / 2, cu.y));
    const mx = this.w / 2 + cu.x, my = this.h / 2 + cu.y;
    g.strokeStyle = WHITE; g.lineWidth = 1.5; g.beginPath(); g.moveTo(mx - 10, my); g.lineTo(mx + 10, my); g.moveTo(mx, my - 10); g.lineTo(mx, my + 10); g.stroke();
    this.text('赤砂峡谷  RED SAND CANYON', x, y - 18 * s, 18 * s, WHITE, 'left', 800);
    this.text('鼠标移动光标  ·  中键标记位置  ·  白色虚线为下个安全区  ·  [M] 关闭', x + size, y - 16 * s, 12 * s, GREY, 'right');
    G.ui.mapCursorWorld = { x: cu.x / k, z: cu.y / k };
  }
}
export function fmt(t) { t = Math.max(0, Math.ceil(t)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; }
