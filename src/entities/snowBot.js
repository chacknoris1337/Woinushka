// Снеговик-боец: тестовый бот, который умеет всё то же, что и игрок.
//
// Он грест снег (F), лепит снежок (ЛКМ), отводит руку на замах и бросает,
// швыряет горсть снега в лицо (Q), пинает глыбы льда (V), подбирает осколки
// и камешки (E), бегает, прыгает через коряги и — главное — получает урон
// от снежков, рассыпается и через несколько секунд возрождается.
//
// Логика нарочно простая: цель (goal) выбирается раз в несколько секунд,
// дальше бот идёт к ней через тот же PlayerController, что и игрок.

import {
  Color3,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { clamp, damp, dampAngle, mulberry32 } from '../core/mathutil.js';
import { PlayerController } from './player.js';
import { SnowInventory } from '../gameplay/inventory.js';
import { Health } from '../gameplay/health.js';
import {
  BOT_MAX_HP,
  BOT_RESPAWN,
  KICK_COOLDOWN,
  KICK_DAMAGE,
  KICK_RANGE,
} from '../gameplay/combat.js';
import {
  ITEM_SNOW,
  PACK_TIME,
  SCOOP_RATE,
  SNOW_KINDS,
  WINDUP_TIME,
  kindSpeed,
} from '../gameplay/snowballKinds.js';
import { terrainHeight } from '../world/terrain.js';
import {
  TEAM_ALLY,
  TEAM_COLORS,
  TEAM_ENEMY,
} from '../gameplay/teams.js';

/** Сколько снега бот набирает, прежде чем лепить. */
const SNOW_TARGET = 76;
/** Плотность кома, которую он лепит. */
const PACK_GOAL = 0.85;
/** Дальше этого — сначала сближение. */
const ENGAGE_RANGE = 48;
/** Дальше этого — сначала сближается, чтобы бой был обоюдным. */
const KEEP_RANGE = 24;
/** Ближе этого — отходит спиной, не прекращая целиться. */
const CLOSE_RANGE = 8;
/** Сколько снега уходит на горсть в лицо. */
const LOOSE_SNOW = 5;
/** Пауза между попытками добыть лёд. */
const ITEM_COOLDOWN = 9;

const SPAWN = { x: 1, z: 3.4 };

/** Ввод бота: тот же интерфейс, что у игрока (isDown / wasPressed). */
class BotInput {
  constructor() {
    this.keys = new Set();
    this.pressed = new Set();
  }

  isDown(code) {
    return this.keys.has(code);
  }

  wasPressed(code) {
    return this.pressed.has(code);
  }

  set(code, on) {
    if (on) this.keys.add(code);
    else this.keys.delete(code);
  }

  press(code) {
    this.pressed.add(code);
  }

  endFrame() {
    this.pressed.clear();
  }

  reset() {
    this.keys.clear();
    this.pressed.clear();
  }
}

export class SnowBot {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.supplies = options.supplies || null;
    this.world = options.world || { circles: [], boxes: [] };
    this.snowballs = options.snowballs || null;
    this.fx = options.fx || null;
    this.sfx = options.sfx || null;
    this.spawnPoint = { x: options.spawn?.x ?? SPAWN.x, z: options.spawn?.z ?? SPAWN.z };
    /** 'ally' | 'enemy' — свои не бьют своих, снежки летят только в чужих. */
    this.team = options.team === TEAM_ALLY ? TEAM_ALLY : TEAM_ENEMY;
    this.name = options.name
      || (this.team === TEAM_ALLY ? 'Снеговик-боец' : 'Снеговик-враг');
    this.colors = TEAM_COLORS[this.team];
    /** Дальность поиска цели. */
    this.targetRange = options.targetRange ?? 62;
    /** Куда идти, если врагов рядом нет. */
    this.objective = options.objective || { x: 0, z: this.team === TEAM_ALLY ? 30 : 10 };
    /** Текущая цель: { position, velocity, alive, team, kind }. */
    this.target = null;
    /** Секунд ослепления снегом в лицо. */
    this.blindT = 0;
    /** Насколько далеко бот от игрока — для упрощения мелких деталей. */
    this.viewDistance = 0;

    this.controller = new PlayerController();
    this.controller.spawn(this.spawnPoint.x, this.spawnPoint.z);
    this.input = new BotInput();
    this.inventory = new SnowInventory();
    this.health = new Health(BOT_MAX_HP, { regenRate: 0 });
    this.rng = mulberry32(90210 + (options.seed ?? 0));

    this.yaw = Math.PI;
    this.yawGoal = this.yaw;
    this.charge = 0;
    this.windup = 0;

    this.kickCd = 0;
    this.throwCd = 0;
    this.looseT = 0;
    this.itemCooldown = 0;
    this.goal = null;
    this.goalTime = 0;

    this.respawnT = 0;
    this.deadT = 0;
    this.fallT = 0;
    this.kickAnimT = 0;
    this.throwAnimT = 0;
    this.walkPhase = 0;
    this.stuckT = 0;
    this.detour = 0;
    this.detourT = 0;
    this.scoopPose = false;
    this.time = 0;
    /** Сколько ещё секунд бот стоит и машет, не начиная бой. */
    this.greetT = 0;
    /** Что бот делает — подпись для HUD. */
    this.activity = 'осматривается';

    this.stats = { throws: 0, packs: 0, kicks: 0, iceTaken: 0, loose: 0, kills: 0, deaths: 0 };

    this._targetPos = null;
    this._hand = new Vector3();
    this._aimPoint = new Vector3();
    this._aimDir = new Vector3();
    this._tmp = new Vector3();

    this._build(options.shadow);
    this._placeAtSpawn();
  }

  /**
   * Поставить снеговика прямо перед игроком (клавиша B) — чтобы точно найти.
   * Мёртвого не воскрешает: он сам вернётся.
   */
  summon(from, yaw, distance = 2.6) {
    const x = from.x + Math.sin(yaw) * distance;
    const z = from.z + Math.cos(yaw) * distance;
    this.controller.spawn(x, z);
    this.controller._resolveCollisions(this.world);
    this.controller.position.y = terrainHeight(
      this.controller.position.x,
      this.controller.position.z,
    );
    this.yaw = yaw + Math.PI;
    this.yawGoal = this.yaw;
    this.goal = null;
    this.greet(this.health.alive ? 5 : 0);
    this._animate(1 / 60);
    return {
      alive: this.health.alive,
      hp: Math.round(this.health.hp),
      meshes: this.meshes.length,
      distance: Math.hypot(this.position.x - from.x, this.position.z - from.z),
      x: this.position.x,
      y: this.position.y,
      z: this.position.z,
      respawnT: this.respawnT,
    };
  }

  /** Поздороваться: постоять перед игроком, помахать и только потом играть. */
  greet(seconds = 3.4) {
    this.greetT = Math.max(0, seconds);
    this.goal = null;
    this.scoopPose = false;
    this.charge = 0;
    this.windup = 0;
    this.activity = 'машет тебе';
    this.input.reset();
  }

  /** Встать на точку возрождения и не застрять в кустах. */
  _placeAtSpawn() {
    this.controller.spawn(this.spawnPoint.x, this.spawnPoint.z);
    this.controller._resolveCollisions(this.world);
    this.controller.position.y = terrainHeight(
      this.controller.position.x,
      this.controller.position.z,
    );
  }

  get alive() {
    return this.health.alive;
  }

  get position() {
    return this.controller.position;
  }

  /** Описание для HUD: здоровье, дистанция, чем занят. */
  status(targetPosition) {
    const p = this.controller.position;
    const distance = targetPosition
      ? Math.hypot(targetPosition.x - p.x, targetPosition.z - p.z)
      : Infinity;
    return {
      name: this.name,
      hp: Math.round(this.health.hp),
      max: this.health.max,
      fraction: this.health.fraction,
      alive: this.health.alive,
      respawnT: this.respawnT,
      distance,
      activity: this.health.alive ? this.activity : 'рассыпался',
      x: p.x,
      z: p.z,
    };
  }

  // ------------------------------------------------------------------ вид

  _build(shadow) {
    const scene = this.scene;
    const root = new TransformNode('snowBotRoot', scene);
    const body = new TransformNode('snowBotBody', scene);
    body.parent = root;
    this.root = root;
    this.body = body;

    const snow = new StandardMaterial('botSnowMat', scene);
    snow.diffuseColor = new Color3(0.94, 0.97, 1);
    snow.emissiveColor = new Color3(0.1, 0.15, 0.22);
    snow.specularColor = new Color3(0.9, 0.96, 1);
    snow.specularPower = 80;

    const coal = new StandardMaterial('botCoalMat', scene);
    coal.diffuseColor = new Color3(0.08, 0.09, 0.11);
    coal.emissiveColor = new Color3(0.02, 0.02, 0.03);
    coal.specularColor = new Color3(0.3, 0.3, 0.35);

    const scarf = new StandardMaterial(`botScarfMat_${this.team}`, scene);
    scarf.diffuseColor = Color3.FromHexString(this.colors.scarf);
    scarf.emissiveColor = Color3.FromHexString(this.colors.scarf).scale(0.25);
    scarf.specularColor = new Color3(0.3, 0.3, 0.34);

    const hat = new StandardMaterial('botHatMat', scene);
    hat.diffuseColor = new Color3(0.16, 0.28, 0.46);
    hat.emissiveColor = new Color3(0.04, 0.07, 0.12);
    hat.specularColor = new Color3(0.5, 0.6, 0.75);

    const branch = new StandardMaterial('botBranchMat', scene);
    branch.diffuseColor = new Color3(0.28, 0.2, 0.14);
    branch.emissiveColor = new Color3(0.05, 0.03, 0.02);

    const carrot = new StandardMaterial('botCarrotMat', scene);
    carrot.diffuseColor = new Color3(0.92, 0.52, 0.16);
    carrot.emissiveColor = new Color3(0.3, 0.12, 0.02);

    const parts = [];
    const add = (mesh, mat, x, y, z) => {
      mesh.material = mat;
      mesh.position.set(x, y, z);
      mesh.isPickable = false;
      mesh.parent = body;
      parts.push(mesh);
      return mesh;
    };

    const detail = [];
    const addDetail = (mesh) => {
      detail.push(mesh);
      return mesh;
    };

    // Снежные комья и голова.
    const bigParts = [
      add(MeshBuilder.CreateSphere(`botLower_${this.team}`, { diameter: 0.98, segments: 12 }, scene), snow, 0, 0.5, 0),
      add(MeshBuilder.CreateSphere(`botUpper_${this.team}`, { diameter: 0.8, segments: 12 }, scene), snow, 0, 1.16, 0),
      add(MeshBuilder.CreateSphere(`botHead_${this.team}`, { diameter: 0.58, segments: 12 }, scene), snow, 0, 1.74, 0),
    ];

    // Угольки-глаза, морковка и улыбка.
    addDetail(add(MeshBuilder.CreateSphere(`botEyeL_${this.team}`, { diameter: 0.09, segments: 6 }, scene), coal, -0.12, 1.79, 0.25));
    addDetail(add(MeshBuilder.CreateSphere(`botEyeR_${this.team}`, { diameter: 0.09, segments: 6 }, scene), coal, 0.12, 1.79, 0.25));
    addDetail(add(MeshBuilder.CreateSphere(`botEyeM_${this.team}`, { diameter: 0.07, segments: 6 }, scene), coal, 0, 1.86, 0.27));
    const nose = MeshBuilder.CreateCylinder(
      `botNose_${this.team}`,
      { diameterTop: 0.02, diameterBottom: 0.09, height: 0.26, tessellation: 6 },
      scene,
    );
    nose.rotation.x = Math.PI / 2;
    addDetail(add(nose, carrot, 0, 1.71, 0.33));
    for (let i = 0; i < 3; i++) {
      addDetail(add(
        MeshBuilder.CreateSphere(`botCoal${i}`, { diameter: 0.07, segments: 6 }, scene),
        coal,
        0,
        1.52 - i * 0.16,
        0.35 + i * 0.02,
      ));
    }

    // Шапка с полями.
    const hatMat = add(MeshBuilder.CreateCylinder(
      `botHat_${this.team}`,
      { diameterTop: 0.34, diameterBottom: 0.44, height: 0.32, tessellation: 14 },
      scene,
    ), hat, 0, 2.02, 0);
    hatMat.rotation.z = 0.08;
    add(MeshBuilder.CreateCylinder(`botBrim_${this.team}`, { diameter: 0.7, height: 0.06, tessellation: 18 }, scene), hat, 0, 1.88, 0);

    // Шарф.
    const scarfMesh = MeshBuilder.CreateTorus(`botScarf_${this.team}`, { diameter: 0.56, thickness: 0.15, tessellation: 18 }, scene);
    add(scarfMesh, scarf, 0, 1.44, 0);

    // Руки-ветки на шарнирах: правая рука делает замах.
    const makeArm = (side) => {
      const pivot = new TransformNode(`botArm${side}`, scene);
      pivot.parent = body;
      pivot.position.set(side === 'R' ? 0.42 : -0.42, 1.28, 0);
      const limb = MeshBuilder.CreateCylinder(
        `botArmMesh${side}`,
        { diameterTop: 0.06, diameterBottom: 0.1, height: 0.72, tessellation: 8 },
        scene,
      );
      limb.material = branch;
      limb.isPickable = false;
      limb.position.y = -0.36;
      limb.parent = pivot;
      parts.push(limb);
      return pivot;
    };
    this.armL = makeArm('L');
    this.armR = makeArm('R');

    // Кисть правой руки: к ней крепится снежок.
    this.handR = new TransformNode('botHandR', scene);
    this.handR.parent = this.armR;
    this.handR.position.set(0, -0.72, 0.02);

    // Ноги.
    const makeLeg = (side) => {
      const pivot = new TransformNode(`botLeg${side}`, scene);
      pivot.parent = body;
      pivot.position.set(side === 'R' ? 0.18 : -0.18, 0.55, 0);
      const limb = MeshBuilder.CreateCylinder(
        `botLegMesh${side}`,
        { diameterTop: 0.14, diameterBottom: 0.18, height: 0.56, tessellation: 8 },
        scene,
      );
      limb.material = branch;
      limb.isPickable = false;
      limb.position.y = -0.28;
      limb.parent = pivot;
      parts.push(limb);
      return pivot;
    };
    this.legL = makeLeg('L');
    this.legR = makeLeg('R');

    // Маячок над головой: снеговика видно из-за любого сугроба.
    const beaconMat = new StandardMaterial(`botBeaconMat_${this.team}`, scene);
    beaconMat.diffuseColor = Color3.FromHexString(this.colors.beacon);
    beaconMat.emissiveColor = Color3.FromHexString(this.colors.beacon).scale(0.85);
    beaconMat.specularColor = new Color3(0, 0, 0);
    beaconMat.disableLighting = true;
    this.beacon = MeshBuilder.CreateIcoSphere(
      `botBeacon_${this.team}`,
      { radius: 0.14, subdivisions: 1 },
      scene,
    );
    this.beacon.material = beaconMat;
    this.beacon.position.set(0, 2.46, 0);
    this.beacon.isPickable = false;
    this.beacon.parent = body;
    parts.push(this.beacon);

    // Снежок в руке.
    this.ballMaterials = {};
    for (const kind of ['plain', 'ice', 'stone']) {
      const def = SNOW_KINDS[kind];
      const mat = new StandardMaterial(`botBallMat_${kind}`, scene);
      mat.diffuseColor = Color3.FromHexString(def.color);
      mat.emissiveColor = Color3.FromHexString(def.glow).scale(kind === 'ice' ? 0.35 : 0.15);
      mat.specularColor = new Color3(0.9, 0.95, 1);
      this.ballMaterials[kind] = mat;
    }
    this.ballMesh = MeshBuilder.CreateIcoSphere(`botBall_${this.team}`, { radius: 0.16, subdivisions: 1 }, scene);
    this.ballMesh.material = this.ballMaterials.plain;
    this.ballMesh.isPickable = false;
    this.ballMesh.parent = this.handR;
    this.ballMesh.setEnabled(false);
    parts.push(this.ballMesh);

    this.meshes = parts;
    this.detailMeshes = detail;
    if (shadow) {
      // Тени бросают только три крупных кома: девятнадцать снеговиков
      // с полным набором кастеров утопили бы карту теней.
      for (const mesh of bigParts) {
        try {
          shadow.addShadowCaster(mesh);
        } catch {
          /* тень — необязательный бонус */
        }
      }
    }
    this.root.position.set(this.controller.position.x, this.controller.position.y, this.controller.position.z);
    this.root.rotation.y = this.yaw;
  }

  // ------------------------------------------------------------------ урон

  hitboxes() {
    if (!this.health.alive) return [];
    const p = this.controller.position;
    return [
      {
        kind: 'actor',
        actor: 'bot',
        target: this,
        faction: this.team,
        x: p.x,
        y: p.y + 0.55,
        z: p.z,
        radius: 0.5,
        ref: this.health,
      },
      {
        kind: 'actor',
        actor: 'bot',
        target: this,
        faction: this.team,
        x: p.x,
        y: p.y + 1.73,
        z: p.z,
        radius: 0.33,
        ref: this.health,
      },
    ];
  }

  /** Попадание снежком. Возвращает, сколько урона реально прошло. */
  takeHit(damage) {
    if (!this.health.alive) return 0;
    const applied = this.health.damage(damage);
    if (!applied) return 0;

    this._burst(1.1, applied > 20 ? 16 : 10, applied > 20);
    if (!this.health.alive) this._die();
    return applied;
  }

  _die() {
    this.stats.deaths++;
    this.greetT = 0;
    this.respawnT = BOT_RESPAWN;
    this.deadT = 0;
    this.goal = null;
    this.charge = 0;
    this.windup = 0;
    this.inventory.reset();
    this.input.reset();
    this.activity = 'рассыпался';
    if (this.sfx) this.sfx.destroy();
    this._burst(1.0, 26, true);
  }

  _respawn() {
    this.health.revive();
    this.inventory.reset();
    this._placeAtSpawn();
    this.goal = null;
    this.charge = 0;
    this.windup = 0;
    this.deadT = 0;
    this.fallT = 0;
    this.itemCooldown = 1.5;
    this.throwCd = 0.6;
    this.yaw = Math.PI;
    this.yawGoal = this.yaw;
    this.body.setEnabled(true);
    this.activity = 'возродился';
    if (this.sfx) this.sfx.respawn();
    this._burst(1.0, 18, false);
  }

  /** Снег в лицо: прицел плывёт, точность падает. */
  blindBy(seconds = 1.5) {
    this.blindT = Math.max(this.blindT, seconds);
    this.activity = 'снег в глазах';
  }

  /** Мелкие детали (угольки, морковка, глаза) — только вблизи. */
  setViewDistance(distance) {
    this.viewDistance = distance;
    const detail = distance < 55 && this.health.alive;
    if (detail === this._detailOn) return;
    this._detailOn = detail;
    for (const mesh of this.detailMeshes || []) mesh.setEnabled(detail);
  }

  _burst(height, count, big) {
    if (!this.fx) return;
    const p = this.controller.position;
    this._tmp.set(p.x, p.y + (height || 1), p.z);
    this.fx.burst(this._tmp, count, Boolean(big));
  }

  _handOrigin() {
    const p = this.controller.position;
    this._hand.set(
      p.x + Math.sin(this.yaw) * 0.45,
      p.y + 1.35,
      p.z + Math.cos(this.yaw) * 0.45,
    );
    return this._hand;
  }

  // ------------------------------------------------------------------ кадр

  /** Выбрать, в кого воевать: ближайший чужой, с приоритетом текущей цели. */
  pickTarget(targets) {
    const list = Array.isArray(targets) ? targets : targets ? [targets] : [];
    const p = this.controller.position;
    let best = null;
    let bestScore = Infinity;

    for (const actor of list) {
      if (!actor || !actor.position || !actor.alive) continue;
      if (actor.team === this.team) continue;
      const d = Math.hypot(actor.position.x - p.x, actor.position.z - p.z);
      if (d > this.targetRange) continue;
      // Свои боты важнее игрока: игрока не должны фокусить все десять.
      let score = d;
      if (actor.kind === 'player') score += 10;
      if (actor === this.target) score -= 14;
      if (score < bestScore) {
        bestScore = score;
        best = actor;
      }
    }
    if (best) this.target = best;
    else if (!this.target || !this.target.alive) this.target = null;
    return this.target;
  }

  update(dt, targets = null) {
    this.time += dt;
    this.input.endFrame();
    this.health.update(dt);

    this.throwCd = Math.max(0, this.throwCd - dt);
    this.looseT = Math.max(0, this.looseT - dt);
    this.kickCd = Math.max(0, this.kickCd - dt);
    this.kickAnimT = Math.max(0, this.kickAnimT - dt);
    this.throwAnimT = Math.max(0, this.throwAnimT - dt);
    this.blindT = Math.max(0, this.blindT - dt);

    if (!this.health.alive) {
      this.respawnT = Math.max(0, this.respawnT - dt);
      this.deadT += dt;
      if (this.deadT > 1.0) this.body.setEnabled(false);
      if (this.respawnT <= 0) this._respawn();
      this._animate(dt);
      return;
    }

    this.itemCooldown = Math.max(0, this.itemCooldown - dt);

    const list = Array.isArray(targets) ? targets : targets ? [targets] : [];
    this.pickTarget(list);
    this._targetPos = this.target && this.target.position ? this.target.position : null;

    // Первые секунды после старта — просто стоит и машет: дай себя найти.
    if (this.greetT > 0) {
      this.greetT = Math.max(0, this.greetT - dt);
      this.activity = 'машет тебе';
      this.input.set('KeyW', false);
      this.input.set('ShiftLeft', false);
      this.input.set('KeyA', false);
      this.input.set('KeyD', false);
      this.input.set('KeyS', false);
      if (this._targetPos) {
        this.yawGoal = Math.atan2(
          this._targetPos.x - this.controller.position.x,
          this._targetPos.z - this.controller.position.z,
        );
      }
      this.controller.load = 0;
      this.controller.actionSlow = 1;
      this.yaw = dampAngle(this.yaw, this.yawGoal, 6, dt);
      this.controller.update(dt, this.input, this.yaw, this.world);
      this._animate(dt);
      return;
    }

    this._think(dt);

    this.controller.load = this.inventory.load;
    this.controller.actionSlow = this.scoopPose ? 0.7 : this.goal?.type === 'pack' ? 0.86 : 1;
    this.yaw = dampAngle(this.yaw, this.yawGoal, 9, dt);
    this.controller.update(dt, this.input, this.yaw, this.world);
    this._updateStuck(dt);
    this._animate(dt);
  }

  // ------------------------------------------------------------------ мозги

  _think(dt) {
    this.scoopPose = false;
    this.input.set('KeyW', false);
    this.input.set('ShiftLeft', false);
    this.input.set('KeyA', false);
    this.input.set('KeyD', false);
    this.input.set('KeyS', false);

    const p = this.controller.position;
    const tp = this._targetPos;
    const dist = tp ? Math.hypot(tp.x - p.x, tp.z - p.z) : Infinity;
    const canFight = Boolean(this.target && this.target.alive && dist < ENGAGE_RANGE);

    // Горсть снега в лицо — когда игрок подошёл совсем близко.
    if (
      !this.inventory.hasBall &&
      this.looseT <= 0 &&
      dist < 8 &&
      this.inventory.snow >= LOOSE_SNOW + 2
    ) {
      this._throwLoose();
    }

    if (!this.goal) {
      this.goal = this._chooseGoal(dist, canFight);
      this.goalTime = 0;
    }
    this.goalTime += dt;

    // Если игрок ушёл далеко, а снежок уже в руке — сначала сближаемся, но
    // снежок не бросаем в пустоту.
    const finished = this._runGoal(this.goal, dt, dist);
    if (finished) this.goal = null;
  }

  _chooseGoal(dist, canFight) {
    const inv = this.inventory;
    if (inv.hasBall) return { type: 'throw' };

    // Врага не видно или он далеко — сначала сближение с ним.
    if (dist > 42) return { type: 'approach' };

    // Сначала подбирает то, что уже лежит рядом (осколок льда или камешек),
    // и только потом идёт ломать новую глыбу.
    if (canFight && !inv.item) {
      const near = this._nearestItem(16);
      if (near) return { type: 'item', item: near };
      if (this.itemCooldown <= 0) {
        const slab = this._nearestSlab(30);
        if (slab) return { type: 'kick', slab };
      }
    }

    // Лепить есть из чего и на сколько — иначе сначала снег.
    const canMakeSomething = inv.canPack() && inv.maxCharge() >= 0.2;
    if (canMakeSomething) {
      if (inv.item || inv.snow >= SNOW_TARGET) return { type: 'pack' };
      if (dist < 6 && canFight) return { type: 'pack' };
    }
    return { type: 'snow' };
  }

  _runGoal(goal, dt, dist) {
    if (!goal) return true;
    switch (goal.type) {
      case 'approach':
        return this._goalApproach(dt, dist);
      case 'snow':
        return this._goalSnow(dt, dist);
      case 'kick':
        return this._goalKick(goal, dt);
      case 'item':
        return this._goalItem(goal, dt);
      case 'pack':
        return this._goalPack(dt);
      case 'throw':
        return this._goalThrow(dt, dist);
      default:
        return true;
    }
  }

  _goalApproach(dt, dist) {
    this.activity = this._targetPos ? 'идёт к врагу' : 'идёт на позицию';
    if (this.goalTime > 30) return true;
    if (this._targetPos && dist < 26) return true;
    // Врага не видно — идём на общий рубеж команды, а не стоим столбом.
    const dest = this._targetPos || this.objective;
    if (!dest) return true;
    const p = this.controller.position;
    const left = Math.hypot(dest.x - p.x, dest.z - p.z);
    if (left < 4) return true;
    this._moveTo(dest.x, dest.z, dt, 4, true);
    return false;
  }

  _goalSnow(dt, dist) {
    const inv = this.inventory;
    this.activity = 'нагребает снег';
    this.scoopPose = true;
    if (this.goalTime > 11) return true;

    const want = inv.item ? Math.max(ITEM_SNOW + 6, 34) : SNOW_TARGET;

    // Если игрок рядом — отходит, не прекращая грести.
    const p = this.controller.position;
    if (dist < 7.5 && this._targetPos) {
      const dx = p.x - this._targetPos.x;
      const dz = p.z - this._targetPos.z;
      const d = Math.hypot(dx, dz) || 1;
      this._moveTo(p.x + (dx / d) * 8, p.z + (dz / d) * 8, dt, 0.8);
    }

    const rate = SCOOP_RATE * (this.controller.speed > 4 ? 0.7 : 1);
    const added = inv.addSnow(rate * dt);
    if (added > 0 && this.fx && this.rng() < dt * 2.2) {
      this._burst(1.1, 2, false);
    }
    if (this.sfx && added > 0 && this.rng() < dt * 2.5) this.sfx.scoop();

    if (inv.snow >= want || inv.full) {
      this.scoopPose = false;
      return true;
    }
    return false;
  }

  _goalKick(goal, dt) {
    const slab = goal.slab;
    if (!slab || slab.alive === false) {
      this.itemCooldown = ITEM_COOLDOWN;
      return true;
    }
    this.activity = 'идёт ломать лёд';
    if (this.goalTime > 18) return true;

    const p = this.controller.position;
    const dist = Math.hypot(slab.x - p.x, slab.z - p.z);
    if (dist > KICK_RANGE * 0.78) {
      this._moveTo(slab.x, slab.z, dt, KICK_RANGE * 0.7, true);
      return false;
    }

    this.input.set('KeyW', false);
    this.yawGoal = Math.atan2(slab.x - p.x, slab.z - p.z);
    if (this.kickCd > 0) return false;

    this.kickCd = KICK_COOLDOWN;
    this.kickAnimT = 0.32;
    this.stats.kicks++;
    if (this.sfx) this.sfx.kick();
    if (this.fx) {
      this._tmp.set(slab.x, slab.y + 0.2, slab.z);
      this.fx.burst(this._tmp, 5, false);
    }

    const result = this.supplies ? this.supplies.hitSlab(slab, KICK_DAMAGE) : null;
    if (this.sfx && result) this.sfx.hit(true);
    if (result && result.broken) {
      this.itemCooldown = ITEM_COOLDOWN;
      this.activity = 'расколол лёд пинком';
      return true;
    }
    return false;
  }

  _goalItem(goal, dt) {
    const item = goal.item;
    if (!item || item.state !== 'ready') return true;
    this.activity = item.kind === 'ice' ? 'идёт за осколком' : 'идёт за камешком';
    if (this.goalTime > 18) return true;

    const p = this.controller.position;
    const dist = Math.hypot(item.x - p.x, item.z - p.z);
    if (dist > 1.25) {
      this._moveTo(item.x, item.z, dt, 1.1, true);
      return false;
    }

    const kind = this.supplies ? this.supplies.retrieve(item) : null;
    if (!kind) return true;
    this.inventory.setItem(kind);
    if (kind === 'ice') this.stats.iceTaken++;
    this.itemCooldown = ITEM_COOLDOWN;
    this.activity = kind === 'ice' ? 'взял осколок льда' : 'взял камешек';
    if (this.sfx) this.sfx.respawn();
    return true;
  }

  _goalPack(dt) {
    const inv = this.inventory;
    if (!inv.canPack() || inv.maxCharge() < 0.05) return true;
    this.activity = 'лепит снежок';
    if (this.goalTime > 3) return true;

    this.input.set('KeyW', false);
    this.charge = Math.min(inv.maxCharge(), this.charge + dt / PACK_TIME);
    const want = Math.min(PACK_GOAL, inv.maxCharge());
    if (this.charge >= want) {
      this._finishPack(this.charge);
      return true;
    }
    return false;
  }

  _finishPack(charge) {
    const inv = this.inventory;
    if (!inv.canPack() || charge <= 0.02) {
      this.charge = 0;
      return;
    }
    const kind = inv.kind();
    inv.spend(inv.cost(charge));
    if (kind !== 'plain') inv.takeItem();
    inv.makeBall(kind, charge);
    this.stats.packs++;
    this.charge = 0;
    if (this.sfx) this.sfx.pack();
    this._burst(1.45, Math.round(3 + charge * 4), false);
  }

  _goalThrow(dt, dist) {
    const ball = this.inventory.ball;
    if (!ball) return true;
    const def = SNOW_KINDS[ball.kind] || SNOW_KINDS.plain;
    this.activity = `замахивается: ${def.name.toLowerCase()}`;
    if (this.goalTime > 7) return true;

    const tp = this._targetPos;
    const hasTarget = Boolean(this.target && this.target.alive && tp);
    if (!hasTarget) {
      // Игрок сбит: спокойно подходит, снежок держит наготове.
      if (tp) this._moveTo(tp.x, tp.z, dt, 9, false);
      this.windup = 0;
      return this.goalTime > 7;
    }

    if (dist > KEEP_RANGE) {
      this._moveTo(tp.x, tp.z, dt, KEEP_RANGE - 3, true);
      this.windup = Math.max(0, this.windup - dt * 2);
      return false;
    }

    // Держит дистанцию: близко — отходит спиной, продолжая целиться.
    if (dist < CLOSE_RANGE) this.input.set('KeyS', true);
    this.yawGoal = Math.atan2(tp.x - this.controller.position.x, tp.z - this.controller.position.z);
    const side = Math.sin(this.time * 1.9) > 0 ? 'KeyD' : 'KeyA';
    this.input.set(side, true);

    this.windup = Math.min(1, this.windup + dt / WINDUP_TIME);
    const want = clamp(0.5 + dist / 40, 0, 1);
    if (this.throwCd <= 0 && this.windup >= want) {
      this._releaseThrow();
      return true;
    }
    return false;
  }

  _releaseThrow() {
    const ball = this.inventory.takeBall();
    if (!ball) return;
    const origin = this._handOrigin().clone();
    const dir = this._aimAt(this.target, ball.kind, origin);
    if (this.snowballs) {
      this.snowballs.throwBall(origin, dir, {
        kind: ball.kind,
        charge: ball.pack,
        windup: this.windup,
        spread: 0.035,
        faction: this.team,
        thrower: this,
      });
    }
    if (this.sfx) this.sfx.whoosh(0.4 + this.windup * 0.5);
    this.throwAnimT = 0.3;
    this.throwCd = 1.4 + this.rng() * 1.4;
    this.stats.throws++;
    this.windup = 0;
    this._burst(1.4, 5, false);
  }

  _throwLoose() {
    if (!this._targetPos) return;
    const p = this.controller.position;
    const dx = this._targetPos.x - p.x;
    const dz = this._targetPos.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    this.yaw = Math.atan2(dx, dz);
    this.yawGoal = this.yaw;
    const origin = this._handOrigin().clone();
    this._aimDir
      .set(dx / d, Math.atan2(2.6 - 1.35, Math.max(1.2, d)) * 0.9, dz / d)
      .normalize();
    if (this.snowballs) {
      this.snowballs.throwBall(origin, this._aimDir, {
        kind: 'loose',
        charge: 0.3,
        windup: 0.35,
        spread: 0.06,
        faction: this.team,
        thrower: this,
      });
    }
    this.inventory.spend(LOOSE_SNOW);
    this.looseT = 6 + this.rng() * 4;
    this.throwAnimT = 0.26;
    this.stats.loose++;
    if (this.sfx) this.sfx.whoosh(0.25);
  }

  /** Баллистическое прицеливание с упреждением по скорости игрока. */
  _aimAt(target, kind, origin) {
    if (!target || !target.position) {
      this._aimDir.set(0, 0.1, 1).normalize();
      return this._aimDir;
    }
    const def = SNOW_KINDS[kind] || SNOW_KINDS.plain;
    const speed = kindSpeed(kind, this.windup);
    const point = this._aimPoint;
    point.copyFrom(target.position);
    point.y += 1.15;

    // Снеговик не снайпер: рука всё-таки из веток. А со снегом в глазах — совсем беда.
    const blind = 1 + this.blindT * 1.6;
    const jitter = (0.16 + this.rng() * 0.42) * blind;
    point.x += (this.rng() - 0.5) * 2 * jitter;
    point.z += (this.rng() - 0.5) * 2 * jitter;
    point.y += (this.rng() - 0.5) * jitter;

    const dx0 = Math.hypot(point.x - origin.x, point.z - origin.z);
    if (target.velocity && dx0 > 0.5) {
      const flight = dx0 / Math.max(4, speed);
      point.x += target.velocity.x * flight * 0.75;
      point.z += target.velocity.z * flight * 0.75;
    }

    const dx = Math.hypot(point.x - origin.x, point.z - origin.z);
    const dy = point.y - origin.y;
    const v2 = speed * speed;
    const disc = v2 * v2 - def.gravity * (def.gravity * dx * dx + 2 * dy * v2);

    let flat;
    let lift;
    if (disc >= 0 && dx > 0.4) {
      // Нижняя дуга: настильная траектория.
      const angle = Math.atan2(v2 - Math.sqrt(disc), def.gravity * dx);
      flat = Math.cos(angle);
      lift = Math.sin(angle);
    } else {
      flat = 1;
      lift = clamp(dy / Math.max(dx, 1) + 0.22, -0.2, 1);
    }

    const inv = 1 / Math.max(0.001, dx);
    this._aimDir
      .set((point.x - origin.x) * inv * flat, lift, (point.z - origin.z) * inv * flat)
      .normalize();
    return this._aimDir;
  }

  // ------------------------------------------------------------------ ходьба

  _moveTo(x, z, dt, stop = 1, sprint = false) {
    const p = this.controller.position;
    const dx = x - p.x;
    const dz = z - p.z;
    const d = Math.hypot(dx, dz);
    if (d <= stop) {
      this.input.set('KeyW', false);
      this.input.set('ShiftLeft', false);
      return d;
    }
    this.yawGoal = Math.atan2(dx, dz) + this.detour;
    this.input.set('KeyW', true);
    this.input.set('ShiftLeft', Boolean(sprint) && d > 5);
    return d;
  }

  _updateStuck(dt) {
    if (this.detourT > 0) {
      this.detourT -= dt;
      if (this.detourT <= 0) this.detour = 0;
    }
    const walking = this.input.isDown('KeyW');
    if (walking && this.controller.speed < 0.8 && this.controller.onGround) {
      this.stuckT += dt;
    } else {
      this.stuckT = Math.max(0, this.stuckT - dt * 2);
    }
    if (this.stuckT > 0.7) {
      // Застрял за корягой: перешагнуть и обойти.
      this.stuckT = 0;
      this.detour = (this.rng() < 0.5 ? -1 : 1) * 1.15;
      this.detourT = 0.9;
      this.input.press('Space');
    }
  }

  _nearestSlab(range = 28) {
    if (!this.supplies) return null;
    const p = this.controller.position;
    let best = null;
    let bestDist = range;
    for (const slab of this.supplies.slabs) {
      if (!slab.alive) continue;
      const d = Math.hypot(slab.x - p.x, slab.z - p.z);
      if (d < bestDist) {
        bestDist = d;
        best = slab;
      }
    }
    return best;
  }

  _nearestItem(range = 24) {
    if (!this.supplies) return null;
    const items = [...this.supplies.shards, ...this.supplies.pebbles];
    const p = this.controller.position;
    let best = null;
    let bestDist = range;
    for (const item of items) {
      if (item.state !== 'ready') continue;
      const d = Math.hypot(item.x - p.x, item.z - p.z);
      // Ледяной осколок ценнее: за ним идём даже чуть дальше.
      const score = item.kind === 'ice' ? d * 0.55 : d;
      if (score < bestDist) {
        bestDist = score;
        best = item;
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ анимация

  _animate(dt) {
    const p = this.controller.position;
    const groundY = terrainHeight(p.x, p.z);
    this.root.position.set(p.x, Math.max(p.y, groundY - 0.05), p.z);
    this.root.rotation.y = this.yaw;

    const speed = this.controller.speed;
    const walk = clamp(speed / 5.5, 0, 1.3);
    this.walkPhase += dt * (2 + speed * 1.8);
    const swing = Math.sin(this.walkPhase) * walk * 0.6;

    if (this.health.alive) {
      const wind = this.inventory.hasBall ? clamp(this.windup, 0, 1) : 0;
      const snap = this.throwAnimT > 0 ? Math.sin((1 - this.throwAnimT / 0.3) * Math.PI) : 0;
      const armRTarget = -wind * 1.5 + snap * 1.2 - swing * 0.6;
      const wave = this.greetT > 0 ? -2.35 + Math.sin(this.time * 7.5) * 0.32 : 0;
      const armLTarget = swing * 0.6 - (this.scoopPose ? 0.95 : 0) + wave;
      this.armR.rotation.x = damp(this.armR.rotation.x, armRTarget, 14, dt);
      this.armL.rotation.x = damp(this.armL.rotation.x, armLTarget, 12, dt);

      const kick = this.kickAnimT > 0 ? Math.sin((1 - this.kickAnimT / 0.32) * Math.PI) : 0;
      this.legL.rotation.x = swing;
      this.legR.rotation.x = -swing - kick * 1.25;

      const bob = Math.abs(Math.sin(this.walkPhase)) * 0.05 * walk;
      this.body.position.y = damp(this.body.position.y, bob, 14, dt);
      this.body.rotation.z = damp(this.body.rotation.z, -this.controller.strafe * 0.05, 8, dt);
      this.body.rotation.x = damp(this.body.rotation.x, this.health.hurtT * 0.4, 10, dt);
      this.fallT = Math.max(0, this.fallT - dt * 3);
      if (this.body.isEnabled && !this.body.isEnabled()) this.body.setEnabled(true);
    } else {
      // Падает навзничь и через секунду исчезает.
      this.fallT = Math.min(1, this.fallT + dt * 3.2);
      this.body.rotation.x = -this.fallT * 1.4;
      this.body.position.y = -this.fallT * 0.15;
      this.armR.rotation.x = damp(this.armR.rotation.x, -1.8, 8, dt);
      this.armL.rotation.x = damp(this.armL.rotation.x, -1.6, 8, dt);
      this.legL.rotation.x = damp(this.legL.rotation.x, 0.9, 8, dt);
      this.legR.rotation.x = damp(this.legR.rotation.x, 0.6, 8, dt);
    }

    if (this.beacon) {
      this.beacon.setEnabled(this.health.alive);
      this.beacon.rotation.y += dt * 2.2;
      const pulse = 0.85 + Math.sin(this.time * 3.4) * 0.22;
      this.beacon.scaling.setAll(pulse);
    }

    const ball = this.inventory.ball;
    const showBall = Boolean(ball) && this.health.alive;
    if (this.ballMesh.isEnabled() !== showBall) this.ballMesh.setEnabled(showBall);
    if (ball) {
      this.ballMesh.material = this.ballMaterials[ball.kind] || this.ballMaterials.plain;
      const r = (0.12 + (ball.pack || 0) * 0.09) / 0.16;
      this.ballMesh.scaling.setAll(r);
    }
  }

  // ------------------------------------------------------------------ сброс

  reset() {
    this.health.revive();
    this.inventory.reset();
    this._placeAtSpawn();
    this.goal = null;
    this.charge = 0;
    this.windup = 0;
    this.kickCd = 0;
    this.throwCd = 0;
    this.looseT = 0;
    this.itemCooldown = 0;
    this.respawnT = 0;
    this.deadT = 0;
    this.fallT = 0;
    this.greetT = 0;
    this.yaw = Math.PI;
    this.yawGoal = this.yaw;
    this.input.reset();
    for (const key of Object.keys(this.stats)) this.stats[key] = 0;
    this.activity = 'осматривается';
    this.body.setEnabled(true);
    this.body.rotation.x = 0;
    this.body.position.y = 0;
    this._animate(1 / 60);
  }
}

export { SPAWN as BOT_SPAWN, BotInput, SNOW_TARGET as BOT_SNOW_TARGET };
