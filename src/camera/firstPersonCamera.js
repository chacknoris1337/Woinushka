import { FreeCamera, Vector3 } from '@babylonjs/core';
import { clamp, damp } from '../core/mathutil.js';

const SENSITIVITY = 0.0021;
const MIN_PITCH = -1.42;
const MAX_PITCH = 1.42;
const BASE_FOV = 1.28;

/**
 * Строго первый вид: камера сидит в глазах игрока, тело не рисуется.
 * Мышь/стрелки крутят обзор, шаги добавляют покачивание.
 */
export class FirstPersonCameraRig {
  constructor(scene) {
    this.camera = new FreeCamera('firstPersonCamera', new Vector3(0, 2, 0), scene);
    this.camera.minZ = 0.03;
    this.camera.maxZ = 2600;
    this.camera.fov = BASE_FOV;
    this.camera.inertia = 0;

    this.yaw = 0;
    this.pitch = -0.05;
    this.direction = new Vector3(0, 0, 1);
    this.eye = new Vector3(0, 2, 0);
    this.fov = BASE_FOV;
    /** Просадка камеры от пинка, в метрах. */
    this.kickDip = 0;
    /** Крен камеры: сбили с ног — заваливается набок. */
    this.knockRoll = 0;
    this.roll = 0;

    this._target = new Vector3();
    this._right = new Vector3();
  }

  addLook(dx, dy, scale = 1) {
    this.yaw += dx * SENSITIVITY * scale;
    this.pitch -= dy * SENSITIVITY * scale;
    this.pitch = clamp(this.pitch, MIN_PITCH, MAX_PITCH);
  }

  /** Мышь и стрелки: только углы. */
  updateLook(dt, input = null) {
    if (input) {
      const look = input.takeLook();
      if (look.x || look.y) this.addLook(look.x, look.y, input.sensitivityScale || 1);

      const arrowSpeed = 1.8 * dt;
      if (input.isDown('ArrowLeft')) this.yaw -= arrowSpeed;
      if (input.isDown('ArrowRight')) this.yaw += arrowSpeed;
      if (input.isDown('ArrowUp')) this.pitch = clamp(this.pitch + arrowSpeed, MIN_PITCH, MAX_PITCH);
      if (input.isDown('ArrowDown')) this.pitch = clamp(this.pitch - arrowSpeed, MIN_PITCH, MAX_PITCH);
    }

    this.pitch = clamp(this.pitch, MIN_PITCH, MAX_PITCH);
    const cosPitch = Math.cos(this.pitch);
    this.direction.set(Math.sin(this.yaw) * cosPitch, Math.sin(this.pitch), Math.cos(this.yaw) * cosPitch);
    this.direction.normalize();
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  /** Позиция камеры в глазах, с покачиванием шага и просадкой при приземлении. */
  updateTransform(dt, player, options = {}) {
    const eyeY = player.position.y + player.eyeHeight + player.bobY + player.landDip - this.kickDip;
    this.kickDip = damp(this.kickDip, 0, 16, dt);
    this.eye.set(
      player.position.x + this._right.x * player.bobX,
      eyeY,
      player.position.z + this._right.z * player.bobX,
    );

    this.camera.position.copyFrom(this.eye);
    this._target.copyFrom(this.eye).addInPlace(this.direction.scale(30));
    this.roll = damp(this.roll, this.knockRoll || 0, 6, dt);
    this.camera.setTarget(this._target, 0, 0, this.roll);

    const fovTarget = BASE_FOV + (player.speed > 8.4 ? 0.04 : 0) + (options.fovBoost || 0);
    this.fov = damp(this.fov, fovTarget, 6, dt);
    this.camera.fov = this.fov;
  }

  update(dt, player, input, options = {}) {
    this.updateLook(dt, input);
    this.updateTransform(dt, player, options);
  }
}
