import { Vector3 } from '@babylonjs/core';
import { PACK_TIME, SCOOP_RATE, packLabel } from './snowballKinds.js';
import { raycastTerrain } from '../world/terrain.js';

/** Сколько снега уходит на горсть, которую кидают в лицо. */
const LOOSE_SNOW = 5;
/** Радиус, в котором сугробы дают снег быстрее. */
const MOUND_RANGE = 3.4;
const SPAWN = { x: 0, z: 0 };

const ITEM_NAMES = { ice: 'осколок льда', stone: 'камешек' };

/**
 * Один матч: набрать снега, слепить снежок, облепить льдом или камешком,
 * бросить (или швырнуть горсть в лицо), разбить глыбы, собрать добро.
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
    this.mode = 'idle';
    this.charge = 0;
    this.scooping = false;
    this.scoopAccum = 0;
    this.nearMound = false;

    this.stats = { throws: 0, iceBroken: 0, iceTaken: 0, stoneTaken: 0, loose: 0 };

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
  }

  pause() {
    this.active = false;
    this.input.active = false;
    this.mode = 'idle';
    this.charge = 0;
    this.scooping = false;
    this.input.reset();
    this.hud.setPrompt(null);
    this.hud.setCharge(0, false, '');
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
    this.scooping = false;
    this.scoopAccum = 0;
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
    player.actionSlow = this.mode === 'scoop' ? 0.7 : this.mode === 'pack' ? 0.86 : 1;
    player.update(dt, input, cameraRig.yaw, this.world);
    cameraRig.updateTransform(dt, player);

    this._updateScoop(dt);
    this._updatePack(dt);
    this._updateLooseThrow();
    this._updatePickup(dt);

    this.viewModel.sync({
      mode: this.mode,
      charge: this.charge,
      load: inventory.load,
      kind: inventory.kind(),
      item: inventory.item,
    });
    this.viewModel.update(dt);

    this._computeAim();

    const colliders = this.supplies.colliders();
    this.snowballs.update(dt, this.world, colliders);

    const previewing = this.mode === 'pack' && this.charge > 0.08;
    this.snowballs.updatePreview(
      this._origin,
      this._aim,
      currentKind(inventory),
      this.charge,
      previewing,
    );

    this._updateHud(dt);
  }

  // ------------------------------------------------------------------ snow

  _updateScoop(dt) {
    const wants = this.input.isDown('KeyF') && this.mode !== 'pack';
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

  // ------------------------------------------------------------------ packing

  _updatePack(dt) {
    const { input, inventory } = this;

    if (this.mode !== 'pack' && input.leftPressed) {
      if (inventory.canPack()) {
        this.mode = 'pack';
        this.charge = 0;
        this.scooping = false;
        this.sfx.pack();
      } else {
        this.hud.toast(
          inventory.item
            ? 'Мало снега — облепить нечем, зажми F'
            : 'Снега мало — зажми F и нагреби',
          1800,
        );
      }
    }

    if (this.mode !== 'pack') return;

    const cap = inventory.maxCharge();
    this.charge = Math.min(cap, this.charge + dt / PACK_TIME);

    if (!input.left) {
      const charge = this.charge;
      this.mode = 'idle';
      this.charge = 0;
      if (charge > 0.05) this._throwPacked(charge);
    }
  }

  _throwPacked(charge) {
    const { inventory, snowballs, viewModel, sfx } = this;
    if (!inventory.canPack()) return;

    const kind = currentKind(inventory);
    this._computeAim();
    this._throwFrom.copyFrom(this._origin);

    inventory.spend(inventory.cost(charge));
    if (kind !== 'plain') {
      inventory.takeItem();
      this.hud.setItem(null);
    }

    snowballs.throwBall(this._throwFrom, this._aim, { kind, charge });
    viewModel.playThrow();
    sfx.whoosh(charge);
    this.stats.throws++;
    this._handPos.copyFrom(this._throwFrom);
    this.fx.burst(this._handPos, Math.round(4 + charge * 6), charge > 0.6);
  }

  _updateLooseThrow() {
    const { input, inventory } = this;
    const rightClick = input.rightPressed && !input.fallback;
    if (!input.wasPressed('KeyQ') && !rightClick) return;
    if (this.mode === 'pack') return;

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

  // ------------------------------------------------------------------ items

  _updatePickup(dt) {
    const { inventory, supplies, input, hud } = this;
    const handsFree = inventory.item === null;
    const result = supplies.update(dt, this.player.position, handsFree, true);
    if (result && result.taken) this._grantItem(result.taken);

    const near = supplies.nearby;
    if (!near) {
      hud.setPrompt(null);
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

    hud.setSnow(inventory.snow, inventory.balls, this.scooping, this.nearMound);
    const label = this.mode === 'pack' ? packLabel(this.charge, currentKind(inventory)) : '';
    hud.setCharge(this.charge, this.mode === 'pack', label);
    hud.update(dt);
  }
}

function currentKind(inventory) {
  return inventory.item || 'plain';
}

export { LOOSE_SNOW };
