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
  constructor() {
    this.snow = 0;
    /** 'ice' | 'stone' | null */
    this.item = null;
  }

  /** 0..1 — насколько руки отягощены снегом. */
  get load() {
    return this.snow / MAX_SNOW;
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
    const added = Math.max(0, Math.min(MAX_SNOW - this.snow, amount));
    this.snow += added;
    return added;
  }

  get full() {
    return this.snow >= MAX_SNOW - 0.001;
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
  }
}
