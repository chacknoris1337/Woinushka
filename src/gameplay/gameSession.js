import { Vector3 } from '@babylonjs/core';
import { SNOWBALL_TYPES } from './snowballTypes.js';
import { terrainHeight } from '../world/terrain.js';

export const MAX_SNOW = 100;
const CHARGE_TIME = 1.4;
const MIN_SNOW_TO_PACK = 12;

/**
 * Gameplay state machine: sculpting, scooping, throwing, scoring and pausing.
 * Kept free of DOM/WebGL details so it can be simulated headlessly.
 */
export class GameSession {
  constructor({ input, player, cameraRig, snowballs, targets, fx, sfx, hud, scenery, world }) {
    this.input = input;
    this.player = player;
    this.camera = cameraRig;
    this.snowballs = snowballs;
    this.targets = targets;
    this.fx = fx;
    this.sfx = sfx;
    this.hud = hud;
    this.scenery = scenery;
    this.world = world;

    this.active = false;
    this.started = false;

    this.state = {
      snow: MAX_SNOW,
      charging: false,
      charge: 0,
      scooping: false,
      typeIndex: 0,
      aiming: false,
      score: 0,
      hits: 0,
      kills: 0,
      throws: 0,
    };

    this._muzzle = new Vector3();
    this._aimPoint = new Vector3();
    this._dir = new Vector3();
    this._ray = new Vector3();

    this.snowballs.onHit = (result) => this._handleHit(result);
  }

  // -------------------------------------------------------------------------
  // lifecycle
  // -------------------------------------------------------------------------

  begin() {
    if (this.started) {
      this.resume();
      return;
    }
    this.started = true;
    this.active = true;
    this.input.active = true;
    this.input.reset();
    this.hud.show();
    this.hud.setType(this.state.typeIndex);
    this.hud.setSnow(this.state.snow, false, false);
    this.hud.setStats(this.state.score, this.state.hits, this.state.kills);
  }

  pause() {
    if (!this.active) return;
    this.active = false;
    this.input.active = false;
    this.input.reset();
    this.state.charging = false;
    this.state.charge = 0;
    this.state.scooping = false;
    this.state.aiming = false;
    this.player.charging = false;
    this.player.scooping = false;
    this.player.aiming = false;
    this.player.setHeldSnowball(0);
    this.snowballs.updatePreview(this._muzzle, this._dir, 0, 0, false);
    this.hud.setCharge(0, false, this.state.typeIndex);
    this.hud.setAiming(false);
    this.hud.setPauseStats(this.state.score, this.state.hits, this.state.kills);
  }

  resume() {
    if (!this.started) {
      this.begin();
      return;
    }
    this.active = true;
    this.input.active = true;
    this.input.reset();
  }

  reset() {
    this.state.score = 0;
    this.state.hits = 0;
    this.state.kills = 0;
    this.state.throws = 0;
    this.state.snow = MAX_SNOW;
    this.state.charging = false;
    this.state.charge = 0;
    this.state.scooping = false;
    this.state.aiming = false;

    this.player.charging = false;
    this.player.scooping = false;
    this.player.aiming = false;
    this.player.setHeldSnowball(0);
    this.player.spawn(0, 0);

    this.camera.yaw = 0;
    this.camera.pitch = -0.08;
    this.camera._initialised = false;

    this.targets.reset();
    this.snowballs.reset();
    this.hud.setStats(0, 0, 0);
    this.hud.setCharge(0, false, this.state.typeIndex);
    this.hud.setSnow(MAX_SNOW, false, false);
    this.hud.toast('Счёт и позиция сброшены');
  }

  // -------------------------------------------------------------------------
  // helpers
  // -------------------------------------------------------------------------

  moundBonusNearby() {
    const position = this.player.position;
    let best = Infinity;
    for (const mound of this.scenery.mounds) {
      const d = Math.hypot(position.x - mound.x, position.z - mound.z) - mound.radius;
      if (d < best) best = d;
      if (best < 0.2) break;
    }
    return best < 1.6;
  }

  setType(index, announce = true) {
    if (this.state.charging) return;
    const count = SNOWBALL_TYPES.length;
    const next = ((index % count) + count) % count;
    if (next === this.state.typeIndex) return;
    this.state.typeIndex = next;
    this.hud.setType(next);
    if (announce) {
      const type = SNOWBALL_TYPES[next];
      this.hud.toast(`Снежок: ${type.name} — ${type.desc}`);
    }
  }

  /**
   * Throw direction that lands where the crosshair points: march the camera
   * ray until it meets snow or a snowman, then aim from the mitten at it.
   */
  aimFromMuzzle() {
    const muzzle = this.player.getMuzzle(this._muzzle);
    const camera = this.camera.camera;
    const dir = this.camera.direction;
    const origin = camera.position;

    let aimDistance = 62;
    for (let d = 3; d <= 105; d += 1.5) {
      this._ray.set(origin.x + dir.x * d, origin.y + dir.y * d, origin.z + dir.z * d);
      if (this._ray.y <= terrainHeight(this._ray.x, this._ray.z) + 0.12) {
        aimDistance = d;
        break;
      }
      if (this.targets.hitTest(this._ray, 0.05)) {
        aimDistance = d;
        break;
      }
    }

    this._aimPoint.copyFrom(origin).addInPlace(dir.scale(aimDistance));
    this._dir.copyFrom(this._aimPoint).subtractInPlace(muzzle);
    const length = this._dir.length();
    if (length < 0.001 || Vector3.Dot(this._dir, dir) / length < 0.25) {
      this._dir.copyFrom(dir);
    } else {
      this._dir.scaleInPlace(1 / length);
    }
    return muzzle;
  }

  throwSnowball() {
    if (!this.state.charging) return null;
    const charge = this.state.charge;
    const typeIndex = this.state.typeIndex;
    const muzzle = this.aimFromMuzzle();

    const slot = this.snowballs.throwBall(muzzle, this._dir, charge, typeIndex);
    this.player.playThrow();
    this.player.setHeldSnowball(0);
    this.sfx.whoosh(charge);

    this.state.charging = false;
    this.state.charge = 0;
    this.state.throws += 1;
    this.player.charging = false;
    this.snowballs.updatePreview(muzzle, this._dir, charge, typeIndex, false);
    this.hud.setCharge(0, false, typeIndex);
    if (this.state.throws === 1) {
      this.hud.toast('Снежок летит по дуге — целься чуть выше', 2400);
    }
    return slot;
  }

  _handleHit(result) {
    this.state.hits += 1;
    this.state.score += result.points;
    if (result.killed) this.state.kills += 1;
    this.hud.hit(result.points, result);
  }

  // -------------------------------------------------------------------------
  // frame
  // -------------------------------------------------------------------------

  update(dt) {
    if (!this.active) return;

    const input = this.input;
    const state = this.state;
    const hud = this.hud;

    // Hotkeys.
    if (input.wasPressed('KeyQ')) this.setType(state.typeIndex + 1);
    if (input.wasPressed('Digit1')) this.setType(0);
    if (input.wasPressed('Digit2')) this.setType(1);
    if (input.wasPressed('Digit3')) this.setType(2);
    if (input.wasPressed('KeyM')) {
      const enabled = this.sfx.toggle();
      hud.toast(enabled ? 'Звук включён' : 'Звук выключен', 1200);
    }

    const nearMound = this.moundBonusNearby();
    const type = SNOWBALL_TYPES[state.typeIndex];

    // Start sculpting a snowball.
    if (input.leftPressed && !state.charging && state.snow >= MIN_SNOW_TO_PACK) {
      state.charging = true;
      state.charge = 0;
      this.sfx.pack();
    }
    if (input.leftPressed && !state.charging && state.snow < MIN_SNOW_TO_PACK) {
      hud.toast('Мало снега — зажми F, чтобы нагрести', 1600);
    }

    const wantScoop = input.isDown('KeyF') && !state.charging && state.snow < MAX_SNOW - 0.2;
    state.scooping = wantScoop;
    state.aiming = !!input.right && !!input.locked && !wantScoop;

    this.player.charging = state.charging;
    this.player.scooping = wantScoop;
    this.player.aiming = state.aiming;

    // Camera first so aiming uses fresh mouse input.
    this.camera.update(dt, this.player.position, input, state.aiming);
    this.player.update(dt, input, this.camera.yaw, this.world, this.camera.direction);

    // Sculpting.
    if (state.charging) {
      state.charge = Math.min(1, state.charge + dt / CHARGE_TIME);
      state.snow = Math.max(0, state.snow - dt * 26 * type.cost * (0.55 + state.charge));
      this.player.setHeldSnowball((0.1 + 0.16 * state.charge) * type.radius, state.typeIndex);

      const muzzle = this.aimFromMuzzle();
      this.snowballs.updatePreview(muzzle, this._dir, state.charge, state.typeIndex, true);

      if (state.snow <= 0) {
        this.throwSnowball();
        hud.toast('Снег закончился — набери ещё (F)', 1800);
      } else if (input.leftReleased) {
        this.throwSnowball();
      }
    } else {
      this.snowballs.updatePreview(this._muzzle, this._dir, 0, 0, false);
    }

    // Scooping snow off the ground.
    if (state.scooping) {
      state.snow = Math.min(MAX_SNOW, state.snow + dt * (nearMound ? 118 : 56));
      this.sfx.scoop();
    } else if (!state.charging) {
      state.snow = Math.min(MAX_SNOW, state.snow + dt * 1.5);
    }

    // Snow spraying off the mittens.
    this.player.getMuzzle(this._muzzle);
    this.fx.handSprayUpdate(this._muzzle, state.scooping || state.charging, state.scooping ? 130 : 40);

    // Simulation.
    this.targets.update(dt);
    this.snowballs.update(dt);
    this.fx.update(dt);

    // HUD.
    hud.setStats(state.score, state.hits, state.kills);
    hud.setSnow(state.snow, state.scooping, nearMound);
    hud.setAiming(state.aiming);
    hud.setCharge(state.charge, state.charging, state.typeIndex);
  }
}
