// DOM-level checks for the HUD and input layer, using jsdom + index.html.
// Run with: node test/dom.mjs

import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const dom = new JSDOM(html, { pretendToBeVisual: true, url: 'http://localhost:5173/' });

globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Node = dom.window.Node;
globalThis.getComputedStyle = dom.window.getComputedStyle;

const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

// Element ids referenced by src/main.js
const mainIds = [
  'game',
  'menu',
  'pause',
  'loading',
  'startBtn',
  'resumeBtn',
  'restartBtn',
  'hud',
];
for (const id of mainIds) {
  check(`#${id} exists`, !!document.getElementById(id));
}

const { Hud } = await import('../src/ui/hud.js');
const { Input } = await import('../src/core/input.js');
const { SNOWBALL_TYPES } = await import('../src/gameplay/snowballTypes.js');

const hud = new Hud();
check('hud builds a chip per snowball type', hud.chipEls.length === SNOWBALL_TYPES.length,
  `${hud.chipEls.length} chips`);

hud.show();
check('hud.show reveals the HUD', !hud.root.classList.contains('hidden'));
hud.hide();
check('hud.hide hides the HUD', hud.root.classList.contains('hidden'));

hud.setStats(120, 4, 2);
check('stats render', document.getElementById('statScore').textContent === '120'
  && document.getElementById('statHits').textContent === '4'
  && document.getElementById('statKills').textContent === '2');

hud.setSnow(42.4, false, false);
check('snow bar width tracks reserve', hud.snowFill.style.width.startsWith('42'),
  hud.snowFill.style.width);
check('snow counter renders', document.getElementById('snowValue').textContent === '42');

hud.setSnow(5, true, true);
check('low snow marks the panel', hud.supplyPanel.classList.contains('low'));
check('scoop hint changes', hud.snowHint.textContent.includes('кучи'), hud.snowHint.textContent);

hud.setCharge(0.5, true, 1);
check('charge ring appears', hud.crosshair.classList.contains('charging'));
check('charge ring sets --p', hud.crosshair.style.getPropertyValue('--p') === '50%',
  hud.crosshair.style.getPropertyValue('--p'));
check('charge label describes the snowball',
  hud.chargeLabel.textContent.includes('Средний')
  && hud.chargeLabel.textContent.includes(SNOWBALL_TYPES[1].name),
  hud.chargeLabel.textContent);
hud.setCharge(0, false, 1);
check('charge ring hides', !hud.crosshair.classList.contains('charging')
  && hud.crosshair.style.getPropertyValue('--p') === '0%');

hud.setType(2);
check('active type chip highlighted', hud.chipEls[2].classList.contains('active')
  && !hud.chipEls[0].classList.contains('active'));

hud.hit(45, { killed: true });
const popup = hud.popups.querySelector('.popup');
check('hit creates a popup', !!popup, popup?.textContent);
check('kill popup styled', popup.classList.contains('kill'));
check('hit marker flashes', hud.hitmark.classList.contains('show'));

hud.toast('Тест');
check('toast shows text', hud.toastEl.textContent === 'Тест' && hud.toastEl.classList.contains('show'));
hud.update(2.0);
check('toast disappears', !hud.toastEl.classList.contains('show'));

hud.setPauseStats(10, 3, 1);
check('pause stats render', document.getElementById('pauseScore').textContent === '10');

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
const canvas = document.getElementById('game');
const input = new Input(canvas);
input.active = true;

function key(type, code) {
  window.dispatchEvent(new window.KeyboardEvent(type, { code, bubbles: true }));
}

key('keydown', 'KeyW');
check('keydown tracked', input.isDown('KeyW') && input.wasPressed('KeyW'));
input.endFrame();
check('pressed flags cleared per frame', !input.wasPressed('KeyW'));
key('keyup', 'KeyW');
check('keyup tracked', !input.isDown('KeyW'));

const down = new window.MouseEvent('mousedown', { button: 0, bubbles: true });
canvas.dispatchEvent(down);
check('left mouse tracked', input.left && input.leftPressed);
check('pointer lock unsupported falls back silently', input.lockSupported === false);

window.dispatchEvent(new window.MouseEvent('mouseup', { button: 0, bubbles: true }));
check('left mouse released', !input.left && input.leftReleased);

input.endFrame();
check('release flags clear', !input.leftReleased);

// Fallback drag-look accumulates deltas only while RMB is held.
canvas.dispatchEvent(new window.MouseEvent('mousedown', { button: 2, bubbles: true }));
input.fallback = true;
const move = new window.MouseEvent('mousemove', { bubbles: true });
Object.defineProperty(move, 'movementX', { value: 12 });
Object.defineProperty(move, 'movementY', { value: -6 });
window.dispatchEvent(move);
const look = input.takeLook();
check('fallback drag-look reads mouse deltas', look.x === 12 && look.y === -6,
  JSON.stringify(look));
check('takeLook drains deltas', input.takeLook().x === 0);

input.active = false;
key('keydown', 'KeyQ');
check('input ignores keys while inactive', !input.isDown('KeyQ'));

const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
if (failed.length) {
  console.error('Failures:', failed.map((f) => f.name));
  process.exitCode = 1;
}
