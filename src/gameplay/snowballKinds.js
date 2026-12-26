// Snowball crafting rules. Pure data + math so it can be tested in Node.

import { clamp } from '../core/mathutil.js';

/** Сколько снега помещается в руки. */
export const MAX_SNOW = 100;
/** Как быстро руки нагребают снег (единиц в секунду). */
export const SCOOP_RATE = 24;
/** Секунд до полностью улепленного снежка. */
export const PACK_TIME = 1.05;
/** Секунд до полного замаха перед броском. */
export const WINDUP_TIME = 0.9;
/** Снега на самый маленький снежок. */
export const PACK_MIN = 14;
/** Снега на плотный, тяжёлый снежок. */
export const PACK_MAX = 38;
/** Снега, чтобы облепить найденный лёд или камешек. */
export const ITEM_SNOW = 10;

/**
 * Каждый снаряд: [min, max] интерполируется по фазе.
 * radius и damage — по плотности слепленного кома (pack), speed — по замаху
 * (windup): чем дольше держишь бросок, тем быстрее летит.
 */
export const SNOW_KINDS = {
  plain: {
    id: 'plain',
    name: 'Снежок',
    short: 'снежок',
    color: '#f6fbff',
    glow: '#cfe9ff',
    radius: [0.1, 0.19],
    speed: [20, 52],
    gravity: 22,
    damage: [5, 16],
    blind: 2.6,
    burst: 16,
    trail: 0.17,
  },
  ice: {
    id: 'ice',
    name: 'Ледяной снежок',
    short: 'ледяной',
    color: '#bfe6ff',
    glow: '#7fd4ff',
    radius: [0.115, 0.21],
    speed: [24, 50],
    gravity: 19,
    damage: [24, 58],
    blind: 1.2,
    burst: 20,
    trail: 0.19,
  },
  stone: {
    id: 'stone',
    name: 'Камешек в снегу',
    short: 'каменный',
    color: '#8b929a',
    glow: '#b9c4cf',
    radius: [0.09, 0.155],
    speed: [30, 58],
    gravity: 14,
    damage: [16, 38],
    blind: 0.35,
    burst: 24,
    trail: 0.13,
  },
  loose: {
    id: 'loose',
    name: 'Горсть снега',
    short: 'горсть',
    color: '#f2f8ff',
    glow: '#d8ecff',
    radius: [0.08, 0.12],
    speed: [15, 18],
    gravity: 17,
    damage: [0, 0],
    blind: 2.4,
    burst: 12,
    trail: 0.12,
  },
};

export const CRAFTABLE = ['plain', 'ice', 'stone'];

/** Лёд и камешек превращают следующий снежок в усиленный. */
export function kindForItem(item) {
  return item === 'ice' || item === 'stone' ? item : 'plain';
}

export function clamp01(v) {
  return clamp(Number.isFinite(v) ? v : 0, 0, 1);
}

/** Сколько снега уйдёт на снежок такой плотности. */
export function packCost(charge, itemKind = 'plain') {
  const c = clamp01(charge);
  if (itemKind === 'ice' || itemKind === 'stone') return ITEM_SNOW + Math.round(6 * c);
  return Math.round(PACK_MIN + (PACK_MAX - PACK_MIN) * c);
}

/** Максимальный заряд, который позволяет набранный снег. */
export function maxChargeFor(snow, itemKind = 'plain') {
  if (itemKind === 'ice' || itemKind === 'stone') {
    return clamp01((snow - ITEM_SNOW) / 6);
  }
  return clamp01((snow - PACK_MIN) / (PACK_MAX - PACK_MIN));
}

/** Сколько снежков ещё можно слепить из набранного снега. */
export function estimateBalls(snow) {
  let left = snow;
  let count = 0;
  while (left >= PACK_MIN && count < 12) {
    left -= PACK_MIN;
    count++;
  }
  return count;
}

export function kindRadius(kind, charge) {
  const def = SNOW_KINDS[kind] || SNOW_KINDS.plain;
  return def.radius[0] + (def.radius[1] - def.radius[0]) * clamp01(charge);
}

/** Скорость снаряда по замаху (0 — еле-еле, 1 — во всю руку). */
export function kindSpeed(kind, windup) {
  const def = SNOW_KINDS[kind] || SNOW_KINDS.plain;
  return def.speed[0] + (def.speed[1] - def.speed[0]) * clamp01(windup);
}

export function kindDamage(kind, charge) {
  const def = SNOW_KINDS[kind] || SNOW_KINDS.plain;
  return Math.round(def.damage[0] + (def.damage[1] - def.damage[0]) * clamp01(charge));
}

/** Подпись для прицела: «плотный ледяной · 74% · 24 урона». */
export function packLabel(charge, itemKind = 'plain') {
  const c = clamp01(charge);
  const size = c < 0.34 ? 'маленький' : c < 0.7 ? 'плотный' : 'снежный ком';
  const kind = SNOW_KINDS[itemKind] || SNOW_KINDS.plain;
  const damage = kindDamage(itemKind, c);
  const damageText = damage > 0 ? ` · ${damage} урона` : ' · не бьёт';
  return `${size} ${kind.short} · ${Math.round(c * 100)}%${damageText}`;
}
