// Что у игрока в руках: снег (с перегрузом) и один мелкий предмет — лёд или камешек.

import {
  ITEM_SNOW,
  MAX_SNOW,
  PACK_MIN,
  estimateBalls,
  maxChargeFor,
  packCost,
} from './snowballKinds.js';

export class SnowInventory {
  constructor(options = {}) {
    /** Сколько снега влезает в руки: у защитника ведро, у остальных горсть. */
    this.max = options.maxSnow ?? MAX_SNOW;
    this.snow = 0;
    /** 'ice' | 'stone' | null */
    this.item = null;
    /** Слепленный снежок, ждёт броска: { kind, pack } | null */
    this.ball = null;
  }

  get hasBall() {
    return this.ball !== null;
  }

  /** Положить слепленный снежок в руку. */
  makeBall(kind, pack) {
    this.ball = { kind, pack };
    return this.ball;
  }

  /** Забрать снежок из руки (он уходит в полёт). */
  takeBall() {
    const ball = this.ball;
    this.ball = null;
    return ball;
  }


  /** 0..1 — насколько руки отягощены снегом. */
  get load() {
    return this.snow / Math.max(1, this.max);
  }

  get heavy() {
    return this.load > 0.66;
  }

  /** Сколько снежков ещё поместится слепить. */
  get balls() {
    return estimateBalls(this.snow);
  }

  /** Есть ли чем лепить снежок (с предметом или без). */
  canPack() {
    if (this.item) return this.snow >= ITEM_SNOW;
    return this.snow >= PACK_MIN;
  }

  kind() {
    return this.item || 'plain';
  }

  maxCharge() {
    return maxChargeFor(this.snow, this.kind());
  }

  cost(charge) {
    return packCost(charge, this.kind());
  }

  addSnow(amount) {
    const added = Math.max(0, Math.min(this.max - this.snow, amount));
    this.snow += added;
    return added;
  }

  get full() {
    return this.snow >= this.max - 0.001;
  }

  /** Сменить ёмкость (класс поменяли в меню): лишний снег высыпается. */
  setCapacity(maxSnow) {
    if (!maxSnow || maxSnow <= 0) return;
    this.max = maxSnow;
    if (this.snow > this.max) this.snow = this.max;
  }

  setItem(kind) {
    if (kind !== 'ice' && kind !== 'stone') return false;
    this.item = kind;
    return true;
  }

  /** Возвращает предмет (он уходит в снежок) и очищает руки. */
  takeItem() {
    const item = this.item;
    this.item = null;
    return item;
  }

  /** Списать снег на бросок. Возвращает фактически списанное. */
  spend(amount) {
    const spent = Math.min(this.snow, Math.max(0, amount));
    this.snow -= spent;
    return spent;
  }

  reset() {
    this.snow = 0;
    this.item = null;
    this.ball = null;
  }
}
