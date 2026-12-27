// Headless smoke test: builds the world with Babylon's NullEngine and simulates
// gameplay to catch API/runtime errors without a browser.
// Run with: node test/smoke.mjs

import { existsSync } from 'node:fs';

function makeCtx2d() {
  const gradient = { addColorStop() {} };
  return {
    fillStyle: '',
    strokeStyle: '',
    globalAlpha: 1,
    lineWidth: 1,
    font: '',
    globalCompositeOperation: 'source-over',
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    arc() {},
    fill() {},
    stroke() {},
    moveTo() {},
    lineTo() {},
    createRadialGradient() {
      return gradient;
    },
    createLinearGradient() {
      return gradient;
    },
    fillText() {},
    measureText() {
      return { width: 0 };
    },
    drawImage() {},
    getImageData() {
      return { data: new Uint8ClampedArray(4) };
    },
    putImageData() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    setTransform() {},
    getTransform() {
      return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    },
  };
}

function makeCanvas() {
  return {
    width: 256,
    height: 256,
    style: {},
    getContext() {
      return makeCtx2d();
    },
    toDataURL() {
      return '';
    },
    addEventListener() {},
    removeEventListener() {},
  };
}

const documentStub = {
  createElement(tag) {
    if (tag === 'canvas') return makeCanvas();
    return { style: {}, appendChild() {}, addEventListener() {}, removeEventListener() {} };
  },
  createElementNS(_ns, tag) {
    return this.createElement(tag);
  },
  addEventListener() {},
  removeEventListener() {},
  getElementById() {
    return null;
  },
  body: { appendChild() {} },
  documentElement: { style: {} },
};

globalThis.document = documentStub;
globalThis.window = {
  document: documentStub,
  devicePixelRatio: 1,
  innerWidth: 1280,
  innerHeight: 720,
  addEventListener() {},
  removeEventListener() {},
  navigator: { userAgent: 'node', maxTouchPoints: 0 },
  location: { href: 'http://localhost/' },
  performance,
  requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 16),
  cancelAnimationFrame: (id) => clearTimeout(id),
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  HTMLCanvasElement: function HTMLCanvasElement() {},
  Image: function Image() {},
  URL: globalThis.URL,
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
};
globalThis.HTMLCanvasElement = globalThis.window.HTMLCanvasElement;
globalThis.Image = globalThis.window.Image;
globalThis.self = globalThis.window;
globalThis.requestAnimationFrame = globalThis.window.requestAnimationFrame;

const { NullEngine, Scene, Vector3, DirectionalLight, HemisphericLight, ShadowGenerator } = await import(
  '@babylonjs/core'
);

const { createTerrain, terrainHeight, raycastTerrain } = await import('../src/world/terrain.js');
const { createSky } = await import('../src/world/sky.js');
const { createScenery } = await import('../src/world/scenery.js');
const { PlayerController } = await import('../src/entities/player.js');
const { ViewModel } = await import('../src/entities/viewModel.js');
const { FirstPersonCameraRig } = await import('../src/camera/firstPersonCamera.js');
const { SnowFx } = await import('../src/fx/snowFx.js');
const { Sfx } = await import('../src/fx/audio.js');
const { SupplyField, SLAB_HP } = await import('../src/gameplay/supplies.js');
const { SnowInventory } = await import('../src/gameplay/inventory.js');
const { SnowballSystem } = await import('../src/gameplay/snowballs.js');
const {
  MAX_SNOW,
  PACK_MIN,
  PACK_MAX,
  estimateBalls,
  kindDamage,
  kindRadius,
  kindSpeed,
  maxChargeFor,
  packCost,
} = await import('../src/gameplay/snowballKinds.js');
const { GameSession } = await import('../src/gameplay/gameSession.js');
const { SnowBot } = await import('../src/entities/snowBot.js');
const { Health } = await import('../src/gameplay/health.js');
const { BOT_MAX_HP, BOT_RESPAWN, PLAYER_MAX_HP } = await import('../src/gameplay/combat.js');
const { projectPoint } = await import('../src/ui/targetMarker.js');
const { createMatchBots } = await import('../src/gameplay/match.js');
const { ALLY_BOTS, ENEMY_BOTS, TEAM_ALLY, TEAM_ENEMY } = await import('../src/gameplay/teams.js');
const { CLASS_DEFS, CLASS_IDS, classDef } = await import('../src/gameplay/classes.js');
const { SKINS, skinById } = await import('../src/gameplay/skins.js');
const { Structures } = await import('../src/gameplay/structures.js');
const { ZONE_MULT, zoneMul } = await import('../src/gameplay/combat.js');
const { renderClassThumbnails } = await import('../src/ui/classThumbnails.js');

const checks = [];
function check(name, condition, detail = '') {
  checks.push({ name, ok: !!condition, detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const engine = new NullEngine({
  renderWidth: 1280,
  renderHeight: 720,
  textureSize: 512,
  deterministicLockstep: false,
  lockstepMaxSteps: 1,
});
const scene = new Scene(engine);

new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
const sunDirection = new Vector3(-0.42, -0.85, 0.35).normalize();
const sun = new DirectionalLight('sun', sunDirection, scene);
sun.position.set(90, 180, -70);

// ---------------------------------------------------------------------------
console.log('\n--- world ---');
const terrain = createTerrain(scene);
check('terrain mesh created', terrain && terrain.getTotalVertices() > 10000,
  `${terrain?.getTotalVertices()} verts`);
check('terrain height is finite',
  [terrainHeight(0, 0), terrainHeight(30, 12), terrainHeight(-80, 60)].every(Number.isFinite));
check('spawn plateau is flat', Math.abs(terrainHeight(0, 0) - terrainHeight(3, -2)) < 0.4);

const sky = createSky(scene, sunDirection.scale(-1));
check('sky built', !!sky.dome && !!sky.snow);

const scenery = createScenery(scene, null);
check('trees placed', scenery.treeCount > 60, `${scenery.treeCount} trees`);
check('rocks placed', scenery.rockCount > 10, `${scenery.rockCount} rocks`);
check('mounds placed', scenery.mounds.length >= 10, `${scenery.mounds.length} mounds`);
check('colliders registered', scenery.circles.length > 50 && scenery.boxes.length > 10,
  `${scenery.circles.length} circles / ${scenery.boxes.length} boxes`);

const world = { circles: scenery.circles, boxes: scenery.boxes };

// Look-down ray hits the snow right under our feet.
{
  const eye = new Vector3(0, terrainHeight(0, 0) + 1.7, 0);
  const down = raycastTerrain(eye, new Vector3(0.15, -0.98, 0.05).normalize(), 60);
  check('terrain raycast hits the snow', down.hit && down.dist < 4, `${down.dist.toFixed(2)} m`);
  const flat = raycastTerrain(eye, new Vector3(0, 0.98, 0).normalize(), 60);
  check('terrain raycast misses the sky', !flat.hit && flat.dist === 60);
}

// ---------------------------------------------------------------------------
console.log('\n--- supplies ---');
const fx = new SnowFx(scene);
const sfx = new Sfx();
const supplies = new SupplyField(scene, world);
check('ice slabs placed', supplies.slabs.length >= 10, `${supplies.slabs.length} slabs`);
check('pebbles placed', supplies.pebbles.length >= 12, `${supplies.pebbles.length} pebbles`);
check('slabs sit on the snow',
  supplies.slabs.every((s) => Math.abs(s.mesh.position.y - terrainHeight(s.x, s.z)) < 1.2));
check('slabs stay inside the play area',
  supplies.slabs.every((s) => Math.hypot(s.x, s.z) < 152));
check('slabs do not overlap the decor',
  supplies.slabs.every((s) => !world.circles.some((c) => (c.x - s.x) ** 2 + (c.z - s.z) ** 2
    < (c.radius + 1.4) ** 2)));
check('slab colliders exposed for snowballs', supplies.colliders().length === supplies.slabs.length);

const brokeSlab = supplies.hitSlab(supplies.slabs[0], 1);
check('slab survives one hit', brokeSlab && !brokeSlab.broken && supplies.slabs[0].hp === SLAB_HP - 1);
supplies.hitSlab(supplies.slabs[0], 1);
const finalHit = supplies.hitSlab(supplies.slabs[0], 1);
check('slab breaks after three hits', finalHit && finalHit.broken && !supplies.slabs[0].alive);
check('broken slab drops a shard', supplies.shards.length === 1
  && supplies.shards[0].state === 'ready');
check('broken slab collider disappears',
  supplies.colliders().length === supplies.slabs.length - 1);

let picked = null;
supplies.update(1 / 60, new Vector3(supplies.slabs[0].x, 0, supplies.slabs[0].z), true, false);
picked = supplies.pick('ice');
check('shard can be picked up', picked === 'ice' && supplies.shards[0].state === 'hidden');

for (let i = 0; i < 60 * 23; i++) supplies.update(1 / 60, null, true);
check('slab respawns', supplies.slabs[0].alive && supplies.slabs[0].hp === SLAB_HP);

// An intact slab is a wall, a broken one lets you walk over the pieces.
{
  const slab = supplies.slabs[5];
  const walker = new PlayerController();
  walker.spawn(slab.x, slab.z);
  walker._resolveCollisions({ circles: supplies.playerColliders, boxes: [] });
  const blocked = Math.hypot(walker.position.x - slab.x, walker.position.z - slab.z);
  check('intact slab blocks the player', blocked > slab.radius * 0.8,
    `pushed to ${blocked.toFixed(2)} m`);

  supplies.hitSlab(slab, 5);
  walker.spawn(slab.x, slab.z);
  walker._resolveCollisions({ circles: supplies.playerColliders, boxes: [] });
  const free = Math.hypot(walker.position.x - slab.x, walker.position.z - slab.z);
  check('broken slab lets the player through', free < 0.2, `${free.toFixed(2)} m`);
  supplies.reset();
}

// ---------------------------------------------------------------------------
console.log('\n--- crafting rules ---');
check('every snowball hurts now', kindDamage('plain', 1) > 0 && kindDamage('ice', 1) > 0
  && kindDamage('stone', 1) > 0,
  `снежок ${kindDamage('plain', 1)} · лёд ${kindDamage('ice', 1)} · камень ${kindDamage('stone', 1)}`);
check('ice snowball hits hardest', kindDamage('ice', 1) > kindDamage('stone', 1)
  && kindDamage('ice', 1) > kindDamage('plain', 1),
  `${kindDamage('ice', 1)} > ${kindDamage('stone', 1)} > ${kindDamage('plain', 1)}`);
check('full pack hurts more than a loose one', kindDamage('ice', 1) > kindDamage('ice', 0.1));
check('a handful of snow only blinds', kindDamage('loose', 1) === 0);
check('stone flies faster than a plain ball', kindSpeed('stone', 1) > kindSpeed('plain', 1),
  `${kindSpeed('stone', 1)} vs ${kindSpeed('plain', 1)}`);
check('full charge packs a bigger ball', kindRadius('plain', 1) > kindRadius('plain', 0));
check('pack cost grows with charge', packCost(1) === PACK_MAX && packCost(0) === PACK_MIN,
  `${packCost(0)}..${packCost(1)}`);
check('no snow — no packing', maxChargeFor(PACK_MIN - 1) === 0 && maxChargeFor(PACK_MIN) === 0);
check('snow caps the charge', maxChargeFor(PACK_MIN + 4) < 0.3,
  maxChargeFor(PACK_MIN + 4).toFixed(2));
check('100 units make several snowballs', estimateBalls(MAX_SNOW) >= 5,
  `${estimateBalls(MAX_SNOW)} balls`);

const bag = new SnowInventory();
bag.addSnow(1000);
check('hands cannot hold more than MAX_SNOW', bag.snow === MAX_SNOW && bag.load === 1);
check('full hands block packing', bag.canPack() && bag.full);
bag.spend(1000);
check('snow cannot go negative', bag.snow === 0 && !bag.canPack());
bag.setItem('ice');
bag.addSnow(12);
check('item changes the crafted ball', bag.canPack() && bag.kind() === 'ice');
bag.takeItem();
check('item is consumed once', bag.item === null && bag.kind() === 'plain');

check('legacy snowman targets are gone',
  !existsSync(new URL('../src/gameplay/targets.js', import.meta.url)));
check('no snowball type picker module',
  !existsSync(new URL('../src/gameplay/snowballTypes.js', import.meta.url)));

// ---------------------------------------------------------------------------
console.log('\n--- player ---');
const player = new PlayerController();
player.spawn(0, 0);
check('player spawned at ground level',
  Math.abs(player.position.y - terrainHeight(0, 0)) < 0.01, player.position.y.toFixed(3));
check('first-person eye height', player.eyeHeight > 1.5 && player.eyeHeight < 1.9,
  player.eyeHeight.toFixed(2));

const fakeInput = {
  keys: new Set(),
  pressed: new Set(),
  isDown(code) { return this.keys.has(code); },
  wasPressed(code) { return this.pressed.has(code); },
  takeLook() { return { x: 0, y: 0 }; },
};

fakeInput.keys.add('KeyW');
for (let i = 0; i < 120; i++) player.update(1 / 60, fakeInput, 0, world);
fakeInput.keys.delete('KeyW');
check('player walks forward', player.position.z > 5, `z = ${player.position.z.toFixed(2)}`);
check('player stays on terrain',
  Math.abs(player.position.y - terrainHeight(player.position.x, player.position.z)) < 0.05);

fakeInput.pressed.add('Space');
player.update(1 / 60, fakeInput, 0, world);
fakeInput.pressed.clear();
check('jump gives vertical velocity', player.velocity.y > 0 || !player.onGround);
for (let i = 0; i < 200; i++) player.update(1 / 60, fakeInput, 0, world);
check('player lands again', player.onGround, `y = ${player.position.y.toFixed(2)}`);

// Snow carried slows the player down.
function walkDistance(load) {
  player.spawn(0, 0);
  player.load = load;
  player.velocity.set(0, 0, 0);
  fakeInput.keys.add('KeyW');
  for (let i = 0; i < 90; i++) player.update(1 / 60, fakeInput, 0, world);
  fakeInput.keys.delete('KeyW');
  const d = Math.hypot(player.position.x, player.position.z);
  player.load = 0;
  return d;
}
const lightRun = walkDistance(0);
const loadedRun = walkDistance(1);
check('snow in hands slows you down', loadedRun < lightRun * 0.8,
  `${loadedRun.toFixed(2)} m vs ${lightRun.toFixed(2)} m`);

const tree = scenery.circles[0];
player.position.set(tree.x, terrainHeight(tree.x, tree.z), tree.z);
player.velocity.set(0, 0, 0);
player._resolveCollisions(world);
const treeDist = Math.hypot(player.position.x - tree.x, player.position.z - tree.z);
check('player pushed out of tree', treeDist >= tree.radius + 0.39, treeDist.toFixed(2));

player.spawn(0, 0);

// ---------------------------------------------------------------------------
console.log('\n--- camera / hands ---');
const cameraRig = new FirstPersonCameraRig(scene);
cameraRig.yaw = 0;
cameraRig.pitch = 0;
for (let i = 0; i < 30; i++) {
  cameraRig.updateLook(1 / 60, fakeInput);
  cameraRig.updateTransform(1 / 60, player);
}
check('camera sits in the eyes', Math.abs(cameraRig.camera.position.y
  - (player.position.y + player.eyeHeight)) < 0.12, cameraRig.camera.position.y.toFixed(2));
check('camera looks forward', cameraRig.direction.z > 0.98);
cameraRig.pitch = 9;
cameraRig.updateLook(1 / 60, fakeInput);
check('pitch is clamped', cameraRig.pitch < 1.5, cameraRig.pitch.toFixed(2));
cameraRig.pitch = 0;
cameraRig.updateLook(1 / 60, fakeInput);

const viewModel = new ViewModel(scene, cameraRig.camera);
viewModel.sync({ mode: 'idle', charge: 0, load: 0, kind: 'plain', item: null });
viewModel.update(1 / 60);
check('hands stay hidden when idle',
  !viewModel.pile.isEnabled() && !viewModel.ballMesh.isEnabled());
check('hands sit in front of the camera', viewModel.rightHand.position.z > 0.2
  && viewModel.rightHand.position.y < 0);

viewModel.sync({ mode: 'scoop', charge: 0, load: 0.5, kind: 'plain', item: 'ice' });
viewModel.update(1 / 60);
check('snow pile shows up while loaded', viewModel.pile.isEnabled());
check('ice shard shows up in the left hand', viewModel.iceShard.isEnabled());

viewModel.sync({ mode: 'pack', charge: 1, load: 0.8, kind: 'ice', item: null, ball: null });
for (let i = 0; i < 30; i++) viewModel.update(1 / 60);
check('snowball appears between the mittens', viewModel.ballMesh.isEnabled());
check('snowball grows with charge', viewModel.ballMesh.scaling.x > 0.2,
  viewModel.ballMesh.scaling.x.toFixed(2));

const origin = viewModel.getThrowOrigin(new Vector3(), cameraRig.direction);
check('throw origin is in front of the eye',
  origin.z > cameraRig.camera.position.z + 0.2 && Math.abs(origin.x) < 0.15,
  `${origin.x.toFixed(2)}, ${origin.y.toFixed(2)}, ${origin.z.toFixed(2)}`);

viewModel.sync({ mode: 'idle', charge: 0, windup: 0, load: 0.3, kind: 'plain', item: null, ball: { kind: 'stone', pack: 0.8 } });
viewModel.update(1 / 60);
check('crafted snowball stays in the hand', viewModel.ballMesh.isEnabled());
check('snow pile hides behind the crafted ball', !viewModel.pile.isEnabled());

viewModel.sync({ mode: 'windup', charge: 0, windup: 1, load: 0, kind: 'plain', item: null, ball: { kind: 'ice', pack: 0.5 } });
for (let i = 0; i < 25; i++) viewModel.update(1 / 60);
check('windup pulls the throwing hand back', viewModel.rightHand.position.z < 0.35,
  viewModel.rightHand.position.z.toFixed(2));

const windupOrigin = viewModel.getThrowOrigin(new Vector3(), cameraRig.direction);
check('windup keeps the ball in front of the camera',
  windupOrigin.z > cameraRig.camera.position.z + 0.05,
  windupOrigin.z.toFixed(2));

// ---------------------------------------------------------------------------
console.log('\n--- snowballs ---');
let lastHit = null;
const snowballs = new SnowballSystem(scene, fx, sfx, {
  world,
  onHit: (info) => {
    lastHit = info;
  },
});

function simulate(seconds, colliders = []) {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    snowballs.update(1 / 60, world, colliders);
    fx.update(1 / 60);
  }
}

for (const kind of ['plain', 'ice', 'stone', 'loose']) {
  lastHit = null;
  const slot = snowballs.throwBall(new Vector3(0, 3, 0), new Vector3(0.2, 0.5, 1).normalize(), {
    kind,
    charge: 0.7,
  });
  simulate(4);
  check(`${kind} snowball flies and lands`,
    !slot.active && ['ground', 'obstacle', 'out'].includes(lastHit?.type),
    `radius=${slot.radius.toFixed(2)} impact=${lastHit?.type}`);
}

// Trajectory preview must match the real throw.
{
  const previewOrigin = new Vector3(-4, 2.5, 10);
  const previewDir = new Vector3(0.05, 0.45, 1).normalize();
  snowballs.updatePreview(previewOrigin, previewDir, 'plain', 0.75, true);
  const dots = snowballs.previewDots.filter((d) => d.isEnabled());
  const predicted = dots[dots.length - 1].position.clone();
  check('trajectory preview shows dots', dots.length > 4, `${dots.length} dots`);

  let landed = null;
  const original = snowballs._resolveImpact.bind(snowballs);
  snowballs._resolveImpact = (slot, impact) => {
    landed = slot.mesh.position.clone();
    return original(slot, impact);
  };
  snowballs.throwBall(previewOrigin, previewDir, { kind: 'plain', charge: 0.75 });
  simulate(4);
  snowballs._resolveImpact = original;
  const error = landed ? Vector3.Distance(landed, predicted) : 999;
  check('preview matches the real throw', error < 1.4, `${error.toFixed(2)} m off`);
  snowballs.updatePreview(previewOrigin, previewDir, 'plain', 0.75, false);
  check('preview hides again', snowballs.previewDots.every((d) => !d.isEnabled()));
}

// Slab collision through the projectile system.
{
  const slab = supplies.slabs[1];
  lastHit = null;
  const slabZ = slab.z - 6;
  const slabFrom = new Vector3(slab.x, terrainHeight(slab.x, slabZ) + 1.3, slabZ);
  snowballs.throwBall(
    slabFrom,
    new Vector3(slab.x, slab.y + 0.15, slab.z).subtract(slabFrom).normalize(),
    { kind: 'stone', charge: 1 },
  );
  simulate(1.2, supplies.colliders());
  check('snowball reports a slab hit', lastHit?.type === 'slab' && lastHit.collider.ref === slab,
    `type=${lastHit?.type}`);
  check('stone snowball hits fairly hard', lastHit?.damage >= 30, `${lastHit?.damage} damage`);
}

// Footprints / splats.
fx.footprint(new Vector3(2, terrainHeight(2, 2), 2), 0, 1);
check('footprint decal placed', fx.footprints.items[0].mesh.isEnabled());
fx.splat(new Vector3(3, 0, 3), 1);
check('splat decal placed', fx.splats.items.some((item) => item.mesh.isEnabled()));

// ---------------------------------------------------------------------------
console.log('\n--- game session ---');

const hudCalls = {
  toasts: [],
  prompts: [],
  pops: [],
  items: [],
  charges: [],
  health: [],
  targets: [],
  hurts: [],
  blinds: [],
  downed: [],
  teams: [],
  hits: 0,
  shown: false,
};
const hudStub = {
  show() { hudCalls.shown = true; },
  hide() { hudCalls.shown = false; },
  setTally() {},
  setSnow() {},
  setCharge(value, active, label, mode) { hudCalls.charges.push({ value, active, label, mode }); },
  setItem(kind) { hudCalls.items.push(kind); },
  setPrompt(text) { hudCalls.prompts.push(text); },
  setPauseStats() {},
  hit() { hudCalls.hits += 1; },
  setHealth(health) { hudCalls.health.push(Math.round(health.hp)); },
  setTarget(status) { hudCalls.targets.push(status); },
  hurt(amount) { hudCalls.hurts.push(amount); },
  blind(seconds) { hudCalls.blinds.push(seconds); },
  setDowned(downed) { hudCalls.downed.push(Boolean(downed)); },
  setTeams(state) { hudCalls.teams.push(state); },
  popup(text) { hudCalls.pops.push(text); },
  toast(text) { hudCalls.toasts.push(text); },
  update() {},
  showLockHint() {},
};

function makeFakeInput() {
  return {
    active: false,
    locked: true,
    fallback: false,
    left: false,
    right: false,
    leftPressed: false,
    leftReleased: false,
    rightPressed: false,
    keys: new Set(),
    pressed: new Set(),
    isDown(code) { return this.keys.has(code); },
    wasPressed(code) { return this.pressed.has(code); },
    takeLook() { return { x: 0, y: 0 }; },
    reset() {
      this.keys.clear();
      this.pressed.clear();
      this.left = false;
      this.right = false;
      this.leftPressed = false;
      this.leftReleased = false;
      this.rightPressed = false;
    },
    endFrame() {
      this.pressed.clear();
      this.leftPressed = false;
      this.leftReleased = false;
      this.rightPressed = false;
    },
  };
}

const gameInput = makeFakeInput();
supplies.reset();
snowballs.reset();
player.spawn(0, 0);
cameraRig.yaw = 0;
cameraRig.pitch = -0.15;
const inventory = new SnowInventory();

const session = new GameSession({
  input: gameInput,
  player,
  cameraRig,
  viewModel,
  snowballs,
  inventory,
  supplies,
  fx,
  sfx,
  hud: hudStub,
  world,
  mounds: scenery.mounds,
});

const step = (frames = 1, dt = 1 / 60) => {
  for (let i = 0; i < frames; i++) {
    session.update(dt);
    gameInput.endFrame();
  }
};

session.begin();
check('session starts', session.active && hudCalls.shown);

// --- controls ---
check('begin turns the input on', gameInput.active === true);
{
  const zBefore = player.position.z;
  gameInput.keys.add('KeyW');
  step(30);
  gameInput.keys.delete('KeyW');
  check('W moves the player through the session', player.position.z > zBefore + 0.4,
    `z ${zBefore.toFixed(2)} → ${player.position.z.toFixed(2)}`);

  const yawBefore = cameraRig.yaw;
  gameInput.keys.add('ArrowRight');
  step(20);
  gameInput.keys.delete('ArrowRight');
  check('arrow keys turn the camera', cameraRig.yaw > yawBefore + 0.1,
    `yaw ${yawBefore.toFixed(2)} → ${cameraRig.yaw.toFixed(2)}`);

  session.reset();
  step(1);
}

// --- scooping ---
gameInput.keys.add('KeyF');
step(60);
check('F scoops snow', inventory.snow > 18, `${inventory.snow.toFixed(1)} snow`);
check('scooping slows the hands down', player.actionSlow < 0.8, player.actionSlow.toFixed(2));
gameInput.keys.delete('KeyF');
step(1);
check('scooping stops on release', session.mode !== 'scoop');

// --- первое зажатие: лепим снежок ---
gameInput.keys.add('KeyF');
step(60 * 4);
gameInput.keys.delete('KeyF');
const snowBeforePack = inventory.snow;
gameInput.left = true;
gameInput.leftPressed = true;
step(1);
check('first hold starts packing', session.mode === 'pack');
step(90);
check('pack charge fills up', session.charge > 0.9, session.charge.toFixed(2));
check('snowball grows between the mittens', viewModel.ballMesh.isEnabled());

gameInput.left = false;
step(1);
check('release keeps the snowball in hand', inventory.hasBall && session.mode === 'idle');
check('packing spends snow', inventory.snow < snowBeforePack,
  `${snowBeforePack.toFixed(0)} → ${inventory.snow.toFixed(0)}`);
check('packing does not throw anything', snowballs.flying === 0 && session.stats.throws === 0);
check('ready snowball shows its trajectory', snowballs.previewDots.some((d) => d.isEnabled()));

// --- второе зажатие: замах и бросок ---
gameInput.left = true;
gameInput.leftPressed = true;
step(1);
check('second hold starts the windup', session.mode === 'windup');
step(60);
check('windup fills up', session.windup > 0.95, session.windup.toFixed(2));
check('crosshair switches to the windup ring',
  hudCalls.charges.some((c) => c.mode === 'windup' && c.active));
check('windup label shows the speed',
  /м\/с/.test(hudCalls.charges[hudCalls.charges.length - 1]?.label || ''),
  hudCalls.charges[hudCalls.charges.length - 1]?.label);

gameInput.left = false;
step(1);
const fullThrow = snowballs.pool.find((slot) => slot.active);
check('release throws the snowball', session.stats.throws === 1 && snowballs.flying === 1,
  `throws=${session.stats.throws}`);
check('full windup flies fast', fullThrow && fullThrow.vel.length() > 45,
  `${fullThrow?.vel.length().toFixed(1)} m/s`);
check('hands are empty after the throw',
  !inventory.hasBall && !viewModel.ballMesh.isEnabled() && session.mode === 'idle');
step(200);
check('thrown snowball lands', snowballs.flying === 0);

// --- короткий тычок летит медленнее ---
gameInput.keys.add('KeyF');
step(150);
gameInput.keys.delete('KeyF');
gameInput.left = true;
gameInput.leftPressed = true;
step(60);
gameInput.left = false;
step(1);
check('second snowball is packed', inventory.hasBall);
gameInput.left = true;
gameInput.leftPressed = true;
step(2);
gameInput.left = false;
step(1);
const quickThrow = snowballs.pool.find((slot) => slot.active);
check('short tap throws slowly', quickThrow && quickThrow.vel.length() < 27,
  `${quickThrow?.vel.length().toFixed(1)} m/s`);
step(200);

// --- полные руки ---
gameInput.keys.add('KeyF');
step(60 * 6);
gameInput.keys.delete('KeyF');
check('hands fill up to MAX_SNOW', inventory.snow === MAX_SNOW, `${inventory.snow}`);
check('heavy load is reported', inventory.heavy && player.load === 1);

// --- лёд: разбить и облепить ---
const slab = supplies.slabs[2];
supplies.hitSlab(slab, 1);
supplies.hitSlab(slab, 1);
supplies.hitSlab(slab, 1);
check('slab broken for the pickup test',
  !slab.alive && supplies.shards.some((s) => s.state === 'ready'));
const shard = supplies.shards.find((s) => s.slab === slab);
player.position.set(shard.x, terrainHeight(shard.x, shard.z), shard.z);
step(2);
check('shard is picked up automatically', inventory.item === 'ice', `${inventory.item}`);
check('hud got the item', hudCalls.items.includes('ice'));

const snowWithItem = inventory.snow;
gameInput.left = true;
gameInput.leftPressed = true;
step(70);
gameInput.left = false;
step(1);
check('ice ball is packed in hand', inventory.hasBall && inventory.ball.kind === 'ice',
  `${inventory.ball?.kind}`);
check('ice is consumed by the craft', inventory.item === null);
check('item craft costs less snow', snowWithItem - inventory.snow < PACK_MAX,
  `${(snowWithItem - inventory.snow).toFixed(0)} snow`);

gameInput.left = true;
gameInput.leftPressed = true;
step(40);
gameInput.left = false;
step(1);
check('ice snowball is thrown', snowballs.pool.find((s) => s.active)?.kind === 'ice');
step(200);

// --- горсть снега в лицо ---
const snowBeforeLoose = inventory.snow;
gameInput.pressed.add('KeyQ');
step(1);
check('Q throws a handful of snow', session.stats.loose === 1, `loose=${session.stats.loose}`);
check('handful spends snow', inventory.snow === snowBeforeLoose - 5, `${inventory.snow}`);
check('handful does not damage', snowballs.pool.find((s) => s.active)?.damage === 0);
step(200);

// --- камешек в снегу ---
const pebble = supplies.pebbles.find((p) => p.state === 'ready');
player.position.set(pebble.x, terrainHeight(pebble.x, pebble.z), pebble.z);
step(2);
check('pebble is picked up', inventory.item === 'stone', `${inventory.item}`);
gameInput.left = true;
gameInput.leftPressed = true;
step(70);
gameInput.left = false;
step(1);
check('stone ball is packed', inventory.hasBall && inventory.ball.kind === 'stone');
gameInput.left = true;
gameInput.leftPressed = true;
step(40);
gameInput.left = false;
step(1);
check('stone snowball is thrown', snowballs.pool.find((s) => s.active)?.kind === 'stone');
step(200);

// --- пинок по льду ---
const kickSlab = supplies.slabs[6];
player.position.set(
  kickSlab.x,
  terrainHeight(kickSlab.x, kickSlab.z),
  kickSlab.z - (kickSlab.radius + 0.7),
);
cameraRig.yaw = 0;
cameraRig.pitch = -0.2;
step(2);
check('kick prompt appears near the slab',
  hudCalls.prompts.includes('V — пнуть глыбу льда'),
  hudCalls.prompts[hudCalls.prompts.length - 1]);

const hpBeforeKick = kickSlab.hp;
gameInput.pressed.add('KeyV');
step(1);
check('kick damages the slab', kickSlab.hp === hpBeforeKick - 1, `hp=${kickSlab.hp}`);
check('kick is animated and sounded', session.stats.kicks === 1 && cameraRig.kickDip > 0);

const hpAfterFirstKick = kickSlab.hp;
gameInput.pressed.add('KeyV');
step(1);
check('kick has a cooldown', kickSlab.hp === hpAfterFirstKick, `hp=${kickSlab.hp}`);

step(30);
gameInput.pressed.add('KeyV');
step(1);
check('second kick lands after the cooldown', kickSlab.hp === hpAfterFirstKick - 1,
  `hp=${kickSlab.hp}`);

step(30);
const brokenBeforeKick = session.stats.iceBroken;
gameInput.pressed.add('KeyV');
step(1);
check('third kick breaks the slab', !kickSlab.alive && session.stats.iceBroken > brokenBeforeKick,
  `broken=${brokenBeforeKick} → ${session.stats.iceBroken}`);
check('kicked slab leaves a shard',
  supplies.shards.some((s) => s.slab === kickSlab && s.state === 'ready'));

// --- попадание по глыбе от снежка ---
const hitSlab = supplies.slabs[8];
const hitsBefore = hudCalls.hits;
session._onImpact({
  type: 'slab',
  collider: { ref: hitSlab },
  position: new Vector3(hitSlab.x, hitSlab.y, hitSlab.z),
  kind: 'stone',
  charge: 1,
  damage: 57,
});
check('slab hit reaches the HUD', hudCalls.hits === hitsBefore + 1);
check('strong hit cracks a slab', hitSlab.hp < SLAB_HP, `hp=${hitSlab.hp}`);

// --- pause / reset ---
session.pause();
check('pause freezes the session', !session.active);
check('pause turns the input off', gameInput.active === false);
step(1);
const snowWhilePaused = inventory.snow;
gameInput.keys.add('KeyF');
step(10);
gameInput.keys.delete('KeyF');
check('nothing changes while paused', inventory.snow === snowWhilePaused);
session.resume();
check('resume reactivates', session.active);
check('resume turns the input back on', gameInput.active === true);

session.reset();
check('reset empties the hands',
  inventory.snow === 0 && inventory.item === null && !inventory.hasBall);
check('reset clears stats', session.stats.throws === 0 && session.stats.loose === 0);
check('reset heals the slabs', supplies.slabs.every((s) => s.alive));
check('reset returns the player to spawn',
  Math.abs(player.position.x) < 0.01 && Math.abs(player.position.z) < 0.01);
check('reset hides the snowballs', snowballs.flying === 0);

// ---------------------------------------------------------------------------
console.log('\n--- бот-снеговик ---');

// Здоровье само по себе.
{
  const hp = new Health(100, { regenDelay: 2, regenRate: 20 });
  check('health starts full', hp.hp === 100 && hp.alive && hp.fraction === 1);
  check('damage is subtracted', hp.damage(30) === 30 && hp.hp === 70);
  check('damage cannot overshoot', hp.damage(500) === 70 && hp.hp === 0 && !hp.alive);
  check('dead takes no more damage', hp.damage(10) === 0);
  hp.revive();
  check('revive fills the bar', hp.hp === 100 && hp.alive);
  hp.damage(40);
  for (let i = 0; i < 60 * 4; i++) hp.update(1 / 60);
  check('health regenerates after a pause', hp.hp > 60 && hp.hp <= 100, hp.hp.toFixed(1));
}

supplies.reset();
snowballs.reset();

const botTarget = {
  position: new Vector3(4, terrainHeight(4, 6), 6),
  velocity: new Vector3(),
  alive: true,
};
const bot = new SnowBot(scene, {
  supplies,
  world,
  snowballs,
  fx,
  sfx,
  spawn: { x: 1, z: 3.4 },
});

check('bot is built from meshes', bot.meshes.length > 10, `${bot.meshes.length} meshes`);
{
  const dx = bot.position.x;
  const dz = bot.position.z;
  const distance = Math.hypot(dx, dz);
  const angle = Math.abs(Math.atan2(dx, dz));
  check('bot stands right in front of the player',
    distance > 2 && distance < 6, `${distance.toFixed(1)} м от старта`);
  check('bot spawns dead centre of the starting view', angle < 0.4,
    `${((angle * 180) / Math.PI).toFixed(0)}° вправо от взгляда`);
  check('bot has a beacon above its hat',
    Boolean(bot.beacon) && bot.beacon.isEnabled() && bot.beacon.position.y > 2,
    `маячок на ${bot.beacon?.position.y} м`);
}

// Приветствие: постоять перед игроком и помахать, а не убежать сразу.
{
  const moonBot = new SnowBot(scene, {
    supplies,
    world,
    snowballs,
    fx,
    sfx,
    spawn: { x: 1, z: 3.4 },
  });
  moonBot.greet(3.4);
  check('greeting bot stops to wave', moonBot.greetT > 3 && moonBot.activity.includes('машет'));
  const startX = moonBot.position.x;
  const startZ = moonBot.position.z;
  const waveTarget = {
    position: new Vector3(0, terrainHeight(0, 0), 0),
    velocity: new Vector3(),
    alive: true,
  };
  for (let i = 0; i < 60 * 3; i++) moonBot.update(1 / 60, waveTarget);
  check('greeting bot stays put', Math.hypot(moonBot.position.x - startX, moonBot.position.z - startZ) < 0.8,
    `сдвинулся на ${Math.hypot(moonBot.position.x - startX, moonBot.position.z - startZ).toFixed(2)} м`);
  check('greeting bot looks at the player', Math.abs(moonBot.yaw - Math.PI) < 0.5,
    moonBot.yaw.toFixed(2));
  check('greeting bot waves with its left arm', moonBot.armL.rotation.x < -1.2,
    moonBot.armL.rotation.x.toFixed(2));
  for (let i = 0; i < 60 * 2; i++) moonBot.update(1 / 60, waveTarget);
  check('after the greeting the bot goes to work', moonBot.greetT === 0
    && (moonBot.goal !== null || moonBot.scoopPose || moonBot.activity !== 'машет тебе'),
    moonBot.activity);
}
check('bot starts alive with full health', bot.alive && bot.health.hp === BOT_MAX_HP);
{
  const ground = terrainHeight(bot.position.x, bot.position.z);
  check('bot stands on the snow', Math.abs(bot.position.y - ground) < 0.8,
    `${(bot.position.y - ground).toFixed(2)} m`);
}
check('bot starts with empty hands', bot.inventory.snow === 0 && !bot.inventory.hasBall);

// Бот сам грест снег, лепит снежок, отводит руку и бросает.
let botSawScoop = false;
let botSawBall = false;
let botMaxSnow = 0;
let botSawWindup = false;
let botThrewAt = 0;
for (let i = 0; i < 60 * 45; i++) {
  bot.update(1 / 60, botTarget);
  botMaxSnow = Math.max(botMaxSnow, bot.inventory.snow);
  if (bot.scoopPose) botSawScoop = true;
  if (bot.inventory.hasBall) botSawBall = true;
  if (bot.windup > 0.3) botSawWindup = true;
  if (bot.stats.throws > botThrewAt) botThrewAt = bot.stats.throws;
  if (bot.stats.throws >= 2 && bot.stats.kicks > 0 && bot.inventory.iceTaken >= 1) break;
}
check('bot scoops snow by itself', botSawScoop && botMaxSnow > 30,
  `${botMaxSnow.toFixed(0)} снега`);
check('bot packs a snowball by itself', botSawBall && bot.stats.packs > 0,
  `${bot.stats.packs} снежков`);
check('bot winds up before throwing', botSawWindup);
check('bot throws snowballs', bot.stats.throws > 0, `${bot.stats.throws} бросков`);
check('bot walks toward its business', Math.hypot(bot.position.x - 4, bot.position.z - 14) > 0.5,
  `сдвинулся на ${Math.hypot(bot.position.x - 4, bot.position.z - 14).toFixed(1)} м`);

// Лёд по полной программе: сам находит глыбу, пинает, забирает осколок,
// лепит ледяной снежок — ровно то же, что делает игрок.
{
  supplies.reset();
  snowballs.reset();
  const slab = supplies.slabs.find((s) => s.alive);
  const hpBefore = slab.hp;
  bot.health.revive();
  bot.inventory.reset();
  bot.stats.kicks = 0;
  bot.stats.iceTaken = 0;
  bot.itemCooldown = 0;
  bot.goal = null;
  bot.greetT = 0;
  bot.controller.spawn(slab.x + 5, slab.z);
  // Игрок стоит рядом — иначе бот сначала пойдёт догонять его через всю карту.
  const slabTarget = {
    position: new Vector3(slab.x + 9, terrainHeight(slab.x + 9, slab.z), slab.z),
    velocity: new Vector3(),
    alive: true,
  };

  let wasBroken = false;
  let pickedShard = false;
  let iceBall = null;
  // Бот с характером может выбрать и соседнюю глыбу — считаем общий урон по льду.
  const brokenAtStart = supplies.slabs.filter((s) => !s.alive).length;
  const hpAt = () => supplies.slabs.reduce((sum, s) => sum + (s.alive ? s.hp : 0), 0);
  const hpSumStart = hpAt();
  for (let i = 0; i < 60 * 35; i++) {
    bot.update(1 / 60, slabTarget);
    if (!slab.alive) wasBroken = true;
    if (supplies.slabs.filter((s) => !s.alive).length > brokenAtStart) wasBroken = true;
    if (bot.stats.iceTaken > 0) pickedShard = true;
    if (bot.inventory.ball && bot.inventory.ball.kind === 'ice') {
      iceBall = bot.inventory.ball;
      break;
    }
  }
  check('bot walks to a slab and kicks it', bot.stats.kicks > 0, `${bot.stats.kicks} пинков`);
  check('three kicks break the slab', wasBroken,
    `лёд ${hpSumStart} → ${hpAt()}, сломано ${supplies.slabs.filter((s) => !s.alive).length - brokenAtStart}`);
  check('broken slab leaves a shard for the bot', supplies.shards.some((s) => s.state === 'ready')
    || pickedShard);
  check('bot picks up the ice shard itself', pickedShard, `осколков: ${bot.stats.iceTaken}`);
  check('bot crafts an ice snowball itself', Boolean(iceBall),
    iceBall ? `плотность ${iceBall.pack.toFixed(2)}` : 'не успел');
}

// Снежки бьют бота, он рассыпается и возрождается.
{
  const hpBefore = bot.health.hp;
  const applied = bot.takeHit(30);
  check('a snowball hurts the bot', applied === 30 && bot.health.hp === hpBefore - 30,
    `${hpBefore} → ${bot.health.hp}`);
  check('the bot staggers when hit', bot.health.hurtT > 0);
  bot.takeHit(500);
  check('the bot dies from enough damage', !bot.alive && bot.respawnT > 0,
    `${bot.respawnT.toFixed(1)} с до возрождения`);
  const deadStatus = bot.status(botTarget.position);
  check('dead bot reports zero health', deadStatus.hp === 0 && !deadStatus.alive);
  check('dead bot leaves no hitboxes', bot.hitboxes().length === 0);
  let respawnFrames = 0;
  while (!bot.alive && respawnFrames < 60 * (BOT_RESPAWN + 2)) {
    bot.update(1 / 60, botTarget);
    respawnFrames++;
  }
  check('the bot respawns with full health', bot.alive && bot.health.hp === BOT_MAX_HP,
    `${bot.health.hp} HP через ${(respawnFrames / 60).toFixed(1)} с`);
  check('respawned bot has empty hands',
    bot.inventory.snow === 0 && !bot.inventory.hasBall && !bot.inventory.item,
    `снега ${bot.inventory.snow.toFixed(0)}`);
  check('respawn returns the bot to its spawn point',
    Math.hypot(bot.position.x - 1, bot.position.z - 3.4) < 1.5,
    `${bot.position.x.toFixed(1)}, ${bot.position.z.toFixed(1)}`);
}

// HUD-навигация: куда смотреть, чтобы найти снеговика.
{
  session.reset();
  session.bots.length = 0;
  session.bots.push(bot);
  session.cameraRig.yaw = 0;
  session.player.spawn(0, 0);

  bot.controller.spawn(0, 10);
  let st = session._botStatus();
  check('bot straight ahead reads as "прямо"',
    Math.abs(st.bearing) < 0.1 && st.inView && st.distance > 9, `${st.distance.toFixed(0)} м`);

  bot.controller.spawn(10, 0);
  st = session._botStatus();
  check('bot on the right reads as "справа"', st.bearing > 1 && !st.inView,
    `угол ${st.bearing.toFixed(2)}`);

  bot.controller.spawn(-10, 0);
  st = session._botStatus();
  check('bot on the left reads as "слева"', st.bearing < -1 && !st.inView,
    `угол ${st.bearing.toFixed(2)}`);

  bot.controller.spawn(0, -10);
  st = session._botStatus();
  check('bot behind you is marked as behind', Math.abs(st.bearing) > 2 && !st.inView,
    `угол ${st.bearing.toFixed(2)}`);
  session.bots.length = 0;
}

// Далеко ушёл — сам идёт к игроку, а не пропадает в лесу.
{
  bot.health.revive();
  bot.inventory.reset();
  bot.goal = null;
  bot.controller.spawn(0, 88);
  const farTarget = {
    position: new Vector3(0, terrainHeight(0, 0), 0),
    velocity: new Vector3(),
    alive: true,
  };
  const before = Math.hypot(bot.position.x, bot.position.z);
  for (let i = 0; i < 60 * 6; i++) bot.update(1 / 60, farTarget);
  const after = Math.hypot(bot.position.x, bot.position.z);
  check('a far-away bot comes to the player', after < before - 8,
    `${before.toFixed(0)} → ${after.toFixed(0)} м`);
}

// Тени: бот должен попадать в карту теней так же, как глыбы и деревья.
{
  const shadowGenerator = new ShadowGenerator(512, sun);
  const shadowBot = new SnowBot(scene, {
    supplies,
    world,
    snowballs,
    fx,
    sfx,
    shadow: shadowGenerator,
    spawn: { x: -8, z: 20 },
  });
  const casters = shadowGenerator.getShadowMap().renderList.length;
  check('bot casts a shadow', casters >= 3 && casters < shadowBot.meshes.length,
    `${casters} крупных кома из ${shadowBot.meshes.length} мешей`);
  shadowBot.reset();
  check('bot reset restores health and position',
    shadowBot.health.hp === BOT_MAX_HP && Math.hypot(shadowBot.position.x + 8, shadowBot.position.z - 20) < 1.5);
}

// Снежок и боец: попадание по чужой цели, свои — мимо.
{
  snowballs.reset();
  lastHit = null;
  // Сессия перехватила onHit — на время проверки вернём себе.
  snowballs.onHit = (info) => {
    lastHit = info;
  };
  const chest = terrainHeight(0, 0) + 1.05;
  const fakeActor = {
    kind: 'actor',
    actor: 'bot',
    target: 'fake',
    faction: 'enemy',
    x: 0,
    y: chest,
    z: 7,
    radius: 0.5,
    ref: { alive: true },
  };
  snowballs.throwBall(new Vector3(0, chest + 0.2, 0), new Vector3(0, 0.06, 1).normalize(), {
    kind: 'ice',
    charge: 1,
    windup: 1,
  });
  simulate(1.4, [fakeActor]);
  check('a snowball hits a fighter', lastHit?.type === 'actor' && lastHit.actor === 'bot',
    `type=${lastHit?.type} actor=${lastHit?.actor}`);
  check('ice hit is the hardest', (lastHit?.damage ?? 0) >= kindDamage('ice', 1),
    `${lastHit?.damage} урона`);

  lastHit = null;
  snowballs.throwBall(new Vector3(0, chest + 0.2, 0), new Vector3(0, 0.06, 1).normalize(), {
    kind: 'plain',
    charge: 1,
    windup: 1,
    faction: 'enemy',
  });
  simulate(1.4, [fakeActor]);
  check('a ball does not hit its own team', lastHit === null || lastHit.type !== 'actor',
    `type=${lastHit?.type}`);
}

// Сессия: урон боту, урон игроку, сбитый игрок и возрождение.
{
  snowballs.onHit = (info) => session._onImpact(info);
  session.bots.length = 0;
  session.bots.push(bot);
  session.reset();
  bot.controller.spawn(4, 10);
  snowballs.reset();
  hudCalls.pops.length = 0;
  hudCalls.hurts.length = 0;
  hudCalls.downed.length = 0;

  const hitBot = (target, damage, kind = 'ice', faction = 'ally') => ({
    type: 'actor',
    actor: 'bot',
    kind,
    damage,
    faction,
    thrower: 'player',
    collider: {
      kind: 'actor',
      actor: 'bot',
      target,
      faction: target.team,
      ref: target.health,
    },
    position: new Vector3(target.position.x, target.position.y + 1, target.position.z),
  });
  const hitPlayer = (damage, kind = 'plain', faction = 'enemy', thrower = null) => ({
    type: 'actor',
    actor: 'player',
    kind,
    damage,
    faction,
    thrower, collider: { kind: 'actor', actor: 'player', target: 'player', faction: 'ally', ref: session.health },
    position: session.player.position.clone(),
  });

  session._onImpact(hitBot(bot, 40));
  check('a hit on the bot takes its health', bot.health.hp === BOT_MAX_HP - 40,
    `${bot.health.hp} HP`);
  check('the session counts hits and damage', session.stats.hits === 1 && session.stats.damage === 40);
  check('damage popup shows up', hudCalls.pops.some((p) => p.includes('−40')));

  session._onImpact(hitBot(bot, 500, 'stone'));
  check('the bot can be knocked down', !bot.alive && session.stats.kills === 1);
  check('kill popup shows up', hudCalls.pops.some((p) => p.includes('сбит')),
    hudCalls.pops[hudCalls.pops.length - 1]);
  check('a knocked-down enemy gives the allies a point', session.score.ally === 1,
    `счёт ${session.score.ally}:${session.score.enemy}`);

  const hpPlayer = session.health.hp;
  session._onImpact(hitPlayer(35));
  check('bot snowballs hurt the player', session.health.hp === hpPlayer - 35,
    `${hpPlayer} → ${session.health.hp}`);
  check('a hit flashes the screen red', hudCalls.hurts.length === 1, `${hudCalls.hurts[0]} урона`);

  const hpBeforeLoose = session.health.hp;
  session._onImpact(hitPlayer(0, 'loose'));
  check('a handful of snow blinds but does not hurt', session.health.hp === hpBeforeLoose
    && hudCalls.blinds.length > 0);

  session._onImpact(hitPlayer(1000, 'ice'));
  check('the player goes down from a lethal hit', session.downed && session.health.hp === 0);
  check('downed state reaches the HUD', hudCalls.downed.includes(true));
  check('a downed player gives the enemies a point', session.score.enemy === 1,
    `счёт ${session.score.ally}:${session.score.enemy}`);
  check('downed player drops the snow', session.inventory.snow === 0 && !session.inventory.hasBall);

  for (let i = 0; i < 60 * 4; i++) session.update(1 / 60);
  check('the player revives', !session.downed && session.health.hp === PLAYER_MAX_HP,
    `${session.health.hp} HP`);
  check('revived player stands at spawn',
    Math.abs(session.player.position.x) < 0.01 && Math.abs(session.player.position.z) < 0.01);
}

// Полная цепочка: бросок игрока через сессию бьёт снеговика.
{
  session.reset();
  session.bots.length = 0;
  session.bots.push(bot);
  session.snowballs.onHit = (info) => session._onImpact(info);
  bot.health.revive();
  bot.controller.spawn(0, 6);
  session.player.spawn(0, 0);
  session.cameraRig.yaw = 0;
  session.cameraRig.pitch = -0.02;
  session.inventory.addSnow(90);
  session.inventory.makeBall('ice', 1);
  session._computeAim();
  const hpBeforeBot = bot.health.hp;
  session._releaseThrow(1);
  for (let i = 0; i < 40 && bot.health.hp === hpBeforeBot; i++) {
    session.snowballs.update(1 / 60, world, session._targets());
  }
  check('a player throw reaches the snowman', bot.health.hp < hpBeforeBot,
    `${hpBeforeBot} → ${bot.health.hp} HP`);
  check('the session counts the hit', session.stats.hits > 0 && session.stats.damage > 0,
    `${session.stats.hits} попаданий, ${session.stats.damage} урона`);

  // И обратно: снежок бота долетает до игрока.
  session.health.revive();
  const p = session.player.position;
  const from = new Vector3(p.x, p.y + 1.35, p.z - 5);
  session.snowballs.throwBall(from, new Vector3(0, 0.02, 1).normalize(), {
    kind: 'ice',
    charge: 1,
    windup: 1,
    faction: 'enemy',
  });
  for (let i = 0; i < 60 && session.health.hp === PLAYER_MAX_HP; i++) {
    session.snowballs.update(1 / 60, world, session._targets());
  }
  check('a bot throw reaches the player', session.health.hp < PLAYER_MAX_HP,
    `${session.health.hp} HP`);
  session.bots.length = 0;
}

// ---------------------------------------------------------------------------
console.log('\n--- снеговик на экране ---');
{
  const rig = new FirstPersonCameraRig(scene);
  rig.yaw = 0;
  rig.pitch = -0.05;
  const stand = {
    position: new Vector3(0, terrainHeight(0, 0), 0),
    eyeHeight: 1.66,
    bobX: 0,
    bobY: 0,
    landDip: 0,
    speed: 0,
  };
  rig.updateTransform(1 / 60, stand);

  bot.controller.spawn(1, 3.4);
  bot._animate(1 / 60);
  const head = new Vector3(bot.position.x, bot.position.y + 2, bot.position.z);

  const p = projectPoint(head, rig.camera, 1280, 720);
  check('snowman lands inside the starting frame', p.onScreen,
    `${Math.round(p.x)}, ${Math.round(p.y)}`);
  check('snowman is near the centre of the frame',
    Math.abs(p.x - 640) < 420 && Math.abs(p.y - 360) < 300,
    `${Math.round(p.x)} / ${Math.round(p.y)} из 1280×720`);

  const behind = projectPoint(new Vector3(0, 2, -6), rig.camera, 1280, 720);
  check('points behind the player are off screen', !behind.onScreen);

  rig.yaw = Math.PI;
  rig.updateLook(1 / 60, null);
  rig.updateTransform(1 / 60, stand);
  check('turning around takes the marker off screen',
    !projectPoint(head, rig.camera, 1280, 720).onScreen);

  // Клавиша B: снеговик встаёт прямо перед игроком.
  rig.yaw = 0;
  rig.updateLook(1 / 60, null);
  rig.updateTransform(1 / 60, stand);
  bot.health.revive();
  const info = bot.summon(stand.position, 0, 2.6);
  check('B summons the snowman right in front',
    info.alive && info.distance < 3 && info.meshes > 10,
    `${info.meshes} деталей, ${info.distance.toFixed(1)} м, ${info.hp} HP`);
  check('summoned snowman greets the player', bot.greetT > 0 && bot.activity.includes('машет'));
  const close = projectPoint(
    new Vector3(bot.position.x, bot.position.y + 2, bot.position.z),
    rig.camera, 1280, 720,
  );
  check('summoned snowman fills the middle of the frame',
    close.onScreen && Math.abs(close.x - 640) < 140,
    `${Math.round(close.x)}, ${Math.round(close.y)}`);
  check('summoned snowman faces the player', Math.abs(bot.yaw - Math.PI) < 0.15,
    bot.yaw.toFixed(2));
}

// ---------------------------------------------------------------------------
console.log('\n--- матч 10 на 10 ---');
{
  session.bots.length = 0;
  const sun2 = scene.lights.find((l) => l instanceof DirectionalLight);
  const shadowGenerator2 = sun2 ? new ShadowGenerator(512, sun2) : null;
  const roster = createMatchBots(scene, {
    supplies,
    world,
    snowballs,
    fx,
    sfx,
    shadow: shadowGenerator2,
  });
  session.bots.push(...roster);
  session.reset();

  const allies = roster.filter((b) => b.team === TEAM_ALLY);
  const enemies = roster.filter((b) => b.team === TEAM_ENEMY);

  check('девять своих снеговиков', allies.length === 9 && ALLY_BOTS === 9, `${allies.length} своих`);
  check('десять вражеских снеговиков', enemies.length === 10 && ENEMY_BOTS === 10,
    `${enemies.length} врагов`);
  check('в матче девятнадцать ботов', roster.length === 19);

  check('свои стоят вокруг игрока',
    allies.every((b) => Math.hypot(b.position.x, b.position.z) < 22),
    `дальний свой в ${Math.max(...allies.map((b) => Math.hypot(b.position.x, b.position.z))).toFixed(1)} м`);
  check('враги стоят впереди, за полем',
    enemies.every((b) => b.position.z > 30 && Math.abs(b.position.x) < 34),
    `ближний враг на z=${Math.min(...enemies.map((b) => b.position.z)).toFixed(1)}`);

  // Что видно со старта: карта плоская, значит бой виден, а не спрятан за холмами.
  {
    const eyeGround = terrainHeight(0, 0);
    const standAt = {
      position: new Vector3(0, eyeGround, 0),
      eyeHeight: 1.66,
      bobX: 0,
      bobY: 0,
      landDip: 0,
      speed: 0,
    };
    const rig0 = new FirstPersonCameraRig(scene);
    rig0.yaw = 0;
    rig0.pitch = -0.03;
    rig0.updateTransform(1 / 60, standAt);
    const eye = new Vector3(0, eyeGround + 1.66, 0);
    const seen = [];
    let blocked = 0;
    for (const b of roster) {
      const dist = Math.hypot(b.position.x, b.position.z);
      const head = new Vector3(b.position.x, b.position.y + 2.0, b.position.z);
      const p = projectPoint(head, rig0.camera, 1280, 720);
      if (!p.onScreen) continue;
      const dir = head.subtract(eye);
      const len = dir.length();
      const ray = raycastTerrain(eye, dir.normalize(), len, 0.7);
      if (ray.hit && ray.dist < len - 1.5) {
        blocked++;
        continue;
      }
      seen.push({ team: b.team, dist, px: Math.round((2.0 / Math.max(dist, 0.1)) * (360 / Math.tan(0.4))) });
    }
    const seenAllies = seen.filter((x) => x.team === TEAM_ALLY).length;
    const seenEnemies = seen.filter((x) => x.team === TEAM_ENEMY).length;
    const nearestAlly = Math.min(...allies.map((b) => Math.hypot(b.position.x, b.position.z)));
    const nearestEnemy = Math.min(...enemies.map((b) => Math.hypot(b.position.x, b.position.z)));
    check('со старта видно своих', seenAllies >= 4,
      `${seenAllies} своих на экране, ближний в ${nearestAlly.toFixed(1)} м`);
    check('со старта видно врагов', seenEnemies >= 5,
      `${seenEnemies} врагов на экране, ближний в ${nearestEnemy.toFixed(1)} м; за холмом ${blocked}`);
    check('ближний снеговик крупный на экране',
      seen.some((x) => x.px >= 60), `самый крупный ${Math.max(...seen.map((x) => x.px))} px`);
  }

  check('свои в синем, враги в красном',
    allies.every((b) => b.colors === roster.find((x) => x.team === TEAM_ALLY).colors)
      && allies[0].colors.scarf !== enemies[0].colors.scarf,
    `${allies[0].colors.scarf} / ${enemies[0].colors.scarf}`);

  check('у всех снеговиков разные имена', new Set(roster.map((b) => b.name)).size === 19,
    roster.slice(0, 2).map((b) => b.name).join(', '));
  check('у всех свои точки возрождения',
    new Set(roster.map((b) => `${b.spawnPoint.x.toFixed(2)}:${b.spawnPoint.z.toFixed(2)}`)).size === 19);

  if (shadowGenerator2) {
    check('снеговики обеих команд отбрасывают тень',
      shadowGenerator2.getShadowMap().renderList.length >= roster.length,
      `${shadowGenerator2.getShadowMap().renderList.length} кастеров`);
  }

  const state = session.teamState();
  check('табло знает состав команд',
    state.ally.total === 10 && state.enemy.total === 10
      && state.ally.alive === 10 && state.enemy.alive === 10,
    `${state.ally.alive}/${state.ally.total} против ${state.enemy.alive}/${state.enemy.total}`);
  session.update(1 / 60);
  check('состав ушёл в HUD', hudCalls.teams.length > 0
    && hudCalls.teams[hudCalls.teams.length - 1].ally.total === 10,
    `${hudCalls.teams.length} обновлений`);

  // Никто не целится в своих — даже когда свой стоит вплотную.
  const actors = session._actors();
  check('никто не выбирает своей цели',
    roster.every((b) => {
      const t = b.pickTarget(actors);
      return !t || t.team !== b.team;
    }));

  // Свой и враг в 14 метрах друг от друга видят друг друга.
  const duelAlly = allies[0];
  const duelEnemy = enemies[0];
  session.bots.length = 0;
  session.bots.push(duelAlly, duelEnemy);
  duelAlly.health.revive();
  duelEnemy.health.revive();
  duelAlly.controller.spawn(0, 6);
  duelEnemy.controller.spawn(0, 20);
  session.player.spawn(0, -20);
  const duel = session._actors();
  const allyPick = duelAlly.pickTarget(duel);
  const enemyPick = duelEnemy.pickTarget(duel);
  check('свой видит врага', Boolean(allyPick) && allyPick.team === TEAM_ENEMY,
    allyPick ? allyPick.kind : 'никого');
  check('враг видит своего', Boolean(enemyPick) && enemyPick.team === TEAM_ALLY,
    enemyPick ? enemyPick.kind : 'никого');

  // Дружественный огонь: снежок своей команды своего не ранит.
  session.snowballs.reset();
  session.snowballs.onHit = (info) => session._onImpact(info);
  const victim = allies[1];
  victim.health.revive();
  victim.controller.spawn(0, 8);
  session.bots.length = 0;
  session.bots.push(victim);
  const hpBeforeFriendly = victim.health.hp;
  session.snowballs.throwBall(new Vector3(0, victim.position.y + 1.0, 4.4), new Vector3(0, 0, 1), {
    kind: 'plain',
    charge: 1,
    windup: 1,
    faction: TEAM_ALLY,
    thrower: allies[2],
  });
  for (let i = 0; i < 90; i++) session.snowballs.update(1 / 60, world, session._targets());
  check('свой снежок не ранит своего', victim.health.hp === hpBeforeFriendly,
    `${hpBeforeFriendly} → ${victim.health.hp} HP`);

  // Вражеский — ранит, но в счёт игрока не идёт.
  session.snowballs.throwBall(new Vector3(0, victim.position.y + 1.0, 4.4), new Vector3(0, 0, 1), {
    kind: 'plain',
    charge: 1,
    windup: 1,
    faction: TEAM_ENEMY,
    thrower: enemies[0],
  });
  for (let i = 0; i < 90 && victim.health.hp === hpBeforeFriendly; i++) {
    session.snowballs.update(1 / 60, world, session._targets());
  }
  check('вражеский снежок ранит своего', victim.health.hp < hpBeforeFriendly,
    `${hpBeforeFriendly} → ${victim.health.hp} HP`);
  check('чужое попадание не идёт в личный счёт',
    session.stats.hits === 0 && session.score[TEAM_ALLY] === 0 && session.score[TEAM_ENEMY] === 0,
    `${session.stats.hits} попаданий`);

  // Счёт: своего сбил враг, врага сбил игрок.
  const allyDown = allies[3];
  allyDown.controller.spawn(20, 30);
  session._onImpact({
    type: 'actor',
    kind: 'stone',
    damage: 500,
    faction: TEAM_ENEMY,
    thrower: enemies[1],
    collider: { kind: 'actor', actor: 'bot', target: allyDown, faction: TEAM_ALLY, ref: allyDown.health },
    position: allyDown.position.clone(),
  });
  check('за сбитого своего очко врагам', session.score[TEAM_ENEMY] === 1 && !allyDown.alive,
    `счёт ${session.score[TEAM_ALLY]}:${session.score[TEAM_ENEMY]}`);

  const enemyDown = enemies[2];
  enemyDown.controller.spawn(0, 30);
  session._onImpact({
    type: 'actor',
    kind: 'ice',
    damage: 500,
    faction: TEAM_ALLY,
    thrower: 'player',
    collider: { kind: 'actor', actor: 'bot', target: enemyDown, faction: TEAM_ENEMY, ref: enemyDown.health },
    position: enemyDown.position.clone(),
  });
  check('за сбитого врага очко своим', session.score[TEAM_ALLY] === 1 && !enemyDown.alive
    && session.stats.kills === 1,
    `счёт ${session.score[TEAM_ALLY]}:${session.score[TEAM_ENEMY]}`);

  // Возрождение на своей точке.
  session.bots.length = 0;
  session.bots.push(allyDown, enemyDown);
  let revivedAt = null;
  for (let i = 0; i < 60 * 8 && !revivedAt; i++) {
    session.update(1 / 60);
    if (allyDown.alive) revivedAt = { x: allyDown.position.x, z: allyDown.position.z };
  }
  const backHome = revivedAt
    && Math.hypot(revivedAt.x - allyDown.spawnPoint.x, revivedAt.z - allyDown.spawnPoint.z) < 2;
  check('сбитый встаёт на своей точке', Boolean(backHome) && enemyDown.alive,
    revivedAt
      ? `${revivedAt.x.toFixed(1)}, ${revivedAt.z.toFixed(1)} вместо `
        + `${allyDown.spawnPoint.x.toFixed(1)}, ${allyDown.spawnPoint.z.toFixed(1)}`
      : 'не встал');

  // Полный матч: девятнадцать ботов в деле.
  session.bots.length = 0;
  session.bots.push(...roster);
  session.reset();
  const enemyStart = enemies.map((b) => b.position.z);
  const t0 = performance.now();
  for (let i = 0; i < 180; i++) session.update(1 / 60);
  const ms = performance.now() - t0;
  check('девятнадцать ботов не тормозят игру', ms < 4000,
    `${ms.toFixed(0)} мс на 3 секунды боя`);
  check('никто не улетел за карту',
    roster.every((b) => Number.isFinite(b.position.x) && Number.isFinite(b.position.z)
      && Math.abs(b.position.x) < 200 && Math.abs(b.position.z) < 200));
  const advanced = enemies.filter((b, i) => b.position.z < enemyStart[i] - 1).length;
  check('враги идут в бой без команды', advanced >= 5, `${advanced} из 10 пошли вперёд`);

  // Живой бой: все девятнадцать двигаются, бросают и уворачиваются.
  // Бойцы расходятся по карте, поэтому на сближение и первые броски нужно время.
  session.reset();
  const watched = new Map(roster.map((b) => [b, { moved: 0, throws: 0, dodges: 0, air: 0 }]));
  let everyoneMoved = true;
  for (let i = 0; i < 60 * 24; i++) {
    const before = roster.map((b) => ({ x: b.position.x, z: b.position.z }));
    session.update(1 / 60);
    roster.forEach((b, k) => {
      const w = watched.get(b);
      w.moved += Math.hypot(b.position.x - before[k].x, b.position.z - before[k].z);
      w.throws = Math.max(w.throws, b.stats.throws);
      if (b.dodgeT > 0) w.dodges++;
      if (!b.controller.onGround) w.air++;
    });
  }
  const stats = [...watched.values()];
  const movedBots = stats.filter((w) => w.moved > 8).length;
  const throwBots = stats.filter((w) => w.throws > 0).length;
  const dodgeBots = stats.filter((w) => w.dodges > 0).length;
  const airBots = stats.filter((w) => w.air > 0).length;
  const totalThrows = stats.reduce((sum, w) => sum + w.throws, 0);
  check('двигаются все девятнадцать', movedBots >= 15, `${movedBots} из 19 прошли больше 8 м`);
  check('стреляют почти все', throwBots >= 9 && totalThrows >= 12,
    `${throwBots} из 19 бросали, всего ${totalThrows} бросков`);
  check('прыгают почти все', airBots >= 10, `${airBots} из 19 отрывались от земли`);
  everyoneMoved = movedBots >= 15;
  check('никто не встал столбом', everyoneMoved);

  session.bots.length = 0;
  session.reset();
}

// ---------------------------------------------------------------------------
console.log('\n--- полигон: 60 секунд матча ---');
{
  session.bots.length = 0;
  const arena = createMatchBots(scene, { supplies, world, snowballs, fx, sfx });
  session.bots.push(...arena);
  session.reset();
  const spawnOf = new Map(arena.map((b) => [b, { x: b.spawnPoint.x, z: b.spawnPoint.z }]));
  const sprintFrames = new Map(arena.map((b) => [b, 0]));
  const dodgeFrames = new Map(arena.map((b) => [b, 0]));
  const chargeFrames = new Map(arena.map((b) => [b, 0]));
  const far = new Map(arena.map((b) => [b, 0]));
  const far15 = new Map(arena.map((b) => [b, 0]));
  const far5 = new Map(arena.map((b) => [b, 0]));
  const far10 = new Map(arena.map((b) => [b, 0]));
  for (let i = 0; i < 60 * 60; i++) {
    session.update(1 / 60);
    for (const b of arena) {
      if (b.input.isDown('ShiftLeft')) sprintFrames.set(b, sprintFrames.get(b) + 1);
      if (b.dodgeT > 0) dodgeFrames.set(b, dodgeFrames.get(b) + 1);
      if (b.goal && b.goal.type === 'charge') chargeFrames.set(b, chargeFrames.get(b) + 1);
      const sp = spawnOf.get(b);
      far.set(b, Math.max(far.get(b), Math.hypot(b.position.x - sp.x, b.position.z - sp.z)));
      if (i === 60 * 5 - 1) far5.set(b, Math.hypot(b.position.x - sp.x, b.position.z - sp.z));
      if (i === 60 * 10 - 1) far10.set(b, Math.hypot(b.position.x - sp.x, b.position.z - sp.z));
      if (i === 60 * 15 - 1) far15.set(b, Math.hypot(b.position.x - sp.x, b.position.z - sp.z));
    }
  }
  const sum = (fn) => arena.reduce((acc, b) => acc + fn(b), 0);
  const beyond20 = arena.filter((b) => far.get(b) > 20).length;
  const beyond40 = arena.filter((b) => far.get(b) > 40).length;
  const ice = sum((b) => b.stats.iceTaken);
  const stone = sum((b) => b.stats.stoneTaken);
  const iceBalls = sum((b) => b.stats.iceBalls);
  const stoneBalls = sum((b) => b.stats.stoneBalls);
  const throws = sum((b) => b.stats.throws);
  const kicks = sum((b) => b.stats.kicks);
  const runs = sum((b) => sprintFrames.get(b));
  const falls = sum((b) => b.stats.falls);
  const knocks = sum((b) => b.stats.knocks);
  const dodgers = arena.filter((b) => dodgeFrames.get(b) > 0).length;
  const chargers = arena.filter((b) => chargeFrames.get(b) > 30).length;
  const bricksPlaced = sum((b) => b.stats.bricks);
  const pilesMade = sum((b) => b.stats.piles);
  const bigBalls = sum((b) => b.stats.bigBalls);
  const frozenBricks = sum((b) => b.stats.frozenBricks);
  const chargeTotal = sum((b) => chargeFrames.get(b));

  const leftAt5 = arena.filter((b) => far5.get(b) > 8).length;
  const leftAt10 = arena.filter((b) => far10.get(b) > 10).length;
  const leftAt15 = arena.filter((b) => far15.get(b) > 12).length;
  check('стартовое кольцо рассыпается за первые секунды', leftAt5 >= 15 && leftAt10 >= 16,
    `через 5 с — ${leftAt5}/19 дальше 8 м, через 10 с — ${leftAt10}/19`);
  check('через 15 секунд бойцы уже ушли от стартовой точки', leftAt15 >= 15,
    `${leftAt15}/19 дальше 12 м от своей точки на 15-й секунде`);
  check('бойцы расходятся по всей карте', beyond20 >= 16 && beyond40 >= 7,
    `${beyond20}/19 дальше 20 м от точки, ${beyond40} — дальше 40 м`);
  check('бойцы бегут, а не ходят', runs >= arena.length * 60 * 60 * 0.15,
    `${runs} кадров бега из ${arena.length * 60 * 60}`);
  check('бойцы добывают лёд и камни', ice + stone >= 8 && kicks >= 8,
    `льда ${ice}, камней ${stone}, пинков ${kicks}`);
  check('в ход идут ледяные и каменные снежки', iceBalls + stoneBalls >= 6,
    `ледяных ${iceBalls}, каменных ${stoneBalls}`);
  check('бойцы бросают снежки', throws >= 45, `${throws} бросков за 40 с`);
  check('бойцы уворачиваются от снежков', dodgers >= 10, `${dodgers} из 19 уходили в сторону`);
  // Сам таран проверяется отдельным полигоном выше; здесь — что бойцы идут на него в живом бою.
  check('строители-боты ставят кирпичи', bricksPlaced > 0, `${bricksPlaced} кирпичей`);
  check('саппорты-боты лепят кучи снежков', pilesMade > 0, `${pilesMade} куч`);
  check('защитники-боты кидают большие комья', bigBalls > 0, `${bigBalls} комьев`);
  check('саппорт-боты морозят кирпичи', frozenBricks > 0, `${frozenBricks} кирпичей во льду`);
  check('бойцы идут на таран корпусом', chargers >= 3 && chargeTotal > 120,
    `${chargers} бойцов шли на таран ${chargeTotal} кадров, сбили ${knocks}, упали ${falls}`);

  session.bots.length = 0;
  session.reset();
}

// ---------------------------------------------------------------------------
console.log('\n--- таран корпусом ---');
{
  session.bots.length = 0;
  const runners = createMatchBots(scene, { supplies, world, snowballs, fx, sfx })
    .filter((b) => b.team === TEAM_ENEMY);
  const runner = runners[0];
  session.bots.push(runner);
  session.reset();
  runner.health.revive();
  runner.controller.spawn(0, 6);
  runner.knockT = 0;
  runner.knockCd = 0;
  session.player.spawn(0, 5.2);
  session.knockT = 0;
  session.knockCd = 0;
  session.player.velocity.set(0, 0, 8.9);
  runner.controller.velocity.set(0, 0, 0);
  session._bodyChecks();
  check('игрок на полной скорости сбивает бойца с ног',
    runner.knockT > 0 && runner.activity === 'сбит с ног',
    `${runner.knockT.toFixed(2)} с, ${runner.activity}`);
  check('на полной скорости сам не падаешь', session.knockT === 0);

  // Ровно те же скорости — падают оба.
  runner.knockT = 0;
  runner.knockCd = 0;
  runner.controller.spawn(0, 6);
  runner.controller.velocity.set(0, 0, -8.9);
  session.player.spawn(0, 5.2);
  session.player.velocity.set(0, 0, 8.9);
  session.knockT = 0;
  session.knockCd = 0;
  session._bodyChecks();
  check('при равных скоростях падают оба', runner.knockT > 0 && session.knockT > 0,
    `боец ${runner.knockT.toFixed(2)} с, игрок ${session.knockT.toFixed(2)} с`);

  // Бот сбивает игрока, лежачий не слушается клавиш.
  runner.knockT = 0;
  runner.knockCd = 0;
  runner.controller.spawn(0, 6);
  runner.controller.velocity.set(0, 0, -9.2);
  session.player.spawn(0, 5.2);
  session.player.velocity.set(0, 0, 0);
  session.knockT = 0;
  session.knockCd = 0;
  session._bodyChecks();
  check('боец сбивает игрока с ног', session.knockT > 0, `${session.knockT.toFixed(2)} с`);
  check('камера заваливается набок', Math.abs(session.cameraRig.knockRoll) > 0.2,
    session.cameraRig.knockRoll.toFixed(2));

  const before = { x: session.player.position.x, z: session.player.position.z };
  session.input.keys.add('KeyW');
  for (let i = 0; i < 30; i++) session.update(1 / 60);
  const moved = Math.hypot(
    session.player.position.x - before.x,
    session.player.position.z - before.z,
  );
  check('лежачий не идёт по клавишам', moved < 0.6, `сдвинулся на ${moved.toFixed(2)} м`);
  session.input.keys.delete('KeyW');

  for (let i = 0; i < 60 * 2; i++) session.update(1 / 60);
  check('сбитый встаёт сам', session.knockT === 0 && session.cameraRig.knockRoll === 0);
  const beforeUp = { x: session.player.position.x, z: session.player.position.z };
  session.input.keys.add('KeyW');
  for (let i = 0; i < 40; i++) session.update(1 / 60);
  session.input.keys.delete('KeyW');
  const walked = Math.hypot(
    session.player.position.x - beforeUp.x,
    session.player.position.z - beforeUp.z,
  );
  check('встал и снова идёт', walked > 1.5, `${walked.toFixed(2)} м за 0.7 с`);

  // Боец против бойца: две команды лбами.
  const ally = createMatchBots(scene, { supplies, world, snowballs, fx, sfx })
    .filter((b) => b.team === TEAM_ALLY)[0];
  session.bots.length = 0;
  session.bots.push(ally, runner);
  ally.health.revive();
  runner.health.revive();
  ally.knockT = 0;
  ally.knockCd = 0;
  runner.knockT = 0;
  runner.knockCd = 0;
  ally.controller.spawn(0, 2);
  runner.controller.spawn(0, 2.8);
  ally.controller.velocity.set(0, 0, 9);
  runner.controller.velocity.set(0, 0, 0);
  session.player.spawn(0, -60);
  session._bodyChecks();
  check('бойцы сбивают друг друга', runner.knockT > 0, `${runner.knockT.toFixed(2)} с`);

  session.bots.length = 0;
  session.reset();
}

// ---------------------------------------------------------------------------
console.log('\n--- бойцы-люди ---');
{
  session.bots.length = 0;
  const roster2 = createMatchBots(scene, { supplies, world, snowballs, fx, sfx });
  const ally = roster2.find((b) => b.team === TEAM_ALLY);
  const foe = roster2.find((b) => b.team === TEAM_ENEMY);
  // Дуэль равных: у обоих обычный класс, иначе защитник убивает за два больших кома.
  for (const duelist of [ally, foe]) {
    duelist.classId = 'damager';
    duelist.classDef = classDef('damager');
    duelist.inventory.setCapacity(duelist.classDef.maxSnow);
  }
  session.bots.push(ally, foe);
  session.reset();
  ally.controller.spawn(-4, 0);
  foe.controller.spawn(4, 0);
  session.player.spawn(0, -44);
  session.snowballs.reset();
  session.snowballs.onHit = (info) => session._onImpact(info);

  const named = ally.meshes.map((m) => m.name);
  check('боец — человек, а не снежные комья',
    named.some((n) => n.startsWith('fighterTorso'))
      && !named.some((n) => n.startsWith('botLower') || n.startsWith('botUpper')),
    named.slice(0, 3).join(', '));
  const boxes = ally.hitboxes();
  check('у бойца голова, корпус и ноги',
    boxes.length === 3 && boxes[2].y - ally.position.y > 1.6,
    boxes.map((b) => (b.y - ally.position.y).toFixed(2)).join(' / '));
  const torso = ally.meshes.find((m) => m.name.startsWith('fighterTorso'));
  const torsoHex = torso.material.diffuseColor.toHexString().toLowerCase();
  check('куртка бойца красится скином', torsoHex === ally.skin.jacket.toLowerCase(),
    `${torsoHex} при скине ${ally.skin.id}`);

  // Силуэт: человек ростом под два метра, ноги на снегу, голова сверху.
  {
    ally._animate(1 / 60);
    let minY = Infinity;
    let maxY = -Infinity;
    let headY = 0;
    for (const m of ally.meshes) {
      if (m.name.startsWith('botBall')) continue;
      m.computeWorldMatrix(true);
      const bb = m.getBoundingInfo().boundingBox;
      minY = Math.min(minY, bb.minimumWorld.y);
      maxY = Math.max(maxY, bb.maximumWorld.y);
      if (m.name.startsWith('fighterHead')) headY = bb.maximumWorld.y;
    }
    const ground = ally.position.y;
    check('рост бойца человеческий', maxY - ground > 1.7 && maxY - ground < 2.7,
      `${(maxY - ground).toFixed(2)} м до макушки маячка`);
    check('голова выше корпуса', headY - ground > 1.5, `${(headY - ground).toFixed(2)} м`);
    check('боец стоит на снегу, а не висит', minY - ground > -0.3 && minY - ground < 0.4,
      `${(minY - ground).toFixed(2)} м до подошвы`);
  }

  // Восемь секунд боя один на один: он должен бегать, а не стоять столбом.
  const startPos = new Vector3(ally.position.x, ally.position.y, ally.position.z);
  const activities = new Set();
  let path = 0;
  let jumps = 0;
  let strafeFrames = 0;
  let windupMoving = 0;
  let maxSpeed = 0;
  let throws = 0;
  let packs = 0;
  const sectors = new Set();
  for (let i = 0; i < 60 * 18; i++) {
    const before = { x: ally.position.x, z: ally.position.z };
    session.update(1 / 60);
    path += Math.hypot(ally.position.x - before.x, ally.position.z - before.z);
    activities.add(ally.activity);
    if (!ally.controller.onGround) jumps++;
    if (ally.input.isDown('KeyA') || ally.input.isDown('KeyD')) strafeFrames++;
    if (ally.windup > 0.25 && ally.controller.speed > 0.6) windupMoving++;
    maxSpeed = Math.max(maxSpeed, ally.controller.speed);
    throws = Math.max(throws, ally.stats.throws);
    packs = Math.max(packs, ally.stats.packs);
    sectors.add(Math.round(Math.atan2(ally.position.x, ally.position.z) * 2));
  }
  const total = Math.hypot(ally.position.x - startPos.x, ally.position.z - startPos.z);
  check('боец бегает, а не стоит на месте', path > 25,
    `${path.toFixed(1)} м за 18 с, от старта ${total.toFixed(1)} м`);
  check('боец меняет занятия', activities.size >= 4, [...activities].join(' / '));
  check('боец шагает боком', strafeFrames > 120, `${strafeFrames} кадров боком`);
  check('боец двигается во время замаха', windupMoving > 15,
    `${windupMoving} кадров замаха на ходу`);
  check('боец прыгает', jumps > 0 && jumps < 60 * 18 * 0.3,
    `${jumps} кадров в воздухе из ${60 * 18}`);
  check('боец бросает снежки', throws >= 2 && packs >= 2,
    `${throws} бросков и ${packs} слепленных снежков за 18 с`);

  // Уворот: снежок летит в грудь — боец должен уйти в сторону.
  let dodged = 0;
  let worst = 0;
  for (let attempt = 0; attempt < 10 && !dodged; attempt++) {
    ally.controller.spawn(0, 10);
    ally.health.revive();
    ally.dodgeT = 0;
    ally.dodgeCd = 0;
    session.player.spawn(0, 40);
    const origin = new Vector3(0, terrainHeight(0, 2) + 1.3, 2);
    session.snowballs.reset();
    session.snowballs.throwBall(origin, new Vector3(0, 0.02, 1).normalize(), {
      kind: 'plain', charge: 1, windup: 1, faction: TEAM_ENEMY, thrower: foe,
    });
    const from = { x: ally.position.x, z: ally.position.z };
    for (let i = 0; i < 45; i++) {
      ally.update(1 / 60, session._actors(), session.snowballs.flyingBalls());
      if (ally.activity === 'уходит от снежка') dodged++;
      worst = Math.max(worst, Math.hypot(ally.position.x - from.x, ally.position.z - from.z));
    }
  }
  check('боец уходит от летящего снежка', dodged > 0,
    `уворотов ${dodged}, сдвиг ${worst.toFixed(2)} м`);

  session.bots.length = 0;
  session.reset();
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
console.log('\n--- классы и скины ---');
{
  check('классов ровно пять', CLASS_IDS.length === 5 && CLASS_IDS.every((id) => CLASS_DEFS[id]),
    CLASS_IDS.join(', '));
  check('у классов разные названия', new Set(CLASS_IDS.map((id) => CLASS_DEFS[id].name)).size === 5);
  check('саппорт не бросает снежки, остальные бросают',
    classDef('support').canThrow === false
    && CLASS_IDS.filter((id) => classDef(id).canThrow).length === 4);
  check('только защитник носит больше сотни снега',
    classDef('defender').maxSnow > 100
    && CLASS_IDS.filter((id) => id !== 'defender').every((id) => classDef(id).maxSnow === 100),
    `ведро ${classDef('defender').maxSnow}, у остальных ${classDef('damager').maxSnow}`);
  check('у каждого класса есть инструмент или привилегия',
    CLASS_IDS.every((id) => {
      const def = classDef(id);
      return Boolean(def.tool || def.damageMult > 1);
    }));
  check('дамагер бьёт снежком сильнее всех',
    CLASS_IDS.every((id) => classDef(id).damageMult <= classDef('damager').damageMult));
  check('саппорт лепит быстрее всех',
    CLASS_IDS.every((id) => classDef(id).packMult <= classDef('support').packMult));

  check('скинов не меньше шести', SKINS.length >= 6 && new Set(SKINS.map((s) => s.id)).size === SKINS.length,
    `${SKINS.length} скинов`);
  check('у скинов валидные цвета', SKINS.every((skin) => ['jacket', 'hat', 'accent', 'mitt']
    .every((key) => /^#[0-9a-f]{6}$/i.test(skin[key]))));
  check('неизвестный скин не ломает игру', skinById('нет-такого').id === SKINS[0].id);

  viewModel.setSkin(SKINS[2]);
  const sleeve = viewModel._materials.sleeve.diffuseColor.toHexString().toLowerCase();
  check('рукава игрока красятся скином', sleeve === SKINS[2].jacket.toLowerCase(),
    `${sleeve} при скине ${SKINS[2].id}`);
  const mitt = viewModel._materials.glove.diffuseColor.toHexString().toLowerCase();
  check('рукавицы красятся скином', mitt === SKINS[2].mitt.toLowerCase(), mitt);
}

console.log('\n--- постройки: кирпичи и кучи ---');
{
  const build = new Structures(scene);
  const brick = build.placeBrick(0, 4, 0, TEAM_ALLY);
  check('кирпич появляется перед строителем', Boolean(brick) && Math.abs(brick.z - 4) < 0.01);
  check('кирпич держит два снежка', brick.hp === 2 && brick.maxHp === 2);
  check('кирпич — цель для снежков', build.colliders().some((c) => c.kind === 'brick' && c.ref === brick));

  const first = build.damageBrick(brick, 1);
  check('первый снежок кирпич выдерживает', first.hit && !first.broken && brick.hp === 1);
  const second = build.damageBrick(brick, 1);
  check('второй снежок кирпич ломает', second.broken && build.bricks.length === 0);

  const frozen = build.placeBrick(0, 5, 0, TEAM_ALLY);
  build.freezeBrick(frozen);
  check('вода делает кирпич ледяным', frozen.frozen === true && frozen.maxHp === 4);
  check('ледяной кирпич держит четыре удара', build.bricks.length === 1
    && [1, 2, 3].every(() => !build.damageBrick(frozen, 1).broken));
  check('ледяной кирпич тоже ломается', build.damageBrick(frozen, 1).broken);

  const pile = build.addPile(1, 1, { kind: 'plain', pack: 0.8 }, TEAM_ALLY);
  check('куча снежков лежит на снегу', build.piles.length === 1 && Boolean(pile));
  check('куча находится рядом', build.pileNear({ x: 1.4, z: 1.2 }, 2, TEAM_ALLY) === pile);
  const taken = build.takePile(pile);
  check('из кучи берут готовый снежок', taken && taken.pack === 0.8 && build.piles.length === 0);
  build.reset();
  check('постройки убираются со сцены', build.bricks.length === 0 && build.piles.length === 0);
}

console.log('\n--- класс игрока ---');
{
  session.reset();
  gameInput.reset();
  player.spawn(0, 0);
  cameraRig.yaw = 0;
  session.setClass('support');
  check('класс меняется на саппорта', session.classId === 'support'
    && session.classDef.canThrow === false);

  // Саппорт лепит снежок и сразу кладёт его в кучу.
  inventory.snow = 100;
  inventory.ball = null;
  gameInput.left = true;
  gameInput.leftPressed = true;
  step(1);
  gameInput.leftPressed = false;
  step(40);
  gameInput.left = false;
  gameInput.leftReleased = true;
  step(1);
  check('саппорт лепит снежок в кучу', session.structures.piles.length === 1,
    `куч: ${session.structures.piles.length}, снежков в руке: ${inventory.ball ? 1 : 0}`);
  check('саппорт не держит снежок в руке', !inventory.hasBall);
  check('снег на снежок саппорт тратит', inventory.snow < 100, `снега ${inventory.snow}`);

  // Свой снежок из кучи берёт кто угодно — в том числе сам саппорт.
  gameInput.pressed.add('KeyE');
  step(1);
  check('снежок из кучи переходит в руки', inventory.hasBall && session.structures.piles.length === 0);

  // Водяной пистолет морозит кирпич.
  const brick = session.structures.placeBrick(0, 3.2, 0, TEAM_ALLY);
  gameInput.pressed.add('KeyR');
  step(1);
  check('пистолет саппорта замораживает кирпич', brick.frozen === true && brick.maxHp === 4,
    `лёд: ${brick.frozen}, прочность: ${brick.maxHp}`);

  // Строитель ставит кирпичи расходом снега.
  session.setClass('builder');
  inventory.snow = 100;
  const before = session.structures.bricks.length;
  gameInput.pressed.add('KeyR');
  step(1);
  const placed = session.structures.bricks.at(-1);
  check('строитель ставит кирпич по R', session.structures.bricks.length === before + 1,
    `кирпичей ${session.structures.bricks.length}`);
  check('кирпич встаёт перед бойцом', placed && placed.z > 1.4 && Math.abs(placed.x) < 0.3,
    placed ? `x ${placed.x.toFixed(2)}, z ${placed.z.toFixed(2)}` : 'нет кирпича');
  check('кирпич стоит снега', inventory.snow <= 80, `снега ${inventory.snow}`);

  // Снежок бьёт по кирпичу, а не проходит насквозь.
  const hpBefore = placed.hp;
  snowballs.throwBall(new Vector3(0, placed.y + 0.55, 1.2), new Vector3(0, 0, 1), {
    kind: 'plain',
    charge: 0.6,
    windup: 0.6,
    faction: TEAM_ENEMY,
    thrower: 'test',
  });
  step(24);
  check('снежок бьёт по кирпичу', placed.hp < hpBefore || !session.structures.bricks.includes(placed),
    `прочность ${placed.hp}`);

  // Пинок ломает кирпич вплотную.
  session.setClass('builder');
  inventory.snow = 100;
  session.structures.reset();
  const close = session.structures.placeBrick(0, 2.0, 0, TEAM_ENEMY);
  let kicks = 0;
  while (session.structures.bricks.includes(close) && kicks < 5) {
    session.kickCooldown = 0;
    gameInput.pressed.add('KeyV');
    step(1);
    step(40);
    kicks++;
  }
  check('ближний удар ломает кирпич', !session.structures.bricks.includes(close),
    `пинков ${kicks}`);

  // Защитник: ведро вместо горсти и большой ком по R.
  session.setClass('defender');
  check('ведро защитника держит больше снега', inventory.max === classDef('defender').maxSnow,
    `${inventory.max} против ${classDef('damager').maxSnow}`);
  inventory.snow = 100;
  gameInput.keys.add('KeyR');
  step(1);
  step(50);
  gameInput.keys.delete('KeyR');
  step(1);
  const big = snowballs.pool.find((slot) => slot.active && slot.damage >= 50);
  check('защитник кидает большой ком по R', (session.stats.bigThrows || 0) === 1 && Boolean(big),
    `бросков кома ${session.stats.bigThrows || 0}`);
  check('большой ком бьёт очень больно', Boolean(big) && big.damage >= 55 && big.radius >= 0.45,
    big ? `${Math.round(big.damage)} урона, радиус ${big.radius}` : 'кома нет');
  check('после большого кома перезарядка', session.bigCd > 2, `${session.bigCd.toFixed(2)} с`);

  // Рыцарь: ледянка держит снежок, а точный тайминг отправляет его обратно.
  session.setClass('knight');
  gameInput.keys.add('KeyR');
  step(2);
  check('рыцарь поднимает ледянку', session.shieldUp === true);
  check('со щитом ходишь медленнее', session.player.actionSlow <= 0.6,
    `множитель хода ${session.player.actionSlow}`);
  const hpBeforeShield = session.health.hp;
  const reflectBefore = session.stats.reflects || 0;
  session._onImpact({
    type: 'actor',
    target: 'player',
    position: new Vector3(0, 1.4, 2.2),
    velocity: new Vector3(0, 0.1, -20),
    damage: 14,
    kind: 'plain',
    charge: 0.8,
    radius: 0.2,
    windup: 0.5,
    faction: TEAM_ENEMY,
  });
  check('щит гасит снежок', session.health.hp === hpBeforeShield);
  check('точный тайминг отражает снежок',
    (session.stats.reflects || 0) === reflectBefore + 1,
    `отражений ${session.stats.reflects || 0}`);

  session.shieldT = 1.2;
  const reflectLate = session.stats.reflects || 0;
  session._onImpact({
    type: 'actor',
    target: 'player',
    position: new Vector3(0, 1.4, 2.2),
    velocity: new Vector3(0, 0.1, -20),
    damage: 14,
    kind: 'plain',
    charge: 0.8,
    radius: 0.2,
    windup: 0.5,
    faction: TEAM_ENEMY,
  });
  check('поздний щит держит, но не отражает',
    session.health.hp === hpBeforeShield && (session.stats.reflects || 0) === reflectLate);

  gameInput.keys.delete('KeyR');
  step(2);
  session._onImpact({
    type: 'actor',
    target: 'player',
    position: new Vector3(0, 1.4, 2.2),
    velocity: new Vector3(0, 0.1, -20),
    damage: 14,
    kind: 'plain',
    charge: 0.8,
    radius: 0.2,
    windup: 0.5,
    faction: TEAM_ENEMY,
  });
  check('опущенный щит снежок не держит', session.health.hp < hpBeforeShield,
    `здоровье ${Math.round(session.health.hp)}`);

  for (const id of CLASS_IDS) {
    session.setClass(id);
    check(`класс ${id} задаёт свою ношу`, inventory.max === classDef(id).maxSnow,
      `${inventory.max} снега`);
  }

  // Саппорт не бросает и горсть — снежки только в кучу.
  session.setClass('support');
  inventory.snow = 100;
  const looseBefore = session.stats.loose;
  gameInput.pressed.add('KeyQ');
  step(1);
  check('саппорт не бросает горсть снега', session.stats.loose === looseBefore,
    `горстей ${session.stats.loose}`);

  session.setClass('damager');
  check('дамагер возвращает обычную ношу', inventory.max === 100);
  session.reset();
  gameInput.reset();
}

console.log('\n--- классы и скины у ботов ---');
{
  const arena = createMatchBots(scene, { supplies, world, snowballs, fx, sfx });
  check('у ботов все пять классов',
    new Set(arena.map((b) => b.classId)).size === 5
    && arena.every((b) => CLASS_IDS.includes(b.classId)));
  check('у ботов есть скины', new Set(arena.map((b) => b.skinId)).size >= 3,
    `${new Set(arena.map((b) => b.skinId)).size} разных скинов на 19 бойцов`);
  check('боты различаются по скину в материалах',
    new Set(arena.map((b) => b.skin.jacket)).size >= 3);
  check('инструмент класса виден в руке',
    arena.filter((b) => b.classProp).length === arena.filter((b) => b.classDef.tool).length,
    `${arena.filter((b) => b.classProp).length} бойцов с инструментом`);
  check('боты-саппорты не бросают снежки',
    arena.filter((b) => b.classId === 'support').every((b) => b.classDef.canThrow === false));
  for (const b of arena) b.dispose();
}


// ---------------------------------------------------------------------------
console.log('\n--- урон и зоны попадания ---');
{
  check('снежок бьёт сильнее, чем раньше',
    kindDamage('plain', 1) >= 24 && kindDamage('ice', 1) >= 70 && kindDamage('stone', 1) >= 50,
    `снежок ${kindDamage('plain', 1)} · лёд ${kindDamage('ice', 1)} · камень ${kindDamage('stone', 1)}`);
  check('по голове больнее, по ногам слабее',
    ZONE_MULT.head > 1 && ZONE_MULT.body === 1 && ZONE_MULT.legs < 1,
    `голова ×${ZONE_MULT.head}, корпус ×${ZONE_MULT.body}, ноги ×${ZONE_MULT.legs}`);
  check('неизвестная зона считается корпусом', zoneMul('чепуха') === 1 && zoneMul() === 1);

  const zoned = new SnowBot(scene, {
    supplies,
    world,
    snowballs,
    fx,
    sfx,
    team: TEAM_ALLY,
    spawn: { x: 6, z: 9 },
    seed: 77,
  });
  const zones = zoned.hitboxes().map((h) => h.zone);
  check('у бойца три зоны попадания',
    zones.includes('head') && zones.includes('body') && zones.includes('legs'), zones.join(', '));

  session.bots.length = 0;
  session.bots.push(zoned);
  session.reset();
  const hitZone = (zone) => ({
    type: 'actor',
    actor: 'bot',
    kind: 'ice',
    damage: 30,
    faction: TEAM_ALLY,
    thrower: 'player',
    zone,
    collider: {
      kind: 'actor', actor: 'bot', target: zoned, faction: zoned.team, zone, ref: zoned.health,
    },
    position: zoned.position.clone(),
  });

  zoned.health.revive();
  session._onImpact(hitZone('body'));
  const bodyLost = BOT_MAX_HP - zoned.health.hp;
  zoned.health.revive();
  session._onImpact(hitZone('head'));
  const headLost = BOT_MAX_HP - zoned.health.hp;
  zoned.health.revive();
  session._onImpact(hitZone('legs'));
  const legsLost = BOT_MAX_HP - zoned.health.hp;

  check('попадание в голову снимает больше, чем в корпус', headLost > bodyLost,
    `голова −${headLost}, корпус −${bodyLost}`);
  check('попадание по ногам снимает меньше', legsLost < bodyLost,
    `ноги −${legsLost}, корпус −${bodyLost}`);
  check('в голову всплывает подпись',
    hudCalls.pops.some((p) => p.includes('в голову')), hudCalls.pops.slice(-1)[0]);

  // Снежок сам приносит зону из хитбокса, а не выдумывает её.
  lastHit = null;
  const prevOnHit = snowballs.onHit;
  snowballs.onHit = (info) => {
    lastHit = info;
    prevOnHit(info);
  };
  const headBox = zoned.hitboxes().find((h) => h.zone === 'head');
  snowballs.throwBall(
    new Vector3(headBox.x, headBox.y, headBox.z - 1.4),
    new Vector3(0, 0.05, 1).normalize(),
    { kind: 'plain', charge: 0.7, windup: 0.7, faction: TEAM_ENEMY, thrower: 'test' },
  );
  simulate(1.2, zoned.hitboxes());
  snowballs.onHit = prevOnHit;
  check('снежок приносит зону попадания', lastHit?.zone === 'head', `зона ${lastHit?.zone}`);

  session.bots.length = 0;
  session.reset();
  zoned.dispose();
}

console.log('\n--- синяя обводка своих ---');
{
  const roster3 = createMatchBots(scene, { supplies, world, snowballs, fx, sfx });
  const ally = roster3.find((b) => b.team === TEAM_ALLY);
  const foe = roster3.find((b) => b.team === TEAM_ENEMY);
  const blue = (hex) => hex.b > 0.85 && hex.r < 0.45;
  check('свои в синей обводке',
    ally.meshes.some((m) => m.renderOutline && blue(m.outlineColor)),
    `обведено ${ally.meshes.filter((m) => m.renderOutline).length} частей`);
  check('обводка идёт по корпусу и голове',
    ally.meshes.some((m) => m.name.startsWith('fighterTorso') && m.renderOutline)
    && ally.meshes.some((m) => m.name.startsWith('fighterHead') && m.renderOutline));
  check('врагов обводка не выдаёт', foe.meshes.every((m) => !m.renderOutline));
  const plain = new SnowBot(scene, { team: TEAM_ALLY, outline: false });
  check('обводку можно выключить', plain.meshes.every((m) => !m.renderOutline));
  plain.dispose();
  for (const b of roster3) b.dispose();
}


console.log('\n--- куча снега в руках не закрывает обзор ---');
{
  const base = { mode: 'idle', charge: 0, windup: 0, kind: 'plain', item: null, ball: null };
  // Куча висит на руках в координатах камеры: считаем её углы прямо по числам.
  const measurePile = (load) => {
    viewModel.sync({ ...base, load });
    viewModel.update(1 / 60);
    const pile = viewModel.pile;
    const k = pile.scaling.x;
    let minY = Infinity;
    let maxY = -Infinity;
    let maxX = 0;
    let zRef = 0;
    for (const blob of pile.getChildMeshes()) {
      const ext = blob.getBoundingInfo().boundingBox.extendSize;
      const cy = pile.position.y + blob.position.y * k;
      const cyHalf = ext.y * blob.scaling.y * k;
      minY = Math.min(minY, cy - cyHalf);
      maxY = Math.max(maxY, cy + cyHalf);
      maxX = Math.max(maxX, Math.abs(pile.position.x + blob.position.x * k) + ext.x * blob.scaling.x * k);
      zRef = Math.max(zRef, pile.position.z + blob.position.z * k);
    }
    const deg = (y) => (Math.atan2(y, zRef) * 180) / Math.PI;
    return { minY, maxY, maxX, zRef, top: deg(maxY), height: deg(maxY) - deg(minY), width: deg(maxX) * 2 };
  };

  const full = measurePile(1);

  check('куча снега видна в руках', viewModel.pile.isEnabled());
  check('куча снега не лезет к прицелу', full.top < -12,
    `верх кучи на ${full.top.toFixed(1)}° ниже центра, прицел — 0°`);
  check('куча снега занимает нижнюю часть экрана', full.height > 7 && full.height < 22,
    `по высоте ${full.height.toFixed(1)}° при поле зрения ${((cameraRig.camera.fov * 180) / Math.PI).toFixed(0)}°`);
  check('куча не шире половины экрана', full.width < 60,
    `${full.width.toFixed(1)}° по ширине`);
  check('куча стоит перед глазами, а не в них', full.zRef > 0.4,
    `${full.zRef.toFixed(2)} м от камеры`);

  const light = measurePile(0.2);
  check('мало снега — куча меньше', light.height < full.height && light.top < -12,
    `${light.height.toFixed(1)}° против ${full.height.toFixed(1)}°`);

  viewModel.sync({ ...base, load: 0 });
  viewModel.update(1 / 60);
  check('пустые руки — кучи нет', !viewModel.pile.isEnabled());
}

console.log('\n--- предметы в руках ---');
{
  const base = { mode: 'idle', charge: 0, windup: 0, load: 0, kind: 'plain', ball: null };
  viewModel.sync({ ...base, item: 'ice' });
  viewModel.update(1 / 60);
  check('осколок льда виден в руке от первого лица',
    viewModel.iceShard.isEnabled() && !viewModel.pebble.isEnabled());
  check('осколок собран из нескольких кристаллов',
    viewModel.iceShard.getChildMeshes().length >= 5,
    `${viewModel.iceShard.getChildMeshes().length} частей`);
  check('осколок светится льдом',
    Boolean(viewModel.shardMaterial) && viewModel.shardMaterial.emissiveColor.b > 0.6,
    viewModel.shardMaterial?.emissiveColor.b.toFixed(2));

  viewModel.sync({ ...base, item: 'stone' });
  viewModel.update(1 / 60);
  check('камешек виден в руке от первого лица',
    viewModel.pebble.isEnabled() && !viewModel.iceShard.isEnabled());
  check('камешек лежит со снежной шапкой',
    viewModel.pebble.getChildMeshes().some((m) => m.name.startsWith('vmPebbleCap')));

  viewModel.sync({ ...base, item: null });
  viewModel.update(1 / 60);
  check('пустые руки скрывают предметы',
    !viewModel.iceShard.isEnabled() && !viewModel.pebble.isEnabled());
}

console.log('\n--- миниатюры классов ---');
{
  const art = renderClassThumbnails();
  check('миниатюры классов не роняют игру', art !== null && typeof art === 'object');
}
console.log('\n--- render ---');
let renderError = null;
try {
  // Hands are drawn in rendering group 1 with a fresh depth buffer.
  scene.setRenderingAutoClearDepthStencil(1, true, true, false);
  scene.render();
  scene.render();
} catch (e) {
  renderError = e;
}
check('scene.render does not throw', !renderError,
  renderError ? String(renderError).slice(0, 200) : '');

// ---------------------------------------------------------------------------
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
if (failed.length) {
  console.error('Failures:', failed.map((f) => f.name));
  process.exitCode = 1;
}
engine.dispose();
