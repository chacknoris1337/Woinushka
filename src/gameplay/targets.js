import {
  Color3,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  VertexBuffer,
  Vector3,
} from '@babylonjs/core';
import { clamp, damp } from '../core/mathutil.js';
import { terrainHeight } from '../world/terrain.js';

/** Snowmen live in the open field in front of the spawn. */
export const TARGET_SPOTS = [
  { x: -13, z: 24 },
  { x: 0, z: 23 },
  { x: 13, z: 25 },
  { x: -21, z: 36 },
  { x: -7, z: 35 },
  { x: 7, z: 36 },
  { x: 21, z: 37 },
  { x: -14, z: 51 },
  { x: 0, z: 53 },
  { x: 15, z: 50 },
];

/** Circles kept free of trees / rocks so the range stays readable. */
export const TARGET_CLEARINGS = TARGET_SPOTS.map((s) => ({ x: s.x, z: s.z, radius: 8.5 }));

const MAX_HP = 70;
const RESPAWN_TIME = 6.5;

function paint(mesh, color) {
  const count = mesh.getTotalVertices();
  const colors = new Float32Array(count * 4);
  colors.fill(1);
  for (let i = 0; i < count; i++) {
    colors[i * 4] = color.r;
    colors[i * 4 + 1] = color.g;
    colors[i * 4 + 2] = color.b;
    colors[i * 4 + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors, false, 4);
  return mesh;
}

function buildSnowman(scene) {
  const parts = [];
  const snow = new Color3(0.97, 0.985, 1);
  const coal = new Color3(0.09, 0.1, 0.12);
  const carrot = new Color3(0.92, 0.48, 0.12);
  const wood = new Color3(0.3, 0.22, 0.14);

  const base = MeshBuilder.CreateSphere('smBase', { diameter: 1.3, segments: 14 }, scene);
  base.position.y = 0.6;
  base.scaling.y = 0.92;
  parts.push(paint(base, snow));

  const mid = MeshBuilder.CreateSphere('smMid', { diameter: 1.0, segments: 14 }, scene);
  mid.position.y = 1.36;
  parts.push(paint(mid, snow));

  const head = MeshBuilder.CreateSphere('smHead', { diameter: 0.8, segments: 14 }, scene);
  head.position.y = 2.03;
  parts.push(paint(head, snow));

  for (const x of [-0.15, 0.15]) {
    const eye = MeshBuilder.CreateSphere('smEye', { diameter: 0.1, segments: 6 }, scene);
    eye.position.set(x, 2.12, 0.32);
    parts.push(paint(eye, coal));
  }

  const nose = MeshBuilder.CreateCylinder(
    'smNose',
    { height: 0.4, diameterBottom: 0.13, diameterTop: 0.005, tessellation: 7 },
    scene,
  );
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 2.02, 0.46);
  parts.push(paint(nose, carrot));

  for (let i = 0; i < 3; i++) {
    const button = MeshBuilder.CreateSphere('smButton', { diameter: 0.09, segments: 6 }, scene);
    button.position.set(0, 1.52 - i * 0.2, 0.48 - i * 0.03);
    parts.push(paint(button, coal));
  }

  for (const side of [-1, 1]) {
    const arm = MeshBuilder.CreateCylinder(
      'smArm',
      { height: 1.25, diameterBottom: 0.07, diameterTop: 0.035, tessellation: 6 },
      scene,
    );
    arm.position.set(side * 0.62, 1.68, 0);
    arm.rotation.z = side * -1.15;
    arm.rotation.x = 0.2;
    parts.push(paint(arm, wood));
  }

  const scarf = MeshBuilder.CreateTorus(
    'smScarf',
    { diameter: 0.62, thickness: 0.14, tessellation: 14 },
    scene,
  );
  scarf.position.y = 1.7;
  scarf.scaling.y = 0.7;
  parts.push(paint(scarf, new Color3(0.76, 0.16, 0.18)));

  const hat = MeshBuilder.CreateCylinder(
    'smHat',
    { height: 0.44, diameterTop: 0.44, diameterBottom: 0.6, tessellation: 10 },
    scene,
  );
  hat.position.y = 2.5;
  parts.push(paint(hat, new Color3(0.25, 0.28, 0.34)));

  const rim = MeshBuilder.CreateTorus(
    'smHatRim',
    { diameter: 0.66, thickness: 0.09, tessellation: 12 },
    scene,
  );
  rim.position.y = 2.3;
  parts.push(paint(rim, new Color3(0.3, 0.34, 0.4)));

  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
  if (!merged) throw new Error('Failed to build snowman');
  merged.name = 'snowmanTemplate';

  const mat = new StandardMaterial('snowmanMat', scene);
  mat.diffuseColor = new Color3(1, 1, 1);
  mat.specularColor = new Color3(0.5, 0.58, 0.7);
  mat.specularPower = 64;
  mat.ambientColor = new Color3(0.34, 0.4, 0.5);
  merged.material = mat;
  merged.isPickable = false;
  merged.receiveShadows = true;
  return merged;
}

export class SnowmanField {
  constructor(scene, shadowGenerator, fx, sfx, onEvent) {
    this.scene = scene;
    this.fx = fx;
    this.sfx = sfx;
    this.onEvent = onEvent || (() => {});
    this._tmp = new Vector3();

    const template = buildSnowman(scene);
    const templatePosition = template.position.clone();
    this.targets = [];

    for (let i = 0; i < TARGET_SPOTS.length; i++) {
      const spot = TARGET_SPOTS[i];
      const mesh = template.clone(`snowman_${i}`);
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      mesh.position.set(spot.x, terrainHeight(spot.x, spot.z) - 0.05, spot.z);
      mesh.rotation.y = Math.atan2(-spot.x, -spot.z);
      mesh.scaling.setAll(1);
      if (shadowGenerator) shadowGenerator.addShadowCaster(mesh);

      this.targets.push({
        mesh,
        index: i,
        x: spot.x,
        z: spot.z,
        baseY: mesh.position.y,
        hp: MAX_HP,
        maxHp: MAX_HP,
        alive: true,
        respawnIn: 0,
        wobble: 0,
        squash: 0,
        spawnT: 1,
        wobblePhase: Math.random() * 10,
      });
    }

    template.setEnabled(false);
    template.position.copyFrom(templatePosition);
    this.template = template;
    this.kills = 0;
  }

  get aliveCount() {
    return this.targets.filter((t) => t.alive).length;
  }

  hitTest(point, radius) {
    for (const target of this.targets) {
      if (!target.alive) continue;
      const dx = point.x - target.x;
      const dz = point.z - target.z;
      const reach = 0.68 + radius;
      if (dx * dx + dz * dz > reach * reach) continue;

      const localY = point.y - target.baseY;
      if (localY < -0.2 || localY > 2.85) continue;

      const closestY = clamp(localY, 0.15, 2.3);
      const dy = localY - closestY;
      if (dx * dx + dz * dz + dy * dy <= reach * reach) {
        return { target, localY: closestY, headshot: closestY > 1.85 };
      }
    }
    return null;
  }

  applyHit(hit, damage, charge) {
    const target = hit.target;
    const multiplier = hit.headshot ? 1.8 : 1;
    const dealt = damage * multiplier;
    target.hp -= dealt;
    target.wobble = 1;
    target.squash = 1;

    const center = this._tmp.set(target.x, target.baseY + 1.5, target.z);
    this.fx.burst(center, hit.headshot ? 24 : 18, false);

    if (target.hp <= 0) {
      this._kill(target);
      return {
        killed: true,
        headshot: hit.headshot,
        damage: dealt,
        points: 60 + (hit.headshot ? 25 : 0),
      };
    }

    this.sfx.hit(hit.headshot);
    return {
      killed: false,
      headshot: hit.headshot,
      damage: dealt,
      points: Math.round(dealt * (hit.headshot ? 1.4 : 1)),
    };
  }

  _kill(target) {
    target.alive = false;
    target.hp = 0;
    target.respawnIn = RESPAWN_TIME;
    target.mesh.setEnabled(false);

    const center = new Vector3(target.x, target.baseY + 1.2, target.z);
    this.fx.burst(center, 48, true);
    this.fx.debrisBurst(center, 18, 7);
    this.sfx.destroy();

    this.kills += 1;
    this.onEvent({ type: 'kill', target });
  }

  reset() {
    for (const target of this.targets) {
      target.alive = true;
      target.hp = target.maxHp;
      target.respawnIn = 0;
      target.wobble = 0;
      target.squash = 0;
      target.spawnT = 1;
      target.mesh.setEnabled(true);
      target.mesh.scaling.setAll(1);
      target.mesh.rotation.set(0, Math.atan2(-target.x, -target.z), 0);
    }
    this.kills = 0;
  }

  update(dt) {
    for (const target of this.targets) {
      if (!target.alive) {
        target.respawnIn -= dt;
        if (target.respawnIn <= 0) {
          target.alive = true;
          target.hp = target.maxHp;
          target.spawnT = 0;
          target.mesh.setEnabled(true);
          this.sfx.respawn();
        }
        continue;
      }

      target.spawnT = Math.min(1, target.spawnT + dt * 2.6);
      const pop = 1 - Math.pow(1 - target.spawnT, 3);

      target.wobble = Math.max(0, target.wobble - dt * 2.4);
      target.squash = damp(target.squash, 0, 7, dt);

      const wob = target.wobble;
      const sway = Math.sin((1 - wob) * 26 + target.wobblePhase) * wob * 0.16;
      target.mesh.rotation.z = sway;
      target.mesh.rotation.x = sway * 0.4;
      const squash = 1 - target.squash * 0.16;
      target.mesh.scaling.set(pop * (1 + target.squash * 0.12), pop * squash, pop * (1 + target.squash * 0.12));
    }
  }
}
