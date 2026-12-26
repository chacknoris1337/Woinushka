import { SNOWBALL_TYPES } from '../gameplay/snowballTypes.js';

const SIZE_NAMES = [
  { limit: 0.34, name: 'Малыш' },
  { limit: 0.68, name: 'Средний' },
  { limit: 1.01, name: 'Снежный ком' },
];

function sizeName(charge) {
  for (const size of SIZE_NAMES) {
    if (charge < size.limit) return size.name;
  }
  return SIZE_NAMES[SIZE_NAMES.length - 1].name;
}

export class Hud {
  constructor() {
    this.root = document.getElementById('hud');
    this.crosshair = document.getElementById('crosshair');
    this.hitmark = document.getElementById('hitmark');
    this.chargeLabel = document.getElementById('chargeLabel');
    this.popups = document.getElementById('popups');
    this.snowFill = document.getElementById('snowFill');
    this.snowValue = document.getElementById('snowValue');
    this.snowHint = document.getElementById('snowHint');
    this.supplyPanel = this.snowFill.closest('.supply-panel');
    this.statScore = document.getElementById('statScore');
    this.statHits = document.getElementById('statHits');
    this.statKills = document.getElementById('statKills');
    this.toastEl = document.getElementById('toast');
    this.lockHint = document.getElementById('lockHint');
    this.chipsEl = document.getElementById('typeChips');

    this._toastTimer = 0;
    this._lastSnow = -1;
    this._lastCharge = -1;
    this._lastType = -1;
    this._stats = { score: -1, hits: -1, kills: -1 };

    this.buildChips();
  }

  buildChips() {
    this.chipsEl.innerHTML = '';
    this.chipEls = SNOWBALL_TYPES.map((type, index) => {
      const chip = document.createElement('div');
      chip.className = 'chip';
      chip.innerHTML = `
        <span class="chip-ball" style="background:${type.color}; box-shadow: inset -2px -2px 4px rgba(30,60,90,.45), 0 0 12px ${type.chip}88;"></span>
        <span class="chip-name">${type.name}</span>
        <span class="chip-desc">${type.desc}</span>
      `;
      this.chipsEl.appendChild(chip);
      return chip;
    });
  }

  show() {
    this.root.classList.remove('hidden');
  }

  hide() {
    this.root.classList.add('hidden');
  }

  setStats(score, hits, kills) {
    if (this._stats.score !== score) {
      this.statScore.textContent = score;
      this._stats.score = score;
    }
    if (this._stats.hits !== hits) {
      this.statHits.textContent = hits;
      this._stats.hits = hits;
    }
    if (this._stats.kills !== kills) {
      this.statKills.textContent = kills;
      this._stats.kills = kills;
    }
  }

  setSnow(value, scooping, nearMound) {
    const rounded = Math.round(value);
    if (rounded !== this._lastSnow) {
      this.snowFill.style.width = `${Math.max(0, Math.min(100, value))}%`;
      this.snowValue.textContent = rounded;
      this.supplyPanel.classList.toggle('low', value < 24);
      this._lastSnow = rounded;
    }

    let hint;
    let active = false;
    if (scooping) {
      hint = nearMound ? 'Набираю снег из кучи — быстрее!' : 'Набираю снег…';
      active = true;
    } else if (value < 12) {
      hint = 'Снега нет — зажми F и нагреби';
    } else if (value > 97) {
      hint = 'Снега полные руки';
    } else {
      hint = 'Зажми F — набрать снега';
    }
    if (this.snowHint.textContent !== hint) this.snowHint.textContent = hint;
    this.snowHint.classList.toggle('active', active);
  }

  setType(index) {
    if (index === this._lastType) return;
    this._lastType = index;
    this.chipEls.forEach((chip, i) => chip.classList.toggle('active', i === index));
  }

  setAiming(aiming) {
    this.crosshair.classList.toggle('aiming', aiming);
  }

  setCharge(charge, charging, typeIndex) {
    this.crosshair.classList.toggle('charging', charging);
    if (!charging) {
      if (this._lastCharge !== -1) {
        this.crosshair.style.setProperty('--p', '0%');
        this._lastCharge = -1;
        this.chargeLabel.textContent = '';
      }
      return;
    }
    const pct = Math.round(charge * 100);
    if (pct !== this._lastCharge) {
      this.crosshair.style.setProperty('--p', `${pct}%`);
      this._lastCharge = pct;
      this.chargeLabel.textContent = `${sizeName(charge)} · ${SNOWBALL_TYPES[typeIndex].name} · ${pct}%`;
    }
  }

  hit(points, { killed = false, headshot = false } = {}) {
    this.hitmark.classList.remove('show');
    void this.hitmark.offsetWidth;
    this.hitmark.classList.add('show');

    const popup = document.createElement('div');
    popup.className = `popup${killed ? ' kill' : ''}`;
    let text = `+${points}`;
    if (killed) text = `✹ +${points}`;
    else if (headshot) text = `В голову! +${points}`;
    popup.textContent = text;
    popup.style.marginLeft = `${(Math.random() - 0.5) * 90}px`;
    popup.style.marginTop = `${-30 - Math.random() * 30}px`;
    this.popups.appendChild(popup);
    setTimeout(() => popup.remove(), 1000);
  }

  toast(text, duration = 1700) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    this._toastTimer = duration / 1000;
  }

  update(dt) {
    if (this._toastTimer > 0) {
      this._toastTimer -= dt;
      if (this._toastTimer <= 0) this.toastEl.classList.remove('show');
    }
  }

  showLockHint(show) {
    this.lockHint.classList.toggle('hidden', !show);
  }

  setPauseStats(score, hits, kills) {
    document.getElementById('pauseScore').textContent = score;
    document.getElementById('pauseHits').textContent = hits;
    document.getElementById('pauseKills').textContent = kills;
  }
}
