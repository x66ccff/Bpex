// Persistent settings (localStorage) — keeps the original key so old saves carry over.
const KEY = 'bpex-settings-v1';
export const settings = { sensitivity: 1, quality: 1, sound: true, difficulty: 1, volume: 0.6, best: 0, hero: 0, fov: 90, wins: 0, matches: 0, adsHold: false };
try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch {}
export function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {} }
