// Здоровье бойца: и игрок, и бот живут по одним правилам.
// Класс чистый (без Babylon), поэтому его легко проверять в тестах.

import { clamp } from '../core/mathutil.js';

export class Health {
  /**
   * @param {number} max сколько HP
   * @param {{regenDelay?: number, regenRate?: number}} options
   *   regenDelay — секунд без урона до восстановления, regenRate — HP/с.
   */
  constructor(max = 100, options = {}) {
    this.max = Math.max(1, max);
    this.hp = this.max;
    this.regenDelay = options.regenDelay ?? 0;
    this.regenRate = options.regenRate ?? 0;
    /** Секунд с последнего попадания. */
    this.sinceHit = Infinity;
    this.alive = true;
    /** Последнее полученное значение — для HUD и тестов. */
    this.lastDamage = 0;
    /** Затухающая вспышка попадания, 0..1. */
    this.hurtT = 0;
  }

  get fraction() {
    return clamp(this.hp / this.max, 0, 1);
  }

  get dead() {
    return !this.alive;
  }

  /** Сколько реально сняли (0, если уже мертвец или урон нулевой). */
  damage(amount) {
    const dmg = Math.round(Number.isFinite(amount) ? amount : 0);
    if (!this.alive || dmg <= 0) return 0;
    const applied = Math.min(this.hp, dmg);
    this.hp -= applied;
    this.sinceHit = 0;
    this.hurtT = 1;
    this.lastDamage = applied;
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
    }
    return applied;
  }

  update(dt) {
    if (this.hurtT > 0) this.hurtT = Math.max(0, this.hurtT - dt * 2.4);
    if (!this.alive) return;
    this.sinceHit += dt;
    if (this.regenRate > 0 && this.hp < this.max && this.sinceHit >= this.regenDelay) {
      this.hp = Math.min(this.max, this.hp + this.regenRate * dt);
    }
  }

  /** Полное здоровье (возрождение). */
  revive() {
    this.hp = this.max;
    this.alive = true;
    this.sinceHit = Infinity;
    this.hurtT = 0;
    this.lastDamage = 0;
  }

  reset() {
    this.revive();
  }
}
