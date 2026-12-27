import {
  Color3,
  Color4,
  DefaultRenderingPipeline,
  DirectionalLight,
  Engine,
  HemisphericLight,
  Scene,
  ShadowGenerator,
  Vector3,
} from '@babylonjs/core';

import { Input } from './core/input.js';
import { createTerrain } from './world/terrain.js';
import { createSky } from './world/sky.js';
import { createScenery } from './world/scenery.js';
import { PlayerController } from './entities/player.js';
import { ViewModel } from './entities/viewModel.js';
import { FirstPersonCameraRig } from './camera/firstPersonCamera.js';
import { SnowFx } from './fx/snowFx.js';
import { Sfx } from './fx/audio.js';
import { SnowInventory } from './gameplay/inventory.js';
import { SupplyField } from './gameplay/supplies.js';
import { SnowballSystem } from './gameplay/snowballs.js';
import { GameSession } from './gameplay/gameSession.js';
import { createMatchBots } from './gameplay/match.js';
import { SnowBot } from './entities/snowBot.js';
import { Hud } from './ui/hud.js';
import { Menu } from './ui/menu.js';
import { renderClassThumbnails } from './ui/classThumbnails.js';
import { projectPoint } from './ui/targetMarker.js';

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

const canvas = document.getElementById('game');
const menuEl = document.getElementById('menu');
const pauseEl = document.getElementById('pause');
const loadingEl = document.getElementById('loading');
const startBtn = document.getElementById('startBtn');
const resumeBtn = document.getElementById('resumeBtn');
const restartBtn = document.getElementById('restartBtn');
const errorBanner = document.getElementById('errorBanner');
const staleBanner = document.getElementById('staleBanner');
const reloadBtn = document.getElementById('reloadBtn');
const botIntroEl = document.getElementById('botIntro');
const rosterNoteEl = document.getElementById('rosterNote');

/** Номер сборки. Меняется вместе с public/version.json — по нему ловим кэш. */
const BUILD = 16;
const botMarkerEl = document.getElementById('botMarker');
const botMarkerDistEl = document.getElementById('botMarkerDist');

/** Любая ошибка на экране — молча падать нельзя. */
function showError(message) {
  if (!errorBanner) return;
  errorBanner.textContent = `Ошибка: ${message}`;
  errorBanner.classList.remove('hidden');
}
window.addEventListener('error', (event) => showError(event.message || 'неизвестная'));
window.addEventListener('unhandledrejection', (event) => showError(String(event.reason)));
reloadBtn?.addEventListener('click', () => window.location.reload());

/**
 * Страница могла открыться до сборки — тогда в ней просто нет бойцов.
 * Сравниваем свой номер сборки с version.json и предлагаем обновиться.
 */
async function checkVersion() {
  try {
    const response = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json();
    if (!data || !data.build || Number(data.build) === BUILD) return;
    if (!staleBanner || !staleBanner.classList.contains('hidden')) return;
    const text = document.getElementById('staleText');
    if (text) {
      text.textContent =
        `У тебя сборка ${BUILD}, на сервере ${data.build}. В новой бойцы бьют по зонам, а свои подсвечены синим. `
        + 'Страница обновится сама через несколько секунд.';
    }
    staleBanner.classList.remove('hidden');
    setTimeout(() => window.location.reload(), 9000);
  } catch {
    // без сети живём дальше: это не критично
  }
}
checkVersion();
setInterval(checkVersion, 6000);

const hud = new Hud();
const sfx = new Sfx();
const input = new Input(canvas);
const _fxPos = new Vector3();

// ---------------------------------------------------------------------------
// engine / scene
// ---------------------------------------------------------------------------

const engine = new Engine(
  canvas,
  true,
  { stencil: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' },
  false,
);

engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.25));
const scene = new Scene(engine);
scene.clearColor = new Color4(0.76, 0.85, 0.95, 1);
scene.ambientColor = new Color3(0.42, 0.48, 0.58);
scene.fogMode = Scene.FOGMODE_EXP2;
scene.fogDensity = 0.0047;
scene.fogColor = new Color3(0.79, 0.87, 0.97);
scene.skipPointerMovePicking = true;
// Рендер-группа 1 — руки перед глазами: чистый буфер глубины, без обрезки о снег.
scene.setRenderingAutoClearDepthStencil(1, true, true, false);

// ---------------------------------------------------------------------------
// lights
// ---------------------------------------------------------------------------

const sunDirection = new Vector3(-0.42, -0.85, 0.35).normalize();
const sunWorldDirection = sunDirection.scale(-1);

const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
hemi.intensity = 0.62;
hemi.diffuse = new Color3(0.73, 0.83, 1);
hemi.groundColor = new Color3(0.72, 0.81, 0.95);
hemi.specular = new Color3(0.18, 0.22, 0.3);

const sun = new DirectionalLight('sun', sunDirection, scene);
sun.position.set(90, 180, -70);
sun.intensity = 1.62;
sun.diffuse = new Color3(1, 0.96, 0.88);
sun.specular = new Color3(1, 0.94, 0.82);
sun.autoUpdateExtends = false;
sun.orthoLeft = -78;
sun.orthoRight = 78;
sun.orthoTop = 78;
sun.orthoBottom = -78;
sun.shadowMinZ = 1;
sun.shadowMaxZ = 520;

const shadowGenerator = new ShadowGenerator(1024, sun);
shadowGenerator.usePercentageCloserFiltering = true;
shadowGenerator.filteringQuality = ShadowGenerator.QUALITY_HIGH;
shadowGenerator.bias = 0.0012;
shadowGenerator.normalBias = 0.025;
shadowGenerator.darkness = 0.45;

// ---------------------------------------------------------------------------
// world
// ---------------------------------------------------------------------------

const sky = createSky(scene, sunWorldDirection);
createTerrain(scene);
const scenery = createScenery(scene, shadowGenerator);
const supplies = new SupplyField(scene, { circles: scenery.circles, boxes: scenery.boxes });
// Целые глыбы льда — тоже препятствия для игрока.
const world = { circles: [...scenery.circles, ...supplies.playerColliders], boxes: scenery.boxes };
for (const slab of supplies.slabs) if (slab.mesh) shadowGenerator.addShadowCaster(slab.mesh);
for (const pebble of supplies.pebbles) if (pebble.mesh) shadowGenerator.addShadowCaster(pebble.mesh);

const fx = new SnowFx(scene);

const player = new PlayerController();
player.spawn(0, 0);

const cameraRig = new FirstPersonCameraRig(scene);
cameraRig.yaw = 0;
cameraRig.pitch = -0.05;

const viewModel = new ViewModel(scene, cameraRig.camera);

player.onStep = (position, side) => {
  fx.footprint(position, cameraRig.yaw, side);
  sfx.step();
  if (player.speed > 8.4) {
    _fxPos.copyFrom(position);
    _fxPos.y += 0.12;
    fx.burst(_fxPos, 3, false);
  }
};

const pipeline = new DefaultRenderingPipeline('defaultPipeline', false, scene, [cameraRig.camera]);
pipeline.fxaaEnabled = true;
pipeline.bloomEnabled = true;
pipeline.bloomThreshold = 0.95;
pipeline.bloomWeight = 0.12;
pipeline.bloomKernel = 32;
pipeline.bloomScale = 0.5;
pipeline.imageProcessing.contrast = 1.06;
pipeline.imageProcessing.exposure = 1.02;

const snowballs = new SnowballSystem(scene, fx, sfx, { world });
const inventory = new SnowInventory();

// Матч 10 на 10: девять своих бойцов и десять вражеских.
// Если кто-то не соберётся — игра останется, а причина будет на экране.
const bots = [];
try {
  bots.push(...createMatchBots(scene, {
    supplies,
    world,
    snowballs,
    fx,
    sfx,
    shadow: shadowGenerator,
  }));
} catch (error) {
  console.error('Бойцы не создались', error);
  showError(`бойцы не создались: ${error.message}`);
}

// Что реально стоит на карте — видно ещё в меню, до старта.
function updateRosterNote() {
  const allies = bots.filter((b) => b.team === 'ally').length;
  const enemies = bots.filter((b) => b.team === 'enemy').length;
  console.info(`на карте: ${allies} своих + ты, ${enemies} врагов`);
  if (!rosterNoteEl) return;
  if (bots.length) {
    rosterNoteEl.textContent = `на карте: ${allies} своих + ты против ${enemies} врагов`;
    rosterNoteEl.classList.remove('bad');
  } else {
    rosterNoteEl.textContent = 'бойцы не создались — смотри красную плашку внизу';
    rosterNoteEl.classList.add('bad');
  }
}
updateRosterNote();

const session = new GameSession({
  input,
  player,
  cameraRig,
  viewModel,
  snowballs,
  inventory,
  supplies,
  fx,
  sfx,
  hud,
  world,
  mounds: scenery.mounds,
  bots,
});

// ---------------------------------------------------------------------------
// меню: свой боец в центре, скины и классы слева, старт снизу
// ---------------------------------------------------------------------------

/** Превью бойца в меню: тот же снежный человечек, что и в бою. */
let preview = null;

function buildPreview(selection) {
  preview?.dispose?.();
  preview = new SnowBot(scene, {
    supplies,
    world,
    snowballs,
    fx,
    sfx,
    team: 'ally',
    name: 'Ты',
    seed: 11,
    spawn: { x: 0, z: 3.8 },
    classId: selection.classId,
    skin: selection.skinId,
  });
  preview.summon(new Vector3(0, 0, 0), 0, 3.8);
  preview.greet(999);
  // Маячок над головой в меню ни к чему: он для боя.
  preview.beacon?.setEnabled(false);
}

const menu = new Menu({
  onStart: (selection) => {
    menuApply(selection);
    beginGame();
  },
  onChange: (selection) => menuApply(selection),
});

/** Выбор из меню сразу виден: скин на рукавах, класс — в руках и в HUD. */
function menuApply(selection) {
  session.setClass(selection.classId);
  session.setSkin(selection.skinId);
  session.inventory.setCapacity(session.classDef.maxSnow);
  buildPreview(selection);
  preview?.root?.setEnabled(!session.active);
}

// Миниатюры классов: пять кадров маленькой камерой. Тяжёлое — откладываем,
// чтобы меню показалось сразу, а картинки догрузились следом.
function loadClassThumbnails() {
  try {
    const art = renderClassThumbnails();
    if (art && Object.keys(art).length) menu.setThumbnails(art);
  } catch (error) {
    console.warn('миниатюры классов не получились:', error?.message || error);
  }
}

if (!session.active) {
  buildPreview(menu.selection);
  session.setClass(menu.selection.classId);
  session.setSkin(menu.selection.skinId);
  // В меню смотрим на своего бойца, а не на свои же рукавицы.
  viewModel.root?.setEnabled(false);
}

// ---------------------------------------------------------------------------
// flow
// ---------------------------------------------------------------------------

/** Большая надпись в центре: кто на карте и где искать врагов. */
function showBotIntro() {
  if (!botIntroEl) return;
  if (!bots.length) {
    botIntroEl.innerHTML = '<b>БОЙЦЫ НЕ СОЗДАЛИСЬ</b>'
      + '<span>смотри красную плашку внизу экрана</span>';
    botIntroEl.classList.add('bad');
  } else {
    const state = session.teamState();
    botIntroEl.innerHTML = '<b>9 СВОИХ + ТЫ ПРОТИВ 10 ВРАГОВ</b>'
      + `<span>свои ${state.ally.alive}/${state.ally.total} · враги ${state.enemy.alive}/${state.enemy.total}`
      + ' · синие шарфы — наши, красные — чужие</span>'
      + '<em>B — подтянуть ближайшего врага к себе</em>';
    botIntroEl.classList.remove('bad');
  }
  botIntroEl.classList.remove('hidden');
  clearTimeout(showBotIntro._timer);
  showBotIntro._timer = setTimeout(() => botIntroEl.classList.add('hidden'), 7000);
}

function beginGame() {
  sfx.init();
  menu.hide();
  preview?.root?.setEnabled(false);
  viewModel.root?.setEnabled(true);
  pauseEl.classList.add('hidden');
  session.begin();
  input.requestLock();
  showBotIntro();
  hud.toast('F — снег · ЛКМ — лепить и бросать · впереди десять врагов', 4200);
}

function pauseGame() {
  if (!session.active) return;
  session.pause();
  pauseEl.classList.remove('hidden');
}

function resumeGame() {
  pauseEl.classList.add('hidden');
  session.resume();
  input.requestLock();
}

input.onLockLost = pauseGame;
input.onPauseRequest = pauseGame;
input.onFallback = () => hud.showLockHint(true);

resumeBtn.addEventListener('click', resumeGame);
restartBtn.addEventListener('click', () => {
  session.reset();
  resumeGame();
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM' && session.active) {
    sfx.toggle();
    hud.toast(sfx.enabled ? 'Звук включён' : 'Звук выключен', 1200);
  }
});

window.addEventListener('resize', () => engine.resize());
window.addEventListener('contextmenu', (e) => e.preventDefault());
engine.onContextLostObservable.add(() =>
  hud.toast('Контекст WebGL потерян — обнови страницу', 6000),
);

// ---------------------------------------------------------------------------
// frame
// ---------------------------------------------------------------------------

const _markerPoint = new Vector3();
let menuTime = 0;

/** Маркер над врагом: видно, где он, даже если он далеко или за сугробом. */
function updateBotMarker() {
  if (!botMarkerEl) return;
  const target = session.nearestEnemy;
  const show = Boolean(target && target.alive && session.active);
  if (!show) {
    botMarkerEl.classList.add('hidden');
    return;
  }
  _markerPoint.copyFrom(target.position);
  _markerPoint.y += 2.7;
  const width = engine.getRenderWidth();
  const height = engine.getRenderHeight();
  const p = projectPoint(_markerPoint, cameraRig.camera, width, height);
  if (!p.onScreen) {
    botMarkerEl.classList.add('hidden');
    return;
  }
  botMarkerEl.classList.remove('hidden');
  botMarkerEl.style.left = `${Math.round(p.x)}px`;
  botMarkerEl.style.top = `${Math.round(p.y)}px`;
  const dx = target.position.x - player.position.x;
  const dz = target.position.z - player.position.z;
  const label = `${Math.round(Math.hypot(dx, dz))} м`;
  if (botMarkerDistEl && botMarkerDistEl.textContent !== label) {
    botMarkerDistEl.textContent = label;
  }
}

function updateSunAnchor() {
  sun.position.set(
    player.position.x - sunDirection.x * 210,
    player.position.y - sunDirection.y * 210,
    player.position.z - sunDirection.z * 210,
  );
}

engine.runRenderLoop(() => {
  const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);

  if (session.active) {
    session.update(dt);
    updateSunAnchor();
    if (player.landedThisFrame) {
      sfx.land();
      _fxPos.copyFrom(player.position);
      _fxPos.y += 0.1;
      fx.burst(_fxPos, 7, false);
    }
    fx.handSprayUpdate(player.position, player.speed > 7.6);
  } else {
    // На стартовом экране камера чуть покачивается вокруг своего бойца; на паузе стоит.
    const onStartScreen = !menuEl.classList.contains('hidden');
    if (onStartScreen) {
      menuTime += dt;
      cameraRig.yaw = Math.sin(menuTime * 0.35) * 0.12;
      cameraRig.pitch = -0.02;
      preview?.poseOnly(dt);
    }
    cameraRig.updateLook(dt, null);
    cameraRig.updateTransform(dt, player);
    fx.handSprayUpdate(player.position, false);
    viewModel.sync({ mode: 'idle', charge: 0, load: 0, kind: 'plain', item: null });
    viewModel.update(dt);
    supplies.update(dt, null, false, false);
  }

  fx.update(dt);
  try {
    updateBotMarker();
  } catch {
    // маркер — украшение, из-за него рендер падать не должен
    botMarkerEl?.classList.add('hidden');
  }
  sky.update(dt, cameraRig.camera.position);
  hud.showLockHint(input.fallback && !input.locked && session.active);
  scene.render();
  input.endFrame();
});

scene.executeWhenReady(() => {
  loadingEl.classList.add('hidden');
  setTimeout(loadClassThumbnails, 120);
});
setTimeout(() => loadingEl.classList.add('hidden'), 6000);
