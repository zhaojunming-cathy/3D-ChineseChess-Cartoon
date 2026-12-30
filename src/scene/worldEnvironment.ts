import * as THREE from 'three';
import { MAP_ORDER, MAP_THEMES, MapId, MapThemeConfig } from './mapThemes';
import { applyStylizedCavityShader } from './stylizedShader';

interface CloudNode {
  group: THREE.Group;
  radius: number;
  angle: number;
  y: number;
  angSpeed: number;
}

/**
 * Builds and animates the Cohesive 4-Layer 3D Low-Poly Diorama World:
 *   1. Dynamic 3D Sky Dome Shader + Faceted Celestial Sun/Moon + Starfield
 *   2. 5 Bespoke 360° 3D Low-Poly Panorama Worlds (from world_panoramas.glb) matching each War Theater Board
 *   3. Soft Sea-of-Clouds Mist Cushion Veil & Outer Horizon Clouds (unifying foreground mesa & sunken valley)
 *   4. Map-Specific 3D Architectural Landmarks placed cleanly on the primary battle mesa perimeter
 */
export class WorldEnvironment {
  public readonly root = new THREE.Group();
  public readonly panoramasGroup = new THREE.Group();
  public readonly landmarksGroup = new THREE.Group();

  private skyUniforms = {
    uZenith: { value: new THREE.Color('#182c3b') },
    uHorizon: { value: new THREE.Color('#3c5a6e') },
    uBottom: { value: new THREE.Color('#233542') },
  };
  private celestialMesh!: THREE.Mesh;
  private celestialMat!: THREE.MeshStandardMaterial;
  private starGroup = new THREE.Group();

  private clouds: CloudNode[] = [];
  private cloudMat!: THREE.MeshStandardMaterial;
  private mistVeilMat!: THREE.MeshBasicMaterial;
  private mistVeilGroup = new THREE.Group();

  private panoramaWorlds = new Map<MapId, THREE.Object3D>();
  private impInnerStarRing: THREE.Object3D | null = null;
  private impOuterStarRing: THREE.Object3D | null = null;
  private impSkyLanterns: THREE.Object3D | null = null;
  private impLanternBaseY = 0;
  private sprBoatsMesh: THREE.Object3D | null = null;
  private sprBoatsBaseY = 0;
  private volLavaMats: THREE.MeshStandardMaterial[] = [];

  private mapLandmarkGroups = new Map<MapId, THREE.Group>();
  private mapLights = new Map<MapId, THREE.PointLight[]>();
  private animatedFlames: THREE.Object3D[] = [];

  constructor() {
    this.buildSkyDomeAndStars();
    this.buildSeaOfCloudsAndMistVeil();
    this.buildAllMapSpecificLandmarks();
    this.root.add(this.panoramasGroup, this.mistVeilGroup, this.landmarksGroup);
  }

  private buildSkyDomeAndStars(): void {
    const domeGeo = new THREE.SphereGeometry(88, 24, 16);
    const domeMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uBottom;
        varying vec3 vWorldPos;
        void main() {
          vec3 d = normalize(vWorldPos);
          float h = d.y;
          vec3 col;
          if (h >= 0.0) {
            col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.60));
          } else {
            col = mix(uHorizon, uBottom, pow(clamp(-h * 2.2, 0.0, 1.0), 0.72));
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.renderOrder = -20;
    this.root.add(dome);

    // Low-poly Celestial Sun / Full Moon in the upper distant horizon
    const celGeo = new THREE.IcosahedronGeometry(3.2, 1);
    this.celestialMat = new THREE.MeshStandardMaterial({
      color: 0xffe09e,
      emissive: 0xffcc70,
      emissiveIntensity: 1.4,
      roughness: 0.4,
      flatShading: true,
      fog: false,
    });
    this.celestialMesh = new THREE.Mesh(celGeo, this.celestialMat);
    this.celestialMesh.position.set(-28, 22, -42);
    this.root.add(this.celestialMesh);

    // Merged Single-Draw-Call Starfield for Night & Volcanic maps (1 draw call instead of 160!)
    const starPositions: number[] = [];
    for (let i = 0; i < 220; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.44 + 0.05;
      const r = 74;
      starPositions.push(
        r * Math.cos(phi) * Math.cos(theta),
        r * Math.sin(phi),
        r * Math.cos(phi) * Math.sin(theta)
      );
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xfff4d2,
      size: 0.55,
      sizeAttenuation: true,
      fog: false,
      transparent: true,
      opacity: 0.88,
    });
    const stars = new THREE.Points(starGeo, starMat);
    this.starGroup.add(stars);
    this.root.add(this.starGroup);
  }

  /**
   * Ingests the Draco-compressed `world_panoramas.glb` containing 5 bespoke 360° Low-Poly 3D Diorama Worlds,
   * applying the exact same Stylized Cavity+AO shader language as the main board for seamless artistic unity.
   */
  public ingestPanoramasGltf(gltfRoot: THREE.Group): void {
    const sharedMatMap = new Map<string, THREE.MeshStandardMaterial>();

    for (const mapId of MAP_ORDER) {
      const node = gltfRoot.getObjectByName(`Panorama_${mapId}`);
      if (!node) continue;

      node.traverse((obj) => {
        if (obj.name === 'PanoImp_StarRing_Inner') this.impInnerStarRing = obj;
        if (obj.name === 'PanoImp_StarRing_Outer') this.impOuterStarRing = obj;
        if (obj.name === 'PanoImp_SkyLanterns') {
          this.impSkyLanterns = obj;
          this.impLanternBaseY = obj.position.y;
        }
        if (obj.name === 'PanoSpr_BoatsMesh') {
          this.sprBoatsMesh = obj;
          this.sprBoatsBaseY = obj.position.y;
        }
        if (
          obj.name.includes('BeaconFlames') ||
          obj.name.includes('BastionFires')
        ) {
          this.animatedFlames.push(obj);
        }

        if (obj instanceof THREE.Mesh) {
          // Background panorama world sits outside main board shadow frustum — skip shadow casting for max FPS!
          obj.castShadow = false;
          obj.receiveShadow = false;

          const orig = obj.material as THREE.MeshStandardMaterial;
          const mName = orig?.name || obj.name;
          const isEmissive =
            orig &&
            (orig.emissiveIntensity > 0.1 ||
              (orig.emissive && (orig.emissive.r > 0.02 || orig.emissive.g > 0.02)));

          let mat = sharedMatMap.get(mName);
          if (!mat) {
            if (isEmissive) {
              const isGoldRing = mName.includes('GoldRing');
              mat = new THREE.MeshStandardMaterial({
                color: orig.color.clone(),
                emissive: orig.emissive.clone(),
                emissiveIntensity: isGoldRing ? 0.55 : mName.includes('LavaSea') ? 3.2 : 2.9,
                roughness: orig.roughness ?? 0.35,
                metalness: orig.metalness ?? 0.0,
                flatShading: true,
              });
              if (mName.includes('LavaSea') || mName.includes('MagmaCrystal')) {
                this.volLavaMats.push(mat);
              }
            } else {
              const isWater =
                mName.includes('Lake') ||
                mName.includes('River') ||
                mName.includes('FrozenSea') ||
                mName.includes('StarPool');
              mat = new THREE.MeshStandardMaterial({
                color: orig ? orig.color.clone() : new THREE.Color(0x778899),
                roughness: isWater ? 0.22 : orig?.roughness ?? 0.91,
                metalness: isWater ? 0.14 : orig?.metalness ?? 0.02,
              });
              // Slightly softer cavity highlights (0.19 vs 0.26) give natural aerial perspective depth!
              applyStylizedCavityShader(mat, {
                aoStrength: 0.40,
                cavityStrength: 0.19,
                gradStrength: 0.15,
                hasVertexChannels: Boolean(obj.geometry.attributes.color),
              });
            }
            sharedMatMap.set(mName, mat);
          }
          obj.material = mat;
        }
      });

      node.visible = false;
      this.panoramasGroup.add(node);
      this.panoramaWorlds.set(mapId, node);
    }
  }

  /**
   * Builds a soft, faceted Sea-of-Clouds Mist Cushion below the floating mesa (Y = -5.45..-6.25)
   * plus outer horizon clouds so the floating board sits naturally in a 3D atmospheric basin.
   */
  private buildSeaOfCloudsAndMistVeil(): void {
    this.cloudMat = new THREE.MeshStandardMaterial({
      color: 0xd8cbb8,
      roughness: 0.95,
      flatShading: true,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });

    // Soft radial atmospheric mist veil ring at Y = -5.65 cushioning the floating cliff root above the valley
    const veilGeo = new THREE.RingGeometry(5.2, 23.5, 28, 3);
    veilGeo.rotateX(-Math.PI * 0.5);
    // Add vertex alpha fading to 0 at inner & outer rims so there is NEVER a hard ring edge!
    const pos = veilGeo.attributes.position;
    const cols = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      const innerFade = THREE.MathUtils.smoothstep(r, 5.2, 9.2);
      const outerFade = 1.0 - THREE.MathUtils.smoothstep(r, 15.0, 23.5);
      const alpha = innerFade * outerFade;
      cols[i * 4 + 0] = 1;
      cols[i * 4 + 1] = 1;
      cols[i * 4 + 2] = 1;
      cols[i * 4 + 3] = alpha;
    }
    veilGeo.setAttribute('color', new THREE.BufferAttribute(cols, 4));
    this.mistVeilMat = new THREE.MeshBasicMaterial({
      color: 0x3b586b,
      vertexColors: true,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
    });
    const veilMesh = new THREE.Mesh(veilGeo, this.mistVeilMat);
    veilMesh.position.y = -5.65;
    this.mistVeilGroup.add(veilMesh);

    const puffGeo = new THREE.IcosahedronGeometry(1.0, 0);
    // Outer sky clouds + sunken canyon cloud banks (strictly outside/below board line-of-sight)
    const cloudSpecs = [
      { radius: 31, angle: 0.4, y: 5.2, sc: 1.9 },
      { radius: 35, angle: 1.45, y: 6.8, sc: 2.2 },
      { radius: 30, angle: 2.5, y: 4.6, sc: 1.7 },
      { radius: 34, angle: 3.6, y: 6.1, sc: 2.0 },
      { radius: 36, angle: 4.7, y: 7.4, sc: 2.3 },
      { radius: 30, angle: 5.6, y: 4.9, sc: 1.8 },
      // Canyon mist puffs drifting gently below the floating island (Y = -5.3 .. -5.9, R = 8.5 .. 13.5)
      { radius: 9.2, angle: 0.7, y: -5.35, sc: 1.25 },
      { radius: 11.4, angle: 2.0, y: -5.65, sc: 1.4 },
      { radius: 9.8, angle: 3.3, y: -5.45, sc: 1.3 },
      { radius: 12.0, angle: 4.6, y: -5.7, sc: 1.45 },
      { radius: 10.2, angle: 5.8, y: -5.5, sc: 1.25 },
    ];

    cloudSpecs.forEach(({ radius, angle, y, sc }, idx) => {
      const cg = new THREE.Group();
      const puffs = [
        [0, 0, 0, 1.25, 0.46, 0.85],
        [-0.95, -0.1, 0.1, 0.85, 0.36, 0.7],
        [0.98, -0.08, -0.1, 0.9, 0.38, 0.72],
      ];
      for (const [px, py, pz, sx, sy, sz] of puffs) {
        const m = new THREE.Mesh(puffGeo, this.cloudMat);
        m.position.set(px, py, pz);
        m.scale.set(sx, sy, sz);
        cg.add(m);
      }
      cg.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      cg.rotation.y = -angle;
      cg.scale.setScalar(sc);
      this.root.add(cg);

      this.clouds.push({
        group: cg,
        radius,
        angle,
        y,
        angSpeed: (y < 0 ? 0.022 : 0.012) + (idx % 3) * 0.004,
      });
    });
  }

  /**
   * Builds bespoke 3D Low-Poly Architectural Landmarks on the main mesa perimeter for Maps 2, 3, 4, and 5!
   * (Strictly placed outside |X|<=4.35, |Z|<=5.0 so they frame the board cinematically without blocking any square!)
   */
  private buildAllMapSpecificLandmarks(): void {
    // --- MAP 2: SPRING VALLEY — Han Flying-Eave Stone Que Gate (汉阙石门坊) & Waterside Pavilion (临水古凉亭) ---
    const springGrp = new THREE.Group();
    const stoneJadeMat = applyStylizedCavityShader(
      new THREE.MeshStandardMaterial({ color: 0xd8d3c5, roughness: 0.86 }),
      { hasVertexChannels: false }
    );
    const roofTileMat = applyStylizedCavityShader(
      new THREE.MeshStandardMaterial({ color: 0x3b5c6e, roughness: 0.82 }),
      { hasVertexChannels: false }
    );
    const lacquerRedMat = applyStylizedCavityShader(
      new THREE.MeshStandardMaterial({ color: 0xa62c24, roughness: 0.82 }),
      { hasVertexChannels: false }
    );
    const goldAccentMat = new THREE.MeshStandardMaterial({
      color: 0xe0b14c,
      roughness: 0.42,
      metalness: 0.68,
      flatShading: true,
    });

    const buildHanQueGate = (x: number, z: number, yaw: number) => {
      const gate = new THREE.Group();
      const pillarGeo = new THREE.BoxGeometry(0.24, 1.15, 0.24);
      const capRoofGeo = new THREE.ConeGeometry(0.32, 0.28, 4);
      for (const sx of [-0.36, 0.36]) {
        const pillar = new THREE.Mesh(pillarGeo, stoneJadeMat);
        pillar.position.set(sx, 0.56, 0);
        pillar.castShadow = true;
        gate.add(pillar);

        const capRoof = new THREE.Mesh(capRoofGeo, roofTileMat);
        capRoof.position.set(sx, 1.26, 0);
        capRoof.rotation.y = Math.PI * 0.25;
        capRoof.castShadow = true;
        gate.add(capRoof);
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.14, 0.18), lacquerRedMat);
      lintel.position.set(0, 0.96, 0);
      lintel.castShadow = true;
      gate.add(lintel);

      const topRoof = new THREE.Mesh(new THREE.ConeGeometry(0.68, 0.3, 4), roofTileMat);
      topRoof.position.set(0, 1.18, 0);
      topRoof.scale.set(1.35, 1.0, 0.62);
      topRoof.rotation.y = Math.PI * 0.25;
      topRoof.castShadow = true;
      gate.add(topRoof);

      gate.position.set(x, 0, z);
      gate.rotation.y = yaw;
      return gate;
    };

    const buildPavilion = (x: number, z: number) => {
      const pav = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.62, 0.12, 6), stoneJadeMat);
      base.position.y = 0.05;
      pav.add(base);

      const colGeo = new THREE.CylinderGeometry(0.038, 0.042, 0.92, 6);
      for (let i = 0; i < 6; i++) {
        const ang = (Math.PI * 2 * i) / 6;
        const col = new THREE.Mesh(colGeo, lacquerRedMat);
        col.position.set(Math.cos(ang) * 0.44, 0.52, Math.sin(ang) * 0.44);
        col.castShadow = true;
        pav.add(col);
      }
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.76, 0.46, 6), roofTileMat);
      roof.position.y = 1.18;
      roof.castShadow = true;
      pav.add(roof);

      const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), goldAccentMat);
      finial.position.y = 1.44;
      pav.add(finial);

      pav.position.set(x, 0, z);
      return pav;
    };

    springGrp.add(buildHanQueGate(-4.72, -1.52, 0.35));
    springGrp.add(buildPavilion(4.68, 1.48));
    this.registerMapLandmark('spring_valley', springGrp, []);

    // --- MAP 3: WINTER FORTRESS — Stone Beacon Bastions (烽火敌楼), Barricades (拒马) & Floating Ice ---
    const winterGrp = new THREE.Group();
    const winterLights: THREE.PointLight[] = [];
    const fortStoneMat = applyStylizedCavityShader(
      new THREE.MeshStandardMaterial({ color: 0x6f7d8c, roughness: 0.9 }),
      { hasVertexChannels: false }
    );
    const snowCapMat = new THREE.MeshStandardMaterial({
      color: 0xeaf4fc,
      roughness: 0.88,
      flatShading: true,
    });
    const darkTimberMat = new THREE.MeshStandardMaterial({
      color: 0x4f3928,
      roughness: 0.9,
      flatShading: true,
    });
    const bastionFlameMat = new THREE.MeshStandardMaterial({
      color: 0xffe48f,
      emissive: 0xff6a14,
      emissiveIntensity: 3.4,
      flatShading: true,
    });

    const buildBeaconBastion = (x: number, z: number, yaw: number) => {
      const b = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.58, 1.25, 4), fortStoneMat);
      body.position.y = 0.6;
      body.rotation.y = Math.PI * 0.25;
      body.castShadow = true;
      b.add(body);

      const merlonGeo = new THREE.BoxGeometry(0.16, 0.18, 0.16);
      for (const sx of [-0.28, 0.28]) {
        for (const sz of [-0.28, 0.28]) {
          const merlon = new THREE.Mesh(merlonGeo, fortStoneMat);
          merlon.position.set(sx, 1.28, sz);
          b.add(merlon);
        }
      }

      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.42, 5), bastionFlameMat);
      flame.position.y = 1.4;
      b.add(flame);
      this.animatedFlames.push(flame);

      const lt = new THREE.PointLight(0xff7b24, 0, 5.2, 1.6);
      lt.position.set(x, 1.55, z);
      winterGrp.add(lt);
      winterLights.push(lt);

      b.position.set(x, 0, z);
      b.rotation.y = yaw;
      return b;
    };

    const spikeGeo = new THREE.ConeGeometry(0.036, 0.58, 5);
    const beamGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.85, 6);
    const buildSpikedBarricade = (x: number, z: number, yaw: number) => {
      const bar = new THREE.Group();
      const beam = new THREE.Mesh(beamGeo, darkTimberMat);
      beam.rotation.z = Math.PI * 0.5;
      beam.position.y = 0.24;
      bar.add(beam);
      for (const ox of [-0.26, 0, 0.26]) {
        for (const ang of [0.65, -0.65]) {
          const spike = new THREE.Mesh(spikeGeo, darkTimberMat);
          spike.position.set(ox, 0.24, 0);
          spike.rotation.x = ang;
          spike.castShadow = true;
          bar.add(spike);
        }
      }
      bar.position.set(x, 0, z);
      bar.rotation.y = yaw;
      return bar;
    };

    winterGrp.add(buildBeaconBastion(-4.72, -1.55, 0.15));
    winterGrp.add(buildBeaconBastion(4.68, 1.5, -0.25));
    winterGrp.add(buildSpikedBarricade(-4.75, 0.72, 0.4));
    winterGrp.add(buildSpikedBarricade(4.75, -0.75, -0.35));

    const iceFloeGeo = new THREE.CylinderGeometry(0.22, 0.18, 0.06, 6);
    for (const ix of [-3.6, -1.1, 0.9, 3.7]) {
      const ice = new THREE.Mesh(iceFloeGeo, snowCapMat);
      ice.position.set(ix, -0.19, (ix % 2 === 0 ? 1 : -1) * 0.08);
      ice.rotation.y = ix;
      winterGrp.add(ice);
    }
    this.registerMapLandmark('winter_fortress', winterGrp, winterLights);

    // --- MAP 4: VOLCANIC CITADEL — Colossal Broken War-Swords (巨剑残碑) & Glowing Magma Crystals (赤晶簇) ---
    const volcGrp = new THREE.Group();
    const volcLights: THREE.PointLight[] = [];
    const darkIronSwordMat = new THREE.MeshStandardMaterial({
      color: 0x302d33,
      roughness: 0.52,
      metalness: 0.65,
      flatShading: true,
    });
    const magmaCrystalMat = new THREE.MeshStandardMaterial({
      color: 0xff9233,
      emissive: 0xff4500,
      emissiveIntensity: 3.2,
      roughness: 0.3,
      flatShading: true,
    });

    const bladeGeo = new THREE.BoxGeometry(0.36, 1.85, 0.09);
    const guardGeo = new THREE.BoxGeometry(0.86, 0.14, 0.18);
    const gripGeo = new THREE.CylinderGeometry(0.065, 0.06, 0.48, 6);
    const pommelGeo = new THREE.OctahedronGeometry(0.13, 0);

    const buildColossalBrokenSword = (
      x: number,
      z: number,
      tiltX: number,
      tiltZ: number,
      scale: number
    ) => {
      const sw = new THREE.Group();
      const blade = new THREE.Mesh(bladeGeo, darkIronSwordMat);
      blade.position.y = 0.78;
      blade.castShadow = true;
      sw.add(blade);

      const guard = new THREE.Mesh(guardGeo, goldAccentMat);
      guard.position.y = 1.65;
      guard.castShadow = true;
      sw.add(guard);

      const grip = new THREE.Mesh(gripGeo, darkIronSwordMat);
      grip.position.y = 1.94;
      sw.add(grip);

      const pommel = new THREE.Mesh(pommelGeo, goldAccentMat);
      pommel.position.y = 2.22;
      sw.add(pommel);

      sw.position.set(x, -0.1, z);
      sw.rotation.set(tiltX, x * 0.4, tiltZ);
      sw.scale.setScalar(scale);
      return sw;
    };

    const buildMagmaCrystalCluster = (x: number, z: number, scale: number, withLight: boolean) => {
      const cl = new THREE.Group();
      const angles = [
        [0, 0, 0, 0.85],
        [0.18, 0.32, 0.25, 0.58],
        [-0.16, -0.28, -0.22, 0.62],
      ];
      for (const [ox, tx, tz, h] of angles) {
        const shard = new THREE.Mesh(new THREE.ConeGeometry(0.16, h, 5), magmaCrystalMat);
        shard.position.set(ox, h * 0.42, -ox * 0.5);
        shard.rotation.set(tx, 0, tz);
        cl.add(shard);
      }
      cl.position.set(x, -0.02, z);
      cl.scale.setScalar(scale);

      if (withLight) {
        const lt = new THREE.PointLight(0xff5514, 0, 5.8, 1.6);
        lt.position.set(x, 0.65, z);
        volcGrp.add(lt);
        volcLights.push(lt);
      }
      return cl;
    };

    volcGrp.add(buildColossalBrokenSword(-4.85, -2.65, 0.22, -0.18, 0.95));
    volcGrp.add(buildColossalBrokenSword(4.92, 2.55, -0.2, 0.24, 0.88));
    volcGrp.add(buildColossalBrokenSword(-1.55, -5.45, 0.16, 0.22, 0.78));
    volcGrp.add(buildMagmaCrystalCluster(-4.75, 1.45, 1.05, true));
    volcGrp.add(buildMagmaCrystalCluster(4.78, -1.45, 1.05, true));
    volcGrp.add(buildMagmaCrystalCluster(4.95, 3.65, 0.9, false));
    volcGrp.add(buildMagmaCrystalCluster(-4.95, -3.75, 0.9, false));
    this.registerMapLandmark('volcanic_citadel', volcGrp, volcLights);

    // --- MAP 5: IMPERIAL ALTAR — Gilded Huabiao Palace-Lantern Pillars (盘龙华表宫灯柱) & Royal War-Drums ---
    const impGrp = new THREE.Group();
    const impLights: THREE.PointLight[] = [];
    const marbleMat = applyStylizedCavityShader(
      new THREE.MeshStandardMaterial({ color: 0xe6e2d8, roughness: 0.75 }),
      { hasVertexChannels: false }
    );
    const lanternGlowMat = new THREE.MeshStandardMaterial({
      color: 0xffb85c,
      emissive: 0xff621a,
      emissiveIntensity: 3.5,
      roughness: 0.3,
      flatShading: true,
    });

    const plinthGeo = new THREE.CylinderGeometry(0.32, 0.38, 0.2, 8);
    const shaftGeo = new THREE.CylinderGeometry(0.14, 0.17, 1.75, 8);
    const wingGeo = new THREE.BoxGeometry(0.76, 0.09, 0.12);
    const capGeo = new THREE.CylinderGeometry(0.22, 0.18, 0.12, 8);
    const lanternGeo = new THREE.OctahedronGeometry(0.16, 1);

    const buildHuabiaoPillar = (x: number, z: number, lanternDirX: number) => {
      const hb = new THREE.Group();
      const plinth = new THREE.Mesh(plinthGeo, marbleMat);
      plinth.position.y = 0.08;
      hb.add(plinth);

      const shaft = new THREE.Mesh(shaftGeo, marbleMat);
      shaft.position.y = 1.02;
      shaft.castShadow = true;
      hb.add(shaft);

      const wing = new THREE.Mesh(wingGeo, goldAccentMat);
      wing.position.set(lanternDirX * 0.12, 1.66, 0);
      hb.add(wing);

      const cap = new THREE.Mesh(capGeo, goldAccentMat);
      cap.position.y = 1.92;
      hb.add(cap);

      const finial = new THREE.Mesh(pommelGeo, goldAccentMat);
      finial.position.y = 2.08;
      hb.add(finial);

      const lx = lanternDirX * 0.36;
      const lantern = new THREE.Mesh(lanternGeo, lanternGlowMat);
      lantern.scale.set(0.85, 1.15, 0.85);
      lantern.position.set(lx, 1.42, 0);
      hb.add(lantern);
      this.animatedFlames.push(lantern);

      const lt = new THREE.PointLight(0xff9e3d, 0, 6.0, 1.5);
      lt.position.set(x + lx, 1.42, z);
      impGrp.add(lt);
      impLights.push(lt);

      hb.position.set(x, 0, z);
      return hb;
    };

    const buildRoyalWarDrum = (x: number, z: number, yaw: number) => {
      const dr = new THREE.Group();
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.28, 0.36), lacquerRedMat);
      stand.position.y = 0.14;
      dr.add(stand);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.44, 10), lacquerRedMat);
      barrel.rotation.x = Math.PI * 0.5;
      barrel.position.y = 0.44;
      barrel.castShadow = true;
      dr.add(barrel);

      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.46, 10), marbleMat);
      head.rotation.x = Math.PI * 0.5;
      head.position.y = 0.44;
      dr.add(head);

      dr.position.set(x, 0, z);
      dr.rotation.y = yaw;
      return dr;
    };

    impGrp.add(buildHuabiaoPillar(-4.75, -3.55, +1));
    impGrp.add(buildHuabiaoPillar(4.75, -3.55, -1));
    impGrp.add(buildHuabiaoPillar(-4.75, 3.55, +1));
    impGrp.add(buildHuabiaoPillar(4.75, 3.55, -1));
    impGrp.add(buildRoyalWarDrum(-4.78, 1.45, 0.4));
    impGrp.add(buildRoyalWarDrum(4.78, -1.45, -0.4));
    this.registerMapLandmark('imperial_altar', impGrp, impLights);
  }

  private registerMapLandmark(id: MapId, group: THREE.Group, lights: THREE.PointLight[]): void {
    group.visible = false;
    this.landmarksGroup.add(group);
    this.mapLandmarkGroups.set(id, group);
    this.mapLights.set(id, lights);
  }

  public applyMapTheme(mapId: MapId, scene: THREE.Scene): MapThemeConfig {
    const cfg = MAP_THEMES[mapId];

    // 1. Sky Dome + Harmonized Atmospheric Fog
    this.skyUniforms.uZenith.value.set(cfg.skyZenith);
    this.skyUniforms.uHorizon.value.set(cfg.skyHorizon);
    this.skyUniforms.uBottom.value.set(cfg.skyBottom);
    scene.fog = new THREE.FogExp2(cfg.fogColor, cfg.fogDensity);

    // 2. Celestial Sun / Moon & Single-Draw-Call Starfield
    this.celestialMat.color.set(cfg.celestialColor);
    this.celestialMat.emissive.set(cfg.celestialColor);
    this.celestialMat.emissiveIntensity = cfg.celestialType === 'moon' ? 1.8 : 1.4;
    this.starGroup.visible = cfg.showStars;

    // 3. Clouds & Sea-of-Clouds Mist Cushion Veil
    this.cloudMat.color.set(cfg.cloudColor);
    this.cloudMat.opacity = cfg.cloudOpacity * 0.82;
    this.mistVeilMat.color.set(cfg.skyHorizon);
    this.mistVeilMat.opacity = mapId === 'volcanic_citadel' ? 0.24 : 0.30;

    // 4. Toggle Bespoke 360° 3D Panorama World matching this Board!
    for (const [id, worldNode] of this.panoramaWorlds.entries()) {
      worldNode.visible = id === mapId;
    }

    // 5. Toggle Mesa Perimeter 3D Architectural Landmarks & PointLights
    for (const [id, grp] of this.mapLandmarkGroups.entries()) {
      const active = id === mapId;
      grp.visible = active;
      const lts = this.mapLights.get(id) || [];
      for (const lt of lts) {
        lt.intensity = active ? 3.8 : 0;
      }
    }

    return cfg;
  }

  public update(dt: number, elapsed: number): void {
    // 1. Slowly orbit faceted low-poly clouds & canyon mist puffs
    for (const cl of this.clouds) {
      cl.angle += cl.angSpeed * dt;
      cl.group.position.set(
        Math.cos(cl.angle) * cl.radius,
        cl.y,
        Math.sin(cl.angle) * cl.radius
      );
      cl.group.rotation.y = -cl.angle;
    }

    // 2. Bespoke living panorama world animations (only active when visible!)
    const impWorld = this.panoramaWorlds.get('imperial_altar');
    if (impWorld?.visible) {
      if (this.impInnerStarRing) this.impInnerStarRing.rotation.y = elapsed * 0.055;
      if (this.impOuterStarRing) this.impOuterStarRing.rotation.y = -elapsed * 0.032;
      if (this.impSkyLanterns) {
        this.impSkyLanterns.position.y = this.impLanternBaseY + Math.sin(elapsed * 0.9) * 0.16;
      }
    }

    const sprWorld = this.panoramaWorlds.get('spring_valley');
    if (sprWorld?.visible && this.sprBoatsMesh) {
      this.sprBoatsMesh.position.y = this.sprBoatsBaseY + Math.sin(elapsed * 1.3) * 0.045;
    }

    const volWorld = this.panoramaWorlds.get('volcanic_citadel');
    if (volWorld?.visible) {
      const pulse = 3.1 + Math.sin(elapsed * 2.2) * 0.42;
      for (const m of this.volLavaMats) {
        m.emissiveIntensity = pulse;
      }
    }

    // 3. Flicker landmark braziers & palace lanterns
    for (let i = 0; i < this.animatedFlames.length; i++) {
      this.animatedFlames[i].scale.y = 1.0 + Math.sin(elapsed * 8.5 + i * 1.9) * 0.08;
    }
  }
}
