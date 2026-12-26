// Проекция точки мира в пиксели экрана — чтобы отметить снеговика на HUD
// ровно там, где он стоит. Чистая математика поверх камеры Babylon.

import { Matrix, Vector3 } from '@babylonjs/core';

const _world = Matrix.Identity();
const _result = { x: 0, y: 0, depth: -1, onScreen: false };

/**
 * @param {Vector3} worldPos точка в мире
 * @param {import('@babylonjs/core').Camera} camera камера игрока
 * @param {number} width ширина кадра в пикселях
 * @param {number} height высота кадра в пикселях
 * @returns {{x: number, y: number, depth: number, onScreen: boolean}}
 */
export function projectPoint(worldPos, camera, width, height, out = _result) {
  out.x = 0;
  out.y = 0;
  out.depth = -1;
  out.onScreen = false;
  if (!worldPos || !camera || !(width > 0) || !(height > 0)) return out;

  const view = camera.getViewMatrix();
  const projection = camera.getProjectionMatrix();
  if (!view || !projection) return out;

  const viewProj = view.multiply(projection);
  const viewport = camera.viewport
    ? camera.viewport.toGlobal(width, height)
    : { x: 0, y: 0, width, height };

  const p = Vector3.Project(worldPos, _world, viewProj, viewport);
  out.x = p.x;
  out.y = p.y;
  out.depth = p.z;
  out.onScreen = p.z > 0 && p.z < 1 && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height;
  return out;
}
