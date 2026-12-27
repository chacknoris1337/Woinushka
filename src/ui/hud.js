import { SNOW_KINDS } from '../gameplay/snowballKinds.js';

const TOOL_HINT = {
  water: 'водяной пистолет',
  bucket: 'большой ком',
  bricks: 'кирпич',
  shield: 'щит-ледянка',
};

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
/** Подпись направления на снеговика по углу вправо от взгляда. */
function directionLabel(bearing) {
  const a = Math.abs(bearing);
  const right = bearing > 0;
  if (a < 0.3) return '↑ прямо';
  if (a < 1.15) return right ? '↗ справа' : '↖ слева';
  if (a < 2.15) return right ? '→ справа' : '← слева';
  return right ? '↘ сзади справа' : '↙ сзади слева';
}

export class Hud {
  constructor() {
    this.root = el('hud');
    this.crosshair = el('crosshair');
    this.hitmark = el('hitmark');
    this.chargeLabel = el('chargeLabel');
    this.popups = el('popups');

    this.snowFill = el('snowFill');
    this.snowValue = el('snowValue');
    this.snowMax = el('snowMax');
    this.classTag = el('classTag');
    this.toolHint = el('toolHint');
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
    this.tallyKills = el('tallyKills');

    this.teamsEl = el('teams');
    this.allyAlive = el('allyAlive');
    this.allyTotal = el('allyTotal');
    this.allyScore = el('allyScore');
    this.enemyAlive = el('enemyAlive');
    this.enemyTotal = el('enemyTotal');
    this.enemyScore = el('enemyScore');

    this.hpPanel = el('hpPanel');
    this.hpFill = el('hpFill');
    this.hpValue = el('hpValue');
    this.hpMax = el('hpMax');
    this.hpState = el('hpState');
    this.hurtEl = el('hurt');
    this.blindEl = el('blind');
    this.targetEl = el('target');
    this.targetName = el('targetName');
    this.targetFill = el('targetFill');
    this.targetHp = el('targetHp');
    this.targetDist = el('targetDist');
    this.targetDir = el('targetDir');
    this.targetNote = el('targetNote');

    this.promptEl = el('prompt');
    this.toastEl = el('toast');
    this.lockHint = el('lockHint');

    this._toastTimer = 0;
    this._lastSnow = -1;
    this._lastBalls = -1;
    this._lastCharge = -1;
    this._lastPrompt = null;
    this._lastItem = 'undefined';
    this._lastHp = -1;
    this._lastTargetHp = -1;
    this._lastTargetNote = '';
    this._lastTargetDir = '';
    this._blindTimer = 0;
  }

  show() {
    this.root?.classList.remove('hidden');
  }

  hide() {
    this.root?.classList.add('hidden');
  }

  /** Класс и скин игрока: ёмкость снега, подпись класса, подсказка про R. */
  setClass(def, skin) {
    if (!def) return;
    if (this.snowMax) this.snowMax.textContent = String(def.maxSnow);
    if (this.classTag) this.classTag.textContent = def.name.toLowerCase();
    if (this.toolHint) {
      this.toolHint.textContent = TOOL_HINT[def.tool] || 'инструмента нет';
    }
    if (skin && this.snowFill) this.snowFill.style.background = `linear-gradient(90deg, ${skin.accent}, #f4fcff)`;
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
    if (this.tallyKills) this.tallyKills.textContent = stats.kills ?? 0;
  }

  /** Табло матча: сколько своих и врагов на ногах и счёт по сбитым. */
  setTeams(state) {
    if (!this.teamsEl || !state) return;
    const ally = state.ally || { alive: 0, total: 0, score: 0 };
    const enemy = state.enemy || { alive: 0, total: 0, score: 0 };
    const put = (node, value) => {
      if (node && node.textContent !== String(value)) node.textContent = String(value);
    };
    put(this.allyAlive, ally.alive);
    put(this.allyTotal, ally.total);
    put(this.allyScore, ally.score);
    put(this.enemyAlive, enemy.alive);
    put(this.enemyTotal, enemy.total);
    put(this.enemyScore, enemy.score);
    this.teamsEl.classList.toggle('ally-empty', ally.alive <= 0);
    this.teamsEl.classList.toggle('enemy-empty', enemy.alive <= 0);
  }

  /** Здоровье игрока: полоска + подпись состояния. */
  setHealth(health) {
    if (!health) return;
    if (this.hpMax && health.max !== this._lastHpMax) {
      this._lastHpMax = health.max;
      this.hpMax.textContent = String(Math.round(health.max));
    }
    const hp = Math.max(0, Math.round(health.hp));
    if (hp !== this._lastHp) {
      this._lastHp = hp;
      if (this.hpFill) this.hpFill.style.width = `${(hp / health.max) * 100}%`;
      if (this.hpValue) this.hpValue.textContent = hp;
    }
    const fraction = hp / health.max;
    const state = fraction <= 0 ? 'сбит' : fraction < 0.3 ? 'держится на честном слове' : fraction < 0.6 ? 'потрёпан' : 'в порядке';
    if (this.hpState && this.hpState.textContent !== state) this.hpState.textContent = state;
    this.hpPanel?.classList.toggle('critical', fraction <= 0.3 && fraction > 0);
    this.hpPanel?.classList.toggle('downed', fraction <= 0);
  }

  /** Бот в прицеле: имя, здоровье, дистанция и чем занят. */
  setTarget(status) {
    if (!this.targetEl) return;
    if (!status) {
      this.targetEl.classList.add('hidden');
      this._lastTargetDir = '';
      return;
    }
    this.targetEl.classList.remove('hidden');

    const hp = status.alive ? Math.round(status.hp) : 0;
    if (this.targetFill) {
      this.targetFill.style.width = `${Math.round((status.alive ? status.fraction : 0) * 100)}%`;
    }
    if (this.targetName && this.targetName.textContent !== status.name) {
      this.targetName.textContent = status.name;
    }
    if (hp !== this._lastTargetHp) {
      this._lastTargetHp = hp;
      if (this.targetHp) this.targetHp.textContent = hp;
    }
    if (this.targetDist) {
      const d = Number.isFinite(status.distance) ? Math.round(status.distance) : 0;
      const text = `${d} м`;
      if (this.targetDist.textContent !== text) this.targetDist.textContent = text;
    }
    const note = status.alive ? status.activity : `возродится через ${Math.max(0, status.respawnT).toFixed(1)} с`;
    if (this.targetNote && this._lastTargetNote !== note) {
      this._lastTargetNote = note;
      this.targetNote.textContent = note;
    }
    this.targetEl.classList.toggle('down', !status.alive);

    // Куда смотреть: стрелка на снеговика, даже если он за спиной.
    if (this.targetDir && Number.isFinite(status.bearing)) {
      const tip = directionLabel(status.bearing);
      if (tip !== this._lastTargetDir) {
        this._lastTargetDir = tip;
        this.targetDir.textContent = tip;
      }
    }
    this.targetEl.classList.toggle('behind', status.inView === false);
  }

  /** Игрок получил урон: красная вспышка по краям. */
  hurt(amount = 0) {
    if (!this.hurtEl) return;
    this.hurtEl.style.setProperty('--hurt', String(Math.min(1, 0.35 + amount / 60)));
    this.hurtEl.classList.remove('show');
    void this.hurtEl.offsetWidth;
    this.hurtEl.classList.add('show');
  }

  /** Снег в лицо: белая пелена на пару секунд. */
  blind(seconds = 1.5) {
    this._blindTimer = Math.max(this._blindTimer, seconds);
    this.blindEl?.classList.add('show');
  }

  /** Игрок сбит — приглушаем интерфейс. */
  setDowned(downed) {
    this.root?.classList.toggle('downed', Boolean(downed));
  }

  hit(loud = false) {
    if (!this.hitmark) return;
    this.hitmark.classList.remove('show');
    this.hitmark.classList.toggle('loud', Boolean(loud));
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
    if (this._blindTimer > 0) {
      this._blindTimer -= dt;
      if (this._blindTimer <= 0) this.blindEl?.classList.remove('show');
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
    set('pauseKills', stats.kills ?? 0);
  }

  /** Название снежка, который сейчас в руках — для отладки и тестов. */
  describeKind(kind) {
    return (SNOW_KINDS[kind] || SNOW_KINDS.plain).name;
  }
}
