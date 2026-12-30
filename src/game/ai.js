// Bot AI: navigation grid + A*, target selection, movement, combat, revives, squad behaviour.
import * as THREE from 'three';
import { G, radio } from './state.js';
import { DIFF, LEGENDS, WEAPONS } from './defs.js';
import { boxes, ground, footSurface, moveUnit, lineOfSight, freeAt, STEP, raycast, hitInfo } from '../world/collision.js';
import { damage, alive, enemies, revive, unitColor } from './combat.js';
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
}
function ringOf() { return G.ring; }
function inRing(x, z, m = 0) { const r = ringOf(); return Math.hypot(x - r.x, z - r.z) < r.r - m; }

function pickGoal(u) {
  const P = G.player, ai = u.ai, ring = ringOf();
  ai.hold = false;
  // revive a downed squadmate (nearest up bot goes)
  const downed = G.squads[u.team].find((m) => m.alive && m.down);
  if (downed) {
    const helpers = G.squads[u.team].filter((m) => m.alive && !m.down && !m.isPlayer && !m.air);
    helpers.sort((a, b) => Math.hypot(a.x - downed.x, a.z - downed.z) - Math.hypot(b.x - downed.x, b.z - downed.z));
    if (helpers[0] === u) { ai.reviving = downed; return { x: downed.x, z: downed.z, kind: 'revive' }; }
  }
  ai.reviving = null;
  let goal = null;
  if (u.team === 0) {
    const side = G.my.indexOf(u) === 1 ? 1 : -1;
    const ping = G.ping && G.ping.until > G.t ? G.ping : null;
    if (ping && ping.kind !== 2) {
      if (ping.target && ping.target.alive) goal = { x: ping.target.x + side * 4.7, z: ping.target.z + 1.4 * side };
      else goal = { x: ping.x + side * 2.4, z: ping.z + side * 1.4 };
      ai.hold = ping.kind === 0 || ping.kind === 3;
    } else {
      const cy = Math.cos(P.yaw), sy = Math.sin(P.yaw);
      goal = { x: P.x + cy * 3.6 * side + sy * 2, z: P.z - sy * 3.6 * side + cy * 2 };
    }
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

function brain(u) {
  const ai = u.ai, P = G.player;
  ai.goal = pickGoal(u);
  // target selection
  let best = null, bs = u.team === 0 ? 62 : 51;
  const ping = G.ping && G.ping.until > G.t ? G.ping : null;
  for (const e of G.units) {
    if (!e.alive || e.air || !enemies(e, u)) continue;
    const dx = e.x - u.x, dz = e.z - u.z, d2 = dx * dx + dz * dz;
    if (d2 > 4356) continue;
    let s = Math.sqrt(d2);
    if (e.down) s = s * 1.8 + 12; // finish knocked enemies only when nothing better
    if (e === ai.target) s *= 0.81;
    if (u.team === 0 && ping && ping.kind === 1 && (ping.target === e || Math.hypot(e.x - ping.x, e.z - ping.z) < 12)) s *= 0.15;
    if (u.team === 0 && (e.ai?.target === P || e === P.hitBy || (G.t - e.lastHit < 3 && e.hitBy === P))) s *= 0.52;
    if (e.isPlayer && u.team !== 0) s *= 0.92;
    if (s >= bs) continue;
    if (!lineOfSight(u.x, u.y + 1.54, u.z, e.x, e.y + (e.down ? 0.5 : 1.27), e.z)) continue;
    bs = s; best = e;
  }
  if (best && best !== ai.target) { u.fireTimer = Math.max(u.fireTimer, 0.24 + Math.random() * 0.37); ai.lastSeen = G.t; }
  if (best) ai.lastSeen = G.t;
  ai.target = best;
  if (Math.random() < 0.22) ai.strafe *= -1;
  // tactical cover for BOTH teammates & enemies when cracked or low HP
  const lowArmor = u.shield < 35 || u.hp < 60;
  if (best && !ai.reviving && lowArmor && (u.team !== 0 || !ping || ping.kind === 3) && G.t > ai.coverUntil) {
    let cbest = null, cd = 18;
    for (const b of boxes) {
      if (b.ghost || b.y1 - b.y0 < 1.35 || b.kind === 'floor') continue;
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
      if (Math.hypot(cx - u.x, cz - u.z) > 14) continue;
      const ex = cx - best.x, ez = cz - best.z, el = Math.hypot(ex, ez) || 1;
      const hw = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 0.95;
      const px = cx + (ex / el) * hw, pz = cz + (ez / el) * hw;
      if (!freeAt(px, pz, 0.5)) continue;
      const d = Math.hypot(px - u.x, pz - u.z);
      if (d < cd && !lineOfSight(best.x, best.y + 1.5, best.z, px, ground(px, pz) + 1.2, pz)) { cd = d; cbest = { x: px, z: pz }; }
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
    if (u.char && u.char.deadT<1.4) u.char.update(dt,{dead:true,speed:0,lod:u.char.far?1:0});
    else u.char?.setVisible(false);
    return;
  }
  if (u.air) return; // drop system positions airborne bots
  const distP = Math.hypot(u.x - P.x, u.z - P.z);
  const far = distP > 80;
  // knocked: crawl toward squad, slow
  if (u.down) {
    u.vx *= 0.9; u.vz *= 0.9;
    const mate = G.squads[u.team].find((m) => m.alive && !m.down);
    if (mate) { const dx = mate.x - u.x, dz = mate.z - u.z, l = Math.hypot(dx, dz); if (l > 2) { u.vx = (dx / l) * 1.2; u.vz = (dz / l) * 1.2; u.yaw = Math.atan2(-dx, -dz); } }
    u.vy -= 23 * dt; moveUnit(u, dt, 0.4, 176);
    if (G.t > u.downUntil) { u.noRevive = true; damage(u, 999, null); }
    animate(u, dt, distP, false);
    return;
  }
  ai.brain -= dt;
  if (ai.brain <= 0) { ai.brain = far ? 0.51 + Math.random() * 0.3 : 0.16 + Math.random() * 0.13; brain(u); }
  const tgt = ai.target && ai.target.alive && !ai.target.air ? ai.target : null;
  let goal = ai.goal || { x: u.x, z: u.z };
  const takingCover = !ai.reviving && ai.cover && G.t < ai.coverUntil && inRing(ai.cover.x,ai.cover.z);
  if (takingCover) goal = ai.cover;
  const gd = Math.hypot(goal.x - u.x, goal.z - u.z);
  const outside = !inRing(u.x, u.z);
  const mustMove = outside || (takingCover && gd > 1.5) || ai.reviving || (u.team === 0 && gd > (G.ping && G.ping.until > G.t ? 4 : 9)) || (u.team !== 0 && G.squads[u.team][0] !== u && gd > 20);
  let dx = 0, dz = 0;
  const stopDist = takingCover ? 1.25 : ai.reviving ? 1.7 : ai.hold ? 1.25 : 2.15;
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
  } else if (tgt && !ai.hold && !takingCover) {
    const d = Math.hypot(tgt.x - u.x, tgt.z - u.z);
    const radial = d > 19 ? 0.66 : d < 6 ? -0.7 : 0.06;
    dx = (tgt.x - u.x) * radial / Math.max(d, 1) * 5 + (tgt.z - u.z) / Math.max(d, 1) * ai.strafe * 3.9;
    dz = (tgt.z - u.z) * radial / Math.max(d, 1) * 5 - (tgt.x - u.x) / Math.max(d, 1) * ai.strafe * 3.9;
  }
  if (u.team === 0 && !mustMove && distP < 2.6) { dx += u.x - P.x; dz += u.z - P.z; }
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
  const l = Math.hypot(dx, dz);
  const boost = u.team === 0 && G.buffs.speedUntil > G.t ? 1.4 : 1;
  const healing = ai.healT > 0;
  // Trigger slide when sprinting to cover/goal or dodging fire
  if (u.ground && !healing && ai.slideCd <= 0 && l > 1.5 && ((mustMove && u.speed > 5.8 && Math.random() < dt * 0.9) || (recentlyHit && tgt && Math.random() < dt * 3.5))) {
    ai.slideT = 0.68; ai.slideCd = 2.8 + Math.random() * 2.4;
    u.vx = (dx / l) * 12.2; u.vz = (dz / l) * 12.2;
    if (distP < 50) G.FX?.dust(_v.set(u.x, u.y, u.z), 3, [0.66, 0.5, 0.36], 1.6);
  }
  // Evasive jump when cracked or dodging in close duel
  if (u.ground && !healing && tgt && recentlyHit && ai.dodgeCd <= 0 && ai.slideT <= 0 && Math.random() < dt * 2.8) {
    u.vy = 8.4; u.ground = false; ai.dodgeCd = 2.4 + Math.random() * 2.0; ai.strafe *= -1;
  }
  const speed = l < 0.05 ? 0 : healing ? 2.6 : u.team === 0 ? (mustMove ? 9.5 : 5.8) * boost : outside ? 7.8 : tgt ? 4.8 : 5.4;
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
    if (Math.abs(P.y - u.y) > 2 && distP < 7 && !(G.ping && G.ping.until > G.t)) { u.vy = 19; ai.padT = G.t + 3; }
  }
  u.vy -= 23 * dt;
  const px = u.x, pz = u.z;
  moveUnit(u, dt, 0.4, 176);
  // stuck detection
  if (speed > 0 && u.ground && Math.hypot(u.x - px, u.z - pz) < speed * dt * 0.2) {
    ai.stuckT += dt;
    if (ai.stuckT > 0.6) { ai.stuckT = 0; ai.route = null; if (u.team === 0 || Math.random() < 0.5) { u.vy = 9.5; } ai.strafe *= -1; }
  } else ai.stuckT = 0;
  u.speed = Math.hypot(u.vx, u.vz);
  const prev=u.step;
  if (u.ground) u.step += u.speed * dt * 1.64;
  if (distP<35 && u.speed>1 && Math.floor(prev/Math.PI)!==Math.floor(u.step/Math.PI)) {
    G.A?.footstep(footSurface(u),Math.min(1,u.speed/7),{x:u.x,y:u.y+.18,z:u.z,team:u.team});
  }
  // jump pads
  for (const pad of G.MAP.pads) if (u.ground && Math.hypot(u.x - pad.x, u.z - pad.z) < 1.9 && ai.padT < G.t && (u.team === 0 ? P.y - u.y > 3 : Math.random() < dt * 1.2)) { u.vy = 19.8; ai.padT = G.t + 2; }
  // facing
  const faceX = tgt ? tgt.x - u.x : u.vx, faceZ = tgt ? tgt.z - u.z : u.vz;
  if (Math.hypot(faceX, faceZ) > 0.05) { const want = Math.atan2(-faceX, -faceZ); u.yaw += angDiff(u.yaw, want) * Math.min(1, dt * 10); }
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
        if (ai.healKind === 1) u.shield = Math.min(u.shieldMax, u.shield + (u.shieldMax - u.shield > 30 ? 100 : 50));
        else u.hp = Math.min(100, u.hp + (100 - u.hp > 35 ? 100 : 50));
      }
    }
  } else if (safe && !ai.reviving && !ai.reload && (needSh || needHp) && (u.team === 0 || Math.random() < dt * 2.4)) {
    ai.healKind = needSh ? 1 : 2;
    ai.healTotal = ai.healKind === 1 ? (u.shieldMax - u.shield > 30 ? 2.2 : 1.4) : (100 - u.hp > 35 ? 2.4 : 1.6);
    ai.healT = ai.healTotal;
    if (u.team === 0 && distP < 45) radio(u.name, ai.healKind === 1 ? '周围安全，正在打电。' : '周围安全，正在打药。', unitColor(u));
  }
  if (G.buffs.healUntil > G.t && u.team === 0) { u.hp = Math.min(100, u.hp + 12 * dt); u.shield = Math.min(u.shieldMax, u.shield + 8 * dt); }
  // revive
  if (ai.reviving) {
    const d = ai.reviving;
    if (d.alive && d.down && Math.hypot(d.x - u.x, d.z - u.z) < 3.6 && Math.abs(d.y - u.y) < 3.8) {
      d.recover += dt; d.reviver = u;
      if (d.recover >= 3) { revive(d); ai.reviving = null; }
    }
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
    if (!ai.reload) ai.mag = WEAPONS[0].cap;
  } else if (!ai.healT && !ai.reviving && (ai.mag<=0 || (safe && !tgt && ai.mag<12 && G.t-u.lastShot>1.4))) {
    ai.reload = 1.7;
    G.A?.botReload(u,'out');
  }
  if (tgt && ai.mag>0 && !ai.reload && ai.healT <= 0 && u.fireTimer <= 0 && G.t >= 9 && !(ai.reviving && Math.hypot(ai.reviving.x - u.x, ai.reviving.z - u.z) < 3.4)) {
    const ty = tgt.y + (tgt === P ? P.eye * 0.76 : tgt.down ? 0.4 : 1.2);
    if (lineOfSight(u.x, u.y + 1.42, u.z, tgt.x, ty, tgt.z)) { fired = true; shoot(u, tgt, ty, distP); }
  }
  animate(u, dt, distP, fired, tgt);
}

function shoot(u, tgt, ty, distP) {
  const P = G.player, ai = u.ai, diff = G.difficulty;
  const d = Math.hypot(tgt.x - u.x, tgt.z - u.z);
  const vsPlayer = tgt === P;
  const base = vsPlayer ? DIFF.hitVsPlayer[diff] : u.team === 0 ? 0.42 : 0.32;
  const evasive = vsPlayer && (P.slide > 0 || P.boost > 0 || !P.ground) ? 0.4 : 1;
  const hitP = base * clamp(1.12 - d / 68, 0.24, 1) * evasive * (tgt.down ? 1.3 : 1);
  const hitRoll = Math.random() < hitP;
  const muzzle = _a.set(u.x, u.y + 1.42, u.z);
  if (u.char && distP < 80) u.char.muzzleWorld(muzzle);
  const aim = _b.set(tgt.x, ty, tgt.z);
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
    const dmg = vsPlayer ? DIFF.dmgVsPlayer[diff] : 11;
    if (!vsPlayer && distP < 80) { if (tgt.shield > 0 && !tgt.down) G.FX.shieldHit(end, '#3fa9ff'); else G.FX.fleshHit(end); }
    damage(tgt, dmg, u);
  }
  ai.mag--;
  if (--ai.burst <= 0) { ai.burst = Math.floor(3 + Math.random() * 4); u.fireTimer = 0.68 + Math.random() * 0.63; }
  else u.fireTimer = 0.164;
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
  const moveAng = u.speed > 0.3 ? angDiff(u.yaw, Math.atan2(-u.vx, -u.vz)) : 0;
  let aimPitch = 0;
  if (tgt) { const dy = (tgt.y + 1.2) - (u.y + 1.4), dd = Math.hypot(tgt.x - u.x, tgt.z - u.z); aimPitch = Math.atan2(dy, dd); }
  c.update(dt, { focus:!!tgt, speed: u.speed, moveAngle: moveAng, crouch: u.ai?.healT > 0 || u.ai?.slideT > 0 || u.ai?.crouchT > 0, air: !u.ground, vy: u.vy, skydive: 0, jet: false, down: u.down, aimPitch, firing: fired, reloading: !u.down && u.ai.reload > 0, flinch: u.flinch || 0, dead: !u.alive, lod: distP < (c.far?24:29) ? 0 : distP < 80 ? 1 : 2 });
  u.flinch = Math.max(0, (u.flinch || 0) - dt * 4);
}
export { animate as animateBot };
