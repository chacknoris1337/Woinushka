// Классы бойцов: один список на игрока, ботов и меню.
// Каждый класс — набор чисел (ноша, скорость лепки, урон) и инструмент (tool).

export const CLASS_IDS = ['damager', 'support', 'defender', 'builder', 'knight'];

/** Что класс умеет сверх общих правил. */
export const TOOL = {
  water: 'water',
  bucket: 'bucket',
  bricks: 'bricks',
  shield: 'shield',
};

export const CLASS_DEFS = {
  damager: {
    id: 'damager',
    name: 'Дамагер',
    tag: 'урон',
    color: '#e0653c',
    short: 'Бьёт больнее всех и умеет всё.',
    text: 'Стартовый универсал: урон +15%, в ход идут лёд, камень, горсть и пинок.',
    perks: ['урон +15%', 'лёд, камень, горсть и пинок', 'ноша как у всех — 100'],
    maxSnow: 100,
    damageMult: 1.15,
    packMult: 1,
    canThrow: true,
    tool: null,
  },
  support: {
    id: 'support',
    name: 'Саппорт',
    tag: 'поддержка',
    color: '#3aa8c8',
    short: 'Кучи снежков своим и лёд на кирпичи.',
    text: 'Снежков не бросает: лепит в кучу, которую разбирают свои, и морозит кирпичи.',
    perks: [
      'не бросает снежки, лепит ×1.7 быстрее',
      'куча: свои берут по E',
      'R — водяной пистолет морозит кирпичи',
    ],
    maxSnow: 100,
    damageMult: 0.7,
    packMult: 1.7,
    canThrow: false,
    tool: TOOL.water,
  },
  defender: {
    id: 'defender',
    name: 'Защитник',
    tag: 'урон · танк',
    color: '#c9a227',
    short: 'Ведро на 180 снега и большой ком.',
    text: 'Второй дамагер: носит вдвое больше снега и лепит большой ком на 55 урона.',
    perks: ['ноша 180 вместо 100', 'R — большой ком: 55 урона', 'перезарядка кома 3 секунды'],
    maxSnow: 180,
    damageMult: 0.95,
    packMult: 0.85,
    canThrow: true,
    tool: TOOL.bucket,
    bigBall: { damage: 55, cooldown: 3, radius: 0.5, speed: 26, charge: 0.35, flight: 3 },
  },
  builder: {
    id: 'builder',
    name: 'Строитель',
    tag: 'поддержка',
    color: '#7a8b52',
    short: 'Кирпичи из снега, из них — стена.',
    text: 'Ставит снежные кирпичи перед собой: ряд кирпичей становится стеной.',
    perks: [
      'R — кирпич из 20 снега',
      'кирпич держит 2 снежка, ледяной — 4',
      'V — разбить кирпич вплотную',
    ],
    maxSnow: 100,
    damageMult: 0.85,
    packMult: 1,
    canThrow: true,
    tool: TOOL.bricks,
    brick: { cost: 20, hp: 2, frozenHp: 4, range: 2.1, cooldown: 0.55, radius: 0.85 },
  },
  knight: {
    id: 'knight',
    name: 'Рыцарь',
    tag: 'атака',
    color: '#8a8f9a',
    short: 'Ледянка-щит и отражение снежков.',
    text: 'Зажми R — ледянка закрывает от снежков, а точный тайминг отправляет их обратно.',
    perks: [
      'зажми R — щит из ледянки',
      'точный тайминг — снежок летит обратно',
      'со щитом ход медленнее',
    ],
    maxSnow: 100,
    damageMult: 1,
    packMult: 1,
    canThrow: true,
    tool: TOOL.shield,
    shield: { slow: 0.55, arc: 0.45, reflectWindow: 0.32 },
  },
};

export function isClassId(id) {
  return CLASS_IDS.includes(id);
}

export function classDef(id) {
  return CLASS_DEFS[id] || CLASS_DEFS.damager;
}
