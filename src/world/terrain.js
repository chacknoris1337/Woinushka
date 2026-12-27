import {
  Color3,
  DynamicTexture,
  MeshBuilder,
  StandardMaterial,
  Texture,
  VertexBuffer,
  VertexData,
  Vector3,
} from '@babylonjs/core';
import { clamp, fbm, noise2, smoothstep } from '../core/mathutil.js';

export const WORLD_SIZE = 340;
export const WORLD_HALF = WORLD_SIZE / 2;
/** Player is not allowed past this radius (the rim mountains grow past it). */
export const PLAY_RADIUS = 152;

/**
 * March a ray against the snow surface. Used for aiming: the crosshair points
 * into the snow, the snowball is then launched from the hands to that spot.
 */
export function raycastTerrain(origin, direction, maxDist = 120, step = 0.65) {
  const surfaceAt = (t) => {
    const x = origin.x + direction.x * t;
    const y = origin.y + direction.y * t;
    const z = origin.z + direction.z * t;
    return { x, y, z, above: y - terrainHeight(x, z) };
  };

  if (surfaceAt(0).above <= 0) {
    return { hit: true, dist: 0, point: new Vector3(origin.x, origin.y, origin.z) };
  }

  let prevT = 0;
  for (let t = step; t <= maxDist; t += step) {
    if (surfaceAt(t).above <= 0) {
      let lo = prevT;
      let hi = t;
      for (let i = 0; i < 14; i++) {
        const mid = (lo + hi) * 0.5;
        if (surfaceAt(mid).above <= 0) hi = mid;
        else lo = mid;
      }
      const hitT = (lo + hi) * 0.5;
      const s = surfaceAt(hitT);
      return { hit: true, dist: hitT, point: new Vector3(s.x, s.y, s.z) };
    }
    prevT = t;
  }

  const far = surfaceAt(maxDist);
  return { hit: false, dist: maxDist, point: new Vector3(far.x, far.y, far.z) };
}

/**
 * Analytic terrain height. The very same function drives the visual mesh,
 * the walking physics, object scattering and projectile collisions, so
 * nothing ever floats or sinks.
 */
export function terrainHeight(x, z) {
  const dist = Math.hypot(x, z);

  // Плоское поле: пологие волны вместо холмов — бой 10 на 10 должен быть виден
  // от старта до горизонта, а не прятаться за гребнями.
  let h = (fbm(x * 0.0072 + 13.1, z * 0.0072 - 7.7, 4) - 0.5) * 6.4;
  h += (fbm(x * 0.021 - 4.4, z * 0.021 + 9.3, 3) - 0.5) * 1.6;
  h += (noise2(x * 0.11, z * 0.11) - 0.5) * 0.45;

  // Bowl: soft rim of mountains keeps everyone on the map (далеко за полем боя).
  const rim = smoothstep(0.72, 1.0, clamp(dist / WORLD_HALF, 0, 1));
  h += rim * rim * 44;

  // Ровная площадка вокруг старта: первые шаги и первые снежки — по глади.
  const flat = 1 - smoothstep(34, 84, dist);
  h = h * (1 - flat) + -0.6 * flat;

  return h;
}

/** Terrain gradient magnitude (0 = flat, 1 = 45 degrees). */
export function terrainSlope(x, z) {
  const d = 1.1;
  const hx = terrainHeight(x + d, z) - terrainHeight(x - d, z);
  const hz = terrainHeight(x, z + d) - terrainHeight(x, z - d);
  return Math.hypot(hx, hz) / (2 * d);
}

export function terrainNormal(x, z) {
  const d = 1.1;
  const hx = terrainHeight(x + d, z) - terrainHeight(x - d, z);
  const hz = terrainHeight(x, z + d) - terrainHeight(x, z - d);
  return new Vector3(-hx / (2 * d), 1, -hz / (2 * d)).normalize();
}

function makeSnowDetailTexture(scene) {
  const size = 256;
  const tex = new DynamicTexture('snowDetail', { width: size, height: size }, scene, true);
  const ctx = tex.getContext();

  ctx.fillStyle = '#f7fbff';
  ctx.fillRect(0, 0, size, size);

  // Drawing every element nine times (3x3) makes the texture tile seamlessly.
  const wrapped = (draw) => {
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) draw(ox * size, oy * size);
    }
  };

  // Blueish patches, like wind-packed snow.
  for (let i = 0; i < 46; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 16 + Math.random() * 58;
    wrapped((dx, dy) => {
      const g = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      g.addColorStop(0, 'rgba(196, 221, 246, 0.34)');
      g.addColorStop(1, 'rgba(196, 221, 246, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Grain / sparkle.
  for (let i = 0; i < 3400; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 232 + Math.floor(Math.random() * 23);
    const radius = 0.4 + Math.random() * 1.7;
    ctx.fillStyle = `rgba(${v - 6}, ${v}, 255, ${0.25 + Math.random() * 0.5})`;
    wrapped((dx, dy) => {
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  tex.update();
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 8;
  return tex;
}

function makeBumpTexture(scene) {
  const size = 128;
  const tex = new DynamicTexture('snowBump', { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  const wrapped = (draw) => {
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) draw(ox * size, oy * size);
    }
  };
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 96 + Math.floor(Math.random() * 90);
    const radius = 0.5 + Math.random() * 1.4;
    ctx.fillStyle = `rgba(${v}, ${v}, ${v}, ${0.2 + Math.random() * 0.4})`;
    wrapped((dx, dy) => {
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  tex.update();
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  return tex;
}

export function makeSnowMaterial(scene, name = 'snowMat') {
  const detail = makeSnowDetailTexture(scene);
  detail.uScale = 46;
  detail.vScale = 46;
  const bump = makeBumpTexture(scene);
  bump.uScale = 120;
  bump.vScale = 120;

  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = new Color3(0.9, 0.93, 0.99);
  mat.specularColor = new Color3(0.3, 0.35, 0.45);
  mat.specularPower = 92;
  mat.ambientColor = new Color3(0.36, 0.42, 0.55);
  mat.diffuseTexture = detail;
  mat.bumpTexture = bump;
  mat.bumpTexture.level = 0.22;
  return mat;
}

export function createTerrain(scene) {
  const subdivisions = 220;
  const ground = MeshBuilder.CreateGround(
    'terrain',
    { width: WORLD_SIZE, height: WORLD_SIZE, subdivisions, updatable: true },
    scene,
  );
  ground.isPickable = false;

  const positions = ground.getVerticesData(VertexBuffer.PositionKind);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i + 1] = terrainHeight(positions[i], positions[i + 2]);
  }
  ground.updateVerticesData(VertexBuffer.PositionKind, positions);

  const indices = ground.getIndices();
  const normals = new Float32Array(positions.length);
  VertexData.ComputeNormals(positions, indices, normals);
  ground.setVerticesData(VertexBuffer.NormalKind, normals);

  // Vertex colours: wind patches, blue shadows in the hollows, brighter crests.
  const vertCount = positions.length / 3;
  const colors = new Float32Array(vertCount * 4);
  for (let i = 0; i < vertCount; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    const ny = normals[i * 3 + 1];
    const slope = clamp(1 - ny, 0, 0.55);
    const patch = noise2(x * 0.033 + 4.2, z * 0.033 - 2.8);
    let shade = 0.9 + 0.1 * patch;
    shade *= 1 - slope * 0.35;
    shade += clamp(y / 320, -0.03, 0.03);
    const tint = 0.03 + slope * 0.9 + (1 - patch) * 0.12;
    colors[i * 4] = clamp(shade * (1 - tint * 0.55), 0, 1);
    colors[i * 4 + 1] = clamp(shade * (1 - tint * 0.26), 0, 1);
    colors[i * 4 + 2] = clamp(shade * (1 + tint * 0.22), 0, 1);
    colors[i * 4 + 3] = 1;
  }
  ground.setVerticesData(VertexBuffer.ColorKind, colors, false, 4);

  ground.material = makeSnowMaterial(scene);
  ground.receiveShadows = true;
  ground.refreshBoundingInfo();
  return ground;
}
