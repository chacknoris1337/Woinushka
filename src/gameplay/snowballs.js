import {
  Color3,
  MeshBuilder,
  StandardMaterial,
  TrailMesh,
  Vector3,
} from '@babylonjs/core';
import { SNOWBALL_TYPES } from './snowballTypes.js';
import { PLAY_RADIUS, terrainHeight } from '../world/terrain.js';

const GRAVITY = 22;
const POOL_SIZE = 36;
const PREVIEW_DOTS = 34;

function baseSpeed(charge) {
  return 15 + 19 * charge;
}

function makeBallMaterial(scene, type, index) {
  const mat = new StandardMaterial(`ballProjMat${index}`, scene);
  mat.diffuseColor = Color3.FromHexString(type.color);
  mat.emissiveColor = Color3.FromHexString(type.color).scale(type.ice ? 0.16 : 0.06);
  mat.specularColor = new Color3(0.65, 0.75, 0.9);
  mat.specularPower = type.ice ? 120 : 40;
  return mat;
}

export class SnowballSystem {
  constructor(scene, fx, sfx, world, targetField, onHit) {
    this.scene = scene;
    this.fx = fx;
    this.sfx = sfx;
    this.world = world;
    this.targets = targetField;
    this.onHit = onHit || (() => {});

    this.materials = SNOWBALL_TYPES.map((type, i) => makeBallMaterial(scene, type, i));

    this.pool = [];
    for (let i = 0; i < POOL_SIZE; i++) {
      const mesh = MeshBuilder.CreateIcoSphere(
        `snowball_${i}`,
        { radius: 0.5, subdivisions: 1, flat: true },
        scene,
      );
      mesh.material = this.materials[0];
      mesh.isPickable = false;
      mesh.setEnabled(false);

      let trail = null;
      try {
        trail = new TrailMesh(`snowTrail_${i}`, mesh, scene, 0.18, 16, false);
        trail.isPickable = false;
        const trailMat = new StandardMaterial(`snowTrailMat${i}`, scene);
        trailMat.diffuseColor = new Color3(0.95, 0.98, 1);
        trailMat.emissiveColor = new Color3(0.6, 0.72, 0.86);
        trailMat.specularColor = new Color3(0, 0, 0);
        trailMat.disableLighting = true;
        trailMat.alpha = 0.34;
        trailMat.backFaceCulling = false;
        trail.material = trailMat;
      } catch {
        trail = null;
      }

      this.pool.push({
        mesh,
        trail,
        active: false,
        radius: 0.2,
        charge: 0,
        type: null,
        vel: new Vector3(),
        life: 0,
        spin: new Vector3(),
      });
    }

    // Trajectory preview dots.
    this.previewDots = [];
    const dotMat = new StandardMaterial('previewDotMat', scene);
    dotMat.diffuseColor = new Color3(1, 1, 1);
    dotMat.emissiveColor = new Color3(0.85, 0.95, 1);
    dotMat.disableLighting = true;
    dotMat.alpha = 0.6;
    dotMat.backFaceCulling = false;
    dotMat.disableDepthWrite = true;
    this.previewMaterial = dotMat;

    for (let i = 0; i < PREVIEW_DOTS; i++) {
      const dot = MeshBuilder.CreateSphere(`preview_${i}`, { diameter: 1, segments: 6 }, scene);
      dot.material = dotMat;
      dot.isPickable = false;
      dot.setEnabled(false);
      this.previewDots.push(dot);
    }
    this.previewVisible = false;

    this._tmp = new Vector3();
    this._tmp2 = new Vector3();
    this._previewPrev = new Vector3();
  }

  _freeSlot() {
    for (const slot of this.pool) if (!slot.active) return slot;
    return this.pool[0];
  }

  throwBall(origin, direction, charge, typeIndex) {
    const type = SNOWBALL_TYPES[typeIndex];
    const slot = this._freeSlot();
    if (slot.trail && slot.active) slot.trail.stop();

    const radius = (0.1 + 0.16 * charge) * type.radius;
    const speed = baseSpeed(charge) * type.speed;

    slot.active = true;
    slot.type = type;
    slot.typeIndex = typeIndex;
    slot.charge = charge;
    slot.radius = radius;
    slot.life = 6;
    slot.vel.copyFrom(direction);
    slot.vel.scaleInPlace(speed);
    slot.spin.set(Math.random() * 8, Math.random() * 8, Math.random() * 8);

    slot.mesh.material = this.materials[typeIndex];
    slot.mesh.scaling.setAll(radius * 2);
    slot.mesh.position.copyFrom(origin);
    slot.mesh.rotation.set(0, 0, 0);
    slot.mesh.setEnabled(true);

    if (slot.trail) {
      try {
        slot.trail.stop();
        slot.trail.start();
      } catch {
        /* trail is cosmetic only */
      }
    }
    return slot;
  }

  update(dt) {
    for (const slot of this.pool) {
      if (!slot.active) continue;
      slot.life -= dt;
      if (slot.life <= 0) {
        this._deactivate(slot);
        continue;
      }

      const speed = slot.vel.length();
      const steps = Math.min(6, Math.max(2, Math.ceil((speed * dt) / 0.35)));
      const stepDt = dt / steps;
      const typeGravity = GRAVITY * slot.type.gravity;
      let impact = null;

      for (let s = 0; s < steps && !impact; s++) {
        slot.vel.y -= typeGravity * stepDt;
        slot.mesh.position.addInPlace(slot.vel.scale(stepDt));

        const pos = slot.mesh.position;

        const hit = this.targets.hitTest(pos, slot.radius);
        if (hit) {
          const damage = (9 + 23 * slot.charge) * slot.type.damage;
          const result = this.targets.applyHit(hit, damage, slot.charge);
          this.onHit(result, slot);
          impact = 'target';
          break;
        }

        const ground = terrainHeight(pos.x, pos.z);
        if (pos.y - slot.radius * 0.6 <= ground) {
          pos.y = ground + slot.radius * 0.6;
          impact = 'ground';
          break;
        }

        for (const c of this.world.circles) {
          if (pos.y - slot.radius > c.top) continue;
          const dx = pos.x - c.x;
          const dz = pos.z - c.z;
          const reach = c.radius + slot.radius;
          if (dx * dx + dz * dz <= reach * reach) {
            impact = 'obstacle';
            break;
          }
        }
        if (impact) break;

        for (const box of this.world.boxes) {
          if (pos.y - slot.radius > box.maxY || pos.y + slot.radius < box.minY) continue;
          if (
            pos.x + slot.radius > box.minX &&
            pos.x - slot.radius < box.maxX &&
            pos.z + slot.radius > box.minZ &&
            pos.z - slot.radius < box.maxZ
          ) {
            impact = 'obstacle';
            break;
          }
        }

        if (Math.hypot(pos.x, pos.z) > PLAY_RADIUS + 60) impact = 'out';
      }

      if (impact) {
        this._resolveImpact(slot, impact);
        this._deactivate(slot);
        continue;
      }

      slot.mesh.rotation.x += slot.spin.x * dt;
      slot.mesh.rotation.y += slot.spin.y * dt;
      slot.mesh.rotation.z += slot.spin.z * dt;
    }
  }

  _resolveImpact(slot, kind) {
    const pos = slot.mesh.position;
    const type = slot.type;
    const charge = slot.charge;
    const big = type.id === 'fluffy' || charge > 0.66;

    if (kind === 'ground') {
      this.fx.splat(pos, (0.7 + charge * 0.9) * (type.id === 'fluffy' ? 1.5 : 1));
      this.fx.burst(pos, type.burst, big);
      if (big) this.fx.debrisBurst(pos, 6, 3.5);
      this.sfx.splat(slot.radius * 2);
    } else if (kind === 'obstacle') {
      this.fx.burst(pos, Math.round(type.burst * 0.8), false);
      this.sfx.splat(slot.radius * 1.4);
    } else if (kind === 'target') {
      this.fx.debrisBurst(pos, Math.round(type.burst * 0.35), 3);
    }
  }

  _deactivate(slot) {
    slot.active = false;
    slot.mesh.setEnabled(false);
    if (slot.trail) {
      try {
        slot.trail.stop();
      } catch {
        /* ignore */
      }
    }
  }

  updatePreview(origin, direction, charge, typeIndex, visible) {
    if (!visible) {
      if (this.previewVisible) {
        for (const dot of this.previewDots) dot.setEnabled(false);
        this.previewVisible = false;
      }
      return;
    }
    this.previewVisible = true;

    const type = SNOWBALL_TYPES[typeIndex];
    const speed = baseSpeed(charge) * type.speed;
    const gravity = GRAVITY * type.gravity;

    const pos = this._tmp.copyFrom(origin);
    const prev = this._previewPrev.copyFrom(origin);
    const vel = this._tmp2.copyFrom(direction);
    vel.scaleInPlace(speed);

    let shown = 0;
    const step = 0.055;
    const sub = 3;
    const placeDot = (index) => {
      const dot = this.previewDots[shown++];
      dot.setEnabled(true);
      dot.position.copyFrom(pos);
      dot.scaling.setAll(0.115 - (index / PREVIEW_DOTS) * 0.055);
    };

    for (let i = 0; i < PREVIEW_DOTS; i++) {
      prev.copyFrom(pos);
      for (let k = 0; k < sub; k++) {
        vel.y -= gravity * (step / sub);
        pos.addInPlace(vel.scale(step / sub));
      }

      const groundY = terrainHeight(pos.x, pos.z) + 0.06;
      if (pos.y <= groundY) {
        // Show where the snowball is going to hit the snow.
        const span = Math.max(0.0001, prev.y - pos.y);
        const t = Math.min(1, Math.max(0, (prev.y - groundY) / span));
        pos.copyFrom(Vector3.Lerp(prev, pos, t));
        pos.y = groundY;
        if (shown < PREVIEW_DOTS) placeDot(i);
        break;
      }
      if (i < 2) continue;
      if (shown < PREVIEW_DOTS) placeDot(i);
    }

    for (let i = shown; i < PREVIEW_DOTS; i++) this.previewDots[i].setEnabled(false);
  }

  reset() {
    for (const slot of this.pool) {
      if (slot.active) this._deactivate(slot);
    }
    this.updatePreview(Vector3.Zero(), Vector3.Zero(), 0, 0, false);
  }
}
