// Главное меню: по центру — свой боец, слева — скины и классы, снизу — старт матча.
// Скины меняют расцветку бойца, классы — кем играть. Выбор запоминается.

import { CLASS_DEFS, CLASS_IDS, classDef } from '../gameplay/classes.js';
import { SKINS, skinById } from '../gameplay/skins.js';

const CLASS_KEY = 'woinushka.class';
const SKIN_KEY = 'woinushka.skin';

function el(id) {
  return typeof document === 'undefined' ? null : document.getElementById(id);
}

function store() {
  try {
    return globalThis.localStorage || globalThis.window?.localStorage || null;
  } catch {
    return null;
  }
}

function readStore(key, fallback) {
  try {
    return store()?.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function writeStore(key, value) {
  try {
    store()?.setItem(key, value);
  } catch {
    /* приватный режим — переживём */
  }
}

export class Menu {
  /**
   * @param {{onStart?: Function, onChange?: Function}} opts
   *   onStart({classId, skinId}) — нажали «Начать матч».
   *   onChange({classId, skinId}) — сменили скин или класс: пересобрать превью.
   */
  constructor(opts = {}) {
    this.onStart = opts.onStart || (() => {});
    this.onChange = opts.onChange || (() => {});

    this.root = el('menu');
    this.skinsBtn = el('skinsBtn');
    this.classesBtn = el('classesBtn');
    this.skinsScreen = el('skinsScreen');
    this.classesScreen = el('classesScreen');
    this.skinList = el('skinList');
    this.classList = el('classList');
    this.skinNote = el('skinBtnNote');
    this.classNote = el('classBtnNote');
    this.classBadge = el('classBadge');
    this.startBtn = el('startBtn');
    this.helpBtn = el('helpBtn');
    this.helpBody = el('menuHelp');

    const storedClass = readStore(CLASS_KEY, 'damager');
    const storedSkin = readStore(SKIN_KEY, 'blue');
    this.classId = CLASS_IDS.includes(storedClass) ? storedClass : 'damager';
    this.skinId = skinById(storedSkin).id;

    this.skinButtons = new Map();
    this.classButtons = new Map();
    this._buildSkins();
    this._buildClasses();
    this._sync();

    // Один и тот же элемент не должен слушать два меню: только последнее.
    const bind = (node, handler) => {
      if (!node) return;
      if (node.__menuHandler) node.removeEventListener('click', node.__menuHandler);
      node.__menuHandler = handler;
      node.addEventListener('click', handler);
    };

    bind(this.skinsBtn, () => this.showScreen('skins'));
    bind(this.classesBtn, () => this.showScreen('classes'));
    bind(el('skinsBack'), () => this.hideScreens());
    bind(el('classesBack'), () => this.hideScreens());
    bind(this.startBtn, () => this.start());
    bind(this.helpBtn, () => {
      const open = this.helpBody?.classList.toggle('hidden') === false;
      if (this.helpBtn) this.helpBtn.textContent = open ? 'свернуть' : 'как играть';
    });
  }

  get selection() {
    return { classId: this.classId, skinId: this.skinId };
  }

  get def() {
    return classDef(this.classId);
  }

  /** Сменить класс из кода (тесты, горячие клавиши). */
  setClass(id) {
    if (!CLASS_IDS.includes(id) || id === this.classId) return this.def;
    this.classId = id;
    this._sync();
    writeStore(CLASS_KEY, id);
    this.onChange(this.selection);
    return this.def;
  }

  /** Сменить скин из кода. */
  setSkin(id) {
    const skin = skinById(id);
    if (skin.id === this.skinId) return skin;
    this.skinId = skin.id;
    this._sync();
    writeStore(SKIN_KEY, skin.id);
    this.onChange(this.selection);
    return skin;
  }

  /** Следующий скин по кругу — стрелками или из консоли. */
  nextSkin(step = 1) {
    const index = SKINS.findIndex((s) => s.id === this.skinId);
    const next = SKINS[(index + step + SKINS.length) % SKINS.length];
    return this.setSkin(next.id);
  }

  /** Открыть экран «Скины» или «Классы». */
  showScreen(name) {
    this.skinsScreen?.classList.toggle('hidden', name !== 'skins');
    this.classesScreen?.classList.toggle('hidden', name !== 'classes');
    this.screen = name;
    this.root?.classList.add('screen-open');
  }

  hideScreens() {
    this.skinsScreen?.classList.add('hidden');
    this.classesScreen?.classList.add('hidden');
    this.screen = null;
    this.root?.classList.remove('screen-open');
  }

  start() {
    this.hideScreens();
    this.onStart(this.selection);
  }

  show() {
    this.root?.classList.remove('hidden');
  }

  hide() {
    this.root?.classList.add('hidden');
    this.hideScreens();
  }

  // ------------------------------------------------------------------ вёрстка

  _buildSkins() {
    if (!this.skinList || typeof document === 'undefined') return;
    this.skinList.textContent = '';
    for (const skin of SKINS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'skin-card';
      card.dataset.skin = skin.id;
      card.setAttribute('aria-label', `скин ${skin.name}`);

      const swatch = document.createElement('span');
      swatch.className = 'skin-swatch';
      for (const hex of [skin.jacket, skin.hat, skin.accent, skin.mitt]) {
        const chip = document.createElement('i');
        chip.style.background = hex;
        swatch.appendChild(chip);
      }

      const text = document.createElement('span');
      const name = document.createElement('b');
      name.textContent = skin.name;
      const code = document.createElement('small');
      code.textContent = skin.id;
      text.append(name, code);

      card.append(swatch, text);
      card.addEventListener('click', () => this.setSkin(skin.id));
      this.skinList.appendChild(card);
      this.skinButtons.set(skin.id, card);
    }
  }

  _buildClasses() {
    if (!this.classList || typeof document === 'undefined') return;
    this.classList.textContent = '';
    for (const id of CLASS_IDS) {
      const def = CLASS_DEFS[id];
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'class-card';
      card.dataset.class = id;
      card.setAttribute('aria-label', `класс ${def.name}`);

      const head = document.createElement('header');
      const name = document.createElement('b');
      name.textContent = def.name;
      const tag = document.createElement('em');
      tag.textContent = def.tag;
      head.append(name, tag);

      const text = document.createElement('p');
      text.textContent = def.text;

      const perks = document.createElement('ul');
      for (const perk of def.perks) {
        const item = document.createElement('li');
        item.textContent = perk;
        perks.appendChild(item);
      }

      // Миниатюра: тот же боец, снятый маленькой камерой (придёт из main.js).
      const thumb = document.createElement('div');
      thumb.className = 'class-thumb';
      thumb.dataset.class = id;
      thumb.setAttribute('aria-hidden', 'true');

      const body = document.createElement('div');
      body.className = 'class-body';
      body.append(head, text, perks);

      card.append(thumb, body);
      card.addEventListener('click', () => this.setClass(id));
      this.classList.appendChild(card);
      this.classButtons.set(id, card);
    }
  }

  /**
   * Поставить миниатюры классов: { id: 'data:image/png;base64,...' }.
   * Без картинок карточки остаются текстовыми — вёрстка та же.
   */
  setThumbnails(map) {
    if (!map) return;
    this.thumbnails = { ...(this.thumbnails || {}), ...map };
    for (const [id, url] of Object.entries(this.thumbnails)) {
      const card = this.classButtons.get(id);
      const thumb = card?.querySelector('.class-thumb');
      if (!thumb || !url) continue;
      thumb.style.backgroundImage = `url(${url})`;
      thumb.classList.add('has-art');
      card.classList.add('has-thumb');
    }
  }

  /** Подписи кнопок, описание класса и подсветка выбранного. */
  _sync() {
    const def = this.def;
    const skin = skinById(this.skinId);
    if (this.skinNote) this.skinNote.textContent = skin.name;
    if (this.classNote) this.classNote.textContent = def.name;
    if (this.classBadge) {
      this.classBadge.innerHTML = '';
      const head = document.createElement('b');
      head.textContent = `${def.name} · ${def.tag}`;
      const text = document.createElement('span');
      text.textContent = ` ${def.short}`;
      this.classBadge.append(head, text);
    }
    for (const [id, card] of this.skinButtons) card.classList.toggle('on', id === skin.id);
    for (const [id, card] of this.classButtons) card.classList.toggle('on', id === def.id);
    if (this.helpBtn && this.helpBody) {
      this.helpBtn.textContent = this.helpBody.classList.contains('hidden') ? 'как играть' : 'свернуть';
    }
  }
}
