import * as THREE from 'three';
import { boardToWorld } from '../game/constants';
import { VFX_SKINS, VfxSkinId } from '../game/progression';
import { Coord, XiangqiMove } from '../game/types';
import { MapThemeConfig } from './mapThemes';

interface TransientParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  gravity: number;
}

interface AmbientParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  phase: number;
}

export class VfxManager {
  public readonly root = new THREE.Group();
  private readonly indicatorGroup = new THREE.Group();
  private readonly transientGroup = new THREE.Group();
  private readonly weatherGroup = new THREE.Group();

  public currentVfxSkin: VfxSkinId = 'inferno_cannon';

  private transients: TransientParticle[] = [];
  private weatherParticles: AmbientParticle[] = [];
  private campfireOrigins: THREE.Vector3[] = [];
  private smokeSpawnTimer = 0;

  private readonly icoGeoLow = new THREE.IcosahedronGeometry(1.0, 0);
  private readonly icoGeoMid = new THREE.IcosahedronGeometry(1.0, 1);
  private readonly octGeo = new THREE.OctahedronGeometry(1.0, 0);
  private readonly ringGeo = new THREE.RingGeometry(0.3, 0.4, 8);
  private readonly outerRingGeo = new THREE.RingGeometry(0.38, 0.46, 8);

  private selectionMesh: THREE.Mesh;
  private checkAlertMesh: THREE.Mesh;
  private moveMarkerMeshes: { mesh: THREE.Mesh; move: XiangqiMove }[] = [];
  private lastMoveMeshes: THREE.Mesh[] = [];
  private hintMeshes: THREE.Mesh[] = [];

  private activeArcMeshes: { obj: THREE.Object3D; age: number; maxAge: number }[] = [];
  private explosionLight: THREE.PointLight;

  constructor() {
    this.root.add(this.indicatorGroup, this.transientGroup, this.weatherGroup);

    this.ringGeo.rotateX(-Math.PI * 0.5);
    this.outerRingGeo.rotateX(-Math.PI * 0.5);

    const selMat = new THREE.MeshBasicMaterial({
      color: 0xffd25a,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
    });
    this.selectionMesh = new THREE.Mesh(this.ringGeo, selMat);
    this.selectionMesh.visible = false;
    this.indicatorGroup.add(this.selectionMesh);

    const chkMat = new THREE.MeshBasicMaterial({
      color: 0xff2a1f,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    this.checkAlertMesh = new THREE.Mesh(this.outerRingGeo, chkMat);
    this.checkAlertMesh.visible = false;
    this.indicatorGroup.add(this.checkAlertMesh);

    this.explosionLight = new THREE.PointLight(0xff7b1c, 0, 10.5, 1.5);
    this.root.add(this.explosionLight);
  }

  public setVfxSkin(skinId: VfxSkinId): void {
    this.currentVfxSkin = skinId;
  }

  public setCampfireOrigins(positions: THREE.Vector3[]): void {
    this.campfireOrigins = positions.map((p) => p.clone());
  }

  public rebuildWeatherParticles(theme: MapThemeConfig): void {
    while (this.weatherGroup.children.length > 0) {
      const ch = this.weatherGroup.children.pop()!;
      this.weatherGroup.remove(ch);
    }
    this.weatherParticles = [];

    const count = 52;
    const colA = new THREE.Color(theme.particleColorA);
    const colB = new THREE.Color(theme.particleColorB);
    const isRising = theme.particleMode === 'ember' || theme.particleMode === 'starlight';

    // Share just 2 materials across all 52 ambient weather particles (zero per-particle material bloat!)
    const matA = new THREE.MeshStandardMaterial({
      color: colA,
      roughness: 0.8,
      flatShading: true,
      emissive: isRising ? colA : new THREE.Color(0x000000),
      emissiveIntensity: isRising ? 2.4 : 0,
    });
    const matB = new THREE.MeshStandardMaterial({
      color: colB,
      roughness: 0.8,
      flatShading: true,
      emissive: isRising ? colB : new THREE.Color(0x000000),
      emissiveIntensity: isRising ? 2.4 : 0,
    });

    for (let i = 0; i < count; i++) {
      const mat = i % 2 === 0 ? matA : matB;

      const mesh = new THREE.Mesh(this.octGeo, mat);
      const s =
        theme.particleMode === 'snow'
          ? 0.038
          : isRising
          ? 0.032
          : 0.052;
      mesh.scale.set(s, theme.particleMode === 'snow' || isRising ? s : s * 0.35, s * 0.75);

      mesh.position.set(
        (Math.random() - 0.5) * 15.0,
        isRising ? -1.5 + Math.random() * 6.0 : 0.4 + Math.random() * 6.5,
        (Math.random() - 0.5) * 15.0
      );

      this.weatherGroup.add(mesh);
      this.weatherParticles.push({
        mesh,
        vel: new THREE.Vector3(
          isRising ? (Math.random() - 0.5) * 0.22 : 0.28 + Math.random() * 0.24,
          theme.particleMode === 'starlight'
            ? 0.14 + Math.random() * 0.18
            : isRising
            ? 0.48 + Math.random() * 0.42
            : -(0.42 + Math.random() * 0.35),
          (Math.random() - 0.5) * 0.24
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 2.4,
          (Math.random() - 0.5) * 2.4,
          (Math.random() - 0.5) * 2.4
        ),
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  public showSelectionAndLegalMoves(selected: Coord | null, legalMoves: XiangqiMove[]): void {
    for (const item of this.moveMarkerMeshes) {
      this.indicatorGroup.remove(item.mesh);
    }
    this.moveMarkerMeshes = [];

    if (!selected) {
      this.selectionMesh.visible = false;
      return;
    }

    const [sx, , sz] = boardToWorld(selected.file, selected.rank);
    this.selectionMesh.position.set(sx, 0.018, sz);
    this.selectionMesh.visible = true;

    for (const m of legalMoves) {
      const [tx, , tz] = boardToWorld(m.to.file, m.to.rank);
      const isCapture = Boolean(m.captured);

      let mesh: THREE.Mesh;
      if (isCapture) {
        const mat = new THREE.MeshBasicMaterial({
          color: m.screenCoord ? 0xff771c : 0xff3b2f,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
        });
        mesh = new THREE.Mesh(this.outerRingGeo, mat);
        mesh.position.set(tx, 0.022, tz);
      } else {
        const mat = new THREE.MeshStandardMaterial({
          color: 0xf7cf68,
          emissive: 0xd99b26,
          emissiveIntensity: 0.65,
          roughness: 0.4,
          flatShading: true,
        });
        mesh = new THREE.Mesh(this.octGeo, mat);
        mesh.scale.set(0.11, 0.045, 0.11);
        mesh.position.set(tx, 0.045, tz);
      }

      mesh.userData.gridCoord = { file: m.to.file, rank: m.to.rank };
      this.indicatorGroup.add(mesh);
      this.moveMarkerMeshes.push({ mesh, move: m });
    }
  }

  public showLastMove(from: Coord | null, to: Coord | null): void {
    for (const m of this.lastMoveMeshes) {
      this.indicatorGroup.remove(m);
    }
    this.lastMoveMeshes = [];
    if (!from || !to) return;

    for (const [idx, c] of [from, to].entries()) {
      const [wx, , wz] = boardToWorld(c.file, c.rank);
      const mat = new THREE.MeshBasicMaterial({
        color: idx === 0 ? 0xc89d54 : 0xf2be5c,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: idx === 0 ? 0.38 : 0.62,
      });
      const ring = new THREE.Mesh(this.ringGeo, mat);
      ring.scale.setScalar(idx === 0 ? 0.68 : 0.92);
      ring.position.set(wx, 0.014, wz);
      this.indicatorGroup.add(ring);
      this.lastMoveMeshes.push(ring);
    }
  }

  public showCheckAlert(generalCoord: Coord | null): void {
    if (!generalCoord) {
      this.checkAlertMesh.visible = false;
      return;
    }
    const [gx, , gz] = boardToWorld(generalCoord.file, generalCoord.rank);
    this.checkAlertMesh.position.set(gx, 0.024, gz);
    this.checkAlertMesh.visible = true;
  }

  public showHintMove(move: XiangqiMove | null): void {
    for (const m of this.hintMeshes) {
      this.indicatorGroup.remove(m);
    }
    this.hintMeshes = [];
    if (!move) return;

    const p0 = new THREE.Vector3(...boardToWorld(move.from.file, move.from.rank));
    const p1 = new THREE.Vector3(...boardToWorld(move.to.file, move.to.rank));
    const mid = p0.clone().lerp(p1, 0.5);
    mid.y += 0.55;

    const curve = new THREE.QuadraticBezierCurve3(
      p0.clone().setY(0.12),
      mid,
      p1.clone().setY(0.12)
    );
    const tubeGeo = new THREE.TubeGeometry(curve, 20, 0.032, 6, false);
    const tubeMat = new THREE.MeshBasicMaterial({
      color: 0x5effb8,
      transparent: true,
      opacity: 0.88,
    });
    const arcMesh = new THREE.Mesh(tubeGeo, tubeMat);
    this.indicatorGroup.add(arcMesh);
    this.hintMeshes.push(arcMesh);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x5effb8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
    });
    const targetRing = new THREE.Mesh(this.outerRingGeo, ringMat);
    targetRing.position.set(p1.x, 0.026, p1.z);
    this.indicatorGroup.add(targetRing);
    this.hintMeshes.push(targetRing);
  }

  public getLegalMarkerObjects(): THREE.Object3D[] {
    return this.moveMarkerMeshes.map((m) => m.mesh);
  }

  public playCannonBombardment(
    muzzleWorld: THREE.Vector3,
    targetWorld: THREE.Vector3,
    durationSec: number,
    onImpact: () => void
  ): Promise<void> {
    const skin = VFX_SKINS[this.currentVfxSkin];

    return new Promise((resolve) => {
      const dist = muzzleWorld.distanceTo(targetWorld);
      const apexY = Math.max(2.15, dist * 0.44);
      const mid = muzzleWorld.clone().lerp(targetWorld, 0.5);
      mid.y = apexY;
      const impactPt = targetWorld.clone().setY(0.32);

      const curve = new THREE.QuadraticBezierCurve3(muzzleWorld.clone(), mid, impactPt);

      this.explosionLight.color.setHex(skin.emissiveColor);
      this.explosionLight.position.copy(muzzleWorld).add(new THREE.Vector3(0, 0.25, 0));
      this.explosionLight.intensity = 10.5;
      this.spawnBurstPuffs(muzzleWorld, 9, skin.smokeTint, 0.14, 0.34, 1.35, 0.75);
      this.spawnBurstPuffs(muzzleWorld, 6, skin.arcColor, 0.1, 0.02, 2.2, 0.32, true);

      const ballMat = new THREE.MeshStandardMaterial({
        color: skin.coreColor,
        emissive: skin.emissiveColor,
        emissiveIntensity: 3.8,
        roughness: 0.3,
        flatShading: true,
      });
      const ballMesh = new THREE.Mesh(this.icoGeoLow, ballMat);
      ballMesh.scale.setScalar(0.145);
      ballMesh.position.copy(muzzleWorld);
      this.transientGroup.add(ballMesh);

      const arcMat = new THREE.MeshStandardMaterial({
        color: skin.coreColor,
        emissive: skin.arcColor,
        emissiveIntensity: 3.0,
        transparent: true,
        opacity: 0.92,
        roughness: 0.3,
        flatShading: true,
      });
      let arcMesh: THREE.Mesh | null = null;

      let elapsed = 0;
      let lastPuffStep = -1;
      let lastTs = performance.now();

      const stepFrame = () => {
        const now = performance.now();
        const dt = Math.min(0.05, (now - lastTs) / 1000);
        lastTs = now;
        elapsed += dt;

        const t = Math.min(1.0, elapsed / durationSec);
        const curPos = curve.getPoint(t);
        ballMesh.position.copy(curPos);
        ballMesh.rotation.x += dt * 10;
        ballMesh.rotation.z += dt * 8;

        this.explosionLight.position.copy(curPos).add(new THREE.Vector3(0, 0.25, 0));
        this.explosionLight.intensity = 6.8;

        const puffIdx = Math.floor(t * 14);
        if (puffIdx > lastPuffStep && t < 0.88) {
          lastPuffStep = puffIdx;
          this.spawnSmokePuff(
            curPos,
            t < 0.28 ? skin.arcColor : skin.smokeTint,
            0.13 + (1.0 - t) * 0.06,
            0.3,
            1.15
          );
        }

        if (t > 0.06) {
          if (arcMesh) {
            arcMesh.geometry.dispose();
            this.transientGroup.remove(arcMesh);
          }
          const pts: THREE.Vector3[] = [];
          const segs = 18;
          const tStart = Math.max(0.0, t - 0.68);
          for (let i = 0; i <= segs; i++) {
            const u = tStart + (t - tStart) * (i / segs);
            pts.push(curve.getPoint(u));
          }
          const subCurve = new THREE.CatmullRomCurve3(pts);
          const tubeGeo = new THREE.TubeGeometry(subCurve, 18, 0.036, 5, false);
          arcMesh = new THREE.Mesh(tubeGeo, arcMat);
          this.transientGroup.add(arcMesh);
        }

        if (t < 1.0) {
          requestAnimationFrame(stepFrame);
        } else {
          this.transientGroup.remove(ballMesh);
          ballMat.dispose();
          if (arcMesh) {
            this.activeArcMeshes.push({ obj: arcMesh, age: 0, maxAge: 0.65 });
          }
          this.spawnStarburstExplosion(impactPt);
          onImpact();
          resolve();
        }
      };

      requestAnimationFrame(stepFrame);
    });
  }

  public spawnStarburstExplosion(pos: THREE.Vector3): void {
    const skin = VFX_SKINS[this.currentVfxSkin];
    this.explosionLight.color.setHex(skin.emissiveColor);
    this.explosionLight.position.copy(pos).add(new THREE.Vector3(0, 0.5, 0));
    this.explosionLight.intensity = 16.5;

    const starGeo = this.icoGeoMid.clone();
    const posAttr = starGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(posAttr, i);
      const spike = i % 3 === 0 ? 1.85 : 0.62;
      v.multiplyScalar(spike);
      posAttr.setXYZ(i, v.x, v.y * 0.78, v.z);
    }
    starGeo.computeVertexNormals();

    const starMat = new THREE.MeshStandardMaterial({
      color: skin.coreColor,
      emissive: skin.emissiveColor,
      emissiveIntensity: 4.2,
      roughness: 0.25,
      flatShading: true,
      transparent: true,
      opacity: 0.96,
    });
    const starMesh = new THREE.Mesh(starGeo, starMat);
    starMesh.position.copy(pos);
    starMesh.scale.setScalar(0.18);
    this.transientGroup.add(starMesh);

    this.transients.push({
      mesh: starMesh,
      vel: new THREE.Vector3(0, 0.25, 0),
      rotVel: new THREE.Vector3(1.5, 4.5, 1.2),
      age: 0,
      maxAge: 0.46,
      startScale: 0.2,
      endScale: 0.78,
      gravity: 0,
    });

    this.spawnBurstPuffs(pos, 14, skin.arcColor, 0.085, 0.015, 4.2, 0.58, true, 9.5);
    this.spawnBurstPuffs(pos, 10, skin.smokeTint, 0.16, 0.36, 1.8, 0.85, false, -0.4);
  }

  public spawnMeleeSlash(pos: THREE.Vector3, dirYaw: number, isRed: boolean): void {
    const skin = VFX_SKINS[this.currentVfxSkin];
    const emCol = isRed ? skin.slashRed : skin.slashBlack;

    this.explosionLight.color.setHex(emCol);
    this.explosionLight.position.copy(pos).add(new THREE.Vector3(0, 0.5, 0));
    this.explosionLight.intensity = 7.5;

    const ringGeo = new THREE.RingGeometry(0.32, 0.58, 10, 1, -1.1, 2.2);
    const mat = new THREE.MeshStandardMaterial({
      color: skin.coreColor,
      emissive: emCol,
      emissiveIntensity: 3.2,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      flatShading: true,
    });
    const slash = new THREE.Mesh(ringGeo, mat);
    slash.position.copy(pos).add(new THREE.Vector3(0, 0.52, 0));
    slash.rotation.set(-Math.PI * 0.38, dirYaw, 0.32);
    this.transientGroup.add(slash);
    this.activeArcMeshes.push({ obj: slash, age: 0, maxAge: 0.3 });

    this.spawnBurstPuffs(
      pos.clone().add(new THREE.Vector3(0, 0.45, 0)),
      10,
      emCol,
      0.065,
      0.01,
      3.4,
      0.42,
      true,
      8.0
    );
  }

  public spawnDustOrSplash(pos: THREE.Vector3, isWater = false): void {
    this.spawnBurstPuffs(
      pos.clone().add(new THREE.Vector3(0, 0.06, 0)),
      6,
      isWater ? 0x8ef2f5 : 0xd8b48a,
      0.08,
      isWater ? 0.02 : 0.19,
      1.15,
      0.48,
      false,
      isWater ? 4.5 : -0.3
    );
  }

  private spawnSmokePuff(
    pos: THREE.Vector3,
    colorHex: number,
    startScale: number,
    endScale: number,
    maxAge: number
  ): void {
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.92,
      flatShading: true,
      transparent: true,
      opacity: 0.86,
    });
    const mesh = new THREE.Mesh(this.icoGeoLow, mat);
    mesh.position.copy(pos).add(
      new THREE.Vector3(
        (Math.random() - 0.5) * 0.08,
        (Math.random() - 0.5) * 0.08,
        (Math.random() - 0.5) * 0.08
      )
    );
    mesh.scale.setScalar(startScale);
    this.transientGroup.add(mesh);

    this.transients.push({
      mesh,
      vel: new THREE.Vector3(
        (Math.random() - 0.5) * 0.18,
        0.22 + Math.random() * 0.2,
        (Math.random() - 0.5) * 0.18
      ),
      rotVel: new THREE.Vector3(
        (Math.random() - 0.5) * 1.8,
        (Math.random() - 0.5) * 1.8,
        (Math.random() - 0.5) * 1.8
      ),
      age: 0,
      maxAge,
      startScale,
      endScale,
      gravity: -0.05,
    });
  }

  private spawnBurstPuffs(
    origin: THREE.Vector3,
    count: number,
    colorHex: number,
    startScale: number,
    endScale: number,
    speed: number,
    maxAge: number,
    emissive = false,
    gravity = -0.35
  ): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 3.2 : 0,
        roughness: 0.85,
        flatShading: true,
        transparent: true,
        opacity: 0.92,
      });
      const mesh = new THREE.Mesh(emissive ? this.octGeo : this.icoGeoLow, mat);
      mesh.position.copy(origin);
      mesh.scale.setScalar(startScale);
      this.transientGroup.add(mesh);

      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.45 + Math.random() * 0.75);
      this.transients.push({
        mesh,
        vel: new THREE.Vector3(
          Math.cos(ang) * spd,
          (0.35 + Math.random() * 0.85) * speed * 0.65,
          Math.sin(ang) * spd
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 5,
          (Math.random() - 0.5) * 5,
          (Math.random() - 0.5) * 5
        ),
        age: 0,
        maxAge: maxAge * (0.8 + Math.random() * 0.35),
        startScale,
        endScale,
        gravity,
      });
    }
  }

  public update(dt: number, elapsed: number): void {
    if (this.explosionLight.intensity > 0.01) {
      this.explosionLight.intensity = Math.max(0, this.explosionLight.intensity - dt * 28.0);
    }

    if (this.selectionMesh.visible) {
      this.selectionMesh.scale.setScalar(1.0 + Math.sin(elapsed * 4.5) * 0.06);
    }
    if (this.checkAlertMesh.visible) {
      this.checkAlertMesh.scale.setScalar(1.05 + Math.sin(elapsed * 7.5) * 0.12);
    }
    for (const item of this.moveMarkerMeshes) {
      if (!item.move.captured) {
        item.mesh.rotation.y = elapsed * 2.2;
        item.mesh.position.y = 0.05 + Math.sin(elapsed * 4.0 + item.move.to.file) * 0.015;
      } else {
        item.mesh.scale.setScalar(1.0 + Math.sin(elapsed * 6.0) * 0.08);
      }
    }

    this.smokeSpawnTimer += dt;
    if (this.smokeSpawnTimer >= 0.42 && this.campfireOrigins.length > 0) {
      this.smokeSpawnTimer = 0;
      for (const cf of this.campfireOrigins) {
        this.spawnSmokePuff(
          new THREE.Vector3(cf.x, cf.y + 0.22, cf.z),
          0xc8cfd6,
          0.065,
          0.2,
          1.95
        );
      }
    }

    for (let i = this.transients.length - 1; i >= 0; i--) {
      const p = this.transients[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.transientGroup.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.transients.splice(i, 1);
        continue;
      }
      const u = p.age / p.maxAge;
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;
      const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, u);
      p.mesh.scale.setScalar(Math.max(0.001, sc));
      const mat = p.mesh.material as THREE.MeshStandardMaterial;
      mat.opacity = (1.0 - u * u) * 0.9;
    }

    for (let i = this.activeArcMeshes.length - 1; i >= 0; i--) {
      const a = this.activeArcMeshes[i];
      a.age += dt;
      if (a.age >= a.maxAge) {
        this.transientGroup.remove(a.obj);
        if (a.obj instanceof THREE.Mesh) {
          a.obj.geometry.dispose();
          (a.obj.material as THREE.Material).dispose();
        }
        this.activeArcMeshes.splice(i, 1);
        continue;
      }
      if (a.obj instanceof THREE.Mesh) {
        (a.obj.material as THREE.Material).opacity = 1.0 - a.age / a.maxAge;
      }
    }

    for (const wp of this.weatherParticles) {
      wp.mesh.position.x += (wp.vel.x + Math.sin(elapsed * 1.3 + wp.phase) * 0.18) * dt;
      wp.mesh.position.y += wp.vel.y * dt;
      wp.mesh.position.z += (wp.vel.z + Math.cos(elapsed * 1.1 + wp.phase) * 0.18) * dt;
      wp.mesh.rotation.x += wp.rotVel.x * dt;
      wp.mesh.rotation.y += wp.rotVel.y * dt;

      if (wp.vel.y < 0 && wp.mesh.position.y < -2.2) {
        wp.mesh.position.y = 6.4;
        wp.mesh.position.x = (Math.random() - 0.5) * 15.0;
        wp.mesh.position.z = (Math.random() - 0.5) * 15.0;
      } else if (wp.vel.y > 0 && wp.mesh.position.y > 6.0) {
        wp.mesh.position.y = -1.6;
        wp.mesh.position.x = (Math.random() - 0.5) * 14.5;
        wp.mesh.position.z = (Math.random() - 0.5) * 14.5;
      }
    }
  }
}
