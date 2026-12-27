import { Vector3 } from '@babylonjs/core';
import {
  PACK_TIME,
  SCOOP_RATE,
  WINDUP_TIME,
  kindDamage,
  kindSpeed,
  packLabel,
} from './snowballKinds.js';
import { raycastTerrain } from '../world/terrain.js';
import { Health } from './health.js';
import { angleDelta } from '../core/mathutil.js';
import { TEAM_ALLY, TEAM_ENEMY } from './teams.js';
import { CLASS_IDS, classDef } from './classes.js';
import { skinById } from './skins.js';
import { Structures } from './structures.js';
import {
  BLIND_TIME,
  BODY_REACH,
  KICK_ARC,
  KICK_COOLDOWN,
  KICK_DAMAGE,
  KICK_RANGE,
  KNOCK_COOLDOWN,
  KNOCK_SPEED,
  KNOCK_STUMBLE,
  KNOCK_TIME,
  PLAYER_DOWN_TIME,
  PLAYER_MAX_HP,
  PLAYER_REGEN_DELAY,
  PLAYER_REGEN_RATE,
  zoneMul,
} from './combat.js';

/** Сколько снега уходит на горсть, которую кидают в лицо. */
const LOOSE_SNOW = 5;
/** Радиус, в котором сугробы дают снег быстрее. */
const MOUND_RANGE = 3.4;
const SPAWN = { x: 0, z: 0 };

/** Заглушка ввода, пока игрок сбит: ничего не нажимается. */
const NULL_INPUT = {
  active: true,
  isDown: () => false,
  wasPressed: () => false,
  takeLook: () => ({ x: 0, y: 0 }),
  left: false,
  leftPressed: false,
  rightPressed: false,
  fallback: true,
  sensitivityScale: 1,
};

const ITEM_NAMES = { ice: 'осколок льда', stone: 'камешек' };

/**
 * Один матч.
 *
 * Бросок в два зажатия: первое лепит снежок (он остаётся в руке), второе —
 * замах, и чем дольше держишь, тем быстрее полетит. Плюс пинок ногой по льду,
 * горсть снега в лицо, подбор осколков с камешками и бой с бойцами обеих команд:
 * снежки бьют по здоровью, ледяной — больнее всех.
 */
export class GameSession {
  constructor({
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
    mounds = [],
    bot = null,
    bots = null,
    structures = null,
    classId = 'damager',
    skinId = 'blue',
  }) {
    this.input = input;
    this.player = player;
    this.cameraRig = cameraRig;
    this.viewModel = viewModel;
    this.snowballs = snowballs;
    this.inventory = inventory;
    this.supplies = supplies;
    this.fx = fx;
    this.sfx = sfx;
    this.hud = hud;
    this.world = world || { circles: [], boxes: [] };
    this.mounds = mounds;
    /** Бойцы обеих команд: 9 своих и 10 вражеских. */
    this.bots = [];
    if (Array.isArray(bots)) this.bots.push(...bots.filter(Boolean));
    else if (bot) this.bots.push(bot);
    /** Счёт по сбитым. */
    this.score = { [TEAM_ALLY]: 0, [TEAM_ENEMY]: 0 };
    /** Ближайший живой враг — для панели и маркера. */
    this.nearestEnemy = null;

    /** Класс и скин игрока: из меню. */
    this.classId = CLASS_IDS.includes(classId) ? classId : 'damager';
    this.classDef = classDef(this.classId);
    this.skinId = skinById(skinId).id;
    this.skin = skinById(this.skinId);

    /** Постройки: кирпичи строителя и кучи снежков саппорта. */
    this.structures = structures || new Structures(this.snowballs.scene);
    for (const b of this.bots) if (!b.structures) b.structures = this.structures;

    /** Инструменты класса. */
    this.shieldUp = false;
    this.shieldT = 0;
    this.bigT = 0;
    this.bigCharge = 0;
    this.bigCd = 0;
    this.brickCd = 0;
    this.waterT = 0;
    this.pileCd = 0;

    if (this.inventory && typeof this.inventory.setCapacity === 'function') {
      this.inventory.setCapacity(this.classDef.maxSnow);
    }

    /** Здоровье игрока: восстанавливается, если по нему не попадали. */
    this.health = new Health(PLAYER_MAX_HP, {
      regenDelay: PLAYER_REGEN_DELAY,
      regenRate: PLAYER_REGEN_RATE,
    });
    this.downed = false;
    this.downT = 0;
    /** Сбит с ног тараном: лежит, не слушается клавиш. */
    this.knockT = 0;
    this.knockCd = 0;

    this.active = false;
    /** 'idle' | 'scoop' | 'pack' | 'windup' */
    this.mode = 'idle';
    /** Плотность кома при лепке, 0..1. */
    this.charge = 0;
    /** Замах перед броском, 0..1. */
    this.windup = 0;
    this.scooping = false;
    this.scoopAccum = 0;
    this.nearMound = false;
    this.nearSlab = null;
    this.kickCooldown = 0;
    this.bigCd = 0;

    this.stats = {
      throws: 0,
      packs: 0,
      kicks: 0,
      iceBroken: 0,
      iceTaken: 0,
      stoneTaken: 0,
      loose: 0,
      hits: 0,
      damage: 0,
      kills: 0,
      downs: 0,
    };

    this._origin = new Vector3();
    this._aim = new Vector3();
    this._targetPoint = new Vector3();
    this._handPos = new Vector3();
    this._throwFrom = new Vector3();

    this.snowballs.onHit = (info) => this._onImpact(info);
    this.supplies.onBreak = (slab, position) => {
      this.sfx.destroy();
      this.fx.debrisBurst(position, 14, 5);
      this.hud.toast('Глыба льда раскололась — забери осколок', 2200);
    };
  }

  get state() {
    return this.stats;
  }

  begin() {
    this.active = true;

    // Без этого флага Input игнорирует клавиши и мышь — играть нельзя.
    this.input.active = true;
    this.hud.show();
    this.hud.setTally(this.stats);
    this.hud.setPrompt(null);
  }

  pause() {
    this.active = false;
    this.input.active = false;
    this.mode = 'idle';
    this.charge = 0;
    this.windup = 0;
    this.scooping = false;
    this.input.reset();
    this.hud.setPrompt(null);
    this.hud.setCharge(0, false, '', '');
    this.hud.setPauseStats(this.stats);
  }

  resume() {
    this.active = true;
    this.input.active = true;
  }

  reset() {
    this.player.spawn(SPAWN.x, SPAWN.z);
    this.cameraRig.yaw = 0;
    this.cameraRig.pitch = -0.05;
    this.inventory.reset();
    this.snowballs.reset();
    this.supplies.reset();
    this.health.reset();
    this.downed = false;
    this.downT = 0;
    this.knockT = 0;
    this.knockCd = 0;
    if (this.cameraRig) this.cameraRig.knockRoll = 0;
    for (const b of this.bots) b.reset();
    this.score[TEAM_ALLY] = 0;
    this.score[TEAM_ENEMY] = 0;
    this.nearestEnemy = null;
    this.mode = 'idle';
    this.charge = 0;
    this.windup = 0;
    this.scooping = false;
    this.scoopAccum = 0;
    this.kickCooldown = 0;
    this.nearSlab = null;
    if (this.structures) this.structures.reset();
    this.shieldUp = false;
    this.shieldT = 0;
    this.bigT = 0;
    this.bigCd = 0;
    this.bigCharge = 0;
    this.brickCd = 0;
    this.waterT = 0;
    this.pileCd = 0;
    for (const key of Object.keys(this.stats)) this.stats[key] = 0;
    this.hud.setTally(this.stats);
    this.hud.setItem(null);
    this.hud.setPrompt(null);
    this.hud.setHealth(this.health);
    this.hud.setDowned(false);
    this.hud.setTarget(null);
  }

  // ------------------------------------------------------------------ frame

  update(dt) {
    if (!this.active) return;
    const { player, cameraRig, inventory } = this;
    this.health.update(dt);

    // Сбитого игрока никто не слушает: ни клавиш, ни мыши.
    if (this.downed) {
      this.downT = Math.max(0, this.downT - dt);
      if (this.downT <= 0) this._revivePlayer();
    }

    // Таран: пока лежишь, управление не работает, камера заваливается набок.
    this.knockT = Math.max(0, this.knockT - dt);
    this.knockCd = Math.max(0, this.knockCd - dt);
    if (this.knockT <= 0 && cameraRig.knockRoll) cameraRig.knockRoll = 0;
    const staggered = this.downed || this.knockT > 0;
    const input = staggered ? NULL_INPUT : this.input;
    // Пока лежишь, накопленный поворот мыши сбрасываем: вставать с рывком камеры глупо.
    if (staggered) this.input.takeLook();

    cameraRig.updateLook(dt, input);

    player.load = inventory.load;
    player.actionSlow = this.downed
      ? 0.25
      : this.knockT > 0
        ? 0.35
      : this.mode === 'scoop'
        ? 0.7
        : this.mode === 'pack'
          ? 0.86
          : this.mode === 'windup'
            ? 0.9
            : this.shieldUp
              ? classDef('knight').shield.slow
              : 1;
    player.update(dt, input, cameraRig.yaw, this.world);
    cameraRig.updateTransform(dt, player);

    if (staggered) {
      this.mode = 'idle';
      this.charge = 0;
      this.windup = 0;
      this.scooping = false;
    } else {
      this._updateScoop(dt);
      this._updateThrow(dt);
      this._updateLooseThrow();
      this._updateKick(dt);
      this._updatePickup(dt);
      this._updateClassTool(dt);
      this._updateSummon();
    }

    this.viewModel.sync({
      mode: this.mode,
      charge: this.charge,
      windup: this.windup,
      load: inventory.load,
      kind: inventory.kind(),
      item: inventory.item,
      ball: inventory.ball,
    });
    this.viewModel.update(dt);

    this._computeAim();
    this._updateBots(dt);
    this._bodyChecks();

    this.snowballs.update(dt, this.world, this._targets());

    // Траектория видна всегда, когда в руке лежит слепленный снежок:
    // во время замаха она вытягивается вместе со скоростью.
    const ball = inventory.ball;
    this.snowballs.updatePreview(
      this._origin,
      this._aim,
      ball ? ball.kind : currentKind(inventory),
      this.mode === 'windup' ? this.windup : 0,
      Boolean(ball),
    );

    this._updateHud(dt);
  }

  // ------------------------------------------------------------------ snow

  _updateScoop(dt) {
    const busy = this.mode === 'pack' || this.mode === 'windup';
    const wants = this.input.isDown('KeyF') && !busy;
    this.nearMound = this._isNearMound();

    if (!wants) {
      this.scooping = false;
      if (this.mode === 'scoop') this.mode = 'idle';
      return;
    }

    if (this.inventory.full) {
      this.scooping = false;
      if (this.mode === 'scoop') this.mode = 'idle';
      return;
    }

    this.mode = 'scoop';
    this.scooping = true;
    const rate = SCOOP_RATE * (this.nearMound ? 1.5 : 1) * (this.player.speed > 4 ? 0.7 : 1);
    const added = this.inventory.addSnow(rate * dt);
    this.scoopAccum += added;

    if (this.scoopAccum > 13) {
      this.scoopAccum = 0;
      this.sfx.scoop();
      this._handPos.copyFrom(this.player.position);
      this._handPos.y += 1.1;
      this.fx.burst(this._handPos, 3, false);
    }

    if (this.inventory.full) {
      this.hud.toast('Полные руки снега — далеко с таким не уйти', 2000);
    }
  }

  _isNearMound() {
    if (!this.mounds || !this.mounds.length) return false;
    const p = this.player.position;
    for (const mound of this.mounds) {
      const reach = Math.max(MOUND_RANGE, mound.radius + 1.2);
      if ((mound.x - p.x) ** 2 + (mound.z - p.z) ** 2 < reach * reach) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ pack & throw

  /**
   * Два зажатия ЛКМ: первое лепит снежок, второе — замах и бросок.
   */
  _updateThrow(dt) {
    const { input, inventory } = this;

    if (this.mode === 'pack') {
      const packSpeed = Math.max(0.2, this.classDef.packMult || 1);
      this.charge = Math.min(inventory.maxCharge(), this.charge + dt / (PACK_TIME / packSpeed));
      if (!input.left) {
        const pack = this.charge;
        this.mode = 'idle';
        this.charge = 0;
        if (pack > 0.05) this._finishPack(pack);
      }
      return;
    }

    if (this.mode === 'windup') {
      this.windup = Math.min(1, this.windup + dt / WINDUP_TIME);
      if (!input.left) {
        const windup = this.windup;
        this.mode = 'idle';
        this.windup = 0;
        this._releaseThrow(windup);
      }
      return;
    }

    if (!input.leftPressed) return;

    if (inventory.hasBall) {
      this.mode = 'windup';
      this.windup = 0;
      this.scooping = false;
      this.sfx.pack();
      return;
    }

    if (inventory.canPack()) {
      this.mode = 'pack';
      this.charge = 0;
      this.scooping = false;
      this.sfx.pack();
      return;
    }

    this.hud.toast(
      inventory.item ? 'Мало снега — облепить нечем, зажми F' : 'Снега мало — зажми F и нагреби',
      1800,
    );
  }

  /** Снежок слеплен и лёг в руку. Снег и предмет тратятся здесь. */
  _finishPack(pack) {
    const { inventory } = this;
    if (!inventory.canPack()) return;

    const kind = currentKind(inventory);
    inventory.spend(inventory.cost(pack));
    if (kind !== 'plain') {
      inventory.takeItem();
      this.hud.setItem(null);
    }
    // Саппорт не бросает: готовый снежок сразу уходит в кучу для своих.
    if (!this.classDef.canThrow) {
      this.stats.packs++;
      this.sfx.pack();
      this._handPos.copyFrom(this._origin);
      this.fx.burst(this._handPos, Math.round(2 + pack * 4), false);
      this._dropPile({ kind, pack });
      return;
    }

    inventory.makeBall(kind, pack);
    this.stats.packs++;
    this.sfx.pack();

    this._handPos.copyFrom(this._origin);
    this.fx.burst(this._handPos, Math.round(2 + pack * 4), false);

    if (this.stats.packs === 1) {
      this.hud.toast('Снежок в руке — зажми ЛКМ ещё раз и отпусти', 3000);
    }
  }

  /** Второе зажатие отпущено: летит с силой, набранной за замах. */
  _releaseThrow(windup) {
    const { inventory, snowballs, viewModel, sfx } = this;
    const ball = inventory.takeBall();
    if (!ball) return;

    this._computeAim();
    this._throwFrom.copyFrom(this._origin);

    snowballs.throwBall(this._throwFrom, this._aim, {
      kind: ball.kind,
      charge: ball.pack,
      windup,
      damage: kindDamage(ball.kind, ball.pack) * (this.classDef.damageMult || 1),
      faction: TEAM_ALLY,
      thrower: 'player',
    });
    viewModel.playThrow();
    sfx.whoosh(0.35 + windup * 0.65);
    this.stats.throws++;

    this._handPos.copyFrom(this._throwFrom);
    this.fx.burst(this._handPos, Math.round(4 + windup * 8), windup > 0.6);
  }

  _updateLooseThrow() {
    const { input, inventory } = this;
    const rightClick = input.rightPressed && !input.fallback;
    if (!input.wasPressed('KeyQ') && !rightClick) return;
    if (this.mode === 'pack' || this.mode === 'windup') return;
    if (!this.classDef.canThrow) {
      this.hud.toast('Саппорт не бросает снежки — лепи в кучу, её возьмут свои', 1800);
      return;
    }

    if (inventory.snow < LOOSE_SNOW + 1) {
      this.hud.toast('Горсть снега — нужен снег в руках', 1600);
      return;
    }

    this._computeAim();
    this._throwFrom.copyFrom(this._origin);
    inventory.spend(LOOSE_SNOW);
    this.snowballs.throwBall(this._throwFrom, this._aim, {
      kind: 'loose',
      charge: 0.3,
      windup: 0.3,
      spread: 0.055,
    });
    this.viewModel.playLoose();
    this.sfx.whoosh(0.2);
    this.stats.throws++;
    this.stats.loose++;
    this.hud.setTally(this.stats);
    this._handPos.copyFrom(this._throwFrom);
    this.fx.burst(this._handPos, 5, false);
  }

  // ------------------------------------------------------------------ kick

  _updateKick(dt) {
    if (this.kickCooldown > 0) this.kickCooldown = Math.max(0, this.kickCooldown - dt);
    this.nearSlab = this._nearestSlab();
    if (this.input.wasPressed('KeyV')) this._kick();
  }

  /** Глыба прямо перед игроком, в пределах пинка. */
  /** Кирпич вплотную перед игроком — его ломает пинок. */
  _nearestBrick() {
    if (!this.structures) return null;
    const p = this.player.position;
    const yaw = this.cameraRig.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    let best = null;
    let bestDist = KICK_RANGE + 0.6;
    for (const brick of this.structures.bricks) {
      const dx = brick.x - p.x;
      const dz = brick.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > bestDist) continue;
      if (dist > 0.001 && (dx * fx + dz * fz) / dist < KICK_ARC) continue;
      bestDist = dist;
      best = brick;
    }
    return best;
  }

  _nearestSlab() {
    const p = this.player.position;
    const yaw = this.cameraRig.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    let best = null;
    let bestDist = Infinity;

    for (const slab of this.supplies.slabs) {
      if (!slab.alive) continue;
      const dx = slab.x - p.x;
      const dz = slab.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > KICK_RANGE + slab.radius * 0.75) continue;
      if (dist > 0.001 && (dx * fx + dz * fz) / dist < KICK_ARC) continue;
      if (dist < bestDist) {
        bestDist = dist;
        best = slab;
      }
    }
    return best;
  }

  _kick() {
    if (this.kickCooldown > 0) return;
    this.kickCooldown = KICK_COOLDOWN;
    this.stats.kicks++;

    this.viewModel.playKick();
    this.cameraRig.kickDip = 0.15;
    this.sfx.kick();

    this._handPos.copyFrom(this.player.position);
    this._handPos.y += 0.25;
    this.fx.burst(this._handPos, 6, false);

    // Ближний удар по кирпичу строителя: стены ломаются вплотную.
    const brick = this._nearestBrick();
    if (brick) {
      const result = this.structures.damageBrick(brick, 1);
      this.hud.hit();
      this.sfx.hit(true);
      this.fx.debrisBurst(new Vector3(brick.x, brick.y, brick.z), 7, 3);
      if (result.broken) this.hud.popup('кирпич разбит');
      return;
    }

    const slab = this.nearSlab;
    if (!slab) return;

    const result = this.supplies.hitSlab(slab, KICK_DAMAGE);
    if (!result) return;

    this.hud.hit();
    this.sfx.hit(true);
    this.fx.debrisBurst(new Vector3(slab.x, slab.y, slab.z), 8, 3.5);
    if (result.broken) {
      this.stats.iceBroken++;
      this.hud.setTally(this.stats);
      this.hud.popup('лёд расколот пинком');
    }
  }

  // ------------------------------------------------------------------ items

  _updatePickup(dt) {
    const { inventory, supplies, input, hud } = this;
    const handsFree = inventory.item === null;
    const result = supplies.update(dt, this.player.position, handsFree, true);
    if (result && result.taken) this._grantItem(result.taken);

    const near = supplies.nearby;
    if (!near) {
      // Куча снежков саппорта: подойти и взять готовый.
      const pile = inventory.hasBall
        ? null
        : this.structures.pileNear(this.player.position, 2.4, TEAM_ALLY);
      if (pile) {
        hud.setPrompt('E — взять снежок из кучи');
        if (input.wasPressed('KeyE')) {
          const ball = this.structures.takePile(pile);
          if (ball) {
            inventory.makeBall(ball.kind, ball.pack);
            this.sfx.pack();
            hud.toast('Снежок из кучи — в руке', 1400);
          }
        }
        return;
      }
      hud.setPrompt(this.nearSlab ? 'V — пнуть глыбу льда' : null);
      return;
    }

    if (!handsFree) {
      hud.setPrompt('Руки заняты — слепи снежок с тем, что есть');
      return;
    }

    const name = ITEM_NAMES[near.kind] || 'предмет';
    hud.setPrompt(`E — взять ${name}`);
    if (input.wasPressed('KeyE')) {
      if (supplies.pick(near.kind)) this._grantItem(near.kind);
    }
  }

  _grantItem(kind) {
    this.inventory.setItem(kind);
    if (kind === 'ice') this.stats.iceTaken++;
    else this.stats.stoneTaken++;
    this.sfx.respawn();
    this.hud.setItem(kind);
    this.hud.setTally(this.stats);
    this.hud.toast(
      kind === 'ice'
        ? 'Осколок льда в руке — следующий снежок будет ледяным'
        : 'Камешек в руке — облепи снегом, полетит быстрее',
      2400,
    );
  }

  // ------------------------------------------------------------------ aiming

  _computeAim() {
    const { cameraRig, viewModel } = this;
    const eye = cameraRig.eye;
    const dir = cameraRig.direction;

    const hit = raycastTerrain(eye, dir, 130);
    this._targetPoint.copyFrom(hit.point);

    viewModel.getThrowOrigin(this._origin, dir);

    this._aim.copyFrom(this._targetPoint).subtractInPlace(this._origin);
    if (this._aim.lengthSquared() < 4) this._aim.copyFrom(dir);
    this._aim.normalize();
    return this._aim;
  }

  // ------------------------------------------------------------------ бот и цели

  /** Цели для летящих снежков: глыбы, все бойцы и сам игрок. */
  _targets() {
    const list = this.supplies.colliders();
    if (this.structures) list.push(...this.structures.colliders());
    if (this.health.alive && !this.downed) list.push(...this._playerHitboxes());
    for (const b of this.bots) list.push(...b.hitboxes());
    return list;
  }

  /** Кого можно бить: игрок и все бойцы, с командой и скоростью. */
  _actors() {
    const list = [];
    if (this.health.alive) {
      list.push({
        team: TEAM_ALLY,
        kind: 'player',
        position: this.player.position,
        velocity: this.player.velocity,
        alive: !this.downed,
      });
    }
    for (const b of this.bots) {
      list.push({
        team: b.team,
        kind: 'bot',
        position: b.position,
        velocity: b.controller.velocity,
        alive: b.alive,
      });
    }
    return list;
  }

  /** Два шара вместо тела игрока: грудь и голова. */
  _playerHitboxes() {
    const p = this.player.position;
    return [
      {
        kind: 'actor',
        actor: 'player',
        target: 'player',
        faction: TEAM_ALLY,
        x: p.x,
        y: p.y + 1.05,
        z: p.z,
        radius: 0.44,
        zone: 'body',
        ref: this.health,
      },
      {
        kind: 'actor',
        actor: 'player',
        target: 'player',
        faction: TEAM_ALLY,
        x: p.x,
        y: p.y + 1.62,
        z: p.z,
        radius: 0.3,
        zone: 'head',
        ref: this.health,
      },
    ];
  }

  /** B — поставить ближайшего врага прямо перед собой (проверка, что они есть). */
  _updateSummon() {
    if (!this.input.wasPressed('KeyB')) return;
    const enemies = this.bots.filter((b) => b.team === TEAM_ENEMY);
    if (!enemies.length) {
      this.hud.toast('Врагов нет на этой карте', 2000);
      return;
    }
    const p = this.player.position;
    let target = null;
    let bestDist = Infinity;
    for (const b of enemies) {
      if (!b.alive) continue;
      const d = Math.hypot(b.position.x - p.x, b.position.z - p.z);
      if (d < bestDist) {
        bestDist = d;
        target = b;
      }
    }
    if (!target) {
      this.hud.toast('Все враги рассыпаны — сейчас вернутся', 2000);
      return;
    }
    const info = target.summon(this.player.position, this.cameraRig.yaw, 2.6);
    if (!info.alive) {
      this.hud.toast(
        `Сбит, вернётся через ${Math.max(0, info.respawnT).toFixed(1)} с`,
        2200,
      );
      return;
    }
    this.hud.popup('враг здесь');
    this.hud.toast(
      `${target.name} перед тобой: ${info.meshes} деталей, ${info.hp} HP, ${info.distance.toFixed(1)} м`,
      3000,
    );
  }

  /** Ближайший живой враг: HP, дистанция, куда он и виден ли. */
  _botStatus() {
    const p = this.player.position;
    let best = null;
    let bestDist = Infinity;
    for (const b of this.bots) {
      if (b.team !== TEAM_ENEMY || !b.alive) continue;
      const d = Math.hypot(b.position.x - p.x, b.position.z - p.z);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    this.nearestEnemy = best;
    if (!best) return null;

    const status = best.status(p);
    const toBot = Math.atan2(best.position.x - p.x, best.position.z - p.z);
    status.bearing = angleDelta(this.cameraRig.yaw, toBot);
    status.inView = Math.abs(status.bearing) < 0.62;
    return status;
  }

  _updateBots(dt) {
    if (!this.bots.length) return;
    // Бойцы, добавленные после старта, тоже получают постройки: кирпичи и кучи общие.
    for (const bot of this.bots) if (!bot.structures) bot.structures = this.structures;
    const actors = this._actors();
    const flying = this.snowballs && typeof this.snowballs.flyingBalls === 'function'
      ? this.snowballs.flyingBalls()
      : null;
    const eye = this.player.position;
    for (const bot of this.bots) {
      bot.update(dt, actors, flying);
      const distance = Math.hypot(bot.position.x - eye.x, bot.position.z - eye.z);
      bot.setViewDistance(distance);
    }
  }

  /** Сколько своих и врагов ещё на ногах. */
  teamState() {
    let allyAlive = this.health.alive && !this.downed ? 1 : 0;
    let enemyAlive = 0;
    let allyBots = 0;
    let enemyBots = 0;
    for (const b of this.bots) {
      if (b.team === TEAM_ALLY) {
        allyBots++;
        if (b.alive) allyAlive++;
      } else {
        enemyBots++;
        if (b.alive) enemyAlive++;
      }
    }
    return {
      ally: { alive: allyAlive, total: allyBots + 1, score: this.score[TEAM_ALLY] },
      enemy: { alive: enemyAlive, total: enemyBots, score: this.score[TEAM_ENEMY] },
    };
  }

  // ------------------------------------------------------------------ класс

  /** Сменить класс: ёмкость, инструмент, сброс зарядов. */
  setClass(id) {
    if (!CLASS_IDS.includes(id)) return this.classDef;
    this.classId = id;
    this.classDef = classDef(id);
    this.shieldUp = false;
    this.shieldT = 0;
    this.bigT = 0;
    this.bigCd = 0;
    this.bigCharge = 0;
    this.brickCd = 0;
    this.waterT = 0;
    if (this.mode === 'pack' || this.mode === 'windup') this.mode = 'idle';
    this.inventory.setCapacity(this.classDef.maxSnow);
    if (this.hud.setClass) this.hud.setClass(this.classDef, this.skin);
    return this.classDef;
  }

  /** Сменить скин (расцветку). */
  setSkin(id) {
    this.skin = skinById(id);
    this.skinId = this.skin.id;
    if (this.viewModel && this.viewModel.setSkin) this.viewModel.setSkin(this.skin);
    if (this.hud.setClass) this.hud.setClass(this.classDef, this.skin);
    return this.skin;
  }

  get isSupport() {
    return !this.classDef.canThrow;
  }

  /** Клавиша R и всё, что за ней стоит: пистолет, ведро, кирпичи, ледянка. */
  _updateClassTool(dt) {
    this.bigCd = Math.max(0, this.bigCd - dt);
    this.brickCd = Math.max(0, this.brickCd - dt);
    this.waterT = Math.max(0, this.waterT - dt);
    this.pileCd = Math.max(0, this.pileCd - dt);
    const tool = this.classDef.tool;

    if (tool === 'shield') {
      const up = this.input.isDown('KeyR') && this.health.alive && !this.downed;
      if (up && !this.shieldUp) {
        this.shieldUp = true;
        this.shieldT = 0;
        this.sfx.pack();
        this.hud.setPrompt('щит поднят');
      } else if (!up && this.shieldUp) {
        this.shieldUp = false;
        this.hud.setPrompt(null);
      }
      if (this.shieldUp) this.shieldT += dt;
      return;
    }

    if (tool === 'water') {
      if (this.input.wasPressed('KeyR')) this._shootWater();
      return;
    }

    if (tool === 'bricks') {
      if (this.input.wasPressed('KeyR')) this._placeBrick();
      return;
    }

    if (tool === 'bucket') {
      // Зажать R — накатить большой ком, отпустить — бросить.
      if (this.input.isDown('KeyR') && this.bigCd <= 0 && this.health.alive) {
        this.bigCharge = Math.min(1, this.bigCharge + dt / 1.1);
        this.hud.setCharge(this.bigCharge, true, `большой ком ${Math.round(this.bigCharge * 100)}%`, 'pack');
        if (this.input.wasPressed('KeyR')) this.hud.toast('Большой ком — отпусти R, чтобы бросить', 1400);
      } else if (!this.input.isDown('KeyR') && this.bigCharge > 0) {
        if (this.bigCharge > 0.35) this._throwBigBall();
        this.bigCharge = 0;
        this.hud.setCharge(0, false, '', '');
      }
    }
  }

  /** Водяной пистолет саппорта: замораживает кирпичи перед собой. */
  _shootWater() {
    if (this.waterT > 0) return null;
    this.waterT = 0.35;
    this.sfx.whoosh(0.2);
    const p = this.player.position;
    const yaw = this.cameraRig.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);

    this._handPos.copyFrom(p);
    this._handPos.y += 1.35;
    this._handPos.x += fx * 0.5;
    this._handPos.z += fz * 0.5;
    this.fx.burst(this._handPos, 5, false);

    let frozen = 0;
    for (const brick of this.structures.bricks) {
      const dx = brick.x - p.x;
      const dz = brick.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 9) continue;
      if (dist > 0.001 && (dx * fx + dz * fz) / dist < 0.35) continue;
      if (brick.team !== TEAM_ALLY && brick.frozen) continue;
      if (this.structures.freezeBrick(brick)) frozen++;
    }
    if (frozen > 0) {
      this.stats.frozen = (this.stats.frozen || 0) + frozen;
      this.hud.popup('кирпич во льду', 'hit');
      this.hud.toast(`Стена укреплена льдом: ${frozen}`, 1600);
    } else {
      this.hud.toast('Пистолет бьёт водой — нужен кирпич перед тобой', 1400);
    }
    return frozen;
  }

  /** Кирпич из снега перед собой (строитель). */
  _placeBrick() {
    const def = this.classDef.brick;
    if (this.brickCd > 0) return null;
    if (this.inventory.snow < def.cost) {
      this.hud.toast(`На кирпич нужно ${def.cost} снега — зажми F`, 1600);
      return null;
    }
    const p = this.player.position;
    const yaw = this.cameraRig.yaw;
    const x = p.x + Math.sin(yaw) * def.range;
    const z = p.z + Math.cos(yaw) * def.range;
    const brick = this.structures.placeBrick(x, z, yaw, TEAM_ALLY);
    this.inventory.spend(def.cost);
    this.brickCd = def.cooldown;
    this.stats.bricks = (this.stats.bricks || 0) + 1;
    this.sfx.pack();
    this._handPos.copyFrom(p);
    this._handPos.y += 1.1;
    this.fx.burst(this._handPos, 4, false);
    this.hud.toast('Кирпич поставлен — из кирпичей получается стена', 1300);
    return brick;
  }

  /** Большой ком защитника: медленный, тяжёлый, бьёт очень больно. */
  _throwBigBall() {
    const big = this.classDef.bigBall;
    if (!big || this.bigCd > 0) return null;
    if (this.inventory.snow < 25) {
      this.hud.toast('На большой ком нужно 25 снега — зажми F', 1600);
      return null;
    }
    this._computeAim();
    this._throwFrom.copyFrom(this._origin);
    this.inventory.spend(25);
    const ball = this.snowballs.throwBall(this._throwFrom, this._aim, {
      kind: 'plain',
      charge: 1,
      windup: this.bigCharge,
      damage: big.damage,
      radius: big.radius,
      speed: big.speed,
      faction: TEAM_ALLY,
      thrower: 'player',
    });
    this.bigCd = big.cooldown;
    this.viewModel.playThrow();
    this.sfx.whoosh(1);
    this.cameraRig.kickDip = Math.max(this.cameraRig.kickDip, 0.12);
    this.stats.bigThrows = (this.stats.bigThrows || 0) + 1;
    this._handPos.copyFrom(this._throwFrom);
    this.fx.burst(this._handPos, 10, true);
    return ball;
  }

  /** Саппорт кладёт готовый снежок в кучу: свои подходят и берут. */
  _dropPile(ball) {
    if (!ball) return null;
    const p = this.player.position;
    const yaw = this.cameraRig.yaw;
    const x = p.x + Math.sin(yaw) * 1.1;
    const z = p.z + Math.cos(yaw) * 1.1;
    const pile = this.structures.addPile(x, z, ball, TEAM_ALLY);
    this.stats.piles = (this.stats.piles || 0) + 1;
    this.hud.toast('Снежок в куче — свои возьмут', 1400);
    return pile;
  }

  // ------------------------------------------------------------------ таран

  /**
   * Корпусом: разбежался и врезался — тот, кто медленнее, падает.
   * При почти равных скоростях с ног валятся оба.
   */
  _bodyChecks() {
    const player = this.player;
    if (!this.downed && this.health.alive && this.knockT <= 0) {
      const p = player.position;
      for (const bot of this.bots) {
        if (!bot.alive || bot.knockT > 0) continue;
        const hit = this._clash(player.velocity, p, bot.controller.velocity, bot.position);
        if (!hit) continue;
        const playerSpeed = Math.hypot(player.velocity.x, player.velocity.z);
        const botSpeed = Math.hypot(bot.controller.velocity.x, bot.controller.velocity.z);
        if (playerSpeed >= botSpeed) {
          if (bot.knockBy(p.x, p.z, KNOCK_TIME)) {
            this.stats.knocks = (this.stats.knocks || 0) + 1;
            this.hud.popup(`${bot.name} сбит с ног`, 'hit');
            this.hud.toast(`Ты сбил ${bot.name} с ног`, 1600);
            this.sfx.hit(true);
            this.cameraRig.kickDip = Math.max(this.cameraRig.kickDip, 0.14);
            if (playerSpeed - botSpeed < 0.9) this._knockPlayer(bot.position.x, bot.position.z, KNOCK_STUMBLE);
          }
        } else if (this._knockPlayer(bot.position.x, bot.position.z, KNOCK_TIME)) {
          bot.stats.knocks = (bot.stats.knocks || 0) + 1;
        }
        break;
      }
    }

    // Бойцы против бойцов: та же физика, без поблажек.
    const bots = this.bots;
    for (let i = 0; i < bots.length; i++) {
      const a = bots[i];
      if (!a.alive || a.knockT > 0) continue;
      for (let j = i + 1; j < bots.length; j++) {
        const b = bots[j];
        if (!b.alive || b.knockT > 0 || b.team === a.team) continue;
        if (!this._clash(a.controller.velocity, a.position, b.controller.velocity, b.position)) continue;
        const sa = Math.hypot(a.controller.velocity.x, a.controller.velocity.z);
        const sb = Math.hypot(b.controller.velocity.x, b.controller.velocity.z);
        if (sa >= sb) {
          if (b.knockBy(a.position.x, a.position.z, KNOCK_TIME)) {
            a.stats.knocks++;
            if (sa - sb < 0.9 && a.knockBy(b.position.x, b.position.z, KNOCK_STUMBLE)) a.stats.falls++;
          }
        } else if (a.knockBy(b.position.x, b.position.z, KNOCK_TIME)) {
          b.stats.knocks++;
          if (sb - sa < 0.9 && b.knockBy(a.position.x, a.position.z, KNOCK_STUMBLE)) b.stats.falls++;
        }
      }
    }
  }

  /** Столкновение двух тел: близко и на скорости сближения больше KNOCK_SPEED. */
  _clash(velA, posA, velB, posB) {
    const dx = posB.x - posA.x;
    const dz = posB.z - posA.z;
    const d = Math.hypot(dx, dz);
    if (d > BODY_REACH || d < 0.0001) return false;
    const nx = dx / d;
    const nz = dz / d;
    const closing = (velA.x - velB.x) * nx + (velA.z - velB.z) * nz;
    return closing >= KNOCK_SPEED;
  }

  /** Игрока сбили с ног: лежит, камера заваливается, руки пустеют. */
  _knockPlayer(fromX, fromZ, seconds = KNOCK_TIME) {
    if (this.downed || !this.health.alive) return false;
    if (this.knockT > 0.15 || this.knockCd > 0) return false;
    this.knockT = seconds;
    this.knockCd = KNOCK_COOLDOWN;
    this.mode = 'idle';
    this.charge = 0;
    this.windup = 0;
    this.scooping = false;
    this.input.reset();

    const p = this.player.position;
    const dx = p.x - fromX;
    const dz = p.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    this.player.velocity.x = (dx / d) * 4.4;
    this.player.velocity.z = (dz / d) * 4.4;

    this.cameraRig.knockRoll = dx >= 0 ? -0.55 : 0.55;
    this.cameraRig.kickDip = Math.max(this.cameraRig.kickDip, 0.8);
    this.hud.popup('сбит с ног', 'hurt');
    this.hud.toast('Тебя снесли с ног — вставай', 1700);
    this.sfx.hurt();
    return true;
  }

  // ------------------------------------------------------------------ урон

  /** Снежок прилетел в игрока. */
  _hurtPlayer(damage, zone = 'body') {
    if (this.downed || !this.health.alive) return 0;
    const applied = this.health.damage(damage);
    if (!applied) return 0;

    if (zone === 'head') this.hud.popup(`−${Math.round(applied)} в голову`, 'dmg');
    this.hud.hurt(applied);
    this.sfx.hurt();
    this.cameraRig.kickDip = Math.max(this.cameraRig.kickDip, 0.1 + Math.min(0.25, applied / 120));

    this._handPos.copyFrom(this.player.position);
    this._handPos.y += 1.5;
    this.fx.burst(this._handPos, 6, applied > 20);

    if (!this.health.alive) this._downPlayer();
    return applied;
  }

  /** Игрока сбили: он падает и встаёт на старте. */
  _downPlayer() {
    this.downed = true;
    this.downT = PLAYER_DOWN_TIME;
    this.mode = 'idle';
    this.charge = 0;
    this.windup = 0;
    this.scooping = false;
    this.inventory.reset();
    this.stats.downs++;
    this.score[TEAM_ENEMY] += 1;
    this.snowballs.updatePreview(this._origin, this._aim, 'plain', 0, false);
    this.cameraRig.kickDip = 0.85;
    this.hud.setDowned(true);
    this.hud.setHealth(this.health);
    this.hud.setPrompt(null);
    this.hud.toast('Снежком в голову — встаёшь заново', 2600);
    this.sfx.destroy();
  }

  _revivePlayer() {
    this.downed = false;
    this.downT = 0;
    this.health.revive();
    this.player.spawn(SPAWN.x, SPAWN.z);
    this.cameraRig.yaw = 0;
    this.cameraRig.pitch = -0.05;
    this.hud.setDowned(false);
    this.hud.setHealth(this.health);
    this.hud.toast('Снова в строю — снег из рук выбили, руки пусты', 2200);
    this.sfx.respawn();
  }

  /** Горсть снега в лицо: белая пелена на несколько секунд. */
  _blindPlayer() {
    this.hud.blind(BLIND_TIME);
    this.sfx.blind();
  }

  /** Снежок попал в бойца. */
  _damageBot(bot, info) {
    if (!bot || !bot.alive) return;
    const zone = info.zone || 'body';
    const applied = bot.takeHit((info.damage || 0) * zoneMul(zone));
    if (!applied) return;
    const head = zone === 'head';

    const byPlayer = info.thrower === 'player';
    if (byPlayer) {
      this.stats.hits++;
      this.stats.damage += applied;
      this.hud.hit(applied >= 24 || head);
      this.hud.popup(head ? `−${Math.round(applied)} в голову` : `−${Math.round(applied)}`, 'dmg');
      this.sfx.hit(applied >= 24 || head);
    }

    if (!bot.alive) {
      const killerTeam = info.faction === TEAM_ALLY ? TEAM_ALLY : TEAM_ENEMY;
      this.score[killerTeam] += 1;
      if (byPlayer) {
        this.stats.kills++;
        this.hud.popup(`${bot.name} сбит`, 'kill');
        this.hud.toast(`${bot.name} сбит — вернётся через несколько секунд`, 2400);
      }
      this.sfx.destroy();
    }
    if (byPlayer) this.hud.setTally(this.stats);
  }

  // ------------------------------------------------------------------ impacts

  /**
   * Щит рыцаря: снежок спереди не проходит. Если щит поднят в момент удара —
   * снежок отражается обратно в бросавшего.
   */
  _shieldBlock(info, target) {
    const shield = classDef('knight').shield;
    const isPlayer = target === 'player' || target === null;
    const blocker = isPlayer ? null : target;
    const up = isPlayer ? this.shieldUp : !!blocker.shieldUp;
    if (!up) return false;

    const pos = blocker ? blocker.position : this.player.position;
    const yaw = isPlayer ? this.cameraRig.yaw : blocker.yaw;
    const shieldT = isPlayer ? this.shieldT : blocker.shieldT || 0;
    const team = isPlayer ? TEAM_ALLY : blocker.team;
    if (!pos) return false;

    const dx = info.position.x - pos.x;
    const dz = info.position.z - pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const facing = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / dist;
    if (facing < shield.arc) return false;

    this.fx.burst(info.position, 9, false);
    this.sfx.hit(true);
    this.stats.shieldBlocks = (this.stats.shieldBlocks || 0) + 1;

    if (shieldT <= shield.reflectWindow && info.velocity && info.velocity.length() > 1) {
      const back = info.velocity.clone();
      back.scaleInPlace(-1 / Math.max(1, info.velocity.length()));
      back.y = Math.max(0.08, back.y);
      back.normalize();
      this.snowballs.throwBall(info.position, back, {
        kind: info.kind,
        charge: info.charge,
        windup: info.windup,
        damage: (info.damage || 0) * 0.8,
        radius: info.radius,
        faction: team,
        thrower: isPlayer ? 'player' : blocker,
      });
      this.stats.reflects = (this.stats.reflects || 0) + 1;
      if (isPlayer) this.hud.popup('отбил обратно!', 'hit');
      return true;
    }

    if (isPlayer) this.hud.popup('щит держит');
    return true;
  }

  _onImpact(info) {
    const { hud } = this;

    if (info.type === 'brick' && info.collider && info.collider.ref) {
      const brick = info.collider.ref;
      const result = this.structures.damageBrick(brick, 1);
      if (!result.hit) return;
      hud.hit();
      this.sfx.hit(true);
      this.fx.debrisBurst(info.position, 5, 2.5);
      if (result.broken) hud.popup('кирпич разлетелся');
      return;
    }

    if (info.type === 'actor') {
      const target = info.target || (info.collider && info.collider.target);
      // Ледянка: щит гасит снежок, а точный тайминг отправляет его обратно.
      if (this._shieldBlock(info, target)) return;
      if (target && target !== 'player' && typeof target.takeHit === 'function') {
        if (info.kind === 'loose' || info.damage <= 0) target.blindBy?.(BLIND_TIME);
        else this._damageBot(target, info);
        return;
      }
      if (target === 'player') {
        if (this.downed) return;
        if (info.kind === 'loose' || info.damage <= 0) {
          this._blindPlayer();
          hud.popup('снег в лицо');
          return;
        }
        this._hurtPlayer(info.damage * zoneMul(info.zone), info.zone);
      }
    }

    if (info.type === 'slab' && info.collider && info.collider.ref) {
      const slab = info.collider.ref;
      const damage = Math.max(1, Math.round(info.damage / 20));
      const result = this.supplies.hitSlab(slab, damage);
      if (!result) return;
      hud.hit();
      this.sfx.hit(false);
      this.fx.debrisBurst(info.position, 6, 3);
      if (result.broken) {
        this.stats.iceBroken++;
        hud.setTally(this.stats);
        hud.popup('лёд расколот');
      }
      return;
    }

    if (info.kind === 'loose') {
      // Горсть снега не бьёт, а ослепляет: получателю — белая пелена.
      this.fx.splat(info.position, 1.2);
      this.fx.burst(info.position, 10, false);
      hud.popup('снег в лицо');
    }
  }

  // ------------------------------------------------------------------ hud

  _updateHud(dt) {
    const { hud, inventory } = this;

    hud.setHealth(this.health);
    const botStatus = this._botStatus();
    hud.setTarget(botStatus && botStatus.distance < 220 ? botStatus : null);
    hud.setTeams(this.teamState());
    hud.setSnow(inventory.snow, inventory.balls, this.scooping, this.nearMound, inventory.hasBall);

    if (this.mode === 'pack') {
      hud.setCharge(this.charge, true, packLabel(this.charge, currentKind(inventory)), 'pack');
    } else if (this.mode === 'windup') {
      const kind = inventory.ball ? inventory.ball.kind : currentKind(inventory);
      const speed = Math.round(kindSpeed(kind, this.windup));
      hud.setCharge(
        this.windup,
        true,
        `замах ${Math.round(this.windup * 100)}% · ${speed} м/с`,
        'windup',
      );
    } else {
      hud.setCharge(0, false, '', '');
    }

    if (this.downed) hud.setCharge(0, false, '', '');
    hud.update(dt);
  }
}

function currentKind(inventory) {
  return inventory.item || 'plain';
}

export { LOOSE_SNOW, KICK_RANGE, KICK_COOLDOWN, SPAWN };
