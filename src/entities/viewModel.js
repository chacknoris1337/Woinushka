import {
  Color3,
  Color4,
  MeshBuilder,
  Quaternion,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
// Грани кристаллов: рендер рёбер тоже подключается отдельным модулем.
import '@babylonjs/core/Rendering/edgesRenderer.js';
import { clamp, damp, lerp } from '../core/mathutil.js';
import { SNOW_KINDS } from '../gameplay/snowballKinds.js';

const RENDER_GROUP = 1;

function handMaterial(scene, name, hex, specular = 0.15, emissive = 0.16) {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = Color3.FromHexString(hex);
  mat.specularColor = new Color3(specular, specular, specular * 1.1);
  mat.specularPower = 24;
  mat.emissiveColor = Color3.FromHexString(hex).scale(emissive);
  return mat;
}

/**
 * First-person arms: a snow pile carried in both hands, a snowball being
 * packed between the mittens, and the ice shard / pebble in the left hand.
 */
export class ViewModel {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.root = new TransformNode('viewModelRoot', scene);
    this.root.parent = camera;

    this.mode = 'idle';
    this.charge = 0;
    this.windup = 0;
    this.load = 0;
    this.kind = 'plain';
    this.item = null;
    /** Слепленный снежок в руке: { kind, pack } | null */
    this.ball = null;

    this.time = 0;
    this.throwT = 0;
    this.looseT = 0;
    this.kickT = 0;

    this._materials = {
      sleeve: handMaterial(scene, 'vmSleeve', '#a8382f', 0.2, 0.2),
      glove: handMaterial(scene, 'vmGlove', '#25636d', 0.22, 0.24),
      cuff: handMaterial(scene, 'vmCuff', '#e6dcc2', 0.12, 0.2),
      snow: handMaterial(scene, 'vmSnow', '#f6fbff', 0.4, 0.2),
      ice: handMaterial(scene, 'vmIce', '#b6e2ff', 0.75, 0.32),
      stone: handMaterial(scene, 'vmStone', '#7d848c', 0.35, 0.12),
    };

    /** Скин: куртка на рукавах, рукавицы и манжеты. */
    this.skin = null;

    this.ballMaterials = {
      plain: handMaterial(scene, 'vmBallPlain', SNOW_KINDS.plain.color, 0.45, 0.2),
      ice: handMaterial(scene, 'vmBallIce', SNOW_KINDS.ice.color, 0.9, 0.34),
      stone: handMaterial(scene, 'vmBallStone', SNOW_KINDS.stone.color, 0.5, 0.16),
    };

    this._buildArms();
    this._buildPile();
    this._buildBall();
    this._buildItems();

    this._tmp = new Vector3();
  }

  _register(mesh) {
    mesh.renderingGroupId = RENDER_GROUP;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    return mesh;
  }

  _buildArms() {
    const scene = this.scene;

    const makeArm = (sign) => {
      const hand = new TransformNode(`vmHand${sign > 0 ? 'R' : 'L'}`, scene);
      hand.parent = this.root;

      const mitten = MeshBuilder.CreateSphere(
        `vmMitten${sign}`,
        { diameter: 0.135, segments: 10 },
        scene,
      );
      mitten.scaling.set(1, 0.92, 1.22);
      mitten.material = this._materials.glove;

      const cuff = MeshBuilder.CreateCylinder(
        `vmCuff${sign}`,
        { height: 0.085, diameterBottom: 0.12, diameterTop: 0.1, tessellation: 10 },
        scene,
      );
      cuff.rotation.x = Math.PI / 2;
      cuff.position.set(0, 0.005, 0.08);
      cuff.material = this._materials.cuff;

      const sleeve = MeshBuilder.CreateCapsule(
        `vmSleeve${sign}`,
        { height: 0.62, radius: 0.062, tessellation: 8, subdivisions: 2 },
        scene,
      );
      const dir = new Vector3(sign * 0.26, -0.32, -0.9).normalize();
      sleeve.position.copyFrom(dir.scale(0.28));
      const q = Quaternion.Identity();
      Quaternion.FromUnitVectorsToRef(Vector3.Up(), dir, q);
      sleeve.rotationQuaternion = q;
      sleeve.material = this._materials.sleeve;

      for (const mesh of [mitten, cuff, sleeve]) {
        mesh.parent = hand;
        this._register(mesh);
      }

      return hand;
    };

    this.leftHand = makeArm(-1);
    this.rightHand = makeArm(1);
    this.leftHand.position.set(-0.26, -0.3, 0.46);
    this.rightHand.position.set(0.26, -0.3, 0.46);
  }

  _buildPile() {
    const pile = new TransformNode('vmPile', this.scene);
    pile.parent = this.root;
    // Куча снега в руках: компактная и низкая — обзор боя она не закрывает.
    const blobs = [
      [0, 0, 0, 0.098],
      [0.072, 0.026, 0.02, 0.078],
      [-0.078, 0.014, 0.01, 0.074],
      [0.012, 0.052, -0.01, 0.068],
      [-0.02, -0.028, 0.05, 0.062],
      [0.056, -0.02, -0.045, 0.058],
    ];
    for (const [x, y, z, d] of blobs) {
      const blob = MeshBuilder.CreateSphere('vmPileBlob', { diameter: d * 2, segments: 8 }, this.scene);
      blob.position.set(x, y, z);
      blob.scaling.y = 0.82;
      blob.material = this._materials.snow;
      blob.parent = pile;
      this._register(blob);
    }
    pile.position.set(0, -0.26, 0.6);
    this.pile = pile;
    pile.setEnabled(false);
  }

  _buildBall() {
    const ball = MeshBuilder.CreateIcoSphere(
      'vmBall',
      { radius: 0.5, subdivisions: 1, flat: true },
      this.scene,
    );
    ball.material = this.ballMaterials.plain;
    ball.parent = this.root;
    ball.position.set(0, -0.16, 0.5);
    this._register(ball);
    ball.setEnabled(false);
    this.ballMesh = ball;
  }

  /**
   * Предметы в левой руке: осколок льда и камешек.
   * Крупно, с гранями и бликом — видно, что именно несёшь и чем облепишь снежок.
   */
  _buildItems() {
    const scene = this.scene;

    const ice = new TransformNode('vmIceItem', scene);
    ice.parent = this.leftHand;
    ice.position.set(0, 0.05, 0.05);
    ice.rotation.set(0.24, 0.5, 0.16);

    const shardMat = new StandardMaterial('vmShardMat', scene);
    shardMat.diffuseColor = new Color3(0.72, 0.9, 1);
    shardMat.emissiveColor = new Color3(0.3, 0.58, 0.82);
    shardMat.specularColor = new Color3(1, 1, 1);
    shardMat.specularPower = 180;
    shardMat.alpha = 0.94;
    this.shardMaterial = shardMat;

    // Три грани: центральный кристалл и два осколка помельче.
    const crystal = (name, height, bottom, x, y, z, rx, rz) => {
      const mesh = MeshBuilder.CreateCylinder(
        name,
        { height, diameterTop: 0.012, diameterBottom: bottom, tessellation: 6 },
        scene,
      );
      mesh.material = shardMat;
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, 0, rz);
      try {
        mesh.enableEdgesRendering(0.999);
        mesh.edgesWidth = 2.2;
        mesh.edgesColor = new Color4(0.8, 0.95, 1, 0.9);
      } catch {
        /* грани — украшение */
      }
      mesh.parent = ice;
      this._register(mesh);
      return mesh;
    };
    crystal('vmIceShard', 0.19, 0.075, 0, 0.02, 0, 0.1, 0.06);
    crystal('vmIceShardSmall', 0.12, 0.05, 0.06, -0.01, 0.03, 0.2, -0.5);
    crystal('vmIceShardTiny', 0.09, 0.04, -0.055, -0.02, 0.01, -0.15, 0.55);

    // Морозная крошка на гранях: маленькие блёстки.
    for (let i = 0; i < 4; i++) {
      const spark = MeshBuilder.CreateSphere(
        `vmIceSpark${i}`,
        { diameter: 0.016, segments: 4 },
        scene,
      );
      spark.material = this._materials.snow;
      spark.position.set(
        Math.cos(i * 1.9) * 0.05,
        0.02 + i * 0.035,
        Math.sin(i * 2.4) * 0.05,
      );
      spark.parent = ice;
      this._register(spark);
    }
    ice.setEnabled(false);
    this.iceShard = ice;

    const stone = new TransformNode('vmStoneItem', scene);
    stone.parent = this.leftHand;
    stone.position.set(0, 0.06, 0.05);
    stone.rotation.set(0.3, 0.4, 0.12);

    const rock = MeshBuilder.CreateIcoSphere(
      'vmPebble',
      { radius: 1, subdivisions: 1, flat: true },
      scene,
    );
    rock.scaling.set(0.105, 0.088, 0.112);
    rock.material = this._materials.stone;
    rock.parent = stone;
    this._register(rock);

    // Снежная шапка на камешке: сразу понятно, что это за предмет.
    const cap = MeshBuilder.CreateSphere('vmPebbleCap', { diameter: 0.2, segments: 8 }, scene);
    cap.scaling.set(1, 0.45, 1);
    cap.position.set(0, 0.06, 0);
    cap.material = this._materials.snow;
    cap.parent = stone;
    this._register(cap);

    const glint = MeshBuilder.CreateSphere('vmPebbleGlint', { diameter: 0.026, segments: 4 }, scene);
    glint.material = this._materials.ice;
    glint.position.set(0.05, 0.03, 0.05);
    glint.parent = stone;
    this._register(glint);

    stone.setEnabled(false);
    this.pebble = stone;
  }

  // -------------------------------------------------------------------------

  sync(state) {
    this.mode = state.mode || 'idle';
    this.charge = clamp(state.charge || 0, 0, 1);
    this.windup = clamp(state.windup || 0, 0, 1);
    this.load = clamp(state.load || 0, 0, 1);
    this.kind = state.kind || 'plain';
    this.item = state.item || null;
    this.ball = state.ball || null;
  }

  playThrow() {
    this.throwT = 1;
  }

  playLoose() {
    this.looseT = 1;
  }

  playKick() {
    this.kickT = 1;
  }

  getThrowOrigin(out, forward) {
    this.ballMesh.computeWorldMatrix(true);
    out.copyFrom(this.ballMesh.getAbsolutePosition());
    // Nudge it forward so the snowball clears the mittens.
    if (forward) out.addInPlace(forward.scale(0.1));
    return out;
  }

  /** Сменить скин: рукава под куртку, рукавицы и манжеты — по расцветке. */
  setSkin(skin) {
    if (!skin) return;
    this.skin = skin;
    const apply = (mat, hex, emissive) => {
      if (!mat || !hex) return;
      mat.diffuseColor = Color3.FromHexString(hex);
      mat.emissiveColor = Color3.FromHexString(hex).scale(emissive);
    };
    apply(this._materials.sleeve, skin.jacket, 0.2);
    apply(this._materials.glove, skin.mitt, 0.24);
    apply(this._materials.cuff, skin.accent, 0.2);
  }

  update(dt) {
    this.time += dt;
    // Camera matrix must be current before the hands are placed in its space.
    this.camera.computeWorldMatrix(true);
    this.throwT = Math.max(0, this.throwT - dt / 0.34);
    this.looseT = Math.max(0, this.looseT - dt / 0.3);
    this.kickT = Math.max(0, this.kickT - dt / 0.3);

    const load = this.load;
    const packing = this.mode === 'pack';
    const scooping = this.mode === 'scoop';
    const hasBall = this.ball !== null;
    const windup = this.mode === 'windup' ? this.windup : 0;
    const breathe = Math.sin(this.time * 1.8) * 0.006;

    // Narrow viewports would push the hands off screen — pull them together.
    const engine = this.scene.getEngine();
    const aspect = engine.getRenderWidth() / Math.max(1, engine.getRenderHeight());
    const spread = clamp(Math.min(1, aspect / 1.5), 0.45, 1);

    let lx = (-0.26 + load * 0.04) * spread;
    let ly = -0.3 + load * 0.075 + breathe;
    let lz = 0.46;
    let rx = (0.26 - load * 0.04) * spread;
    let ry = ly;
    let rz = 0.46;

    if (packing) {
      lx = -0.1 * spread;
      ly = -0.15;
      lz = 0.44;
      rx = 0.1 * spread;
      ry = -0.14;
      rz = 0.45;
    } else if (scooping) {
      const s = Math.sin(this.time * 10);
      lx = -0.19 * spread;
      ly = -0.4 + s * 0.045;
      lz = 0.44 + Math.cos(this.time * 10) * 0.03;
      rx = 0.19 * spread;
      ry = -0.4 - s * 0.045;
      rz = 0.44 - Math.cos(this.time * 10) * 0.03;
    }

    // В руке предмет — левая рука поднимает его к центру взгляда.
    if (this.item && !packing && !scooping && windup === 0) {
      lx = lerp(lx, -0.11 * spread, 0.7);
      ly = lerp(ly, -0.19, 0.55);
      lz = lerp(lz, 0.4, 0.4);
    }

    // Замах: правая рука уходит за плечо, левая вытягивается вперёд.
    if (windup > 0) {
      const w = windup * 0.85;
      rx = lerp(rx, 0.3 * spread, w);
      ry = lerp(ry, -0.1, w);
      rz = lerp(rz, 0.24, w);
      lx = lerp(lx, -0.13 * spread, w);
      ly = lerp(ly, -0.16, w);
      lz = lerp(lz, 0.56, w);
    }

    if (this.kickT > 0) {
      const k = Math.sin(Math.min(1, (1 - this.kickT) * 1.2) * Math.PI);
      ry -= k * 0.16;
      rz += k * 0.07;
      ly -= k * 0.07;
    }

    if (this.throwT > 0) {
      const p = 1 - this.throwT;
      const ease = 1 - Math.pow(1 - p, 2.4);
      rx = lerp(rx, 0.03, ease);
      ry = lerp(ry, -0.02, ease);
      rz = lerp(rz, 0.78, ease);
      lx = lerp(lx, -0.22 * spread, ease);
      ly = lerp(ly, -0.26, ease);
    }

    if (this.looseT > 0) {
      const p = 1 - this.looseT;
      const ease = Math.sin(clamp(p * 1.3, 0, 1) * Math.PI);
      rx = lerp(rx, -0.02, ease);
      ry = lerp(ry, -0.1, ease);
      rz = lerp(rz, 0.76, ease);
    }

    const lambda = this.throwT > 0 || this.looseT > 0 ? 30 : 16;
    this.leftHand.position.x = damp(this.leftHand.position.x, lx, lambda, dt);
    this.leftHand.position.y = damp(this.leftHand.position.y, ly, lambda, dt);
    this.leftHand.position.z = damp(this.leftHand.position.z, lz, lambda, dt);
    this.rightHand.position.x = damp(this.rightHand.position.x, rx, lambda, dt);
    this.rightHand.position.y = damp(this.rightHand.position.y, ry, lambda, dt);
    this.rightHand.position.z = damp(this.rightHand.position.z, rz, lambda, dt);

    this.leftHand.rotation.z = damp(this.leftHand.rotation.z, packing ? -0.15 : 0.16, 12, dt);
    this.rightHand.rotation.z = damp(this.rightHand.rotation.z, packing ? 0.15 : -0.16, 12, dt);
    this.leftHand.rotation.y = damp(this.leftHand.rotation.y, packing ? 0.4 : 0.12, 12, dt);
    this.rightHand.rotation.y = damp(this.rightHand.rotation.y, packing ? -0.4 : -0.12, 12, dt);

    // Carried snow pile: vanishes while a packed snowball sits in the hands.
    const pileVisible = load > 0.02 && !packing && !hasBall && windup === 0;
    this.pile.setEnabled(pileVisible);
    if (pileVisible) {
      const size = 0.45 + 0.45 * Math.sqrt(load);
      this.pile.scaling.setAll(size);
      // Ниже и дальше от глаз: снег лежит в руках у нижней кромки экрана.
      this.pile.position.set(
        (lx + rx) * 0.5,
        (ly + ry) * 0.5 - 0.1,
        (lz + rz) * 0.5 + 0.16,
      );
      this.pile.rotation.y += dt * 0.25;
    }

    // Snowball between the mittens — either still being packed or already done.
    const showBall = packing || hasBall;
    this.ballMesh.setEnabled(showBall);
    if (showBall) {
      const density = packing ? this.charge : this.ball.pack;
      const ballKind = packing ? this.kind : this.ball.kind;
      const radius = 0.05 + 0.075 * density;
      this.ballMesh.scaling.setAll(radius * 2);
      this.ballMesh.material = this.ballMaterials[ballKind] || this.ballMaterials.plain;
      const bias = windup * 0.7;
      this.ballMesh.position.set(
        lerp((lx + rx) * 0.5, rx, bias),
        lerp((ly + ry) * 0.5, ry, bias) + 0.02,
        lerp((lz + rz) * 0.5, rz, bias) + 0.06,
      );
      this.ballMesh.rotation.y += dt * (1.4 + windup * 3);
      this.ballMesh.rotation.x += dt * (0.6 - windup * 0.4);
    }

    // Предмет в левой руке: чуть вращается и светится, чтобы его замечали.
    this.iceShard.setEnabled(this.item === 'ice');
    this.pebble.setEnabled(this.item === 'stone');
    if (this.item === 'ice') {
      this.iceShard.rotation.y += dt * 0.9;
      this.iceShard.position.y = 0.05 + Math.sin(this.time * 2.6) * 0.008;
      const pulse = 0.28 + Math.sin(this.time * 3.4) * 0.1;
      if (this.shardMaterial) {
        this.shardMaterial.emissiveColor.set(0.34 + pulse * 0.2, 0.58, 0.82);
      }
    }
    if (this.item === 'stone') {
      this.pebble.rotation.y += dt * 0.35;
      this.pebble.position.y = 0.06 + Math.sin(this.time * 2.2) * 0.006;
    }
  }
}
