import {
  Color3,
  Color4,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  StandardMaterial,
  Vector3,
  VertexBuffer,
} from '@babylonjs/core';
import { clamp, mulberry32, randRange } from '../core/mathutil.js';
import { glowDisc, softDot } from '../fx/textures.js';

const SKY_RADIUS = 760;

function gradientColor(t, out) {
  // t: 0 = below horizon, 0.5 = horizon, 1 = zenith
  const stops = [
    { t: 0.0, c: [0.78, 0.85, 0.93] },
    { t: 0.44, c: [0.71, 0.83, 0.94] },
    { t: 0.53, c: [0.47, 0.67, 0.9] },
    { t: 0.7, c: [0.25, 0.47, 0.8] },
    { t: 0.87, c: [0.13, 0.29, 0.61] },
    { t: 1.0, c: [0.08, 0.19, 0.45] },
  ];
  let a = stops[0];
  let b = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    if (t >= stops[i].t && t <= stops[i + 1].t) {
      a = stops[i];
      b = stops[i + 1];
      break;
    }
  }
  const k = clamp((t - a.t) / Math.max(0.0001, b.t - a.t), 0, 1);
  out[0] = a.c[0] + (b.c[0] - a.c[0]) * k;
  out[1] = a.c[1] + (b.c[1] - a.c[1]) * k;
  out[2] = a.c[2] + (b.c[2] - a.c[2]) * k;
}

function createDome(scene, sunDir) {
  const dome = MeshBuilder.CreateSphere(
    'skyDome',
    { diameter: SKY_RADIUS * 2, segments: 20, sideOrientation: Mesh.BACKSIDE },
    scene,
  );
  dome.isPickable = false;
  dome.infiniteDistance = true;
  dome.renderingGroupId = 0;

  const positions = dome.getVerticesData(VertexBuffer.PositionKind);
  const colors = new Float32Array((positions.length / 3) * 4);
  const rgb = [0, 0, 0];
  const dir = new Vector3(0, 0, 0);
  for (let i = 0; i < positions.length / 3; i++) {
    dir.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]).normalize();
    const t = clamp(dir.y * 0.5 + 0.5, 0, 1);
    gradientColor(t, rgb);

    // Warm halo around the sun.
    const sunDot = clamp(Vector3.Dot(dir, sunDir), 0, 1);
    const halo = Math.pow(sunDot, 26) * 0.9 + Math.pow(sunDot, 5) * 0.16;
    rgb[0] = clamp(rgb[0] + halo * 0.5, 0, 1);
    rgb[1] = clamp(rgb[1] + halo * 0.38, 0, 1);
    rgb[2] = clamp(rgb[2] + halo * 0.12, 0, 1);

    colors[i * 4] = rgb[0];
    colors[i * 4 + 1] = rgb[1];
    colors[i * 4 + 2] = rgb[2];
    colors[i * 4 + 3] = 1;
  }
  dome.setVerticesData(VertexBuffer.ColorKind, colors, false, 4);

  const mat = new StandardMaterial('skyDomeMat', scene);
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  mat.diffuseColor = new Color3(1, 1, 1);
  mat.specularColor = new Color3(0, 0, 0);
  mat.fogEnabled = false;
  mat.disableDepthWrite = true;
  dome.material = mat;
  return dome;
}

function createSunSprite(scene, sunDir) {
  const glow = glowDisc(scene);
  const plane = MeshBuilder.CreatePlane('sunGlow', { size: 300, sideOrientation: Mesh.DOUBLESIDE }, scene);
  plane.position.copyFrom(sunDir.scale(SKY_RADIUS * 0.8));
  plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
  plane.isPickable = false;
  plane.applyFog = false;

  const mat = new StandardMaterial('sunGlowMat', scene);
  mat.disableLighting = true;
  mat.emissiveTexture = glow;
  mat.opacityTexture = glow;
  mat.emissiveColor = new Color3(1, 0.97, 0.9);
  mat.diffuseColor = new Color3(0, 0, 0);
  mat.specularColor = new Color3(0, 0, 0);
  mat.fogEnabled = false;
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  plane.material = mat;
  return plane;
}

function createClouds(scene, rng) {
  const mat = new StandardMaterial('cloudMat', scene);
  mat.disableLighting = true;
  mat.emissiveColor = new Color3(0.98, 0.99, 1);
  mat.diffuseColor = new Color3(0, 0, 0);
  mat.specularColor = new Color3(0, 0, 0);
  mat.alpha = 0.6;
  mat.fogEnabled = false;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = false;

  const group = [];
  for (let c = 0; c < 9; c++) {
    const cloudRoot = new Mesh(`cloud${c}`, scene);
    const blobs = 3 + Math.floor(rng() * 4);
    for (let i = 0; i < blobs; i++) {
      const blob = MeshBuilder.CreateSphere(
        `cloudBlob${c}_${i}`,
        { diameter: randRange(rng, 40, 90), segments: 8 },
        scene,
      );
      blob.scaling.y = 0.34;
      blob.position.set(randRange(rng, -80, 80), randRange(rng, -8, 8), randRange(rng, -50, 50));
      blob.parent = cloudRoot;
      blob.material = mat;
      blob.isPickable = false;
      blob.applyFog = false;
    }
    cloudRoot.position.set(
      randRange(rng, -700, 700),
      randRange(rng, 150, 300),
      randRange(rng, -700, 700),
    );
    group.push(cloudRoot);
  }

  return {
    group,
    update(dt) {
      for (const cloud of group) {
        cloud.position.x += dt * 3.4;
        if (cloud.position.x > 780) cloud.position.x = -780;
      }
    },
  };
}

/** Full sky + weather package. */
export function createSky(scene, sunDir, rngSeed = 1337) {
  const rng = mulberry32(rngSeed);
  const dome = createDome(scene, sunDir);
  const sun = createSunSprite(scene, sunDir);
  const clouds = createClouds(scene, rng);

  // Endless light snowfall around the camera.
  const snow = new ParticleSystem('snowfall', 3200, scene);
  snow.particleTexture = softDot(scene);
  snow.emitter = new Vector3(0, 26, 0);
  snow.minEmitBox = new Vector3(-44, -10, -44);
  snow.maxEmitBox = new Vector3(44, 16, 44);
  snow.minSize = 0.07;
  snow.maxSize = 0.2;
  snow.minLifeTime = 7.5;
  snow.maxLifeTime = 13;
  snow.emitRate = 460;
  snow.direction1 = new Vector3(-1.1, -2.1, -0.7);
  snow.direction2 = new Vector3(1.5, -4.6, 0.9);
  snow.minEmitPower = 0.7;
  snow.maxEmitPower = 2.1;
  snow.gravity = new Vector3(0.25, -2.4, 0.1);
  snow.color1 = new Color4(1, 1, 1, 0.95);
  snow.color2 = new Color4(0.86, 0.93, 1, 0.6);
  snow.colorDead = new Color4(0.85, 0.92, 1, 0);
  snow.updateSpeed = 0.016;
  snow.start();

  const update = (dt, focus) => {
    snow.emitter.set(focus.x, focus.y + 26, focus.z);
    dome.position.copyFrom(focus);
    clouds.update(dt);
  };

  return { update, dome, sun, clouds, snow };
}
