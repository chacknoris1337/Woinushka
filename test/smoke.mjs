// Headless smoke test: builds the world with Babylon's NullEngine and simulates
// gameplay to catch API/runtime errors without a browser.
// Run with: node test/smoke.mjs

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

const { NullEngine, Scene, Vector3, DirectionalLight, HemisphericLight } = await import('@babylonjs/core');

const { createTerrain, terrainHeight } = await import('../src/world/terrain.js');
const { createSky } = await import('../src/world/sky.js');
const { createScenery } = await import('../src/world/scenery.js');
const { Player } = await import('../src/entities/player.js');
const { SnowFx } = await import('../src/fx/snowFx.js');
const { Sfx } = await import('../src/fx/audio.js');
const { SnowmanField, TARGET_CLEARINGS } = await import('../src/gameplay/targets.js');
const { SnowballSystem } = await import('../src/gameplay/snowballs.js');
const { SNOWBALL_TYPES } = await import('../src/gameplay/snowballTypes.js');
const { ThirdPersonCamera } = await import('../src/camera/thirdPersonCamera.js');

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
check('terrain mesh created', terrain && terrain.getTotalVertices() > 10000, `${terrain?.getTotalVertices()} verts`);

const heights = [terrainHeight(0, 0), terrainHeight(30, 12), terrainHeight(-80, 60)];
check('terrain height is finite', heights.every(Number.isFinite), heights.map((h) => h.toFixed(2)).join(', '));
check('spawn plateau is flat', Math.abs(terrainHeight(0, 0) - terrainHeight(3, -2)) < 0.4);

const sky = createSky(scene, sunDirection.scale(-1));
check('sky built', !!sky.dome && !!sky.snow);

const scenery = createScenery(scene, null, { clearings: TARGET_CLEARINGS });
check('trees placed', scenery.treeCount > 60, `${scenery.treeCount} trees`);
check('rocks placed', scenery.rockCount > 10, `${scenery.rockCount} rocks`);
check('mounds placed', scenery.mounds.length >= 10, `${scenery.mounds.length} mounds`);
check('colliders registered', scenery.circles.length > 50 && scenery.boxes.length > 10,
  `${scenery.circles.length} circles / ${scenery.boxes.length} boxes`);

// ---------------------------------------------------------------------------
console.log('\n--- fx / targets ---');
const fx = new SnowFx(scene);
const sfx = new Sfx();
let lastEvent = null;
const targets = new SnowmanField(scene, null, fx, sfx, (e) => { lastEvent = e; });
check('10 snowmen spawned', targets.targets.length === 10, `${targets.targets.length}`);
check('snowmen stand on terrain',
  targets.targets.every((t) => Math.abs(t.mesh.position.y - terrainHeight(t.x, t.z)) < 1.0));

// ---------------------------------------------------------------------------
console.log('\n--- player ---');
const player = new Player(scene, null);
player.spawn(0, 0);
check('player spawned at ground level', Math.abs(player.position.y - terrainHeight(0, 0)) < 0.01,
  player.position.y.toFixed(3));

const world = { circles: scenery.circles, boxes: scenery.boxes };
const fakeInput = {
  keys: new Set(),
  pressed: new Set(),
  isDown(code) { return this.keys.has(code); },
  wasPressed(code) { return this.pressed.has(code); },
  takeLook() { return { x: 0, y: 0 }; },
};
const cameraDir = new Vector3(0, 0, 1);

// Walk forward for two seconds.
fakeInput.keys.add('KeyW');
for (let i = 0; i < 120; i++) player.update(1 / 60, fakeInput, 0, world, cameraDir);
fakeInput.keys.delete('KeyW');
check('player walks forward', player.position.z > 5, `z = ${player.position.z.toFixed(2)}`);
check('player stays on terrain', Math.abs(player.position.y - terrainHeight(player.position.x, player.position.z)) < 0.05);

// Jump.
fakeInput.pressed.add('Space');
player.update(1 / 60, fakeInput, 0, world, cameraDir);
fakeInput.pressed.clear();
check('jump gives vertical velocity', player.velocity.y > 0 || !player.onGround, `vy = ${player.velocity.y.toFixed(2)}`);
for (let i = 0; i < 200; i++) player.update(1 / 60, fakeInput, 0, world, cameraDir);
check('player lands again', player.onGround, `y = ${player.position.y.toFixed(2)}`);

// Charge pose + held snowball.
player.charging = true;
player.setHeldSnowball(0.3, 1);
for (let i = 0; i < 30; i++) player.update(1 / 60, fakeInput, 0, world, cameraDir);
check('held snowball visible while charging', player.heldSnowball.isEnabled());
check('arm raised while charging', player.armPivotR.rotation.x < -1.0,
  player.armPivotR.rotation.x.toFixed(2));
player.charging = false;
player.setHeldSnowball(0);

// Camera.
const cameraRig = new ThirdPersonCamera(scene);
for (let i = 0; i < 30; i++) cameraRig.update(1 / 60, player.position, fakeInput, false);
check('camera direction normalised', Math.abs(cameraRig.direction.length() - 1) < 0.001);
check('camera stays above terrain',
  cameraRig.camera.position.y > terrainHeight(cameraRig.camera.position.x, cameraRig.camera.position.z),
  cameraRig.camera.position.y.toFixed(2));

// Collision: shove the player into the nearest tree.
const tree = scenery.circles[0];
player.position.set(tree.x, terrainHeight(tree.x, tree.z), tree.z);
player.velocity.set(0, 0, 0);
player._resolveCollisions(world);
const treeDist = Math.hypot(player.position.x - tree.x, player.position.z - tree.z);
check('player pushed out of tree', treeDist >= tree.radius + 0.4, treeDist.toFixed(2));

// ---------------------------------------------------------------------------
console.log('\n--- snowballs ---');
let hitCount = 0;
let killCount = 0;
let points = 0;
const snowballs = new SnowballSystem(scene, fx, sfx, world, targets, (result) => {
  hitCount += 1;
  points += result.points;
  if (result.killed) killCount += 1;
});

function simulate(seconds) {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    snowballs.update(1 / 60);
    targets.update(1 / 60);
    fx.update(1 / 60);
  }
}

// Aim straight at the central snowman from 6 units away.
const centre = targets.targets[1];
check('direct hit test on snowman', !!targets.hitTest(new Vector3(centre.x, centre.baseY + 1.2, centre.z), 0.31));
const origin = new Vector3(centre.x, centre.baseY + 1.4, centre.z - 6);
const dir = new Vector3(0, 0.02, 1).normalize();
snowballs.throwBall(origin, dir, 1, 0);
simulate(1.2);
check('snowball hits a snowman', hitCount === 1, `hits=${hitCount}`);
check('hit awards points', points > 0, `${points} pts`);

// Keep hitting until the snowman dies.
for (let shot = 0; shot < 8 && killCount === 0; shot++) {
  snowballs.throwBall(new Vector3(centre.x, centre.baseY + 1.2, centre.z - 5), dir, 1, 1);
  simulate(1.0);
}
check('snowman can be destroyed', killCount >= 1, `${killCount} kill(s), last event: ${lastEvent?.type}`);
check('destroyed snowman hides', targets.targets.some((t) => !t.alive));

// All three snowball types fly and land.
for (let typeIndex = 0; typeIndex < SNOWBALL_TYPES.length; typeIndex++) {
  const slot = snowballs.throwBall(new Vector3(0, 3, 0), new Vector3(0.2, 0.55, 1).normalize(), 0.6, typeIndex);
  simulate(1.6);
  check(`type "${SNOWBALL_TYPES[typeIndex].name}" lands`, !slot.active, `radius=${slot.radius.toFixed(2)}`);
}

// Preview dots render on a normal arc.
snowballs.updatePreview(new Vector3(0, 2, 0), new Vector3(0, 0.35, 1).normalize(), 0.8, 0, true);
const enabledDots = snowballs.previewDots.filter((d) => d.isEnabled()).length;
check('trajectory preview shows dots', enabledDots > 4, `${enabledDots} dots`);
snowballs.updatePreview(new Vector3(0, 2, 0), new Vector3(0, 0.35, 1), 0.8, 0, false);
check('preview hides again', snowballs.previewDots.every((d) => !d.isEnabled()));


// Preview arc must land close to the real snowball.
{
  const previewOrigin = new Vector3(-4, 2.5, 10);
  const previewDir = new Vector3(0.05, 0.45, 1).normalize();
  snowballs.updatePreview(previewOrigin, previewDir, 0.75, 0, true);
  const dots = snowballs.previewDots.filter((d) => d.isEnabled());
  const predicted = dots[dots.length - 1].position.clone();

  let landed = null;
  const originalResolve = snowballs._resolveImpact.bind(snowballs);
  snowballs._resolveImpact = (slot, kind) => {
    landed = slot.mesh.position.clone();
    return originalResolve(slot, kind);
  };
  snowballs.throwBall(previewOrigin, previewDir, 0.75, 0);
  simulate(4);
  snowballs._resolveImpact = originalResolve;
  const error = landed ? Vector3.Distance(landed, predicted) : 999;
  check('preview matches the real throw', error < 1.2, `${error.toFixed(2)} m off`);
  snowballs.updatePreview(previewOrigin, previewDir, 0.75, 0, false);
}

// Footprints / splats.
fx.footprint(new Vector3(2, terrainHeight(2, 2), 2), 0, 1);
const print = fx.footprints.items[0];
check('footprint decal placed', print.mesh.isEnabled() && print.mesh.position.y > terrainHeight(2, 2));
fx.splat(new Vector3(3, 0, 3), 1);
check('splat decal placed', fx.splats.items[0].mesh.isEnabled());
for (let i = 0; i < 60 * 25; i++) fx.update(1 / 60);
check('decals fade out', !fx.splats.items[0].mesh.isEnabled(), 'after 25s');

// Respawn behaviour.
for (let i = 0; i < 60 * 8; i++) targets.update(1 / 60);
check('snowmen respawn', targets.aliveCount === targets.targets.length, `${targets.aliveCount}/${targets.targets.length}`);


// ---------------------------------------------------------------------------
console.log('\n--- game session ---');

const { GameSession } = await import('../src/gameplay/gameSession.js');

const hudCalls = { hits: [], toasts: [], types: [], snow: 0, active: false };
const hudStub = {
  show() { hudCalls.active = true; },
  hide() { hudCalls.active = false; },
  setType(i) { hudCalls.types.push(i); },
  setSnow(v) { hudCalls.snow = v; },
  setStats() {},
  setCharge() {},
  setAiming() {},
  setPauseStats() {},
  hit(points, result) { hudCalls.hits.push({ points, result }); },
  toast(text) { hudCalls.toasts.push(text); },
  update() {},
  showLockHint() {},
};

function makeFakeInput() {
  return {
    active: false,
    locked: true,
    left: false,
    right: false,
    leftPressed: false,
    leftReleased: false,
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
    },
    endFrame() {
      this.pressed.clear();
      this.leftPressed = false;
      this.leftReleased = false;
    },
  };
}

const gameInput = makeFakeInput();
targets.reset();
snowballs.reset();
player.spawn(0, 0);
cameraRig.yaw = 0;
cameraRig.pitch = 0.22;
cameraRig._initialised = false;

const session = new GameSession({
  input: gameInput,
  player,
  cameraRig,
  snowballs,
  targets,
  fx,
  sfx,
  hud: hudStub,
  scenery,
  world,
});

session.begin();
check('session starts', session.active && gameInput.active && hudCalls.active);

// --- charging ---
gameInput.left = true;
gameInput.leftPressed = true;
session.update(1 / 60);
check('LMB starts sculpting', session.state.charging && player.charging);
const snowAtStart = session.state.snow;

for (let i = 0; i < 100; i++) {
  session.update(1 / 60);
  gameInput.endFrame();
}
check('charge fills up', session.state.charge > 0.97, session.state.charge.toFixed(2));
check('packing eats snow', session.state.snow < snowAtStart - 20,
  `${snowAtStart.toFixed(0)} → ${session.state.snow.toFixed(0)}`);
check('snowball grows in hand', player.heldSnowball.isEnabled() && player.snowballRadius > 0.2,
  `r=${player.snowballRadius.toFixed(2)}`);
check('trajectory preview is drawn while sculpting', snowballs.previewDots.some((d) => d.isEnabled()));

// --- throwing ---
gameInput.left = false;
gameInput.leftReleased = true;
session.update(1 / 60);
check('release throws the snowball', session.state.throws === 1 && !session.state.charging,
  `throws=${session.state.throws}`);
check('hand is empty after the throw', !player.heldSnowball.isEnabled());

for (let i = 0; i < 120; i++) {
  session.update(1 / 60);
}

// Aiming is ballistic: sweep the camera pitch until the arc reaches a snowman.
let hitsBeforeSweep = session.state.hits;
for (let pitch = -0.02; pitch <= 0.42 && session.state.hits === hitsBeforeSweep; pitch += 0.02) {
  cameraRig.pitch = pitch;
  cameraRig.update(1 / 60, player.position, gameInput, false);
  session.state.charging = true;
  session.state.charge = 1;
  session.throwSnowball();
  for (let i = 0; i < 120; i++) session.update(1 / 60);
}
check('thrown snowball hits a snowman', session.state.hits > hitsBeforeSweep,
  `hits=${session.state.hits}, pitch=${cameraRig.pitch.toFixed(2)}`);
check('hit is reported to the HUD', hudCalls.hits.length > 0,
  `popup=${hudCalls.hits[0]?.points}`);
check('score grows on hit', session.state.score > 0, `${session.state.score} pts`);

// --- scooping ---
session.state.snow = 8;
gameInput.keys.add('KeyF');
for (let i = 0; i < 30; i++) session.update(1 / 60);
check('F scoops snow', session.state.snow > 30, session.state.snow.toFixed(0));
check('scooping pose is active', player.scooping);
gameInput.keys.delete('KeyF');
session.update(1 / 60);
check('scooping stops on release', !session.state.scooping);

// --- type switching ---
gameInput.pressed.add('KeyQ');
session.update(1 / 60);
gameInput.endFrame();
check('Q cycles snowball type', session.state.typeIndex === 1, `type=${session.state.typeIndex}`);
check('HUD type chip updated', hudCalls.types[hudCalls.types.length - 1] === 1);
gameInput.pressed.add('Digit1');
session.update(1 / 60);
gameInput.endFrame();
check('number keys pick a type', session.state.typeIndex === 0);

// --- out of snow auto throw ---
session.state.snow = 13;
gameInput.left = true;
gameInput.leftPressed = true;
session.update(1 / 60);
const throwsBeforeDry = session.state.throws;
for (let i = 0; i < 240; i++) session.update(1 / 60);
check('empty hands throw automatically', session.state.throws > throwsBeforeDry && !session.state.charging,
  `snow=${session.state.snow.toFixed(1)} throws=${session.state.throws}`);
check('dry-snow warning shown', hudCalls.toasts.some((t) => t.includes('Снег закончился')));
gameInput.left = false;

// --- pause / resume ---
session.pause();
check('pause freezes session', !session.active && !gameInput.active && !session.state.charging);
check('pause hides the held snowball', !player.heldSnowball.isEnabled());
gameInput.leftPressed = true;
session.update(1 / 60);
check('no updates while paused', !session.state.charging);
session.resume();
check('resume reactivates', session.active && gameInput.active);

// --- reset ---
session.state.score = 500;
session.state.kills = 3;
session.reset();
check('reset clears the run', session.state.score === 0 && session.state.kills === 0);
check('reset heals the snowmen', targets.aliveCount === targets.targets.length);
check('reset returns the player to spawn', Math.abs(player.position.x) < 0.01 && Math.abs(player.position.z) < 0.01);

// ---------------------------------------------------------------------------
console.log('\n--- render ---');
let renderError = null;
try {
  scene.render();
  scene.render();
} catch (e) {
  renderError = e;
}
check('scene.render does not throw', !renderError, renderError ? String(renderError).slice(0, 160) : '');

// ---------------------------------------------------------------------------
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
if (failed.length) {
  console.error('Failures:', failed.map((f) => f.name));
  process.exitCode = 1;
}
engine.dispose();
