import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';

import { boardToWorld } from '../game/constants';
import { ARMY_SKINS, ArmySkinId, VfxSkinId } from '../game/progression';
import { CameraPreset, Coord, Faction, Piece, PieceType, XiangqiMove } from '../game/types';
import { getBannerTexture } from './bannerTexture';
import { MAP_THEMES, MapId } from './mapThemes';
import {
  applyStylizedCavityShader,
  createCrystalWaterMaterial,
  createUberUnitBodyMaterial,
} from './stylizedShader';
import { VfxManager } from './vfxManager';
import { WorldEnvironment } from './worldEnvironment';

interface UnitActor {
  pieceId: string;
  type: PieceType;
  faction: Faction;
  file: number;
  rank: number;
  root: THREE.Group;
  bodyPivot: THREE.Object3D | null;
  headPivot: THREE.Object3D | null;
  armRPivot: THREE.Object3D | null;
  armLPivot: THREE.Object3D | null;
  legLPivot: THREE.Object3D | null;
  legRPivot: THREE.Object3D | null;
  bannerPivot: THREE.Object3D | null;
  horseBodyPivot: THREE.Object3D | null;
  horseNeckPivot: THREE.Object3D | null;
  horseLegs: THREE.Object3D[];
  carriagePivot: THREE.Object3D | null;
  barrelPivot: THREE.Object3D | null;
  wheels: THREE.Object3D[];
  mergedBodyMesh: THREE.Mesh | null;
  articulatedBodyMeshes: THREE.Mesh[];
  phaseOffset: number;
  baseYaw: number;
  isAnimating: boolean;
}

interface KnockbackCorpse {
  root: THREE.Object3D;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
  maxAge: number;
}

export class DioramaScene {
  public readonly canvas: HTMLCanvasElement;
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly controls: OrbitControls;
  public readonly vfx = new VfxManager();
  public readonly worldEnv = new WorldEnvironment();

  private composer!: EffectComposer;
  private n8aoPass!: N8AOPostPass;

  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;
  private campfireLights: THREE.PointLight[] = [];
  private campfireFlames: THREE.Object3D[] = [];
  private floatingShards: { obj: THREE.Object3D; basePos: THREE.Vector3; phase: number }[] = [];

  private defaultWatchtowerObjs: THREE.Object3D[] = [];
  private defaultTreeObjs: THREE.Object3D[] = [];

  private readonly boardGroup = new THREE.Group();
  private readonly unitsGroup = new THREE.Group();
  private readonly hitboxesGroup = new THREE.Group();
  private readonly showcaseGroup = new THREE.Group();

  private terrainMaterials = new Map<string, THREE.MeshStandardMaterial>();
  private waterTimeUniform = { value: 0 };

  private unitArchetypes = new Map<PieceType, THREE.Object3D>();
  private actors = new Map<string, UnitActor>();
  private unitHitProxies: THREE.Object3D[] = [];
  private sharedUnitMatCache = new Map<string, THREE.MeshStandardMaterial>();
  private sharedBannerMatCache = new Map<string, THREE.MeshStandardMaterial>();
  private mergedUnitGeoCache = new Map<string, THREE.BufferGeometry>();
  private readonly uberUnitBodyMat = createUberUnitBodyMaterial();
  private readonly sharedProxyGeo = new THREE.CylinderGeometry(0.35, 0.35, 1.25, 8);
  private readonly sharedProxyMat = new THREE.MeshBasicMaterial({ visible: false });
  private corpses: KnockbackCorpse[] = [];
  private currentPiecesSnapshot: Piece[] = [];

  private raycaster = new THREE.Raycaster();
  private pointerDownPos = new THREE.Vector2();
  private tmpNdc = new THREE.Vector2();
  private tmpOrbitOffset = new THREE.Vector3();
  private pointerMovePending = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private hoverRing: THREE.Mesh;

  public currentFps = 60;
  public currentDrawCalls = 0;
  public currentTriangles = 0;
  private fpsFrameAcc = 0;
  private fpsTimeAcc = 0;

  public currentMap: MapId = 'autumn_frontier';
  public selectedBoardCoord: Coord | null = null;
  public currentArmySkin: ArmySkinId = 'classic_crimson';
  public killCamEnabled = true;
  public isInspecting = false;
  public isTitleHubOrbit = true;
  public activeCameraPreset: CameraPreset = 'diorama';
  public battleFreeTouchOrbit = false;

  private showcaseUnitObj: THREE.Object3D | null = null;
  private savedCamPos = new THREE.Vector3();
  private savedCamTarget = new THREE.Vector3();

  private camTween: {
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    elapsed: number;
    duration: number;
  } | null = null;

  private shakeIntensity = 0;
  private syncEpoch = 0;
  private activeTweenCancels = new Set<() => void>();
  private clock = new THREE.Clock();

  public onCellClicked?: (coord: Coord) => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = false;

    this.camera = new THREE.PerspectiveCamera(
      this.getResponsiveFov(),
      window.innerWidth / window.innerHeight,
      0.5,
      210
    );
    this.camera.position.set(20.2, 17.6, 21.2);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.target.set(0, -0.55, 0);
    this.controls.minDistance = 8.5;
    this.controls.maxDistance = 84.0;
    this.controls.minPolarAngle = Math.PI * 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.43;
    this.controls.panSpeed = 0.75;
    this.controls.update();

    this.scene.add(
      this.worldEnv.root,
      this.boardGroup,
      this.unitsGroup,
      this.hitboxesGroup,
      this.vfx.root,
      this.showcaseGroup
    );
    this.showcaseGroup.visible = false;

    const hGeo = new THREE.RingGeometry(0.26, 0.32, 8);
    hGeo.rotateX(-Math.PI * 0.5);
    const hMat = new THREE.MeshBasicMaterial({
      color: 0xffe49c,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45,
    });
    this.hoverRing = new THREE.Mesh(hGeo, hMat);
    this.hoverRing.visible = false;
    this.boardGroup.add(this.hoverRing);

    this.setupLighting();
    this.setupPostProcessing();
    this.buildBoardHitboxes();
    this.bindInputEvents();
  }

  private setupLighting(): void {
    const cfg = MAP_THEMES[this.currentMap];

    this.sunLight = new THREE.DirectionalLight(cfg.sunColor, cfg.sunIntensity);
    this.sunLight.position.set(-13.5, 19.5, 10.5);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2.0;
    this.sunLight.shadow.camera.far = 48.0;
    const d = 8.8;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.018;
    this.scene.add(this.sunLight);

    this.hemiLight = new THREE.HemisphereLight(cfg.hemiSky, cfg.hemiGround, cfg.hemiIntensity);
    this.hemiLight.position.set(0, 18, 0);
    this.scene.add(this.hemiLight);

    this.rimLight = new THREE.DirectionalLight(cfg.rimColor, cfg.rimIntensity);
    this.rimLight.position.set(12, 6, -14);
    this.scene.add(this.rimLight);
  }

  private setupPostProcessing(): void {
    this.composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
    });

    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    this.n8aoPass = new N8AOPostPass(
      this.scene,
      this.camera,
      window.innerWidth,
      window.innerHeight
    );
    this.n8aoPass.configuration.aoRadius = 0.72;
    this.n8aoPass.configuration.distanceFalloff = 1.1;
    this.n8aoPass.configuration.intensity = 2.15;
    this.n8aoPass.configuration.halfRes = true;
    this.n8aoPass.configuration.aoSamples = 8;
    this.n8aoPass.configuration.denoiseSamples = 6;
    this.n8aoPass.configuration.denoiseRadius = 12;
    this.n8aoPass.configuration.color = new THREE.Color(0x111c24);
    this.composer.addPass(this.n8aoPass);

    const bloom = new BloomEffect({
      intensity: 1.18,
      luminanceThreshold: 0.86,
      luminanceSmoothing: 0.22,
      mipmapBlur: true,
    });
    const smaa = new SMAAEffect({ preset: SMAAPreset.HIGH });
    const effectPass = new EffectPass(this.camera, bloom, smaa);
    this.composer.addPass(effectPass);
  }

  public setHighQualityPost(enabled: boolean): void {
    if (this.n8aoPass) {
      (this.n8aoPass as unknown as { enabled: boolean }).enabled = enabled;
    }
  }

  private buildBoardHitboxes(): void {
    const tileGeo = new THREE.PlaneGeometry(0.88, 0.88);
    tileGeo.rotateX(-Math.PI * 0.5);
    const invisibleMat = new THREE.MeshBasicMaterial({ visible: false });

    for (let r = 0; r < 10; r++) {
      for (let f = 0; f < 9; f++) {
        const [wx, , wz] = boardToWorld(f, r);
        const tile = new THREE.Mesh(tileGeo, invisibleMat);
        tile.position.set(wx, 0.02, wz);
        tile.userData.gridCoord = { file: f, rank: r };
        this.hitboxesGroup.add(tile);
      }
    }
  }

  public async loadAssets(onProgress?: (msg: string, pct: number) => void): Promise<void> {
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('./draco/');
    dracoLoader.preload();

    const loader = new GLTFLoader();
    loader.setDRACOLoader(dracoLoader);

    const fileProgress = [0, 0, 0];
    const reportProgress = () => {
      const avg = (fileProgress[0] * 0.34 + fileProgress[1] * 0.36 + fileProgress[2] * 0.30);
      const pct = Math.min(96, Math.max(8, Math.round(avg * 92 + 6)));
      const msg =
        pct < 38
          ? '正在铸造楚汉悬浮山河与五大立体沙盘远景…'
          : pct < 74
          ? '正在集结七军低多边形甲胄与攻城火炮…'
          : '正在点亮烽火狼烟与浑天星轨大阵…';
      onProgress?.(msg, pct);
    };

    onProgress?.('正在唤醒 Draco 几何解码器与三军沙盘…', 8);

    const loadWithProgress = (url: string, idx: number) =>
      loader.loadAsync(url, (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          fileProgress[idx] = Math.min(1, ev.loaded / ev.total);
          reportProgress();
        }
      });

    // Load all 3 Draco-compressed GLBs concurrently for maximum startup speed!
    const [boardGltf, unitsGltf, panoramasGltf] = await Promise.all([
      loadWithProgress('./models/board_diorama.glb', 0),
      loadWithProgress('./models/units_kit.glb', 1),
      loadWithProgress('./models/world_panoramas.glb', 2),
    ]);

    this.processBoardDiorama(boardGltf.scene);
    this.processUnitsKit(unitsGltf.scene);
    this.worldEnv.ingestPanoramasGltf(panoramasGltf.scene);

    dracoLoader.dispose();
    this.applyMap(this.currentMap);
    onProgress?.('楚汉立体沙盘整装待发！', 100);
  }

  private processBoardDiorama(root: THREE.Group): void {
    const campfirePositions: THREE.Vector3[] = [];
    root.updateMatrixWorld(true);

    root.traverse((obj) => {
      if (obj.name.startsWith('FloatingShard_')) {
        this.floatingShards.push({
          obj,
          basePos: obj.position.clone(),
          phase: Math.random() * Math.PI * 2,
        });
      }

      if (obj.name.startsWith('Watchtower_')) {
        this.defaultWatchtowerObjs.push(obj);
      }
      if (
        obj.name.startsWith('Pine_') ||
        obj.name.startsWith('Tree_') ||
        obj.name.startsWith('PerimeterBushes')
      ) {
        this.defaultTreeObjs.push(obj);
      }

      if (obj.name.startsWith('CampfireFlameCore_')) {
        const wp = new THREE.Vector3();
        obj.getWorldPosition(wp);
        campfirePositions.push(wp);
        this.campfireFlames.push(obj);

        const pLight = new THREE.PointLight(0xff7a22, 3.4, 5.8, 1.7);
        pLight.position.copy(wp).add(new THREE.Vector3(0, 0.25, 0));
        this.boardGroup.add(pLight);
        this.campfireLights.push(pLight);
      } else if (obj.name.startsWith('CampfireFlameOuter_')) {
        this.campfireFlames.push(obj);
      }

      if (obj instanceof THREE.Mesh) {
        const isWaterSurf = obj.name.includes('ChuHanWaterSurface');
        const isWaterFoam = obj.name.includes('ChuHanWaterFoam');
        const isFlame = obj.name.includes('CampfireFlame');
        const isGroove = obj.name.includes('ChessboardGrooves');

        if (isWaterFoam) {
          obj.position.y += 0.012;
        }

        obj.castShadow = !isWaterSurf && !isFlame && !isGroove;
        obj.receiveShadow = !isFlame;

        const origMat = obj.material as THREE.MeshStandardMaterial;
        const matName = origMat?.name || obj.name;

        if (isWaterSurf) {
          const waterMat = createCrystalWaterMaterial(
            MAP_THEMES[this.currentMap].materials.Mat_WaterSurface,
            this.waterTimeUniform
          );
          obj.material = waterMat;
          this.terrainMaterials.set('Mat_WaterSurface', waterMat);
        } else if (isFlame) {
          const fMat = new THREE.MeshStandardMaterial({
            color: obj.name.includes('Core') ? 0xfff3a8 : 0xff6a14,
            emissive: obj.name.includes('Core') ? 0xffcc33 : 0xff4d00,
            emissiveIntensity: obj.name.includes('Core') ? 3.6 : 2.4,
            roughness: 0.3,
            flatShading: true,
          });
          obj.material = fMat;
        } else {
          let shared = this.terrainMaterials.get(matName);
          if (!shared) {
            const hasCol = Boolean(obj.geometry.attributes.color);
            shared = new THREE.MeshStandardMaterial({
              color: origMat ? origMat.color.clone() : new THREE.Color(0xcccccc),
              roughness: matName === 'Mat_WaterDeep' ? 0.32 : 0.9,
              metalness: 0.02,
            });
            applyStylizedCavityShader(shared, {
              aoStrength: isGroove ? 0.25 : 0.48,
              cavityStrength: isGroove ? 0.1 : 0.26,
              gradStrength: 0.16,
              hasVertexChannels: hasCol,
            });
            this.terrainMaterials.set(matName, shared);
          }
          obj.material = shared;
        }
      }
    });

    this.boardGroup.add(root);
    this.vfx.setCampfireOrigins(campfirePositions);
  }

  private processUnitsKit(root: THREE.Group): void {
    const types: PieceType[] = [
      'general',
      'advisor',
      'elephant',
      'chariot',
      'horse',
      'cannon',
      'soldier',
    ];
    for (const t of types) {
      const node = root.getObjectByName(`Unit_${t}`);
      if (node) {
        this.unitArchetypes.set(t, node);
      }
    }
  }

  public setArmySkin(skinId: ArmySkinId): void {
    if (this.currentArmySkin === skinId) return;
    this.currentArmySkin = skinId;
    if (this.currentPiecesSnapshot.length > 0) {
      this.syncPieces(this.currentPiecesSnapshot);
    }
  }

  public setVfxSkin(skinId: VfxSkinId): void {
    this.vfx.setVfxSkin(skinId);
  }

  public renderNow(): void {
    this.composer.render(0.016);
  }

  public createShowcaseUnit(
    faction: Faction,
    type: PieceType,
    skinOverride?: ArmySkinId
  ): THREE.Group {
    const prev = this.currentArmySkin;
    if (skinOverride) this.currentArmySkin = skinOverride;
    const grp = this.instantiateUnitMesh(faction, type);
    this.currentArmySkin = prev;
    return grp;
  }

  private instantiateUnitMesh(faction: Faction, type: PieceType): THREE.Group {
    const template = this.unitArchetypes.get(type);
    const wrapper = new THREE.Group();
    if (!template) return wrapper;

    const clone = template.clone(true);
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);

    const isRed = faction === 'red';
    const skin = ARMY_SKINS[this.currentArmySkin];
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const bannerTex = getBannerTexture(faction, type, maxAniso);

    const factionColors: Record<string, { color: string; roughness: number; metalness: number }> = {
      Mat_FactionMain: isRed
        ? { color: skin.redMain, roughness: 0.78 - skin.redMetalness * 0.35, metalness: skin.redMetalness }
        : { color: skin.blackMain, roughness: 0.76 - skin.blackMetalness * 0.32, metalness: skin.blackMetalness },
      Mat_FactionDark: isRed
        ? { color: skin.redDark, roughness: 0.84, metalness: skin.redMetalness * 0.6 }
        : { color: skin.blackDark, roughness: 0.82, metalness: skin.blackMetalness * 0.6 },
      Mat_ArmorGold: isRed
        ? { color: skin.redGold, roughness: 0.4, metalness: 0.72 }
        : { color: skin.blackGold, roughness: 0.42, metalness: 0.72 },
      Mat_DarkIron: { color: '#333942', roughness: 0.56, metalness: 0.52 },
      Mat_BladeSteel: { color: '#dce4ec', roughness: 0.26, metalness: 0.86 },
      Mat_Skin: { color: '#dfa680', roughness: 0.88, metalness: 0.0 },
      Mat_HairDark: { color: '#221a17', roughness: 0.92, metalness: 0.0 },
      Mat_WoodPole: { color: '#8f5e36', roughness: 0.88, metalness: 0.0 },
      Mat_Leather: { color: '#472f20', roughness: 0.9, metalness: 0.0 },
      Mat_HorseCoat: isRed
        ? { color: '#854c2b', roughness: 0.85, metalness: 0.0 }
        : { color: '#46352c', roughness: 0.85, metalness: 0.0 },
      Mat_HorseMane: { color: '#241812', roughness: 0.92, metalness: 0.0 },
    };

    clone.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        const hasCol = Boolean(child.geometry.attributes.color);

        const applySlotMat = (orig: THREE.Material): THREE.Material => {
          const mName = orig.name || '';
          if (mName.includes('Mat_BannerCloth') || child.name.includes('BannerCloth')) {
            const bKey = `banner_${faction}_${type}`;
            let bMat = this.sharedBannerMatCache.get(bKey);
            if (!bMat) {
              bMat = new THREE.MeshStandardMaterial({
                map: bannerTex,
                roughness: 0.88,
                metalness: 0.02,
                flatShading: true,
                side: THREE.DoubleSide,
              });
              this.sharedBannerMatCache.set(bKey, bMat);
            }
            return bMat;
          }

          const baseKey = Object.keys(factionColors).find((k) => mName.startsWith(k)) || mName;
          const globalKey = `${this.currentArmySkin}_${faction}_${baseKey}_${hasCol ? 1 : 0}`;
          let cached = this.sharedUnitMatCache.get(globalKey);
          if (!cached) {
            const spec = factionColors[baseKey] || {
              color: '#888888',
              roughness: 0.85,
              metalness: 0.05,
            };
            cached = new THREE.MeshStandardMaterial({
              color: new THREE.Color(spec.color),
              roughness: spec.roughness,
              metalness: spec.metalness,
            });
            applyStylizedCavityShader(cached, {
              aoStrength: 0.42,
              cavityStrength: 0.25,
              gradStrength: 0.16,
              hasVertexChannels: hasCol,
            });
            this.sharedUnitMatCache.set(globalKey, cached);
          }
          return cached;
        };

        if (Array.isArray(child.material)) {
          child.material = child.material.map(applySlotMat);
        } else if (child.material) {
          child.material = applySlotMat(child.material);
        }
      }
    });

    wrapper.add(clone);

    // Build (or reuse cached) single-draw-call merged body geometry for idle state (cuts 26 meshes -> 1 mesh!)
    const mergeKey = `${this.currentArmySkin}_${faction}_${type}`;
    const bannerPivNode = clone.getObjectByName(`Unit_${type}_BannerPivot`);
    const isInsideBanner = (obj: THREE.Object3D): boolean => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (cur === bannerPivNode) return true;
        cur = cur.parent;
      }
      return false;
    };

    const articulatedBodyMeshes: THREE.Mesh[] = [];
    clone.traverse((child) => {
      if (child instanceof THREE.Mesh && !isInsideBanner(child)) {
        articulatedBodyMeshes.push(child);
      }
    });

    let mergedGeo = this.mergedUnitGeoCache.get(mergeKey);
    if (!mergedGeo && articulatedBodyMeshes.length > 0) {
      clone.updateMatrixWorld(true);
      mergedGeo = this.buildMergedUnitBodyGeometry(articulatedBodyMeshes);
      this.mergedUnitGeoCache.set(mergeKey, mergedGeo);
    }

    if (mergedGeo) {
      const mergedBodyMesh = new THREE.Mesh(mergedGeo, this.uberUnitBodyMat);
      mergedBodyMesh.name = 'MergedIdleBody';
      mergedBodyMesh.castShadow = true;
      mergedBodyMesh.receiveShadow = true;
      wrapper.add(mergedBodyMesh);

      // Hide individual articulated sub-meshes while idle; enable on-demand when marching/attacking!
      for (const m of articulatedBodyMeshes) {
        m.visible = false;
      }
    }
    wrapper.userData.articulatedBodyMeshes = articulatedBodyMeshes;

    const proxy = new THREE.Mesh(this.sharedProxyGeo, this.sharedProxyMat);
    proxy.position.y = 0.62;
    proxy.name = 'HitProxy';
    wrapper.add(proxy);

    return wrapper;
  }

  private buildMergedUnitBodyGeometry(meshes: THREE.Mesh[]): THREE.BufferGeometry {
    let totalVerts = 0;
    for (const m of meshes) {
      const idx = m.geometry.index;
      totalVerts += idx ? idx.count : m.geometry.attributes.position.count;
    }

    const posArr = new Float32Array(totalVerts * 3);
    const colArr = new Float32Array(totalVerts * 3);
    const albArr = new Float32Array(totalVerts * 3);
    const pbrArr = new Float32Array(totalVerts * 2);

    const tmpV = new THREE.Vector3();
    let offset = 0;

    for (const m of meshes) {
      const geo = m.geometry;
      const posAttr = geo.attributes.position;
      const colAttr = geo.attributes.color;
      const idxAttr = geo.index;
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
      const cr = mat?.color?.r ?? 0.6;
      const cg = mat?.color?.g ?? 0.6;
      const cb = mat?.color?.b ?? 0.6;
      const rough = mat?.roughness ?? 0.85;
      const metal = mat?.metalness ?? 0.05;

      const count = idxAttr ? idxAttr.count : posAttr.count;
      for (let i = 0; i < count; i++) {
        const vi = idxAttr ? idxAttr.getX(i) : i;
        tmpV.fromBufferAttribute(posAttr, vi).applyMatrix4(m.matrixWorld);

        const p3 = (offset + i) * 3;
        const p2 = (offset + i) * 2;
        posArr[p3] = tmpV.x;
        posArr[p3 + 1] = tmpV.y;
        posArr[p3 + 2] = tmpV.z;

        if (colAttr) {
          colArr[p3] = colAttr.getX(vi);
          colArr[p3 + 1] = colAttr.getY(vi);
          colArr[p3 + 2] = colAttr.getZ(vi);
        } else {
          colArr[p3] = 1.0;
          colArr[p3 + 1] = 0.0;
          colArr[p3 + 2] = 0.6;
        }

        albArr[p3] = cr;
        albArr[p3 + 1] = cg;
        albArr[p3 + 2] = cb;

        pbrArr[p2] = rough;
        pbrArr[p2 + 1] = metal;
      }
      offset += count;
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    merged.setAttribute('aAlbedo', new THREE.BufferAttribute(albArr, 3));
    merged.setAttribute('aPbr', new THREE.BufferAttribute(pbrArr, 2));
    merged.computeVertexNormals();
    merged.computeBoundingSphere();
    return merged;
  }

  private setActorArticulated(actor: UnitActor, articulated: boolean): void {
    if (actor.mergedBodyMesh) {
      actor.mergedBodyMesh.visible = !articulated;
    }
    for (const m of actor.articulatedBodyMeshes) {
      m.visible = articulated;
    }
  }

  public cancelActiveAnimations(): void {
    this.syncEpoch++;
    for (const cancel of Array.from(this.activeTweenCancels)) {
      cancel();
    }
    this.activeTweenCancels.clear();
    this.vfx.cancelTransientEffects();
  }

  public isSyncedWithPieces(pieces: Piece[]): boolean {
    if (this.actors.size !== pieces.length || this.unitHitProxies.length !== pieces.length) {
      return false;
    }
    for (const p of pieces) {
      const act = this.actors.get(p.id);
      if (!act || act.file !== p.file || act.rank !== p.rank) {
        return false;
      }
    }
    return true;
  }

  public syncPieces(pieces: Piece[]): void {
    this.cancelActiveAnimations();
    this.currentPiecesSnapshot = pieces.map((p) => ({ ...p }));
    this.hoverRing.visible = false;
    for (const actor of this.actors.values()) {
      this.unitsGroup.remove(actor.root);
    }
    this.actors.clear();
    this.unitHitProxies = [];
    for (const c of this.corpses) {
      this.unitsGroup.remove(c.root);
    }
    this.corpses = [];

    for (const p of pieces) {
      this.spawnActor(p);
    }
  }

  private spawnActor(p: Piece): UnitActor {
    const root = this.instantiateUnitMesh(p.faction, p.type);
    const [wx, , wz] = boardToWorld(p.file, p.rank);
    root.position.set(wx, 0, wz);

    const baseYaw = p.faction === 'red' ? Math.PI : 0;
    root.rotation.y = baseYaw;
    root.userData.pieceId = p.id;
    const hitProxy = root.getObjectByName('HitProxy');
    if (hitProxy) {
      hitProxy.userData.pieceId = p.id;
      this.unitHitProxies.push(hitProxy);
    }

    const findSub = (suffix: string): THREE.Object3D | null => {
      let found: THREE.Object3D | null = null;
      root.traverse((o) => {
        if (!found && o.name.includes(suffix)) found = o;
      });
      return found;
    };

    const horseLegs: THREE.Object3D[] = [];
    for (const hl of [
      'HorseLegFL_Pivot',
      'HorseLegFR_Pivot',
      'HorseLegBL_Pivot',
      'HorseLegBR_Pivot',
    ]) {
      const n = findSub(hl);
      if (n) horseLegs.push(n);
    }

    const wheels: THREE.Object3D[] = [];
    for (const wl of ['WheelL_Pivot', 'WheelR_Pivot']) {
      const n = findSub(wl);
      if (n) wheels.push(n);
    }

    this.unitsGroup.add(root);

    const actor: UnitActor = {
      pieceId: p.id,
      type: p.type,
      faction: p.faction,
      file: p.file,
      rank: p.rank,
      root,
      bodyPivot: findSub('BodyPivot'),
      headPivot: findSub('HeadPivot'),
      armRPivot: findSub('ArmR_Pivot'),
      armLPivot: findSub('ArmL_Pivot'),
      legLPivot: findSub('LegL_Pivot'),
      legRPivot: findSub('LegR_Pivot'),
      bannerPivot: findSub('BannerPivot'),
      horseBodyPivot: findSub('HorseBodyPivot'),
      horseNeckPivot: findSub('NeckPivot'),
      horseLegs,
      carriagePivot: findSub('CarriagePivot'),
      barrelPivot: findSub('CannonBarrel_Pivot'),
      wheels,
      mergedBodyMesh: (root.getObjectByName('MergedIdleBody') as THREE.Mesh) || null,
      articulatedBodyMeshes: (root.userData.articulatedBodyMeshes as THREE.Mesh[]) || [],
      phaseOffset: Math.random() * Math.PI * 2,
      baseYaw,
      isAnimating: false,
    };

    this.actors.set(p.id, actor);
    return actor;
  }

  public worldToScreen(worldPos: THREE.Vector3): { x: number; y: number } {
    const v = worldPos.clone().project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
    };
  }

  public triggerCameraShake(strength = 0.22): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, strength);
  }

  public async animateMove(
    move: XiangqiMove,
    callbacks: {
      onStepSound?: (isHorse: boolean) => void;
      onCannonFireSound?: () => void;
      onCannonHitSound?: () => void;
      onMeleeHitSound?: () => void;
      onCallout?: (worldPos: THREE.Vector3, text: string) => void;
    } = {}
  ): Promise<void> {
    const epoch = this.syncEpoch;
    const actor = this.actors.get(move.pieceId);
    if (!actor) return;

    actor.isAnimating = true;
    this.setActorArticulated(actor, true);
    const startPos = actor.root.position.clone();
    startPos.y = 0;
    const endPos = new THREE.Vector3(...boardToWorld(move.to.file, move.to.rank));
    const delta = endPos.clone().sub(startPos);
    delta.y = 0;
    const knockDir = delta.lengthSq() > 1e-6 ? delta.clone().normalize() : new THREE.Vector3(0, 0, 1);
    const moveYaw = Math.atan2(delta.x, delta.z);
    const victim = move.captured ? this.actors.get(move.captured.id) : undefined;

    let restoreCam: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
    try {
      if (this.killCamEnabled && move.captured && !this.isInspecting && !this.isTitleHubOrbit) {
        restoreCam = {
          pos: this.camTween ? this.camTween.toPos.clone() : this.camera.position.clone(),
          target: this.camTween ? this.camTween.toTarget.clone() : this.controls.target.clone(),
        };
        const focusMid = startPos.clone().lerp(endPos, 0.68);
        const camOffset = restoreCam.pos
          .clone()
          .sub(restoreCam.target)
          .normalize()
          .multiplyScalar(15.5);
        this.tweenCameraTo(focusMid.clone().add(camOffset), focusMid, 0.34);
      }

      if (move.pieceType === 'cannon' && move.captured && move.screenCoord) {
        actor.root.rotation.y = moveYaw;

        await this.runTween(0.24, (u) => {
          if (epoch !== this.syncEpoch) return;
          if (actor.barrelPivot) {
            actor.barrelPivot.rotation.x = THREE.MathUtils.lerp(-0.16, -0.58, u);
          }
          if (actor.armLPivot) {
            actor.armLPivot.rotation.x = -0.65 * u;
          }
        });
        if (epoch !== this.syncEpoch) return;

        callbacks.onCannonFireSound?.();
        callbacks.onCallout?.(startPos.clone().add(new THREE.Vector3(0, 1.45, 0)), '隔山轰击！');
        this.triggerCameraShake(0.2);

        void this.runTween(0.32, (u) => {
          if (epoch !== this.syncEpoch) return;
          const kick = Math.sin(u * Math.PI) * 0.24;
          if (actor.carriagePivot) {
            actor.carriagePivot.position.z = -kick;
          }
          for (const w of actor.wheels) {
            w.rotation.x = -kick * 4.5;
          }
        });

        const muzzlePos = startPos
          .clone()
          .add(new THREE.Vector3(Math.sin(moveYaw) * 0.35, 0.38, Math.cos(moveYaw) * 0.35));

        await this.vfx.playCannonBombardment(muzzlePos, endPos, 0.62, () => {
          if (epoch !== this.syncEpoch) return;
          callbacks.onCannonHitSound?.();
          this.triggerCameraShake(0.36);
          if (victim) {
            this.launchKnockbackCorpse(victim, knockDir);
          }
        });
        if (epoch !== this.syncEpoch) return;

        if (actor.barrelPivot) actor.barrelPivot.rotation.x = -0.16;
        await this.marchActorAlong(actor, startPos, endPos, moveYaw, 0.44, callbacks.onStepSound);
        if (epoch !== this.syncEpoch) return;
      } else {
        const stopPos = victim
          ? endPos.clone().sub(knockDir.clone().multiplyScalar(0.58))
          : endPos;
        const dist = startPos.distanceTo(stopPos);
        const marchDur = Math.min(0.68, Math.max(0.24, dist * 0.11));

        if (move.pieceType === 'horse' && victim) {
          callbacks.onCallout?.(startPos.clone().add(new THREE.Vector3(0, 1.5, 0)), '铁骑破阵！');
        } else if (move.pieceType === 'chariot' && victim) {
          callbacks.onCallout?.(startPos.clone().add(new THREE.Vector3(0, 1.45, 0)), '战车冲锋！');
        }

        await this.marchActorAlong(actor, startPos, stopPos, moveYaw, marchDur, callbacks.onStepSound);
        if (epoch !== this.syncEpoch) return;

        if (victim) {
          await this.performMeleeStrike(actor, victim, endPos, moveYaw, knockDir, () => {
            if (epoch !== this.syncEpoch) return;
            callbacks.onMeleeHitSound?.();
          });
          if (epoch !== this.syncEpoch) return;
          await this.marchActorAlong(actor, stopPos, endPos, moveYaw, 0.16);
          if (epoch !== this.syncEpoch) return;
        }
      }

      const targetYaw = actor.baseYaw;
      const startYaw = actor.root.rotation.y;
      await this.runTween(0.18, (u) => {
        if (epoch !== this.syncEpoch) return;
        actor.root.rotation.y = lerpAngle(startYaw, targetYaw, u);
      });
      if (epoch !== this.syncEpoch) return;

      actor.file = move.to.file;
      actor.rank = move.to.rank;

      // Keep internal snapshot coordinates up to date for skin hot-swapping!
      this.currentPiecesSnapshot = this.currentPiecesSnapshot.filter(
        (p) => p.id !== move.captured?.id
      );
      const snap = this.currentPiecesSnapshot.find((p) => p.id === move.pieceId);
      if (snap) {
        snap.file = move.to.file;
        snap.rank = move.to.rank;
      }

      if (restoreCam && !this.isInspecting && !this.isTitleHubOrbit) {
        await this.waitCancellable(200);
        if (epoch === this.syncEpoch && !this.isInspecting && !this.isTitleHubOrbit) {
          this.tweenCameraTo(restoreCam.pos, restoreCam.target, 0.42);
        }
      }
    } finally {
      if (epoch === this.syncEpoch && this.actors.get(actor.pieceId) === actor) {
        actor.isAnimating = false;
        this.resetActorLimbs(actor);
        this.setActorArticulated(actor, false);
      }
    }
  }

  private async marchActorAlong(
    actor: UnitActor,
    from: THREE.Vector3,
    to: THREE.Vector3,
    yaw: number,
    duration: number,
    onStep?: (isHorse: boolean) => void
  ): Promise<void> {
    actor.root.rotation.y = yaw;
    const crossesRiver = (from.z > 0 && to.z < 0) || (from.z < 0 && to.z > 0);
    let splashed = false;
    let lastStepIdx = -1;

    await this.runTween(duration, (u) => {
      const eased = easeInOutQuad(u);
      actor.root.position.lerpVectors(from, to, eased);

      if (crossesRiver) {
        actor.root.position.y = Math.sin(u * Math.PI) * 0.42;
        if (!splashed && u > 0.46) {
          splashed = true;
          const isLava = MAP_THEMES[this.currentMap].isLavaRiver;
          this.vfx.spawnDustOrSplash(
            new THREE.Vector3(actor.root.position.x, -0.15, 0),
            !isLava
          );
        }
      } else {
        actor.root.position.y = Math.abs(Math.sin(u * Math.PI * 4)) * 0.045;
      }

      const stepIdx = Math.floor(u * 3);
      if (stepIdx > lastStepIdx && u < 0.92) {
        lastStepIdx = stepIdx;
        onStep?.(actor.type === 'horse');
        if (actor.type === 'horse' || actor.type === 'chariot') {
          this.vfx.spawnDustOrSplash(actor.root.position, false);
        }
      }

      const stride = Math.sin(u * Math.PI * 6);
      if (actor.type === 'horse') {
        if (actor.horseBodyPivot) {
          actor.horseBodyPivot.rotation.x = Math.sin(u * Math.PI * 6) * 0.12;
        }
        actor.horseLegs.forEach((leg, idx) => {
          const sign = idx === 0 || idx === 3 ? 1 : -1;
          leg.rotation.x = stride * 0.52 * sign;
        });
      } else if (actor.type === 'cannon') {
        for (const w of actor.wheels) {
          w.rotation.x += 0.24;
        }
        if (actor.legLPivot) actor.legLPivot.rotation.x = stride * 0.45;
        if (actor.legRPivot) actor.legRPivot.rotation.x = -stride * 0.45;
      } else {
        if (actor.legLPivot) actor.legLPivot.rotation.x = stride * 0.52;
        if (actor.legRPivot) actor.legRPivot.rotation.x = -stride * 0.52;
        if (actor.armRPivot) actor.armRPivot.rotation.x = -stride * 0.3;
        if (actor.armLPivot) actor.armLPivot.rotation.x = stride * 0.3;
      }
    });
    actor.root.position.copy(to);
    actor.root.position.y = 0;
  }

  private async performMeleeStrike(
    attacker: UnitActor,
    victim: UnitActor,
    impactPos: THREE.Vector3,
    yaw: number,
    knockDir: THREE.Vector3,
    onHitSound: () => void
  ): Promise<void> {
    await this.runTween(0.15, (u) => {
      if (attacker.type === 'horse' && attacker.horseBodyPivot) {
        attacker.horseBodyPivot.rotation.x = -0.36 * u;
      }
      if (attacker.armRPivot) {
        attacker.armRPivot.rotation.x = -1.15 * u;
      }
      if (attacker.type === 'advisor' && attacker.armLPivot) {
        attacker.armLPivot.rotation.x = -1.05 * u;
      }
    });

    onHitSound();
    this.vfx.spawnMeleeSlash(impactPos, yaw, attacker.faction === 'red');
    this.triggerCameraShake(0.24);
    this.launchKnockbackCorpse(victim, knockDir);

    await this.runTween(0.18, (u) => {
      if (attacker.type === 'horse' && attacker.horseBodyPivot) {
        attacker.horseBodyPivot.rotation.x = THREE.MathUtils.lerp(-0.36, 0.08, u);
      }
      if (attacker.armRPivot) {
        attacker.armRPivot.rotation.x = THREE.MathUtils.lerp(-1.15, 0.65, u);
      }
      if (attacker.type === 'advisor' && attacker.armLPivot) {
        attacker.armLPivot.rotation.x = THREE.MathUtils.lerp(-1.05, 0.58, u);
      }
    });
  }

  private launchKnockbackCorpse(victim: UnitActor, dir: THREE.Vector3): void {
    // Guard against stale animations deleting a newly respawned piece with the same pieceId
    if (this.actors.get(victim.pieceId) !== victim) return;
    this.actors.delete(victim.pieceId);
    const proxy = victim.root.getObjectByName('HitProxy');
    if (proxy) {
      victim.root.remove(proxy);
      const idx = this.unitHitProxies.indexOf(proxy);
      if (idx !== -1) this.unitHitProxies.splice(idx, 1);
    }

    this.corpses.push({
      root: victim.root,
      vel: new THREE.Vector3(dir.x * 4.4, 4.6, dir.z * 4.4),
      rotVel: new THREE.Vector3(
        (Math.random() - 0.5) * 9 + 4,
        (Math.random() - 0.5) * 7,
        (Math.random() - 0.5) * 9
      ),
      age: 0,
      maxAge: 1.05,
    });
  }

  private resetActorLimbs(a: UnitActor): void {
    if (a.armRPivot) a.armRPivot.rotation.x = 0;
    if (a.armLPivot) a.armLPivot.rotation.x = 0;
    if (a.legLPivot) a.legLPivot.rotation.x = 0;
    if (a.legRPivot) a.legRPivot.rotation.x = 0;
    if (a.horseBodyPivot) a.horseBodyPivot.rotation.x = 0;
    for (const hl of a.horseLegs) hl.rotation.x = 0;
    if (a.carriagePivot) a.carriagePivot.position.z = 0;
  }

  public applyMap(mapId: MapId): void {
    this.currentMap = mapId;
    const cfg = this.worldEnv.applyMapTheme(mapId, this.scene);

    this.sunLight.color.set(cfg.sunColor);
    this.sunLight.intensity = cfg.sunIntensity;
    this.hemiLight.color.set(cfg.hemiSky);
    this.hemiLight.groundColor.set(cfg.hemiGround);
    this.hemiLight.intensity = cfg.hemiIntensity;
    this.rimLight.color.set(cfg.rimColor);
    this.rimLight.intensity = cfg.rimIntensity;

    // Toggle default watchtowers & forest trees so Map-Specific 3D Landmarks take center stage!
    for (const wt of this.defaultWatchtowerObjs) {
      wt.visible = cfg.showDefaultWatchtowers;
    }
    for (const tr of this.defaultTreeObjs) {
      tr.visible = cfg.showDefaultTrees;
    }

    for (const [matKey, hex] of Object.entries(cfg.materials)) {
      const mat = this.terrainMaterials.get(matKey);
      if (mat) {
        mat.color.set(hex);
      }
    }

    // Molten glowing lava river on Volcanic Citadel!
    const waterMat = this.terrainMaterials.get('Mat_WaterSurface');
    if (waterMat) {
      if (cfg.isLavaRiver) {
        waterMat.emissive.set('#ff3d00');
        waterMat.emissiveIntensity = 1.9;
        waterMat.opacity = 0.96;
      } else {
        waterMat.emissive.set('#000000');
        waterMat.emissiveIntensity = 0.0;
        waterMat.opacity = 0.82;
      }
    }
    const grooveMat = this.terrainMaterials.get('Mat_BoardGroove');
    if (grooveMat) {
      if (cfg.isLavaRiver) {
        grooveMat.emissive.set('#ff4d00');
        grooveMat.emissiveIntensity = 0.55;
      } else {
        grooveMat.emissive.set('#000000');
        grooveMat.emissiveIntensity = 0.0;
      }
    }

    this.vfx.rebuildWeatherParticles(cfg);
  }

  public isPortraitViewport(): boolean {
    return window.innerWidth < window.innerHeight * 0.92;
  }

  private getResponsiveFov(): number {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    return aspect < 0.85 ? 26.5 : 23.5;
  }

  /**
   * Computes an aspect-ratio adaptive camera position so the entire floating mesa & 9x10 chessboard
   * fit 100% cleanly without horizontal clipping on narrow mobile portrait screens (e.g. 390x844)!
   */
  private computeFramedPose(
    rawOffset: THREE.Vector3,
    baseLook: THREE.Vector3,
    minHorizSpan: number,
    portraitYShift = 0
  ): { pos: THREE.Vector3; look: THREE.Vector3 } {
    this.camera.fov = this.getResponsiveFov();
    this.camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera.updateProjectionMatrix();

    const halfTanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const halfTanH = Math.max(0.05, halfTanV * this.camera.aspect);
    const baseDist = rawOffset.length();
    const reqHorizDist = (minHorizSpan * 0.5) / halfTanH;
    const finalDist = Math.max(baseDist, reqHorizDist);

    const look = baseLook.clone();
    if (this.isPortraitViewport() && portraitYShift !== 0) {
      look.y += portraitYShift;
    }

    const pos = look.clone().add(rawOffset.clone().normalize().multiplyScalar(finalDist));
    return { pos, look };
  }

  public configureTouchControls(mode: 'hub_or_free' | 'battle_locked'): void {
    if (mode === 'battle_locked') {
      this.battleFreeTouchOrbit = false;
      // Single-finger touch is dedicated exclusively to zero-misclick piece tapping;
      // Two-finger pinch/twist still zooms & rotates smoothly!
      this.controls.touches.ONE = -1 as unknown as THREE.TOUCH;
      this.controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
    } else {
      this.controls.touches.ONE = THREE.TOUCH.ROTATE;
      this.controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
    }
  }

  public setCameraPreset(preset: CameraPreset, instant = false): void {
    if (this.isInspecting) this.closeUnitInspector();
    this.isTitleHubOrbit = false;
    this.activeCameraPreset = preset;

    const specs: Record<
      CameraPreset,
      { offset: THREE.Vector3; look: THREE.Vector3; minSpan: number }
    > = {
      diorama: {
        offset: new THREE.Vector3(19.6, 17.8, 20.6),
        look: new THREE.Vector3(0, -0.45, 0),
        minSpan: 15.2,
      },
      red: {
        // 3D Pitched South-North Tactical View (Red bottom, Black top, rich 3D unit & waterfall relief!)
        offset: new THREE.Vector3(0, 22.8, 25.4),
        look: new THREE.Vector3(0, -0.25, -0.15),
        minSpan: 11.9,
      },
      top: {
        offset: new THREE.Vector3(0, 31.0, 3.8),
        look: new THREE.Vector3(0, 0, 0),
        minSpan: 11.4,
      },
      black: {
        offset: new THREE.Vector3(0, 22.8, -25.4),
        look: new THREE.Vector3(0, -0.25, 0.15),
        minSpan: 11.9,
      },
    };

    const s = specs[preset];
    const framed = this.computeFramedPose(s.offset, s.look, s.minSpan, -0.18);
    if (instant) {
      this.camTween = null;
      this.camera.position.copy(framed.pos);
      this.controls.target.copy(framed.look);
      this.controls.update();
    } else {
      this.tweenCameraTo(framed.pos, framed.look, 0.52);
    }
  }

  public enterTitleHubCamera(withIntroSwoop = false): void {
    if (this.isInspecting) this.closeUnitInspector();
    this.isTitleHubOrbit = true;
    this.configureTouchControls('hub_or_free');

    const framed = this.computeFramedPose(
      new THREE.Vector3(20.5, 16.4, 21.5),
      new THREE.Vector3(0, -0.55, 0),
      15.6,
      -0.35
    );

    if (withIntroSwoop) {
      this.camera.position.copy(framed.pos).multiplyScalar(1.22).add(new THREE.Vector3(0, 6.5, 0));
      this.controls.target.copy(framed.look).add(new THREE.Vector3(0, 1.4, 0));
      this.controls.update();
      this.tweenCameraTo(framed.pos, framed.look, 1.05);
    } else {
      this.tweenCameraTo(framed.pos, framed.look, 0.68);
    }
  }

  public openUnitInspector(faction: Faction, type: PieceType): void {
    if (!this.isInspecting) {
      this.savedCamPos.copy(this.camera.position);
      this.savedCamTarget.copy(this.controls.target);
      this.isInspecting = true;
    }

    this.boardGroup.visible = false;
    this.unitsGroup.visible = false;
    this.vfx.root.visible = false;
    this.worldEnv.landmarksGroup.visible = false;
    this.worldEnv.panoramasGroup.visible = false;
    this.worldEnv.cloudsGroup.visible = false;
    this.showcaseGroup.visible = true;

    while (this.showcaseGroup.children.length > 0) {
      this.showcaseGroup.remove(this.showcaseGroup.children[0]);
    }

    const pedGeo = new THREE.CylinderGeometry(0.68, 0.8, 0.14, 8);
    const pedMat = new THREE.MeshStandardMaterial({
      color: 0x384b59,
      roughness: 0.88,
      flatShading: true,
    });
    const ped = new THREE.Mesh(pedGeo, pedMat);
    ped.position.y = -0.07;
    ped.receiveShadow = true;
    this.showcaseGroup.add(ped);

    const rimGeo = new THREE.RingGeometry(0.58, 0.64, 8);
    rimGeo.rotateX(-Math.PI * 0.5);
    const rimMat = new THREE.MeshBasicMaterial({
      color: faction === 'red' ? 0xe5b254 : 0x7aa6cc,
      side: THREE.DoubleSide,
    });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.y = 0.004;
    this.showcaseGroup.add(rim);

    const unit = this.instantiateUnitMesh(faction, type);
    unit.rotation.y = -0.42;
    this.showcaseGroup.add(unit);
    this.showcaseUnitObj = unit;

    this.camTween = null;
    this.camera.position.set(2.75, 2.15, 4.85);
    this.controls.target.set(0, 0.72, 0);
    this.controls.minDistance = 2.4;
    this.controls.maxDistance = 8.5;
    this.controls.update();
  }

  public closeUnitInspector(): void {
    if (!this.isInspecting) return;
    this.isInspecting = false;
    this.showcaseGroup.visible = false;
    this.showcaseUnitObj = null;

    this.boardGroup.visible = true;
    this.unitsGroup.visible = true;
    this.vfx.root.visible = true;
    this.worldEnv.landmarksGroup.visible = true;
    this.worldEnv.panoramasGroup.visible = true;
    this.worldEnv.cloudsGroup.visible = true;

    this.controls.minDistance = 8.5;
    this.controls.maxDistance = 84.0;
    this.camera.position.copy(this.savedCamPos);
    this.controls.target.copy(this.savedCamTarget);
    this.controls.update();
  }

  private tweenCameraTo(toPos: THREE.Vector3, toTarget: THREE.Vector3, duration: number): void {
    this.camTween = {
      fromPos: this.camera.position.clone(),
      toPos: toPos.clone(),
      fromTarget: this.controls.target.clone(),
      toTarget: toTarget.clone(),
      elapsed: 0,
      duration,
    };
  }

  private waitCancellable(ms: number): Promise<void> {
    return new Promise((resolve) => {
      let done = false;
      const timer = window.setTimeout(() => finish(), ms);
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.activeTweenCancels.delete(finish);
        resolve();
      };
      this.activeTweenCancels.add(finish);
    });
  }

  private runTween(durationSec: number, onUpdate: (u: number) => void): Promise<void> {
    return new Promise((resolve) => {
      let elapsed = 0;
      let prev = performance.now();
      let rafId = 0;
      let settled = false;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        this.activeTweenCancels.delete(finish);
        resolve();
      };

      this.activeTweenCancels.add(finish);

      const step = () => {
        if (settled) return;
        try {
          const now = performance.now();
          const dt = Math.max(0, Math.min(0.05, (now - prev) / 1000));
          prev = now;
          elapsed += dt;
          const u = Math.min(1.0, elapsed / Math.max(0.001, durationSec));
          onUpdate(u);
          if (u < 1.0) {
            rafId = requestAnimationFrame(step);
          } else {
            finish();
          }
        } catch (err) {
          console.error('Tween update error:', err);
          finish();
        }
      };
      rafId = requestAnimationFrame(step);
    });
  }

  private bindInputEvents(): void {
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = Math.max(1, window.innerHeight);
      this.camera.fov = this.getResponsiveFov();
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.composer.setSize(w, h);

      if (!this.isInspecting) {
        if (this.isTitleHubOrbit) {
          this.enterTitleHubCamera(false);
        } else {
          this.setCameraPreset(this.activeCameraPreset, false);
        }
      }
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.pointerDownPos.set(e.clientX, e.clientY);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.isInspecting || this.isTitleHubOrbit) {
        this.hoverRing.visible = false;
        return;
      }
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      if (this.pointerMovePending) return;
      this.pointerMovePending = true;
      requestAnimationFrame(() => {
        this.pointerMovePending = false;
        if (this.isInspecting || this.isTitleHubOrbit) return;
        const coord = this.pickBoardCoord(this.lastPointerX, this.lastPointerY);
        if (coord) {
          const [wx, , wz] = boardToWorld(coord.file, coord.rank);
          this.hoverRing.position.set(wx, 0.016, wz);
          this.hoverRing.visible = true;
          this.canvas.style.cursor = 'pointer';
        } else {
          this.hoverRing.visible = false;
          this.canvas.style.cursor = 'grab';
        }
      });
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (e.button !== 0 || this.isInspecting || this.isTitleHubOrbit) return;
      const dist = Math.hypot(
        e.clientX - this.pointerDownPos.x,
        e.clientY - this.pointerDownPos.y
      );
      // Generous 18px touch tolerance on mobile so natural thumb taps never drop!
      const maxTapDrift = e.pointerType === 'touch' ? 18 : 8;
      if (dist > maxTapDrift) return;

      const coord = this.pickBoardCoord(e.clientX, e.clientY);
      if (coord) {
        this.onCellClicked?.(coord);
      }
    });
  }

  private pickBoardCoord(clientX: number, clientY: number): Coord | null {
    this.tmpNdc.set(
      (clientX / window.innerWidth) * 2 - 1,
      -(clientY / window.innerHeight) * 2 + 1
    );
    this.raycaster.setFromCamera(this.tmpNdc, this.camera);

    // Fast raycast ONLY against 32 lightweight 8-sided HitProxy cylinders (300x faster than 45k armor triangles!)
    const hitUnits = this.raycaster.intersectObjects(this.unitHitProxies, false);
    if (hitUnits.length > 0) {
      const pid = hitUnits[0].object.userData?.pieceId;
      if (pid) {
        const act = this.actors.get(pid);
        if (act) return { file: act.file, rank: act.rank };
      }
    }

    const hitTiles = this.raycaster.intersectObjects(this.hitboxesGroup.children, false);
    if (hitTiles.length > 0) {
      return hitTiles[0].object.userData.gridCoord as Coord;
    }

    return null;
  }

  public startLoop(): void {
    const tick = () => {
      requestAnimationFrame(tick);
      const rawDt = this.clock.getDelta();
      const dt = Math.min(0.05, rawDt);
      const elapsed = this.clock.elapsedTime;
      this.waterTimeUniform.value = elapsed;

      if (this.camTween) {
        this.camTween.elapsed += dt;
        const u = Math.min(1.0, this.camTween.elapsed / this.camTween.duration);
        const e = easeInOutQuad(u);
        this.camera.position.lerpVectors(this.camTween.fromPos, this.camTween.toPos, e);
        this.controls.target.lerpVectors(this.camTween.fromTarget, this.camTween.toTarget, e);
        if (u >= 1.0) this.camTween = null;
      } else if (this.isTitleHubOrbit && !this.isInspecting) {
        // Gentle cinematic slow orbit around the floating diorama & 360° 3D background panorama!
        this.tmpOrbitOffset.copy(this.camera.position).sub(this.controls.target);
        const rXZ = Math.hypot(this.tmpOrbitOffset.x, this.tmpOrbitOffset.z);
        const ang = Math.atan2(this.tmpOrbitOffset.x, this.tmpOrbitOffset.z) + dt * 0.10;
        this.camera.position.x = this.controls.target.x + Math.sin(ang) * rXZ;
        this.camera.position.z = this.controls.target.z + Math.cos(ang) * rXZ;
      }

      this.controls.update();

      if (this.shakeIntensity > 0.002) {
        this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
        this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;
        this.shakeIntensity *= Math.pow(0.04, dt);
      } else {
        this.shakeIntensity = 0;
      }

      if (this.isInspecting && this.showcaseUnitObj) {
        this.showcaseUnitObj.rotation.y += dt * 0.55;
      }

      for (const s of this.floatingShards) {
        s.obj.position.y = s.basePos.y + Math.sin(elapsed * 1.3 + s.phase) * 0.09;
        s.obj.rotation.y = Math.sin(elapsed * 0.5 + s.phase) * 0.12;
      }
      this.campfireLights.forEach((lt, idx) => {
        lt.intensity =
          3.3 + Math.sin(elapsed * 11.0 + idx * 2.1) * 0.45 + Math.cos(elapsed * 17.0) * 0.25;
      });
      this.campfireFlames.forEach((fl, idx) => {
        const s = 1.0 + Math.sin(elapsed * 13.0 + idx * 1.7) * 0.11;
        fl.scale.set(1.0, s, 1.0);
      });

      const camAzimuth = Math.atan2(
        this.camera.position.x - this.controls.target.x,
        this.camera.position.z - this.controls.target.z
      );

      for (const actor of this.actors.values()) {
        if (!actor.isAnimating) {
          const breathe = Math.sin(elapsed * 2.3 + actor.phaseOffset);
          if (actor.mergedBodyMesh) {
            actor.mergedBodyMesh.scale.y = 1.0 + breathe * 0.011;
          }
          const isSel =
            this.selectedBoardCoord !== null &&
            actor.file === this.selectedBoardCoord.file &&
            actor.rank === this.selectedBoardCoord.rank;
          const targetY = isSel ? 0.145 + Math.sin(elapsed * 5.2) * 0.032 : 0.0;
          actor.root.position.y = THREE.MathUtils.lerp(
            actor.root.position.y,
            targetY,
            Math.min(1, dt * 14.0)
          );
        }

        if (actor.bannerPivot) {
          const localCamAngle = normalizeAngle(camAzimuth - actor.root.rotation.y);
          let readableBias = 0.22;
          if (Math.abs(Math.abs(localCamAngle) - Math.PI * 0.5) < 0.65) {
            readableBias = localCamAngle > 0 ? 0.46 : -0.46;
          }
          const wind = Math.sin(elapsed * 3.1 + actor.phaseOffset) * 0.055;
          actor.bannerPivot.rotation.y = THREE.MathUtils.lerp(
            actor.bannerPivot.rotation.y,
            readableBias + wind,
            dt * 5.0
          );
        }
      }

      for (let i = this.corpses.length - 1; i >= 0; i--) {
        const c = this.corpses[i];
        c.age += dt;
        if (c.age >= c.maxAge) {
          this.unitsGroup.remove(c.root);
          this.corpses.splice(i, 1);
          continue;
        }
        c.vel.y -= 13.5 * dt;
        c.root.position.addScaledVector(c.vel, dt);
        c.root.rotation.x += c.rotVel.x * dt;
        c.root.rotation.y += c.rotVel.y * dt;
        c.root.rotation.z += c.rotVel.z * dt;
        const shrink = Math.max(0.01, 1.0 - Math.max(0, (c.age - 0.65) / 0.4));
        c.root.scale.setScalar(shrink);
      }

      this.worldEnv.update(dt, elapsed);
      this.vfx.update(dt, elapsed);
      this.renderer.info.reset();
      this.composer.render(dt);

      this.fpsFrameAcc += 1;
      this.fpsTimeAcc += Math.max(0.0001, rawDt);
      if (this.fpsTimeAcc >= 0.5) {
        this.currentFps = Math.min(240, Math.round(this.fpsFrameAcc / this.fpsTimeAcc));
        this.currentDrawCalls = this.renderer.info.render.calls;
        this.currentTriangles = this.renderer.info.render.triangles;
        this.fpsFrameAcc = 0;
        this.fpsTimeAcc = 0;
      }
    };

    requestAnimationFrame(tick);
  }
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + normalizeAngle(b - a) * t;
}
