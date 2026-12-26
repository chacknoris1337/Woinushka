import { SNOW_KINDS } from '../gameplay/snowballKinds.js';

const ITEM_UI = {
  ice: { name: 'Осколок льда', hint: 'ЛКМ — облепить снежок' },
  stone: { name: 'Камешек', hint: 'ЛКМ — облепить снегом' },
};

function el(id) {
  return typeof document === 'undefined' ? null : document.getElementById(id);
}

/**
 * HUD: снег в руках (с перегрузом), предмет в руке, прицел с зарядом,
 * подсказки и попадания. Никакого выбора типов снежков — он не нужен.
 */
export class Hud {
  constructor() {
    this.root = el('hud');
    this.crosshair = el('crosshair');
    this.hitmark = el('hitmark');
    this.chargeLabel = el('chargeLabel');
    this.popups = el('popups');

    this.snowFill = el('snowFill');
    this.snowValue = el('snowValue');
    this.ballCount = el('ballCount');
    this.loadMark = el('loadMark');
    this.snowHint = el('snowHint');
    this.handsPanel = this.snowFill ? this.snowFill.closest('.panel') : null;

    this.itemSlot = el('itemSlot');
    this.itemIcon = el('itemIcon');
    this.itemName = el('itemName');
    this.itemHint = el('itemHint');

    this.tallyIce = el('tallyIce');
    this.tallyStone = el('tallyStone');
    this.tallyLoose = el('tallyLoose');

    this.promptEl = el('prompt');
    this.toastEl = el('toast');
    this.lockHint = el('lockHint');

    this._toastTimer = 0;
    this._lastSnow = -1;
    this._lastBalls = -1;
    this._lastCharge = -1;
    this._lastPrompt = null;
    this._lastItem = 'undefined';
  }

  show() {
    this.root?.classList.remove('hidden');
  }

  hide() {
    this.root?.classList.add('hidden');
  }

  setSnow(snow, balls, scooping, nearMound, hasBall = false) {
    const rounded = Math.round(snow);
    if (this.snowFill && rounded !== this._lastSnow) {
      this.snowFill.style.width = `${Math.max(0, Math.min(100, snow))}%`;
      if (this.snowValue) this.snowValue.textContent = rounded;
      this.handsPanel?.classList.toggle('low', snow < 14);
      this._lastSnow = rounded;
    }

    if (this.ballCount && balls !== this._lastBalls) {
      this.ballCount.textContent = `снежков: ${balls}`;
      this._lastBalls = balls;
    }

    if (this.loadMark) {
      const load = snow / 100;
      const heavy = load > 0.66;
      const text =
        load < 0.02 ? 'руки пусты' : heavy ? 'тяжело идти' : load > 0.34 ? 'ноша ощутимая' : 'ноша лёгкая';
      if (this.loadMark.textContent !== text) {
        this.loadMark.textContent = text;
        this.loadMark.classList.toggle('heavy', heavy);
      }
    }

    if (this.snowHint) {
      let hint;
      if (hasBall) {
        hint = 'Снежок в руке — зажми ЛКМ, отпусти и он полетит';
      } else if (scooping) {
        hint = nearMound ? 'Нагребаю из сугроба — быстрее!' : 'Нагребаю снег…';
      } else if (snow < 14) {
        hint = 'Снега нет — зажми F и нагреби';
      } else if (snow > 97) {
        hint = 'Полные руки снега — носить тяжело';
      } else {
        hint = 'ЛКМ — лепить снежок · Q — горсть в лицо';
      }
      if (this.snowHint.textContent !== hint) this.snowHint.textContent = hint;
      this.snowHint.classList.toggle('active', scooping);
    }
  }

  /**
   * @param {number} charge 0..1
   * @param {boolean} packing идёт набор
   * @param {string} label подпись под прицелом
   * @param {'pack'|'windup'} mode цвет кольца: лепка или замах
   */
  setCharge(charge, packing, label, mode = 'pack') {
    if (this.crosshair) {
      this.crosshair.classList.toggle('charging', packing);
      this.crosshair.classList.toggle('windup', packing && mode === 'windup');
    }
    if (!packing) {
      if (this._lastCharge !== -1) {
        this.crosshair?.style.setProperty('--p', '0%');
        this._lastCharge = -1;
        if (this.chargeLabel) this.chargeLabel.textContent = '';
      }
      return;
    }
    const pct = Math.round(charge * 100);
    if (pct !== this._lastCharge) {
      this.crosshair?.style.setProperty('--p', `${pct}%`);
      this._lastCharge = pct;
      if (this.chargeLabel) this.chargeLabel.textContent = label || `${pct}%`;
    }
  }

  setItem(kind) {
    if (kind === this._lastItem) return;
    this._lastItem = kind;
    const has = kind === 'ice' || kind === 'stone';
    this.itemSlot?.classList.toggle('has-item', has);
    this.itemIcon?.classList.remove('ice', 'stone');
    if (has) this.itemIcon?.classList.add(kind);

    const ui = ITEM_UI[kind];
    if (this.itemName) this.itemName.textContent = ui ? ui.name : 'Руки пусты';
    if (this.itemHint) this.itemHint.textContent = ui ? ui.hint : 'Найди глыбу льда или камешек';
  }

  setPrompt(text) {
    if (!this.promptEl) return;
    if (text === this._lastPrompt) return;
    this._lastPrompt = text;
    if (text) {
      this.promptEl.textContent = text;
      this.promptEl.classList.remove('hidden');
    } else {
      this.promptEl.classList.add('hidden');
    }
  }

  setTally(stats) {
    if (this.tallyIce) this.tallyIce.textContent = stats.iceTaken ?? 0;
    if (this.tallyStone) this.tallyStone.textContent = stats.stoneTaken ?? 0;
    if (this.tallyLoose) this.tallyLoose.textContent = stats.loose ?? 0;
  }

  hit() {
    if (!this.hitmark) return;
    this.hitmark.classList.remove('show');
    void this.hitmark.offsetWidth;
    this.hitmark.classList.add('show');
  }

  popup(text, tone = '') {
    if (!this.popups) return;
    const popup = document.createElement('div');
    popup.className = `popup ${tone}`.trim();
    popup.textContent = text;
    popup.style.marginLeft = `${(Math.random() - 0.5) * 90}px`;
    popup.style.marginTop = `${-30 - Math.random() * 30}px`;
    this.popups.appendChild(popup);
    setTimeout(() => popup.remove(), 1000);
  }

  toast(text, duration = 1700) {
    if (!this.toastEl) return;
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    this._toastTimer = duration / 1000;
  }

  update(dt) {
    if (this._toastTimer > 0) {
      this._toastTimer -= dt;
      if (this._toastTimer <= 0) this.toastEl?.classList.remove('show');
    }
  }

  showLockHint(show) {
    this.lockHint?.classList.toggle('hidden', !show);
  }

  setPauseStats(stats) {
    const set = (id, value) => {
      const node = el(id);
      if (node) node.textContent = value;
    };
    set('pauseIce', stats.iceBroken ?? 0);
    set('pauseStone', stats.stoneTaken ?? 0);
    set('pauseThrows', stats.throws ?? 0);
  }

  /** Название снежка, который сейчас в руках — для отладки и тестов. */
  describeKind(kind) {
    return (SNOW_KINDS[kind] || SNOW_KINDS.plain).name;
  }
}
