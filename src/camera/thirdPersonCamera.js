import { FreeCamera, Vector3 } from '@babylonjs/core';
import { clamp, damp } from '../core/mathutil.js';
import { terrainHeight } from '../world/terrain.js';

const SENSITIVITY = 0.0023;
const MIN_PITCH = -1.18;
const MAX_PITCH = 1.2;

/**
 * Third-person orbit camera. Screen centre always matches `this.direction`,
 * which is exactly the direction a snowball is thrown in.
 */
export class ThirdPersonCamera {
  constructor(scene) {
    this.camera = new FreeCamera('mainCamera', new Vector3(0, 8, -10), scene);
    this.camera.minZ = 0.08;
    this.camera.maxZ = 2600;
    this.camera.fov = 1.02;
    this.camera.inertia = 0;

    this.yaw = 0;
    this.pitch = -0.1;
    this.distance = 6.6;
    this.aimDistance = 3.9;
    this.aiming = false;
    this.direction = new Vector3(0, 0, 1);
    this.aimPoint = new Vector3(0, 2, 0);
    this.smoothAim = new Vector3(0, 2, 0);
    this.currentFov = 1.02;

    this._right = new Vector3();
    this._back = new Vector3();
    this._desired = new Vector3();
    this._sample = new Vector3();
    this._target = new Vector3();
    this._initialised = false;
  }

  addLook(dx, dy, scale = 1) {
    this.yaw += dx * SENSITIVITY * scale;
    this.pitch -= dy * SENSITIVITY * scale;
    this.pitch = clamp(this.pitch, MIN_PITCH, MAX_PITCH);
  }

  update(dt, playerPosition, input, aiming) {
    const look = input.takeLook();
    if (look.x || look.y) this.addLook(look.x, look.y, input.sensitivityScale);

    const arrowSpeed = 1.9 * dt;
    if (input.isDown('ArrowLeft')) this.yaw -= arrowSpeed;
    if (input.isDown('ArrowRight')) this.yaw += arrowSpeed;
    if (input.isDown('ArrowUp')) this.pitch = clamp(this.pitch + arrowSpeed, MIN_PITCH, MAX_PITCH);
    if (input.isDown('ArrowDown')) this.pitch = clamp(this.pitch - arrowSpeed, MIN_PITCH, MAX_PITCH);

    this.aiming = aiming;

    const dir = this.direction;
    dir.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    dir.normalize();

    // Aim point follows the player's chest loosely.
    this.aimPoint.set(playerPosition.x, playerPosition.y + 1.48, playerPosition.z);
    if (!this._initialised) {
      this.smoothAim.copyFrom(this.aimPoint);
      this._initialised = true;
    } else {
      this.smoothAim.x = damp(this.smoothAim.x, this.aimPoint.x, 24, dt);
      this.smoothAim.y = damp(this.smoothAim.y, this.aimPoint.y, 18, dt);
      this.smoothAim.z = damp(this.smoothAim.z, this.aimPoint.z, 24, dt);
    }

    // Camera boom pitch is limited so it never dives under the snow when the
    // player looks straight up.
    const camPitch = clamp(this.pitch, -1.25, 0.16);
    this._back.set(
      Math.sin(this.yaw) * Math.cos(camPitch),
      Math.sin(camPitch),
      Math.cos(this.yaw) * Math.cos(camPitch),
    ).normalize();

    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    const distance = aiming ? this.aimDistance : this.distance;
    const shoulder = aiming ? 0.62 : 0.82;
    const lift = aiming ? 0.72 : 0.95;

    const desired = this._desired;
    desired
      .copyFrom(this.smoothAim)
      .subtractInPlace(this._back.scale(distance))
      .addInPlace(this._right.scale(shoulder));
    desired.y += lift;

    // Pull the camera in when terrain would block the view.
    let bestT = 1;
    for (let i = 3; i <= 20; i++) {
      const t = i / 20;
      Vector3.LerpToRef(this.smoothAim, desired, t, this._sample);
      if (this._sample.y < terrainHeight(this._sample.x, this._sample.z) + 0.55) {
        bestT = Math.max(0.16, (i - 1) / 20);
        break;
      }
    }
    if (bestT < 1) {
      Vector3.LerpToRef(this.smoothAim, desired, bestT, this._sample);
      desired.copyFrom(this._sample);
    }

    const groundHere = terrainHeight(desired.x, desired.z);
    if (desired.y < groundHere + 0.5) desired.y = groundHere + 0.5;

    this.camera.position.copyFrom(desired);
    this._target.copyFrom(desired).addInPlace(dir.scale(80));
    this.camera.setTarget(this._target);

    const fovTarget = aiming ? 0.78 : 1.02;
    this.currentFov = damp(this.currentFov, fovTarget, 9, dt);
    this.camera.fov = this.currentFov;
  }
}
