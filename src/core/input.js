// Keyboard / mouse / touch input with per-frame "pressed" edges.
export const input = {
  held: new Set(), pressed: new Set(), released: new Set(),
  mouse: { dx: 0, dy: 0, x: innerWidth / 2, y: innerHeight / 2, left: false, right: false, middle: false, wheel: 0 },
  locked: false, touch: matchMedia('(pointer: coarse)').matches,
  stick: { x: 0, y: 0 }, touchLook: { dx: 0, dy: 0 },
  onKey: null,
};
const PREVENT = new Set(['Space', 'Tab', 'ShiftLeft', 'ControlLeft', 'KeyM', 'AltLeft', 'F1']);
addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
  if (PREVENT.has(e.code)) e.preventDefault();
  if (e.repeat) return;
  if (!input.held.has(e.code)) input.pressed.add(e.code);
  input.held.add(e.code);
  input.onKey?.(e.code, true, e);
});
addEventListener('keyup', (e) => {
  input.held.delete(e.code); input.released.add(e.code);
  input.onKey?.(e.code, false, e);
});
addEventListener('blur', () => { input.held.clear(); input.mouse.left = input.mouse.right = input.mouse.middle = false; });
const btn = ['left', 'middle', 'right'];
addEventListener('mousedown', (e) => {
  const b = btn[e.button]; if (!b) return;
  input.mouse[b] = true; input.pressed.add('Mouse' + b);
  if (e.button === 1 || e.button === 2) e.preventDefault();
});
addEventListener('mouseup', (e) => {
  const b = btn[e.button]; if (!b) return;
  input.mouse[b] = false; input.released.add('Mouse' + b);
  if (e.button === 1 || e.button === 2) e.preventDefault();
});
addEventListener('auxclick', (e) => { if (e.button === 1 || e.button === 2) e.preventDefault(); });
addEventListener('dragstart', (e) => e.preventDefault());
addEventListener('mousemove', (e) => {
  input.mouse.x = e.clientX; input.mouse.y = e.clientY;
  if (input.locked) { input.mouse.dx += e.movementX; input.mouse.dy += e.movementY; }
  else if (input.dragLook) { input.mouse.dx += e.movementX; input.mouse.dy += e.movementY; }
});
addEventListener('wheel', (e) => { input.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('pointerlockchange', () => { input.locked = !!document.pointerLockElement; input.onLock?.(input.locked); });

export function requestLock(el) { try { const p = el.requestPointerLock({ unadjustedMovement: true }); p?.catch?.(() => el.requestPointerLock()); } catch { try { el.requestPointerLock(); } catch {} } }
export function exitLock() { if (document.pointerLockElement) document.exitPointerLock(); }
export const down = (code) => input.held.has(code);
export const hit = (code) => input.pressed.has(code);
export function endFrame() { input.pressed.clear(); input.released.clear(); input.mouse.dx = input.mouse.dy = 0; input.mouse.wheel = 0; input.touchLook.dx = input.touchLook.dy = 0; }
