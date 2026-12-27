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
const mainIds = ['game', 'menu', 'pause', 'loading', 'startBtn', 'resumeBtn', 'restartBtn', 'hud',
  'rosterNote'];
for (const id of mainIds) {
  check(`#${id} exists`, !!document.getElementById(id));
}

// Element ids the HUD binds to.
const hudIds = [
  'crosshair',
  'hitmark',
  'chargeLabel',
  'popups',
  'snowFill',
  'snowValue',
  'ballCount',
  'loadMark',
  'snowHint',
  'itemSlot',
  'itemIcon',
  'itemName',
  'itemHint',
  'tallyIce',
  'tallyStone',
  'tallyLoose',
  'tallyKills',
  'teams',
  'allyAlive',
  'allyTotal',
  'allyScore',
  'enemyAlive',
  'enemyTotal',
  'enemyScore',
  'hpPanel',
  'hpFill',
  'hpValue',
  'hpState',
  'target',
  'targetName',
  'targetFill',
  'targetHp',
  'targetDist',
  'targetDir',
  'targetNote',
  'hurt',
  'blind',
  'botMarker',
  'botMarkerDist',
  'errorBanner',
  'prompt',
  'toast',
  'lockHint',
  'pauseIce',
  'pauseStone',
  'pauseThrows',
];
for (const id of hudIds) {
  check(`#${id} exists`, !!document.getElementById(id));
}

// The old snowball-type picker UI is gone for good.
check('snowball type chips removed', !document.getElementById('typeChips'));
check('scoreboard removed', !document.getElementById('statScore')
  && !document.getElementById('statKills'));
check('menu mentions first-person play', /первого лица|первый/i.test(
  document.getElementById('menu').textContent));
check('menu explains packing snow', /F/.test(document.getElementById('menu').textContent));
check('menu mentions the windup throw', /замах/i.test(document.getElementById('menu').textContent));
check('menu mentions the kick', /пинок|пни/i.test(document.getElementById('menu').textContent));
check('menu mentions the summon key', /<kbd>B<\/kbd>/.test(document.getElementById('menu').innerHTML));
check('page carries a build stamp', /сборка\s*16/i.test(document.body.textContent));
check('stale page warning exists', !!document.getElementById('staleBanner')
  && !!document.getElementById('reloadBtn'));
check('bot intro banner exists', !!document.getElementById('botIntro'));
check('stale warning starts hidden',
  document.getElementById('staleBanner').classList.contains('hidden'));
check('bot marker starts hidden', document.getElementById('botMarker').classList.contains('hidden'));
check('error banner starts hidden', document.getElementById('errorBanner').classList.contains('hidden'));
check('menu says the bots are people', /бойц/i.test(
  document.getElementById('menu').textContent)
  && !/снеговик/i.test(document.getElementById('menu').textContent));
check('menu explains the body check', /таран/i.test(document.getElementById('menu').textContent));
check('menu mentions dodging', /уворачива|уходят\s+в\s+сторону/i.test(
  document.getElementById('menu').textContent));
check('menu promises a flat field', /ровное поле|поле ровное/i.test(
  document.getElementById('menu').textContent));
check('menu shows the roster line', !!document.getElementById('rosterNote'));
check('menu introduces the teams', /9 своих|девять своих/i.test(
  document.getElementById('menu').textContent));
check('menu warns about ice damage', /ледяной/i.test(document.getElementById('menu').textContent));


// ---------------------------------------------------------------------------
// Главное меню: свой боец в центре, скины и классы слева, старт снизу.
const { Menu } = await import('../src/ui/menu.js');
const { CLASS_IDS, classDef } = await import('../src/gameplay/classes.js');
const { SKINS } = await import('../src/gameplay/skins.js');

const menuIds = ['skinsBtn', 'classesBtn', 'skinsScreen', 'classesScreen', 'skinList', 'classList',
  'classBadge', 'skinBtnNote', 'classBtnNote', 'helpBtn', 'menuHelp', 'skinsBack', 'classesBack',
  'classTag', 'snowMax', 'toolHint'];
for (const id of menuIds) {
  check(`#${id} exists`, !!document.getElementById(id));
}

const menuEl = document.getElementById('menu');
const skinsScreen = document.getElementById('skinsScreen');
const classesScreen = document.getElementById('classesScreen');
const skinsBtn = document.getElementById('skinsBtn');
const classesBtn = document.getElementById('classesBtn');
const startBtn = document.getElementById('startBtn');
const centerBlock = menuEl.querySelector('.menu-center');

check('menu keeps the class and skin buttons on the left', Boolean(skinsBtn && classesBtn));
check('menu shows the player in the middle', Boolean(centerBlock));
check('start button goes after the character',
  Boolean(centerBlock.compareDocumentPosition(startBtn) & Node.DOCUMENT_POSITION_FOLLOWING));
check('skins screen starts closed', skinsScreen.classList.contains('hidden'));
check('classes screen starts closed', classesScreen.classList.contains('hidden'));
check('help starts folded', document.getElementById('menuHelp').classList.contains('hidden'));

let started = null;
let changes = 0;
const menu = new Menu({
  onStart: (selection) => { started = selection; },
  onChange: () => { changes += 1; },
});

skinsBtn.click();
check('skins button opens the skins screen', !skinsScreen.classList.contains('hidden')
  && classesScreen.classList.contains('hidden'));
check('every skin has a card',
  document.querySelectorAll('#skinList .skin-card').length === SKINS.length,
  `${document.querySelectorAll('#skinList .skin-card').length} карточек`);
check('skin card shows four colours',
  document.querySelectorAll('#skinList .skin-card .skin-swatch i').length === SKINS.length * 4);
check('skin list is styled for the screen', !!menuEl.querySelector('.menu-screen'));

classesBtn.click();
check('classes button opens the classes screen', !classesScreen.classList.contains('hidden')
  && skinsScreen.classList.contains('hidden'));
check('every class has a card',
  document.querySelectorAll('#classList .class-card').length === CLASS_IDS.length,
  `${document.querySelectorAll('#classList .class-card').length} классов`);
check('class cards spell out the perks',
  document.querySelectorAll('#classList .class-card li').length >= CLASS_IDS.length * 3);
check('support card says it does not throw',
  /не бросает/i.test(document.querySelector('#classList .class-card[data-class="support"]').textContent));
check('every class card has a 3D thumbnail slot',
  document.querySelectorAll('#classList .class-card .class-thumb').length === CLASS_IDS.length);
check('class descriptions are short',
  CLASS_IDS.every((id) => classDef(id).text.length <= 90),
  `до ${Math.max(...CLASS_IDS.map((id) => classDef(id).text.length))} символов`);
check('every class has three perks at most',
  CLASS_IDS.every((id) => classDef(id).perks.length <= 3));
check('knight card mentions the sled shield',
  /ледянк/i.test(document.querySelector('#classList .class-card[data-class="knight"]').textContent));

const knightCard = document.querySelector('#classList .class-card[data-class="knight"]');
knightCard.click();
check('class card selects the class', menu.classId === 'knight' && knightCard.classList.contains('on'));
check('class note follows the choice',
  document.getElementById('classBtnNote').textContent === classDef('knight').name,
  document.getElementById('classBtnNote').textContent);
check('class badge explains the chosen class',
  /ледянк/i.test(document.getElementById('classBadge').textContent));
check('choice is reported to the game', changes >= 1);

const pineCard = document.querySelector('#skinList .skin-card[data-skin="pine"]');
pineCard.click();
check('skin card selects the skin', menu.skinId === 'pine' && pineCard.classList.contains('on'));
check('skin note follows the choice',
  document.getElementById('skinBtnNote').textContent === 'Хвойный',
  document.getElementById('skinBtnNote').textContent);
check('skin choice is stored', dom.window.localStorage.getItem('woinushka.skin') === 'pine');
check('class choice is stored', dom.window.localStorage.getItem('woinushka.class') === 'knight');

menu.start();
check('start reports the choice', started && started.classId === 'knight' && started.skinId === 'pine',
  JSON.stringify(started));
check('start closes the screens', skinsScreen.classList.contains('hidden')
  && classesScreen.classList.contains('hidden'));

document.getElementById('helpBtn').click();
check('help button unfolds the instructions', !document.getElementById('menuHelp').classList.contains('hidden'));

menu.setThumbnails({ damager: 'data:image/png;base64,AAA', support: 'data:image/png;base64,BBB' });
const thumbCard = document.querySelector('#classList .class-card[data-class="damager"]');
check('class card takes the 3D thumbnail',
  thumbCard.classList.contains('has-thumb')
  && thumbCard.querySelector('.class-thumb').style.backgroundImage.includes('data:image/png'),
  thumbCard.querySelector('.class-thumb').style.backgroundImage.slice(0, 40));

menu.setClass('defender');
menu.setSkin('blue');
check('class can change from code', menu.classId === 'defender' && menu.def.maxSnow === 180);

const reopened = new Menu();
check('menu remembers the choice', reopened.classId === 'defender' && reopened.skinId === 'blue',
  `${reopened.classId} / ${reopened.skinId}`);

const { Hud } = await import('../src/ui/hud.js');
const { Input } = await import('../src/core/input.js');
const { SNOW_KINDS, packLabel } = await import('../src/gameplay/snowballKinds.js');

const hud = new Hud();
hud.show();
hud.setClass(classDef('defender'), SKINS[0]);
check('hud snow max follows the class', document.getElementById('snowMax').textContent === '180',
  document.getElementById('snowMax').textContent);
check('hud names the class', document.getElementById('classTag').textContent === 'защитник',
  document.getElementById('classTag').textContent);
check('hud hints the class tool', /ком/i.test(document.getElementById('toolHint').textContent),
  document.getElementById('toolHint').textContent);
hud.setClass(classDef('knight'), SKINS[0]);
check('hud hint follows the class tool', /ледянк/i.test(document.getElementById('toolHint').textContent),
  document.getElementById('toolHint').textContent);
check('hud.show reveals the HUD', !hud.root.classList.contains('hidden'));
hud.hide();
check('hud.hide hides the HUD', hud.root.classList.contains('hidden'));
hud.show();

hud.setSnow(42.4, 2, false, false);
check('snow bar width tracks the hands', hud.snowFill.style.width.startsWith('42'),
  hud.snowFill.style.width);
check('snow counter renders', document.getElementById('snowValue').textContent === '42');
check('snowball estimate renders',
  document.getElementById('ballCount').textContent.includes('2'),
  document.getElementById('ballCount').textContent);

hud.setSnow(20, 1, false, false);
check('light load label', document.getElementById('loadMark').textContent === 'ноша лёгкая',
  document.getElementById('loadMark').textContent);
hud.setSnow(42, 2, false, false);
check('mid load label', document.getElementById('loadMark').textContent === 'ноша ощутимая',
  document.getElementById('loadMark').textContent);

hud.setSnow(90, 5, false, false);
check('heavy load is flagged', document.getElementById('loadMark').classList.contains('heavy')
  && document.getElementById('loadMark').textContent === 'тяжело идти');

hud.setSnow(6, 0, true, true);
check('low snow marks the panel', hud.handsPanel.classList.contains('low'));
check('mound scoop hint', hud.snowHint.textContent.includes('сугроб'), hud.snowHint.textContent);
hud.setSnow(6, 0, true, false);
check('plain scoop hint', hud.snowHint.textContent.includes('Нагребаю снег'));
hud.setSnow(0, 0, false, false);
check('empty hands hint', hud.snowHint.textContent.includes('зажми F'), hud.snowHint.textContent);

hud.setSnow(60, 3, false, false, true);
check('ready snowball hint', hud.snowHint.textContent.includes('Снежок в руке'),
  hud.snowHint.textContent);

hud.setCharge(0.5, true, packLabel(0.5, 'ice'));
check('charge ring appears', hud.crosshair.classList.contains('charging'));
check('charge ring sets --p', hud.crosshair.style.getPropertyValue('--p') === '50%',
  hud.crosshair.style.getPropertyValue('--p'));
check('charge label describes the snowball',
  hud.chargeLabel.textContent.includes('плотный')
  && hud.chargeLabel.textContent.includes(SNOW_KINDS.ice.short),
  hud.chargeLabel.textContent);
hud.setCharge(0.5, true, 'замах 50% · 36 м/с', 'windup');
check('windup ring has its own look', hud.crosshair.classList.contains('windup')
  && hud.crosshair.classList.contains('charging'));
hud.setCharge(0, false, '', '');
check('charge ring hides', !hud.crosshair.classList.contains('charging')
  && !hud.crosshair.classList.contains('windup')
  && hud.crosshair.style.getPropertyValue('--p') === '0%');

hud.setItem('ice');
check('ice shows in the item slot', hud.itemSlot.classList.contains('has-item')
  && document.getElementById('itemName').textContent === 'Осколок льда'
  && hud.itemIcon.classList.contains('ice'));
hud.setItem('stone');
check('stone replaces ice', hud.itemIcon.classList.contains('stone')
  && !hud.itemIcon.classList.contains('ice')
  && document.getElementById('itemName').textContent === 'Камешек');
hud.setItem(null);
check('empty hands reset the slot', !hud.itemSlot.classList.contains('has-item')
  && document.getElementById('itemName').textContent === 'Руки пусты');

hud.setPrompt('E — взять осколок льда');
check('pickup prompt shows', !hud.promptEl.classList.contains('hidden')
  && hud.promptEl.textContent.includes('E'));
hud.setPrompt(null);
check('pickup prompt hides', hud.promptEl.classList.contains('hidden'));

hud.setTally({ iceTaken: 3, stoneTaken: 2, loose: 7, kills: 4 });
check('tally counts loot', document.getElementById('tallyIce').textContent === '3'
  && document.getElementById('tallyStone').textContent === '2'
  && document.getElementById('tallyLoose').textContent === '7');
check('tally counts knocked-down snowmen',
  document.getElementById('tallyKills').textContent === '4');

// Табло команд.
hud.setTeams({ ally: { alive: 7, total: 10, score: 3 }, enemy: { alive: 4, total: 10, score: 1 } });
check('team board shows both sides',
  document.getElementById('allyAlive').textContent === '7'
  && document.getElementById('allyTotal').textContent === '10'
  && document.getElementById('enemyAlive').textContent === '4'
  && document.getElementById('enemyTotal').textContent === '10',
  document.getElementById('teams').textContent.replace(/\s+/g, ' ').trim());
check('team board shows the score',
  document.getElementById('allyScore').textContent === '3'
  && document.getElementById('enemyScore').textContent === '1');
hud.setTeams({ ally: { alive: 0, total: 10, score: 3 }, enemy: { alive: 0, total: 10, score: 3 } });
check('empty teams are flagged',
  document.getElementById('teams').classList.contains('ally-empty')
  && document.getElementById('teams').classList.contains('enemy-empty'));
hud.setTeams({ ally: { alive: 10, total: 10, score: 0 }, enemy: { alive: 10, total: 10, score: 0 } });
check('board clears the empty state', !document.getElementById('teams').classList.contains('ally-empty'));

// Здоровье игрока.
hud.setHealth({ hp: 100, max: 100 });
check('full health bar is green and full',
  hud.hpFill.style.width === '100%' && hud.hpValue.textContent === '100'
  && !hud.hpPanel.classList.contains('critical'), hud.hpState.textContent);
hud.setHealth({ hp: 22, max: 100 });
check('low health turns the bar red', hud.hpPanel.classList.contains('critical')
  && hud.hpFill.style.width === '22%', hud.hpState.textContent);
hud.setHealth({ hp: 0, max: 100 });
check('zero health shows the downed panel', hud.hpPanel.classList.contains('downed')
  && hud.hpState.textContent === 'сбит');

// Панель бота.
hud.setTarget(null);
check('target panel hides without a target', hud.targetEl.classList.contains('hidden'));
hud.setTarget({
  name: 'Боец-1',
  hp: 62,
  max: 100,
  fraction: 0.62,
  alive: true,
  respawnT: 0,
  distance: 13.4,
  activity: 'лепит снежок',
  bearing: 0.05,
  inView: true,
});
check('target direction points straight ahead',
  hud.targetDir.textContent.includes('прямо'), hud.targetDir.textContent);
check('target panel shows the snowman', !hud.targetEl.classList.contains('hidden')
  && hud.targetName.textContent === 'Боец-1'
  && hud.targetHp.textContent === '62'
  && hud.targetDist.textContent === '13 м'
  && hud.targetNote.textContent === 'лепит снежок',
  `${hud.targetHp.textContent} HP · ${hud.targetDist.textContent}`);
hud.setTarget({
  name: 'Боец-1',
  hp: 0,
  max: 100,
  fraction: 0,
  alive: false,
  respawnT: 2.4,
  distance: 9,
  activity: 'рассыпался',
});
check('dead snowman shows the respawn timer',
  hud.targetEl.classList.contains('down') && hud.targetNote.textContent.includes('возродится'),
  hud.targetNote.textContent);

hud.setTarget({
  name: 'Боец-1',
  hp: 88,
  max: 100,
  fraction: 0.88,
  alive: true,
  respawnT: 0,
  distance: 21,
  activity: 'нагребает снег',
  bearing: 2.7,
  inView: false,
});
check('snowman behind you is flagged and pointed at',
  hud.targetEl.classList.contains('behind') && hud.targetDir.textContent.includes('сзади'),
  hud.targetDir.textContent);
check('snowman on the right is pointed at', (() => {
  hud.setTarget({
    name: 'Боец-1', hp: 88, max: 100, fraction: 0.88, alive: true,
    respawnT: 0, distance: 21, activity: 'нагребает снег', bearing: 1.4, inView: false,
  });
  return hud.targetDir.textContent.includes('справа');
})(), hud.targetDir.textContent);

// Вспышки урона и ослепления.
hud.hurt(35);
check('damage flashes the screen', hud.hurtEl.classList.contains('show'));
hud.blind(1.5);
check('snow in the face blinds', hud.blindEl.classList.contains('show'));
for (let i = 0; i < 120; i++) hud.update(1 / 60);
check('blindness wears off', !hud.blindEl.classList.contains('show'));
hud.setDowned(true);
check('downed player dims the HUD', hud.root.classList.contains('downed'));
hud.setDowned(false);
check('revived player restores the HUD', !hud.root.classList.contains('downed'));

hud.popup('лёд расколот');
const popup = hud.popups.querySelector('.popup');
check('popup is created', popup?.textContent === 'лёд расколот');
hud.hit();
check('hit marker flashes', hud.hitmark.classList.contains('show'));

hud.toast('Тест');
check('toast shows text', hud.toastEl.textContent === 'Тест' && hud.toastEl.classList.contains('show'));
hud.update(2.0);
check('toast disappears', !hud.toastEl.classList.contains('show'));

hud.setPauseStats({ iceBroken: 4, stoneTaken: 2, throws: 9, kills: 2 });
check('pause stats render',
  document.getElementById('pauseIce').textContent === '4'
  && document.getElementById('pauseThrows').textContent === '9'
  && document.getElementById('pauseKills').textContent === '2');

hud.showLockHint(true);
check('lock hint toggles', !hud.lockHint.classList.contains('hidden'));
hud.showLockHint(false);
check('lock hint hides', hud.lockHint.classList.contains('hidden'));

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
const canvas = document.getElementById('game');
const input = new Input(canvas);

// The game session is responsible for switching the input on; while it is off
// every key/mouse handler bails out (that is what froze the whole game once).
key('keydown', 'KeyW');
check('input ignores keys until the session enables it', !input.isDown('KeyW'));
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

key('keydown', 'KeyF');
check('gather key tracked', input.isDown('KeyF'));
key('keyup', 'KeyF');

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

// Escape asks the game to pause, but only while the input is switched on —
// otherwise a paused game could unpause itself on the same key press.
input.fallback = true;
let pauseRequests = 0;
input.onPauseRequest = () => {
  pauseRequests += 1;
};
key('keydown', 'Escape');
check('Escape requests pause while playing', pauseRequests === 1);
input.active = false;
key('keydown', 'Escape');
check('no pause requests after the session switches input off', pauseRequests === 1);
input.fallback = false;

key('keydown', 'KeyQ');
check('input ignores keys while inactive', !input.isDown('KeyQ'));

const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
if (failed.length) {
  console.error('Failures:', failed.map((f) => f.name));
  process.exitCode = 1;
}
