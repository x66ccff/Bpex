// Bpex — main bootstrap, lobby showcase, match lifecycle & frame loop.
import * as THREE from 'three';
import { Engine } from './render/engine.js';
import { SUN_DIR } from './render/config.js';
import { Audio } from './audio/audio.js';
import { buildMap } from './world/map.js';
import { buildNav, initBot, updateBot, freeSpot } from './game/ai.js';
import { ground, topAt, raycast } from './world/collision.js';
import { GeoBuilder } from './world/geo.js';
import { ViewModel } from './game/viewmodel.js';
import { CharacterFactory } from './game/character.js';
import { FX } from './game/fx.js';
import { G, toast, banner } from './game/state.js';
import { LEGENDS, WEAPONS, ENEMY_NAMES, DIFF } from './game/defs.js';
import { makeUnit, squadsLeft, updateGrenades } from './game/combat.js';
import { initPlayer, updatePlayer, placePing } from './game/player.js';
import { initDrop, updateDrop } from './game/drop.js';
import { initRing, updateRing } from './game/ring.js';
import { buildLoot, resetLoot, openLoot, spawnDeathBox, updateLoot } from './game/loot.js';
import { HUD } from './ui/hud.js';
import { UI } from './ui/menu.js';
import { settings, saveSettings } from './core/settings.js';
import { input, down, requestLock, exitLock, endFrame } from './core/input.js';

const viewCanvas = document.getElementById('view');
const hudCanvas = document.getElementById('hud');
const uiRoot = document.getElementById('ui');

let ui, lobbyChars = [], grenProto = null, botPool = [];

function makeGrenadeMesh() {
  if (!grenProto) {
    const B = new GeoBuilder(G.E.M);
    B.cyl(0.042, 0.042, 0.095, 0, 0, 0, 0x3a473a, 'metal', { seg: 12 });
    B.cyl(0.046, 0.046, 0.025, 0, 0.01, 0, 0xd8a828, 'paint', { seg: 12 });
    B.cyl(0.018, 0.022, 0.03, 0, 0.06, 0, 0x222629, 'metal', { seg: 8 });
    B.sphere(0.012, 0.02, 0.06, 0, 0, 'glow:ff4020:6');
    grenProto = B.build();
  }
  return grenProto.clone();
}

function setMode(m) {
  G.mode = m;
  ui.setMode(m);
  if (m === 'menu') {
    exitLock();
    G.E.drawVM = false;
    if (G.E.lobbyLights) G.E.lobbyLights.visible = true;
    if (G.ringMesh) G.ringMesh.visible = false;
    if (G.drop?.ship) G.drop.ship.visible = false;
    for (const u of G.units) if (u.char) u.char.setVisible(false);
    showLobbyChars(true);
    G.A?.reset();
  } else if (m === 'play') {
    if (G.E.lobbyLights) G.E.lobbyLights.visible = false;
    showLobbyChars(false);
    G.ui.map = G.ui.inv = false;
    G.ui.wheel = G.ui.healWheel = null;
    if (!input.touch) requestLock(viewCanvas);
  } else if (m === 'paused' || m === 'end') {
    exitLock();
  }
}

function showLobbyChars(show) {
  const hero = settings.hero | 0;
  const order = [hero, (hero + 1) % 3, (hero + 2) % 3];
  const slots = [
    { x: 0.35, z: 12.6, yaw: Math.PI + 0.14, s: 1.0 },
    { x: -1.45, z: 11.4, yaw: Math.PI + 0.32, s: 0.98 },
    { x: 2.15, z: 11.2, yaw: Math.PI - 0.22, s: 0.98 },
  ];
  lobbyChars.forEach((c, idx) => {
    c.setVisible(show);
    if (!show) return;
    const slotIdx = order.indexOf(idx);
    const sl = slots[slotIdx >= 0 ? slotIdx : 0];
    c.root.position.set(sl.x, topAt(sl.x, sl.z), sl.z);
    c.root.rotation.y = sl.yaw;
    c.root.scale.setScalar(sl.s);
  });
}

function startMatch() {
  G.A.init();
  G.A.reset();
  setMode('loading');
  ui.setProgress(0.4, '正在集结 20 支小队 · 准备登机...');
  requestAnimationFrame(() => requestAnimationFrame(() => {
    setupMatch();
    ui.setProgress(1, '进入赤砂峡谷');
    setMode('play');
    G.A.matchStart();
    banner('赤砂峡谷', '20 支小队 · 60 人 · 跳伞指挥官', 2.8, '#e8452a');
  }));
}

function setupMatch() {
  G.t = 0;
  G.legend = settings.hero | 0;
  G.difficulty = settings.difficulty | 0;
  G.units = []; G.bots = []; G.squads = []; G.my = [];
  G.ping = null; G.toast = null; G.radio = null; G.banner = null;
  G.killfeed = []; G.dmgNums = []; G.dirHits = [];
  G.hit = { t: -9, color: '#fff', kill: false, head: false };
  G.reveal = { scanUntil: -1, ultUntil: -1, scanned: new Set() };
  G.buffs = { speedUntil: -1, healUntil: -1 };
  G.ui = { map: false, inv: false, wheel: null, healWheel: null, cursor: { x: 0, y: 0 } };
  G.result = null;
  for (const g of G.grenades) g.mesh?.removeFromParent();
  G.grenades = [];
  resetLoot();

  G.VM.setLegend(G.legend);

  // Player + 2 AI teammates (Squad 0)
  const P = makeUnit({ name: LEGENDS[G.legend].name, team: 0, legend: G.legend, isPlayer: true, hp: 100, shield: 100, shieldMax: 100 });
  initPlayer(P);
  G.player = P;
  G.units.push(P);

  const sq0 = [P];
  let poolIdx = 0;
  const takeChar = (legend, palette, ally) => {
    let c = botPool[poolIdx];
    if (c && (c._legend !== legend || c._palette !== palette || c._ally !== ally)) {
      c.root.removeFromParent();
      c.dispose?.();
      c = null;
    }
    if (!c) {
      c = G.CF.create({ legend, palette, ally });
      c._legend = legend; c._palette = palette; c._ally = ally;
      G.E.scene.add(c.root);
      botPool[poolIdx] = c;
    }
    poolIdx++;
    c.dead = false;
    return c;
  };

  for (let k = 1; k <= 2; k++) {
    const leg = (G.legend + k) % 3;
    const u = makeUnit({ name: LEGENDS[leg].name, team: 0, legend: leg, hp: 100, shield: 100, shieldMax: 100 });
    initBot(u);
    u.char = takeChar(leg, leg, true);
    G.units.push(u); G.bots.push(u); sq0.push(u);
  }
  G.squads.push(sq0); G.my = sq0;

  // 19 enemy squads
  const esh = DIFF.enemyShield[G.difficulty];
  for (let s = 1; s < 20; s++) {
    let cx, cz;
    if (s <= 12) {
      const a = ((s - 1) * Math.PI * 2) / 12;
      cx = Math.sin(a) * 122; cz = Math.cos(a) * 122;
    } else {
      const a = ((s - 13) * Math.PI * 2) / 7 + Math.random() * 0.45;
      const r = 32 + Math.random() * 38;
      cx = Math.sin(a) * r; cz = Math.cos(a) * r;
    }
    const sq = [];
    const pal = (s - 1) % 8;
    for (let m = 0; m < 3; m++) {
      const leg = (s + m) % 3;
      const nm = `${ENEMY_NAMES[(s * 3 + m) % ENEMY_NAMES.length]}·${String(s).padStart(2, '0')}`;
      const u = makeUnit({ name: nm, team: s, legend: leg, hp: 100, shield: esh, shieldMax: esh });
      initBot(u);
      u.goal = freeSpot(cx + (Math.random() - 0.5) * 14, cz + (Math.random() - 0.5) * 14);
      u.char = takeChar(leg, pal, false);
      G.units.push(u); G.bots.push(u); sq.push(u);
    }
    G.squads.push(sq);
  }

  initRing();
  initDrop();
  settings.matches = (settings.matches || 0) + 1;
  saveSettings();
}

function endMatch(win, killer) {
  if (G.mode === 'end') return;
  const P = G.player;
  const rank = win ? 1 : Math.min(20, squadsLeft() + (G.my.some((u) => u.alive) ? 0 : 1));
  if (win) settings.wins = (settings.wins || 0) + 1;
  settings.best = Math.max(settings.best || 0, P.kills);
  saveSettings();
  G.result = { win, rank, killer: killer && killer !== P ? killer.name : null, kills: P.kills, knocks: P.knocks || 0, damage: P.damage, time: G.t, squad: G.my };
  ui.showEnd(G.result);
  setMode('end');
  G.A?.reset();
  if (win) G.A?.victory(); else G.A?.defeat();
}

function handleVMEvents(events) {
  const P = G.player, A = G.A;
  if (!A || !events || !events.length) return;
  const kind = P.gun === 0 ? 'ar' : 'sg';
  for (const ev of events) {
    if (ev === 'magOut') A.reload(kind, 'out');
    else if (ev === 'magIn') A.reload(kind, 'in');
    else if (ev === 'bolt') A.reload(kind, 'bolt');
    else if (ev === 'shell') A.reload('sg', 'shell');
    else if (ev === 'lever' && P.reload >= 0) A.reload('sg', 'pump');
  }
}

function updatePost(dt) {
  const P = G.player, pp = G.E.post.params;
  if (G.mode !== 'play' || !P) {
    pp.damage = pp.lowHealth = pp.ads = pp.flash = pp.outside = pp.boost = pp.scan = pp.down = 0;
    return;
  }
  pp.damage = Math.min(1, P.hurt || 0);
  pp.lowHealth = P.alive && !P.down && P.hp < 35 ? (35 - P.hp) / 35 : 0;
  pp.ads = P.ads || 0;
  pp.flash = P.fired ? 0.08 : Math.max(0, pp.flash - dt * 1.8);
  pp.outside = P.outside ? 1 : 0;
  pp.boost = Math.min(1, (P.boost || 0) * 4.5);
  pp.scan = G.reveal.scanUntil > G.t || G.reveal.ultUntil > G.t ? 1 : 0;
  pp.down = P.down ? 1 : 0;
}

function updateAudio(dt) {
  const A = G.A, P = G.player;
  if (!A) return;
  if (G.mode === 'play' && P) {
    A.setListener(P.x, P.y + P.eye, P.z, P.yaw);
    A.setWind(P.air ? 0.2 : 0.45);
    A.setLowHealth(P.alive && !P.down && P.hp < 35 ? (35 - P.hp) / 35 : 0);
    const inCombat = G.t - (P.lastHit || -9) < 6 || G.t - (P.lastShotT || -9) < 6;
    A.setCombatMusic(inCombat ? 0.7 : 0.15);
  } else {
    A.setWind(0.25);
    A.setCombatMusic(0);
    A.setLowHealth(0);
  }
  A.update(dt);
}

function updateLobby(dt) {
  const t = G.rt;
  const cam = G.E.camera;
  const baseY = topAt(0, 12);
  cam.position.set(0.55 + Math.sin(t * 0.22) * 0.45, baseY + 1.52 + Math.sin(t * 0.35) * 0.04, 16.9 + Math.cos(t * 0.18) * 0.25);
  cam.lookAt(0.25, baseY + 1.25, 11.5);
  cam.fov = 38;
  cam.updateProjectionMatrix();
  for (let i = 0; i < lobbyChars.length; i++) {
    lobbyChars[i].update(dt, { speed: 0, moveAngle: 0, air: false, lod: 0 });
  }
}

async function boot() {
  ui = new UI(uiRoot, {
    onLegend: (i) => { showLobbyChars(G.mode === 'menu'); G.VM?.setLegend(i); },
    onQuality: () => { G.E?.resize(); },
    onAudio: () => { G.A?.setVolume(settings.volume); G.A?.setEnabled(settings.sound); },
    onStart: () => startMatch(),
    onResume: () => setMode('play'),
    onHome: () => setMode('menu'),
  });
  ui.setMode('boot');
  ui.setProgress(0.08, '初始化渲染引擎与 HDR 光照管线...');
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  const E = (G.E = new Engine(viewCanvas, settings));
  G.A = new Audio();
  G.A.setVolume(settings.volume);
  G.A.setEnabled(settings.sound);
  G.FX = new FX(E.scene);
  G.HUD = new HUD(hudCanvas);

  ui.setProgress(0.2, '程序化生成赤砂峡谷地形、建筑与自然地貌...');
  await new Promise((r) => setTimeout(r, 16));
  G.MAP = buildMap(E, (p) => ui.setProgress(0.2 + p * 0.45));

  E.sunOccluded = (pos) => raycast(pos, SUN_DIR, 260) < 258;
  G.groundAt = ground;
  G.spawnDeathBox = spawnDeathBox;
  G.openLoot = openLoot;
  G.endMatch = endMatch;
  G.makeGrenadeMesh = makeGrenadeMesh;
  G.mapPing = () => {
    const w = G.ui.mapCursorWorld;
    if (!w) return;
    const r = Math.hypot(w.x, w.z);
    const k = r > 167 ? 167 / r : 1;
    placePing(G.player, 0, new THREE.Vector3(w.x * k, topAt(w.x * k, w.z * k), w.z * k));
  };

  ui.setProgress(0.7, '烘焙导航网格与战术地图...');
  await new Promise((r) => setTimeout(r, 16));
  buildNav();
  buildLoot(G.MAP.loot);
  G.HUD.captureMap(E);

  ui.setProgress(0.84, '装配第一人称武器与传奇角色骨骼...');
  await new Promise((r) => setTimeout(r, 16));
  G.VM = new ViewModel(E);
  G.CF = new CharacterFactory(E);
  for (let i = 0; i < 3; i++) {
    const c = G.CF.create({ legend: i, palette: i, ally: true });
    E.scene.add(c.root);
    lobbyChars.push(c);
  }

  // Input hooks
  input.onKey = (code, pressed) => {
    if (!pressed) return;
    if (code === 'Escape') {
      if (ui.isDialogOpen()) { ui.closeDialog(); return; }
      if (G.mode === 'play') {
        if (G.ui.map || G.ui.inv) { G.ui.map = G.ui.inv = false; return; }
        setMode('paused');
      } else if (G.mode === 'paused') setMode('play');
    } else if (code === 'Enter') {
      if (G.mode === 'paused' && !ui.isDialogOpen()) setMode('play');
    } else if (code === 'KeyM' && G.mode === 'play') {
      G.ui.map = !G.ui.map; if (G.ui.map) { G.ui.inv = false; G.ui.cursor.x = G.ui.cursor.y = 0; }
    } else if (code === 'Tab' && G.mode === 'play' && !G.drop?.phase) {
      G.ui.inv = !G.ui.inv; if (G.ui.inv) G.ui.map = false;
    }
  };
  input.onLock = (locked) => {
    if (!locked && G.mode === 'play' && !input.touch && !window.__noAutoPause) setMode('paused');
  };
  viewCanvas.addEventListener('mousedown', () => {
    G.A?.init();
    if (G.mode === 'play' && !input.locked && !input.touch) requestLock(viewCanvas);
  });

  ui.setProgress(1, '就绪');
  setMode('menu');

  // Debug / test hooks
  window.__G = G;
  window.__start = startMatch;
  window.__forceLand = () => {
    if (!G.drop || !G.player) return;
    const P = G.player;
    P.air = false; P.landed = true; P.ground = true;
    P.x = 0; P.z = 24; P.y = topAt(0, 24); P.yaw = 0; P.pitch = -0.02;
    G.drop.phase = ''; G.banner = null;
    G.my.forEach((u, i) => { if (u !== P) { u.air = false; u.x = (i === 1 ? 3 : -3); u.z = 20; u.y = topAt(u.x, u.z); u.char?.setVisible(true); } });
    for (const u of G.bots) if (u.team !== 0 && u.goal) { u.air = false; u.x = u.goal.x; u.z = u.goal.z; u.y = topAt(u.x, u.z); }
  };

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    G.rt += dt; G.dt = dt;

    // world ambience animations
    for (const r of G.MAP.rotors) r.rotation.z += dt * 0.32;
    for (const m of G.MAP.windMats) m.userData.wind.uTime.value = G.rt;

    if (G.mode === 'menu') {
      updateLobby(dt);
    } else if (G.mode === 'play') {
      G.t += dt;
      const P = G.player;
      P.fired = false;
      updatePlayer(dt);
      updateDrop(dt);
      for (const b of G.bots) updateBot(b, dt);
      updateGrenades(dt);
      updateLoot(dt);
      updateRing(dt);
      G.FX.update(dt);

      // ViewModel
      const showVM = P.alive && !P.air && !P.down && !P.holster;
      E.drawVM = showVM;
      G.VM.visible = showVM;
      if (showVM) {
        const W = WEAPONS[P.gun];
        const crouch = down('ControlLeft') || P.crouchT;
        const sprint = (down('ShiftLeft') || down('ShiftRight') || input.touch) && P.speed > 7 && !P.adsOn && !crouch;
        const ev = G.VM.update(dt, {
          gun: P.gun, ads: P.ads, speed: P.speed, sprint, grounded: P.ground, crouch,
          slide: P.slide > 0 ? Math.min(1, P.slide / 0.79) : 0, step: P.step,
          lookDX: P.lookDX, lookDY: P.lookDY, fired: P.fired, kick: P.kick,
          mode: P.semi ? 'semi' : 'auto',
          reload: P.reload >= 0 ? 1 - P.reload / P.reloadTotal : -1,
          swap: P.swap,
          heal: P.heal >= 0 ? 1 - P.heal / P.healTotal : -1,
          healType: P.healType ?? 0,
          inspect: P.inspect, punch: P.punch,
          grenade: P.grenade, throwT: P.throwT,
          ammo: P.ammo[P.gun], cap: W.cap, land: P.land, holster: P.holster, time: G.t, choke: P.choke || 0,
        });
        handleVMEvents(ev);
      }
    }

    updatePost(dt);
    updateAudio(dt);
    E.render(dt);
    G.HUD.draw();
    endFrame();
  }
  requestAnimationFrame(frame);
}

boot().catch((e) => {
  console.error(e);
  const el = document.getElementById('ltip');
  if (el) el.textContent = '启动失败：' + e.message;
});
