// Persistent settings (localStorage) — keeps the original key so old saves carry over.
const KEY = 'bpex-settings-v1';
export const settings = { sensitivity: 1, quality: 1, sound: true, music:.75, difficulty: 2, volume: 0.6, best: 0, hero: 0, fov: 90, wins: 0, matches: 0, adsHold: false };
try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch {}
// Old clients wrote the standard default on every match, even without a selection.
if ((!settings.levelChosen && settings.difficulty === 1) ||
    !Number.isInteger(settings.difficulty) || settings.difficulty < 0 || settings.difficulty > 3) settings.difficulty = 2;
export function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {} }
