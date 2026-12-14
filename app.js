// Вектор-06Ц в браузере: ядро v06x (v06x.wasm), ROM сапёра, мышь KTSerg
import { KEYMAP } from './keys.js';
const ROMV = '0e9e04f1';
const $ = (id) => document.getElementById(id);
const screen = $('screen'), ctx = screen.getContext('2d');
const say = (t) => { $('status').textContent = t; };
let M, W, H, BORDER, img, pix, running = false, paused = false, frames = 0, last = 0, acc = 0;

function frame() {
  frames++;
  const p = M._v_frame();
  pix.set(M.HEAPU8.subarray(p, p + W * H * 4));
  M._v_audio(960);   // звук не нужен, но ядру надо забирать буфер
}
function loop(t) {
  requestAnimationFrame(loop);
  if (!running || paused) { last = t; return; }
  acc += Math.min(200, t - (last || t)); last = t;
  let n = 0;
  while (acc >= 20 && n < 6) { frame(); acc -= 20; n++; }
  if (acc > 100) acc = 0;
  if (n) { ctx.putImageData(img, 0, 0); screen.classList.toggle('mouse', !!M._v_mouse_enabled()); }
}

const held = new Set();
function key(e, down) {
  if (!running) return;
  const c = KEYMAP[e.code];
  if (c === undefined || (e.metaKey && e.code !== 'MetaLeft' && e.code !== 'MetaRight')) return;
  e.preventDefault();
  if (down) { if (held.has(e.code)) return; held.add(e.code); } else held.delete(e.code);
  M._v_key(c, down ? 1 : 0);
}
addEventListener('keydown', (e) => key(e, true));
addEventListener('keyup', (e) => key(e, false));
addEventListener('blur', () => { if (running) for (const c of held) M._v_key(KEYMAP[c], 0); held.clear(); });

let mb = 0;
function toVector(cx, cy) {
  const r = screen.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const tx = (cx - r.left) * W / r.width, ty = (cy - r.top) * H / r.height;
  const x = Math.floor(tx - BORDER), row = Math.floor(ty + (312 - H) - 40);
  return { x, y: 255 - row, inside: x >= 0 && x < 512 && row >= 0 && row < 256 };
}
// Захват мыши (Pointer Lock): курсор системы скрыт, указатель игры ходит по относительным сдвигам.
// Включается первым кликом по экрану или F10, отпускается F10 (Esc браузер тоже отпускает, но игра его не получит).
let locked = false, lx = 256, ly = 128;
const SENS = parseFloat(new URLSearchParams(location.search).get('sens')) || 0.8;   // множитель к сдвигу мыши; ?sens=0.4 для ещё медленнее
const isLocked = () => document.pointerLockElement === screen;
function mouse(e, wheel = 0) {
  if (!running) return;
  if (locked) {
    const r = screen.getBoundingClientRect();
    lx = Math.max(0, Math.min(511, lx + e.movementX * SENS * W / r.width));
    ly = Math.max(0, Math.min(255, ly - e.movementY * SENS * H / r.height));
    M._v_mouse(Math.round(lx), Math.round(ly), mb, wheel, 1);
    return;
  }
  const v = toVector(e.clientX, e.clientY);
  if (v) { lx = Math.max(0, Math.min(511, v.x)); ly = Math.max(0, Math.min(255, v.y)); M._v_mouse(v.x, v.y, mb, wheel, v.inside ? 1 : 0); }
}
function toggleLock() {
  if (isLocked()) { document.exitPointerLock(); return; }
  screen.focus();
  const p = screen.requestPointerLock();
  if (p && p.catch) p.catch(() => say('Браузер не дал захватить мышь.'));
  if (document.fullscreenElement && navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock(['Escape']).catch(() => {});
}
document.addEventListener('pointerlockchange', () => {
  locked = isLocked();
  screen.classList.toggle('locked', locked);
  if (!locked) { mb = 0; if (running) M._v_mouse(Math.round(lx), Math.round(ly), 0, 0, 1); }
});
addEventListener('keydown', (e) => { if (e.code === 'F10') { e.preventDefault(); toggleLock(); } });
screen.addEventListener('mousemove', mouse);
let autoLockDone = false;   // первый клик по экрану захватывает мышь; после отпускания возвращать её кнопкой или F10
screen.addEventListener('mousedown', (e) => { if (!autoLockDone && !locked && running) { autoLockDone = true; e.preventDefault(); toggleLock(); return; } screen.focus(); mb |= [1, 4, 2][e.button] || 0; mouse(e); e.preventDefault(); });
addEventListener('mouseup', (e) => { mb &= ~([1, 4, 2][e.button] || 0); mouse(e); });
screen.addEventListener('wheel', (e) => { mouse(e, -Math.sign(e.deltaY)); e.preventDefault(); }, { passive: false });
screen.addEventListener('contextmenu', (e) => e.preventDefault());

const DOS = new URLSearchParams(location.search).has('dos');   // ?dos: загрузка из T-72 с винчестера, как у «Гоблинов» (проверка выхода в ДОС)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFrames(n) { const f0 = frames; while (frames - f0 < n) await sleep(10); }
async function tap(code, hold = 8) { M._v_key(KEYMAP[code], 1); await waitFrames(hold); M._v_key(KEYMAP[code], 0); await waitFrames(8); }
const fetchBin = async (u) => new Uint8Array(await (await fetch(u, { cache: 'no-store' })).arrayBuffer());

async function boot() {
  M = await V06X({ locateFile: (f) => f });
  M._v_init();
  W = M._v_width(); H = M._v_height(); BORDER = M._v_border();
  screen.width = W; screen.height = H;
  img = ctx.createImageData(W, H); pix = img.data;
  if (DOS) {
    const [rom, hdd] = await Promise.all([fetchBin('data/os-t72h.rom?v=' + ROMV), fetchBin('data/ms.hdd?v=' + ROMV)]);
    M.FS.writeFile('/ms.hdd', hdd);
    if (!M.ccall('v_attach_hdd', 'number', ['string'], ['/ms.hdd'])) throw new Error('винчестер не подключился');
    const p = M._malloc(rom.length); M.HEAPU8.set(rom, p); M._v_load_rom(p, rom.length, 0x100); M._free(p);
    M._v_reset(0);
    running = true;
    requestAnimationFrame(loop);
    say('T-72, затем MINESWEP.COM с винчестера (INITIAL.SUB). Esc в игре выходит в ДОС.');
    screen.focus();
    return;
  }
  const rom = await fetchBin('mineswep_mouse.rom?v=' + ROMV);
  const p = M._malloc(rom.length); M.HEAPU8.set(rom, p); M._v_load_rom(p, rom.length, 0x100); M._free(p);
  M._v_reset(0);
  running = true;
  requestAnimationFrame(loop);
  say('ROM ' + ROMV);
  screen.focus();
}
$('reset').onclick = () => { if (running) { M._v_reset(0); screen.focus(); } };
$('pause').onclick = (e) => { paused = !paused; e.target.textContent = paused ? 'ДАЛЬШЕ' : 'ПАУЗА'; screen.focus(); };
$('full').onclick = () => { (document.querySelector('.case').requestFullscreen || (() => {})).call(document.querySelector('.case')); screen.focus(); };
boot().catch((e) => { say('Ошибка: ' + e.message); console.error(e); });
