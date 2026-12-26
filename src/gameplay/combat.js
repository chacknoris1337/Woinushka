// Общие правила боя: здоровье, пинок, возрождение.
// Один набор констант для игрока и для бота — чтобы обе стороны играли
// по одним и тем же законам.

/** Дальность пинка ногой. */
export const KICK_RANGE = 2.4;
/** Пауза между пинками. */
export const KICK_COOLDOWN = 0.45;
/** Урон пинка по глыбе (глыба — 3 HP, значит три пинка). */
export const KICK_DAMAGE = 1;
/** Насколько глыба должна быть перед бьющим (косинус угла). */
export const KICK_ARC = 0.35;

/** Здоровье игрока и бота. */
export const PLAYER_MAX_HP = 100;
export const BOT_MAX_HP = 100;

/** Игрок восстанавливается, если по нему не попадали. */
export const PLAYER_REGEN_DELAY = 5.5;
export const PLAYER_REGEN_RATE = 16;
/** Сколько игрок лежит, прежде чем встать на старте. */
export const PLAYER_DOWN_TIME = 2.2;
/** Сколько бот рассыпается до возрождения. */
export const BOT_RESPAWN = 4;

/** Снежок без урона (горсть) всё равно ослепляет. */
export const BLIND_TIME = 1.5;
