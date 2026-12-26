import { DynamicTexture } from '@babylonjs/core';

const caches = new WeakMap();

function cacheFor(scene) {
  let c = caches.get(scene);
  if (!c) {
    c = {};
    caches.set(scene, c);
  }
  return c;
}

function makeTexture(scene, key, size, draw) {
  const cache = cacheFor(scene);
  if (cache[key]) return cache[key];
  const tex = new DynamicTexture(key, { width: size, height: size }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);
  draw(ctx, size);
  tex.update();
  cache[key] = tex;
  return tex;
}

/** Soft round blob used for snowflakes and puffs. */
export function softDot(scene) {
  return makeTexture(scene, 'fx-soft-dot', 64, (ctx, size) => {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.42, 'rgba(238,247,255,0.85)');
    g.addColorStop(0.72, 'rgba(214,235,255,0.32)');
    g.addColorStop(1, 'rgba(200,228,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** Bigger, softer blob — snow chunks / clouds. */
export function softCloud(scene) {
  return makeTexture(scene, 'fx-soft-cloud', 128, (ctx, size) => {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.5, 'rgba(250,253,255,0.55)');
    g.addColorStop(1, 'rgba(240,248,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  });
}

/** Radial glow for the sun. */
export function glowDisc(scene) {
  return makeTexture(scene, 'fx-glow', 256, (ctx, size) => {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,252,240,1)');
    g.addColorStop(0.16, 'rgba(255,246,214,0.92)');
    g.addColorStop(0.42, 'rgba(255,236,190,0.32)');
    g.addColorStop(1, 'rgba(255,230,180,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  });
}
