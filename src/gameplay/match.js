// Сборка матча 10 на 10: девять своих снеговиков и десять вражеских.
// Одна фабрика для игры и для тестов — чтобы состав всегда совпадал.

import { mulberry32 } from '../core/mathutil.js';
import { SnowBot } from '../entities/snowBot.js';
import {
  ALLY_BOTS,
  ALLY_NAMES,
  ALLY_SPAWN,
  ENEMY_BOTS,
  ENEMY_NAMES,
  ENEMY_SPAWN,
  TEAM_ALLY,
  TEAM_ENEMY,
  teamSpawnPoints,
} from './teams.js';

/** Куда команда идёт, если врагов в поле зрения нет. */
export const TEAM_GOALS = {
  [TEAM_ALLY]: { x: 0, z: 30 },
  [TEAM_ENEMY]: { x: 0, z: 10 },
};

/**
 * @param {import('@babylonjs/core').Scene} scene
 * @param {{supplies: object, world: object, snowballs: object, fx: object, sfx: object,
 *   shadow?: object, seed?: number}} deps
 * @returns {SnowBot[]} сначала свои, потом враги
 */
export function createMatchBots(scene, deps = {}) {
  const rng = mulberry32(deps.seed ?? 20261226);
  const allyPoints = teamSpawnPoints(rng, ALLY_SPAWN, ALLY_BOTS, 0.4);
  const enemyPoints = teamSpawnPoints(rng, ENEMY_SPAWN, ENEMY_BOTS, 1.1);
  const bots = [];

  for (let i = 0; i < ALLY_BOTS; i++) {
    bots.push(new SnowBot(scene, {
      supplies: deps.supplies,
      world: deps.world,
      snowballs: deps.snowballs,
      fx: deps.fx,
      sfx: deps.sfx,
      shadow: deps.shadow,
      team: TEAM_ALLY,
      name: ALLY_NAMES[i % ALLY_NAMES.length],
      seed: 100 + i * 17,
      spawn: allyPoints[i],
      objective: TEAM_GOALS[TEAM_ALLY],
    }));
  }

  for (let i = 0; i < ENEMY_BOTS; i++) {
    bots.push(new SnowBot(scene, {
      supplies: deps.supplies,
      world: deps.world,
      snowballs: deps.snowballs,
      fx: deps.fx,
      sfx: deps.sfx,
      shadow: deps.shadow,
      team: TEAM_ENEMY,
      name: ENEMY_NAMES[i % ENEMY_NAMES.length],
      seed: 300 + i * 23,
      spawn: enemyPoints[i],
      objective: TEAM_GOALS[TEAM_ENEMY],
    }));
  }

  return bots;
}
