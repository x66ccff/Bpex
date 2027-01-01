// Central mutable game state shared by all systems.
export const G = {
  E: null, A: null, VM: null, CF: null, MAP: null, FX: null, HUD: null,
  mode: 'boot', // boot | menu | loading | play | paused | end
  t: 0, // match clock (seconds)
  rt: 0, // real time
  dt: 0,
  player: null,
  units: [], bots: [], squads: [], my: [],
  ring: null, drop: null,
  lootBins: [], deathBoxes: [], grenades: [],
  ping: null,
  toast: null, radio: null, killfeed: [], banner: null,
  dmgNums: [], hit: { t: 0, color: '#fff', kill: false, head: false }, dirHits: [],
  ui: { map: false, inv: false, wheel: null, cursor: { x: 0, y: 0 } },
  reveal: { scanUntil: -1, ultUntil: -1, scanned: new Set() },
  buffs: { speedUntil: -1, linkUntil: -1 },
  legend: 0, difficulty: 2, opposition:null,
  result: null,
};

export function toast(text, dur = 2.2, kind = 'info') { G.toast = { text, until: G.t + dur, start: G.t, kind }; }
export function banner(title, sub = '', dur = 3, color = '#e8452a') { G.banner = { title, sub, until: G.t + dur, start: G.t, color }; }
export function killfeed(a, b, mine, kind, aColor, bColor, item) {
  G.killfeed.unshift({ a, b, mine, kind, item, until: G.t + 5, start: G.t, aColor, bColor });
  if (G.killfeed.length > 5) G.killfeed.length = 5;
}
