// Постройки боя: снежные кирпичи строителя и кучи снежков саппорта.
// Кирпич держит снежки (ледяной — вдвое дольше), стена из кирпичей закрывает своих.
// Куча — готовый снежок, который любой свой может взять.

import {
  Color3,
  MeshBuilder,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import { terrainHeight } from '../world/terrain.js';
import { classDef } from './classes.js';

const BRICK_WIDTH = 1.15;
const BRICK_HEIGHT = 1.6;
const BRICK_DEPTH = 0.42;
const MAX_BRICKS = 80;
const MAX_PILES = 40;

export class Structures {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.bricks = [];
    this.piles = [];
    this.maxBricks = options.maxBricks ?? MAX_BRICKS;

    const snow = new StandardMaterial('brickSnowMat', scene);
    snow.diffuseColor = new Color3(0.95, 0.97, 1);
    snow.emissiveColor = new Color3(0.12, 0.16, 0.22);
    snow.specularColor = new Color3(0.7, 0.8, 0.9);
    this.snowMat = snow;

    const ice = new StandardMaterial('brickIceMat', scene);
    ice.diffuseColor = new Color3(0.62, 0.84, 0.98);
    ice.emissiveColor = new Color3(0.16, 0.32, 0.46);
    ice.specularColor = new Color3(0.95, 1, 1);
    ice.specularPower = 120;
    this.iceMat = ice;

    const pile = new StandardMaterial('pileSnowMat', scene);
    pile.diffuseColor = new Color3(0.97, 0.99, 1);
    pile.emissiveColor = new Color3(0.16, 0.2, 0.26);
    this.pileMat = pile;
  }

  // ------------------------------------------------------------------ кирпичи

  /** Поставить кирпич перед бойцом. Возвращает кирпич или null. */
  placeBrick(x, z, yaw, team) {
    const def = classDef('builder').brick;
    if (this.bricks.length >= this.maxBricks) this._dropOldestBrick();
    const y = terrainHeight(x, z) + BRICK_HEIGHT / 2;
    const mesh = MeshBuilder.CreateBox('snowBrick', {
      width: BRICK_WIDTH,
      height: BRICK_HEIGHT,
      depth: BRICK_DEPTH,
    }, this.scene);
    mesh.material = this.snowMat;
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    mesh.isPickable = false;
    mesh.receiveShadows = true;

    const brick = {
      x,
      z,
      y,
      radius: def.radius,
      hp: def.hp,
      maxHp: def.hp,
      frozen: false,
      team,
      mesh,
      kind: 'brick',
    };
    this.bricks.push(brick);
    return brick;
  }

  /** Струя воды: кирпич становится ледяным и держит вдвое дольше. */
  freezeBrick(brick) {
    if (!brick || brick.frozen) return false;
    const def = classDef('builder').brick;
    brick.frozen = true;
    brick.maxHp = def.frozenHp;
    brick.hp = Math.min(def.frozenHp, brick.hp + 2);
    brick.mesh.material = this.iceMat;
    brick.mesh.scaling.y = 1.06;
    return true;
  }

  /** Попадание в кирпич. Возвращает {hit:true, broken:boolean}. */
  damageBrick(brick, amount = 1) {
    if (!brick || brick.hp <= 0) return { hit: false, broken: false };
    brick.hp -= amount;
    brick.mesh.scaling.x = 0.94;
    if (brick.hp <= 0) {
      this._removeBrick(brick);
      return { hit: true, broken: true };
    }
    return { hit: true, broken: false };
  }

  _removeBrick(brick) {
    const index = this.bricks.indexOf(brick);
    if (index >= 0) this.bricks.splice(index, 1);
    try {
      brick.mesh.dispose();
    } catch {
      /* меш уже мог уйти */
    }
  }

  _dropOldestBrick() {
    const oldest = this.bricks[0];
    if (oldest) this._removeBrick(oldest);
  }

  /** Коллайдеры кирпичей — для снежков. */
  colliders() {
    return this.bricks.filter((b) => b.hp > 0).map((b) => ({
      kind: 'brick',
      x: b.x,
      y: b.y,
      z: b.z,
      radius: b.radius,
      faction: b.team,
      ref: b,
    }));
  }

  // ------------------------------------------------------------------ кучи снежков

  /** Положить готовый снежок в кучу (саппорт). */
  addPile(x, z, ball, team) {
    if (this.piles.length >= MAX_PILES) {
      const oldest = this.piles.shift();
      if (oldest) {
        try {
          oldest.mesh.dispose();
        } catch {
          /* мелочь */
        }
      }
    }
    const y = terrainHeight(x, z);
    const mesh = MeshBuilder.CreateSphere('snowPile', { diameter: 0.62, segments: 8 }, this.scene);
    mesh.material = this.pileMat;
    mesh.position.set(x, y + 0.2, z);
    mesh.scaling.y = 0.55;
    mesh.isPickable = false;
    const pile = { x, z, y, ball, team, mesh };
    this.piles.push(pile);
    return pile;
  }

  /** Ближайшая куча в радиусе — своя или ничья. */
  pileNear(position, range = 2.2, team = null) {
    let best = null;
    let bestDist = range;
    for (const pile of this.piles) {
      if (team && pile.team && pile.team !== team) continue;
      const d = Math.hypot(pile.x - position.x, pile.z - position.z);
      if (d < bestDist) {
        bestDist = d;
        best = pile;
      }
    }
    return best;
  }

  /** Взять снежок из кучи. */
  takePile(pile) {
    if (!pile) return null;
    const index = this.piles.indexOf(pile);
    if (index < 0) return null;
    this.piles.splice(index, 1);
    try {
      pile.mesh.dispose();
    } catch {
      /* мелочь */
    }
    return pile.ball;
  }

  // ------------------------------------------------------------------ прочее

  teamBricks(team) {
    return this.bricks.filter((b) => b.team === team && b.hp > 0);
  }

  reset() {
    for (const brick of [...this.bricks]) this._removeBrick(brick);
    for (const pile of [...this.piles]) this.takePile(pile);
    this.bricks.length = 0;
    this.piles.length = 0;
  }
}

export { BRICK_WIDTH, BRICK_HEIGHT, BRICK_DEPTH };
