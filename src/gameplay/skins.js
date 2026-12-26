// Скины: расцветка своего бойца. Куртка, шапка, шарф и рукавицы.

export const SKINS = [
  {
    id: 'blue',
    name: 'Синий лёд',
    jacket: '#2f6fb8',
    hat: '#1f2b3d',
    accent: '#7fd4ff',
    mitt: '#25636d',
  },
  {
    id: 'crimson',
    name: 'Красный перец',
    jacket: '#b8342f',
    hat: '#3a1a1a',
    accent: '#ff9a4d',
    mitt: '#7a2b25',
  },
  {
    id: 'pine',
    name: 'Хвойный',
    jacket: '#2f6b46',
    hat: '#1c2f22',
    accent: '#9be08a',
    mitt: '#25503a',
  },
  {
    id: 'mustard',
    name: 'Горчица',
    jacket: '#b8892f',
    hat: '#3a2c14',
    accent: '#ffe08a',
    mitt: '#7a5a1f',
  },
  {
    id: 'violet',
    name: 'Фиалка',
    jacket: '#6a4b9c',
    hat: '#2a1d3d',
    accent: '#c8a6ff',
    mitt: '#4b3570',
  },
  {
    id: 'snow',
    name: 'Снежный',
    jacket: '#dbe6f2',
    hat: '#8fa3bb',
    accent: '#f6fbff',
    mitt: '#9fb3c8',
  },
];

export const SKIN_IDS = SKINS.map((skin) => skin.id);

export function skinById(id) {
  return SKINS.find((skin) => skin.id === id) || SKINS[0];
}

export function skinIndex(id) {
  const index = SKIN_IDS.indexOf(id);
  return index < 0 ? 0 : index;
}
