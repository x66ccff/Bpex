import {finishTarget,beginPair} from './interaction.js';
// Bot AI: navigation grid + A*, target selection, movement, combat, revives, squad behaviour.
import * as THREE from 'three';
import { opponentRate,drawSkill } from './opposition.js';
import { G, radio } from './state.js';
import {contact,rescueCall,reloading} from './comms.js';
import { DIFF, LEGENDS, WEAPONS, TIERS, RING_DPS, tierOf } from './defs.js';
import { boxes, ground, footSurface, moveUnit, lineOfSight, freeAt, STEP, raycast, hitInfo } from '../world/collision.js';
import { damage, alive, enemies, revive, unitColor,botGrenade } from './combat.js';
import { clamp, angDiff } from '../core/math.js';

// ---------------- nav grid ----------------
const NO = -176, NN = 353;
let nav = null; // 1 = blocked
export function buildNav() {
  nav = new Uint8Array(NN * NN);
  const gh = new Float32Array(NN * NN);
  for (let j = 0; j < NN; j++) for (let i = 0; i < NN; i++) {
    const x = NO + i, z = NO + j;
    gh[j * NN + i] = ground(x, z);
    if (Math.hypot(x, z) > 172) nav[j * NN + i] = 1;
  }
  const m = 0.42;
  for (const b of boxes) {
    if (b.ghost) continue;
    const i0 = Math.max(0, Math.ceil(b.minX - m - NO)), i1 = Math.min(NN - 1, Math.floor(b.maxX + m - NO));
    const j0 = Math.max(0, Math.ceil(b.minZ - m - NO)), j1 = Math.min(NN - 1, Math.floor(b.maxZ + m - NO));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const g = gh[j * NN + i];
      if (b.y0 < g + 1.7 && b.y1 > g + STEP) nav[j * NN + i] = 1;
    }
  }
}
const cellFree = (i, j) => i >= 0 && j >= 0 && i < NN && j < NN && !nav[j * NN + i];
function nearestFree(i, j) {
  if (cellFree(i, j)) return [i, j];
  for (let r = 1; r < 8; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (Math.max(Math.abs(di), Math.abs(dj)) === r && cellFree(i + di, j + dj)) return [i + di, j + dj];
  return null;
}
// binary heap A*
const gScore = new Float32Array(NN * NN), came = new Int32Array(NN * NN), stampArr = new Uint32Array(NN * NN), closed = new Uint32Array(NN * NN);
let stamp = 1;
const heapI = new Int32Array(40000), heapF = new Float32Array(40000);
let hn = 0;
function hpush(i, f) { let k = hn++; heapI[k] = i; heapF[k] = f; while (k > 0) { const p = (k - 1) >> 1; if (heapF[p] <= heapF[k]) break; [heapI[p], heapI[k]] = [heapI[k], heapI[p]]; [heapF[p], heapF[k]] = [heapF[k], heapF[p]]; k = p; } }
function hpop() { const r = heapI[0]; hn--; heapI[0] = heapI[hn]; heapF[0] = heapF[hn]; let k = 0; for (;;) { const l = 2 * k + 1, rr = l + 1; let m = k; if (l < hn && heapF[l] < heapF[m]) m = l; if (rr < hn && heapF[rr] < heapF[m]) m = rr; if (m === k) break; [heapI[m], heapI[k]] = [heapI[k], heapI[m]]; [heapF[m], heapF[k]] = [heapF[k], heapF[m]]; k = m; } return r; }
function walkLine(i0, j0, i1, j1) {
  const n = Math.max(Math.abs(i1 - i0), Math.abs(j1 - j0));
  for (let s = 1; s < n; s++) { const t = s / n; if (!cellFree(Math.round(i0 + (i1 - i0) * t), Math.round(j0 + (j1 - j0) * t))) return false; }
  return true;
}
export function findPath(x0, z0, x1, z1, maxExp = 6000) {
  const s = nearestFree(Math.round(x0 - NO), Math.round(z0 - NO)), e = nearestFree(Math.round(x1 - NO), Math.round(z1 - NO));
  if (!s || !e) return null;
  stamp++; hn = 0;
  const si = s[1] * NN + s[0], ei = e[1] * NN + e[0];
  gScore[si] = 0; stampArr[si] = stamp; came[si] = -1;
  const H = (i, j) => { const dx = Math.abs(i - e[0]), dy = Math.abs(j - e[1]); return dx + dy - 0.586 * Math.min(dx, dy); };
  hpush(si, H(s[0], s[1]));
  let best = si, bestH = Infinity, exp = 0;
  while (hn > 0 && exp < maxExp) {
    const cur = hpop();
    if (closed[cur] === stamp) continue;
    closed[cur] = stamp; exp++;
    const ci = cur % NN, cj = (cur / NN) | 0;
    const h = H(ci, cj);
    if (h < bestH) { bestH = h; best = cur; }
    if (cur === ei) { best = cur; break; }
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = ci + di, nj = cj + dj;
      if (!cellFree(ni, nj)) continue;
      if (di && dj && (!cellFree(ci + di, cj) || !cellFree(ci, cj + dj))) continue;
      const nidx = nj * NN + ni;
      if (closed[nidx] === stamp) continue;
      const g = gScore[cur] + (di && dj ? 1.414 : 1);
      if (stampArr[nidx] !== stamp || g < gScore[nidx]) {
        stampArr[nidx] = stamp; gScore[nidx] = g; came[nidx] = cur;
        if (hn < 39990) hpush(nidx, g + H(ni, nj) * 1.15);
      }
    }
  }
  // reconstruct
  const cells = [];
  for (let c = best; c !== -1 && cells.length < 2000; c = came[c]) cells.push(c);
  cells.reverse();
  // string pulling
  const out = [];
  let anchor = 0;
  for (let k = 2; k < cells.length; k++) {
    const a = cells[anchor], b = cells[k];
    if (!walkLine(a % NN, (a / NN) | 0, b % NN, (b / NN) | 0)) { anchor = k - 1; out.push(cells[anchor]); }
  }
  if (cells.length > 1) out.push(cells[cells.length - 1]);
  return out.map((c) => ({ x: (c % NN) + NO, z: ((c / NN) | 0) + NO })).reverse(); // stack: pop from end
}
export function freeSpot(x, z) {
  for (let i = 0; i < 320; i++) {
    const a = i * 2.4, r = 0.77 * Math.sqrt(i);
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    if (Math.hypot(px, pz) < 168 && cellFree(Math.round(px - NO), Math.round(pz - NO))) return { x: px, z: pz };
  }
  return { x, z };
}

// ---------------- bot behaviour ----------------
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
export function initBot(u) {
  u.ai = { brain: Math.random() * 0.25, target: null, goal: null, route: null, routeT: 0, routeGoal: null, burst: 4, mag: WEAPONS[0].cap, reload: 0, strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 0.5, slideT: 0, slideCd: 1.5, crouchT: 0, dodgeCd: 2, cover: null, coverUntil: 0, lastSeen: 0, padT: 0, stuckT: 0, px: 0, pz: 0, healT: 0, healKind: 0, healTotal: 1.5, abilCd: 6 + Math.random() * 6, reviving: null };
  u.fireTimer = 0.7 + Math.random();
  u.ai.skill=u.team?drawSkill():1;
  u.ai.frags=u.team?2:0;
  u.ai.fragAt=13+(u.id*11%13);
}
function ringOf() { return G.ring; }
function inRing(x, z, m = 0) { const r = ringOf(); return Math.hypot(x - r.x, z - r.z) < r.r - m; }

// Evaluate before committing. A bot cannot see a threat through a wall.
// An exposed lane is acceptable with covering fire or a short bleed timer.
function aidWindow(u,d,squad,range) {
  const ai=u.ai,t=G.t,run=Math.max(0,range-1.25)/6.3;
  const remaining=d.downUntil-t-run;
  if(remaining<0)return false;
  if(!inRing(d.x,d.z)&&u.hp<=RING_DPS[Math.min(5,G.ring.index)]*(3.15+run))return false;
  for(const g of G.grenades)if(g.end&&(g.owner===u||g.owner.team!==u.team)&&
      Math.hypot(g.end.x-d.x,g.end.z-d.z)<6.5&&lineOfSight(g.end.x,g.end.y+.28,g.end.z,d.x,d.y+.8,d.z)){
    ai.waitAid=t+.51;return false;
  }
  if(ai.waitAid>t&&remaining>1.35)return false;
  const cover=squad.some(m=>m!==u&&alive(m)&&!m.air&&!m.action&&Math.hypot(m.x-d.x,m.z-d.z)<18);
  let risk=0;
  for(const e of G.units){
    if(!alive(e)||e.team===u.team||e.air||e.action)continue;
    const dist=Math.hypot(e.x-d.x,e.z-d.z);
    if(dist>42||!lineOfSight(u.x,u.y+1.42,u.z,e.x,e.y+1.3,e.z))continue;
    if(!lineOfSight(d.x,d.y+.79,d.z,e.x,e.y+1.4,e.z))continue;
    const recent=t-e.lastShot<1.29;
    risk+=dist<7?1.88:dist<14?1.11:dist<26?.49:.16;
    if(recent)risk+=dist<25?.91:.38;
  }
  if(risk&&u.hitBy&&t-u.lastHit<1.39)risk+=.83;
  const tolerance=1.01+(cover?.48:0)+(ai.reviving===d?.28:0)+
    Math.min(1.21,Math.max(0,7-remaining)*.24)+clamp((u.hp+u.shield-110)/161,-.54,.43);
  if(risk<=tolerance)return true;
  ai.waitAid=t+.72;
  return false;
}

function pickGoal(u) {
  const P = G.player, ai = u.ai, ring = ringOf();
  ai.hold = false;
  // Commit one rescuer. A second teammate covers the approach from an offset.
  const squad=G.squads[u.team];
  const downed=ai.reviving?.alive&&ai.reviving.down&&!ai.reviving.action?ai.reviving:
    squad.find(m=>m.alive&&m.down&&!m.action)||squad.find(m=>m.alive&&m.down);
  ai.guarding=null;
  if(downed?.action?.finish){
    const rival=downed.action.a;
    ai.guarding=downed;ai.reviving=null;
    return {x:rival.x,z:rival.z,kind:'guard'};
  }
  if(downed){
    const helpers=squad.filter(m=>m.alive&&!m.down&&!m.isPlayer&&!m.air&&!m.action);
    const dist=m=>Math.hypot(m.x-downed.x,m.z-downed.z,m.y-downed.y);
    const locked=downed.reviver;
    const rescuer=alive(locked)&&dist(locked)<3.55&&downed.recover>0?locked:
      helpers.find(m=>m.ai.reviving===downed)||helpers.sort((a,b)=>dist(a)-dist(b))[0];
    if(rescuer===u&&(!u.team||aidWindow(u,downed,squad,dist(u)))) {
      if(ai.reviving!==downed){
        ai.route=ai.cover=ai.flank=ai.throwing=null;ai.healT=ai.slideT=0;
      }
      if(ai.reviving!==downed&&u.team===0)rescueCall(u,downed);
      ai.reviving=downed;
      const danger=downed.hitBy?.team!==u.team&&alive(downed.hitBy)?downed.hitBy:downed.knockedBy;
      let x=downed.x,z=downed.z;
      if(alive(danger)&&dist(u)<13) {
        const r=.91/Math.max(.1,dist(danger));
        // Approach beside the victim, on the side away from the muzzle.
        const sx=x+(x-danger.x)*r,sz=z+(z-danger.z)*r;
        if(freeAt(sx,sz,.5)&&Math.abs(ground(sx,sz)-downed.y)<1.6){x=sx;z=sz}
      }
      return {x,z,kind:'revive'};
    }
    if(!u.team||rescuer!==u||inRing(downed.x,downed.z,1))ai.guarding=downed;
  }
  ai.reviving=null;
  if(ai.guarding) {
    const d=ai.guarding,threat=alive(d.hitBy)?d.hitBy:d.knockedBy;
    if(alive(threat)){
      const x=threat.x-d.x,z=threat.z-d.z,h=Math.max(.2,Math.hypot(x,z));
      for(const side of [ai.strafe,-ai.strafe]){
        const xx=d.x+(3*x+4*z*side)/h,zz=d.z+(3*z-4*x*side)/h;
        if(freeAt(xx,zz,.56)&&inRing(xx,zz,2))return {x:xx,z:zz,kind:'guard'};
      }
    }
    return {x:d.x,z:d.z,kind:'guard'};
  }
  let goal = null;
  if(!u.team&&!P.alive&&u.ai.mission){
    ai.hold=true;
    return ai.mission;
  }
  if (u.team === 0) {
    const side = G.my.indexOf(u) === 1 ? 1 : -1;
    const ping = G.ping && G.ping.until > G.t ? G.ping : null;
    if (ping && ping.kind !== 2 && G.t-P.lastHit>2.4) {
      if (ping.target && ping.target.alive) goal = { x: ping.target.x + side * 4.7, z: ping.target.z + 1.4 * side };
      else goal = { x: ping.x + side * 2.4, z: ping.z + side * 1.4 };
      const distance=Math.hypot(goal.x-P.x,goal.z-P.z);
      const leash=ping.kind===1?21:37;
      if(distance>leash){
        goal.x=P.x+(goal.x-P.x)*leash/distance;
        goal.z=P.z+(goal.z-P.z)*leash/distance;
      }
      ai.hold = ping.kind === 0 || ping.kind === 3;
    } else {
      const cy = Math.cos(P.yaw), sy = Math.sin(P.yaw);
      goal = { x: P.x + cy * 3.6 * side + sy * 2, z: P.z - sy * 3.6 * side + cy * 2 };
    }
  } else if(u.objective&&!u.objective.open&&G.t-u.objective.eta<20&&inRing(u.objective.x,u.objective.z,7)){
    const a=2.094*G.squads[u.team].indexOf(u);
    goal={x:u.objective.x+Math.sin(a)*6.4,z:u.objective.z+Math.cos(a)*6.4,kind:'supply'};
  } else {
    const lead = G.squads[u.team].find((m) => m.alive && !m.down);
    if (lead && lead !== u) { const side = G.squads[u.team].indexOf(u) === 1 ? 1 : -1; goal = { x: lead.x + side * 5, z: lead.z + side * 4 }; }
  }
  // ring edge: head to the next centre
  if (Math.hypot(u.x - ring.x, u.z - ring.z) > ring.r - 5) goal = { x: ring.tx ?? ring.x, z: ring.tz ?? ring.z, kind: 'ring' };
  if (!goal) {
    // leaders roam: nearest enemy inside ring, else drift to ring centre / loot
    let best = null, bd = 1e9;
    for (const e of G.units) if (e.alive && !e.air && enemies(e, u) && inRing(e.x, e.z, 3)) { const d = Math.hypot(e.x - u.x, e.z - u.z); if (d < bd) { bd = d; best = e; } }
    goal = best && bd < 140 ? { x: best.x, z: best.z } : { x: ring.x + Math.sin(u.id * 1.7) * ring.r * 0.4, z: ring.z + Math.cos(u.id * 1.3) * ring.r * 0.4 };
  }
  return goal;
}

// Split sightlines when another member can hold the first angle. A flank
// requires actual visual contact, room to move and a clear lane at the end.
function crossfire(u,e,tempo){
  const ai=u.ai,now=G.t;
  if(tempo<=1||!alive(e)||ai.reviving||ai.healT||ai.goal?.kind==='ring'||
    ai.coverUntil>now||u.hp<57||u.shield<18||G.ring.r<10){
    ai.flank=null;return;
  }
  if(ai.flank&&ai.flank.target===e&&ai.flank.until>now&&
    inRing(ai.flank.x,ai.flank.z,2)&&Math.hypot(ai.flank.x-u.x,ai.flank.z-u.z)>1.03)return;
  ai.flank=null;
  if(now<(ai.checkAt||0))return;
  ai.checkAt=now+1.47+Math.random()*1.15;
  const squad=G.squads[u.team],lead=squad.find(m=>alive(m)&&!m.air&&m.ai?.target===e&&!m.ai.flank);
  if(!lead||lead===u||squad.some(m=>m!==u&&m.ai?.flank?.until>now))return;
  const close=Math.hypot(u.x-lead.x,u.z-lead.z);
  const ex=u.x-e.x,ez=u.z-e.z,d=Math.hypot(ex,ez);
  if(d<5.4||d>39||close>18)return;
  const skill=(tempo-1)/(Math.sqrt(3)-1);
  if(Math.random()>.71*skill)return;
  const side=(lead.x-u.x)*ez-(lead.z-u.z)*ex>0?-1:1;
  const view=t=>Math.atan2(t.x-e.x,t.z-e.z);
  const anchor=view(lead),angle=view(u);
  let score=Math.abs(angDiff(anchor,angle))+.1;
  if(score>1.24)return;
  for(const k of [1,.65,-.85]){
    const a=angle+side*k*Math.min(.94,(4.3+4.69*skill)/d);
    const r=d+(d<11?1.65:d>20?-3.4:-1.2);
    const x=e.x+Math.sin(a)*r,z=e.z+Math.cos(a)*r,y=ground(x,z);
    if(!inRing(x,z,2)||Math.abs(y-u.y)>2.4||!freeAt(x,z,.61,y)||
       !lineOfSight(u.x,u.y+.78,u.z,x,y+.78,z)||
       !lineOfSight(x,y+1.4,z,e.x,e.y+1.14,e.z))continue;
    const value=Math.abs(angDiff(anchor,a))+.093*(y-u.y);
    if(value<=score)continue;
    score=value;
    ai.flank={x,z,until:now+Math.min(2.57,.43+Math.hypot(x-u.x,z-u.z)/4.6),target:e};
  }
  if(ai.flank){ai.checkAt=ai.flank.until+2.15;ai.route=null;}
}

function brain(u) {
  const ai = u.ai, P = G.player;
  ai.goal = pickGoal(u);
  // target selection
  let best = null, bs = u.team === 0 ? 62 : 51;
  const ping = G.ping && G.ping.until > G.t ? G.ping : null;
  for (const e of G.units) {
    if (!e.alive || e.air || !enemies(e, u)||e.down&&e.action) continue;
    const dx = e.x - u.x, dz = e.z - u.z, d2 = dx * dx + dz * dz;
    if (d2 > 4356) continue;
    let s = Math.sqrt(d2);
    if (e.down) s = s * 1.8 + 12; // finish knocked enemies only when nothing better
    if(e.action?.finish&&e.action.b.team===u.team)s*=.079;
    if (e === ai.target) s *= 0.81;
    if(!u.team&&G.focus?.enemy===e&&G.t-G.focus.seen<.67&&(!ping||ping.kind!==1)&&!e.down)s*=.235;
    if (u.team === 0 && ping && ping.kind === 1 && (ping.target === e || Math.hypot(e.x - ping.x, e.z - ping.z) < 12)) s *= 0.15;
    if (u.team === 0 && (e.ai?.target === P || e === P.hitBy || (G.t - e.lastHit < 3 && e.hitBy === P))) s *= 0.52;
    if (ai.guarding && (ai.guarding.hitBy===e||ai.guarding.knockedBy===e||e.ai?.target===ai.guarding.reviver)) s*=.29;
    if (e.isPlayer && u.team !== 0) s *= 0.92;
    if (s >= bs) continue;
    if (!lineOfSight(u.x, u.y + 1.54, u.z, e.x, e.y + (e.down ? 0.5 : 1.27), e.z)) continue;
    bs = s; best = e;
  }
  ai.pursue=null;
  if(ai.prefersFinish&&!ai.reviving&&!ai.throwing&&!ai.guarding&&!ai.healT&&!ai.transmit&&
    G.t-u.lastHit>.89&&u.hp>36&&inRing(u.x,u.z,.6)&&
    (!best||best.down||Math.hypot(best.x-u.x,best.z-u.z)>14.5)){
    const victim=finishTarget(u,10.8);
    if(victim&&victim.downUntil-G.t>6.14){
      ai.pursue=victim;best=null;ai.cover=null;ai.flank=null;ai.hold=true;
      ai.goal={x:victim.x,z:victim.z,kind:'finish'};
    }
  }
  if (best && best !== ai.target) { if(u.team===0)contact(u,best); u.fireTimer = Math.max(u.fireTimer, (.24+Math.random()*.37)/opponentRate(G,u,best)); ai.lastSeen = G.t; }
  if (best) ai.lastSeen = G.t;
  ai.target = best;
  if (Math.random() < 0.22) ai.strafe *= -1;
  // tactical cover for BOTH teammates & enemies when cracked or low HP
  const tempo=opponentRate(G,u,best);
  const lowArmor=u.shield<Math.min(u.shieldMax*.89,35*tempo)||u.hp<Math.min(84,60*tempo);
  crossfire(u,best,tempo);
  if (best && !ai.reviving && (!ai.guarding || u.hp<34) && lowArmor && (u.team !== 0 || !ping || ping.kind === 3) && G.t > ai.coverUntil) {
    let cbest = null, cd = 18*tempo;
    for (const b of boxes) {
      if (b.ghost || b.y1 - b.y0 < 1.35 || b.kind === 'floor') continue;
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
      if (Math.hypot(cx - u.x, cz - u.z) > 14*tempo) continue;
      const ex = cx - best.x, ez = cz - best.z, el = Math.hypot(ex, ez) || 1;
      const hw = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 0.95;
      const px = cx + (ex / el) * hw, pz = cz + (ez / el) * hw;
      if (!freeAt(px,pz,.5)||!inRing(px,pz,.6))continue;
      const d = Math.hypot(px - u.x, pz - u.z);
      if(d>=cd)continue;
      const floor=ground(px,pz);
      if(!lineOfSight(best.x,best.y+1.5,best.z,px,floor+1.2,pz)){
        let score=d;
        if(tempo>1){
          // Prefer a covered approach, avoid stacking behind one corner.
          if(!lineOfSight(u.x,u.y+.85,u.z,px,floor+.81,pz))score+=17*(tempo-1);
          for(const mate of G.squads[u.team])if(mate!==u&&alive(mate)&&Math.hypot(mate.x-px,mate.z-pz)<2.6)score+=15*(tempo-1);
        }
        if(score<cd){cd=score;cbest={x:px,z:pz};}
      }
    }
    if (cbest) { ai.cover = cbest; ai.coverUntil = G.t + 3.4; }
  }
  // teammates proactively use their legend tacticals!
  if (u.team === 0 && G.t > ai.abilCd && !u.down) {
    if (u.legend === 2 && G.my.some((m) => m.alive && !m.down && m.shield < m.shieldMax - 25 && Math.hypot(m.x - u.x, m.z - u.z) < 20)) {
      for (const m of G.my) if (m.alive && !m.down && Math.hypot(m.x - u.x, m.z - u.z) < 22) m.shield = Math.min(m.shieldMax, m.shield + 35);
      ai.abilCd = G.t + 20;
      radio(u.name, '释放修复脉冲，小队护盾已补充。', unitColor(u));
    } else if (u.legend === 1 && best && Math.hypot(best.x - u.x, best.z - u.z) < 48 && G.reveal.scanUntil < G.t) {
      G.reveal.scanUntil = G.t + 4;
      G.reveal.scanned = new Set(G.units.filter((e) => e.alive && e.team !== 0 && Math.hypot(e.x - u.x, e.z - u.z) < 50));
      ai.abilCd = G.t + 22;
      radio(u.name, `声呐已扫描，发现 ${G.reveal.scanned.size} 名敌军。`, unitColor(u));
    }
  }
}

export function updateBot(u, dt) {
  const ai = u.ai, P = G.player;
  if (!u.alive) {
    if (u.char && u.char.deadT<.812) u.char.update(dt,{dead:true,speed:0,lod:u.char.far?1:0});
    else u.char?.setVisible(false);
    return;
  }
  if (u.air||u.action) return; // drop or paired interaction positions these units
  const eye=G.watch?.unit||P,distP=Math.hypot(u.x-eye.x,u.z-eye.z);
  const far = distP > 80;
  if(!u.ground&&G.t-u.blastAt<.81){
    u.vy-=23*dt;
    u.vx*=Math.exp(-dt*.68);u.vz*=Math.exp(-dt*.68);
    moveUnit(u,dt,.4,176);u.speed=Math.hypot(u.vx,u.vz);
    if(u.ground)G.A?.contact(u,footSurface(u),'fall');
    animate(u,dt,distP,false);
    return;
  }
  if (u.down) {
    // Preserve momentum through the first knee strike, then pull with the
    // leading hand. Stop when help arrives and avoid snapping to a new yaw.
    const elapsed=G.t-(u.downAt??G.t);
    let mate=null,near=Infinity;
    for(const m of G.squads[u.team])if(alive(m)&&!m.air){
      const d=Math.hypot(m.x-u.x,m.z-u.z);
      if(d<near){near=d;mate=m;}
    }
    let pace=0;
    if(mate&&!u.reviver&&elapsed>.64&&near>1.55){
      const angle=angDiff(u.yaw,Math.atan2(u.x-mate.x,u.z-mate.z));
      u.yaw+=clamp(angle*5.4,-2.62,2.62)*dt;
      pace=(1.064-.218*Math.cos((u.char?.phase||0)*Math.PI*4))*
        clamp((near-1.55)*1.5,0,1)*clamp(Math.cos(angle),.08,1);
    }
    const k=1-Math.exp(-(u.reviver?26:elapsed<.52?9:6.3)*dt);
    u.vx+=(-pace*Math.sin(u.yaw)-u.vx)*k;
    u.vz+=(-pace*Math.cos(u.yaw)-u.vz)*k;
    const px=u.x,pz=u.z;
    u.vy-=23*dt;moveUnit(u,dt,.4,176);
    u.speed=Math.min(13,Math.hypot(u.x-px,u.z-pz)/Math.max(dt,.001));
    animate(u,dt,distP,false);
    return;
  }
  ai.brain -= dt;
  if (ai.brain <= 0) { ai.brain = far ? 0.51 + Math.random() * 0.3 : 0.16 + Math.random() * 0.13; brain(u); }
  if(ai.pursue){
    const e=ai.pursue;
    if(!e.alive||!e.down||e.action||G.t-u.lastHit<.89){ai.pursue=null;ai.brain=0}
    else if(Math.hypot(e.x-u.x,e.z-u.z)<1.59&&beginPair(u,e,true))return;
  }
  const tgt = ai.target && !(ai.target.down&&ai.target.action) && ai.target.alive && !ai.target.air ? ai.target : null;
  let goal = ai.goal || { x: u.x, z: u.z };
  const takingCover = !ai.reviving && ai.cover && G.t < ai.coverUntil && inRing(ai.cover.x,ai.cover.z);
  const angling=!ai.reviving&&!takingCover&&ai.flank&&ai.flank.until>G.t&&ai.flank.target===tgt&&alive(tgt);
  if(takingCover)goal=ai.cover;
  else if(angling)goal=ai.flank;
  const gd = Math.hypot(goal.x - u.x, goal.z - u.z);
  const outside = !inRing(u.x, u.z);
  const mustMove=!!ai.pursue||outside||angling||goal.kind==='relay'|| (goal.kind==='supply'&&gd>18) || (takingCover && gd > 1.5) || ai.reviving || (u.team === 0 && gd > (G.ping && G.ping.until > G.t ? 4 : 9)) || (u.team !== 0 && G.squads[u.team][0] !== u && gd > 20);
  let dx = 0, dz = 0;
  const helping=ai.reviving?.alive&&!ai.reviving.action&&ai.reviving.down&&Math.hypot(u.x-ai.reviving.x,u.z-ai.reviving.z)<(ai.reviving.reviver===u?1.9:1.32)&&Math.abs(u.y-ai.reviving.y)<.86&&lineOfSight(u.x,u.y+1,u.z,ai.reviving.x,ai.reviving.y+.52,ai.reviving.z);
  const stopDist=ai.pursue?.8:goal.kind==='relay'?.42:angling ? .92 : takingCover ? 1.25 : ai.reviving ? .14 : ai.hold ? 1.25 : 2.15;
  if ((!tgt || mustMove || ai.hold) && gd > stopDist) {
    // follow route
    if (!ai.route || G.t > ai.routeT || !ai.routeGoal || Math.hypot(ai.routeGoal.x - goal.x, ai.routeGoal.z - goal.z) > 4) {
      ai.route = findPath(u.x, u.z, goal.x, goal.z, far ? 2500 : 6000);
      ai.routeGoal = { x: goal.x, z: goal.z };
      ai.routeT = G.t + (u.team === 0 ? 0.69 : 1.6 + Math.random() * 1.6);
    }
    let wp = ai.route?.at(-1);
    while (wp && Math.hypot(wp.x - u.x, wp.z - u.z) < 1.03) { ai.route.pop(); wp = ai.route.at(-1); }
    wp = wp || goal;
    dx = wp.x - u.x; dz = wp.z - u.z;
  } else if (tgt && !ai.reviving && !ai.hold && !takingCover) {
    const d = Math.hypot(tgt.x - u.x, tgt.z - u.z);
    const radial = d > 19 ? 0.66 : d < 6 ? -0.7 : 0.06;
    dx = (tgt.x - u.x) * radial / Math.max(d, 1) * 5 + (tgt.z - u.z) / Math.max(d, 1) * ai.strafe * 3.9;
    dz = (tgt.z - u.z) * radial / Math.max(d, 1) * 5 - (tgt.x - u.x) / Math.max(d, 1) * ai.strafe * 3.9;
  }
  if(helping){
    dx=dz=0;ai.crouchT=.3;ai.slideT=0;ai.healT=0;
  }
  if(P.alive&&u.team===0&&!mustMove&&!helping&&distP<2.6) { dx += u.x - P.x; dz += u.z - P.z; }
  botGrenade(u,tgt);
  if(ai.throwing){dx=dz=0;ai.slideT=0;}
  // A squad should spread across the firing line without sprinting through
  // partners. Pass steering through moveUnit, including when dodging a grenade.
  if(!helping&&!ai.throwing&&!ai.reviving&&u.ground){
    for(const member of G.squads[u.team]){
      if(member===u||!member.alive||Math.abs(member.y-u.y)>1.4)continue;
      const x=u.x-member.x,z=u.z-member.z,d=Math.hypot(x,z);
      if(d<.02||d>1.36)continue;
      const k=(1.37-d)*Math.max(1,Math.hypot(dx,dz))*1.96/d;
      dx+=x*k;dz+=z*k;
    }
    for(const g of G.grenades){
      if(!g.end||g.owner!==u&&g.owner.team===u.team||g.ticks>74+u.id%18)continue;
      const x=u.x-g.end.x,z=u.z-g.end.z,d=Math.hypot(x,z);
      if(d>6.42||Math.abs(g.end.y-u.y)>5)continue;
      const a=Math.atan2(x,z);
      for(const dir of [a,a+1.13*ai.strafe,a-1.13*ai.strafe]){
        const vx=Math.sin(dir),vz=Math.cos(dir);
        if(freeAt(u.x+vx*1.37,u.z+vz*1.37,.48,u.y)){
          dx=vx*3.8;dz=vz*3.8;break;
        }
      }
    }
  }
  // Bpex movement tech: slide bursts, A/D strafe mix-ups, crouch-spam & evasive jumps
  ai.slideT = Math.max(0, ai.slideT - dt);
  ai.slideCd = Math.max(0, ai.slideCd - dt);
  ai.crouchT = Math.max(0, ai.crouchT - dt);
  ai.dodgeCd = Math.max(0, ai.dodgeCd - dt);
  ai.strafeT -= dt;
  const recentlyHit = G.t - u.lastHit < 0.65;
  if (tgt && ai.strafeT <= 0) {
    ai.strafe *= -1;
    ai.strafeT = recentlyHit ? 0.32 + Math.random() * 0.25 : 0.45 + Math.random() * 0.55;
    // crouch-strafe mixup mid-duel
    if (u.ground && ai.healT <= 0 && Math.random() < 0.42) ai.crouchT = 0.28 + Math.random() * 0.28;
  }
  if(ai.transmit&&!ai.reviving){dx=dz=0;ai.slideT=0;ai.crouchT=.3;ai.healT=0;}
  const l = Math.hypot(dx, dz);
  const boost = u.team === 0 && G.buffs.speedUntil > G.t ? 1.4 : 1;
  const healing = ai.healT > 0;
  // Trigger slide when sprinting to cover/goal or dodging fire
  if (!ai.reviving && u.ground && !healing && ai.slideCd <= 0 && l > 1.5 && ((mustMove && u.speed > 5.8 && Math.random() < dt * 0.9) || (recentlyHit && tgt && Math.random() < dt * 3.5))) {
    ai.slideT = 0.68; ai.slideCd = 2.8 + Math.random() * 2.4;
    u.vx = (dx / l) * 12.2; u.vz = (dz / l) * 12.2;
    if (distP < 50) G.FX?.dust(_v.set(u.x, u.y, u.z), 3, [0.66, 0.5, 0.36], 1.6);
  }
  // Evasive jump when cracked or dodging in close duel
  if (!ai.reviving && !ai.throwing && u.ground && !healing && tgt && recentlyHit && ai.dodgeCd <= 0 && ai.slideT <= 0 && Math.random() < dt * 2.8) {
    u.vy = 8.4; u.ground = false; ai.dodgeCd = 2.4 + Math.random() * 2.0; ai.strafe *= -1;
  }
  const speed = l < 0.05 || G.t-(u.revivedAt??-2)<.38 ? 0 : ai.reviving && gd<3 ? Math.max(.8,(gd-.71)*2.82) : healing ? 2.6 : u.team === 0 ? (mustMove ? 9.5 : 5.8) * boost : outside ? 7.8 : tgt ? 4.8 : 5.4;
  if (ai.slideT > 0) {
    const dec = Math.exp(-0.9 * dt); u.vx *= dec; u.vz *= dec;
    if (distP < 45 && Math.random() < dt * 18) G.FX?.dust(_v.set(u.x, u.y, u.z), 1, [0.66, 0.5, 0.36], 0.9);
  } else {
    const tvx = l > 0 ? (dx / l) * speed : 0, tvz = l > 0 ? (dz / l) * speed : 0;
    const kk = u.ground ? 11 : 2.6;
    u.vx += (tvx - u.vx) * (1 - Math.exp(-kk * dt)); u.vz += (tvz - u.vz) * (1 - Math.exp(-kk * dt));
  }
  // teammate jumps (follow onto roofs / unstick)
  if (u.team === 0 && u.ground && ai.padT < G.t) {
    if (P.alive&&!P.air&&G.t-(u.arrival??-99)>1.25&&P.y-u.y>2 && distP < 7 && !(G.ping && G.ping.until > G.t)) { u.vy = 19; ai.padT = G.t + 3; }
  }
  u.vy -= 23 * dt;
  const px = u.x, pz = u.z;
  moveUnit(u, dt, 0.4, 176);
  // stuck detection
  if (speed > 0 && u.ground && Math.hypot(u.x - px, u.z - pz) < speed * dt * 0.2) {
    ai.stuckT += dt;
    if (ai.stuckT > 0.6) { ai.stuckT = 0; ai.route = null; if (u.team === 0 || Math.random() < 0.5) { u.vy = 9.5; } ai.strafe *= -1; }
  } else ai.stuckT = 0;
  u.speed=Math.min(Math.hypot(u.vx,u.vz)+.06,Math.hypot(u.x-px,u.z-pz)/Math.max(.001,dt));
  u.travelYaw=u.speed>.04?Math.atan2(px-u.x,pz-u.z):u.yaw;
  // jump pads
  for (const pad of G.MAP.pads) if (u.ground && Math.hypot(u.x - pad.x, u.z - pad.z) < 1.9 && ai.padT < G.t && (u.team === 0 ? P.y - u.y > 3 : Math.random() < dt * 1.2)) { u.vy = 19.8; ai.padT = G.t + 2; }
  // facing
  const look=helping?ai.reviving:tgt;
  const faceX = look ? look.x - u.x : u.vx, faceZ = look ? look.z - u.z : u.vz;
  if (Math.hypot(faceX, faceZ) > 0.05) { const want = Math.atan2(-faceX, -faceZ); const limit=tgt?8.8:5.75;u.yaw+=clamp(angDiff(u.yaw,want)*(1-Math.exp(-11*dt)),-limit*dt,limit*dt); }
  // Proactive out-of-combat / behind-cover healing (HP + Shield, like real players!)
  const inCover = ai.cover && G.t < ai.coverUntil && Math.hypot(u.x - ai.cover.x, u.z - ai.cover.z) < 2.4;
  const safe = (!tgt && G.t - u.lastHit > 2.8) || inCover;
  const needSh = u.shield < u.shieldMax - 5, needHp = u.hp < 95;
  if (ai.healT > 0) {
    // cancel heal only if actively taking fresh hits in the open
    if (G.t - u.lastHit < 0.25 && !inCover) { ai.healT = 0; }
    else {
      ai.healT = Math.max(0,ai.healT-dt);
      if (distP < 50 && Math.random() < dt * 21) G.FX?.glow(_v.set(u.x + (Math.random() - 0.5) * 0.5, u.y + 1.15, u.z + (Math.random() - 0.5) * 0.5), ai.healKind === 1 ? [0.4, 2.2, 4.2] : [0.4, 3.8, 1.4], 0.2, 0.35, 0.8);
      if (ai.healT <= 0) {
        if (ai.healKind === 1) u.shield = Math.min(u.shieldMax, u.shield + (u.shieldMax - u.shield > 30 ? 125 : 50));
        else u.hp = Math.min(100, u.hp + (100 - u.hp > 35 ? 100 : 50));
      }
    }
  } else if (safe && !ai.throwing && !ai.reviving && !ai.reload && (needSh || needHp) && (u.team === 0 || Math.random() < dt * 2.4)) {
    ai.healKind = needSh ? 1 : 2;
    ai.healTotal = ai.healKind === 1 ? (u.shieldMax - u.shield > 30 ? 2.2 : 1.4) : (100 - u.hp > 35 ? 2.4 : 1.6);
    ai.healT = ai.healTotal;
  }
  if (G.buffs.healUntil > G.t && u.team === 0) { u.hp = Math.min(100, u.hp + 12 * dt); u.shield = Math.min(u.shieldMax, u.shield + 8 * dt); }
  // revive
  if (ai.reviving) {
    const d = ai.reviving;
    if(helping&&!d.reviver&&(!u.team||aidWindow(u,d,G.squads[u.team],0))&&beginPair(u,d,false))return;
    if(!d.down||!d.alive||d.action)ai.reviving=null;
  }
  // shooting (don't shoot while actively healing unless enemy is right on top)
  let fired = false;
  u.fireTimer -= dt;
  // An empty magazine opens a real window to advance. Align foley with the left hand.
  if (ai.reload > 0) {
    const prev = ai.reload;
    ai.reload = Math.max(0, prev-dt);
    if (prev > .66 && ai.reload <= .66) G.A?.botReload(u,'in');
    if (prev > .25 && ai.reload <= .25) G.A?.botReload(u,'bolt');
    if (!ai.reload) ai.mag=u.ordnance?42:WEAPONS[0].cap;
  } else if (!ai.healT && !ai.reviving && (ai.mag<=0 || (safe && !tgt && ai.mag<12 && G.t-u.lastShot>1.4))) {
    ai.reload = 1.7;
    if(u.team===0)reloading(u);
    G.A?.botReload(u,'out');
  }
  if (tgt && !ai.transmit && !ai.throwing && ai.mag>0 && !ai.reload && ai.healT <= 0 && u.fireTimer <= 0 && G.t >= 9 && !(ai.reviving && Math.hypot(ai.reviving.x - u.x, ai.reviving.z - u.z) < 3.4)) {
    const ty = tgt.y + (tgt === P ? P.eye * 0.76 : tgt.down ? 0.4 : 1.2);
    if (lineOfSight(u.x, u.y + 1.42, u.z, tgt.x, ty, tgt.z)) { fired = true; shoot(u, tgt, ty, distP); }
  }
  animate(u, dt, distP, fired, helping?null:tgt);
}

function shoot(u, tgt, ty, distP) {
  const P=G.player,ai=u.ai,diff=G.opposition?.base??G.difficulty;
  const d = Math.hypot(tgt.x - u.x, tgt.z - u.z);
  const vsPlayer = tgt === P;
  const base = vsPlayer ? DIFF.hitVsPlayer[diff] : u.team === 0 ? (ai.guarding?.56:.42) : .32;
  const evasive = vsPlayer && (P.slide > 0 || P.boost > 0 || !P.ground) ? 0.4 : 1;
  const hitP=base*opponentRate(G,u,tgt)*clamp(1.12-d/68,.24,1)*evasive*(tgt.down?1.3:1);
  const hitRoll = Math.random() < Math.min(.948,hitP);
  const muzzle = _a.set(u.x, u.y + 1.42, u.z);
  if (u.char && distP < 80) u.char.muzzleWorld(muzzle);
  const head=hitRoll&&vsPlayer&&!P.down&&d<43&&Math.random()<(P.slide>0?.053:.136);
  const aim = _b.set(tgt.x,head?tgt.y+tgt.eye+.027:ty,tgt.z);
  if (!hitRoll) aim.add(_v.set((Math.random() - 0.5) * 4, Math.random() * 2.6 - 1, (Math.random() - 0.5) * 4));
  const dir = _v.subVectors(aim, muzzle); const len = dir.length(); dir.divideScalar(len);
  const wd = raycast(muzzle, dir, len + 30);
  const end = muzzle.clone().addScaledVector(dir, Math.min(wd, hitRoll ? len : len + 30));
  if (distP < 80) {
    G.FX.tracer(muzzle, end, u.team === 0 ? 0x9ff0ff : 0xff7a3a, 0.03, 0.09, 6);
    G.FX.muzzle(muzzle, dir, u.team === 0 ? [0.6, 0.9, 1] : [1, 0.6, 0.3], 0.7);
    G.A?.gunshot('ar', { x: u.x, y: u.y + 1.4, z: u.z });
    if (!hitRoll && wd > len - 1) {
      // near miss whiz past the player
      if (vsPlayer) {
        const near=_b.set(P.x,P.y+P.eye,P.z).sub(muzzle);
        const t=clamp(near.dot(dir),0,wd);
        near.addScaledVector(dir,-t);
        if(near.length()<1.72) G.A?.bulletWhiz(near.multiplyScalar(-4).add(P));
      }
    }
    if (!hitRoll && wd < len + 29) G.FX.impact(end,hitInfo.normal,hitInfo.terrain?'sand':['container','crate','metal','tower'].includes(hitInfo.box?.kind)?'metal':'concrete',false,wd,false,hitInfo.box);
  } else if (distP < 250) G.A?.gunshot('ar', { x: u.x, y: u.y + 1.4, z: u.z });
  u.lastShot = G.t;
  if (hitRoll && wd >= len - 0.05) {
    const dmg=vsPlayer?DIFF.dmgVsPlayer[diff]:u.ordnance?15:11;
    if (!vsPlayer && distP < 80) { if (tgt.shield > 0 && !tgt.down) G.FX.shieldHit(end, TIERS[tierOf(tgt.shieldMax)].color, dmg>=tgt.shield); else G.FX.fleshHit(end); }
    damage(tgt,dmg,u,{head});
  }
  ai.mag--;
  if (--ai.burst <= 0) { ai.burst = Math.floor(3 + Math.random() * 4); u.fireTimer = ai.guarding ? .32+Math.random()*.33 : .68+Math.random()*.63; }
  else u.fireTimer=u.ordnance?.122:.164;
  u.firedT = G.t;
}

function animate(u, dt, distP, fired, tgt) {
  const c = u.char;
  if (!c) return;
  const vis = distP < 150;
  c.setVisible(vis);
  if (!vis) return;
  c.root.position.set(u.x, u.y, u.z);
  c.root.rotation.y = u.yaw;
  const moveAng = u.speed > 0.3 ? angDiff(u.yaw, u.down?u.yaw:(u.travelYaw??Math.atan2(-u.vx,-u.vz))) : 0;
  let aimPitch = 0;
  if (tgt) { const dy = (tgt.y + 1.2) - (u.y + 1.4), dd = Math.hypot(tgt.x - u.x, tgt.z - u.z); aimPitch = Math.atan2(dy, dd); }
  if(u.ai?.reviving?.reviver===u)aimPitch=-.68;
  const phase=c.phase,lastDrop=c.s.fall||0,sliding=c.s.slide||0,standing=c.s.stand;
  const toss=u.ai.throwing?G.t-u.ai.throwing.start:-1;
  if(toss>=0&&distP<30&&!c.frag){
    c.frag=G.makeGrenadeMesh();
    c.bones[13].add(c.frag);c.frag.position.set(0,-.042,-.077);
  }
  if(c.frag)c.frag.visible=distP<30&&toss>.104&&toss<.531;
  c.update(dt, { toss,blast:u.ground?0:Math.max(0,1-(G.t-(u.blastAt??-8))/.86)*(u.impulse||0),focus:!!tgt&&!u.ai.throwing, hitSide:u.hitSide, aided:!!u.reviver, helping:u.ai.reviving?.reviver===u, slide:u.ai.slideT>0, speed: u.speed, moveAngle: moveAng, crouch: u.ai?.healT > 0 || u.ai?.slideT > 0 || u.ai?.crouchT > 0, air: !u.ground, vy: u.vy, skydive: 0, jet: false, down: u.down, aimPitch, firing: fired, reloading: !u.down && u.ai.reload > 0, flinch: u.flinch || 0, dead: !u.alive, lod: distP < (c.far?24:29) ? 0 : distP < 80 ? 1 : 2 });
  if(distP<35&&u.ground){
    const plant=(phase<.5)!==(c.phase<.5);
    if(u.down){
      if(lastDrop<.32&&c.s.fall>=.32)G.A?.contact(u,footSurface(u),'fall');
      else if(plant&&u.speed>.31&&c.s.fall>.61)G.A?.contact(u,footSurface(u),'crawl');
    }else if(standing<.178&&c.s.stand>=.178)G.A?.contact(u,footSurface(u),'stand');
    else if(sliding<.32&&c.s.slide>=.32)G.A?.contact(u,footSurface(u),'slide');
    else if(plant&&u.speed>.6&&c.s.slide<.16&&c.s.down<.3&&c.s.air<.2){
      const m=c.bones[c.phase<.5?16:19].matrixWorld.elements;
      G.A?.footstep(footSurface(u),Math.min(1,u.speed/7),{x:m[12],y:m[13],z:m[14],team:u.team,left:c.phase<.5});
    }
  }
  u.flinch = Math.max(0, (u.flinch || 0) - dt * 4);
}
export { animate as animateBot };
