import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

import { DioramaScene } from '../scene/dioramaScene';
import { MAP_ORDER, MapId } from '../scene/mapThemes';
import { applyStylizedCavityShader } from '../scene/stylizedShader';

function lowPolyMat(
  hex: string,
  roughness = 0.55,
  metalness = 0.15,
  emissiveHex?: string,
  emissiveIntensity = 0
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(hex),
    roughness,
    metalness,
    flatShading: true,
    emissive: emissiveHex ? new THREE.Color(emissiveHex) : new THREE.Color(0x000000),
    emissiveIntensity,
  });
  applyStylizedCavityShader(mat, {
    aoStrength: 0.35,
    cavityStrength: 0.28,
    gradStrength: 0.14,
    hasVertexChannels: false,
  });
  return mat;
}

function makeCharSealTexture(char: string, bgHex: string, fgHex: string, rimHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 256, 256);

  // Octagonal inner gold/bronze border
  ctx.strokeStyle = rimHex;
  ctx.lineWidth = 10;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const r = 104;
    const x = 128 + Math.cos(a) * r;
    const y = 128 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();

  ctx.save();
  ctx.translate(128, 128);
  ctx.rotate(-Math.PI / 2);
  ctx.translate(-128, -128);
  ctx.fillStyle = fgHex;
  ctx.font = '900 132px "STKaiti", "Kaiti SC", "Songti SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowOffsetY = 5;
  ctx.shadowBlur = 4;
  ctx.fillText(char, 128, 134);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePlinth(
  topHex: string,
  rimHex: string,
  goldHex = '#f2c55e',
  radius = 0.68,
  slim = false
): THREE.Group {
  const g = new THREE.Group();
  const baseH = slim ? 0.13 : 0.2;
  const topH = slim ? 0.06 : 0.08;
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.94, radius * 1.04, baseH, 8),
    lowPolyMat(rimHex, 0.65, 0.12)
  );
  base.position.y = -baseH * 0.5;
  const top = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.86, radius * 0.94, topH, 8),
    lowPolyMat(topHex, 0.58, 0.12)
  );
  top.position.y = topH * 0.45;
  const trim = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.9, slim ? 0.032 : 0.04, 4, 8),
    lowPolyMat(goldHex, 0.36, 0.55)
  );
  trim.rotation.x = -Math.PI / 2;
  trim.rotation.z = Math.PI / 8;
  trim.position.y = topH * 0.55;
  base.rotation.y = Math.PI / 8;
  top.rotation.y = Math.PI / 8;
  g.add(base, top, trim);
  return g;
}

function buildXiangqiToken3D(isRed: boolean): THREE.Group {
  const g = new THREE.Group();
  const woodMat = lowPolyMat(isRed ? '#8f552b' : '#3d2a1d', 0.68, 0.1);
  const goldMat = lowPolyMat(isRed ? '#f2be54' : '#cfa04e', 0.34, 0.78);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.96, 0.34, 8), woodMat);
  body.rotation.y = Math.PI / 8;

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.86, 0.08, 8), goldMat);
  collar.rotation.y = Math.PI / 8;
  collar.position.y = 0.19;

  const faceTex = makeCharSealTexture(
    isRed ? '帥' : '將',
    isRed ? '#c83223' : '#242d38',
    isRed ? '#fff3d1' : '#f5d99b',
    isRed ? '#f6cb6d' : '#c99b49'
  );
  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    roughness: 0.45,
    metalness: 0.12,
    flatShading: true,
  });
  const face = new THREE.Mesh(new THREE.CylinderGeometry(0.71, 0.73, 0.04, 8), faceMat);
  face.rotation.y = Math.PI / 8;
  face.position.y = 0.235;

  g.add(body, collar, face);
  g.rotation.x = 0.62;
  g.rotation.z = isRed ? -0.14 : 0.14;
  return g;
}

function autoFitCamera(
  root: THREE.Object3D,
  camera: THREE.PerspectiveCamera,
  viewDir: THREE.Vector3,
  fillRatio = 0.84
): void {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 0.2);
  const halfFovRad = THREE.MathUtils.degToRad(camera.fov * 0.5);
  const dist = (maxDim * 0.5) / (Math.tan(halfFovRad) * fillRatio);
  camera.position.copy(center).add(viewDir.clone().normalize().multiplyScalar(dist));
  camera.lookAt(center);
  camera.updateProjectionMatrix();
}

export async function bakeAllRelicsAndWorlds(
  diorama: DioramaScene
): Promise<{ relics: Record<string, string>; worlds: Record<string, string> }> {
  const HI = 512;
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(HI, HI);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;

  const scene = new THREE.Scene();
  // Balanced warm studio IBL: keeps metallic reflections rich while preserving saturated stylized tabletop hues
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.42;
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);

  const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.55);
  keyLight.position.set(-3.4, 5.2, 4.8);
  const fillLight = new THREE.HemisphereLight(0xc2e2ff, 0x6b4528, 0.98);
  const rimLight = new THREE.DirectionalLight(0xffcb66, 1.25);
  rimLight.position.set(4.0, 3.0, -3.5);
  scene.add(keyLight, fillLight, rimLight);

  const stage = new THREE.Group();
  scene.add(stage);

  const downCanvas = document.createElement('canvas');
  const downCtx = downCanvas.getContext('2d')!;

  const snap = (outSize: number): string => {
    renderer.render(scene, camera);
    downCanvas.width = outSize;
    downCanvas.height = outSize;
    downCtx.clearRect(0, 0, outSize, outSize);
    downCtx.imageSmoothingEnabled = true;
    downCtx.imageSmoothingQuality = 'high';
    downCtx.drawImage(renderer.domElement, 0, 0, outSize, outSize);
    return downCanvas.toDataURL('image/webp', 0.92);
  };

  const clearStage = () => {
    while (stage.children.length > 0) {
      stage.remove(stage.children[0]);
    }
  };

  const relics: Record<string, string> = {};

  // 1. mode_campaign: Heroic Red General + Siege Cannon on Slim Sunlit Sandstone-Crimson Base
  {
    clearStage();
    const g = new THREE.Group();
    g.add(makePlinth('#f0d8a8', '#9c3224', '#f2c257', 0.68, true));
    const gen = diorama.createShowcaseUnit('red', 'general', 'classic_crimson');
    const b1 = gen.getObjectByName('Unit_general_BannerPivot');
    if (b1) b1.visible = false;
    gen.scale.setScalar(1.16);
    gen.position.set(-0.2, 0.05, 0.08);
    gen.rotation.y = 0.24;
    const can = diorama.createShowcaseUnit('red', 'cannon', 'classic_crimson');
    const b2 = can.getObjectByName('Unit_cannon_BannerPivot');
    if (b2) b2.visible = false;
    can.scale.setScalar(0.95);
    can.position.set(0.24, 0.05, -0.05);
    can.rotation.y = -0.32;
    g.add(gen, can);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0.2, 0.24, 1.0), 0.92);
    relics['mode_campaign'] = snap(256);
  }

  // 2. mode_puzzles: Standing Tactics Scroll + Jade Seal + 帥 Token on Matching Slim Jade-Sandstone Base
  {
    clearStage();
    const g = new THREE.Group();
    g.add(makePlinth('#f0d8a8', '#257063', '#7ce0c8', 0.68, true));

    const prop = new THREE.Group();
    const bambooMat = lowPolyMat('#d8ad62', 0.55, 0.08);
    const paperMat = lowPolyMat('#fff3d9', 0.72, 0.03);
    const silkMat = lowPolyMat('#cf3928', 0.52, 0.08);
    const jadeMat = lowPolyMat('#36d1b2', 0.28, 0.16, '#1fa68c', 0.35);
    const goldMat = lowPolyMat('#f5c656', 0.34, 0.55);

    const rollL = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.98, 8), bambooMat);
    rollL.rotation.x = Math.PI / 2;
    rollL.position.set(-0.38, 0.02, 0);
    const rollR = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.98, 8), bambooMat);
    rollR.rotation.x = Math.PI / 2;
    rollR.position.set(0.38, 0.02, 0);

    for (const x of [-0.38, 0.38]) {
      for (const z of [-0.51, 0.51]) {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.07, 8), goldMat);
        cap.rotation.x = Math.PI / 2;
        cap.position.set(x, 0.02, z);
        prop.add(cap);
      }
    }
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.06, 0.88), paperMat);
    sheet.position.set(0, -0.01, 0);
    const cord = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.08, 0.1), silkMat);
    cord.position.set(0, 0, 0.14);

    const jadeBlock = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.34), jadeMat);
    jadeBlock.position.set(-0.12, 0.15, -0.08);
    jadeBlock.rotation.y = 0.28;
    const jadeKnob = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), goldMat);
    jadeKnob.position.set(-0.12, 0.32, -0.08);

    const miniToken = buildXiangqiToken3D(true);
    miniToken.scale.setScalar(0.28);
    miniToken.rotation.set(0.16, -0.25, 0.08);
    miniToken.position.set(0.2, 0.11, 0.14);

    prop.add(rollL, rollR, sheet, cord, jadeBlock, jadeKnob, miniToken);
    prop.rotation.set(0.54, -0.28, 0.08);
    prop.position.set(0, 0.44, 0.04);
    g.add(prop);

    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0.14, 0.24, 1.0), 0.92);
    relics['mode_puzzles'] = snap(256);
  }

  // 3. mode_skirmish: Heroic 3D Armored Warhorse Knight on Matching Slim Gold-Sandstone Base
  {
    clearStage();
    const g = new THREE.Group();
    g.add(makePlinth('#f0d8a8', '#9c6618', '#ffd870', 0.68, true));
    const cav = diorama.createShowcaseUnit('red', 'horse', 'imperial_gold');
    const b = cav.getObjectByName('Unit_horse_BannerPivot');
    if (b) b.visible = false;
    cav.scale.setScalar(1.2);
    cav.position.set(0, 0.05, 0);
    cav.rotation.y = 0.56;
    g.add(cav);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0.22, 0.24, 1.0), 0.92);
    relics['mode_skirmish'] = snap(256);
  }

  // 4. mode_online: Red General & Black General Confronting on Matching Slim Azure-Sandstone Base
  {
    clearStage();
    const g = new THREE.Group();
    g.add(makePlinth('#f0d8a8', '#2a5582', '#8cc7ff', 0.68, true));
    const redG = diorama.createShowcaseUnit('red', 'general', 'classic_crimson');
    const rb = redG.getObjectByName('Unit_general_BannerPivot');
    if (rb) rb.visible = false;
    redG.scale.setScalar(1.14);
    redG.position.set(-0.23, 0.05, 0.05);
    redG.rotation.y = 0.42;
    const blkG = diorama.createShowcaseUnit('black', 'general', 'classic_crimson');
    const bb = blkG.getObjectByName('Unit_general_BannerPivot');
    if (bb) bb.visible = false;
    blkG.scale.setScalar(1.14);
    blkG.position.set(0.23, 0.05, 0.05);
    blkG.rotation.y = -0.42;
    const spark = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.16, 0),
      lowPolyMat('#ffe894', 0.24, 0.42, '#ffae2b', 0.9)
    );
    spark.position.set(0, 0.72, 0.22);
    g.add(redG, blkG, spark);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0, 0.24, 1.0), 0.92);
    relics['mode_online'] = snap(256);
  }

  // 5-7. 3 Opponent Commander 3D Bust Portraits (Full unclipped octagonal medal plinth!)
  const renderCommanderBust = (
    faction: 'red' | 'black',
    type: 'soldier' | 'chariot' | 'general',
    skin: 'jade_bronze' | 'classic_crimson' | 'imperial_gold',
    plinthTop: string,
    plinthRim: string
  ): string => {
    clearStage();
    const g = new THREE.Group();
    const plinth = makePlinth(plinthTop, plinthRim, '#f2c157', 0.62);
    plinth.position.y = 0.0;
    const unit = diorama.createShowcaseUnit(faction, type, skin);
    const banner = unit.getObjectByName(`Unit_${type}_BannerPivot`);
    if (banner) banner.visible = false;
    unit.position.set(0, 0.07, 0);
    unit.rotation.y = 0.24;
    g.add(plinth, unit);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0.16, 0.26, 1.0), 0.91);
    return snap(256);
  };

  relics['cmd_recruit'] = renderCommanderBust('black', 'soldier', 'jade_bronze', '#5e9e91', '#2b4744');
  relics['cmd_veteran'] = renderCommanderBust('black', 'chariot', 'classic_crimson', '#c43e2f', '#4a1c17');
  relics['cmd_marshal'] = renderCommanderBust('red', 'general', 'imperial_gold', '#f2bd4b', '#6e4211');

  // 8-9. 3D Beveled Xiangqi Tokens (Red 帥 & Black 將)
  {
    clearStage();
    const tokR = buildXiangqiToken3D(true);
    stage.add(tokR);
    autoFitCamera(tokR, camera, new THREE.Vector3(0, 0.25, 1.0), 0.86);
    relics['token_red'] = snap(192);

    clearStage();
    const tokB = buildXiangqiToken3D(false);
    stage.add(tokB);
    autoFitCamera(tokB, camera, new THREE.Vector3(0, 0.25, 1.0), 0.86);
    relics['token_black'] = snap(192);
  }

  // 10. relic_armory: 3D Sunlit Oak & Iron Treasure Chest with Gold & Jade
  {
    clearStage();
    const g = new THREE.Group();
    const wood = lowPolyMat('#a66335', 0.62, 0.08);
    const iron = lowPolyMat('#434f5e', 0.42, 0.48);
    const gold = lowPolyMat('#ffd15c', 0.3, 0.52, '#d98e16', 0.25);
    const jade = lowPolyMat('#3ce0ba', 0.24, 0.16, '#1cb892', 0.42);

    const box = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.64, 0.82), wood);
    box.position.y = -0.15;
    for (const x of [-0.46, 0.46]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.68, 0.86), iron);
      band.position.set(x, -0.15, 0);
      g.add(band);
    }
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.12), gold);
    lock.position.set(0, -0.05, 0.42);

    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.17, -0.4);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.41, 1.18, 6, 1, false, 0, Math.PI), wood);
    lid.rotation.z = Math.PI / 2;
    lid.rotation.y = Math.PI / 2;
    lid.position.set(0, 0, 0.4);
    lidPivot.add(lid);
    lidPivot.rotation.x = -0.58;

    for (let i = 0; i < 4; i++) {
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), i % 2 === 0 ? gold : jade);
      gem.position.set(-0.3 + i * 0.2, 0.22 + (i % 2) * 0.08, 0.05);
      gem.rotation.set(i * 0.5, i * 0.8, 0);
      g.add(gem);
    }
    g.add(box, lock, lidPivot);
    g.rotation.set(0.28, -0.42, 0);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0, 0.2, 1.0), 0.85);
    relics['relic_armory'] = snap(192);
  }

  // 11. relic_trophy: 3D Sunlit Faceted Golden Merit Trophy Cup
  {
    clearStage();
    const g = new THREE.Group();
    const gold = lowPolyMat('#ffd059', 0.3, 0.54, '#c77e12', 0.2);
    const crimson = lowPolyMat('#e03b2a', 0.42, 0.15);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.24, 8), lowPolyMat('#7d4923', 0.64, 0.08));
    base.position.y = -0.56;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.42, 6), gold);
    stem.position.y = -0.26;
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.26, 0.68, 8), gold);
    cup.position.y = 0.24;
    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.065, 4, 6, Math.PI * 1.15), gold);
      wing.position.set(s * 0.52, 0.26, 0);
      wing.rotation.z = s * -1.4;
      g.add(wing);
    }
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), crimson);
    star.position.set(0, 0.28, 0.46);
    g.add(base, stem, cup, star);
    g.rotation.set(0.18, -0.24, 0);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0, 0.15, 1.0), 0.85);
    relics['relic_trophy'] = snap(192);
  }

  // 12. relic_settings: 3D Sunlit Brass & Jade Mechanical Cogwheel
  {
    clearStage();
    const g = new THREE.Group();
    const bronze = lowPolyMat('#e8b24c', 0.34, 0.5);
    const darkBronze = lowPolyMat('#8f5e24', 0.48, 0.38);
    const jade = lowPolyMat('#3ce0bd', 0.26, 0.16, '#1a9e82', 0.35);

    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.26, 8), bronze);
    wheel.rotation.x = Math.PI / 2;
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.3, 8), darkBronze);
    inner.rotation.x = Math.PI / 2;
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), jade);

    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.26), bronze);
      tooth.position.set(Math.cos(a) * 0.72, Math.sin(a) * 0.72, 0);
      tooth.rotation.z = a;
      g.add(tooth);
    }
    g.add(wheel, inner, core);
    g.rotation.set(0.24, -0.34, 0.15);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0, 0, 1.0), 0.85);
    relics['relic_settings'] = snap(192);
  }

  // 13. relic_menu: 3D Imperial Gold-and-Jade Commander Seal (军机帅印)
  {
    clearStage();
    const g = new THREE.Group();
    const jade = lowPolyMat('#2dbda0', 0.3, 0.18, '#168f77', 0.35);
    const gold = lowPolyMat('#f5c351', 0.3, 0.82);
    const crimson = lowPolyMat('#c93223', 0.55, 0.1);

    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.14, 0.96), crimson);
    pad.position.y = -0.36;
    const block = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.46, 0.86), jade);
    block.position.y = -0.06;
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.9), gold);
    collar.position.y = 0.18;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.09, 5, 6, Math.PI), gold);
    handle.position.y = 0.22;
    const knob = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), gold);
    knob.position.y = 0.49;

    g.add(pad, block, collar, handle, knob);
    g.rotation.set(0.36, 0.62, 0);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0, 0.2, 1.0), 0.84);
    relics['relic_menu'] = snap(192);
  }

  // 14. relic_undo: 3D Carved Wood Medallion + Golden Curved Return Arrow
  {
    clearStage();
    const g = new THREE.Group();
    const wood = lowPolyMat('#7d4b26', 0.68, 0.1);
    const gold = lowPolyMat('#f7c95c', 0.3, 0.8, '#c98518', 0.3);

    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.74, 0.22, 8), wood);
    disc.rotation.x = Math.PI / 2;
    disc.position.z = -0.1;

    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.11, 5, 10, Math.PI * 1.45), gold);
    arc.rotation.z = 0.45;
    arc.position.z = 0.08;

    const head = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.36, 4), gold);
    const tipAng = 0.45 + Math.PI * 1.45;
    head.position.set(Math.cos(tipAng) * 0.44, Math.sin(tipAng) * 0.44, 0.08);
    head.rotation.z = tipAng + Math.PI * 0.05;

    g.add(disc, arc, head);
    g.rotation.set(0.22, -0.28, 0);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0, 0, 1.0), 0.84);
    relics['relic_undo'] = snap(192);
  }

  // 15. relic_hint: 3D Crimson & Gold Brocade Strategy Pouch (锦囊)
  {
    clearStage();
    const g = new THREE.Group();
    const crimson = lowPolyMat('#d43726', 0.52, 0.12);
    const gold = lowPolyMat('#f5c453', 0.3, 0.8);
    const jade = lowPolyMat('#38d6b2', 0.25, 0.2, '#1db592', 0.5);

    const belly = new THREE.Mesh(new THREE.IcosahedronGeometry(0.56, 1), crimson);
    belly.scale.set(1.05, 0.92, 0.85);
    belly.position.y = -0.16;
    const neck = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.075, 5, 8), gold);
    neck.rotation.x = Math.PI / 2;
    neck.position.y = 0.26;
    const ruffle = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.22, 0.34, 7), crimson);
    ruffle.position.y = 0.42;
    const bead = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), jade);
    bead.position.set(0, 0.18, 0.34);

    g.add(belly, neck, ruffle, bead);
    g.rotation.set(0.2, -0.25, 0.06);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0, 0.1, 1.0), 0.85);
    relics['relic_hint'] = snap(192);
  }

  // 16. relic_camera: 3D Brass & Jade Tactical Compass (司南罗盘)
  {
    clearStage();
    const g = new THREE.Group();
    const wood = lowPolyMat('#6b3f21', 0.66, 0.12);
    const brass = lowPolyMat('#ebb94e', 0.32, 0.8);
    const jade = lowPolyMat('#2ab89c', 0.32, 0.18);
    const redNeedle = lowPolyMat('#e33b29', 0.35, 0.3, '#b82214', 0.4);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.82, 0.22, 8), wood);
    base.rotation.y = Math.PI / 8;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.08, 4, 8), brass);
    rim.rotation.x = Math.PI / 2;
    rim.rotation.z = Math.PI / 8;
    rim.position.y = 0.12;
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.06, 8), jade);
    dial.position.y = 0.11;

    const needleN = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.48, 4), redNeedle);
    needleN.rotation.x = Math.PI / 2;
    needleN.position.set(0, 0.19, -0.22);
    const needleS = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.48, 4), brass);
    needleS.rotation.x = -Math.PI / 2;
    needleS.position.set(0, 0.19, 0.22);
    const pin = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), brass);
    pin.position.y = 0.21;

    g.add(base, rim, dial, needleN, needleS, pin);
    g.rotation.set(0.68, 0.25, -0.15);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0, 0.2, 1.0), 0.85);
    relics['relic_camera'] = snap(192);
  }

  // 17. relic_emote: 3D Crimson & Brass Battle War Drum (擂鼓军令)
  {
    clearStage();
    const g = new THREE.Group();
    const crimson = lowPolyMat('#c93122', 0.52, 0.12);
    const drumSkin = lowPolyMat('#f5e1ba', 0.68, 0.05);
    const wood = lowPolyMat('#693d1e', 0.72, 0.08);
    const brass = lowPolyMat('#f0be51', 0.32, 0.8);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.66, 10), crimson);
    barrel.scale.set(1.06, 1, 1.06);
    const headTop = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.56, 0.08, 10), drumSkin);
    headTop.position.y = 0.34;
    const ringTop = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.045, 4, 10), brass);
    ringTop.rotation.x = Math.PI / 2;
    ringTop.position.y = 0.32;

    for (const s of [-1, 1]) {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.82, 6), wood);
      stick.position.set(s * 0.14, 0.48, 0.05);
      stick.rotation.z = s * 0.78;
      stick.rotation.x = 0.25;
      const tip = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 0), brass);
      tip.position.set(0, -0.4, 0);
      stick.add(tip);
      g.add(stick);
    }

    g.add(barrel, headTop, ringTop);
    g.rotation.set(0.45, -0.32, 0);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0, 0.2, 1.0), 0.84);
    relics['relic_emote'] = snap(192);
  }

  // 18. relic_coin: 3D Antique Square-Hole Bronze Coin (虎符铜钱)
  {
    clearStage();
    const g = new THREE.Group();
    const shape = new THREE.Shape();
    shape.absarc(0, 0, 0.72, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    const hs = 0.23;
    hole.moveTo(-hs, -hs);
    hole.lineTo(hs, -hs);
    hole.lineTo(hs, hs);
    hole.lineTo(-hs, hs);
    hole.closePath();
    shape.holes.push(hole);

    const coinGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.04,
      bevelSegments: 1,
      curveSegments: 10,
    });
    coinGeo.center();
    const goldMat = lowPolyMat('#f2b844', 0.3, 0.82, '#bd7b11', 0.22);
    const rimMat = lowPolyMat('#9c6316', 0.45, 0.68);
    const coin = new THREE.Mesh(coinGeo, goldMat);
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.06, 4, 10), rimMat);
    g.add(coin, outerRing);
    g.rotation.set(-0.28, 0.36, 0.12);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0, 0, 1.0), 0.85);
    relics['relic_coin'] = snap(192);
  }

  // 19. relic_jade: 3D Faceted Translucent Emerald Jade Bi-Disc (战功玉璧)
  {
    clearStage();
    const g = new THREE.Group();
    const shape = new THREE.Shape();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const x = Math.cos(a) * 0.74;
      const y = Math.sin(a) * 0.74;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    const hole = new THREE.Path();
    hole.absarc(0, 0, 0.25, 0, Math.PI * 2, true);
    shape.holes.push(hole);

    const jadeGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.055,
      bevelSize: 0.05,
      bevelSegments: 1,
      curveSegments: 8,
    });
    jadeGeo.center();
    const jadeMat = lowPolyMat('#35d4b2', 0.24, 0.18, '#19a888', 0.48);
    const goldMat = lowPolyMat('#f5c75b', 0.3, 0.82);
    const disc = new THREE.Mesh(jadeGeo, jadeMat);
    const innerGold = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.048, 4, 8), goldMat);
    g.add(disc, innerGold);
    g.rotation.set(-0.26, -0.34, 0.1);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0, 0, 1.0), 0.85);
    relics['relic_jade'] = snap(192);
  }

  // 20-21. seal_victory & seal_defeat (Settlement 3D Figurines)
  {
    clearStage();
    const g = new THREE.Group();
    g.add(makePlinth('#f5c75b', '#7a4912', '#ffe082', 0.9));
    const gen = diorama.createShowcaseUnit('red', 'general', 'imperial_gold');
    gen.position.set(0, 0.08, 0.05);
    g.add(gen);
    stage.add(g);
    autoFitCamera(g, camera, new THREE.Vector3(0.15, 0.35, 1.0), 0.88);
    relics['seal_victory'] = snap(256);

    clearStage();
    const g2 = new THREE.Group();
    g2.add(makePlinth('#65707d', '#323a45', '#8f9ba8', 0.88));
    const shield = new THREE.Mesh(
      new THREE.CylinderGeometry(0.52, 0.52, 0.12, 8),
      lowPolyMat('#3d4754', 0.52, 0.62)
    );
    shield.rotation.set(0.55, 0.25, 0.3);
    shield.position.set(-0.12, 0.38, 0.1);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.5, 0.05, 4, 8),
      lowPolyMat('#9da8b5', 0.4, 0.72)
    );
    rim.rotation.copy(shield.rotation);
    rim.rotation.x += Math.PI / 2;
    rim.position.copy(shield.position);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 1.35, 6),
      lowPolyMat('#6b472b', 0.75, 0.08)
    );
    pole.position.set(0.2, 0.62, -0.08);
    pole.rotation.z = -0.22;
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.34, 4),
      lowPolyMat('#cfd8e3', 0.3, 0.85)
    );
    tip.position.set(0, 0.76, 0);
    pole.add(tip);
    g2.add(shield, rim, pole);
    stage.add(g2);
    autoFitCamera(g2, camera, new THREE.Vector3(0.15, 0.35, 1.0), 0.86);
    relics['seal_defeat'] = snap(256);
  }

  envTex.dispose();
  pmrem.dispose();
  renderer.dispose();

  // Also shoot 5 Close-Up Bright Macro 3D World Thumbnails directly from the live DioramaScene!
  const worlds: Record<string, string> = {};
  const savedMap = diorama.currentMap;
  const savedCamPos = diorama.camera.position.clone();
  const savedTarget = diorama.controls.target.clone();

  const worldFileKey: Record<MapId, string> = {
    autumn_frontier: 'world_autumn',
    spring_valley: 'world_spring',
    winter_fortress: 'world_winter',
    volcanic_citadel: 'world_volcanic',
    imperial_altar: 'world_imperial',
  };

  const wCanvas = document.createElement('canvas');
  wCanvas.width = 560;
  wCanvas.height = 315;
  const wCtx = wCanvas.getContext('2d')!;

  for (const mId of MAP_ORDER) {
    diorama.applyMap(mId);
    // Close macro 3/4 diorama angle so the floating island, river/lava canyon, soldiers & trees fill the card!
    diorama.controls.target.set(0, -0.15, 0.2);
    diorama.camera.position.set(10.8, 10.6, 12.6);
    diorama.controls.update();
    await new Promise((r) => setTimeout(r, 60));
    diorama.renderNow();

    const src = diorama.canvas;
    const sw = src.width;
    const sh = src.height;
    const targetAspect = 560 / 315;
    let cw = sw;
    let ch = sw / targetAspect;
    if (ch > sh) {
      ch = sh;
      cw = sh * targetAspect;
    }
    const sx = (sw - cw) * 0.5;
    const sy = (sh - ch) * 0.5;
    wCtx.clearRect(0, 0, 560, 315);
    wCtx.drawImage(src, sx, sy, cw, ch, 0, 0, 560, 315);
    worlds[worldFileKey[mId]] = wCanvas.toDataURL('image/webp', 0.86);
  }

  diorama.applyMap(savedMap);
  diorama.camera.position.copy(savedCamPos);
  diorama.controls.target.copy(savedTarget);
  diorama.controls.update();

  return { relics, worlds };
}
