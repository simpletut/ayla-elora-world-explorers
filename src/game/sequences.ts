import * as THREE from 'three';
import { PlanetDefinition } from './types';
import { createSoftParticleTexture } from './proceduralTextures';

/**
 * Intense atmospheric re-entry fire, plasma bow shock, licking hull flames,
 * streaming heat sparks, and exhaust smoke burst overlay attached to the shuttle.
 */
export class SequenceEffects {
  public readonly entryGroup: THREE.Group;
  public readonly entryCone: THREE.Mesh;
  private readonly entryInnerCone: THREE.Mesh;
  private readonly flameTongues: THREE.Mesh[] = [];
  private readonly sparkPoints: THREE.Points;
  private readonly sparkPositions: Float32Array;
  private readonly sparkSpeeds: Float32Array;
  private readonly sparkAngles: Float32Array;
  private readonly sparkRadii: Float32Array;
  private readonly entryLight: THREE.PointLight;

  public readonly plumePoints: THREE.Points;
  private plumePositions: Float32Array;
  private plumeVel: Float32Array;
  private plumeLife: Float32Array;
  private cursor = 0;

  constructor() {
    const tex = createSoftParticleTexture();
    this.entryGroup = new THREE.Group();
    this.entryGroup.visible = false;

    // Outer blazing plasma shroud wrapping the lower/mid hull (tapers upward as fire trails off)
    const coneGeo = new THREE.ConeGeometry(6.8, 22, 24, 1, true);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xff6a1a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.entryCone = new THREE.Mesh(coneGeo, coneMat);
    this.entryCone.position.set(0, 8.2, 0);
    this.entryGroup.add(this.entryCone);

    // Inner incandescent white-gold bow shock right beneath the base of the rocket
    const innerGeo = new THREE.ConeGeometry(4.6, 13.5, 20, 1, true);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xfff3c4,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.entryInnerCone = new THREE.Mesh(innerGeo, innerMat);
    this.entryInnerCone.position.set(0, 4.6, 0);
    this.entryGroup.add(this.entryInnerCone);

    // 6 licking fire ribbons shooting upward around the hull edges
    const tongueGeo = new THREE.ConeGeometry(1.75, 16, 10, 1, true);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const tMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xff7b29 : 0xffb347,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const tongue = new THREE.Mesh(tongueGeo, tMat);
      tongue.position.set(Math.cos(ang) * 3.1, 10.5 + (i % 3) * 1.4, Math.sin(ang) * 3.1);
      tongue.rotation.z = -Math.cos(ang) * 0.14;
      tongue.rotation.x = Math.sin(ang) * 0.14;
      this.entryGroup.add(tongue);
      this.flameTongues.push(tongue);
    }

    // Dynamic fiery bounce light illuminating the rocket skin during re-entry
    this.entryLight = new THREE.PointLight(0xff7a2a, 0, 42, 1.5);
    this.entryLight.position.set(0, 4, 0);
    this.entryGroup.add(this.entryLight);

    // 140 streaking glowing embers & plasma sparks shooting upward past the ship
    const sparkCount = 140;
    this.sparkPositions = new Float32Array(sparkCount * 3);
    this.sparkSpeeds = new Float32Array(sparkCount);
    this.sparkAngles = new Float32Array(sparkCount);
    this.sparkRadii = new Float32Array(sparkCount);
    for (let i = 0; i < sparkCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 2.4 + Math.random() * 5.8;
      this.sparkAngles[i] = a;
      this.sparkRadii[i] = r;
      this.sparkSpeeds[i] = 28 + Math.random() * 44;
      this.sparkPositions[i * 3] = Math.cos(a) * r;
      this.sparkPositions[i * 3 + 1] = -2 + Math.random() * 34;
      this.sparkPositions[i * 3 + 2] = Math.sin(a) * r;
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    const sparkMat = new THREE.PointsMaterial({
      map: tex,
      size: 2.3,
      color: 0xffc870,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkPoints = new THREE.Points(sparkGeo, sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.entryGroup.add(this.sparkPoints);

    // Landing/takeoff ground exhaust dust plume
    const count = 160;
    this.plumePositions = new Float32Array(count * 3);
    this.plumeVel = new Float32Array(count * 3);
    this.plumeLife = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.plumePositions[i * 3 + 1] = -9999;
      this.plumeLife[i] = 99;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.plumePositions, 3));
    const pMat = new THREE.PointsMaterial({
      map: tex,
      size: 6.5,
      color: 0xf1f5f9,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.plumePoints = new THREE.Points(pGeo, pMat);
    this.plumePoints.frustumCulled = false;
  }

  public setPlumeColor(hex: number): void {
    (this.plumePoints.material as THREE.PointsMaterial).color.setHex(hex);
  }

  public setEntryGlow(color: number, intensity: number, dt = 0.016, elapsed = 0): void {
    const k = THREE.MathUtils.clamp(intensity, 0, 1.25);
    this.entryGroup.visible = k > 0.02;
    if (!this.entryGroup.visible) {
      this.entryLight.intensity = 0;
      return;
    }

    const pulse = 0.86 + Math.sin(elapsed * 37) * 0.14 + Math.cos(elapsed * 61) * 0.08;
    const outerMat = this.entryCone.material as THREE.MeshBasicMaterial;
    outerMat.color.setHex(color);
    outerMat.opacity = Math.min(0.86, k * 0.72 * pulse);
    this.entryCone.scale.set(0.95 + k * 0.25, 0.85 + k * 0.42 * pulse, 0.95 + k * 0.25);
    this.entryCone.rotation.y += dt * 4.5;

    const innerMat = this.entryInnerCone.material as THREE.MeshBasicMaterial;
    innerMat.opacity = Math.min(0.95, k * 0.88 * (0.9 + Math.sin(elapsed * 49) * 0.1));
    this.entryInnerCone.scale.set(0.92 + k * 0.18, 0.9 + k * 0.32, 0.92 + k * 0.18);

    for (let i = 0; i < this.flameTongues.length; i++) {
      const tongue = this.flameTongues[i];
      const tMat = tongue.material as THREE.MeshBasicMaterial;
      const flicker = 0.65 + 0.35 * Math.sin(elapsed * (32 + i * 7) + i * 1.4);
      tMat.opacity = Math.min(0.82, k * 0.75 * flicker);
      tongue.scale.set(0.85 + k * 0.35, 0.75 + k * 0.65 * flicker, 0.85 + k * 0.35);
      const ang = (i / this.flameTongues.length) * Math.PI * 2 + Math.sin(elapsed * 5 + i) * 0.08;
      tongue.position.x = Math.cos(ang) * (2.8 + Math.sin(elapsed * 22 + i) * 0.35);
      tongue.position.z = Math.sin(ang) * (2.8 + Math.cos(elapsed * 19 + i) * 0.35);
    }

    this.entryLight.color.setHex(color);
    this.entryLight.intensity = k * 34 * pulse;

    // Stream glowing embers straight UP past the plunging rocket hull
    const sMat = this.sparkPoints.material as THREE.PointsMaterial;
    sMat.color.setHex(color).lerp(new THREE.Color(0xfff4d6), 0.45);
    sMat.opacity = Math.min(0.95, k * 0.92);
    for (let i = 0; i < this.sparkSpeeds.length; i++) {
      this.sparkPositions[i * 3 + 1] += this.sparkSpeeds[i] * dt * (0.65 + k * 0.7);
      if (this.sparkPositions[i * 3 + 1] > 32) {
        const a = Math.random() * Math.PI * 2;
        const r = 2.0 + Math.random() * 5.6;
        this.sparkAngles[i] = a;
        this.sparkRadii[i] = r;
        this.sparkPositions[i * 3] = Math.cos(a) * r;
        this.sparkPositions[i * 3 + 1] = -2 - Math.random() * 4;
        this.sparkPositions[i * 3 + 2] = Math.sin(a) * r;
      } else {
        const swirl = this.sparkAngles[i] + elapsed * 0.35;
        const spread = this.sparkRadii[i] * (1 + Math.max(0, this.sparkPositions[i * 3 + 1]) * 0.015);
        this.sparkPositions[i * 3] = Math.cos(swirl) * spread;
        this.sparkPositions[i * 3 + 2] = Math.sin(swirl) * spread;
      }
    }
    this.sparkPoints.geometry.attributes.position.needsUpdate = true;
  }

  public resetParticles(): void {
    for (let i = 0; i < this.plumeLife.length; i++) {
      this.plumePositions[i * 3 + 1] = -9999;
      this.plumeLife[i] = 99;
    }
    this.plumePoints.geometry.attributes.position.needsUpdate = true;
  }

  public emitBurst(
    origin: THREE.Vector3,
    count: number,
    spreadXZ: number,
    speedYMin: number,
    speedYMax: number
  ): void {
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.plumeLife.length;
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * 2.2;
      this.plumePositions[i * 3] = origin.x + Math.cos(ang) * r;
      this.plumePositions[i * 3 + 1] = origin.y + Math.random() * 0.8;
      this.plumePositions[i * 3 + 2] = origin.z + Math.sin(ang) * r;
      this.plumeVel[i * 3] = Math.cos(ang) * spreadXZ * (0.4 + Math.random() * 0.8);
      this.plumeVel[i * 3 + 1] = speedYMin + Math.random() * (speedYMax - speedYMin);
      this.plumeVel[i * 3 + 2] = Math.sin(ang) * spreadXZ * (0.4 + Math.random() * 0.8);
      this.plumeLife[i] = 0;
    }
  }

  public updateParticles(dt: number): void {
    for (let i = 0; i < this.plumeLife.length; i++) {
      this.plumeLife[i] += dt;
      if (this.plumeLife[i] > 2.4) {
        this.plumePositions[i * 3 + 1] = -9999;
        continue;
      }
      this.plumePositions[i * 3] += this.plumeVel[i * 3] * dt;
      this.plumePositions[i * 3 + 1] += this.plumeVel[i * 3 + 1] * dt;
      this.plumePositions[i * 3 + 2] += this.plumeVel[i * 3 + 2] * dt;
      this.plumeVel[i * 3] *= 0.96;
      this.plumeVel[i * 3 + 2] *= 0.96;
    }
    this.plumePoints.geometry.attributes.position.needsUpdate = true;
  }

  public getEntryPhaseLabel(world: PlanetDefinition, t: number): string {
    if (t < 0.22) {
      return world.hasAtmosphere
        ? `Atmospheric Impact — Steer With Arrows`
        : `Entering ${world.name} Descent — Steer With Arrows`;
    }
    if (t < 0.44) {
      return world.hasAtmosphere
        ? `Heat Shield Burning — ${world.name} Atmosphere`
        : `Powered Descent — ${world.name}`;
    }
    if (t < 0.66) {
      return world.isGasGiant
        ? `Deep Atmosphere — ${world.name} Storm`
        : world.hasAtmosphere
        ? `Descending Through ${world.name} Atmosphere`
        : `Approaching ${world.name} Surface`;
    }
    if (t < 0.85) {
      return 'Surface Ahead — Retro-Rocket Braking';
    }
    return 'Touchdown — Welcome to ' + world.name;
  }

  public dispose(): void {
    this.entryCone.geometry.dispose();
    (this.entryCone.material as THREE.Material).dispose();
    this.entryInnerCone.geometry.dispose();
    (this.entryInnerCone.material as THREE.Material).dispose();
    if (this.flameTongues.length > 0) {
      this.flameTongues[0].geometry.dispose();
      for (const tongue of this.flameTongues) {
        (tongue.material as THREE.Material).dispose();
      }
    }
    this.sparkPoints.geometry.dispose();
    (this.sparkPoints.material as THREE.Material).dispose();
    this.plumePoints.geometry.dispose();
    (this.plumePoints.material as THREE.Material).dispose();
  }
}
