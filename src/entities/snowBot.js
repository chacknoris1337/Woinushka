// Боец-человек: бот, который играет как живой игрок.
//
// Он грест снег (F), лепит снежок (ЛКМ), отводит руку на замах и бросает,
// швыряет горсть снега в лицо (Q), пинает глыбы льда (V), подбирает осколки
// и камешки (E), бегает, прыгает через коряги и получает урон от снежков.
//
// Поведение нарочно неровное: у каждого свой характер (style), бот уходит
// в сторону от летящего снежка, шагает боком на замахе, рвёт позицию после
// броска, иногда тормозит, крутит головой и дразнится, а раненый отходит
// набрать снега. Ходит он через тот же PlayerController, что и игрок.

import {
  Color3,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
// Обводка корпуса — отдельный рендер-пасс Babylon: без этого импорта
// renderOutline молча ничего не рисует.
import '@babylonjs/core/Rendering/outlineRenderer.js';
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
  KNOCK_COOLDOWN,
  KNOCK_TIME,
} from '../gameplay/combat.js';
import {
  ITEM_SNOW,
  PACK_TIME,
  SCOOP_RATE,
  SNOW_KINDS,
  WINDUP_TIME,
  kindDamage,
  kindSpeed,
} from '../gameplay/snowballKinds.js';
import { PLAY_RADIUS, terrainHeight } from '../world/terrain.js';
import {
  TEAM_ALLY,
  TEAM_COLORS,
  TEAM_ENEMY,
} from '../gameplay/teams.js';
import { classDef } from '../gameplay/classes.js';
import { SKINS, skinById } from '../gameplay/skins.js';

/** Сколько снега бот набирает, прежде чем лепить. */
const SNOW_TARGET = 64;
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
const ITEM_COOLDOWN = 11;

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
      || (this.team === TEAM_ALLY ? 'Боец' : 'Враг');
    this.colors = TEAM_COLORS[this.team];
    /** Класс: дамагер, саппорт, защитник, строитель или рыцарь. */
    this.classId = options.classId || 'damager';
    this.classDef = classDef(this.classId);
    /** Скин: своя расцветка куртки и шапки. */
    this.skin = options.skin
      ? (typeof options.skin === 'string' ? skinById(options.skin) : options.skin)
      : SKINS[0];
    this.skinId = this.skin.id;
    /** Синяя обводка своих: в толпе видно, кто перед тобой. */
    this.outlined = options.outline !== false && this.team === TEAM_ALLY;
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
    this.inventory = new SnowInventory({ maxSnow: this.classDef.maxSnow });
    this.health = new Health(BOT_MAX_HP, { regenRate: 0 });
    this.rng = mulberry32(90210 + (options.seed ?? 0));
    /** Характер: у каждого бойца свой — от осторожного до шального. */
    this.style = {
      aggression: 0.3 + this.rng() * 0.7,
      chaos: 0.25 + this.rng() * 0.75,
      patience: 0.4 + this.rng() * 1.4,
      dodge: 0.35 + this.rng() * 0.65,
      mobility: 0.45 + this.rng() * 0.85,
      tempo: 0.7 + this.rng() * 0.8,
      greed: 0.3 + this.rng() * 0.7,
    };
    /** Куда шагать боком и когда переобуться. */
    this.strafeDir = this.rng() < 0.5 ? -1 : 1;
    this.strafeT = 0.25 + this.rng() * 0.7;
    /** Сколько ещё уворачивается и в какую сторону. */
    this.dodgeT = 0;
    this.dodgeDir = 1;
    this.dodgeCd = 0;
    /** Ближайший летящий в него снежок. */
    this.threat = null;
    /** Рывок в сторону после броска. */
    this.maneuver = null;
    this.idleT = 0;
    this.tauntT = 0;
    this.hopCd = 0.4 + this.rng() * 2.6;
    /** Сбит с ног тараном: лежит и встаёт. */
    this.knockT = 0;
    this.knockCd = 0;
    /** Точка, куда боец рыщет по карте. */
    this.roamPoint = null;
    /** Личный сектор карты: чтобы не толпиться и расходиться в разные стороны. */
    this.sector = this.rng() * Math.PI * 2;
    /** Сколько секунд боец торчит у своей стартовой точки. */
    this.spawnClock = 0;
    /** Дальность, с которой замечает врагов: поле большое, глазастый. */
    this.targetRange = options.targetRange ?? 96;
    this.burstLeft = 0;
    this.trickT = 0;
    /** Щит рыцаря: поднят и сколько держится. */
    this.shieldUp = false;
    this.shieldT = 0;
    this.brickCd = 0;
    this.waterCd = 0;
    /** Постройки: кирпичи и кучи снежков (ставит сессия). */
    this.structures = options.structures || null;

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

    this.stats = {
      bricks: 0,
      piles: 0,
      bigBalls: 0,
      frozenBricks: 0,
      shieldBlocks: 0,
      classId: this.classId,
      skinId: this.skinId,
      throws: 0, packs: 0, kicks: 0, iceTaken: 0, stoneTaken: 0,
      iceBalls: 0, stoneBalls: 0, loose: 0, knocks: 0, falls: 0, kills: 0, deaths: 0,
    };

    this._targetPos = null;
    this._hand = new Vector3();
    this._aimPoint = new Vector3();
    this._aimDir = new Vector3();
    this._tmp = new Vector3();

    this._build(options.shadow);
    this._placeAtSpawn();
  }

  /**
   * Поставить бойца прямо перед игроком (клавиша B) — чтобы точно найти.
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
      activity: this.health.alive ? this.activity : 'сбит',
      x: p.x,
      z: p.z,
    };
  }

  // ------------------------------------------------------------------ вид

  /**
   * Синяя обводка своих: корпус, голова, шапка и плечи рисуются повторно
   * с чуть большим размером — в толпе сразу видно, кто свой.
   */
  _applyOutline(parts = this.meshes || []) {
    const color = new Color3(0.29, 0.66, 1);
    for (const mesh of parts) {
      const name = mesh.name;
      const outlined = name.startsWith('fighterTorso')
        || name.startsWith('fighterHips')
        || name.startsWith('fighterHead')
        || name.startsWith('fighterBeanie')
        || name.startsWith('fighterShoulders')
        || name.startsWith('fighterArmMesh');
      if (!outlined) continue;
      mesh.renderOutline = true;
      mesh.outlineColor = color;
      mesh.outlineWidth = 0.045;
    }
  }

  /** Инструмент класса в правой руке: видно, кто перед тобой. */
  _buildClassProp(parts) {
    const tool = this.classDef.tool;
    if (!tool) return;
    const scene = this.scene;
    const mat = (name, hex) => {
      const m = new StandardMaterial(`botTool${name}_${this.team}`, scene);
      m.diffuseColor = Color3.FromHexString(hex);
      m.emissiveColor = Color3.FromHexString(hex).scale(0.22);
      m.specularColor = new Color3(0.5, 0.55, 0.62);
      return m;
    };
    let mesh = null;
    if (tool === 'bucket') {
      mesh = MeshBuilder.CreateCylinder(
        `fighterBucket_${this.team}`,
        { diameterTop: 0.3, diameterBottom: 0.22, height: 0.26, tessellation: 10 },
        scene,
      );
      mesh.material = mat('Bucket', '#9aa7b8');
      mesh.position.set(0, -0.12, 0.04);
    } else if (tool === 'water') {
      mesh = MeshBuilder.CreateBox(
        `fighterPistol_${this.team}`,
        { width: 0.1, height: 0.14, depth: 0.34 },
        scene,
      );
      mesh.material = mat('Pistol', '#3aa8c8');
      mesh.position.set(0, -0.06, 0.16);
    } else if (tool === 'bricks') {
      mesh = MeshBuilder.CreateBox(
        `fighterBrick_${this.team}`,
        { width: 0.28, height: 0.14, depth: 0.16 },
        scene,
      );
      mesh.material = mat('Brick', '#eef4fb');
      mesh.position.set(0, -0.04, 0.08);
    } else if (tool === 'shield') {
      mesh = MeshBuilder.CreateBox(
        `fighterSled_${this.team}`,
        { width: 0.44, height: 0.54, depth: 0.06 },
        scene,
      );
      mesh.material = mat('Sled', '#8a8f9a');
      mesh.position.set(0, -0.04, 0.2);
      mesh.rotation.x = 0.25;
    }
    if (!mesh) return;
    mesh.isPickable = false;
    mesh.parent = this.handR;
    this.classProp = mesh;
    parts.push(mesh);
  }

  /** Поза для меню: дышит, машет, никуда не идёт. */
  poseOnly(dt) {
    this.time += dt;
    this.greetT = 999;
    this._animate(dt);
  }

  /** Убрать бойца со сцены (пересборка превью в меню). */
  dispose() {
    this.health.hp = 0;
    for (const mesh of this.meshes || []) {
      const mat = mesh.material;
      try {
        mesh.dispose();
      } catch {
        /* уже убрали */
      }
      try {
        mat?.dispose();
      } catch {
        /* материал мог быть общим */
      }
    }
    this.meshes = [];
    this.detailMeshes = [];
    try {
      this.root?.dispose(false, true);
    } catch {
      /* уже убрали */
    }
  }

  _build(shadow) {
    const scene = this.scene;
    const root = new TransformNode(`fighterRoot_${this.team}`, scene);
    const body = new TransformNode(`fighterBody_${this.team}`, scene);
    body.parent = root;
    this.root = root;
    this.body = body;

    // Человек в зимней одежде: куртка и шапка из скина, тёмные штаны.
    const skin = this.skin || SKINS[0];
    const jacket = new StandardMaterial(`botJacketMat_${this.team}`, scene);
    jacket.diffuseColor = Color3.FromHexString(skin.jacket);
    jacket.emissiveColor = Color3.FromHexString(skin.jacket).scale(0.16);
    jacket.specularColor = new Color3(0.22, 0.25, 0.3);
    jacket.specularPower = 26;

    const accent = new StandardMaterial(`botAccentMat_${this.team}`, scene);
    accent.diffuseColor = Color3.FromHexString(skin.accent);
    accent.emissiveColor = Color3.FromHexString(skin.accent).scale(0.3);
    accent.specularColor = new Color3(0.3, 0.32, 0.36);

    const hatMat = new StandardMaterial(`botHatMat_${this.team}`, scene);
    hatMat.diffuseColor = Color3.FromHexString(skin.hat);
    hatMat.emissiveColor = Color3.FromHexString(skin.hat).scale(0.14);
    hatMat.specularColor = new Color3(0.35, 0.4, 0.48);

    const pantsMat = new StandardMaterial(`botPantsMat_${this.team}`, scene);
    pantsMat.diffuseColor = new Color3(0.19, 0.22, 0.28);
    pantsMat.emissiveColor = new Color3(0.03, 0.04, 0.06);
    pantsMat.specularColor = new Color3(0.16, 0.18, 0.22);

    const bootMat = new StandardMaterial(`botBootMat_${this.team}`, scene);
    bootMat.diffuseColor = new Color3(0.12, 0.13, 0.15);
    bootMat.emissiveColor = new Color3(0.02, 0.02, 0.03);
    bootMat.specularColor = new Color3(0.24, 0.26, 0.3);

    const skinMat = new StandardMaterial(`botSkinMat_${this.team}`, scene);
    skinMat.diffuseColor = new Color3(0.86, 0.68, 0.55);
    skinMat.emissiveColor = new Color3(0.16, 0.11, 0.09);
    skinMat.specularColor = new Color3(0.2, 0.18, 0.16);

    const faceMat = new StandardMaterial(`botFaceMat_${this.team}`, scene);
    faceMat.diffuseColor = new Color3(0.07, 0.08, 0.1);
    faceMat.emissiveColor = new Color3(0.01, 0.01, 0.02);
    faceMat.specularColor = new Color3(0.12, 0.12, 0.14);

    const parts = [];
    const detail = [];
    const add = (mesh, mat, x, y, z, parent = null) => {
      mesh.material = mat;
      mesh.position.set(x, y, z);
      mesh.isPickable = false;
      if (parent) mesh.parent = parent;
      else mesh.parent = body;
      parts.push(mesh);
      return mesh;
    };
    const addDetail = (mesh) => {
      detail.push(mesh);
      return mesh;
    };

    // Туловище: бёдра, куртка, плечи.
    const bigParts = [
      add(MeshBuilder.CreateCylinder(`fighterHips_${this.team}`, { diameter: 0.42, height: 0.26, tessellation: 12 }, scene), pantsMat, 0, 0.96, 0),
      add(MeshBuilder.CreateCylinder(`fighterTorso_${this.team}`, { diameterTop: 0.5, diameterBottom: 0.42, height: 0.6, tessellation: 12 }, scene), jacket, 0, 1.36, 0),
      add(MeshBuilder.CreateSphere(`fighterHead_${this.team}`, { diameter: 0.32, segments: 12 }, scene), skinMat, 0, 1.83, 0),
    ];
    add(MeshBuilder.CreateSphere(`fighterShoulders_${this.team}`, { diameter: 0.56, segments: 10 }, scene), jacket, 0, 1.62, 0).scaling.y = 0.55;
    add(MeshBuilder.CreateCylinder(`fighterNeck_${this.team}`, { diameter: 0.14, height: 0.12, tessellation: 8 }, scene), skinMat, 0, 1.66, 0);

    // Лицо и шапка.
    addDetail(add(MeshBuilder.CreateSphere(`fighterEyeL_${this.team}`, { diameter: 0.055, segments: 6 }, scene), faceMat, -0.07, 1.86, 0.13));
    addDetail(add(MeshBuilder.CreateSphere(`fighterEyeR_${this.team}`, { diameter: 0.055, segments: 6 }, scene), faceMat, 0.07, 1.86, 0.13));
    addDetail(add(MeshBuilder.CreateBox(`fighterMouth_${this.team}`, { width: 0.07, height: 0.022, depth: 0.02 }, scene), faceMat, 0, 1.77, 0.15));
    const beanie = add(
      MeshBuilder.CreateSphere(`fighterBeanie_${this.team}`, { diameter: 0.34, segments: 10 }, scene),
      hatMat,
      0,
      1.9,
      0,
    );
    beanie.scaling.y = 0.78;
    addDetail(add(MeshBuilder.CreateCylinder(`fighterBrim_${this.team}`, { diameter: 0.35, height: 0.07, tessellation: 12 }, scene), hatMat, 0, 1.84, 0));
    addDetail(add(MeshBuilder.CreateSphere(`fighterPompom_${this.team}`, { diameter: 0.11, segments: 6 }, scene), accent, 0, 2.02, 0));

    // Шарф цвета команды — издалека видно, чей это боец.
    add(MeshBuilder.CreateTorus(`fighterScarf_${this.team}`, { diameter: 0.3, thickness: 0.1, tessellation: 14 }, scene), accent, 0, 1.71, 0);

    // Руки на шарнирах: правая делает замах и бросок.
    const makeArm = (side) => {
      const pivot = new TransformNode(`fighterArm${side}_${this.team}`, scene);
      pivot.parent = body;
      pivot.position.set(side === 'R' ? 0.3 : -0.3, 1.6, 0);
      const limb = MeshBuilder.CreateCylinder(
        `fighterArmMesh${side}_${this.team}`,
        { diameterTop: 0.15, diameterBottom: 0.12, height: 0.62, tessellation: 8 },
        scene,
      );
      add(limb, jacket, 0, -0.31, 0, pivot);
      const mitten = MeshBuilder.CreateSphere(
        `fighterMitten${side}_${this.team}`,
        { diameter: 0.17, segments: 8 },
        scene,
      );
      add(mitten, accent, 0, -0.66, 0.01, pivot);
      addDetail(mitten);
      return pivot;
    };
    this.armL = makeArm('L');
    this.armR = makeArm('R');

    // Кисть правой руки: к ней крепится снежок.
    this.handR = new TransformNode(`fighterHandR_${this.team}`, scene);
    this.handR.parent = this.armR;
    this.handR.position.set(0, -0.68, 0.02);

    // Ноги в штанах, ботинки.
    const makeLeg = (side) => {
      const pivot = new TransformNode(`fighterLeg${side}_${this.team}`, scene);
      pivot.parent = body;
      pivot.position.set(side === 'R' ? 0.13 : -0.13, 0.9, 0);
      const limb = MeshBuilder.CreateCylinder(
        `fighterLegMesh${side}_${this.team}`,
        { diameterTop: 0.19, diameterBottom: 0.15, height: 0.84, tessellation: 8 },
        scene,
      );
      add(limb, pantsMat, 0, -0.42, 0, pivot);
      const boot = MeshBuilder.CreateBox(
        `fighterBoot${side}_${this.team}`,
        { width: 0.18, height: 0.13, depth: 0.3 },
        scene,
      );
      add(boot, bootMat, 0, -0.85, 0.05, pivot);
      addDetail(boot);
      return pivot;
    };
    this.legL = makeLeg('L');
    this.legR = makeLeg('R');

    // Маячок над головой: бойца видно из-за любого сугроба.
    const beaconMat = new StandardMaterial(`botBeaconMat_${this.team}`, scene);
    beaconMat.diffuseColor = Color3.FromHexString(this.colors.beacon);
    beaconMat.emissiveColor = Color3.FromHexString(this.colors.beacon).scale(0.85);
    beaconMat.specularColor = new Color3(0, 0, 0);
    beaconMat.disableLighting = true;
    this.beacon = MeshBuilder.CreateIcoSphere(
      `botBeacon_${this.team}`,
      { radius: 0.1, subdivisions: 1 },
      scene,
    );
    this.beacon.material = beaconMat;
    this.beacon.position.set(0, 2.28, 0);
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

    this._buildClassProp(parts);

    this.meshes = parts;
    if (this.outlined) this._applyOutline(parts);
    this.detailMeshes = detail;
    if (shadow) {
      // Тени бросают только корпус, бёдра и голова: девятнадцать бойцов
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
    const box = (y, radius, zone) => ({
      kind: 'actor',
      actor: 'bot',
      target: this,
      faction: this.team,
      x: p.x,
      y: p.y + y,
      z: p.z,
      radius,
      zone,
      ref: this.health,
    });
    // Ноги, корпус, голова: попадание в голову бьёт в 1.6 раза сильнее.
    return [box(0.45, 0.28, 'legs'), box(1.32, 0.38, 'body'), box(1.86, 0.24, 'head')];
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
    this.activity = 'сбит';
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

  /**
   * Сбит с ног тараном. Возвращает false, если уже лежит или только встал.
   * Толчок назад — тот же, что у игрока: отлетает и падает.
   */
  knockBy(fromX, fromZ, seconds = KNOCK_TIME) {
    if (!this.health.alive || this.knockT > 0 || this.knockCd > 0) return false;
    this.knockT = seconds;
    this.knockCd = KNOCK_COOLDOWN;
    this.activity = 'сбит с ног';
    this.goal = null;
    this.maneuver = null;
    this.charge = 0;
    this.windup = 0;
    this.scoopPose = false;
    this.stats.falls++;
    this.input.reset();

    const p = this.controller.position;
    const dx = p.x - fromX;
    const dz = p.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    this.controller.velocity.x = (dx / d) * 5.5;
    this.controller.velocity.z = (dz / d) * 5.5;
    this.controller.velocity.y = Math.max(this.controller.velocity.y, 2.1);
    this.controller.onGround = false;
    if (this.sfx) this.sfx.hit(false);
    this._burst(0.9, 8, false);
    return true;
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

  update(dt, targets = null, threats = null) {
    this.time += dt;
    this.input.endFrame();
    this.health.update(dt);

    this.throwCd = Math.max(0, this.throwCd - dt);
    this.looseT = Math.max(0, this.looseT - dt);
    this.kickCd = Math.max(0, this.kickCd - dt);
    this.kickAnimT = Math.max(0, this.kickAnimT - dt);
    this.throwAnimT = Math.max(0, this.throwAnimT - dt);
    this.blindT = Math.max(0, this.blindT - dt);
    this.hopCd = Math.max(0, this.hopCd - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.trickT = Math.max(0, this.trickT - dt);
    this.knockT = Math.max(0, this.knockT - dt);
    this.knockCd = Math.max(0, this.knockCd - dt);

    if (!this.health.alive) {
      this.respawnT = Math.max(0, this.respawnT - dt);
      this.deadT += dt;
      if (this.deadT > 1.0) this.body.setEnabled(false);
      if (this.respawnT <= 0) this._respawn();
      this._animate(dt);
      return;
    }

    this.itemCooldown = Math.max(0, this.itemCooldown - dt);

    // Сбит с ног: лежит, встаёт сам, ничего не делает.
    if (this.knockT > 0) {
      this._clearMove();
      this.controller.load = this.inventory.load;
      this.controller.actionSlow = 0.5;
      this.controller.update(dt, this.input, this.yaw, this.world);
      this._animate(dt);
      return;
    }

    const list = Array.isArray(targets) ? targets : targets ? [targets] : [];
    this.pickTarget(list);

    // Своя точка: долго стоять на ней нельзя — надо расходиться по карте.
    {
      const p = this.controller.position;
      const away = Math.hypot(p.x - this.spawnPoint.x, p.z - this.spawnPoint.z);
      if (away < 17) this.spawnClock = Math.min(12, this.spawnClock + dt);
      else this.spawnClock = Math.max(0, this.spawnClock - dt * 1.5);
    }
    this._targetPos = this.target && this.target.position ? this.target.position : null;

    // Первые секунды после старта — просто стоит и машет: дай себя найти.
    if (this.greetT > 0) {
      this.greetT = Math.max(0, this.greetT - dt);
      this.activity = 'машет тебе';
      this._clearMove();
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

    this._scanThreat(threats);
    this._think(dt);

    this.controller.load = this.inventory.load;
    this.controller.actionSlow = this.scoopPose ? 0.7 : this.goal?.type === 'pack' ? 0.86 : 1;
    this.yaw = dampAngle(this.yaw, this.yawGoal, 9, dt);
    this.controller.update(dt, this.input, this.yaw, this.world);
    this._updateStuck(dt);
    this._animate(dt);
  }

  // ------------------------------------------------------------------ мозги

  _clearMove() {
    for (const key of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft']) this.input.set(key, false);
  }

  /** Прыжок «на ровном месте» — люди так делают, и это сбивает прицел. */
  _hop() {
    if (this.hopCd > 0) return false;
    this.hopCd = 1.2 + this.rng() * 3.2;
    this.input.press('Space');
    return true;
  }

  /** Шаг боком: направление меняется само, чтобы не бегать по струнке. */
  _strafe(dt) {
    this.strafeT -= dt;
    if (this.strafeT <= 0) {
      this.strafeT = 0.3 + this.rng() * (1.6 - this.style.chaos * 0.6);
      if (this.rng() < 0.55 + this.style.chaos * 0.2) this.strafeDir *= -1;
    }
    this.input.set(this.strafeDir > 0 ? 'KeyD' : 'KeyA', true);
    // Иногда сдаёт назад или дёргается вперёд — траектория становится рваной.
    if (this.rng() < dt * (0.5 + this.style.chaos)) this.input.set('KeyS', true);
    if (this.rng() < dt * 0.1 * this.style.chaos) this._hop();
  }

  /** Ищет снежок, который летит прямо в него. */
  _scanThreat(threats) {
    this.threat = null;
    if (!Array.isArray(threats) || !threats.length) return;
    const p = this.controller.position;
    const chestY = p.y + 1.3;
    let best = null;
    let bestT = 1.4;
    for (const ball of threats) {
      if (!ball || !ball.position) continue;
      if (ball.faction === this.team) continue;
      const dx = ball.position.x - p.x;
      const dz = ball.position.z - p.z;
      if (Math.hypot(dx, dz) > 26) continue;
      const vx = ball.vel ? ball.vel.x : 0;
      const vz = ball.vel ? ball.vel.z : 0;
      const vv = vx * vx + vz * vz;
      if (vv < 9) continue;
      const closing = dx * vx + dz * vz;
      if (closing > 0) continue; // уже прошёл мимо
      const t = -closing / vv;
      if (t <= 0 || t > bestT) continue;
      const cx = dx + vx * t;
      const cz = dz + vz * t;
      const cy = ball.position.y + (ball.vel ? ball.vel.y : 0) * t - chestY;
      if (Math.hypot(cx, cz, cy) > 2.2) continue; // пролетит рядом
      // Знак показывает, с какой стороны летит снежок.
      best = { t, side: Math.sign(vx * dz - vz * dx) || 1 };
      bestT = t;
    }
    this.threat = best;
  }

  /** Уворот: шаг в сторону, иногда с подскоком. Не все это умеют одинаково. */
  _runDodge(dt) {
    if (this.dodgeT > 0) {
      this.dodgeT = Math.max(0, this.dodgeT - dt);
      this.input.set(this.dodgeDir > 0 ? 'KeyD' : 'KeyA', true);
      if (this._targetPos) {
        this.yawGoal = Math.atan2(
          this._targetPos.x - this.controller.position.x,
          this._targetPos.z - this.controller.position.z,
        );
      }
      this.activity = 'уходит от снежка';
      if (this.rng() < dt * 2.2) this._hop();
      return true;
    }
    if (!this.threat || this.dodgeCd > 0) return false;
    const skill = this.style.dodge * (this.blindT > 0 ? 0.45 : 1);
    if (this.rng() > 0.25 + skill * 0.7) return false;
    if (this.threat.t > 0.85) return false;
    this.dodgeT = 0.24 + this.rng() * 0.3;
    this.dodgeDir = this.threat.side >= 0 ? 1 : -1;
    this.dodgeCd = 0.45 + this.rng() * 0.85;
    if (this.rng() < 0.3 * this.style.chaos) this._hop();
    this.activity = 'уходит от снежка';
    return true;
  }

  _think(dt) {
    this.scoopPose = false;
    this._clearMove();

    const p = this.controller.position;
    const tp = this._targetPos;
    const dist = tp ? Math.hypot(tp.x - p.x, tp.z - p.z) : Infinity;
    const canFight = Boolean(this.target && this.target.alive && dist < ENGAGE_RANGE);

    // Уворот важнее любого плана: под летящим снежком не стоят.
    // План при этом не сбрасывается — после шага в сторону боец продолжит с того же места.
    if (this._runDodge(dt)) return;

    // Инструмент класса: щит, кирпичи, вода, куча — у каждого своё.
    this._useClassTool(dt);

    // Горсть снега в лицо — когда враг подошёл совсем близко.
    if (
      !this.inventory.hasBall &&
      this.looseT <= 0 &&
      dist < 8 &&
      this.inventory.snow >= LOOSE_SNOW + 2
    ) {
      this._throwLoose();
    }

    // Пауза «по-человечески»: осмотреться, покрутить головой, дразнуть врага.
    if (this.idleT > 0) {
      this.idleT = Math.max(0, this.idleT - dt);
      this.goal = null;
      if (this.tauntT > 0) {
        this.tauntT = Math.max(0, this.tauntT - dt);
        this.activity = 'дразнит';
      } else {
        this.activity = 'осматривается';
      }
      if (tp) {
        const aim = Math.atan2(tp.x - p.x, tp.z - p.z);
        this.yawGoal = aim + (this.tauntT > 0 ? 0 : Math.sin(this.time * 1.9) * 0.9);
      }
      if (this.rng() < dt * 0.9) this._hop();
      return;
    }

    // Рядом враг — рыскание в сторону, в бой.
    if (this.goal && this.goal.type === 'roam' && this._targetPos && dist < 34) {
      this.goal = null;
      this.roamPoint = null;
    }

    if (!this.goal) {
      this._takePile();
      this.goal = this._chooseGoal(dist, canFight);
      this.goalTime = 0;
    }
    this.goalTime += dt;

    // Боком ходят почти всегда — стоящий на месте боец лёгкая мишень.
    const type = this.goal.type;
    if (type !== 'snow' && type !== 'item' && type !== 'kick' && type !== 'retreat') {
      this._strafe(dt);
    }

    const finished = this._runGoal(this.goal, dt, dist);
    if (finished) this.goal = null;
  }

  _chooseGoal(dist, canFight) {
    const inv = this.inventory;
    const hpFrac = this.health.fraction;

    // Застоялся на своей точке — уходит от неё, даже если враг далеко.
    if (this.spawnClock > 3.5 && (!canFight || dist > 30)) return { type: 'roam' };

    // Раненый и осторожный отходит, грест снег на бегу и возвращается с комом.
    if (
      canFight && hpFrac < 0.42 && dist < 28 &&
      this.style.patience > 0.7 && this.rng() < 0.55
    ) {
      return { type: 'retreat' };
    }

    // Иногда боец просто тормозит, крутит головой или дразнится.
    if (!inv.hasBall && this.rng() < 0.06 * this.style.chaos) {
      this.idleT = 0.3 + this.rng() * 0.8;
      this.tauntT = this.rng() < 0.35 ? 0.5 + this.rng() * 0.7 : 0;
      return { type: 'idle' };
    }

    // Фланговый заход: иногда боец уходит в сторону и появляется с другой стороны.
    if (
      canFight && !inv.hasBall && this.stats.throws > 0 &&
      this.rng() < 0.11 * this.style.chaos
    ) {
      return { type: 'roam', flank: true };
    }

    // Рывок в сторону после броска: не стоять на месте под ответным огнём.
    if (this.maneuver) return { type: 'maneuver' };

    if (inv.hasBall) return { type: 'throw' };

    // Таран: разбежаться и снести с ног. Наглые делают это чаще.
    if (canFight && dist > 2.5 && dist < 20 && this.rng() < 0.22 * this.style.aggression) {
      return { type: 'charge' };
    }

    // Врага не видно — не стоим у своей точки, а рыщем по карте
    // (иногда целенаправленно за льдом).
    if (!this._targetPos) {
      if (this.itemCooldown <= 0 && this.rng() < 0.3 * this.style.greed) {
        const slab = this._nearestSlab(60);
        if (slab) return { type: 'roam', slab };
      }
      return { type: 'roam' };
    }

    // Враг далеко — сближаемся бегом, по дороге петляя.
    if (dist > 42) return { type: 'approach' };

    // Что лежит под ногами — подбирает всегда, даже в бою: два шага.
    const rightHere = !inv.item ? this._nearestItem(7) : null;
    if (rightHere) return { type: 'item', item: rightHere };

    // За материалом ходит, когда враг не под самым носом: в упор — сначала бой.
    if (!inv.item && dist > 14) {
      const near = this._nearestItem(22);
      if (near && this.rng() < 0.9) return { type: 'item', item: near };
      if (this.itemCooldown <= 0) {
        const slab = this._nearestSlab(26);
        if (slab && this.rng() < 0.85) return { type: 'kick', slab };
        if (inv.snow < 10) {
          const far = this._nearestSlab(55);
          if (far) return { type: 'roam', slab: far };
        }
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
      case 'maneuver':
        return this._goalManeuver(dt);
      case 'roam':
        return this._goalRoam(goal, dt);
      case 'charge':
        return this._goalCharge(dt);
      case 'retreat':
        return this._goalRetreat(dt);
      case 'idle':
        return true;
      default:
        return true;
    }
  }

  /** Рыскание по карте: своя точка у каждого захода, без привязки к старту. */
  /**
   * Куда рыщет боец: свой сектор карты, далеко от своей точки.
   * Так девятнадцать бойцов расходятся в разные стороны, а не сбиваются в кучу.
   */
  _pickRoamPoint(slab = null, short = false) {
    if (slab) return { x: slab.x, z: slab.z, slab };
    const rng = this.rng;
    const p = this.controller.position;
    const maxR = PLAY_RADIUS - 14;
    const toward = this.team === TEAM_ENEMY ? -1 : 1;

    // Короткий заход в сторону: фланг, а не поход через полкарты.
    if (short) {
      const angle = (rng() - 0.5) * Math.PI * 1.4 + (rng() < 0.5 ? 0 : Math.PI);
      const dist = 9 + rng() * 9;
      const x = clamp(p.x + Math.sin(angle) * dist, -maxR, maxR);
      const z = clamp(p.z + Math.cos(angle) * dist, -maxR, maxR);
      return { x, z };
    }

    let best = null;
    let bestScore = -Infinity;
    for (let attempt = 0; attempt < 10; attempt++) {
      const angle = this.sector + (rng() - 0.5) * 1.5;
      const dist = 30 + rng() * 55;
      let x = p.x + Math.sin(angle) * dist;
      let z = p.z + Math.cos(angle) * dist;
      const r = Math.hypot(x, z);
      if (r > maxR) {
        x *= maxR / r;
        z *= maxR / r;
      }
      const dSpawn = Math.hypot(x - this.spawnPoint.x, z - this.spawnPoint.z);
      // Тянет к чужой половине: расходимся широко, но навстречу врагам.
      const score = dSpawn - Math.abs(Math.hypot(x - p.x, z - p.z) - 45) * 0.25
        + toward * z * 0.5;
      if (score > bestScore) {
        bestScore = score;
        best = { x, z };
      }
      if (dSpawn > 45) break;
    }

    // Сектор понемногу поворачивается: маршруты не повторяются.
    this.sector += 0.6 + rng() * 1.1;
    if (best) return best;

    // Запасной вариант: от своей точки строго вперёд, к чужой половине.
    const away = Math.atan2(p.x - this.spawnPoint.x, p.z - this.spawnPoint.z);
    const angle = away + (rng() - 0.5) * 1.6;
    const dist = 34 + rng() * 22;
    const x = clamp(p.x + Math.sin(angle) * dist, -maxR, maxR);
    const z = clamp(p.z + Math.cos(angle) * dist, -maxR, maxR);
    return { x, z };
  }

  _goalRoam(goal, dt) {
    if (!this.roamPoint) this.roamPoint = this._pickRoamPoint(goal.slab, Boolean(goal.flank));
    const rp = this.roamPoint;
    this.activity = rp.slab ? 'идёт за льдом' : 'рыщет по полю';
    if (this.goalTime > 18) {
      this.roamPoint = null;
      return true;
    }
    const p = this.controller.position;
    const left = Math.hypot(rp.x - p.x, rp.z - p.z);
    if (left < 2.5) {
      this.roamPoint = null;
      // Пришёл к глыбе — значит следующий шаг «ломать лёд».
      if (rp.slab && rp.slab.alive) {
        this.goal = { type: 'kick', slab: rp.slab };
        this.goalTime = 0;
        return false;
      }
      return true;
    }
    // Бежит, а не плетётся: до точки бывает далеко.
    this._moveTo(rp.x, rp.z, dt, 2.5, true);
    if (this.rng() < dt * 0.25) this._hop();
    return false;
  }

  /** Таран: разбежаться и врезаться в врага на полной скорости. */
  _goalCharge(dt) {
    const tp = this._targetPos;
    if (!tp) return true;
    this.activity = 'идёт на таран';
    if (this.goalTime > 2.2) return true;
    const p = this.controller.position;
    const d = Math.hypot(tp.x - p.x, tp.z - p.z);
    if (d < 0.7) return true;
    this._moveTo(tp.x, tp.z, dt, 0.6, true);
    return false;
  }

  /** Рывок в сторону: короткая пробежка, иногда с подскоком. */
  _goalManeuver(dt) {
    const m = this.maneuver;
    if (!m) return true;
    this.activity = 'меняет позицию';
    m.t -= dt;
    if (m.t <= 0) {
      this.maneuver = null;
      return true;
    }
    this._moveTo(m.x, m.z, dt, 0.7, this.style.mobility > 0.65);
    if (this.rng() < dt * 0.45) this._hop();
    return false;
  }

  /** Раненый отходит, грест снег на бегу и возвращается в бой. */
  _goalRetreat(dt) {
    this.activity = 'отходит и лечится';
    if (this.goalTime > 4.5) return true;
    const tp = this._targetPos;
    const p = this.controller.position;
    const ax = tp ? p.x - tp.x : Math.sin(this.yaw);
    const az = tp ? p.z - tp.z : Math.cos(this.yaw);
    const d = Math.hypot(ax, az) || 1;
    this._moveTo(p.x + (ax / d) * 13, p.z + (az / d) * 13, dt, 1.2, true);
    this.scoopPose = true;
    const added = this.inventory.addSnow(SCOOP_RATE * 0.8 * dt);
    if (added > 0 && this.fx && this.rng() < dt * 2) this._burst(1.1, 2, false);
    if (added > 0 && this.sfx && this.rng() < dt * 2) this.sfx.scoop();
    return this.inventory.snow >= SNOW_TARGET;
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

    // Зигзаг: человек не бежит по линейке, он петляет и меняет темп.
    const dx = dest.x - p.x;
    const dz = dest.z - p.z;
    const len = Math.hypot(dx, dz) || 1;
    const amp = 1.6 + this.style.mobility * 4.2;
    const wobble = Math.sin(this.time * (1.1 + this.style.chaos * 1.4) + this.strafeDir) * amp;
    this._moveTo(dest.x + (-dz / len) * wobble, dest.z + (dx / len) * wobble, dt, 4, true);
    if (this.rng() < dt * 0.15) this._hop();
    return false;
  }

  _goalSnow(dt, dist) {
    const inv = this.inventory;
    this.activity = 'нагребает снег на ходу';
    this.scoopPose = true;
    if (this.goalTime > 11) return true;

    const want = inv.item ? Math.max(ITEM_SNOW + 6, 34) : SNOW_TARGET;
    const p = this.controller.position;

    // Гребёт не стоя: пятится от врага и обходит его боком, как живой игрок.
    if (this._targetPos && dist < 34) {
      const dx = p.x - this._targetPos.x;
      const dz = p.z - this._targetPos.z;
      const d = Math.hypot(dx, dz) || 1;
      const back = dist < 13 ? 7 : dist > 26 ? -5 : 0;
      const side = this.strafeDir * (3 + this.style.mobility * 4);
      this._moveTo(
        p.x + (dx / d) * back + (-dz / d) * side,
        p.z + (dz / d) * back + (dx / d) * side,
        dt,
        0.8,
      );
      if (this.rng() < dt * 0.2) this._hop();
    } else if (this.objective) {
      this._moveTo(this.objective.x, this.objective.z, dt, 4);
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
    else this.stats.stoneTaken++;
    this.itemCooldown = ITEM_COOLDOWN;
    this.activity = kind === 'ice' ? 'взял осколок льда' : 'взял камешек';
    if (this.sfx) this.sfx.respawn();
    return true;
  }

  // ------------------------------------------------------------------ класс

  /** Что класс делает помимо снежков: щит, кирпичи, вода, куча. */
  _useClassTool(dt) {
    this.brickCd = Math.max(0, this.brickCd - dt);
    this.waterCd = Math.max(0, this.waterCd - dt);
    const tool = this.classDef.tool;

    if (tool === 'shield') {
      const threat = this.threat;
      const close = Boolean(threat && threat.t < 1.1);
      const brave = this.style.aggression > 0.5 && this._targetPos;
      if (close || (brave && this.rng() < dt * 0.25)) {
        if (!this.shieldUp) {
          this.shieldUp = true;
          this.shieldT = 0;
        }
        this.shieldT += dt;
        this.activity = 'держит ледянку';
      } else if (this.shieldUp) {
        this.shieldUp = false;
        this.shieldT = 0;
      }
      return;
    }
    if (this.shieldUp) {
      this.shieldUp = false;
      this.shieldT = 0;
    }

    if (tool === 'bricks' && this.structures) {
      const hurt = this.health.hp < BOT_MAX_HP * 0.8;
      const underFire = this.threat && this.threat.t < 1.6;
      if ((hurt || underFire) && this.brickCd <= 0 && this.inventory.snow >= 20 && this.rng() < dt * 1.6) {
        const ahead = 2.2;
        const p = this.controller.position;
        const brick = this.structures.placeBrick(
          p.x + Math.sin(this.yaw) * ahead,
          p.z + Math.cos(this.yaw) * ahead,
          this.yaw,
          this.team,
        );
        if (brick) {
          this.inventory.spend(20);
          this.brickCd = 1.6 + this.rng() * 2.4;
          this.stats.bricks++;
          this.activity = 'ставит кирпич';
          if (this.sfx) this.sfx.pack();
        }
      }
      return;
    }

    if (tool === 'water' && this.structures && this.waterCd <= 0) {
      // Саппорт подмораживает свои кирпичи, чтобы стена держалась дольше.
      const p = this.controller.position;
      for (const brick of this.structures.bricks) {
        if (brick.team !== this.team || brick.frozen) continue;
        if (Math.hypot(brick.x - p.x, brick.z - p.z) > 7) continue;
        if (this.structures.freezeBrick(brick)) {
          this.stats.frozenBricks++;
          this.waterCd = 2.5 + this.rng() * 2;
          this.activity = 'морозит кирпич';
        }
        break;
      }
    }
  }

  /** Положить снежок в кучу (саппорт). */
  _dropPile(ball) {
    if (!this.structures || !ball) return null;
    const p = this.controller.position;
    // Куча на каждом шагу не нужна: рядом уже есть — снежок просто уходит в снег.
    if (this.structures.pileNear(p, 5, this.team)) return null;
    if (this.rng() > 0.65) return null;
    const pile = this.structures.addPile(
      p.x + Math.sin(this.yaw) * 0.9,
      p.z + Math.cos(this.yaw) * 0.9,
      ball,
      this.team,
    );
    this.stats.piles = (this.stats.piles || 0) + 1;
    this.activity = 'складывает снежки в кучу';
    return pile;
  }

  /** Взять готовый снежок из кучи, если руки пусты. */
  _takePile() {
    if (!this.structures || this.inventory.item || this.inventory.hasBall) return false;
    const p = this.controller.position;
    const pile = this.structures.pileNear(p, 3.2, this.team);
    if (!pile) return false;
    const ball = this.structures.takePile(pile);
    if (!ball) return false;
    this.inventory.makeBall(ball.kind || 'plain', ball.pack ?? 0.8);
    this.activity = 'берёт снежок из кучи';
    return true;
  }

  _goalPack(dt) {
    const inv = this.inventory;
    if (!inv.canPack() || inv.maxCharge() < 0.05) return true;
    this.activity = 'лепит снежок на ходу';
    if (this.goalTime > 3) return true;

    // Снежок лепится на шаге: в сторону, а если враг далеко — на сближение.
    const tp = this._targetPos;
    const p = this.controller.position;
    if (tp) {
      const d = Math.hypot(tp.x - p.x, tp.z - p.z);
      if (d > KEEP_RANGE) this._moveTo(tp.x, tp.z, dt, KEEP_RANGE - 2, false);
      else this.input.set(this.strafeDir > 0 ? 'KeyD' : 'KeyA', true);
    }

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
    // Саппорт не бросает: снежок ложится в кучу, свои возьмут.
    if (!this.classDef.canThrow) {
      this._dropPile({ kind, pack: charge });
      this.stats.packs++;
      this.charge = 0;
      if (this.sfx) this.sfx.pack();
      this._burst(1.4, 3, false);
      return;
    }
    inv.makeBall(kind, charge);
    this.stats.packs++;
    if (kind === 'ice') this.stats.iceBalls++;
    if (kind === 'stone') this.stats.stoneBalls++;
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
      // Враг сбит: спокойно подходит, снежок держит наготове.
      if (tp) this._moveTo(tp.x, tp.z, dt, 9, false);
      this.windup = 0;
      return this.goalTime > 7;
    }

    if (dist > KEEP_RANGE) {
      this._moveTo(tp.x, tp.z, dt, KEEP_RANGE - 3, this.style.aggression > 0.6);
      this.windup = Math.max(0, this.windup - dt * 2);
      return false;
    }

    // Держит дистанцию: близко — отходит спиной, продолжая целиться.
    if (dist < CLOSE_RANGE) this.input.set('KeyS', true);
    this.yawGoal = Math.atan2(tp.x - this.controller.position.x, tp.z - this.controller.position.z);

    // Замах идёт на ходу (боком бот уже шагает из _think).
    this.windup = Math.min(1, this.windup + dt / (WINDUP_TIME / this.style.tempo));
    const want = clamp(0.45 + dist / 40 - this.style.aggression * 0.2, 0.2, 1);
    const sloppy = this.trickT <= 0 && this.rng() < dt * 0.4 * this.style.chaos;
    if (this.throwCd <= 0 && (this.windup >= want || (sloppy && this.windup > 0.22))) {
      if (sloppy) this.trickT = 2 + this.rng() * 2.5;
      this._releaseThrow(sloppy);
      return true;
    }
    return false;
  }

  _releaseThrow(sloppy = false) {
    const ball = this.inventory.takeBall();
    if (!ball) return;
    if (!this.classDef.canThrow) {
      this._dropPile(ball);
      return;
    }
    const origin = this._handOrigin().clone();
    const dir = this._aimAt(this.target, ball.kind, origin);
    const bigDef = this.classDef.bigBall;
    const big = bigDef && this.rng() < 0.32 && this.inventory.snow >= 25;
    if (this.snowballs) {
      this.snowballs.throwBall(origin, dir, {
        kind: ball.kind,
        charge: big ? 1 : ball.pack,
        windup: this.windup,
        spread: sloppy ? 0.085 : 0.035,
        faction: this.team,
        thrower: this,
        damage: big
          ? bigDef.damage
          : kindDamage(ball.kind, ball.pack) * (this.classDef.damageMult || 1),
        radius: big ? bigDef.radius : undefined,
        speed: big ? bigDef.speed : undefined,
      });
      if (big) {
        this.inventory.spend(25);
        this.stats.bigBalls++;
      }
    }
    if (this.sfx) this.sfx.whoosh(0.4 + this.windup * 0.5);
    this.throwAnimT = 0.3;
    this.throwCd = (1.1 + this.rng() * 1.5) / Math.max(0.6, this.style.tempo);
    this.stats.throws++;
    if (ball.kind === 'ice') this.stats.iceThrows = (this.stats.iceThrows || 0) + 1;
    if (ball.kind === 'stone') this.stats.stoneThrows = (this.stats.stoneThrows || 0) + 1;
    this.windup = 0;
    this._burst(1.4, 5, false);

    // Сразу после броска — рывок в сторону: не стоять мишенью.
    const p = this.controller.position;
    const side = this.rng() < 0.5 ? -1 : 1;
    const away = 3 + this.rng() * 7;
    this.maneuver = {
      x: p.x + Math.cos(this.yaw) * side * away,
      z: p.z - Math.sin(this.yaw) * side * away,
      t: 0.45 + this.rng() * 1.1,
    };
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

    // Боец не снайпер: рука дрожит, а со снегом в глазах — совсем беда.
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
    this.input.set('ShiftLeft', Boolean(sprint) && d > 2.5);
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
      const knocked = this.knockT > 0;
      this.body.rotation.x = damp(
        this.body.rotation.x,
        knocked ? -1.25 : this.health.hurtT * 0.4,
        knocked ? 12 : 10,
        dt,
      );
      this.body.position.y = damp(this.body.position.y, knocked ? 0.08 : bob, 12, dt);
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
    this.knockT = 0;
    this.knockCd = 0;
    this.roamPoint = null;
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
