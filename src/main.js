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
import { Player } from './entities/player.js';
import { ThirdPersonCamera } from './camera/thirdPersonCamera.js';
import { SnowFx } from './fx/snowFx.js';
import { Sfx } from './fx/audio.js';
import { SnowmanField, TARGET_CLEARINGS } from './gameplay/targets.js';
import { SnowballSystem } from './gameplay/snowballs.js';
import { GameSession } from './gameplay/gameSession.js';
import { Hud } from './ui/hud.js';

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

const _fxPos = new Vector3();

const hud = new Hud();
const sfx = new Sfx();
const input = new Input(canvas);

// ---------------------------------------------------------------------------
// engine / scene
// ---------------------------------------------------------------------------

const engine = new Engine(
  canvas,
  true,
  {
    stencil: true,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  },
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

const shadowGenerator = new ShadowGenerator(2048, sun);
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
const scenery = createScenery(scene, shadowGenerator, { clearings: TARGET_CLEARINGS });
const fx = new SnowFx(scene);

const player = new Player(scene, shadowGenerator);
player.spawn(0, 0);
player.onStep = (position, side) => {
  fx.footprint(position, player.facing, side);
  sfx.step();
  if (player.speed > 8.4) {
    _fxPos.copyFrom(position);
    _fxPos.y += 0.12;
    fx.burst(_fxPos, 3, false);
  }
};

const cameraRig = new ThirdPersonCamera(scene);
cameraRig.yaw = 0;
cameraRig.pitch = -0.08;

const pipeline = new DefaultRenderingPipeline('defaultPipeline', false, scene, [cameraRig.camera]);
pipeline.fxaaEnabled = true;
pipeline.bloomEnabled = true;
pipeline.bloomThreshold = 0.95;
pipeline.bloomWeight = 0.12;
pipeline.bloomKernel = 32;
pipeline.bloomScale = 0.5;
pipeline.imageProcessing.contrast = 1.06;
pipeline.imageProcessing.exposure = 1.02;

const targets = new SnowmanField(scene, shadowGenerator, fx, sfx, () => {});
const snowballs = new SnowballSystem(
  scene,
  fx,
  sfx,
  { circles: scenery.circles, boxes: scenery.boxes },
  targets,
  () => {},
);

const session = new GameSession({
  input,
  player,
  cameraRig,
  snowballs,
  targets,
  fx,
  sfx,
  hud,
  scenery,
  world: { circles: scenery.circles, boxes: scenery.boxes },
});

// ---------------------------------------------------------------------------
// flow
// ---------------------------------------------------------------------------

function beginGame() {
  sfx.init();
  menuEl.classList.add('hidden');
  pauseEl.classList.add('hidden');
  session.begin();
  input.requestLock();
  if (session.state.throws === 0) {
    hud.toast('ЛКМ — лепи снежок, отпусти — бросок', 2800);
  }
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

startBtn.addEventListener('click', beginGame);
resumeBtn.addEventListener('click', resumeGame);
restartBtn.addEventListener('click', () => {
  session.reset();
  resumeGame();
});

window.addEventListener('keydown', (e) => {
  if (e.code !== 'Escape') return;
  if (!session.active && !pauseEl.classList.contains('hidden') && input.fallback) {
    resumeGame();
  }
});

window.addEventListener('resize', () => engine.resize());
window.addEventListener('contextmenu', (e) => e.preventDefault());
engine.onContextLostObservable.add(() => hud.toast('Контекст WebGL потерян — обнови страницу', 6000));

// ---------------------------------------------------------------------------
// frame
// ---------------------------------------------------------------------------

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
  } else {
    // Start screen gets a slow cinematic orbit; pause keeps the camera still.
    const onStartScreen = !menuEl.classList.contains('hidden');
    if (onStartScreen) {
      cameraRig.yaw += dt * 0.055;
      cameraRig.pitch = -0.08;
    }
    cameraRig.update(dt, player.position, input, false);
    targets.update(dt);
    fx.update(dt);
    fx.handSprayUpdate(player.position, false, 0);
  }

  sky.update(dt, cameraRig.camera.position);
  hud.showLockHint(input.fallback && !input.locked && session.active);
  hud.update(dt);
  scene.render();
  input.endFrame();
});

scene.executeWhenReady(() => loadingEl.classList.add('hidden'));
setTimeout(() => loadingEl.classList.add('hidden'), 6000);
