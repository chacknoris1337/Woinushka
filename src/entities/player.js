import { Vector3 } from '@babylonjs/core';
import { clamp, damp } from '../core/mathutil.js';
import { PLAY_RADIUS, terrainHeight } from '../world/terrain.js';

const PLAYER_RADIUS = 0.4;
const WALK_SPEED = 6.1;
const SPRINT_MULT = 1.45;
const GRAVITY = 26;
const JUMP_SPEED = 8.4;
const EYE_HEIGHT = 1.66;

/**
 * Movement + collision only. There is no visible body: the game is played in
 * first person and the hands live in the view model.
 */
export class PlayerController {
  constructor() {
    this.position = new Vector3(0, 0, 0);
    this.velocity = new Vector3();
    this.onGround = true;
    this.eyeHeight = EYE_HEIGHT;

    /** 0..1 — how much snow is being carried; slows the player down. */
    this.load = 0;
    /** Extra speed multiplier while scooping / packing. */
    this.actionSlow = 1;

    this.bobPhase = 0;
    this.bobX = 0;
    this.bobY = 0;
    this.landDip = 0;
    this.strafe = 0;
    this.landedThisFrame = false;

    this.stepPhase = 0;
    this.stepSide = 1;
    this.onStep = null;

    this._forward = new Vector3();
    this._right = new Vector3();
    this._wish = new Vector3();
  }

  get speed() {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  spawn(x, z) {
    this.position.set(x, terrainHeight(x, z), z);
    this.velocity.set(0, 0, 0);
    this.onGround = true;
    this.load = 0;
    this.actionSlow = 1;
    this.bobPhase = 0;
    this.bobX = 0;
    this.bobY = 0;
    this.landDip = 0;
    this.landedThisFrame = false;
  }

  update(dt, input, cameraYaw, world) {
    this.animTime = (this.animTime || 0) + dt;
    this.landedThisFrame = false;

    const ix = (input.isDown('KeyD') ? 1 : 0) - (input.isDown('KeyA') ? 1 : 0);
    const iz = (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0);
    const sprint = input.isDown('ShiftLeft') || input.isDown('ShiftRight');

    this._forward.set(Math.sin(cameraYaw), 0, Math.cos(cameraYaw));
    this._right.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
    this._wish.copyFrom(this._forward.scale(iz)).addInPlace(this._right.scale(ix));
    if (this._wish.lengthSquared() > 0.0001) this._wish.normalize();

    const load = clamp(this.load, 0, 1);
    let targetSpeed = WALK_SPEED * (sprint ? SPRINT_MULT : 1);
    targetSpeed *= 1 - 0.34 * load;
    targetSpeed *= this.actionSlow;
    if (!this.onGround) targetSpeed *= 0.9;

    const accel = this.onGround ? 15 : 4.5;
    this.velocity.x = damp(this.velocity.x, this._wish.x * targetSpeed, accel, dt);
    this.velocity.z = damp(this.velocity.z, this._wish.z * targetSpeed, accel, dt);

    // Jump (a loaded backpack of snow makes it harder).
    if (this.onGround && input.wasPressed('Space')) {
      this.velocity.y = JUMP_SPEED * (1 - 0.18 * load);
      this.onGround = false;
    }
    this.velocity.y -= GRAVITY * dt;

    const wasGrounded = this.onGround;
    const fallSpeed = this.velocity.y;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.position.y += this.velocity.y * dt;

    const planar = Math.hypot(this.position.x, this.position.z);
    if (planar > PLAY_RADIUS) {
      const k = PLAY_RADIUS / planar;
      this.position.x *= k;
      this.position.z *= k;
      this.velocity.x *= 0.4;
      this.velocity.z *= 0.4;
    }

    if (world) this._resolveCollisions(world);

    const ground = terrainHeight(this.position.x, this.position.z);
    if (this.position.y <= ground) {
      this.position.y = ground;
      if (this.velocity.y < 0) this.velocity.y = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
      if (wasGrounded && this.velocity.y <= 0.6 && this.position.y - ground < 0.55) {
        this.position.y = ground;
        this.velocity.y = 0;
        this.onGround = true;
      }
    }

    if (!wasGrounded && this.onGround) {
      this.landDip = -0.2 * clamp(Math.abs(fallSpeed) / 9, 0, 1);
      if (fallSpeed < -6) this.landedThisFrame = true;
    }
    this.landDip = damp(this.landDip, 0, 9, dt);

    // Head bob and lateral sway.
    const speed = this.speed;
    const moveAmt = clamp(speed / WALK_SPEED, 0, 1.4);
    if (this.onGround && speed > 0.4) {
      this.bobPhase += dt * (7.2 + speed * 0.55);
    } else {
      this.bobPhase += dt * 1.6;
    }
    const bobScale = 1 + load * 0.6;
    this.bobY = damp(this.bobY, Math.sin(this.bobPhase * 2) * 0.024 * moveAmt * bobScale, 16, dt);
    this.bobX = damp(this.bobX, Math.sin(this.bobPhase) * 0.021 * moveAmt * bobScale, 16, dt);
    this.strafe = damp(this.strafe, ix * (this.onGround ? 1 : 0.3), 7, dt);

    // Footsteps: prints in the snow, crunch under the boots.
    if (this.onGround && speed > 1.6) {
      this.stepPhase += speed * dt;
      if (this.stepPhase > 1.15) {
        this.stepPhase = 0;
        this.stepSide *= -1;
        if (this.onStep) this.onStep(this.position, this.stepSide);
      }
    }
  }

  _resolveCollisions(world) {
    const pos = this.position;
    const feet = pos.y;
    const headY = pos.y + 1.75;

    for (const c of world.circles) {
      if (feet >= c.top) continue;
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const dist = Math.hypot(dx, dz);
      const minDist = c.radius + PLAYER_RADIUS;
      if (dist < minDist) {
        if (dist > 0.0001) {
          const push = (minDist - dist) / dist;
          pos.x += dx * push;
          pos.z += dz * push;
        } else {
          pos.x += minDist;
        }
      }
    }

    for (const box of world.boxes || []) {
      if (feet > box.maxY || headY < box.minY) continue;
      const minX = box.minX - PLAYER_RADIUS;
      const maxX = box.maxX + PLAYER_RADIUS;
      const minZ = box.minZ - PLAYER_RADIUS;
      const maxZ = box.maxZ + PLAYER_RADIUS;
      if (pos.x < minX || pos.x > maxX || pos.z < minZ || pos.z > maxZ) continue;

      const pushLeft = pos.x - minX;
      const pushRight = maxX - pos.x;
      const pushBack = pos.z - minZ;
      const pushFront = maxZ - pos.z;
      const minPush = Math.min(pushLeft, pushRight, pushBack, pushFront);
      if (minPush === pushLeft) pos.x = minX;
      else if (minPush === pushRight) pos.x = maxX;
      else if (minPush === pushBack) pos.z = minZ;
      else pos.z = maxZ;
    }
  }
}
