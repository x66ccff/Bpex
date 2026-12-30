// Units, damage model, knockdowns/revives/eliminations, hitscan and grenades.
import * as THREE from 'three';
import {poseHit} from './hitbody.js';
import { G, toast, radio, killfeed, banner } from './state.js';
import { LEGENDS, TIERS, tierOf, DIFF, SQUAD_COLORS } from './defs.js';
import { pavedAt } from '../world/terrain.js';
import { raycast, hitInfo, lineOfSight, ground } from '../world/collision.js';

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _b = new THREE.Box3();

export function makeUnit(o) {
  return {
    id: G.units.length, name: '?', team: 0, legend: 0, isPlayer: false,
    alive: true, down: false, downUntil: 0, recover: 0, noRevive: false, eliminated: false,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, ground: false, height: 1.8,
    hp: 100, shield: 75, shieldMax: 75, kills: 0, damage: 0, knocks: 0, assists: 0,
    air: true, landed: false, lastHit: -9, lastShot: -9, hitBy: null, knockedBy: null,
    fireTimer: 1, step: 0, speed: 0,
    ...o,
  };
}
export const alive = (u) => u && u.alive && !u.down;
export const enemies = (a, b) => a.team !== b.team;
export function squadAlive(team) { return G.squads[team].some((u) => u.alive && !u.down); }
export function squadsLeft() { return G.squads.filter((s) => s.some((u) => u.alive)).length; }
export function unitColor(u) { if (u.team === 0) return SQUAD_COLORS[G.my.indexOf(u)] || '#fff'; return '#ff5a3c'; }

// --- damage ---
export function damage(t, amount, attacker, o = {}) {
  if (!t.alive || t.air || G.mode !== 'play') return 0;
  if (attacker && !enemies(attacker, t) && !o.self) return 0;
  amount = Math.max(1, Math.round(amount));
  const dealt=Math.min(amount,Math.max(0,t.hp)+(t.down?0:t.shield));
  let sh = 0;
  if (t.down) {
    // knocked: bleed health only
    t.hp -= amount;
  } else {
    sh = attacker ? Math.min(t.shield, amount) : 0;
    t.shield -= sh;
    t.hp -= amount - sh;
  }
  t.lastHit = G.t; t.hitBy = attacker;
  const P = G.player;
  if (t === P) {
    P.hurt = Math.min(1, P.hurt + 0.35 + amount / 60);
    P.shake = Math.max(P.shake, 0.01);
    if (attacker) G.dirHits.push({ a: Math.atan2(attacker.x - P.x, attacker.z - P.z), t: G.t + 1.0, start: G.t });
    G.A?.playerHurt(sh > 0);
    if (sh > 0 && t.shield <= 0) G.A?.shieldCrackSelf();
  } else if (attacker === P) {
    const tierColor = t.down ? '#ff4a3a' : sh > 0 ? TIERS[tierOf(t.shieldMax)].color : o.head ? '#ffd04c' : '#ffffff';
    P.damage += dealt;
    G.hit = { t: G.t, color: o.head ? '#ffd04c' : sh > 0 ? TIERS[tierOf(t.shieldMax)].color : '#ffffff', kill: false, head: !!o.head };
    let num = G.dmgNums.find(d => d.target === t && d.color === tierColor && G.t-d.t < .36);
    if (!num) {
      num = { target:t, v:0, color:tierColor, ox:sh > 0 ? -19 : 19 };
      G.dmgNums.push(num);
    }
    num.v += dealt; num.head = !!o.head; num.t = G.t;
    num.x = t.x; num.y = t.y + (t.down ? 1 : 2.08); num.z = t.z;
    if (G.dmgNums.length > 24) G.dmgNums.shift();
    G.A?.hit(o.head ? (sh > 0 ? 'headShield' : 'head') : sh > 0 ? 'shield' : 'body');
    if (sh > 0 && t.shield <= 0) { G.A?.shieldBreak(); toast(`已击破 ${t.name} 的护盾`, 1.1, 'break'); }
  }
  // visual hit feedback on the victim
  if (t.char) t.flinch = 1;
  if (t.hp > 0) return amount;
  // ---- lethal ----
  if (!t.down) {
    // knock if any squadmate is still up
    const mates = G.squads[t.team].filter((u) => u !== t && u.alive && !u.down && !u.air);
    if (mates.length && !t.noRevive) return knock(t, attacker), amount;
  }
  eliminate(t, attacker || t.knockedBy);
  return amount;
}

export function knock(t, attacker) {
  t.down = true; t.hp = 100; t.shield = 0; t.downUntil = G.t + 30; t.recover = 0; t.knockedBy = attacker;
  if (attacker) attacker.knocks = (attacker.knocks || 0) + 1;
  const P = G.player;
  killfeed(attacker ? attacker.name : '信号圈', t.name, attacker === P, 'knock', attacker ? unitColor(attacker) : '#ff8a3c', unitColor(t));
  if (t === P) {
    P.ads = 0; P.adsOn = false; P.reload = -1; P.heal = -1; P.inspect = -1;
    G.A?.knock();
    banner('你已被击倒', '等待队友救援 · 可缓慢爬行', 3, '#e8452a');
  } else if (t.team === 0) radio(t.name, '我倒了！快来扶我！', unitColor(t));
  if (attacker === P) { G.hit.kill = true; G.hit.t = G.t; G.A?.knock(); toast(`击倒  ${t.name}`, 1.6, 'knock'); }
  // whole squad down -> eliminate all
  if (!squadAlive(t.team)) for (const u of G.squads[t.team]) if (u.alive) eliminate(u, u.knockedBy || attacker);
}

export function eliminate(t, killer) {
  if (!t.alive) return;
  t.alive = false; t.down = false; t.eliminated = true; t.deathT = G.t;
  if (killer && killer !== t) killer.kills++;
  const P = G.player;
  killfeed(killer && killer !== t ? killer.name : '信号圈', t.name, killer === P, 'kill', killer ? unitColor(killer) : '#ff8a3c', unitColor(t));
  if (killer === P && t !== P) {
    G.hit = { t: G.t, color: '#ff4030', kill: true, head: false };
    P.shield = Math.min(P.shieldMax, P.shield + 30);
    G.A?.kill();
    toast(`淘汰  ${t.name}    护盾 +30`, 2.4, 'kill');
  }
  if (t.char) t.char.dead = true;
  G.spawnDeathBox?.(t);
  if (t === P || !G.my.some((u) => u.alive && !u.down)) { G.endMatch?.(false, killer); return; }
  if (t.team === 0) radio(t.name, '……', unitColor(t));
  if (squadsLeft() === 1 && P.alive) G.endMatch?.(true);
}

export function revive(t) {
  t.down = false; t.hp = 52; t.shield = 15; t.recover = 0; t.knockedBy = null;
  if (t === G.player) { G.A?.revive(); toast('你已被扶起', 2); }
  else if (t.team === 0) radio(t.name, '谢了，我回来了。', unitColor(t));
}

// --- hit volumes ---
export function rayUnit(o, d, u, maxDist) {
  if (!u.alive || u.air) return null;
  if(u.char?.root.visible&&!u.isPlayer)return poseHit(o,d,u,maxDist);
  const lower = u.isPlayer ? Math.max(0, 1.65-u.eye) : .39 * (u.char?.s.crouch || 0);
  // head
  const hy0 = u.y + 1.52 - lower, hy1 = u.y + 1.91 - lower;
  _b.min.set(u.x - 0.24, hy0, u.z - 0.24); _b.max.set(u.x + 0.24, hy1, u.z + 0.24);
  const ray = new THREE.Ray(o, d);
  let best = null;
  if (!u.down && ray.intersectBox(_b, _p)) { const dd = _p.distanceTo(o); if (dd < maxDist) best = { d: dd, head: true }; }
  _b.min.set(u.x - 0.4, u.y + 0.03, u.z - 0.4); _b.max.set(u.x + 0.4, u.y + 1.52 - lower, u.z + 0.4);
  if (u.down) { _b.min.set(u.x - 0.6, u.y, u.z - 0.6); _b.max.set(u.x + 0.6, u.y + 0.85, u.z + 0.6); }
  if (ray.intersectBox(_b, _p)) { const dd = _p.distanceTo(o); if (dd < maxDist && (!best || dd < best.d)) best = { d: dd, head: false }; }
  return best;
}

// hitscan against world + units; returns {dist, unit, head, point, normal, surface}
export function hitscan(o, d, max, shooter) {
  const wd = raycast(o, d, max);
  const res = { box:hitInfo.box,dist: wd, unit: null, head: false, point: new THREE.Vector3(), normal: hitInfo.normal.clone(), surface: hitInfo.terrain ? 'sand' : hitInfo.box ? (hitInfo.box.kind === 'rock' ? 'rock' : ['container','crate','tower','metal','barrel','platform','bridge','tread','pole'].includes(hitInfo.box.kind) ? 'metal' : 'concrete') : null };
  for (const u of G.units) {
    if (u === shooter || !u.alive || u.air) continue;
    if (shooter && !enemies(shooter, u)) continue;
    const dx = u.x - o.x, dz = u.z - o.z;
    const along = dx * d.x + dz * d.z;
    if (along < -1 || along > res.dist + 1) continue;
    const perp = Math.abs(dx * d.z - dz * d.x);
    if (perp > 1.2) continue;
    const h = rayUnit(o, d, u, res.dist);
    if (h && h.d < res.dist) { res.dist = h.d; res.unit = u; res.head = h.head; res.surface = 'flesh'; }
  }
  res.point.copy(d).multiplyScalar(res.dist).add(o);
  if(res.surface==='sand'&&pavedAt(res.point.x,res.point.z))res.surface='concrete';
  return res;
}

// --- grenades ---
// Both preview and flight use the same fixed tick (117 ticks to detonation).
const TICK = 1/60, FUSE = 117;
function launch(origin, dir) {
  // Both prediction and flight begin at the throwing hand. Sweep the
  // eye-to-hand segment so the initial offset never bypasses a corner.
  const a=G.player.yaw;
  _p.set(Math.cos(a)*.146,-.095,-Math.sin(a)*.146).addScaledVector(dir,.358);
  const reach=_p.length();
  _p.divideScalar(reach);
  const length=Math.max(0,raycast(origin,_p,reach+.09)-.09);
  return {x:origin.x+length*_p.x,y:origin.y+length*_p.y,z:origin.z+length*_p.z,
    vx:dir.x*23,vy:dir.y*23+4,vz:dir.z*23,ticks:FUSE,elapsed:0};
}
export function throwGrenade(u, origin, dir) {
  const g = launch(origin,dir);
  g.owner = u; g.mesh = G.makeGrenadeMesh?.();
  if (g.mesh) G.E.scene.add(g.mesh);
  G.grenades.push(g);
  G.A?.grenadeThrow();
}
function advance(g) {
  const dt = TICK;
  let impact = false;
  g.ticks--;
  g.vy -= 19 * dt;
  const sp = Math.hypot(g.vx, g.vy, g.vz);
  if (sp > 0.01) {
    _o.set(g.x, g.y, g.z); _d.set(g.vx, g.vy, g.vz).divideScalar(sp);
    const step = sp * dt;
    const h = raycast(_o, _d, step + 0.06);
    if (h < step + 0.06) {
      const n = hitInfo.normal;
      g.x += _d.x * Math.max(0, h - 0.06); g.y += _d.y * Math.max(0, h - 0.06); g.z += _d.z * Math.max(0, h - 0.06);
      const vn = g.vx * n.x + g.vy * n.y + g.vz * n.z;
      g.vx -= 1.6 * vn * n.x; g.vy -= 1.6 * vn * n.y; g.vz -= 1.6 * vn * n.z;
      g.vx *= 0.6; g.vy *= 0.5; g.vz *= 0.6;
      impact = Math.abs(vn) > 2;
    } else { g.x += g.vx * dt; g.y += g.vy * dt; g.z += g.vz * dt; }
  }
  const gy = ground(g.x, g.z) + 0.08;
  if (g.y < gy) { impact ||= g.vy < -2; g.y = gy; g.vy = Math.abs(g.vy) * 0.35; g.vx *= 0.6; g.vz *= 0.6; }
  return impact;
}
export function predictGrenade(arc, origin, dir) {
  const g = launch(origin,dir);
  let count = 0;
  while (g.ticks) {
    const impact = advance(g);
    if (impact || g.ticks % 3 === 0) {
      const p = arc[count++] ??= {};
      p.x = g.x; p.y = g.y; p.z = g.z; p.bounce = impact;
    }
  }
  arc.length = count;
}
export function updateGrenades(dt) {
  for (let i = G.grenades.length - 1; i >= 0; i--) {
    const g = G.grenades[i];
    g.elapsed += dt;
    while (g.elapsed >= TICK && g.ticks) {
      if (advance(g)) G.A?.grenadeBounce(g);
      g.elapsed -= TICK;
    }
    if (g.mesh) { g.mesh.position.set(g.x, g.y, g.z); g.mesh.rotation.x += dt * 9; g.mesh.rotation.z += dt * 5; }
    if (!g.ticks) {
      explode(g);
      if (g.mesh) g.mesh.removeFromParent();
      G.grenades.splice(i, 1);
    }
  }
}
function explode(g) {
  G.FX?.explosion(_p.set(g.x, g.y, g.z));
  G.A?.explosion(g);
  const P = G.player;
  const dd = Math.hypot(P.x - g.x, P.y + 1 - g.y, P.z - g.z);
  if (dd < 20) P.shake = Math.max(P.shake, 0.05 * (1 - dd / 20));
  for (const u of G.units) {
    if (!u.alive || u.air) continue;
    const d = Math.hypot(u.x - g.x, u.y + 0.9 - g.y, u.z - g.z);
    if (d > 8) continue;
    if (!lineOfSight(g.x, g.y + 0.3, g.z, u.x, u.y + 1, u.z)) continue;
    if (u === g.owner) damage(u, Math.ceil((1 - d / 8) * 56), u, { self: true });
    else if (enemies(u, g.owner)) damage(u, Math.ceil((1 - d / 8) * 125), g.owner);
  }
}
