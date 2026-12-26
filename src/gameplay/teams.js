// Команды матча: 9 своих снеговиков и 10 вражеских против игрока.
// Один файл на все правила состава, чтобы их было видно сразу.

import { randRange } from '../core/mathutil.js';

export const TEAM_ALLY = 'ally';
export const TEAM_ENEMY = 'enemy';

/** Сколько снеговиков в командах (игрок — десятый в своей). */
export const ALLY_BOTS = 9;
export const ENEMY_BOTS = 10;

/** Где появляются команды: свои кольцом вокруг игрока, враги — в поле перед ним. */
export const ALLY_SPAWN = { x: 0, z: 2, radius: 11 };
export const ENEMY_SPAWN = { x: 0, z: 44, radius: 14 };

export const TEAM_NAMES = {
  [TEAM_ALLY]: 'свои',
  [TEAM_ENEMY]: 'враги',
};

/** Цвета команд: шарф и маячок. */
export const TEAM_COLORS = {
  [TEAM_ALLY]: { scarf: '#2f6fb8', beacon: '#7fd4ff' },
  [TEAM_ENEMY]: { scarf: '#b8342f', beacon: '#ff9a4d' },
};

export const ALLY_NAMES = [
  'Снеговик-1',
  'Снеговик-2',
  'Снеговик-3',
  'Снеговик-4',
  'Снеговик-5',
  'Снеговик-6',
  'Снеговик-7',
  'Снеговик-8',
  'Снеговик-9',
];

export const ENEMY_NAMES = [
  'Враг-1',
  'Враг-2',
  'Враг-3',
  'Враг-4',
  'Враг-5',
  'Враг-6',
  'Враг-7',
  'Враг-8',
  'Враг-9',
  'Враг-10',
];

/**
 * Точки появления вразброс по кругу: и на старте, и при возрождении
 * снеговик встаёт на свою законную точку.
 */
export function teamSpawnPoints(rng, area, count, offset = 0) {
  const points = [];
  for (let i = 0; i < count; i++) {
    const angle = ((i + offset) / count) * Math.PI * 2 + rng() * 0.6;
    const radius = area.radius * (0.35 + rng() * 0.6);
    points.push({
      x: area.x + Math.cos(angle) * radius,
      z: area.z + Math.sin(angle) * radius,
    });
  }
  return points;
}

/** Набор точек для обеих команд — детерминированный, чтобы тесты были стабильны. */
export function matchSpawns(rng) {
  return {
    [TEAM_ALLY]: teamSpawnPoints(rng, ALLY_SPAWN, ALLY_BOTS, 0.4),
    [TEAM_ENEMY]: teamSpawnPoints(rng, ENEMY_SPAWN, ENEMY_BOTS, 1.1),
  };
}

export function spawnFor(team, index, rng = null) {
  const area = team === TEAM_ALLY ? ALLY_SPAWN : ENEMY_SPAWN;
  const count = team === TEAM_ALLY ? ALLY_BOTS : ENEMY_BOTS;
  const angle = ((index + 0.5) / count) * Math.PI * 2;
  const radius = area.radius * (rng ? randRange(rng, 0.35, 0.95) : 0.65);
  return {
    x: area.x + Math.cos(angle) * radius,
    z: area.z + Math.sin(angle) * radius,
  };
}
