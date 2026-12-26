import { Vector3 } from '@babylonjs/core';
import { PACK_TIME, SCOOP_RATE, WINDUP_TIME, kindSpeed, packLabel } from './snowballKinds.js';
import { raycastTerrain } from '../world/terrain.js';

/** Сколько снега уходит на горсть, которую кидают в лицо. */
const LOOSE_SNOW = 5;
/** Радиус, в котором сугробы дают снег быстрее. */
const MOUND_RANGE = 3.4;
/** Дальность пинка по глыбе льда. */
const KICK_RANGE = 2.4;
const KICK_COOLDOWN = 0.45;
const KICK_DAMAGE = 1;
/** Насколько глыба должна быть перед игроком. */
const KICK_ARC = 0.35;
const SPAWN = { x: 0, z: 0 };

const ITEM_NAMES = { ice: 'осколок льда', stone: 'камешек' };

/**
 * Один матч.
 *
 * Бросок в два зажатия: первое лепит снежок (он остаётся в руке), второе —
 * замах, и чем дольше держишь, тем быстрее полетит. Плюс пинок ногой по льду,
 * горсть снега в лицо и подбор осколков с камешками.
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

    this.stats = {
      throws: 0,
      packs: 0,
      kicks: 0,
      iceBroken: 0,
      iceTaken: 0,
      stoneTaken: 0,
      loose: 0,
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
    this.mode = 'idle';
    this.charge = 0;
    this.windup = 0;
    this.scooping = false;
    this.scoopAccum = 0;
    this.kickCooldown = 0;
    this.nearSlab = null;
    for (const key of Object.keys(this.stats)) this.stats[key] = 0;
    this.hud.setTally(this.stats);
    this.hud.setItem(null);
    this.hud.setPrompt(null);
  }

  // ------------------------------------------------------------------ frame

  update(dt) {
    if (!this.active) return;
    const { input, player, cameraRig, inventory } = this;

    cameraRig.updateLook(dt, input);

    player.load = inventory.load;
    player.actionSlow =
      this.mode === 'scoop' ? 0.7 : this.mode === 'pack' ? 0.86 : this.mode === 'windup' ? 0.9 : 1;
    player.update(dt, input, cameraRig.yaw, this.world);
    cameraRig.updateTransform(dt, player);

    this._updateScoop(dt);
    this._updateThrow(dt);
    this._updateLooseThrow();
    this._updateKick(dt);
    this._updatePickup(dt);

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

    const colliders = this.supplies.colliders();
    this.snowballs.update(dt, this.world, colliders);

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
      this.charge = Math.min(inventory.maxCharge(), this.charge + dt / PACK_TIME);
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

  // ------------------------------------------------------------------ impacts

  _onImpact(info) {
    const { hud } = this;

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

    hud.update(dt);
  }
}

function currentKind(inventory) {
  return inventory.item || 'plain';
}

export { LOOSE_SNOW, KICK_RANGE, KICK_COOLDOWN };
