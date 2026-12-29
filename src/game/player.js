// First-person player controller: movement, camera, weapons, abilities, items, interactions, pings.
import * as THREE from 'three';
import { G, toast, radio } from './state.js';
import { input, down, hit } from '../core/input.js';
import { settings } from '../core/settings.js';
import { WEAPONS, MEDS, LEGENDS, PING_KINDS, PING_RADIO } from './defs.js';
import { moveUnit, raycast, hitInfo, lineOfSight, ground } from '../world/collision.js';
import { damage, hitscan, throwGrenade, alive, enemies, revive, unitColor } from './combat.js';
import { clamp, lerp, damp } from '../core/math.js';

const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _o = new THREE.Vector3(), _n = new THREE.Vector2(), _q = new THREE.Quaternion();
const GRAV = 23;

export function initPlayer(P) {
  Object.assign(P, {
    isPlayer: true, gun: 0, ammo: [WEAPONS[0].cap, WEAPONS[1].cap], adsOn: false, ads: 0, fireT: 0, reload: -1, swap: 0,
    kick: 0, punchCam: 0, recoilIdx: 0, lastFire: -9, slide: 0, slideCd: 0, dash: 0, ult: 0, boost: 0, items: { cells: 4, batteries: 2, syringes: 4, medkits: 2, phoenix: 1 }, medType: 0, frags: 2, grenade: false,
    heal: -1, healType: 0, inspect: -1, punch: -1, holster: false, semi: false, hurt: 0, shake: 0, land: 0, step: 0, crouchT: false,
    jumps: 0, padCd: 0, eye: 1.65, speed: 0, throwT: -1, triggerHeld: false, lookDX: 0, lookDY: 0, fovK: 0, interact: null, reviving: null,
    pingClick: -9, mmbDown: -1, healKeyT: -1, arc: [], roll: 0, lastStep: 0, ultActive: -1,
  });
}

function camDir(out = _d) { return out.set(0, 0, -1).applyQuaternion(G.E.camera.quaternion); }

export function updatePlayer(dt) {
  const P = G.player, E = G.E, cam = E.camera, W = WEAPONS[P.gun], A = G.A;
  const playing = G.mode === 'play';
  // ---- timers ----
  for (const k of ['fireT', 'slide', 'slideCd', 'dash', 'ult', 'boost', 'padCd']) P[k] = Math.max(0, P[k] - dt);
  P.kick *= Math.exp(-14 * dt); P.punchCam *= Math.exp(-10 * dt); P.shake *= Math.exp(-11 * dt); P.hurt = Math.max(0, P.hurt - dt * 1.4); P.land *= Math.exp(-8 * dt);
  P.swap = Math.max(0, P.swap - dt * 4.2);
  if (P.inspect >= 0) { P.inspect += dt; if (P.inspect > 2) P.inspect = -1; }
  if (P.punch >= 0) { P.punch += dt / 0.53; if (P.punch >= 1) P.punch = -1; }
  if (P.throwT >= 0) { P.throwT += dt / 0.5; if (P.throwT >= 1) P.throwT = -1; }
  // ---- look ----
  const uiOpen = G.ui.map || G.ui.inv;
  let mdx = input.mouse.dx + input.touchLook.dx * 2.3, mdy = input.mouse.dy + input.touchLook.dy * 2.3;
  if (G.ui.wheel || G.ui.healWheel) { (G.ui.wheel || G.ui.healWheel).x += mdx; (G.ui.wheel || G.ui.healWheel).y += mdy; mdx = mdy = 0; }
  if (G.ui.map) { G.ui.cursor.x += mdx; G.ui.cursor.y += mdy; mdx = mdy = 0; }
  const k = 0.00228 * settings.sensitivity * (1 - 0.42 * P.ads);
  P.lookDX = -mdx * k; P.lookDY = -mdy * k;
  P.yaw += P.lookDX;
  P.pitch = clamp(P.pitch + P.lookDY, -1.52, P.air ? -0.05 : 1.52);
  if (P.air) { updateDropCamera(dt); return; }
  if (!P.alive) return;

  // ---- input states ----
  const f = (down('KeyW') ? 1 : 0) - (down('KeyS') ? 1 : 0) - input.stick.y;
  const s = (down('KeyD') ? 1 : 0) - (down('KeyA') ? 1 : 0) + input.stick.x;
  let mx = s, mz = f; const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
  const canAct = playing && !uiOpen && !P.down;
  if (hit('KeyC') && canAct) {
    P.crouchT = !P.crouchT;
    if (P.crouchT && P.ground && P.speed > 4 && P.slideCd <= 0) startSlide(P);
  }
  if (hit('ControlLeft') && canAct && P.ground && P.speed > 4 && P.slideCd <= 0) startSlide(P);
  const crouch = (down('ControlLeft') || P.crouchT) && !P.down;
  const sprint = (down('ShiftLeft') || down('ShiftRight') || input.touch) && mz > 0.3 && !P.adsOn && P.heal < 0 && !crouch && !P.down;
  if (down('ShiftLeft') || hit('Space')) P.crouchT = false;
  // ---- movement ----
  let target = P.heal >= 0 ? 3 : crouch ? 3.1 : P.ads > 0.5 ? 4.15 : sprint ? 9.3 : 6.53;
  if (P.down) target = 1.6;
  if (G.buffs.speedUntil > G.t) target *= 1.46;
  if (P.holster) target *= 1.16;
  const cy = Math.cos(P.yaw), sy = Math.sin(P.yaw);
  const tvx = (mx * cy - mz * sy) * target, tvz = (-mx * sy - mz * cy) * target;
  if (P.boost <= 0) {
    if (P.slide > 0) {
      const dec = Math.exp(-0.83 * dt); P.vx *= dec; P.vz *= dec;
      // slight steering while sliding
      P.vx += tvx * dt * 0.6; P.vz += tvz * dt * 0.6;
      if (Math.hypot(P.vx, P.vz) < 4.5) P.slide = 0;
    } else {
      const kk = P.ground ? 16 : 3.6;
      P.vx = damp(P.vx, tvx, kk, dt); P.vz = damp(P.vz, tvz, kk, dt);
    }
  }
  // jump / double jump
  if (hit('Space') && canAct && P.jumps < 2) {
    if (P.ground) { P.vy = 9.4; P.jumps = 1; A?.jump(); }
    else { P.vy = 8.6; P.jumps = 2; A?.doubleJump(); G.FX?.dust(_v.set(P.x, P.y, P.z), 3, [0.7, 0.7, 0.75], 1.2); }
    P.slide = 0; P.ground = false;
  }
  P.vy -= GRAV * dt;
  const wasGround = P.ground;
  P.height = crouch || P.slide > 0 || P.down ? 1.15 : 1.8;
  moveUnit(P, dt, 0.4, 176);
  if (P.ground) {
    if (!wasGround) {
      const lv = -(P.landVy || 0);
      if (lv > 8) { P.shake = Math.max(P.shake, 0.03); P.land = Math.min(1, lv / 18); A?.land(Math.min(1, lv / 20)); G.FX?.dust(_v.set(P.x, P.y, P.z), 5); }
      else if (lv > 3) { P.land = lv / 30; A?.land(0.25); }
    }
    P.jumps = 0;
  }
  P.speed = Math.hypot(P.vx, P.vz);
  // jump pads
  for (const pad of G.MAP.pads) {
    if (P.ground && P.padCd <= 0 && Math.hypot(P.x - pad.x, P.z - pad.z) < 1.9 && Math.abs(P.y - pad.y) < 1.2) {
      P.vy = 19.8; P.padCd = 1.95; P.jumps = 1; P.ground = false; A?.jumpPad();
      for (let i = 0; i < 14; i++) G.FX?.glow(_v.set(pad.x + (Math.random() - 0.5) * 2.5, pad.y + 0.2, pad.z + (Math.random() - 0.5) * 2.5), [0.4, 2.4, 4], 0.35, 0.6, 6 + Math.random() * 6);
    }
  }
  // footsteps
  const prevStep = P.step;
  if (P.ground && P.slide <= 0) P.step += P.speed * dt * 1.64;
  if (Math.floor(P.step / Math.PI) !== Math.floor(prevStep / Math.PI) && P.speed > 1) {
    const surf = P.y - ground(P.x, P.z) > 0.3 ? 'metal' : 'sand';
    A?.footstep(surf, sprint ? 1 : crouch ? 0.3 : 0.6);
  }
  P.eye = damp(P.eye, P.down ? 0.62 : P.slide > 0 || crouch ? 0.97 : 1.65, 15, dt);

  // ---- abilities ----
  if (canAct && hit('KeyQ')) useTactical(P);
  if (canAct && hit('KeyZ')) useUltimate(P);
  // ---- weapons ----
  if (canAct) weaponInput(P, dt);
  // reload progress
  if (P.reload >= 0) {
    P.reload -= dt;
    if (P.reload <= 0) { P.reload = -1; P.ammo[P.gun] = WEAPONS[P.gun].cap; }
  }
  // healing
  if (P.heal >= 0) {
    P.heal -= dt;
    if (P.heal <= 0) {
      const m = MEDS[P.healType];
      P.heal = -1; P.items[m.key] = Math.max(0, (P.items[m.key] || 0) - 1);
      P.hp = Math.min(100, P.hp + m.hp); P.shield = Math.min(P.shieldMax, P.shield + m.sh);
      A?.healDone(); toast(`${m.name}  使用完成`, 1.2);
    }
  }
  P.ads = damp(P.ads, P.adsOn && P.reload < 0 && P.heal < 0 && P.swap < 0.3 && !P.grenade && P.punch < 0 ? 1 : 0, 17, dt);
  // Peacekeeper Precision Choke: charging while ADSing SG-08 tightens pellet spread
  P.choke = P.gun === 1 && P.ads > 0.7 && P.fireT <= 0 ? Math.min(1, (P.choke || 0) + dt * 0.75) : Math.max(0, (P.choke || 0) - dt * 2.2);
  if (P.ads > 0.1 && P.inspect >= 0) P.inspect = -1;
  // interactions (loot, revive)
  updateInteract(P, dt, canAct);
  // pings & wheels
  updatePing(P, dt, canAct);
  // grenade arc preview
  P.arc.length = 0;
  if (P.grenade) {
    camDir(_d); _o.copy(cam.position);
    let vx = _d.x * 23, vy = _d.y * 23 + 4, vz = _d.z * 23, x = _o.x, y = _o.y, z = _o.z;
    for (let i = 0; i < 36; i++) {
      x += vx * 0.055; y += vy * 0.055; z += vz * 0.055; vy -= 19 * 0.055;
      P.arc.push(new THREE.Vector3(x, y, z));
      if (y < ground(x, z)) break;
    }
  }
  updateCamera(P, dt);
}

function startSlide(P) {
  const sp = Math.hypot(P.vx, P.vz) || 1;
  P.vx = (P.vx / sp) * 13; P.vz = (P.vz / sp) * 13;
  P.slide = 0.79; P.slideCd = 1.12;
  G.A?.slide(true);
}

function useTactical(P) {
  const L = LEGENDS[G.legend];
  if (P.dash > 0) { toast(`${L.q.name}  冷却中  ${Math.ceil(P.dash)} s`, 0.9); return; }
  const A = G.A;
  if (G.legend === 0) {
    let mx = (down('KeyD') ? 1 : 0) - (down('KeyA') ? 1 : 0), mz = (down('KeyW') ? 1 : 0) - (down('KeyS') ? 1 : 0);
    if (!mx && !mz) mz = 1;
    const l = Math.hypot(mx, mz); mx /= l; mz /= l;
    const cy = Math.cos(P.yaw), sy = Math.sin(P.yaw);
    P.vx = (mx * cy - mz * sy) * 26; P.vz = (-mx * sy - mz * cy) * 26;
    P.vy = Math.max(P.vy, 1.4); P.boost = 0.226; P.slide = 0; if (P.heal >= 0) cancelHeal(P);
    P.dash = G.buffs.speedUntil > G.t ? 2 : L.q.cd;
    A?.dash();
  } else if (G.legend === 1) {
    G.reveal.scanUntil = G.t + 5;
    G.reveal.scanned = new Set(G.units.filter((u) => u.alive && u.team !== 0 && Math.hypot(u.x - P.x, u.z - P.z) < 55));
    P.dash = L.q.cd;
    toast(`声呐探测  ·  发现 ${G.reveal.scanned.size} 名敌人`, 1.8);
    G.scanPulse = { t: G.t, x: P.x, z: P.z };
  } else {
    let n = 0;
    for (const u of G.my) if (u.alive && !u.down && Math.hypot(u.x - P.x, u.z - P.z) < 22) { u.shield = Math.min(u.shieldMax, u.shield + 45); n++; for (let i = 0; i < 8; i++) G.FX?.glow(_v.set(u.x + (Math.random() - 0.5), u.y + Math.random() * 1.8, u.z + (Math.random() - 0.5)), [0.6, 3.5, 2.2], 0.25, 0.8, 1.2); }
    P.dash = L.q.cd;
    toast(`修复脉冲  ·  小队护盾 +45`, 1.6);
  }
  A?.ability(G.legend, false);
}
function useUltimate(P) {
  const L = LEGENDS[G.legend];
  if (P.ult > 0) { toast(`${L.z.name}  充能中  ${Math.ceil(P.ult)} s`, 0.9); return; }
  if (G.legend === 0) { G.buffs.speedUntil = G.t + 12; P.dash = 0; }
  else if (G.legend === 1) G.reveal.ultUntil = G.t + 16;
  else { G.buffs.healUntil = G.t + 10; for (const u of G.my) if (u.alive && u.down) revive(u); }
  P.ult = L.z.cd;
  P.ultActive = G.t;
  toast(`${L.z.name}  /  已启动`, 2.2, 'ult');
  G.A?.ability(G.legend, true);
}

export function cancelHeal(P) { if (P.heal >= 0) { P.heal = -1; G.A?.healCancel(); } }

function weaponInput(P, dt) {
  const A = G.A;
  const W = WEAPONS[P.gun];
  // ADS: RMB (tap to toggle or hold if adsHold enabled) + F key backup (avoids Edge right-drag mouse gestures)
  if (hit('Mouseright') || hit('KeyF')) { if (P.holster) P.holster = false; P.adsOn = !P.adsOn; if (P.adsOn) P.inspect = -1; P.adsHoldStart = hit('Mouseright') ? G.rt : 0; }
  if (input.released.has('Mouseright') && settings.adsHold && P.adsHoldStart && G.rt - P.adsHoldStart > 0.25) P.adsOn = false;
  // swap
  const swapTo = (g) => {
    if (g === P.gun && !P.holster && !P.grenade) return;
    P.gun = g; P.swap = 1; P.reload = -1; P.adsOn = false; P.holster = false; P.grenade = false; P.inspect = -1; P.recoilIdx = 0;
    cancelHeal(P); A?.swap();
  };
  if (hit('Digit1')) swapTo(0);
  if (hit('Digit2')) swapTo(1);
  if (input.mouse.wheel && G.rt - (P.lastWheel || 0) > 0.175) { P.lastWheel = G.rt; swapTo(1 - P.gun); }
  if (hit('Digit3')) { P.holster = !P.holster; P.adsOn = false; P.reload = -1; P.grenade = false; A?.swap(); }
  if (hit('KeyB') && P.gun === 0) { P.semi = !P.semi; toast(`疾隼  /  ${P.semi ? '单发' : '全自动'}`, 1); A?.uiClick(); }
  if (hit('KeyN') && P.heal < 0 && P.reload < 0 && !P.grenade) { P.inspect = P.inspect >= 0 ? -1 : 0; A?.inspect(); }
  if (hit('KeyG')) {
    if (P.frags > 0) { P.grenade = !P.grenade; P.adsOn = false; P.reload = -1; P.inspect = -1; A?.swap(); }
    else toast('没有剩余投掷物', 1.2);
  }
  if (hit('KeyR') && !P.holster) startReload(P);
  if (hit('KeyV')) melee(P);
  // heal: unified [4] — tap = smart auto-pick (小电/大电/小血/大血/凤凰); hold = 5-way heal wheel
  if (hit('Digit4')) P.healKeyT = G.rt;
  if (P.healKeyT > 0 && down('Digit4') && G.rt - P.healKeyT > 0.24 && !G.ui.healWheel) G.ui.healWheel = { x: 0, y: 0 };
  if (input.released.has('Digit4')) {
    if (G.ui.healWheel) {
      const w = G.ui.healWheel; G.ui.healWheel = null;
      if (Math.hypot(w.x, w.y) > 9) {
        const a = (Math.atan2(w.x, -w.y) + Math.PI * 2 + Math.PI / 5) % (Math.PI * 2);
        const pick = Math.floor(a / ((Math.PI * 2) / 5)) % 5;
        P.medType = pick; startHeal(P, pick);
      }
    } else startHeal(P, null);
    P.healKeyT = -1;
  }
  // fire
  const trigger = input.mouse.left;
  const press = hit('Mouseleft');
  if (press && P.holster) { P.holster = false; P.swap = 1; return; }
  if (P.grenade) {
    if (press && P.fireT <= 0) {
      camDir(_d);
      throwGrenade(P, G.E.camera.position, _d);
      P.frags--; P.fireT = 0.6; P.throwT = 0; if (!P.frags) P.grenade = false;
    }
    return;
  }
  if (trigger) { if (P.heal >= 0) cancelHeal(P); P.inspect = -1; }
  const wantsFire = W.auto && !(P.gun === 0 && P.semi) ? trigger : press;
  if (wantsFire) fire(P);
  if (!trigger && G.rt - P.lastFire > 0.25) P.recoilIdx = 0;
}

export function startReload(P) {
  const W = WEAPONS[P.gun];
  if (P.reload >= 0 || P.ammo[P.gun] >= W.cap || P.heal >= 0 || P.swap > 0.3 || P.grenade) return;
  P.reload = W.reload; P.reloadTotal = W.reload; P.inspect = -1; P.reloadEmpty = P.ammo[P.gun] === 0;
}
export function smartMed(P) {
  const it = P.items || {};
  const has = (i) => (it[MEDS[i].key] || 0) > 0;
  const dSh = Math.max(0, P.shieldMax - P.shield);
  const dHp = Math.max(0, 100 - P.hp);
  // Both heavily damaged -> Phoenix Kit
  if (dSh >= 50 && dHp >= 50 && has(4)) return 4;
  // Shield missing: >25 -> Battery else Cell
  if (dSh > 0) {
    if (dSh > 25 && has(1)) return 1;
    if (has(0)) return 0;
    if (has(1)) return 1;
  }
  // HP missing: >25 -> Med Kit else Syringe
  if (dHp > 0) {
    if (dHp > 25 && has(3)) return 3;
    if (has(2)) return 2;
    if (has(3)) return 3;
  }
  if ((dSh > 0 || dHp > 0) && has(4)) return 4;
  return has(0) ? 0 : has(1) ? 1 : has(2) ? 2 : has(3) ? 3 : 4;
}
function startHeal(P, forced = null) {
  if (P.heal >= 0 || P.down) return;
  const needSh = P.shield < P.shieldMax, needHp = P.hp < 100;
  const idx = forced ?? smartMed(P);
  const m = MEDS[idx];
  if ((P.items[m.key] || 0) <= 0) { toast(`${m.full}已用完，寻找补给箱`, 1.6); return; }
  if ((m.hp === 0 || !needHp) && (m.sh === 0 || !needSh)) { toast('护盾与生命已满，无需治疗', 1.2); return; }
  P.medType = idx;
  P.heal = m.time; P.healTotal = m.time; P.healType = idx; P.adsOn = false; P.reload = -1; P.inspect = -1; P.grenade = false;
  G.A?.healStart(m.time, idx === 4 ? 0 : idx <= 1 ? 1 : 2);
}
function melee(P) {
  if (P.punch >= 0 || P.fireT > 0.2) return;
  P.punch = 0; P.fireT = 0.48; P.adsOn = false; P.reload = -1; P.inspect = -1; P.grenade = false; cancelHeal(P);
  camDir(_d);
  let best = null, bd = 2.75;
  for (const u of G.units) {
    if (!u.alive || u.team === 0 || u.air) continue;
    const dx = u.x - P.x, dz = u.z - P.z, dist = Math.hypot(dx, dz, u.y - P.y);
    if (dist > bd) continue;
    if ((dx * _d.x + dz * _d.z) / Math.max(dist, 0.01) < 0.53) continue;
    best = u; bd = dist;
  }
  if (best) { damage(best, 36, P); G.A?.melee(true); P.shake = 0.012; } else G.A?.melee(false);
}

const pelletDir = new THREE.Vector3();
function fire(P) {
  const W = WEAPONS[P.gun], A = G.A, E = G.E;
  if (P.fireT > 0 || P.swap > 0.25 || P.reload >= 0 || P.heal >= 0 || P.punch >= 0) return;
  if (P.ammo[P.gun] <= 0) { if (G.rt - (P.lastDry || 0) > 0.3) { A?.dryFire(); P.lastDry = G.rt; } startReload(P); return; }
  P.ammo[P.gun]--; P.fireT = W.delay; P.lastFire = G.rt; P.lastShotT = G.t; P.fired = true;
  P.kick = P.gun ? 1.45 : 0.55; P.punchCam += P.gun ? 1 : 0.35; P.shake = Math.max(P.shake, P.gun ? 0.018 : 0.006);
  A?.gunshot(P.gun ? 'sg' : 'ar', null);
  P.lastShot = G.t;
  const cam = E.camera;
  // muzzle position in world (from viewmodel screen position)
  const muzzle = new THREE.Vector3();
  if (G.VM && G.VM.getMuzzleNDC) { G.VM.getMuzzleNDC(_n); muzzle.set(_n.x, _n.y, 0.5).unproject(cam).sub(cam.position).normalize().multiplyScalar(0.9).add(cam.position); }
  else muzzle.set(0.2, -0.15, -1).applyQuaternion(cam.quaternion).add(cam.position);
  const spread = lerp(W.spread * (1 + P.speed * 0.044) * (P.ground ? 1 : 1.6), W.ads * (P.gun === 1 ? 1 - 0.55 * (P.choke || 0) : 1), P.ads);
  P.choke = 0;
  const perTarget = new Map();
  for (let i = 0; i < W.pellets; i++) {
    const a = Math.random() * Math.PI * 2, r = spread * Math.sqrt(Math.random());
    pelletDir.set(Math.cos(a) * r, Math.sin(a) * r, -1).normalize().applyQuaternion(cam.quaternion);
    const h = hitscan(cam.position, pelletDir, W.range, P);
    if (i < 3) G.FX.tracer(muzzle, h.point, P.gun ? 0xffc88a : 0xffe1a8, P.gun ? 0.018 : 0.022, 0.05, 7);
    if (h.unit) {
      let dmg = W.dmg * (h.head ? W.head : 1);
      if (P.gun === 1) dmg *= clamp(1 - (h.dist - 10) / 35, 0.32, 1);
      const e = perTarget.get(h.unit) || { d: 0, head: false, p: h.point.clone() };
      e.d += dmg; e.head ||= h.head; perTarget.set(h.unit, e);
      if (h.unit.shield > 0 && !h.unit.down) G.FX.shieldHit(h.point, h.unit.shieldMax >= 100 ? '#b14cff' : h.unit.shieldMax >= 75 ? '#3fa9ff' : '#e8e8e8');
      else G.FX.fleshHit(h.point);
    } else if (h.dist < W.range - 0.5) {
      G.FX.impact(h.point, h.normal, h.surface || 'sand');
      if (Math.random() < 0.3) A?.impact(h.point, h.surface || 'sand');
    }
  }
  for (const [u, e] of perTarget) damage(u, e.d, P, { head: e.head });
  // muzzle flash light in world
  G.FX.light(muzzle, 0xffa860, P.gun ? 30 : 14, 0.05, 8);
  // recoil
  const R = W.recoil;
  const pat = R.pattern[P.recoilIdx % R.pattern.length];
  P.pitch = clamp(P.pitch + R.v * (1 - 0.46 * P.ads) * (1 + Math.min(P.recoilIdx, 12) * 0.025), -1.5, 1.5);
  P.yaw += pat * R.h * (1 - 0.3 * P.ads) + (Math.random() - 0.5) * R.h * 0.4;
  P.recoilIdx++;
  if (P.ammo[P.gun] === 0) setTimeout(() => startReload(P), 180);
}

// ---- interactions ----
function updateInteract(P, dt, canAct) {
  P.interact = null;
  // revive teammates
  let target = null;
  for (const u of G.my) if (u !== P && u.alive && u.down && Math.hypot(u.x - P.x, u.z - P.z) < 2.9 && Math.abs(u.y - P.y) < 2.6) target = u;
  if (target && !P.down) {
    P.interact = { kind: 'revive', unit: target, text: `按住 E 救援 ${target.name}` };
    if (down('KeyE') && canAct) {
      target.recover += dt; target.reviver = P; P.reviving = target;
      P.interact.progress = target.recover / 3;
      P.adsOn = false;
      if (target.recover >= 3) { revive(target); P.reviving = null; }
      return;
    } else if (P.reviving === target) { target.recover = 0; P.reviving = null; }
  }
  // loot bins & death boxes (auto-loot within 2.4m, E works up to 3.2m)
  let best = null, bd = 3.2;
  for (const b of G.lootBins) {
    if (b.open) continue;
    const d = Math.hypot(b.x - P.x, b.z - P.z);
    if (d < bd && Math.abs(b.y - P.y) < 2) { best = b; bd = d; }
  }
  for (const b of G.deathBoxes) {
    if (b.empty) continue;
    const d = Math.hypot(b.x - P.x, b.z - P.z);
    if (d < bd && Math.abs(b.y - P.y) < 2) { best = b; bd = d; }
  }
  if (best) {
    if (canAct && bd < 2.4) { G.openLoot?.(best); return; }
    P.interact = { kind: 'loot', box: best, text: best.death ? `[E] 搜刮 ${best.name} 的死亡之箱` : '[E] 打开补给箱', sub: best.death ? '靠近自动拾取 · 大电×2 大血×1 凤凰×1' : '靠近自动拾取 · 小电×2 大电×1 小血×2' };
    if (hit('KeyE') && canAct) G.openLoot?.(best);
  }
}

// ---- pings ----
function updatePing(P, dt, canAct) {
  const mmbPress = hit('Mousemiddle'), mmbRel = input.released.has('Mousemiddle');
  if (G.ui.map) {
    if (mmbPress) G.mapPing?.();
    return;
  }
  if (!canAct && !mmbRel) return;
  if (mmbPress) { P.mmbDown = G.rt; }
  if (P.mmbDown > 0 && input.mouse.middle && G.rt - P.mmbDown > 0.235 && !G.ui.wheel) G.ui.wheel = { x: 0, y: 0 };
  if (mmbRel && P.mmbDown > 0) {
    if (G.ui.wheel) {
      const w = G.ui.wheel; G.ui.wheel = null;
      if (Math.hypot(w.x, w.y) >= 11) {
        const a = Math.atan2(w.x, -w.y); const kind = ((Math.round(a / (Math.PI / 2)) % 4) + 4) % 4;
        placePing(P, kind);
      }
    } else {
      const dbl = G.rt - P.pingClick < 0.38;
      P.pingClick = G.rt;
      placePing(P, dbl ? 1 : 0);
    }
    P.mmbDown = -1;
  }
}
export function placePing(P, kind, at = null) {
  const cam = G.E.camera;
  camDir(_d);
  let target = null, point = at;
  if (!point) {
    const h = hitscan(cam.position, _d, 250, P);
    point = h.point.clone();
    if (h.unit) { target = h.unit; kind = 1; }
    else if (kind === 1) {
      // aim assist: enemy near the crosshair ray
      let bestA = 0.06;
      for (const u of G.units) {
        if (!u.alive || u.team === 0) continue;
        _v.set(u.x - cam.position.x, u.y + 1.2 - cam.position.y, u.z - cam.position.z);
        const dist = _v.length(); const ang = Math.acos(clamp(_v.dot(_d) / dist, -1, 1));
        if (ang < bestA && lineOfSight(cam.position.x, cam.position.y, cam.position.z, u.x, u.y + 1.2, u.z)) { bestA = ang; target = u; }
      }
    }
  }
  if (kind === 2) point = new THREE.Vector3(P.x, P.y, P.z);
  G.ping = { kind, x: point.x, y: point.y, z: point.z, target, until: G.t + (G.drop?.phase ? 42 : 21), start: G.t };
  G.A?.ping(kind);
  const mate = G.my.find((u) => u !== P && u.alive && !u.down);
  if (mate) setTimeout(() => radio(mate.name, PING_RADIO[kind], unitColor(mate)), 380);
}

// ---- camera ----
export function updateCamera(P, dt) {
  const cam = G.E.camera;
  const bob = P.ground && P.slide <= 0 ? 0.019 * Math.sin(2 * P.step) * Math.min(1, P.speed / 5) * (1 - P.ads * 0.8) : 0;
  const sh = P.shake;
  cam.position.set(P.x + (Math.random() - 0.5) * sh, P.y + P.eye + bob - P.land * 0.12 + (Math.random() - 0.5) * sh, P.z);
  P.roll = damp(P.roll, -P.slide * 0.097 - (P.lookDX * 0.6), 10, dt);
  cam.rotation.set(P.pitch + P.punchCam * 0.012 + P.kick * 0.008, P.yaw, P.roll + (Math.random() - 0.5) * sh * 0.28);
  const base = settings.fov || 74;
  const adsFov = P.gun === 0 ? base * 0.7 : base * 0.86;
  const target = lerp(base, adsFov, P.ads) + 30 * P.boost + 7 * (P.slide > 0 ? 1 : 0) + clamp((P.speed - 6.6) * 1.2, 0, 5) + (G.buffs.speedUntil > G.t ? 4 : 0);
  P.fovK = damp(P.fovK || base, target, 12, dt);
  cam.fov = P.fovK;
  cam.updateProjectionMatrix();
}

function updateDropCamera(dt) {
  // camera handled by drop system
}
