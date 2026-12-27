import {
  Color3,
  MeshBuilder,
  StandardMaterial,
  TrailMesh,
  Vector3,
} from '@babylonjs/core';
import {
  SNOW_KINDS,
  kindDamage,
  kindRadius,
  kindSpeed,
} from './snowballKinds.js';
import { mulberry32 } from '../core/mathutil.js';
import { PLAY_RADIUS, terrainHeight } from '../world/terrain.js';

const POOL_SIZE = 72;
const PREVIEW_DOTS = 34;

function makeBallMaterial(scene, kind, index) {
  const def = SNOW_KINDS[kind];
  const mat = new StandardMaterial(`ballProjMat${kind}${index}`, scene);
  mat.diffuseColor = Color3.FromHexString(def.color);
  mat.emissiveColor = Color3.FromHexString(def.glow).scale(kind === 'ice' ? 0.22 : 0.08);
  mat.specularColor = new Color3(0.7, 0.8, 0.95);
  mat.specularPower = kind === 'ice' ? 130 : kind === 'stone' ? 46 : 40;
  if (kind === 'stone') mat.diffuseColor = Color3.FromHexString('#6f767e');
  if (kind === 'loose') mat.alpha = 0.92;
  return mat;
}

function makeTrailMaterial(scene, kind) {
  const def = SNOW_KINDS[kind];
  const mat = new StandardMaterial(`snowTrailMat_${kind}`, scene);
  mat.diffuseColor = Color3.FromHexString(def.color);
  mat.emissiveColor = Color3.FromHexString(def.glow).scale(kind === 'stone' ? 0.25 : 0.55);
  mat.specularColor = new Color3(0, 0, 0);
  mat.disableLighting = true;
  mat.alpha = kind === 'stone' ? 0.22 : 0.32;
  mat.backFaceCulling = false;
  return mat;
}

/**
 * Летящие снежки: пул мешей, трассы, столкновения со снегом, декором
 * и ломаемыми глыбами льда.
 */
export class SnowballSystem {
  constructor(scene, fx, sfx, options = {}) {
    this.scene = scene;
    this.fx = fx;
    this.sfx = sfx;
    /** (info) => void, info = { type, position, kind, charge, damage, blind, ref } */
    this.onHit = options.onHit || (() => {});
    this.world = options.world || { circles: [], boxes: [] };

    this.materials = {};
    this.trailMaterials = {};
    for (const kind of Object.keys(SNOW_KINDS)) {
      this.materials[kind] = makeBallMaterial(scene, kind, 0);
      this.trailMaterials[kind] = makeTrailMaterial(scene, kind);
    }

    this.pool = [];
    for (let i = 0; i < POOL_SIZE; i++) {
      const mesh = MeshBuilder.CreateIcoSphere(
        `snowball_${i}`,
        { radius: 0.5, subdivisions: 1, flat: true },
        scene,
      );
      mesh.material = this.materials.plain;
      mesh.isPickable = false;
      mesh.setEnabled(false);

      let trail = null;
      try {
        trail = new TrailMesh(`snowTrail_${i}`, mesh, scene, 0.16, 16, false);
        trail.isPickable = false;
        trail.material = this.trailMaterials.plain;
      } catch {
        trail = null;
      }

      this.pool.push({
        mesh,
        trail,
        active: false,
        kind: 'plain',
        faction: 'player',
        thrower: 'player',
        radius: 0.12,
        charge: 0,
        windup: 0,
        damage: 0,
        blind: 0,
        vel: new Vector3(),
        life: 0,
        spin: new Vector3(),
      });
    }

    /** Разброс броска из своего генератора: тесты и матчи повторяемы. */
    this.rng = mulberry32(424242);
    this._buildPreview();
    this._tmp = new Vector3();
    this._tmp2 = new Vector3();
    this._previewPrev = new Vector3();
  }

  /**
   * Летящие снежки — ботам, чтобы уворачиваться.
   * @returns {{position: Vector3, vel: Vector3, faction: string, kind: string}[]}
   */
  flyingBalls() {
    const out = [];
    for (const slot of this.pool) {
      if (!slot.active) continue;
      out.push({ position: slot.mesh.position, vel: slot.vel, faction: slot.faction, kind: slot.kind });
    }
    return out;
  }

  _buildPreview() {
    const dotMat = new StandardMaterial('previewDotMat', this.scene);
    dotMat.diffuseColor = new Color3(1, 1, 1);
    dotMat.emissiveColor = new Color3(0.85, 0.95, 1);
    dotMat.disableLighting = true;
    dotMat.alpha = 0.55;
    dotMat.backFaceCulling = false;
    dotMat.disableDepthWrite = true;
    this.previewMaterial = dotMat;

    this.previewDots = [];
    for (let i = 0; i < PREVIEW_DOTS; i++) {
      const dot = MeshBuilder.CreateSphere(`preview_${i}`, { diameter: 1, segments: 6 }, this.scene);
      dot.material = dotMat;
      dot.isPickable = false;
      dot.setEnabled(false);
      this.previewDots.push(dot);
    }
    this.previewVisible = false;
  }

  _freeSlot() {
    for (const slot of this.pool) if (!slot.active) return slot;
    return this.pool[0];
  }

  /** Сколько снежков сейчас в воздухе — используется в тестах и HUD. */
  get flying() {
    return this.pool.filter((s) => s.active).length;
  }

  /**
   * @param {Vector3} origin точка броска (рукавица)
   * @param {Vector3} direction нормализованное направление
   * @param {{kind?: string, charge?: number, windup?: number, spread?: number,
   *   faction?: string, thrower?: string|object, damage?: number, radius?: number,
   *   speed?: number}} opts
   *   charge — плотность кома (размер и урон), windup — замах (скорость),
   *   faction — команда бросающего (по своим не попадает), thrower — кто именно бросил.
   */
  throwBall(origin, direction, opts = {}) {
    const kind = SNOW_KINDS[opts.kind] ? opts.kind : 'plain';
    const charge = Math.min(1, Math.max(0, opts.charge ?? 0));
    const windup = Math.min(1, Math.max(0, opts.windup ?? charge));
    const spread = opts.spread ?? 0;

    const slot = this._freeSlot();
    if (slot.trail && slot.active) {
      try {
        slot.trail.stop();
      } catch {
        /* cosmetic */
      }
    }

    const radius = opts.radius ?? kindRadius(kind, charge);
    const speed = opts.speed ?? kindSpeed(kind, windup);
    const def = SNOW_KINDS[kind];

    slot.active = true;
    slot.kind = kind;
    slot.faction = opts.faction || 'player';
    slot.thrower = opts.thrower || 'player';
    slot.charge = charge;
    slot.windup = windup;
    slot.radius = radius;
    slot.damage = opts.damage ?? kindDamage(kind, charge);
    slot.blind = def.blind;
    slot.life = 7;
    slot.vel.copyFrom(direction);
    if (spread > 0) {
      slot.vel.x += (this.rng() - 0.5) * spread;
      slot.vel.y += (this.rng() - 0.5) * spread * 0.5;
      slot.vel.z += (this.rng() - 0.5) * spread;
      slot.vel.normalize();
    }
    slot.vel.scaleInPlace(speed);
    slot.spin.set(this.rng() * 9, this.rng() * 9, this.rng() * 9);

    slot.mesh.material = this.materials[kind];
    slot.mesh.scaling.setAll(radius * 2);
    slot.mesh.position.copyFrom(origin);
    slot.mesh.rotation.set(0, 0, 0);
    slot.mesh.setEnabled(true);

    if (slot.trail) {
      slot.trail.material = this.trailMaterials[kind];
      try {
        slot.trail.stop();
        slot.trail.start();
      } catch {
        /* cosmetic only */
      }
    }
    return slot;
  }

  update(dt, world = null, colliders = []) {
    const area = world || this.world;

    for (const slot of this.pool) {
      if (!slot.active) continue;
      slot.life -= dt;
      if (slot.life <= 0) {
        this._deactivate(slot);
        continue;
      }

      const gravity = SNOW_KINDS[slot.kind].gravity;
      const speed = slot.vel.length();
      const steps = Math.min(8, Math.max(2, Math.ceil((speed * dt) / 0.32)));
      const stepDt = dt / steps;
      let impact = null;

      for (let s = 0; s < steps && !impact; s++) {
        slot.vel.y -= gravity * stepDt;
        slot.mesh.position.addInPlace(slot.vel.scale(stepDt));
        const pos = slot.mesh.position;

        for (const col of colliders) {
          // Свой по своим не попадает, разбитые глыбы и сбитые бойцы — тоже мимо.
          if (col.faction && col.faction === slot.faction) continue;
          if (col.ref && col.ref.alive === false) continue;
          const dx = pos.x - col.x;
          const dy = pos.y - col.y;
          const dz = pos.z - col.z;
          const reach = col.radius + slot.radius;
          if (dx * dx + dy * dy + dz * dz <= reach * reach) {
            const type = col.kind === 'actor' ? 'actor' : col.kind === 'brick' ? 'brick' : 'slab';
            impact = { type, collider: col };
            break;
          }
        }
        if (impact) break;

        const ground = terrainHeight(pos.x, pos.z);
        if (pos.y - slot.radius * 0.6 <= ground) {
          pos.y = ground + slot.radius * 0.6;
          impact = { type: 'ground' };
          break;
        }

        for (const c of area.circles || []) {
          if (pos.y - slot.radius > c.top) continue;
          const dx = pos.x - c.x;
          const dz = pos.z - c.z;
          const reach = c.radius + slot.radius;
          if (dx * dx + dz * dz <= reach * reach) {
            impact = { type: 'obstacle' };
            break;
          }
        }
        if (impact) break;

        for (const box of area.boxes || []) {
          if (pos.y - slot.radius > box.maxY || pos.y + slot.radius < box.minY) continue;
          if (
            pos.x + slot.radius > box.minX &&
            pos.x - slot.radius < box.maxX &&
            pos.z + slot.radius > box.minZ &&
            pos.z - slot.radius < box.maxZ
          ) {
            impact = { type: 'obstacle' };
            break;
          }
        }

        if (Math.hypot(pos.x, pos.z) > PLAY_RADIUS + 70) impact = { type: 'out' };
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

  _resolveImpact(slot, impact) {
    const pos = slot.mesh.position;
    const kind = slot.kind;
    const def = SNOW_KINDS[kind];
    const big = slot.charge > 0.66 || kind === 'stone';
    const scale = 0.7 + slot.charge * 0.9;

    if (impact.type === 'ground') {
      this.fx.splat(pos, scale * (kind === 'loose' ? 1.35 : 1));
      this.fx.burst(pos, def.burst, big);
      if (big) this.fx.debrisBurst(pos, 6, 3.5);
      this.sfx.splat(slot.radius * 2);
    } else if (impact.type === 'obstacle') {
      this.fx.burst(pos, Math.round(def.burst * 0.8), false);
      this.sfx.splat(slot.radius * 1.4);
    } else if (impact.type === 'brick') {
      this.fx.burst(pos, Math.round(def.burst * 1.1), false);
      this.fx.debrisBurst(pos, 4, 2.4);
      this.sfx.splat(slot.radius * 1.4);
    } else if (impact.type === 'slab') {
      this.fx.burst(pos, Math.round(def.burst * 1.2), false);
      this.fx.debrisBurst(pos, 5, 3);
    } else if (impact.type === 'actor') {
      // Снежок разбивается о шубу бойца: пыль, брызги, хруст.
      this.fx.burst(pos, Math.round(def.burst * 1.1), big);
      if (big) this.fx.debrisBurst(pos, 4, 2.6);
      this.sfx.splat(slot.radius * 1.6);
    }

    this.onHit({
      type: impact.type,
      position: pos.clone(),
      collider: impact.collider || null,
      actor: impact.collider ? impact.collider.actor || null : null,
      target: impact.collider ? impact.collider.target || null : null,
      thrower: slot.thrower,
      faction: slot.faction,
      kind,
      charge: slot.charge,
      windup: slot.windup,
      damage: slot.damage,
      blind: slot.blind,
      zone: impact.collider?.zone || 'body',
      radius: slot.radius,
      velocity: slot.vel.clone(),
    });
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

  updatePreview(origin, direction, kind = 'plain', windup = 0, visible = true) {
    if (!visible) {
      if (this.previewVisible) {
        for (const dot of this.previewDots) dot.setEnabled(false);
        this.previewVisible = false;
      }
      return;
    }
    this.previewVisible = true;

    const def = SNOW_KINDS[kind] || SNOW_KINDS.plain;
    const speed = kindSpeed(kind, windup);
    const gravity = def.gravity;

    const pos = this._tmp.copyFrom(origin);
    const prev = this._previewPrev.copyFrom(origin);
    const vel = this._tmp2.copyFrom(direction);
    vel.scaleInPlace(speed);

    let shown = 0;
    const step = 0.05;
    const sub = 3;

    for (let i = 0; i < PREVIEW_DOTS; i++) {
      prev.copyFrom(pos);
      for (let k = 0; k < sub; k++) {
        vel.y -= gravity * (step / sub);
        pos.addInPlace(vel.scale(step / sub));
      }

      const groundY = terrainHeight(pos.x, pos.z) + 0.06;
      if (pos.y <= groundY) {
        const span = Math.max(0.0001, prev.y - pos.y);
        const t = Math.min(1, Math.max(0, (prev.y - groundY) / span));
        pos.copyFrom(Vector3.Lerp(prev, pos, t));
        pos.y = groundY;
        if (shown < PREVIEW_DOTS) this._placeDot(shown++, i);
        break;
      }
      if (i >= 2 && shown < PREVIEW_DOTS) this._placeDot(shown++, i);
    }

    for (let i = shown; i < PREVIEW_DOTS; i++) this.previewDots[i].setEnabled(false);
  }

  _placeDot(index, stepIndex) {
    const dot = this.previewDots[index];
    dot.setEnabled(true);
    dot.position.copyFrom(this._tmp);
    dot.scaling.setAll(0.11 - (stepIndex / PREVIEW_DOTS) * 0.055);
  }

  reset() {
    for (const slot of this.pool) {
      if (slot.active) this._deactivate(slot);
    }
    this.updatePreview(Vector3.Zero(), Vector3.Zero(), 'plain', 0, false);
  }
}
