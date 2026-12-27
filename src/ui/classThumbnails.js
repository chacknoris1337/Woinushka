// Миниатюры классов: те же самые бойцы, снятые маленькой камерой в отдельной сцене.
// Рисуем один раз при старте и отдаём меню готовые PNG (data-url).

import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  Scene,
  Vector3,
} from '@babylonjs/core';
import { SnowBot } from '../entities/snowBot.js';
import { CLASS_IDS } from '../gameplay/classes.js';
import { SKINS } from '../gameplay/skins.js';

/**
 * @param {{width?: number, height?: number, skinId?: string}} opts
 * @returns {Record<string, string>} id класса → data-url картинки (или пусто, если
 *   WebGL недоступен: тогда меню останется с текстовыми карточками).
 */
export function renderClassThumbnails(opts = {}) {
  const width = opts.width ?? 200;
  const height = opts.height ?? 260;
  const result = {};
  let engine = null;
  try {
    if (typeof document === 'undefined') return result;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    engine = new Engine(
      canvas,
      true,
      { preserveDrawingBuffer: true, stencil: true, alpha: true, premultipliedAlpha: false },
      false,
    );
    engine.setSize(width, height);

    for (let i = 0; i < CLASS_IDS.length; i++) {
      const id = CLASS_IDS[i];
      const scene = new Scene(engine);
      scene.clearColor = new Color4(0, 0, 0, 0);

      const camera = new ArcRotateCamera(
        'thumbCam',
        -Math.PI / 2 + 0.42,
        1.28,
        3.1,
        new Vector3(0, 1.02, 0),
        scene,
      );
      camera.fov = 0.72;
      camera.minZ = 0.1;

      const hemi = new HemisphericLight('thumbHemi', new Vector3(0.25, 1, -0.2), scene);
      hemi.intensity = 0.95;
      hemi.groundColor = new Color3(0.34, 0.44, 0.58);

      const sun = new DirectionalLight('thumbSun', new Vector3(-0.5, -1, 0.6), scene);
      sun.intensity = 0.85;
      sun.diffuse = new Color3(1, 0.98, 0.94);

      const bot = new SnowBot(scene, {
        team: 'ally',
        name: '',
        seed: 13 + i * 7,
        spawn: { x: 0, z: 0 },
        classId: id,
        skin: SKINS[i % SKINS.length],
        outline: false,
      });
      // Лицом к камере, чуть боком: видно и лицо, и инструмент в руке.
      bot.yaw = Math.PI + 0.42;
      bot.yawGoal = bot.yaw;
      bot.greet(0);
      bot._animate(1 / 60);

      scene.render();
      const url = canvas.toDataURL('image/png');
      // Пустой холст (нет нормального GL) — лучше без картинки, чем с битой.
      if (url && url.startsWith('data:image') && url.length > 200) result[id] = url;

      bot.dispose();
      scene.dispose();
    }
  } catch (error) {
    // Без WebGL просто не будет картинок — меню это переживёт.
    console.warn('миниатюры классов не отрисовались:', error?.message || error);
  } finally {
    try {
      engine?.dispose();
    } catch {
      /* движок уже закрыт */
    }
  }
  return result;
}
