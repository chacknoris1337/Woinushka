import {
  Color3,
  Color4,
  MeshBuilder,
  ParticleSystem,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import { softCloud, softDot } from './textures.js';
import { terrainHeight } from '../world/terrain.js';

const FOOT_LIFETIME = 22;
const SPLAT_LIFETIME = 11;

function makeDecalMaterial(scene, name, color, alpha) {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = color;
  mat.emissiveColor = color.scale(0.35);
  mat.specularColor = new Color3(0, 0, 0);
  mat.disableLighting = true;
  mat.alpha = alpha;
  mat.backFaceCulling = false;
  mat.zOffset = -2;
  mat.zOffsetUnits = -4;
  mat.disableDepthWrite = true;
  return mat;
}

class DecalPool {
  constructor(scene, name, count, baseRadius, lifetime, materialMaker) {
    this.scene = scene;
    this.lifetime = lifetime;
    this.items = [];
    this.cursor = 0;
    this.materials = [0, 1, 2, 3].map((i) => materialMaker(scene, `${name}Mat${i}`, i));

    for (let i = 0; i < count; i++) {
      const disc = MeshBuilder.CreateDisc(`${name}_${i}`, { radius: baseRadius, tessellation: 12 }, scene);
      disc.rotation.x = -Math.PI / 2;
      disc.isPickable = false;
      disc.setEnabled(false);
      disc.material = this.materials[0];
      this.items.push({ mesh: disc, life: 0 });
    }
  }

  add(x, z, angle, radiusScale = 1, stretch = 1) {
    const item = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.items.length;
    const y = terrainHeight(x, z);
    item.mesh.position.set(x, y + 0.035, z);
    item.mesh.rotation.y = angle;
    item.mesh.scaling.set(radiusScale, radiusScale * stretch, radiusScale);
    item.mesh.setEnabled(true);
    item.mesh.material = this.materials[0];
    item.life = this.lifetime;
  }

  update(dt) {
    for (const item of this.items) {
      if (item.life <= 0) continue;
      item.life -= dt;
      if (item.life <= 0) {
        item.mesh.setEnabled(false);
        continue;
      }
      const age = 1 - item.life / this.lifetime;
      const bucket = Math.min(3, Math.floor(age * 4));
      const mat = this.materials[bucket];
      if (item.mesh.material !== mat) item.mesh.material = mat;
    }
  }
}

function makePuffSystem(scene, name, texture, capacity, opts) {
  const ps = new ParticleSystem(name, capacity, scene);
  ps.particleTexture = texture;
  ps.emitter = new Vector3(0, 0, 0);
  ps.minEmitBox = new Vector3(-0.15, -0.15, -0.15);
  ps.maxEmitBox = new Vector3(0.15, 0.15, 0.15);
  ps.minSize = opts.minSize;
  ps.maxSize = opts.maxSize;
  ps.minLifeTime = opts.minLife;
  ps.maxLifeTime = opts.maxLife * 1.8;
  ps.emitRate = 0;
  ps.manualEmitCount = 0;
  ps.direction1 = opts.dir1;
  ps.direction2 = opts.dir2;
  ps.minEmitPower = opts.minPower;
  ps.maxEmitPower = opts.maxPower;
  ps.gravity = opts.gravity;
  ps.color1 = opts.color1;
  ps.color2 = opts.color2;
  ps.colorDead = opts.colorDead;
  ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  ps.updateSpeed = 0.016;
  ps.start();
  return ps;
}

export class SnowFx {
  constructor(scene) {
    this.scene = scene;
    this._tmp = new Vector3();

    const footMat = (s, n) => makeDecalMaterial(s, n, new Color3(0.62, 0.73, 0.9), 0.75);
    const splatMat = (s, n) => makeDecalMaterial(s, n, new Color3(0.9, 0.95, 1), 0.9);

    this.footprints = new DecalPool(scene, 'footprint', 90, 0.125, FOOT_LIFETIME, footMat);
    this.splats = new DecalPool(scene, 'splat', 48, 0.5, SPLAT_LIFETIME, splatMat);

    const dot = softDot(scene);
    const cloud = softCloud(scene);

    this.impact = makePuffSystem(scene, 'snowImpact', dot, 900, {
      minSize: 0.09,
      maxSize: 0.26,
      minLife: 0.45,
      maxLife: 0.95,
      dir1: new Vector3(-1, 0.2, -1),
      dir2: new Vector3(1, 1.4, 1),
      minPower: 1.6,
      maxPower: 5.4,
      gravity: new Vector3(0, -12, 0),
      color1: new Color4(1, 1, 1, 0.95),
      color2: new Color4(0.88, 0.94, 1, 0.75),
      colorDead: new Color4(0.9, 0.95, 1, 0),
    });

    this.poof = makePuffSystem(scene, 'snowPoof', cloud, 700, {
      minSize: 0.28,
      maxSize: 0.85,
      minLife: 0.55,
      maxLife: 1.25,
      dir1: new Vector3(-0.7, -0.1, -0.7),
      dir2: new Vector3(0.7, 0.9, 0.7),
      minPower: 0.7,
      maxPower: 2.6,
      gravity: new Vector3(0, -2.4, 0),
      color1: new Color4(1, 1, 1, 0.8),
      color2: new Color4(0.86, 0.93, 1, 0.5),
      colorDead: new Color4(0.9, 0.95, 1, 0),
    });

    // Continuous spray from the hands while scooping / packing.
    this.handSpray = new ParticleSystem('handSpray', 420, scene);
    this.handSpray.particleTexture = dot;
    this.handSpray.emitter = new Vector3(0, 0, 0);
    this.handSpray.minEmitBox = new Vector3(-0.14, -0.1, -0.14);
    this.handSpray.maxEmitBox = new Vector3(0.14, 0.1, 0.14);
    this.handSpray.minSize = 0.05;
    this.handSpray.maxSize = 0.16;
    this.handSpray.minLifeTime = 0.3;
    this.handSpray.maxLifeTime = 0.75;
    this.handSpray.emitRate = 110;
    this.handSpray.direction1 = new Vector3(-0.9, 0.2, -0.9);
    this.handSpray.direction2 = new Vector3(0.9, 1.3, 0.9);
    this.handSpray.minEmitPower = 0.5;
    this.handSpray.maxEmitPower = 1.9;
    this.handSpray.gravity = new Vector3(0, -7, 0);
    this.handSpray.color1 = new Color4(1, 1, 1, 0.9);
    this.handSpray.color2 = new Color4(0.85, 0.92, 1, 0.5);
    this.handSpray.colorDead = new Color4(0.9, 0.95, 1, 0);
    this.handSpray.updateSpeed = 0.016;
    this._sprayOn = false;

    // Little snow chunks that physically fly around.
    this.debris = [];
    const debrisMat = new StandardMaterial('debrisMat', scene);
    debrisMat.diffuseColor = new Color3(0.97, 0.99, 1);
    debrisMat.specularColor = new Color3(0.6, 0.7, 0.85);
    debrisMat.specularPower = 60;
    for (let i = 0; i < 44; i++) {
      const chunk = MeshBuilder.CreateSphere(`debris_${i}`, { diameter: 0.17, segments: 6 }, scene);
      chunk.material = debrisMat;
      chunk.isPickable = false;
      chunk.setEnabled(false);
      this.debris.push({ mesh: chunk, vel: new Vector3(), life: 0, spin: new Vector3() });
    }
    this._debrisCursor = 0;
  }

  footprint(position, facing, side) {
    // Prints land alternately left/right of the walking direction, slightly
    // behind the player's current position.
    const rightX = Math.cos(facing);
    const rightZ = -Math.sin(facing);
    const forwardX = Math.sin(facing);
    const forwardZ = Math.cos(facing);
    const offset = 0.17 * side;
    const x = position.x + rightX * offset - forwardX * 0.3;
    const z = position.z + rightZ * offset - forwardZ * 0.3;
    this.footprints.add(x, z, facing, 1, 1.6);
  }

  splat(position, radiusScale = 1) {
    this.splats.add(position.x, position.z, Math.random() * Math.PI * 2, radiusScale, 0.75);
  }

  burst(position, count = 22, big = false) {
    const ps = big ? this.poof : this.impact;
    ps.emitter.copyFrom(position);
    ps.manualEmitCount = count;
    if (big) {
      this.impact.emitter.copyFrom(position);
      this.impact.manualEmitCount = Math.round(count * 0.7);
    }
  }

  debrisBurst(position, count = 10, power = 5) {
    for (let i = 0; i < count; i++) {
      const chunk = this.debris[this._debrisCursor];
      this._debrisCursor = (this._debrisCursor + 1) % this.debris.length;
      chunk.mesh.position.copyFrom(position);
      chunk.mesh.position.y += 0.3 + Math.random() * 0.8;
      chunk.mesh.setEnabled(true);
      chunk.mesh.scaling.setAll(0.6 + Math.random() * 1.2);
      chunk.vel.set(
        (Math.random() - 0.5) * power * 2,
        Math.random() * power + 1.5,
        (Math.random() - 0.5) * power * 2,
      );
      chunk.spin.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      chunk.life = 1.4 + Math.random() * 1.2;
    }
  }

  handSprayUpdate(position, active) {
    this.handSpray.emitter.copyFrom(position);
    if (active && !this._sprayOn) {
      this.handSpray.start();
      this._sprayOn = true;
    } else if (!active && this._sprayOn) {
      this.handSpray.stop();
      this._sprayOn = false;
    }
  }

  update(dt) {
    this.footprints.update(dt);
    this.splats.update(dt);

    for (const chunk of this.debris) {
      if (chunk.life <= 0) continue;
      chunk.life -= dt;
      chunk.vel.y -= 22 * dt;
      chunk.mesh.position.addInPlace(chunk.vel.scale(dt));
      chunk.mesh.rotation.x += chunk.spin.x * dt;
      chunk.mesh.rotation.y += chunk.spin.y * dt;
      chunk.mesh.rotation.z += chunk.spin.z * dt;

      const ground = terrainHeight(chunk.mesh.position.x, chunk.mesh.position.z);
      if (chunk.mesh.position.y < ground + 0.06) {
        chunk.mesh.position.y = ground + 0.06;
        chunk.vel.y *= -0.32;
        chunk.vel.x *= 0.6;
        chunk.vel.z *= 0.6;
        if (Math.abs(chunk.vel.y) < 0.8) chunk.vel.y = 0;
      }
      if (chunk.life < 0.4) {
        const k = Math.max(0.001, chunk.life / 0.4);
        chunk.mesh.scaling.setAll(chunk.mesh.scaling.x * (0.9 + k * 0.1));
      }
      if (chunk.life <= 0) chunk.mesh.setEnabled(false);
    }
  }
}
