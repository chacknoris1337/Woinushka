import {
  Color3,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { clamp, damp, dampAngle } from '../core/mathutil.js';
import { PLAY_RADIUS, terrainHeight } from '../world/terrain.js';
import { SNOWBALL_TYPES } from '../gameplay/snowballTypes.js';

const PLAYER_RADIUS = 0.44;
const WALK_SPEED = 6.3;
const SPRINT_MULT = 1.42;
const GRAVITY = 26;
const JUMP_SPEED = 8.6;

function material(scene, name, hex, { specular = 0.12, emissive = 0 } = {}) {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = Color3.FromHexString(hex);
  mat.specularColor = new Color3(specular, specular, specular * 1.1);
  mat.specularPower = 24;
  if (emissive > 0) {
    mat.emissiveColor = Color3.FromHexString(hex).scale(emissive);
  }
  return mat;
}

export class Player {
  constructor(scene, shadowGenerator) {
    this.scene = scene;
    this.world = null;
    this.position = new Vector3(0, 0, 4);
    this.velocity = new Vector3();
    this.facing = 0;
    this.onGround = true;
    this.charging = false;
    this.scooping = false;
    this.aiming = false;
    this.throwTime = 0;
    this.throwDuration = 0.42;
    this.stepPhase = 0;
    this.stepSide = 1;
    this.landedThisFrame = false;
    this.animTime = 0;
    this.snowballRadius = 0;
    this.onStep = null;

    this.pose = {
      armL: 0.04,
      armR: 0.04,
      spreadL: 0.16,
      spreadR: -0.16,
      lean: 0,
      twist: 0,
      legL: 0,
      legR: 0,
      bob: 0,
    };

    this._tmp = new Vector3();
    this._wish = new Vector3();
    this._forward = new Vector3();
    this._right = new Vector3();

    this._build(shadowGenerator);
  }

  // -------------------------------------------------------------------------
  // model
  // -------------------------------------------------------------------------

  _build(shadowGenerator) {
    const scene = this.scene;
    const root = new TransformNode('playerRoot', scene);
    this.root = root;

    const body = new TransformNode('playerBody', scene);
    body.parent = root;
    this.body = body;

    const upper = new TransformNode('playerUpper', scene);
    upper.parent = body;
    upper.position.y = 0.84;
    this.upper = upper;

    const jacket = material(scene, 'jacketMat', '#d2463c', { specular: 0.22 });
    const pants = material(scene, 'pantsMat', '#27324a');
    const skin = material(scene, 'skinMat', '#f0c8a2', { specular: 0.2 });
    const hat = material(scene, 'hatMat', '#2b8d99', { specular: 0.2 });
    const cream = material(scene, 'creamMat', '#f4e6c8');
    const mitt = material(scene, 'mittMat', '#1f6f7d');
    const boots = material(scene, 'bootsMat', '#232833', { specular: 0.3 });
    const pack = material(scene, 'packMat', '#6a5236');
    const dark = material(scene, 'darkMat', '#1a1e28', { specular: 0.3 });
    const orange = material(scene, 'carrotMat', '#e38a2f');
    this._ballMats = SNOWBALL_TYPES.map((type, i) => {
      const mat = material(scene, `ballMat${i}`, type.color, {
        specular: type.ice ? 0.65 : 0.35,
        emissive: type.ice ? 0.16 : 0.05,
      });
      mat.specularColor = new Color3(0.55, 0.65, 0.8);
      return mat;
    });

    const meshes = [];
    const add = (mesh, mat) => {
      mesh.material = mat;
      mesh.parent = body;
      mesh.isPickable = false;
      meshes.push(mesh);
      return mesh;
    };

    // ----- legs -----
    const legPivotL = new TransformNode('legPivotL', scene);
    legPivotL.parent = body;
    legPivotL.position.set(-0.16, 0.86, 0);
    const legPivotR = new TransformNode('legPivotR', scene);
    legPivotR.parent = body;
    legPivotR.position.set(0.16, 0.86, 0);
    this.legPivotL = legPivotL;
    this.legPivotR = legPivotR;

    for (const [pivot, sign] of [
      [legPivotL, -1],
      [legPivotR, 1],
    ]) {
      const leg = MeshBuilder.CreateCapsule(
        'leg',
        { height: 0.82, radius: 0.125, tessellation: 8, subdivisions: 2 },
        scene,
      );
      leg.position.y = -0.38;
      leg.material = pants;
      leg.parent = pivot;
      leg.isPickable = false;
      meshes.push(leg);

      const boot = MeshBuilder.CreateSphere('boot', { diameter: 0.3, segments: 8 }, scene);
      boot.position.set(0, -0.76, 0.035);
      boot.scaling.set(1, 0.78, 1.35);
      boot.material = boots;
      boot.parent = pivot;
      boot.isPickable = false;
      meshes.push(boot);
      void sign;
    }

    // ----- torso -----
    const torso = MeshBuilder.CreateCapsule(
      'torso',
      { height: 1.02, radius: 0.31, tessellation: 10, subdivisions: 3 },
      scene,
    );
    torso.position.y = 0.38;
    torso.scaling.z = 0.92;
    this.torso = torso;
    torso.material = jacket;
    torso.parent = upper;
    torso.isPickable = false;
    meshes.push(torso);

    const hem = MeshBuilder.CreateCylinder(
      'hem',
      { height: 0.2, diameterTop: 0.62, diameterBottom: 0.7, tessellation: 12 },
      scene,
    );
    hem.position.y = -0.02;
    hem.material = jacket;
    hem.parent = upper;
    hem.isPickable = false;
    meshes.push(hem);

    const head = MeshBuilder.CreateSphere('head', { diameter: 0.44, segments: 12 }, scene);
    head.position.y = 1.06;
    head.material = skin;
    head.parent = upper;
    head.isPickable = false;
    meshes.push(head);
    this.head = head;

    const beanie = MeshBuilder.CreateSphere('beanie', { diameter: 0.48, segments: 12 }, scene);
    beanie.position.y = 1.13;
    beanie.scaling.y = 0.78;
    beanie.material = hat;
    beanie.parent = upper;
    beanie.isPickable = false;
    meshes.push(beanie);

    const brim = MeshBuilder.CreateTorus(
      'beanieBrim',
      { diameter: 0.46, thickness: 0.085, tessellation: 12 },
      scene,
    );
    brim.position.y = 1.03;
    brim.material = cream;
    brim.parent = upper;
    brim.isPickable = false;
    meshes.push(brim);

    const pom = MeshBuilder.CreateSphere('pom', { diameter: 0.14, segments: 8 }, scene);
    pom.position.y = 1.31;
    pom.material = cream;
    pom.parent = upper;
    pom.isPickable = false;
    meshes.push(pom);

    for (const x of [-0.085, 0.085]) {
      const eye = MeshBuilder.CreateSphere('eye', { diameter: 0.072, segments: 6 }, scene);
      eye.position.set(x, 1.1, 0.205);
      eye.material = dark;
      eye.parent = upper;
      eye.isPickable = false;
      meshes.push(eye);
    }

    const nose = MeshBuilder.CreateCylinder(
      'nose',
      { height: 0.14, diameterTop: 0.005, diameterBottom: 0.06, tessellation: 6 },
      scene,
    );
    nose.position.set(0, 1.04, 0.23);
    nose.rotation.x = Math.PI / 2;
    nose.material = orange;
    nose.parent = upper;
    nose.isPickable = false;
    meshes.push(nose);

    const scarf = MeshBuilder.CreateTorus(
      'scarf',
      { diameter: 0.42, thickness: 0.115, tessellation: 14 },
      scene,
    );
    scarf.position.y = 0.86;
    scarf.material = cream;
    scarf.parent = upper;
    scarf.isPickable = false;
    meshes.push(scarf);

    const scarfTail = MeshBuilder.CreateBox(
      'scarfTail',
      { width: 0.15, height: 0.34, depth: 0.07 },
      scene,
    );
    scarfTail.position.set(0.13, 0.68, 0.16);
    scarfTail.rotation.z = 0.24;
    scarfTail.material = cream;
    scarfTail.parent = upper;
    scarfTail.isPickable = false;
    meshes.push(scarfTail);

    const backpack = MeshBuilder.CreateBox(
      'backpack',
      { width: 0.38, height: 0.5, depth: 0.22 },
      scene,
    );
    backpack.position.set(0, 0.4, -0.32);
    backpack.material = pack;
    backpack.parent = upper;
    backpack.isPickable = false;
    meshes.push(backpack);

    const blanket = MeshBuilder.CreateCylinder(
      'bedroll',
      { height: 0.44, diameter: 0.17, tessellation: 8 },
      scene,
    );
    blanket.rotation.z = Math.PI / 2;
    blanket.position.set(0, 0.67, -0.34);
    blanket.material = mitt;
    blanket.parent = upper;
    blanket.isPickable = false;
    meshes.push(blanket);

    // ----- arms -----
    const armPivotL = new TransformNode('armPivotL', scene);
    armPivotL.parent = upper;
    armPivotL.position.set(-0.4, 0.62, 0);
    const armPivotR = new TransformNode('armPivotR', scene);
    armPivotR.parent = upper;
    armPivotR.position.set(0.4, 0.62, 0);
    this.armPivotL = armPivotL;
    this.armPivotR = armPivotR;

    for (const pivot of [armPivotL, armPivotR]) {
      const arm = MeshBuilder.CreateCapsule(
        'arm',
        { height: 0.64, radius: 0.105, tessellation: 8, subdivisions: 2 },
        scene,
      );
      arm.position.y = -0.3;
      arm.material = jacket;
      arm.parent = pivot;
      arm.isPickable = false;
      meshes.push(arm);

      const mitten = MeshBuilder.CreateSphere('mitten', { diameter: 0.2, segments: 8 }, scene);
      mitten.position.set(0, -0.63, 0.02);
      mitten.material = mitt;
      mitten.parent = pivot;
      mitten.isPickable = false;
      meshes.push(mitten);
    }

    const handAnchor = new TransformNode('handAnchor', scene);
    handAnchor.parent = armPivotR;
    handAnchor.position.set(0, -0.66, 0.04);
    this.handAnchor = handAnchor;

    const snowball = MeshBuilder.CreateSphere('heldSnowball', { diameter: 1, segments: 14 }, scene);
    snowball.parent = handAnchor;
    snowball.position.set(0, 0, 0.05);
    snowball.material = this._ballMats[0];
    snowball.isPickable = false;
    snowball.setEnabled(false);
    this.heldSnowball = snowball;

    if (shadowGenerator) {
      for (const mesh of meshes) shadowGenerator.addShadowCaster(mesh);
      shadowGenerator.addShadowCaster(snowball);
    }
  }

  // -------------------------------------------------------------------------
  // public API
  // -------------------------------------------------------------------------

  spawn(x, z) {
    this.position.set(x, terrainHeight(x, z), z);
    this.velocity.set(0, 0, 0);
    this.facing = 0;
    this.onGround = true;
    this.throwTime = 0;
    this.root.position.copyFrom(this.position);
    this.root.rotation.y = 0;
  }

  setHeldSnowball(radius, typeIndex) {
    if (radius <= 0.001) {
      this.heldSnowball.setEnabled(false);
      this.snowballRadius = 0;
      return;
    }
    this.heldSnowball.setEnabled(true);
    this.heldSnowball.material = this._ballMats[typeIndex] ?? this._ballMats[0];
    this.heldSnowball.scaling.setAll(radius * 2);
    this.snowballRadius = radius;
  }

  playThrow() {
    this.throwTime = this.throwDuration;
  }

  getMuzzle(out = new Vector3()) {
    return out.copyFrom(this.handAnchor.getAbsolutePosition());
  }

  get speed() {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  // -------------------------------------------------------------------------
  // simulation
  // -------------------------------------------------------------------------

  update(dt, input, cameraYaw, world, cameraDirection) {
    this.world = world;
    this.animTime += dt;
    this.throwTime = Math.max(0, this.throwTime - dt);
    this.landedThisFrame = false;

    const charging = this.charging;
    const scooping = this.scooping;

    const ix = (input.isDown('KeyD') ? 1 : 0) - (input.isDown('KeyA') ? 1 : 0);
    const iz = (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0);
    const sprint = input.isDown('ShiftLeft') || input.isDown('ShiftRight');

    this._forward.set(Math.sin(cameraYaw), 0, Math.cos(cameraYaw));
    this._right.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
    this._wish
      .copyFrom(this._forward.scale(iz))
      .addInPlace(this._right.scale(ix));
    if (this._wish.lengthSquared() > 0.0001) this._wish.normalize();

    let targetSpeed = WALK_SPEED * (sprint ? SPRINT_MULT : 1);
    if (charging) targetSpeed *= 0.42;
    if (scooping) targetSpeed *= 0.32;
    if (!this.onGround) targetSpeed *= 0.85;

    const accel = this.onGround ? 15 : 4.5;
    this.velocity.x = damp(this.velocity.x, this._wish.x * targetSpeed, accel, dt);
    this.velocity.z = damp(this.velocity.z, this._wish.z * targetSpeed, accel, dt);

    // Jump / gravity.
    if (this.onGround && input.wasPressed('Space')) {
      this.velocity.y = JUMP_SPEED;
      this.onGround = false;
    }
    this.velocity.y -= GRAVITY * dt;

    const wasGrounded = this.onGround;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.position.y += this.velocity.y * dt;

    // Keep the player inside the bowl.
    const planar = Math.hypot(this.position.x, this.position.z);
    if (planar > PLAY_RADIUS) {
      const k = PLAY_RADIUS / planar;
      this.position.x *= k;
      this.position.z *= k;
      this.velocity.x *= 0.4;
      this.velocity.z *= 0.4;
    }

    if (world) this._resolveCollisions(world);

    // Ground contact.
    const fallSpeed = this.velocity.y;
    const ground = terrainHeight(this.position.x, this.position.z);
    if (this.position.y <= ground) {
      this.position.y = ground;
      if (this.velocity.y < 0) this.velocity.y = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
      // Stick to the slope when walking downhill instead of bunny-hopping.
      if (wasGrounded && this.velocity.y <= 0.6 && this.position.y - ground < 0.55) {
        this.position.y = ground;
        this.velocity.y = 0;
        this.onGround = true;
      }
    }

    if (!wasGrounded && this.onGround && fallSpeed < -6) {
      this.landedThisFrame = true;
    }

    // Facing.
    let targetFacing = this.facing;
    if (charging || scooping || this.aiming) {
      targetFacing = Math.atan2(cameraDirection.x, cameraDirection.z);
    } else if (this.speed > 0.9) {
      targetFacing = Math.atan2(this.velocity.x, this.velocity.z);
    }
    this.facing = dampAngle(this.facing, targetFacing, charging ? 7 : 11, dt);

    // Footsteps.
    if (this.onGround && this.speed > 1.6) {
      this.stepPhase += this.speed * dt;
      if (this.stepPhase > 1.15) {
        this.stepPhase = 0;
        this.stepSide *= -1;
        if (this.onStep) this.onStep(this.position, this.stepSide);
      }
    }

    this.root.position.copyFrom(this.position);
    this.root.rotation.y = this.facing;

    this._animate(dt);
  }

  _resolveCollisions(world) {
    const pos = this.position;
    const feet = pos.y;
    const headY = pos.y + 1.75;

    for (const c of world.circles) {
      if (feet >= c.top) continue;
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const dist = Math.hypot(dx, dz);
      const minDist = c.radius + PLAYER_RADIUS;
      if (dist < minDist) {
        if (dist > 0.0001) {
          const push = (minDist - dist) / dist;
          pos.x += dx * push;
          pos.z += dz * push;
        } else {
          pos.x += minDist;
        }
      }
    }

    for (const box of world.boxes) {
      if (feet > box.maxY || headY < box.minY) continue;
      const minX = box.minX - PLAYER_RADIUS;
      const maxX = box.maxX + PLAYER_RADIUS;
      const minZ = box.minZ - PLAYER_RADIUS;
      const maxZ = box.maxZ + PLAYER_RADIUS;
      if (pos.x < minX || pos.x > maxX || pos.z < minZ || pos.z > maxZ) continue;

      const pushLeft = pos.x - minX;
      const pushRight = maxX - pos.x;
      const pushBack = pos.z - minZ;
      const pushFront = maxZ - pos.z;
      const minPush = Math.min(pushLeft, pushRight, pushBack, pushFront);
      if (minPush === pushLeft) pos.x = minX;
      else if (minPush === pushRight) pos.x = maxX;
      else if (minPush === pushBack) pos.z = minZ;
      else pos.z = maxZ;
    }
  }

  _animate(dt) {
    const speed = this.speed;
    const move = clamp(speed / WALK_SPEED, 0, 1.35);
    const cycle = this.animTime * (5.4 + speed * 0.85);
    const breathing = Math.sin(this.animTime * 1.9) * 0.03;

    let armL = 0.06 + breathing;
    let armR = 0.06 - breathing;
    let spreadL = -0.14;
    let spreadR = 0.14;
    let lean = 0;
    let twist = 0;
    let legL = 0;
    let legR = 0;
    let bob = 0;

    if (this.onGround && move > 0.05) {
      const swing = Math.sin(cycle) * 0.62 * move;
      legL = swing;
      legR = -swing;
      armL = -swing * 0.85;
      armR = swing * 0.85;
      lean = 0.06 + move * 0.05;
      bob = Math.abs(Math.sin(cycle)) * 0.045 * move;
      twist = Math.sin(cycle) * 0.06;
    } else if (!this.onGround) {
      legL = -0.32;
      legR = 0.22;
      armL = -0.5;
      armR = -0.5;
      spreadL = -0.4;
      spreadR = 0.4;
    }

    if (this.scooping) {
      armL = -1.95;
      armR = -2.0;
      spreadL = -0.26;
      spreadR = 0.26;
      lean = 0.62;
      legL = -0.28;
      legR = 0.16;
      bob = -0.28 + Math.sin(this.animTime * 10) * 0.035;
      twist = 0;
    } else if (this.charging) {
      armL = -1.35 + Math.sin(this.animTime * 13) * 0.05;
      armR = -1.55 + Math.cos(this.animTime * 13) * 0.05;
      spreadL = 0.18;
      spreadR = -0.16;
      lean = 0.13;
      bob = -0.06;
      twist = -0.09;
    }

    // Throw overrides the arms with a quick whip.
    let throwLambda = 14;
    if (this.throwTime > 0) {
      const p = 1 - this.throwTime / this.throwDuration;
      const ease = 1 - Math.pow(1 - clamp(p * 1.35, 0, 1), 2.2);
      armR = -1.35 - ease * 1.05;
      armL = -1.3 + ease * 0.55;
      lean = 0.13 + ease * 0.1;
      twist = -0.09 - ease * 0.42;
      bob = -0.06;
      throwLambda = 32;
    }

    const lambda = this.throwTime > 0 ? throwLambda : 15;
    const p = this.pose;
    p.armL = damp(p.armL, armL, lambda, dt);
    p.armR = damp(p.armR, armR, lambda, dt);
    p.spreadL = damp(p.spreadL, spreadL, lambda, dt);
    p.spreadR = damp(p.spreadR, spreadR, lambda, dt);
    p.lean = damp(p.lean, lean, lambda, dt);
    p.twist = damp(p.twist, twist, lambda, dt);
    p.legL = damp(p.legL, legL, lambda, dt);
    p.legR = damp(p.legR, legR, lambda, dt);
    p.bob = damp(p.bob, bob, lambda, dt);

    this.legPivotL.rotation.x = p.legL;
    this.legPivotR.rotation.x = p.legR;
    this.armPivotL.rotation.x = p.armL;
    this.armPivotR.rotation.x = p.armR;
    this.armPivotL.rotation.z = p.spreadL;
    this.armPivotR.rotation.z = p.spreadR;
    this.upper.rotation.x = p.lean;
    this.upper.rotation.y = p.twist;
    this.body.position.y = p.bob;
  }
}
