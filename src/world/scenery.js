import {
  Color3,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  VertexBuffer,
} from '@babylonjs/core';
import { mulberry32, randRange } from '../core/mathutil.js';
import { PLAY_RADIUS, terrainHeight, terrainSlope } from './terrain.js';

function paint(mesh, color) {
  const count = mesh.getTotalVertices();
  const colors = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    colors[i * 4] = color.r;
    colors[i * 4 + 1] = color.g;
    colors[i * 4 + 2] = color.b;
    colors[i * 4 + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors, false, 4);
  return mesh;
}

function mergeParts(parts, name) {
  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
  if (!merged) throw new Error(`Failed to merge ${name}`);
  merged.name = name;
  return merged;
}

function vertexMaterial(scene, name, specular = 0.18) {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = new Color3(1, 1, 1);
  mat.specularColor = new Color3(specular, specular * 1.08, specular * 1.2);
  mat.specularPower = 36;
  mat.ambientColor = new Color3(0.28, 0.32, 0.4);
  return mat;
}

// ---------------------------------------------------------------------------
// Pine tree
// ---------------------------------------------------------------------------

const PINE_TIERS = [
  { y: 1.75, h: 2.9, db: 2.6 },
  { y: 3.4, h: 2.55, db: 2.0 },
  { y: 4.9, h: 2.2, db: 1.42 },
  { y: 6.25, h: 1.9, db: 0.9 },
];

function buildPine(scene, x, z, scale, rotY, foliage, snow) {
  const parts = [];

  const trunk = MeshBuilder.CreateCylinder(
    'trunk',
    { height: 3.2, diameterBottom: 0.62, diameterTop: 0.3, tessellation: 7 },
    scene,
  );
  trunk.position.y = 1.6;
  parts.push(paint(trunk, new Color3(0.26, 0.19, 0.13)));

  for (const tier of PINE_TIERS) {
    const cone = MeshBuilder.CreateCylinder(
      'tier',
      {
        height: tier.h,
        diameterBottom: tier.db,
        diameterTop: 0.02,
        tessellation: 8,
        subdivisions: 1,
      },
      scene,
    );
    cone.position.y = tier.y + tier.h / 2;
    parts.push(paint(cone, foliage));

    const snowH = tier.h * 0.46;
    const snowBaseY = tier.y + tier.h - snowH;
    const radiusAtBase = (tier.db / 2) * (snowH / tier.h);
    const cap = MeshBuilder.CreateCylinder(
      'snowCap',
      {
        height: snowH,
        diameterBottom: radiusAtBase * 2 * 1.18,
        diameterTop: 0.02,
        tessellation: 8,
        subdivisions: 1,
      },
      scene,
    );
    cap.position.y = snowBaseY + snowH / 2;
    parts.push(paint(cap, snow));
  }

  const tree = mergeParts(parts, 'pine');
  tree.scaling.set(scale, scale * (1 + randRange(mulberry32(Math.floor(x * 37 + z * 91)), -0.06, 0.14)), scale);
  tree.rotation.y = rotY;
  tree.position.set(x, terrainHeight(x, z) - 0.08, z);
  tree.bakeCurrentTransformIntoVertices();
  tree.isPickable = false;
  return tree;
}

// ---------------------------------------------------------------------------
// Rock
// ---------------------------------------------------------------------------

function buildRock(scene, x, z, scale, rotY, rng) {
  const rock = MeshBuilder.CreateIcoSphere('rock', { radius: 1, subdivisions: 1, flat: true }, scene);
  const positions = rock.getVerticesData(VertexBuffer.PositionKind);
  for (let i = 0; i < positions.length; i += 3) {
    const px = positions[i];
    const py = positions[i + 1];
    const pz = positions[i + 2];
    const j = 0.78 + 0.38 * Math.abs(Math.sin(px * 5.1 + py * 3.7 + pz * 4.3));
    positions[i] = px * j;
    positions[i + 1] = py * j * 0.8 + 0.05;
    positions[i + 2] = pz * j;
  }
  rock.updateVerticesData(VertexBuffer.PositionKind, positions);
  rock.createNormals(true);

  const count = rock.getTotalVertices();
  const colors = new Float32Array(count * 4);
  const stone = new Color3(0.4, 0.44, 0.5);
  const snow = new Color3(0.96, 0.98, 1);
  for (let i = 0; i < count; i++) {
    const y = positions[i * 3 + 1];
    const blend = Math.min(1, Math.max(0, (y + 0.05) * 2.6));
    const c = Color3.Lerp(stone, snow, blend);
    colors[i * 4] = c.r;
    colors[i * 4 + 1] = c.g;
    colors[i * 4 + 2] = c.b;
    colors[i * 4 + 3] = 1;
  }
  rock.setVerticesData(VertexBuffer.ColorKind, colors, false, 4);
  rock.refreshBoundingInfo();

  rock.scaling.set(scale * randRange(rng, 0.85, 1.3), scale * randRange(rng, 0.55, 0.95), scale);
  rock.rotation.set(rng() * 0.35, rotY, rng() * 0.35);
  rock.position.set(x, terrainHeight(x, z) - 0.22 * scale, z);
  rock.bakeCurrentTransformIntoVertices();
  rock.isPickable = false;
  return rock;
}

// ---------------------------------------------------------------------------
// Snow mound (scoop spot)
// ---------------------------------------------------------------------------

function buildMound(scene, x, z, scale, rotY) {
  const parts = [];
  const body = MeshBuilder.CreateSphere('moundBody', { diameter: 2, segments: 12 }, scene);
  body.scaling.set(1.6, 0.6, 1.6);
  parts.push(paint(body, new Color3(0.94, 0.97, 1)));

  const bumpA = MeshBuilder.CreateSphere('moundBumpA', { diameter: 1.15, segments: 9 }, scene);
  bumpA.position.set(0.65, 0.24, 0.3);
  bumpA.scaling.set(1.05, 0.62, 0.95);
  parts.push(paint(bumpA, new Color3(0.97, 0.99, 1)));

  const bumpB = MeshBuilder.CreateSphere('moundBumpB', { diameter: 0.9, segments: 9 }, scene);
  bumpB.position.set(-0.55, 0.26, -0.4);
  bumpB.scaling.set(1, 0.66, 1.05);
  parts.push(paint(bumpB, new Color3(0.9, 0.95, 1)));

  const mound = mergeParts(parts, 'snowMound');
  mound.scaling.setAll(scale);
  mound.rotation.y = rotY;
  mound.position.set(x, terrainHeight(x, z) - 0.1, z);
  mound.bakeCurrentTransformIntoVertices();
  mound.isPickable = false;
  return mound;
}

// ---------------------------------------------------------------------------
// Snow rampart (cover)
// ---------------------------------------------------------------------------

function buildRampart(scene, definition, material, boxes, casters) {
  const { x, z, alongX, length } = definition;
  const parts = [];
  const halfWidth = 0.62;

  for (const side of [-1, 1]) {
    const px = alongX ? x + side * (length / 2 + 0.2) : x;
    const pz = alongX ? z : z + side * (length / 2 + 0.2);
    const ground = terrainHeight(px, pz);
    const post = MeshBuilder.CreateCylinder(
      'post',
      { height: 2.8, diameterBottom: 0.26, diameterTop: 0.18, tessellation: 6 },
      scene,
    );
    post.position.set(px, ground + 1.05, pz);
    parts.push(paint(post, new Color3(0.31, 0.23, 0.16)));
    boxes.push({
      minX: px - 0.35,
      maxX: px + 0.35,
      minZ: pz - 0.35,
      maxZ: pz + 0.35,
      minY: ground - 0.4,
      maxY: ground + 2.5,
    });
  }

  const blocks = Math.max(2, Math.round(length / 2.3));
  const blockLen = length / blocks;
  for (let i = 0; i < blocks; i++) {
    const offset = -length / 2 + blockLen * (i + 0.5);
    const bx = alongX ? x + offset : x;
    const bz = alongX ? z : z + offset;
    const ground = terrainHeight(bx, bz);

    const block = MeshBuilder.CreateBox(
      'rampartBlock',
      {
        width: alongX ? blockLen * 1.02 : halfWidth * 2,
        height: 2.0,
        depth: alongX ? halfWidth * 2 : blockLen * 1.02,
      },
      scene,
    );
    block.position.set(bx, ground + 0.8, bz);
    parts.push(paint(block, i % 2 === 0 ? new Color3(0.94, 0.97, 1) : new Color3(0.89, 0.94, 1)));

    if (i % 2 === 0) {
      const crown = MeshBuilder.CreateBox(
        'rampartCrown',
        {
          width: alongX ? blockLen * 0.7 : halfWidth * 1.5,
          height: 0.55,
          depth: alongX ? halfWidth * 1.5 : blockLen * 0.7,
        },
        scene,
      );
      crown.position.set(bx, ground + 2.05, bz);
      parts.push(paint(crown, new Color3(0.97, 0.99, 1)));
    }

    const halfX = (alongX ? blockLen * 1.02 : halfWidth * 2) / 2;
    const halfZ = (alongX ? halfWidth * 2 : blockLen * 1.02) / 2;
    boxes.push({
      minX: bx - halfX,
      maxX: bx + halfX,
      minZ: bz - halfZ,
      maxZ: bz + halfZ,
      minY: ground - 0.5,
      maxY: ground + 2.05,
    });
  }

  const wall = mergeParts(parts, 'rampart');
  wall.material = material;
  wall.isPickable = false;
  wall.receiveShadows = true;
  casters.push(wall);
  return wall;
}

// ---------------------------------------------------------------------------
// Team flags
// ---------------------------------------------------------------------------

function buildFlag(scene, x, z, clothColor, poleMat, boxes) {
  const ground = terrainHeight(x, z);
  const group = new Mesh('flagGroup', scene);
  group.position.set(x, ground, z);

  const pole = MeshBuilder.CreateCylinder(
    'pole',
    { height: 5.4, diameterBottom: 0.17, diameterTop: 0.11, tessellation: 7 },
    scene,
  );
  pole.position.y = 2.7;
  pole.material = poleMat;
  pole.parent = group;
  pole.isPickable = false;

  const clothMat = new StandardMaterial('clothMat', scene);
  clothMat.diffuseColor = clothColor;
  clothMat.emissiveColor = clothColor.scale(0.25);
  clothMat.specularColor = new Color3(0.1, 0.1, 0.12);
  clothMat.backFaceCulling = false;

  const cloth = MeshBuilder.CreatePlane(
    'cloth',
    { width: 1.9, height: 1.15, sideOrientation: Mesh.DOUBLESIDE },
    scene,
  );
  cloth.position.set(0.98, 4.45, 0);
  cloth.material = clothMat;
  cloth.parent = group;
  cloth.isPickable = false;

  const cap = MeshBuilder.CreateSphere('poleCap', { diameter: 0.4, segments: 8 }, scene);
  cap.position.y = 5.46;
  cap.parent = group;
  cap.material = poleMat;
  cap.isPickable = false;

  boxes.push({
    minX: x - 0.24,
    maxX: x + 0.24,
    minZ: z - 0.24,
    maxZ: z + 0.24,
    minY: ground - 0.4,
    maxY: ground + 5.4,
  });

  return group;
}

// ---------------------------------------------------------------------------

export function createScenery(scene, shadowGenerator, options = {}) {
  const clearings = options.clearings || [];
  const inClearing = (x, z, extra = 0) =>
    clearings.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < (c.radius + extra) ** 2);
  const rng = mulberry32(20251226);
  const circles = [];
  const boxes = [];
  const casters = [];

  const treeMat = vertexMaterial(scene, 'pineMat', 0.14);
  const rockMat = vertexMaterial(scene, 'rockMat', 0.32);
  const snowMat = vertexMaterial(scene, 'builtSnowMat', 0.55);

  const poleMat = new StandardMaterial('poleMat', scene);
  poleMat.diffuseColor = new Color3(0.32, 0.23, 0.16);
  poleMat.specularColor = new Color3(0.08, 0.08, 0.08);

  const rampartDefs = [
    { x: 0, z: -27, alongX: true, length: 13 },
    { x: 31, z: 2, alongX: false, length: 13 },
    { x: -31, z: -2, alongX: false, length: 13 },
    { x: 22, z: 47, alongX: true, length: 11 },
    { x: -24, z: -48, alongX: true, length: 11 },
    { x: 64, z: -20, alongX: false, length: 15 },
    { x: -60, z: 26, alongX: false, length: 11 },
  ];
  for (const def of rampartDefs) buildRampart(scene, def, snowMat, boxes, casters);

  buildFlag(scene, -9, -8, new Color3(0.72, 0.13, 0.16), poleMat, boxes);
  buildFlag(scene, 9, -8, new Color3(0.13, 0.34, 0.72), poleMat, boxes);

  const tooCloseToStructures = (x, z, pad = 5) =>
    rampartDefs.some((d) => {
      if (d.alongX) {
        return Math.abs(x - d.x) < d.length / 2 + pad && Math.abs(z - d.z) < 3 + pad;
      }
      return Math.abs(z - d.z) < d.length / 2 + pad && Math.abs(x - d.x) < 3 + pad;
    });

  // ------- pines (baked and merged into chunks) -------
  const treeMeshes = [];
  const treeSpots = [];
  for (let attempt = 0; attempt < 2400 && treeMeshes.length < 150; attempt++) {
    const angle = rng() * Math.PI * 2;
    const radius = 19 + Math.sqrt(rng()) * (PLAY_RADIUS - 24);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    if (Math.hypot(x, z) < 17) continue;
    if (inClearing(x, z, 1.5)) continue;
    if (terrainSlope(x, z) > 0.75) continue;
    if (tooCloseToStructures(x, z, 4)) continue;
    if (treeSpots.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 32)) continue;

    const scale = 0.62 + Math.pow(rng(), 1.4) * 0.8;
    const foliage =
      rng() > 0.45 ? new Color3(0.11, 0.24, 0.2) : new Color3(0.14, 0.29, 0.22);
    const snow = rng() > 0.5 ? new Color3(0.95, 0.97, 1) : new Color3(0.99, 1, 1);
    const tree = buildPine(scene, x, z, scale, rng() * Math.PI * 2, foliage, snow);
    treeMeshes.push(tree);
    treeSpots.push({ x, z });
    circles.push({
      x,
      z,
      radius: 0.5 * scale,
      top: terrainHeight(x, z) + 8.2 * scale,
      type: 'tree',
    });

    if (treeMeshes.length >= 150) break;
  }

  for (let chunk = 0; chunk < Math.ceil(treeMeshes.length / 22); chunk++) {
    const group = treeMeshes.slice(chunk * 22, chunk * 22 + 22);
    if (!group.length) continue;
    const merged = Mesh.MergeMeshes(group, true, true, undefined, false, false);
    if (!merged) continue;
    merged.name = `pines_${chunk}`;
    merged.material = treeMat;
    merged.isPickable = false;
    merged.receiveShadows = true;
    merged.alwaysSelectAsActiveMesh = true;
    casters.push(merged);
  }

  // ------- rocks -------
  const rockMeshes = [];
  for (let i = 0; i < 46; i++) {
    const angle = rng() * Math.PI * 2;
    const radius = 13 + Math.sqrt(rng()) * (PLAY_RADIUS - 18);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (terrainSlope(x, z) > 1.15) continue;
    if (tooCloseToStructures(x, z, 3)) continue;
    if (inClearing(x, z, 0.5)) continue;

    const scale = 0.55 + Math.pow(rng(), 1.6) * 2.0;
    const rock = buildRock(scene, x, z, scale, rng() * Math.PI * 2, rng);
    rockMeshes.push(rock);
    if (scale > 0.8) {
      circles.push({
        x,
        z,
        radius: scale * 0.82,
        top: terrainHeight(x, z) + scale * 0.75,
        type: 'rock',
      });
    }
  }
  if (rockMeshes.length) {
    const merged = Mesh.MergeMeshes(rockMeshes, true, true, undefined, false, false);
    if (merged) {
      merged.name = 'rocks';
      merged.material = rockMat;
      merged.isPickable = false;
      merged.receiveShadows = true;
      casters.push(merged);
    }
  }

  // ------- scoopable snow mounds -------
  const mounds = [];
  const moundMeshes = [];
  const addMound = (x, z, scale) => {
    moundMeshes.push(buildMound(scene, x, z, scale, rng() * Math.PI * 2));
    mounds.push({ x, z, radius: 2.2 * scale, scale });
  };

  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.4;
    addMound(Math.cos(ang) * 13.5, Math.sin(ang) * 13.5, randRange(rng, 1.4, 1.9));
  }
  for (let attempt = 0; attempt < 500 && mounds.length < 30; attempt++) {
    const angle = rng() * Math.PI * 2;
    const radius = 20 + Math.sqrt(rng()) * 110;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (terrainSlope(x, z) > 0.5) continue;
    if (tooCloseToStructures(x, z, 2)) continue;
    if (inClearing(x, z, 1)) continue;
    if (mounds.some((m) => (m.x - x) ** 2 + (m.z - z) ** 2 < 90)) continue;
    if (circles.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < 8)) continue;
    addMound(x, z, randRange(rng, 1.1, 2.1));
  }

  if (moundMeshes.length) {
    const merged = Mesh.MergeMeshes(moundMeshes, true, true, undefined, false, false);
    if (merged) {
      merged.name = 'snowMounds';
      merged.material = snowMat;
      merged.isPickable = false;
      merged.receiveShadows = true;
      casters.push(merged);
    }
  }

  if (shadowGenerator) {
    for (const caster of casters) shadowGenerator.addShadowCaster(caster);
  }

  return {
    circles,
    boxes,
    mounds,
    treeCount: treeMeshes.length,
    rockCount: rockMeshes.length,
    update() {},
  };
}
