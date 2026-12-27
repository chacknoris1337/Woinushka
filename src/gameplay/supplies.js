import {
  Color3,
  Color4,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { mulberry32, randRange } from '../core/mathutil.js';
import { PLAY_RADIUS, terrainHeight, terrainSlope } from '../world/terrain.js';

const SLAB_HP = 3;
const SLAB_RESPAWN = 22;
const PEBBLE_RESPAWN = 13;
export const PICK_RANGE = 2.6;
const AUTO_RANGE = 1.3;

/**
 * Ломаемые глыбы льда и камешки на снегу.
 * Глыба выдерживает три попадания снежком и оставляет осколок,
 * камешек можно поднять и облепить снегом.
 */
export class SupplyField {
  constructor(scene, world = { circles: [], boxes: [] }, options = {}) {
    this.scene = scene;
    this.world = { circles: world.circles || [], boxes: world.boxes || [] };
    this.slabs = [];
    this.shards = [];
    this.pebbles = [];
    /** Круги для физики игрока — глыба мешает пройти, пока цела. */
    this.playerColliders = [];
    this.nearby = null;
    /** Вызывается при разрушении глыбы: (slab, position) => void */
    this.onBreak = null;
    this.onWobble = null;

    this.rng = mulberry32(918273);
    this.time = 0;

    this._makeMaterials();
    this._buildSlabs(options.slabs ?? 26);
    this._buildPebbles(options.pebbles ?? 26);
  }

  // ------------------------------------------------------------------ materials

  _makeMaterials() {
    const scene = this.scene;

    const ice = new StandardMaterial('supplyIceMat', scene);
    ice.diffuseColor = new Color3(0.62, 0.85, 0.98);
    ice.emissiveColor = new Color3(0.16, 0.34, 0.46);
    ice.specularColor = new Color3(1, 1, 1);
    ice.specularPower = 110;
    ice.alpha = 0.94;
    ice.backFaceCulling = false;
    this.iceMat = ice;

    const shard = new StandardMaterial('supplyShardMat', scene);
    shard.diffuseColor = new Color3(0.78, 0.93, 1);
    shard.emissiveColor = new Color3(0.42, 0.68, 0.9);
    shard.specularColor = new Color3(1, 1, 1);
    shard.specularPower = 140;
    this.shardMat = shard;

    const stone = new StandardMaterial('supplyStoneMat', scene);
    stone.diffuseColor = new Color3(0.36, 0.39, 0.43);
    stone.emissiveColor = new Color3(0.05, 0.06, 0.08);
    stone.specularColor = new Color3(0.5, 0.54, 0.6);
    stone.specularPower = 42;
    this.stoneMat = stone;

    const cap = new StandardMaterial('supplyCapMat', scene);
    cap.diffuseColor = new Color3(0.97, 0.99, 1);
    cap.emissiveColor = new Color3(0.22, 0.28, 0.34);
    cap.specularColor = new Color3(0.7, 0.8, 0.9);
    cap.specularPower = 60;
    this.capMat = cap;
  }

  // ------------------------------------------------------------------ placement

  _blocked(x, z, pad = 0) {
    for (const c of this.world.circles) {
      if ((c.x - x) ** 2 + (c.z - z) ** 2 < (c.radius + pad) ** 2) return true;
    }
    for (const b of this.world.boxes) {
      if (x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad) return true;
    }
    return false;
  }

  _findSpot({ minRadius = 17, maxRadius = PLAY_RADIUS - 12, spacing = 12, slope = 0.62, pad = 1.4 }) {
    const rng = this.rng;
    for (let attempt = 0; attempt < 400; attempt++) {
      const angle = rng() * Math.PI * 2;
      const radius = minRadius + Math.sqrt(rng()) * (maxRadius - minRadius);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (terrainSlope(x, z) > slope) continue;
      if (this._blocked(x, z, pad)) continue;
      const spots = [...this.slabs, ...this.pebbles, ...this.shards];
      let tooClose = false;
      for (const s of spots) {
        if ((s.x - x) ** 2 + (s.z - z) ** 2 < spacing * spacing) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      return { x, z };
    }
    // Fallback: a ring spot, still on the plateau.
    const angle = rng() * Math.PI * 2;
    const radius = minRadius + 6;
    return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
  }

  // ------------------------------------------------------------------ slabs

  _slabMesh(x, z, scale) {
    const scene = this.scene;
    const y = terrainHeight(x, z);
    const parts = [];

    const base = MeshBuilder.CreateIcoSphere(
      'slabBase',
      { radius: 1, subdivisions: 1, flat: true, updatable: false },
      scene,
    );
    base.scaling.set(1.28 * scale, 0.62 * scale, 1.05 * scale);
    base.rotation.y = this.rng() * Math.PI;
    parts.push(base);

    const spikes = 3 + Math.floor(this.rng() * 2);
    for (let i = 0; i < spikes; i++) {
      const spike = MeshBuilder.CreateCylinder(
        'slabSpike',
        {
          height: randRange(this.rng, 0.7, 1.35) * scale,
          diameterBottom: randRange(this.rng, 0.55, 0.95) * scale,
          diameterTop: 0.02,
          tessellation: 3,
        },
        scene,
      );
      const ang = this.rng() * Math.PI * 2;
      const r = randRange(this.rng, 0.15, 0.65) * scale;
      spike.position.set(Math.cos(ang) * r, 0.42 * scale + spike.height / 2, Math.sin(ang) * r);
      spike.rotation.set(
        randRange(this.rng, -0.32, 0.32),
        this.rng() * Math.PI,
        randRange(this.rng, -0.32, 0.32),
      );
      parts.push(spike);
    }

    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
    if (!merged) return null;
    merged.name = 'iceSlab';
    merged.material = this.iceMat;
    merged.isPickable = false;
    merged.receiveShadows = true;
    merged.position.set(x, y - 0.12 * scale, z);
    return merged;
  }

  _buildSlabs(count) {
    for (let i = 0; i < count; i++) {
      const spot = this._findSpot({ spacing: 13, slope: 0.55, pad: 2 });
      const scale = randRange(this.rng, 0.95, 1.35);
      const mesh = this._slabMesh(spot.x, spot.z, scale);
      if (!mesh) continue;
      const groundY = terrainHeight(spot.x, spot.z);
      const slab = {
        x: spot.x,
        z: spot.z,
        y: groundY + 0.45 * scale,
        radius: 1.15 * scale,
        top: groundY + 1.05 * scale,
        scale,
        hp: SLAB_HP,
        maxHp: SLAB_HP,
        alive: true,
        timer: 0,
        wobble: 0,
        mesh,
        baseY: mesh.position.y,
      };
      this.slabs.push(slab);
      this.playerColliders.push({
        x: spot.x,
        z: spot.z,
        radius: 1.05 * scale,
        top: groundY + 1.0 * scale,
        type: 'slab',
        ref: slab,
      });
      slab.collider = this.playerColliders[this.playerColliders.length - 1];
    }
  }

  /** Список шаровых коллайдеров для снежков. */
  colliders() {
    const out = [];
    for (const slab of this.slabs) {
      if (!slab.alive) continue;
      out.push({
        kind: 'slab',
        ref: slab,
        x: slab.x,
        y: slab.y,
        z: slab.z,
        radius: slab.radius * 0.92,
      });
    }
    return out;
  }

  /**
   * Попадание по глыбе. Возвращает { broken } либо null, если глыба уже разбита.
   */
  hitSlab(slab, damage = 1) {
    if (!slab || !slab.alive) return null;
    slab.hp -= damage;
    slab.wobble = 1;
    if (slab.hp > 0) return { broken: false, slab };
    slab.alive = false;
    slab.timer = SLAB_RESPAWN;
    if (slab.collider) slab.collider.top = -9999;
    if (slab.mesh) slab.mesh.setEnabled(false);
    this._spawnShard(slab);
    if (this.onBreak) this.onBreak(slab, new Vector3(slab.x, slab.y + 0.4, slab.z));
    return { broken: true, slab };
  }

  /** Осколок льда на снегу: маленький кристалл с двумя сколами и гранями. */
  _shardCluster() {
    const root = new TransformNode('iceShard', this.scene);
    const crystals = [
      [0.3, 0.16, 0, 0.0, 0, 0.05, 0.05],
      [0.18, 0.1, 0.09, -0.01, 0.04, 0.2, -0.45],
      [0.14, 0.08, -0.08, -0.02, 0.02, -0.2, 0.5],
    ];
    for (const [height, diameter, x, y, z, rx, rz] of crystals) {
      const mesh = MeshBuilder.CreateCylinder(
        'iceShardCrystal',
        { height, diameterTop: 0.01, diameterBottom: diameter, tessellation: 6 },
        this.scene,
      );
      mesh.material = this.shardMat;
      mesh.isPickable = false;
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, 0, rz);
      mesh.parent = root;
      try {
        mesh.enableEdgesRendering(0.999);
        mesh.edgesWidth = 2;
        mesh.edgesColor = new Color4(0.8, 0.95, 1, 0.85);
      } catch {
        /* грани — украшение */
      }
    }
    const glint = MeshBuilder.CreateSphere(
      'iceShardGlint',
      { diameter: 0.08, segments: 4 },
      this.scene,
    );
    glint.material = this.capMat;
    glint.position.set(0.02, 0.16, 0.02);
    glint.parent = root;
    return root;
  }

  _spawnShard(slab) {
    const y = terrainHeight(slab.x, slab.z);
    let shard = this.shards.find((s) => s.slab === slab);

    if (!shard) {
      const mesh = this._shardCluster();
      shard = {
        kind: 'ice',
        mesh,
        state: 'hidden',
        bob: 0,
        baseY: y + 0.55,
        slab,
        x: slab.x,
        z: slab.z,
      };
      this.shards.push(shard);
    }

    shard.x = slab.x;
    shard.z = slab.z;
    shard.baseY = y + 0.55;
    shard.state = 'ready';
    shard.bob = 0;
    shard.mesh.scaling.setAll(0.7 + slab.scale * 0.24);
    shard.mesh.position.set(slab.x, shard.baseY, slab.z);
    shard.mesh.setEnabled(true);
  }

  // ------------------------------------------------------------------ pebbles

  _buildPebbles(count) {
    const scene = this.scene;
    for (let i = 0; i < count; i++) {
      const spot = this._findSpot({ spacing: 7, slope: 0.7, pad: 1.1 });
      const groundY = terrainHeight(spot.x, spot.z);
      const size = randRange(this.rng, 0.16, 0.24);

      const stone = MeshBuilder.CreateIcoSphere(
        'pebbleStone',
        { radius: 1, subdivisions: 1, flat: true },
        scene,
      );
      stone.scaling.set(size * 1.2, size * 0.85, size * 1.05);
      stone.rotation.y = this.rng() * Math.PI * 2;
      stone.material = this.stoneMat;
      stone.isPickable = false;
      stone.receiveShadows = true;
      stone.position.set(spot.x, groundY + size * 0.32, spot.z);

      // Small snow cap so the pebble reads against the snow.
      const cap = MeshBuilder.CreateSphere(
        'pebbleCap',
        { diameter: size * 1.05, segments: 6 },
        scene,
      );
      cap.scaling.y = 0.42;
      cap.position.set(0, size * 0.5, 0);
      cap.material = this.capMat;
      cap.isPickable = false;
      cap.parent = stone;

      this.pebbles.push({
        kind: 'stone',
        x: spot.x,
        z: spot.z,
        mesh: stone,
        state: 'ready',
        timer: 0,
        bob: this.rng() * Math.PI * 2,
        baseY: stone.position.y,
      });
    }
  }

  // ------------------------------------------------------------------ picking

  /** Забрать ближайший предмет (лёд или камешек) в радиусе подбора. */
  pick(kind) {
    const target = this.nearby;
    if (!target || target.kind !== kind || target.state !== 'ready') return null;
    return this.retrieve(target);
  }

  /** Ближайший готовый к подбору предмет рядом с точкой — для бота и подсказок. */
  findNearby(pos, range = PICK_RANGE) {
    if (!pos) return null;
    let best = null;
    let bestDist = Infinity;
    for (const item of [...this.shards, ...this.pebbles]) {
      if (item.state !== 'ready') continue;
      const d = Math.hypot(item.x - pos.x, item.z - pos.z);
      if (d <= range && d < bestDist) {
        bestDist = d;
        best = item;
      }
    }
    return best;
  }

  /** Забрать конкретный предмет (лёд уходит с глыбы, камешек — в таймер). */
  retrieve(item) {
    if (!item || item.state !== 'ready') return null;
    item.state = item.kind === 'stone' ? 'gone' : 'hidden';
    item.timer = item.kind === 'stone' ? PEBBLE_RESPAWN : 0;
    if (item.mesh) item.mesh.setEnabled(false);
    if (this.nearby === item) this.nearby = null;
    return item.kind;
  }

  /**
   * Анимация, респавн и поиск ближайшего предмета.
   * @returns {{near: object|null, taken: string|null, distance: number}}
   */
  update(dt, playerPos, handsFree = true, autoPick = true) {
    this.time += dt;
    let taken = null;

    for (const slab of this.slabs) {
      if (slab.alive) {
        if (slab.wobble > 0) {
          slab.wobble = Math.max(0, slab.wobble - dt * 3.2);
          const s = Math.sin(this.time * 42) * slab.wobble * 0.12;
          if (slab.mesh) {
            slab.mesh.rotation.z = s;
            slab.mesh.position.y = slab.baseY + Math.abs(s) * 0.4;
          }
        }
        continue;
      }
      slab.timer -= dt;
      if (slab.timer <= 0) {
        slab.alive = true;
        slab.hp = slab.maxHp;
        slab.wobble = 0;
        if (slab.collider) slab.collider.top = terrainHeight(slab.x, slab.z) + 1.0 * slab.scale;
        if (slab.mesh) {
          slab.mesh.setEnabled(true);
          slab.mesh.rotation.z = 0;
          slab.mesh.position.y = slab.baseY;
        }
      }
    }

    for (const shard of this.shards) {
      if (shard.state !== 'ready' || !shard.mesh) continue;
      shard.bob += dt * 2.4;
      shard.mesh.position.y = shard.baseY + Math.sin(shard.bob) * 0.09;
      shard.mesh.rotation.y += dt * 1.4;
      shard.mesh.rotation.x += dt * 0.6;
    }

    for (const pebble of this.pebbles) {
      if (pebble.state === 'gone') {
        pebble.timer -= dt;
        if (pebble.timer <= 0) {
          pebble.state = 'ready';
          if (pebble.mesh) pebble.mesh.setEnabled(true);
        }
        continue;
      }
      if (pebble.mesh) {
        pebble.bob += dt * 1.6;
        pebble.mesh.position.y = pebble.baseY + Math.sin(pebble.bob) * 0.015;
      }
    }

    // Nearest pickable item.
    const best = playerPos ? this.findNearby(playerPos) : null;
    const bestDist = best ? Math.hypot(best.x - playerPos.x, best.z - playerPos.z) : Infinity;
    this.nearby = best;

    if (best && handsFree && autoPick && bestDist <= AUTO_RANGE) {
      const picked = this.pick(best.kind);
      if (picked) taken = picked;
    }

    return { near: this.nearby, taken, distance: bestDist };
  }

  reset() {
    for (const slab of this.slabs) {
      slab.alive = true;
      slab.hp = slab.maxHp;
      slab.timer = 0;
      slab.wobble = 0;
      if (slab.collider) slab.collider.top = terrainHeight(slab.x, slab.z) + 1.0 * slab.scale;
      if (slab.mesh) {
        slab.mesh.setEnabled(true);
        slab.mesh.position.y = slab.baseY;
        slab.mesh.rotation.z = 0;
      }
    }
    for (const shard of this.shards) {
      shard.state = 'hidden';
      if (shard.mesh) shard.mesh.setEnabled(false);
    }
    for (const pebble of this.pebbles) {
      pebble.state = 'ready';
      pebble.timer = 0;
      if (pebble.mesh) pebble.mesh.setEnabled(true);
    }
    this.nearby = null;
  }

  /** Сколько активного добра лежит на карте — для HUD и тестов. */
  get stats() {
    return {
      slabs: this.slabs.length,
      shards: this.shards.filter((s) => s.state === 'ready').length,
      pebbles: this.pebbles.filter((p) => p.state === 'ready').length,
    };
  }
}

export { SLAB_HP, SLAB_RESPAWN, PEBBLE_RESPAWN };
