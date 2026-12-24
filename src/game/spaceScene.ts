import * as THREE from 'three';
import {
  DISCOVERY_TARGETS,
  PLANET_DEFINITIONS,
  SUN_RADIUS,
} from './worldDefinitions';
import { DiscoveryTarget, PlanetDefinition, PlanetId, SpacePlanetLabel } from './types';
import { AssetManager, normalizeModel } from './assetLoader';
import {
  createCloudLayerTexture,
  createMercuryTexture,
  createRingTexture,
  createSoftParticleTexture,
  createUranusTexture,
} from './proceduralTextures';
import { SPACE_PLANET_MAPS } from './worldAssets';
import { SpaceGameCallbacks, SpaceGamesController } from './spaceGames';
import { SpaceGameKind } from './types';

interface ExtraPlanetMaps {
  normal?: THREE.Texture | null;
  specular?: THREE.Texture | null;
  clouds?: THREE.Texture | null;
  lights?: THREE.Texture | null;
}

export interface SpacePlanetNode {
  def: PlanetDefinition;
  group: THREE.Group;
  mesh: THREE.Mesh;
  cloudMesh?: THREE.Mesh;
  nightMesh?: THREE.Mesh;
  orbitAngle: number;
  worldPos: THREE.Vector3;
}

export interface SpaceDiscoveryNode {
  def: DiscoveryTarget;
  group: THREE.Group;
  beacon: THREE.Mesh;
  found: boolean;
  worldPos: THREE.Vector3;
  orbitAngle: number;
}

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _camGoal = new THREE.Vector3();
const _camLook = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();
const _tmpVec2 = new THREE.Vector3();
const _tmpVec3 = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

type TourTargetId = 'overview_intro' | 'sun' | PlanetId | 'vantage';

interface GuidedTourStop {
  id: TourTargetId;
  name: string;
  subtitle: string;
  duration: number;
  distMult: number;
  elevation: number;
  sweepArc: number;
  sunSideBias: number;
}

// ~84s documentary pacing: full Solar System orbit overview (fast -> slow), then Sun, Earth, Moon, Jupiter, Mars, and the rest
const GUIDED_TOUR_STOPS: GuidedTourStop[] = [
  {
    id: 'overview_intro',
    name: 'Our Solar System',
    subtitle: 'Watch all the planets orbit around the Sun',
    duration: 9.0,
    distMult: 1,
    elevation: 0.56,
    sweepArc: 0.34,
    sunSideBias: 1,
  },
  {
    id: 'sun',
    name: 'The Sun',
    subtitle: 'Our glowing star at the center of our solar system',
    duration: 7.5,
    distMult: 5.6,
    elevation: 0.28,
    sweepArc: 0.5,
    sunSideBias: 1.0,
  },
  {
    id: 'earth',
    name: 'Earth',
    subtitle: 'Our blue ocean home, spinning in space',
    duration: 7.5,
    distMult: 4.5,
    elevation: 0.22,
    sweepArc: 0.58,
    sunSideBias: 0.82,
  },
  {
    id: 'moon',
    name: 'The Moon',
    subtitle: 'Earth’s rocky neighbor orbiting around us',
    duration: 6.0,
    distMult: 4.6,
    elevation: 0.2,
    sweepArc: -0.5,
    sunSideBias: 0.78,
  },
  {
    id: 'jupiter',
    name: 'Jupiter',
    subtitle: 'The giant striped planet spinning in deep space',
    duration: 7.5,
    distMult: 4.4,
    elevation: 0.24,
    sweepArc: -0.56,
    sunSideBias: 0.78,
  },
  {
    id: 'mars',
    name: 'Mars',
    subtitle: 'The dusty red planet',
    duration: 6.0,
    distMult: 4.5,
    elevation: 0.24,
    sweepArc: 0.56,
    sunSideBias: 0.76,
  },
  {
    id: 'mercury',
    name: 'Mercury',
    subtitle: 'The small rocky planet closest to the Sun',
    duration: 5.5,
    distMult: 4.6,
    elevation: 0.22,
    sweepArc: 0.56,
    sunSideBias: 0.76,
  },
  {
    id: 'venus',
    name: 'Venus',
    subtitle: 'Wrapped in bright golden clouds',
    duration: 5.5,
    distMult: 4.3,
    elevation: 0.18,
    sweepArc: -0.52,
    sunSideBias: 0.78,
  },
  {
    id: 'saturn',
    name: 'Saturn',
    subtitle: 'Famous for its bright icy rings',
    duration: 8.5,
    distMult: 4.9,
    elevation: 0.46,
    sweepArc: 0.62,
    sunSideBias: 0.8,
  },
  {
    id: 'uranus',
    name: 'Uranus',
    subtitle: 'A pale blue ice giant',
    duration: 5.5,
    distMult: 4.4,
    elevation: 0.3,
    sweepArc: -0.48,
    sunSideBias: 0.78,
  },
  {
    id: 'neptune',
    name: 'Neptune',
    subtitle: 'A deep blue windy world',
    duration: 5.5,
    distMult: 4.4,
    elevation: 0.26,
    sweepArc: 0.5,
    sunSideBias: 0.78,
  },
  {
    id: 'pluto',
    name: 'Pluto',
    subtitle: 'A tiny icy world far from the Sun',
    duration: 5.5,
    distMult: 5.3,
    elevation: 0.25,
    sweepArc: -0.45,
    sunSideBias: 0.76,
  },
  {
    id: 'vantage',
    name: 'Your Turn!',
    subtitle: 'Choose a planet and start exploring',
    duration: 5.0,
    distMult: 1,
    elevation: 0.52,
    sweepArc: 0,
    sunSideBias: 1,
  },
];

function createAtmosphereMaterial(color: number, intensity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      glowColor: { value: new THREE.Color(color) },
      intensity: { value: intensity },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 glowColor;
      uniform float intensity;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float nLen = length(vNormal);
        float vLen = length(vViewDir);
        vec3 n = nLen > 0.0001 ? vNormal / nLen : vec3(0.0, 0.0, 1.0);
        vec3 v = vLen > 0.0001 ? vViewDir / vLen : vec3(0.0, 0.0, 1.0);
        float backFace = clamp(-dot(n, v), 0.0, 1.0);
        float alpha = clamp(pow(max(backFace, 0.0001), 2.2) * intensity * 0.95, 0.0, 1.0);
        gl_FragColor = vec4(clamp(glowColor, 0.0, 1.5), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
  });
}

function createInnerLimbAtmosphereMaterial(color: number, intensity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      glowColor: { value: new THREE.Color(color) },
      intensity: { value: intensity },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 glowColor;
      uniform float intensity;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float nLen = length(vNormal);
        float vLen = length(vViewDir);
        vec3 n = nLen > 0.0001 ? vNormal / nLen : vec3(0.0, 0.0, 1.0);
        vec3 v = vLen > 0.0001 ? vViewDir / vLen : vec3(0.0, 0.0, 1.0);
        float rim = clamp(1.0 - max(0.0, dot(n, v)), 0.0, 1.0);
        float alpha = clamp(pow(max(rim, 0.0001), 3.8) * intensity * 0.48, 0.0, 1.0);
        gl_FragColor = vec4(clamp(glowColor, 0.0, 1.5), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

function createSunCoronaMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      innerColor: { value: new THREE.Color(0xfff0c2) },
      outerColor: { value: new THREE.Color(0xff7718) },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vPos;
      void main() {
        vPos = position;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 innerColor;
      uniform vec3 outerColor;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vPos;
      void main() {
        float nLen = length(vNormal);
        float vLen = length(vViewDir);
        vec3 n = nLen > 0.0001 ? vNormal / nLen : vec3(0.0, 0.0, 1.0);
        vec3 v = vLen > 0.0001 ? vViewDir / vLen : vec3(0.0, 0.0, 1.0);
        float rim = clamp(1.0 - max(0.0, dot(n, v)), 0.0, 1.0);
        float shimmer = 0.88 + 0.12 * sin(vPos.x * 0.12 + uTime * 2.1) * cos(vPos.y * 0.14 - uTime * 1.7);
        float glow = clamp(pow(max(rim, 0.0001), 2.2) * shimmer, 0.0, 1.0);
        vec3 col = clamp(mix(innerColor, outerColor, rim) * 1.9, 0.0, 2.2);
        gl_FragColor = vec4(col, clamp(glow * 0.65, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

export class SpaceSceneController {
  public readonly scene = new THREE.Scene();
  public readonly planets = new Map<PlanetId, SpacePlanetNode>();
  public readonly discoveries: SpaceDiscoveryNode[] = [];
  public readonly shipGroup = new THREE.Group();
  public shipModelContainer = new THREE.Group();

  private exhaustCones: THREE.Mesh[] = [];
  private exhaustInnerCones: THREE.Mesh[] = [];
  private exhaustTrailOffset = -8.1;
  private isSaturnVActive = false;
  private leftNavLight: THREE.Mesh | null = null;
  private rightNavLight: THREE.Mesh | null = null;
  private exhaustPoints!: THREE.Points;
  private exhaustPositions!: Float32Array;
  private exhaustVelocities!: Float32Array;
  private exhaustAges!: Float32Array;
  private exhaustCursor = 0;

  private sunCoronaMat!: THREE.ShaderMaterial;
  private sunMesh!: THREE.Mesh;

  // Ship flight kinematics
  public shipPos = new THREE.Vector3();
  public shipYaw = 0;
  public shipPitch = 0;
  public shipRoll = 0;
  public speed = 0;
  public readonly maxSpeed = 260;
  public readonly minSpeed = 0;
  public throttle = 0;

  public skyIsExr = false;
  private skySphereMesh: THREE.Mesh | null = null;
  private targetLine: THREE.Line | null = null;
  private targetLinePositions = new Float32Array(6);

  // Free-look camera offset around ship (independent of ship steering!)
  public camYawOffset = 0;
  public camPitchOffset = 0;
  public camDistance = 42;

  // Full Solar System Orbit overview state
  public overviewMode = false;
  public overviewYaw = 0.65;
  public overviewPitch = 0.58;
  public overviewDistance = 2900;
  public orbitSpeedMultiplier = 50;
  private overviewMarkers: Array<{ sprite: THREE.Sprite; planetId: PlanetId }> = [];
  private orbitLines: THREE.Line[] = [];
  private shipMarker: THREE.Sprite | null = null;

  // Opening guided automatic solar-system tour state
  public tourActive = false;
  public tourCompleted = false;
  public tourStopIndex = 0;
  private tourStopElapsed = 0;
  private tourCamPos = new THREE.Vector3();
  private tourLookSmooth = new THREE.Vector3();
  private readonly tourShowcaseCount = 11; // Sun through Pluto (including Earth & Moon)

  private particleTex = createSoftParticleTexture();
  private maxAnisotropy: number;

  // Optional Asteroid Dodge Game Mode (completely isolated from normal flight!)
  public gameModeActive = false;
  public readonly games = new SpaceGamesController();
  public gameModeOver = false;
  public readonly gameMaxLives = 3;
  public gameLives = 3;
  public gameScore = 0;
  public gameBestScore = 0;
  public gameHitFlash = 0;
  public gameSurvivalTime = 0;
  public gameLevel = 1;
  public gameRecharging = false;

  private readonly gameLaneY = 1450;
  private gameGroup = new THREE.Group();
  private asteroids: Array<{
    mesh: THREE.Mesh;
    radius: number;
    spin: THREE.Vector3;
    speedScale: number;
    scored: boolean;
  }> = [];
  private gameBurstPoints: THREE.Points | null = null;
  private gameBurstPos: Float32Array | null = null;
  private gameBurstVel: Float32Array | null = null;
  private gameBurstLife = 0;
  private gameInvulnTimer = 0;
  private gameRechargeTimer = 0;
  private gameShake = 0;
  private gameSpeed = 48;
  private gameShipX = 0;
  private gameShipY = 1450;
  private savedFlightState: {
    pos: THREE.Vector3;
    yaw: number;
    pitch: number;
    roll: number;
    speed: number;
    throttle: number;
    overview: boolean;
    camYaw: number;
    camPitch: number;
    camDist: number;
  } | null = null;

  constructor(maxAnisotropy = 4) {
    this.maxAnisotropy = maxAnisotropy;
    this.scene.background = new THREE.Color(0x02040a);

    try {
      const stored = window.localStorage.getItem('sol_voyage_best_score');
      if (stored) this.gameBestScore = Math.max(0, parseInt(stored, 10) || 0);
    } catch {
      // Ignore storage access errors
    }

    this.buildLights();
    this.buildStarfieldOverlay();
    this.buildSun();
    this.buildShipRig();
    this.buildTargetGuideLine();
    this.buildAsteroidGameRig();
  }

  private buildLights(): void {
    // Primary real solar point light at origin (no decay so outer planets stay lit)
    const sunLight = new THREE.PointLight(0xfff4e0, 2.05, 0, 0);
    sunLight.position.set(0, 0, 0);
    this.scene.add(sunLight);

    // Subtle cool starlight hemisphere fill so night sides keep form without washing out shadows
    const hemi = new THREE.HemisphereLight(0x5275ad, 0x0b0f18, 0.22);
    this.scene.add(hemi);
  }

  private buildStarfieldOverlay(): void {
    // Crisp layered background star points (complements the NASA star map sky)
    const count = 2400;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const r = 3600 + Math.random() * 1400;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const t = Math.random();
      if (t < 0.2) col.setHex(0xb8d4ff);
      else if (t < 0.35) col.setHex(0xffe2b8);
      else col.setHex(0xf1f5f9);
      const bright = 0.55 + Math.random() * 0.45;
      colors[i * 3] = col.r * bright;
      colors[i * 3 + 1] = col.g * bright;
      colors[i * 3 + 2] = col.b * bright;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 6,
      sizeAttenuation: true,
      vertexColors: true,
      map: this.particleTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    });
    const stars = new THREE.Points(geo, mat);
    this.scene.add(stars);
  }

  public applySkyTexture(texture: THREE.Texture | null, isExr: boolean): void {
    if (!texture) return;
    if (this.skySphereMesh) {
      this.scene.remove(this.skySphereMesh);
      this.skySphereMesh.geometry.dispose();
      (this.skySphereMesh.material as THREE.Material).dispose();
    }
    const mat = new THREE.MeshBasicMaterial({
      map: texture,
      side: THREE.BackSide,
      depthWrite: false,
      color: isExr ? new THREE.Color(1.0, 1.0, 1.0) : new THREE.Color(0.82, 0.85, 0.92),
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(5200, 48, 32), mat);
    sky.renderOrder = -10;
    this.scene.add(sky);
    this.skySphereMesh = sky;
    this.skyIsExr = isExr;
  }

  private buildSun(): void {
    const sunGeo = new THREE.SphereGeometry(SUN_RADIUS, 48, 32);
    const sunMat = new THREE.MeshBasicMaterial({
      color: 0xffebb8,
    });
    this.sunMesh = new THREE.Mesh(sunGeo, sunMat);
    this.scene.add(this.sunMesh);

    // Inner bright flare shell for bloom pickup
    const coronaGeo = new THREE.SphereGeometry(SUN_RADIUS * 1.18, 40, 28);
    this.sunCoronaMat = createSunCoronaMaterial();
    const corona = new THREE.Mesh(coronaGeo, this.sunCoronaMat);
    this.scene.add(corona);

    // Wide soft additive sprite halo
    const haloMat = new THREE.SpriteMaterial({
      map: this.particleTex,
      color: 0xff9b38,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.scale.setScalar(SUN_RADIUS * 6.8);
    this.scene.add(halo);
  }

  private buildShipRig(): void {
    this.shipGroup.add(this.shipModelContainer);

    // 3 engine exhaust cones positioned behind the shuttle
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0x67d4ff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coneOffsets: Array<[number, number, number]> = [
      [0, 0.35, -5.2],
      [-0.62, -0.25, -5.2],
      [0.62, -0.25, -5.2],
    ];
    for (const [cx, cy, cz] of coneOffsets) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 3.8, 12, 1, true), coneMat.clone());
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(cx, cy, cz);
      this.shipGroup.add(cone);
      this.exhaustCones.push(cone);
    }

    // Subtle cockpit nav lights
    this.leftNavLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xef4444 })
    );
    this.leftNavLight.position.set(-3.4, -0.2, -1.8);
    this.shipGroup.add(this.leftNavLight);

    this.rightNavLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x22c55e })
    );
    this.rightNavLight.position.set(3.4, -0.2, -1.8);
    this.shipGroup.add(this.rightNavLight);

    // Trailing exhaust particle buffer in world space
    const count = 90;
    this.exhaustPositions = new Float32Array(count * 3);
    this.exhaustVelocities = new Float32Array(count * 3);
    this.exhaustAges = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.exhaustPositions[i * 3 + 1] = -99999;
      this.exhaustAges[i] = 1;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.exhaustPositions, 3));
    const pMat = new THREE.PointsMaterial({
      map: this.particleTex,
      size: 3.4,
      color: 0xffb366,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.exhaustPoints = new THREE.Points(pGeo, pMat);
    this.exhaustPoints.frustumCulled = false;
    this.scene.add(this.exhaustPoints);

    this.scene.add(this.shipGroup);
  }

  /**
   * Reconfigure the rear exhaust rig for the tall Saturn V rocket's 5 F-1 main engines
   * (1 center + 4 outer cross pattern) using exact nozzle positions from Saturn V.glb.
   */
  private configureSaturnVRig(rearZ: number, scale: number): void {
    for (const cone of [...this.exhaustCones, ...this.exhaustInnerCones]) {
      this.shipGroup.remove(cone);
      cone.geometry.dispose();
      (cone.material as THREE.Material).dispose();
    }
    this.exhaustCones = [];
    this.exhaustInnerCones = [];

    // Exact raw (dx, dz) nozzle offsets relative to rocket center in Saturn V.glb
    const rawNozzles: Array<[number, number]> = [
      [0, 0],
      [-0.455, -0.335],
      [0.335, -0.455],
      [0.46, 0.335],
      [-0.33, 0.455],
    ];
    const bellRadius = Math.max(0.18, 0.23 * scale);
    const outerLen = 4.6;
    const innerLen = 2.6;

    const outerGeo = new THREE.ConeGeometry(bellRadius * 1.18, outerLen, 14, 1, true);
    outerGeo.translate(0, outerLen * 0.5, 0);
    const innerGeo = new THREE.ConeGeometry(bellRadius * 0.62, innerLen, 12, 1, true);
    innerGeo.translate(0, innerLen * 0.5, 0);

    for (const [rx, rz] of rawNozzles) {
      // After rotationX = +PI/2, raw (x, y, z) -> (x, -z, y)
      const nx = rx * scale;
      const ny = -rz * scale;

      const outerCone = new THREE.Mesh(
        outerGeo.clone(),
        new THREE.MeshBasicMaterial({
          color: 0xff8a2b,
          transparent: true,
          opacity: 0.82,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      outerCone.rotation.x = -Math.PI / 2;
      outerCone.position.set(nx, ny, rearZ + 0.04);
      this.shipGroup.add(outerCone);
      this.exhaustCones.push(outerCone);

      const innerCone = new THREE.Mesh(
        innerGeo.clone(),
        new THREE.MeshBasicMaterial({
          color: 0xfff3c4,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      innerCone.rotation.x = -Math.PI / 2;
      innerCone.position.set(nx, ny, rearZ + 0.05);
      this.shipGroup.add(innerCone);
      this.exhaustInnerCones.push(innerCone);
    }

    outerGeo.dispose();
    innerGeo.dispose();

    this.exhaustTrailOffset = rearZ - 0.65;
    this.isSaturnVActive = true;

    // Move subtle red/green nav beacons to opposite stabilizing fins at the base
    if (this.leftNavLight) {
      this.leftNavLight.position.set(-1.12 * scale, 0, rearZ + 0.95 * scale);
    }
    if (this.rightNavLight) {
      this.rightNavLight.position.set(1.12 * scale, 0, rearZ + 0.95 * scale);
    }
  }

  private buildTargetGuideLine(): void {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.targetLinePositions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.35,
    });
    this.targetLine = new THREE.Line(geo, mat);
    this.targetLine.visible = false;
    this.scene.add(this.targetLine);

    // Subtle locator sprite on the player shuttle visible in zoomed-out Orbit view
    this.shipMarker = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.particleTex,
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      })
    );
    this.shipMarker.scale.setScalar(85);
    this.shipMarker.visible = false;
    this.shipGroup.add(this.shipMarker);
  }

  public async populateAssets(
    assets: AssetManager,
    onProgress: (fraction: number, label: string) => void
  ): Promise<void> {
    const totalSteps = 12 + DISCOVERY_TARGETS.length;
    let doneSteps = 0;
    const step = (label: string) => {
      doneSteps++;
      onProgress(Math.min(1, doneSteps / totalSteps), label);
    };

    // 1. Load Tycho JPG sky map first so space is immediately rich
    onProgress(0.05, 'Loading star map');
    const tycho = await assets.loadTexture('tycho', 12000);
    if (tycho) {
      tycho.mapping = THREE.EquirectangularReflectionMapping;
      this.applySkyTexture(tycho, false);
    }
    step('Star map ready');

    // Fire off high-res EXR star map upgrade in background (never blocks game boot!)
    void assets.loadExrSky(35000).then((exr) => {
      if (exr) {
        this.applySkyTexture(exr, true);
      }
    });

    // 2. Load the tall NASA Saturn V rocket as the player ship in space
    onProgress(0.12, 'Loading Saturn V rocket');
    const rocketRaw = await assets.loadModel('saturnV', 'space', 22000);
    const targetSize = 15.0;
    const rocketNorm = normalizeModel(rocketRaw, {
      targetSize,
      alignBottom: false,
      rotationX: Math.PI / 2,
    });
    rocketNorm.updateMatrixWorld(true);
    const rocketBox = new THREE.Box3().setFromObject(rocketNorm);
    const exactScale = targetSize / 12.99;
    this.shipModelContainer.add(rocketNorm);
    this.configureSaturnVRig(rocketBox.min.z, exactScale);
    step('Saturn V rocket ready');

    // 3. Load planets & textures (upgrade Earth & Moon with high-detail maps, NASA fallbacks kept)
    const planetLoads = PLANET_DEFINITIONS.map(async (def) => {
      let map: THREE.Texture | null = null;
      let extraMaps: ExtraPlanetMaps | undefined;

      if (def.id === 'earth') {
        const [ec, en, es, ecl, el] = await Promise.all([
          assets.loadExternalTexture(SPACE_PLANET_MAPS.earthColor, 'space', true, 1, 1, 14000),
          assets.loadExternalTexture(SPACE_PLANET_MAPS.earthNormal, 'space', false, 1, 1, 14000),
          assets.loadExternalTexture(SPACE_PLANET_MAPS.earthSpecular, 'space', false, 1, 1, 14000),
          assets.loadExternalTexture(SPACE_PLANET_MAPS.earthClouds, 'space', true, 1, 1, 14000),
          assets.loadExternalTexture(SPACE_PLANET_MAPS.earthLights, 'space', true, 1, 1, 14000),
        ]);
        map = ec ?? (def.textureKey ? await assets.loadTexture(def.textureKey, 12000) : null);
        extraMaps = { normal: en, specular: es, clouds: ecl, lights: el };
      } else if (def.id === 'moon') {
        const mc = await assets.loadExternalTexture(SPACE_PLANET_MAPS.moonColor, 'space', true, 1, 1, 14000);
        map = mc ?? (def.textureKey ? await assets.loadTexture(def.textureKey, 12000) : null);
      } else if (def.proceduralTexture === 'mercury') {
        map = createMercuryTexture(this.maxAnisotropy);
      } else if (def.proceduralTexture === 'uranus') {
        map = createUranusTexture(this.maxAnisotropy);
      } else if (def.textureKey) {
        map = await assets.loadTexture(def.textureKey, 12000);
      }
      this.addPlanetNode(def, map, extraMaps);
      step(`Charted ${def.name}`);
    });
    await Promise.all(planetLoads);

    // Position ship at an elevated vantage point looking down over the Sun and orbiting planets
    this.updateOrbitPositions(0);
    this.placeShipAtSolarVantage();

    // 4. Load discoverable spacecraft (ISS B, Hubble, JWST, Juno, Cassini, Voyager)
    const probeLoads = DISCOVERY_TARGETS.map(async (def) => {
      const raw = await assets.loadModel(def.assetKey, 'space', 16000);
      const norm = normalizeModel(raw, { targetSize: def.targetSize });
      const group = new THREE.Group();
      group.add(norm);

      // Subtle discovery locator ring
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(def.targetSize * 0.85, 0.14, 8, 32),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.45,
          depthWrite: false,
        })
      );
      group.add(ring);

      this.scene.add(group);
      this.discoveries.push({
        def,
        group,
        beacon: ring,
        found: false,
        worldPos: new THREE.Vector3(),
        orbitAngle: Math.random() * Math.PI * 2,
      });
      step(`Deployed ${def.name}`);
    });
    await Promise.all(probeLoads);
    this.updateOrbitPositions(0);
  }

  private addPlanetNode(
    def: PlanetDefinition,
    map: THREE.Texture | null,
    extraMaps?: ExtraPlanetMaps
  ): void {
    const group = new THREE.Group();
    const geo = new THREE.SphereGeometry(def.radius, 56, 36);
    const mat: THREE.Material =
      def.id === 'earth' && extraMaps?.specular
        ? new THREE.MeshPhongMaterial({
            map: map ?? undefined,
            normalMap: extraMaps.normal ?? undefined,
            normalScale: new THREE.Vector2(0.85, 0.85),
            specularMap: extraMaps.specular,
            specular: new THREE.Color(0x4b7bb5),
            shininess: 22,
          })
        : new THREE.MeshStandardMaterial({
            map: map ?? undefined,
            normalMap: extraMaps?.normal ?? undefined,
            color: map ? 0xffffff : new THREE.Color(def.accentHex),
            roughness: def.isGasGiant ? 0.85 : 0.92,
            metalness: 0.04,
            envMapIntensity: 0.25,
          });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.z = def.axialTilt;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);

    // Night-side city lights for Earth (masked smoothly by direction to Sun at origin)
    let nightMesh: THREE.Mesh | undefined;
    if (def.id === 'earth' && extraMaps?.lights) {
      const nightGeo = new THREE.SphereGeometry(def.radius * 1.005, 48, 32);
      const nightMat = new THREE.ShaderMaterial({
        uniforms: {
          uLightsMap: { value: extraMaps.lights },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          void main() {
            vUv = uv;
            vec4 worldPosition = modelMatrix * vec4(position, 1.0);
            vWorldPos = worldPosition.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * worldPosition;
          }
        `,
        fragmentShader: `
          uniform sampler2D uLightsMap;
          varying vec2 vUv;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          void main() {
            float posLen = length(vWorldPos);
            vec3 toSun = posLen > 0.0001 ? -vWorldPos / posLen : vec3(0.0, 0.0, 1.0);
            float nLen = length(vWorldNormal);
            vec3 wn = nLen > 0.0001 ? vWorldNormal / nLen : vec3(0.0, 1.0, 0.0);
            float ndl = dot(wn, toSun);
            float nightMask = smoothstep(0.14, -0.24, ndl);
            vec3 lights = clamp(texture2D(uLightsMap, vUv).rgb * nightMask * 1.35, 0.0, 1.8);
            float alpha = clamp(max(lights.r, max(lights.g, lights.b)), 0.0, 1.0);
            if (alpha < 0.02) discard;
            gl_FragColor = vec4(lights, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      nightMesh = new THREE.Mesh(nightGeo, nightMat);
      nightMesh.rotation.z = def.axialTilt;
      group.add(nightMesh);
    }

    // Cloud shell for Earth & Venus
    let cloudMesh: THREE.Mesh | undefined;
    if (def.hasClouds) {
      const useEarthClouds = def.id === 'earth' && !!extraMaps?.clouds;
      const cTex = useEarthClouds
        ? extraMaps!.clouds!
        : createCloudLayerTexture(def.id === 'venus' ? '#e6b270' : '#f1f5f9', def.id === 'venus' ? 0.65 : 0.38);
      const cGeo = new THREE.SphereGeometry(def.radius * 1.018, 44, 30);
      const cMat = new THREE.MeshStandardMaterial({
        map: cTex,
        transparent: true,
        opacity: def.id === 'venus' ? 0.52 : useEarthClouds ? 0.78 : 0.38,
        depthWrite: false,
        roughness: 0.96,
        envMapIntensity: 0.06,
      });
      cloudMesh = new THREE.Mesh(cGeo, cMat);
      cloudMesh.rotation.z = def.axialTilt;
      group.add(cloudMesh);
    }

    // Atmosphere Fresnel glow: thin inner limb + soft BackSide outer halo (no solid circle!)
    if (def.atmosphereIntensity > 0.05) {
      const innerAtmoGeo = new THREE.SphereGeometry(def.radius * 1.022, 40, 28);
      const innerAtmoMat = createInnerLimbAtmosphereMaterial(def.atmosphereColor, def.atmosphereIntensity);
      group.add(new THREE.Mesh(innerAtmoGeo, innerAtmoMat));

      const outerAtmoGeo = new THREE.SphereGeometry(def.radius * 1.13, 40, 28);
      const outerAtmoMat = createAtmosphereMaterial(def.atmosphereColor, def.atmosphereIntensity);
      group.add(new THREE.Mesh(outerAtmoGeo, outerAtmoMat));
    }

    // Planetary rings (Saturn & Uranus)
    if (def.rings) {
      const rTex = createRingTexture(def.rings.colorA, def.rings.colorB);
      const rGeo = new THREE.RingGeometry(
        def.radius * def.rings.innerScale,
        def.radius * def.rings.outerScale,
        96,
        1
      );
      // Remap UVs radially so 1D ring texture maps concentric bands
      const pos = rGeo.attributes.position;
      const uv = rGeo.attributes.uv;
      const inner = def.radius * def.rings.innerScale;
      const outer = def.radius * def.rings.outerScale;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const dist = Math.hypot(x, y);
        const u = (dist - inner) / (outer - inner);
        uv.setXY(i, u, 0.5);
      }
      const rMat = new THREE.MeshStandardMaterial({
        map: rTex,
        transparent: true,
        opacity: def.rings.opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
        roughness: 0.85,
      });
      const ringMesh = new THREE.Mesh(rGeo, rMat);
      ringMesh.rotation.x = Math.PI / 2;
      ringMesh.rotation.y = def.axialTilt * 0.6;
      group.add(ringMesh);
    }

    // Subtle ecliptic orbit ring for visual orientation (brighter in Orbit overview)
    if (!def.parentId) {
      const orbitPts: THREE.Vector3[] = [];
      const segs = 128;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        orbitPts.push(new THREE.Vector3(Math.cos(a) * def.orbitRadius, 0, Math.sin(a) * def.orbitRadius));
      }
      const oGeo = new THREE.BufferGeometry().setFromPoints(orbitPts);
      const oMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(def.accentHex),
        transparent: true,
        opacity: 0.16,
      });
      const oLine = new THREE.Line(oGeo, oMat);
      this.orbitLines.push(oLine);
      this.scene.add(oLine);
    }

    // Soft color-coded planet marker visible only in zoomed-out Orbit overview
    const marker = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.particleTex,
        color: new THREE.Color(def.accentHex),
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    marker.scale.setScalar(def.isGasGiant ? 115 : def.parentId ? 42 : 76);
    marker.visible = false;
    group.add(marker);
    this.overviewMarkers.push({ sprite: marker, planetId: def.id });

    this.scene.add(group);
    this.planets.set(def.id, {
      def,
      group,
      mesh,
      cloudMesh,
      nightMesh,
      orbitAngle: def.orbitAngle,
      worldPos: new THREE.Vector3(),
    });
  }

  public placeShipAbovePlanet(planetId: PlanetId): void {
    const node = this.planets.get(planetId);
    if (!node) return;
    this.scene.fog = null;
    const dist = node.def.radius + 30;
    // Place ship on sunlit side looking slightly past the planet
    const fromSun = node.worldPos.clone().normalize();
    if (fromSun.lengthSq() < 0.01) fromSun.set(0, 0, 1);
    const tangent = new THREE.Vector3(-fromSun.z, 0.25, fromSun.x).normalize();

    this.shipPos
      .copy(node.worldPos)
      .addScaledVector(fromSun, -dist * 0.65)
      .addScaledVector(tangent, dist * 0.72)
      .add(new THREE.Vector3(0, 8, 0));

    // Aim ship towards planet with slight offset for dramatic framing
    const toPlanet = node.worldPos.clone().sub(this.shipPos).normalize();
    this.shipYaw = Math.atan2(toPlanet.x, toPlanet.z);
    this.shipPitch = Math.asin(THREE.MathUtils.clamp(toPlanet.y, -0.85, 0.85)) * 0.5;
    this.shipRoll = 0;
    this.speed = 0;
    this.throttle = 0;
    this.syncShipTransform();
  }

  /**
   * Elevated opening vantage point looking down across the Sun and every planet's orbit
   * so players immediately see where they are and can pick which world to fly toward.
   */
  public placeShipAtSolarVantage(): void {
    this.scene.fog = null;
    this.shipPos.set(0, 820, 1180);
    this.shipYaw = Math.PI;
    this.shipPitch = -0.58;
    this.shipRoll = 0;
    this.speed = 0;
    this.throttle = 0;
    this.camYawOffset = 0;
    this.camPitchOffset = 0;
    this.syncShipTransform();
  }

  public getTourHudInfo(): {
    active: boolean;
    name: string;
    subtitle: string;
    index: number;
    total: number;
  } {
    const stop = GUIDED_TOUR_STOPS[Math.min(this.tourStopIndex, GUIDED_TOUR_STOPS.length - 1)];
    // Hide numeric index during opening Solar System overview and closing Your Turn card
    const showcaseIdx =
      stop.id === 'overview_intro' || stop.id === 'vantage'
        ? 0
        : Math.max(1, Math.min(this.tourStopIndex, this.tourShowcaseCount));
    return {
      active: this.tourActive,
      name: stop.name,
      subtitle: stop.subtitle,
      index: showcaseIdx,
      total: this.tourShowcaseCount,
    };
  }

  /**
   * Smoothly ramps orbital speed up during the opening Solar System overview so children
   * clearly see every planet orbiting the Sun, then slows gently down to inspect each world.
   */
  private getTourOrbitMultiplier(): number {
    const stop = GUIDED_TOUR_STOPS[Math.min(this.tourStopIndex, GUIDED_TOUR_STOPS.length - 1)];
    if (stop.id !== 'overview_intro') {
      return 6;
    }
    const t = this.tourStopElapsed;
    const rampUpEnd = 1.8;
    const slowStart = 6.2;
    const peakSpeed = 220;
    const restSpeed = 6;
    if (t < rampUpEnd) {
      const u = THREE.MathUtils.clamp(t / rampUpEnd, 0, 1);
      const ease = u * u * (3 - 2 * u);
      return THREE.MathUtils.lerp(10, peakSpeed, ease);
    }
    if (t < slowStart) {
      return peakSpeed;
    }
    const u = THREE.MathUtils.clamp((t - slowStart) / (stop.duration - slowStart), 0, 1);
    const ease = u * u * (3 - 2 * u);
    return THREE.MathUtils.lerp(peakSpeed, restSpeed, ease);
  }

  /**
   * Computes smooth continuous documentary camera paths around the Solar System, Sun,
   * and each planet without cuts or jumps.
   */
  private computeGuidedTourPose(
    stop: GuidedTourStop,
    progress: number,
    outCam: THREE.Vector3,
    outLook: THREE.Vector3
  ): void {
    const eased = progress * progress * (3 - 2 * progress); // smoothstep easing
    const sweep = (eased - 0.5) * stop.sweepArc;

    if (stop.id === 'vantage') {
      outLook.set(0, 0, 0);
      outCam.set(0, 838, 1222);
      return;
    }

    if (stop.id === 'overview_intro') {
      // Wide elevated orbit view so every planet orbiting the Sun is clearly visible
      const angle = sweep;
      const dist = THREE.MathUtils.lerp(1850, 2480, Math.sin(eased * Math.PI * 0.85));
      const yHeight = THREE.MathUtils.lerp(1120, 1460, Math.sin(eased * Math.PI * 0.8));
      outLook.set(0, 0, 0);
      outCam.set(Math.sin(angle) * dist, yHeight, Math.cos(angle) * dist);
      return;
    }

    if (stop.id === 'sun') {
      const angle = 0.52 + sweep;
      const dist = SUN_RADIUS * stop.distMult;
      outLook.set(0, 0, 0);
      outCam.set(
        Math.sin(angle) * dist,
        dist * stop.elevation,
        Math.cos(angle) * dist
      );
      return;
    }

    const node = this.planets.get(stop.id);
    if (!node) {
      outLook.set(0, 0, 0);
      outCam.set(0, 838, 1222);
      return;
    }

    // For the Moon close-up, frame from the sunlit side slightly away from Earth so Earth never blocks the shot
    if (stop.id === 'moon') {
      const earth = this.planets.get('earth');
      _tmpVec.copy(node.worldPos).negate();
      if (_tmpVec.lengthSq() < 0.01) _tmpVec.set(0, 0, 1);
      _tmpVec.normalize(); // moon -> sun

      if (earth) {
        _tmpVec2.subVectors(node.worldPos, earth.worldPos);
        if (_tmpVec2.lengthSq() > 0.01) {
          _tmpVec2.normalize();
          _tmpVec.multiplyScalar(0.7).addScaledVector(_tmpVec2, 0.55).normalize();
        }
      }
      const baseYaw = Math.atan2(_tmpVec.x, _tmpVec.z) + sweep;
      const dist = Math.max(node.def.radius * stop.distMult, 28);
      outLook.copy(node.worldPos);
      outCam.set(
        node.worldPos.x + Math.sin(baseYaw) * dist,
        node.worldPos.y + dist * stop.elevation,
        node.worldPos.z + Math.cos(baseYaw) * dist
      );
      return;
    }

    _tmpVec.copy(node.worldPos).negate();
    if (_tmpVec.lengthSq() < 0.01) _tmpVec.set(0, 0, 1);
    _tmpVec.normalize(); // planet -> sun

    const baseYaw = Math.atan2(_tmpVec.x, _tmpVec.z) + 0.42 * (1 - stop.sunSideBias * 0.35) + sweep;
    const dist = Math.max(node.def.radius * stop.distMult, node.def.radius + 30);
    outLook.copy(node.worldPos);
    outCam.set(
      node.worldPos.x + Math.sin(baseYaw) * dist,
      node.worldPos.y + dist * stop.elevation,
      node.worldPos.z + Math.cos(baseYaw) * dist
    );
  }

  /**
   * Begins the guided tour directly from the camera's exact current vantage pose
   * with the rocket hidden so children enjoy an unobstructed documentary view.
   */
  public startGuidedTour(camera: THREE.PerspectiveCamera): void {
    if (this.tourCompleted) return;
    this.tourActive = true;
    this.overviewMode = false;
    this.tourStopIndex = 0;
    this.tourStopElapsed = 0;
    this.camYawOffset = 0;
    this.camPitchOffset = 0;
    this.speed = 0;
    this.throttle = 0;
    this.tourCamPos.copy(camera.position);

    // Start look target right along the opening camera line of sight (zero snap!)
    _forward.set(0, 0, 1).applyQuaternion(this.shipGroup.quaternion);
    this.tourLookSmooth.copy(this.shipPos).addScaledVector(_forward, 26);

    // Hide rocket & exhaust completely during the tour
    this.shipGroup.visible = false;
    this.exhaustPoints.visible = false;
    for (const c of this.exhaustCones) c.visible = false;
    for (const c of this.exhaustInnerCones) c.visible = false;
  }

  /**
   * Reveals the rocket and hands control smoothly back to the player.
   * On early takeover, spawns the rocket cleanly ahead of the camera (safely clear of planets/Sun).
   */
  public endGuidedTour(completedNaturally = false, camera?: THREE.PerspectiveCamera): void {
    if (!this.tourActive && this.tourCompleted) return;
    this.tourActive = false;
    this.tourCompleted = true;
    this.camYawOffset = 0;
    this.camPitchOffset = 0;
    this.shipGroup.visible = true;
    this.exhaustPoints.visible = true;

    if (completedNaturally || !camera) {
      this.placeShipAtSolarVantage();
      return;
    }

    // Place the rocket neatly ahead of the current camera view so takeover feels immediate & natural
    _forward.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    this.shipPos
      .copy(camera.position)
      .addScaledVector(_forward, this.camDistance)
      .addScaledVector(_up, -8.5);

    // Keep ship safely clear of the Sun and every planet
    const sunClear = SUN_RADIUS + 34;
    if (this.shipPos.length() < sunClear) {
      this.shipPos.setLength(sunClear);
    }
    this.planets.forEach((node) => {
      const distCenter = this.shipPos.distanceTo(node.worldPos);
      const minClear = node.def.radius + 20;
      if (distCenter < minClear) {
        _tmpVec.subVectors(this.shipPos, node.worldPos).normalize();
        this.shipPos.copy(node.worldPos).addScaledVector(_tmpVec, minClear);
      }
    });

    this.shipYaw = Math.atan2(_forward.x, _forward.z);
    this.shipPitch = Math.asin(THREE.MathUtils.clamp(_forward.y, -0.82, 0.82));
    this.shipRoll = 0;
    this.speed = this.maxSpeed * 0.2;
    this.throttle = 0.2;
    this.syncShipTransform();
  }

  private stepGuidedTour(dt: number, camera: THREE.PerspectiveCamera): void {
    const stop = GUIDED_TOUR_STOPS[this.tourStopIndex];
    this.tourStopElapsed += dt;
    const stopT = Math.min(1, this.tourStopElapsed / stop.duration);

    this.computeGuidedTourPose(stop, stopT, _camGoal, _camLook);

    // Gentle Steadicam camera tracking: ultra-smooth glide from current view with zero cuts
    const camLambda = stop.id === 'overview_intro' ? 1.15 : stop.id === 'vantage' ? 1.3 : 1.45;
    const lookLambda = stop.id === 'overview_intro' ? 1.4 : stop.id === 'vantage' ? 1.55 : 1.9;

    this.tourCamPos.x = THREE.MathUtils.damp(this.tourCamPos.x, _camGoal.x, camLambda, dt);
    this.tourCamPos.y = THREE.MathUtils.damp(this.tourCamPos.y, _camGoal.y, camLambda, dt);
    this.tourCamPos.z = THREE.MathUtils.damp(this.tourCamPos.z, _camGoal.z, camLambda, dt);

    this.tourLookSmooth.x = THREE.MathUtils.damp(this.tourLookSmooth.x, _camLook.x, lookLambda, dt);
    this.tourLookSmooth.y = THREE.MathUtils.damp(this.tourLookSmooth.y, _camLook.y, lookLambda, dt);
    this.tourLookSmooth.z = THREE.MathUtils.damp(this.tourLookSmooth.z, _camLook.z, lookLambda, dt);

    camera.position.copy(this.tourCamPos);
    camera.lookAt(this.tourLookSmooth);

    const targetFov = stop.id === 'overview_intro' ? 56 : stop.id === 'vantage' ? 58 : 54;
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 1.8, dt);
      camera.updateProjectionMatrix();
    }

    if (this.targetLine) this.targetLine.visible = false;
    if (this.scene.fog) this.scene.fog = null;

    if (this.tourStopElapsed >= stop.duration) {
      if (this.tourStopIndex < GUIDED_TOUR_STOPS.length - 1) {
        this.tourStopIndex++;
        this.tourStopElapsed = 0;
      } else {
        this.endGuidedTour(true);
      }
    }
  }

  private updateShipExhaust(dt: number, elapsed: number, power: number): void {
    const flicker = (Math.sin(elapsed * 34) * 0.1 + Math.sin(elapsed * 59) * 0.05) * power;
    if (this.isSaturnVActive && this.exhaustCones.length > 0) {
      const outerLen = Math.max(0.01, power * 2.55 + flicker);
      const innerLen = Math.max(0.01, power * 1.95 + flicker * 0.75);
      const spread = 0.55 + power * 0.6;
      for (let i = 0; i < this.exhaustCones.length; i++) {
        const outer = this.exhaustCones[i];
        outer.visible = power > 0.015;
        outer.scale.set(spread, outerLen + (i === 0 ? 0.14 * power : 0), spread);
        (outer.material as THREE.MeshBasicMaterial).opacity = power * 0.88;
      }
      for (let i = 0; i < this.exhaustInnerCones.length; i++) {
        const inner = this.exhaustInnerCones[i];
        inner.visible = power > 0.015;
        inner.scale.set(0.5 + power * 0.52, innerLen + (i === 0 ? 0.1 * power : 0), 0.5 + power * 0.52);
        (inner.material as THREE.MeshBasicMaterial).opacity = power * 0.96;
      }
    } else {
      const flameLen = Math.max(0.01, power * 3.1 + flicker);
      for (const cone of this.exhaustCones) {
        cone.visible = power > 0.015;
        cone.scale.set(0.55 + power * 0.65, flameLen, 0.55 + power * 0.65);
        (cone.material as THREE.MeshBasicMaterial).opacity = power * 0.92;
      }
    }

    // Stream fiery exhaust particles rearward with real velocity so they never freeze when slowing down
    if (power > 0.04 && !this.overviewMode) {
      const idx = this.exhaustCursor;
      this.exhaustCursor = (this.exhaustCursor + 1) % this.exhaustAges.length;
      _tmpVec.copy(this.shipPos).addScaledVector(_forward, this.exhaustTrailOffset);
      this.exhaustPositions[idx * 3] = _tmpVec.x + (Math.random() - 0.5) * 0.85 * power;
      this.exhaustPositions[idx * 3 + 1] = _tmpVec.y + (Math.random() - 0.5) * 0.85 * power;
      this.exhaustPositions[idx * 3 + 2] = _tmpVec.z + (Math.random() - 0.5) * 0.85 * power;
      const jetSpd = 26 + power * 58;
      this.exhaustVelocities[idx * 3] = -_forward.x * jetSpd + (Math.random() - 0.5) * 8;
      this.exhaustVelocities[idx * 3 + 1] = -_forward.y * jetSpd + (Math.random() - 0.5) * 8;
      this.exhaustVelocities[idx * 3 + 2] = -_forward.z * jetSpd + (Math.random() - 0.5) * 8;
      this.exhaustAges[idx] = 0;
    }
    const maxLife = 0.45 + power * 0.42;
    let liveParticles = 0;
    for (let i = 0; i < this.exhaustAges.length; i++) {
      if (this.exhaustAges[i] > 1.2) continue;
      this.exhaustAges[i] += dt;
      if (this.exhaustAges[i] > maxLife) {
        this.exhaustPositions[i * 3 + 1] = -99999;
        this.exhaustAges[i] = 1.3;
      } else {
        this.exhaustPositions[i * 3] += this.exhaustVelocities[i * 3] * dt;
        this.exhaustPositions[i * 3 + 1] += this.exhaustVelocities[i * 3 + 1] * dt;
        this.exhaustPositions[i * 3 + 2] += this.exhaustVelocities[i * 3 + 2] * dt;
        liveParticles++;
      }
    }
    const pMat = this.exhaustPoints.material as THREE.PointsMaterial;
    pMat.opacity = liveParticles > 0 ? Math.min(0.78, 0.22 + power * 0.56) : 0;
    this.exhaustPoints.geometry.attributes.position.needsUpdate = true;
  }

  public updateOrbitPositions(dt: number, realDt = dt): void {
    // Primary planets first
    this.planets.forEach((node) => {
      if (node.def.parentId) return;
      node.orbitAngle += node.def.orbitSpeed * dt;
      node.worldPos.set(
        Math.cos(node.orbitAngle) * node.def.orbitRadius,
        0,
        Math.sin(node.orbitAngle) * node.def.orbitRadius
      );
      node.group.position.copy(node.worldPos);
      node.mesh.rotation.y += node.def.rotationSpeed * dt;
      if (node.nightMesh) node.nightMesh.rotation.y = node.mesh.rotation.y;
      if (node.cloudMesh) node.cloudMesh.rotation.y += node.def.rotationSpeed * 1.35 * dt;
    });

    // Moons orbiting parent planets (softly capped angular rate so high orbit multipliers don't blur)
    this.planets.forEach((node) => {
      if (!node.def.parentId) return;
      const parent = this.planets.get(node.def.parentId);
      if (!parent) return;
      const moonStep = Math.min(node.def.orbitSpeed * dt, 0.065);
      node.orbitAngle += moonStep;
      node.worldPos.set(
        parent.worldPos.x + Math.cos(node.orbitAngle) * node.def.orbitRadius,
        Math.sin(node.orbitAngle * 1.3) * 6,
        parent.worldPos.z + Math.sin(node.orbitAngle) * node.def.orbitRadius
      );
      node.group.position.copy(node.worldPos);
      node.mesh.rotation.y += Math.min(node.def.rotationSpeed * dt, 0.08);
    });

    // Spacecraft probes: follow parent planet position, but ALWAYS drift & spin rings at calm real-time speed!
    for (const d of this.discoveries) {
      d.orbitAngle += 0.08 * realDt;
      if (d.def.parentId && d.def.offsetFromParent) {
        const parent = this.planets.get(d.def.parentId);
        if (parent) {
          const [ox, oy, oz] = d.def.offsetFromParent;
          const baseR = Math.hypot(ox, oz);
          const ang = Math.atan2(oz, ox) + d.orbitAngle * 0.25;
          d.worldPos.set(
            parent.worldPos.x + Math.cos(ang) * baseR,
            parent.worldPos.y + oy + Math.sin(d.orbitAngle * 0.8) * 1.5,
            parent.worldPos.z + Math.sin(ang) * baseR
          );
        }
      } else if (d.def.worldPosition) {
        d.worldPos.set(
          d.def.worldPosition[0],
          d.def.worldPosition[1] + Math.sin(d.orbitAngle) * 2.5,
          d.def.worldPosition[2]
        );
      }
      d.group.position.copy(d.worldPos);
      d.group.rotation.y += 0.14 * realDt;
      d.beacon.rotation.x += 0.45 * realDt;
      d.beacon.rotation.y += 0.65 * realDt;
    }
  }

  public syncShipTransform(): void {
    this.shipGroup.position.copy(this.shipPos);
    _euler.set(-this.shipPitch, this.shipYaw, this.shipRoll, 'YXZ');
    this.shipGroup.quaternion.setFromEuler(_euler);
  }

  public updateFlight(
    dt: number,
    elapsed: number,
    keys: Record<string, boolean>,
    camera: THREE.PerspectiveCamera,
    targetPlanetId: PlanetId | null,
    onDiscover: (name: string) => void,
    spaceGameCallbacks?: SpaceGameCallbacks
  ): {
    nearestPlanet: SpacePlanetNode;
    nearestDistance: number;
    canLand: boolean;
    approachFactor: number;
    hitPlanet: SpacePlanetNode | null;
  } {
    this.sunCoronaMat.uniforms.uTime.value = elapsed;
    this.sunMesh.rotation.y += 0.015 * dt;

    // During the tour, speed up orbits on the opening Solar System overview then slow down smoothly
    const inSpaceGamePre = this.games.isActive();
    const orbitDt = inSpaceGamePre
      ? dt
      : this.tourActive
      ? dt * this.getTourOrbitMultiplier()
      : dt * this.orbitSpeedMultiplier;
    this.updateOrbitPositions(orbitDt, dt);

    // Toggle overview marker sprites & orbit ring opacity
    for (const m of this.overviewMarkers) {
      m.sprite.visible = this.overviewMode;
    }
    if (this.shipMarker) {
      this.shipMarker.visible = this.overviewMode;
    }
    const isTourOverview =
      this.tourActive && GUIDED_TOUR_STOPS[this.tourStopIndex]?.id === 'overview_intro';
    for (const line of this.orbitLines) {
      const lm = line.material as THREE.LineBasicMaterial;
      const lineOpacity =
        this.overviewMode || isTourOverview ? 0.44 : this.tourActive ? 0.22 : 0.16;
      lm.opacity = THREE.MathUtils.damp(lm.opacity, lineOpacity, 4.0, dt);
    }

    // Guided automatic solar-system fly-through (rocket hidden, never lands, never snaps!)
    if (this.tourActive) {
      this.stepGuidedTour(dt, camera);
      const earthNode = this.planets.get('earth')!;
      return {
        nearestPlanet: earthNode,
        nearestDistance: this.shipPos.distanceTo(earthNode.worldPos),
        canLand: false,
        approachFactor: 0,
        hitPlanet: null,
      };
    }

    const inSpaceGame = this.games.isActive();
    const holdStart = inSpaceGame && this.games.isHoldingStart();
    const spaceHeld = Boolean(keys['Space']);
    const shiftHeld = Boolean(keys['ShiftLeft'] || keys['ShiftRight']);

    // Steering: Arrow keys pitch/turn (paused while admiring full solar orbit or race countdown)
    const turnInput =
      this.overviewMode || holdStart ? 0 : (keys['ArrowLeft'] ? 1 : 0) - (keys['ArrowRight'] ? 1 : 0);
    const pitchInput =
      this.overviewMode || holdStart ? 0 : (keys['ArrowUp'] ? 1 : 0) - (keys['ArrowDown'] ? 1 : 0);

    const turnRate = inSpaceGame ? 1.65 : 1.45;
    const pitchRate = inSpaceGame ? 1.3 : 1.15;
    this.shipYaw += turnInput * turnRate * dt;
    this.shipPitch = THREE.MathUtils.clamp(this.shipPitch + pitchInput * pitchRate * dt, -1.15, 1.15);

    // Subtle banking into turns
    const targetRoll = turnInput * 0.52;
    this.shipRoll = THREE.MathUtils.damp(this.shipRoll, targetRoll, 5.5, dt);

    // Simple kid-friendly throttle:
    // - Release Space -> smoothly slows to a complete stop (0%)
    // - Hold Space -> steady mid speed (55%)
    // - Hold Space + Shift -> full speed (100%)
    let targetSpeed = 0;
    if (!this.overviewMode && !holdStart && spaceHeld) {
      targetSpeed = shiftHeld ? this.maxSpeed : this.maxSpeed * 0.55;
    }
    const accelLambda = targetSpeed > this.speed ? (shiftHeld ? 4.8 : 3.6) : 3.8;
    this.speed = THREE.MathUtils.damp(this.speed, targetSpeed, accelLambda, dt);
    if (targetSpeed === 0 && this.speed < 0.8) this.speed = 0;
    this.throttle = THREE.MathUtils.clamp(this.speed / this.maxSpeed, 0, 1);

    // Move ship along forward direction (stays dead still when stopped, in overview, or during race countdown)
    this.syncShipTransform();
    _forward.set(0, 0, 1).applyQuaternion(this.shipGroup.quaternion);
    if (!this.overviewMode && !holdStart && this.speed > 0.01) {
      this.shipPos.addScaledVector(_forward, this.speed * dt);
    }

    // Keep outside the Sun photosphere
    const sunDist = this.shipPos.length();
    if (sunDist < SUN_RADIUS + 26) {
      this.shipPos.setLength(SUN_RADIUS + 26);
    }

    // Allow free flybys right next to and past planets!
    // In normal flight, actually hitting the planet surface triggers atmospheric entry.
    let nearestPlanet = this.planets.get('earth')!;
    let nearestDistance = Infinity;
    let hitPlanet: SpacePlanetNode | null = null;
    this.planets.forEach((node) => {
      const distCenter = this.shipPos.distanceTo(node.worldPos);
      const surfaceDist = Math.max(0, distCenter - node.def.radius);
      if (this.overviewMode || inSpaceGame) {
        if (distCenter < node.def.radius + 9) {
          _tmpVec.subVectors(this.shipPos, node.worldPos).normalize();
          this.shipPos.copy(node.worldPos).addScaledVector(_tmpVec, node.def.radius + 9);
        }
      } else if (!hitPlanet && distCenter <= node.def.radius + 3.2) {
        hitPlanet = node;
      }
      if (surfaceDist < nearestDistance) {
        nearestDistance = surfaceDist;
        nearestPlanet = node;
      }
    });

    this.syncShipTransform();

    // Update exhaust cones & particle trail with smooth throttle ramping (no hard snap or frozen embers!)
    const power = this.overviewMode ? 0 : Math.pow(THREE.MathUtils.clamp(this.throttle, 0, 1), 0.72);
    this.updateShipExhaust(dt, elapsed, power);

    // Check spacecraft discoveries
    for (const d of this.discoveries) {
      if (!d.found && this.shipPos.distanceTo(d.worldPos) < 42) {
        d.found = true;
        const bm = d.beacon.material as THREE.MeshBasicMaterial;
        bm.color.setHex(0x22c55e);
        bm.opacity = 0.7;
        onDiscover(d.def.name);
      }
    }

    // Optional target navigation guide line
    if (this.targetLine) {
      const targetNode = targetPlanetId ? this.planets.get(targetPlanetId) : null;
      if (targetNode) {
        this.targetLine.visible = true;
        this.targetLinePositions[0] = this.shipPos.x;
        this.targetLinePositions[1] = this.shipPos.y;
        this.targetLinePositions[2] = this.shipPos.z;
        this.targetLinePositions[3] = targetNode.worldPos.x;
        this.targetLinePositions[4] = targetNode.worldPos.y;
        this.targetLinePositions[5] = targetNode.worldPos.z;
        this.targetLine.geometry.attributes.position.needsUpdate = true;
      } else {
        this.targetLine.visible = false;
      }
    }

    if (this.overviewMode) {
      // Gentle cinematic drift + full manual orbit around the entire Solar System
      this.overviewYaw += 0.025 * dt;
      const cosP = Math.cos(this.overviewPitch);
      _camGoal.set(
        Math.sin(this.overviewYaw) * cosP * this.overviewDistance,
        Math.sin(this.overviewPitch) * this.overviewDistance,
        Math.cos(this.overviewYaw) * cosP * this.overviewDistance
      );
      _camLook.set(0, 0, 0);

      camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoal.x, 3.2, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoal.y, 3.2, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoal.z, 3.2, dt);
      camera.lookAt(_camLook);

      if (Math.abs(camera.fov - 56) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, 56, 3.5, dt);
        camera.updateProjectionMatrix();
      }
    } else {
      // Lock chase camera straight behind ship during Hoop Tour & Space Race so direction ahead is always clear!
      if (inSpaceGame) {
        this.camYawOffset = 0;
        this.camPitchOffset = 0;
      }
      // Third-person chase camera with independent mouse/touchpad free-look orbit around the ship!
      _up.set(0, 1, 0).applyQuaternion(this.shipGroup.quaternion);
      _right.set(1, 0, 0).applyQuaternion(this.shipGroup.quaternion);

      const dist = this.camDistance + this.throttle * 10 + (inSpaceGame ? 14 : 0);
      const cosYaw = Math.cos(this.camYawOffset);
      const sinYaw = Math.sin(this.camYawOffset);
      const cosPitch = Math.cos(this.camPitchOffset);
      const sinPitch = Math.sin(this.camPitchOffset);

      // Orbit offset around the ship in the ship's local frame
      const backScale = cosYaw * cosPitch * dist;
      const rightScale = sinYaw * cosPitch * dist;
      const upScale = (inSpaceGame ? 11.5 : 8.5) + sinPitch * dist * 0.72;

      _camGoal
        .copy(this.shipPos)
        .addScaledVector(_forward, -backScale)
        .addScaledVector(_right, rightScale)
        .addScaledVector(_up, upScale);

      // When looking straight behind ship, look ahead; when looking sideways, frame ship & space around it
      const lookAhead = Math.max(0, cosYaw) * (inSpaceGame ? 34 : 26);
      _camLook.copy(this.shipPos).addScaledVector(_forward, lookAhead);

      camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoal.x, 7.5, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoal.y, 7.5, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoal.z, 7.5, dt);
      camera.lookAt(_camLook);

      const targetFov = 58 + this.throttle * 12;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 4, dt);
        camera.updateProjectionMatrix();
      }
    }

    if (inSpaceGame && spaceGameCallbacks) {
      this.games.update(dt, elapsed, this.shipPos, this.maxSpeed, spaceGameCallbacks, camera);
    }

    if (this.scene.fog) {
      this.scene.fog = null;
    }

    return {
      nearestPlanet,
      nearestDistance,
      canLand: false,
      approachFactor: 0,
      hitPlanet,
    };
  }

  public resetCameraLook(): void {
    this.camYawOffset = 0;
    this.camPitchOffset = 0;
    this.camDistance = 42;
  }

  public setPower(fraction: number): void {
    const f = THREE.MathUtils.clamp(fraction, 0, 1);
    this.speed = f < 0.02 ? 0 : f * this.maxSpeed;
    this.throttle = THREE.MathUtils.clamp(this.speed / this.maxSpeed, 0, 1);
  }

  public stopShip(): void {
    this.speed = 0;
    this.throttle = 0;
  }

  public warpToPlanet(planetId: PlanetId): void {
    if (this.games.isActive()) {
      this.games.stop(this.scene);
    }
    this.overviewMode = false;
    this.placeShipAbovePlanet(planetId);
  }

  public getScreenLabels(
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
    pointerX: number,
    pointerY: number,
    pointerActive: boolean,
    targetPlanetId: PlanetId | null
  ): SpacePlanetLabel[] {
    const projected: Array<{
      node: SpacePlanetNode;
      x: number;
      y: number;
      labelY: number;
      hitRadius: number;
      dist: number;
    }> = [];

    const proj = new THREE.Vector3();
    const edgeProj = new THREE.Vector3();
    const rightVec = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);

    this.planets.forEach((node) => {
      proj.copy(node.worldPos).project(camera);
      if (proj.z >= 1 || proj.z < -1) return;

      const x = (proj.x * 0.5 + 0.5) * width;
      const y = (-proj.y * 0.5 + 0.5) * height;
      if (x < -120 || x > width + 120 || y < -120 || y > height + 120) return;

      edgeProj.copy(node.worldPos).addScaledVector(rightVec, node.def.radius).project(camera);
      const screenRadius = Math.abs((edgeProj.x * 0.5 + 0.5) * width - x);
      const hitRadius = Math.max(24, Math.min(180, screenRadius * 1.25));
      const labelY = Math.max(54, Math.min(height - 56, y - Math.max(18, screenRadius * 0.92 + 12)));
      const dist = Math.max(0, Math.round(this.shipPos.distanceTo(node.worldPos) - node.def.radius));

      projected.push({ node, x, y, labelY, hitRadius, dist });
    });

    // Find closest hovered planet under the mouse cursor
    let hoveredId: PlanetId | null = null;
    let bestHoverDist = Infinity;
    if (pointerActive) {
      for (const p of projected) {
        const d = Math.hypot(pointerX - p.x, pointerY - p.y);
        if (d <= p.hitRadius && d < bestHoverDist) {
          bestHoverDist = d;
          hoveredId = p.node.def.id;
        }
      }
    }

    const labels: SpacePlanetLabel[] = [];
    for (const p of projected) {
      const isHovered = p.node.def.id === hoveredId;
      const isTarget = p.node.def.id === targetPlanetId;
      const flyByRange = Math.max(145, p.node.def.radius * 6.5);
      const isNearby = !this.overviewMode && p.dist < flyByRange;

      if (isHovered || isNearby || isTarget) {
        labels.push({
          id: p.node.def.id,
          name: p.node.def.name,
          subtitle: p.node.def.subtitle,
          x: Math.round(p.x),
          y: Math.round(p.labelY),
          distance: p.dist,
          accentHex: p.node.def.accentHex,
          isHovered,
        });
      }
    }

    // Draw hovered label last so it sits cleanly on top
    labels.sort((a, b) => (a.isHovered === b.isHovered ? 0 : a.isHovered ? 1 : -1));
    return labels;
  }

  private createAsteroidGeometry(seed: number): THREE.BufferGeometry {
    const geo = new THREE.DodecahedronGeometry(1, 1);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const n =
        Math.sin(vx * 3.1 + seed * 1.7) * Math.cos(vy * 2.7 - seed) * 0.22 +
        Math.sin(vz * 4.3 + vx * 2.1 + seed * 0.9) * 0.11;
      const scale = 1 + n;
      pos.setXYZ(i, vx * scale, vy * scale * (0.82 + (seed % 3) * 0.12), vz * scale);
    }
    geo.computeVertexNormals();
    return geo;
  }

  private buildAsteroidGameRig(): void {
    this.gameGroup.visible = false;

    const palette = [0x6e6a66, 0x807468, 0x565c66, 0x736357, 0x8a8278];
    const count = 26;
    for (let i = 0; i < count; i++) {
      const geo = this.createAsteroidGeometry(i + 1);
      const mat = new THREE.MeshStandardMaterial({
        color: palette[i % palette.length],
        roughness: 0.92,
        metalness: 0.14,
        flatShading: true,
        envMapIntensity: 0.45,
      });
      const mesh = new THREE.Mesh(geo, mat);
      const radius = 2.6 + (i % 5) * 1.05;
      mesh.scale.setScalar(radius);
      this.gameGroup.add(mesh);
      this.asteroids.push({
        mesh,
        radius,
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 2.4,
          (Math.random() - 0.5) * 2.4,
          (Math.random() - 0.5) * 1.8
        ),
        speedScale: 0.85 + Math.random() * 0.35,
        scored: false,
      });
    }

    // Fiery impact debris burst particle system
    const pCount = 96;
    this.gameBurstPos = new Float32Array(pCount * 3);
    this.gameBurstVel = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      this.gameBurstPos[i * 3 + 1] = -99999;
    }
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.BufferAttribute(this.gameBurstPos, 3));
    const bMat = new THREE.PointsMaterial({
      map: this.particleTex,
      color: 0xff8a30,
      size: 4.8,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.gameBurstPoints = new THREE.Points(bGeo, bMat);
    this.gameBurstPoints.frustumCulled = false;
    this.gameGroup.add(this.gameBurstPoints);

    // Subtle directional headlight illuminating incoming rocky asteroids so they read crisply
    const laneLight = new THREE.DirectionalLight(0xffe6c4, 1.35);
    laneLight.position.set(18, this.gameLaneY + 35, -35);
    this.gameGroup.add(laneLight);

    this.scene.add(this.gameGroup);
  }

  private respawnAsteroid(
    ast: { mesh: THREE.Mesh; radius: number; scored: boolean; speedScale: number },
    zPos: number,
    biasTowardShip: boolean
  ): void {
    let x: number;
    let y: number;
    const aimBias = Math.min(0.48, 0.16 + this.gameSurvivalTime * 0.004);
    if (biasTowardShip && Math.random() < aimBias) {
      x = THREE.MathUtils.clamp(this.gameShipX + (Math.random() - 0.5) * 18, -27, 27);
      y = THREE.MathUtils.clamp(this.gameShipY + (Math.random() - 0.5) * 15, this.gameLaneY - 19, this.gameLaneY + 19);
    } else {
      x = (Math.random() - 0.5) * 62;
      y = this.gameLaneY + (Math.random() - 0.5) * 42;
    }
    ast.mesh.position.set(x, y, zPos);
    ast.mesh.visible = true;
    ast.scored = false;
    ast.speedScale = 0.86 + Math.random() * 0.28;
  }

  private resetAsteroidRound(): void {
    this.gameModeOver = false;
    this.gameLives = this.gameMaxLives;
    this.gameScore = 0;
    this.gameHitFlash = 0;
    this.gameInvulnTimer = 0;
    this.gameRechargeTimer = 0;
    this.gameRecharging = false;
    this.gameSurvivalTime = 0;
    this.gameLevel = 1;
    this.gameShake = 0;
    this.gameSpeed = 48;
    this.gameShipX = 0;
    this.gameShipY = this.gameLaneY;
    this.shipPos.set(0, this.gameLaneY, 0);
    this.shipYaw = 0;
    this.shipPitch = 0;
    this.shipRoll = 0;
    this.throttle = 0;
    this.speed = 110;
    this.shipModelContainer.visible = true;
    this.syncShipTransform();

    if (this.gameBurstPos) {
      for (let i = 0; i < this.gameBurstPos.length; i += 3) {
        this.gameBurstPos[i + 1] = -99999;
      }
      this.gameBurstPoints!.geometry.attributes.position.needsUpdate = true;
    }
    this.gameBurstLife = 0;

    // Start gently with only 8 spaced-out asteroids so a 6-year-old has an easy, fun start
    this.asteroids.forEach((ast, idx) => {
      const z = 125 + idx * 24 + Math.random() * 12;
      this.respawnAsteroid(ast, z, idx % 4 === 0);
      ast.mesh.visible = idx < 8;
    });
  }

  public startAsteroidGame(): void {
    if (this.games.isActive()) {
      this.games.stop(this.scene);
    }
    if (!this.gameModeActive) {
      this.savedFlightState = {
        pos: this.shipPos.clone(),
        yaw: this.shipYaw,
        pitch: this.shipPitch,
        roll: this.shipRoll,
        speed: this.speed,
        throttle: this.throttle,
        overview: this.overviewMode,
        camYaw: this.camYawOffset,
        camPitch: this.camPitchOffset,
        camDist: this.camDistance,
      };
    }
    this.overviewMode = false;
    this.gameModeActive = true;
    this.gameGroup.visible = true;
    for (const m of this.overviewMarkers) m.sprite.visible = false;
    if (this.shipMarker) this.shipMarker.visible = false;
    if (this.targetLine) this.targetLine.visible = false;
    this.resetAsteroidRound();
  }

  public restartAsteroidGame(): void {
    if (!this.gameModeActive) {
      this.startAsteroidGame();
      return;
    }
    this.resetAsteroidRound();
  }

  public stopAsteroidGame(): void {
    if (!this.gameModeActive) return;
    this.gameModeActive = false;
    this.gameModeOver = false;
    this.gameHitFlash = 0;
    this.gameGroup.visible = false;
    this.shipModelContainer.visible = true;

    if (this.savedFlightState) {
      this.shipPos.copy(this.savedFlightState.pos);
      this.shipYaw = this.savedFlightState.yaw;
      this.shipPitch = this.savedFlightState.pitch;
      this.shipRoll = this.savedFlightState.roll;
      this.speed = this.savedFlightState.speed;
      this.throttle = this.savedFlightState.throttle;
      this.overviewMode = this.savedFlightState.overview;
      this.camYawOffset = this.savedFlightState.camYaw;
      this.camPitchOffset = this.savedFlightState.camPitch;
      this.camDistance = this.savedFlightState.camDist;
      this.savedFlightState = null;
    }
    this.syncShipTransform();
  }

  private triggerGameExplosion(origin: THREE.Vector3): void {
    if (!this.gameBurstPos || !this.gameBurstVel || !this.gameBurstPoints) return;
    const count = this.gameBurstPos.length / 3;
    for (let i = 0; i < count; i++) {
      this.gameBurstPos[i * 3] = origin.x;
      this.gameBurstPos[i * 3 + 1] = origin.y;
      this.gameBurstPos[i * 3 + 2] = origin.z;
      const a = Math.random() * Math.PI * 2;
      const el = (Math.random() - 0.5) * Math.PI;
      const spd = 18 + Math.random() * 52;
      this.gameBurstVel[i * 3] = Math.cos(el) * Math.cos(a) * spd;
      this.gameBurstVel[i * 3 + 1] = Math.sin(el) * spd;
      this.gameBurstVel[i * 3 + 2] = Math.cos(el) * Math.sin(a) * spd;
    }
    this.gameBurstPoints.geometry.attributes.position.needsUpdate = true;
    this.gameBurstLife = 0.85;
    (this.gameBurstPoints.material as THREE.PointsMaterial).opacity = 0.96;
  }

  public updateAsteroidGame(
    dt: number,
    elapsed: number,
    keys: Record<string, boolean>,
    camera: THREE.PerspectiveCamera,
    onImpact: () => void,
    onGameOver: () => void
  ): void {
    this.sunCoronaMat.uniforms.uTime.value = elapsed;
    this.sunMesh.rotation.y += 0.015 * dt;
    this.updateOrbitPositions(dt);

    // Decay hit flash, camera shake & invulnerability
    this.gameHitFlash = Math.max(0, this.gameHitFlash - dt * 2.2);
    this.gameShake = Math.max(0, this.gameShake - dt * 3.1);
    if (this.gameInvulnTimer > 0) {
      this.gameInvulnTimer = Math.max(0, this.gameInvulnTimer - dt);
      this.shipModelContainer.visible = this.gameModeOver || Math.floor(elapsed * 16) % 2 === 0;
    } else {
      this.shipModelContainer.visible = true;
    }

    // Update explosion debris burst particles
    if (this.gameBurstLife > 0 && this.gameBurstPos && this.gameBurstVel && this.gameBurstPoints) {
      this.gameBurstLife = Math.max(0, this.gameBurstLife - dt);
      const count = this.gameBurstPos.length / 3;
      for (let i = 0; i < count; i++) {
        this.gameBurstPos[i * 3] += this.gameBurstVel[i * 3] * dt;
        this.gameBurstPos[i * 3 + 1] += this.gameBurstVel[i * 3 + 1] * dt;
        this.gameBurstPos[i * 3 + 2] += this.gameBurstVel[i * 3 + 2] * dt;
      }
      this.gameBurstPoints.geometry.attributes.position.needsUpdate = true;
      (this.gameBurstPoints.material as THREE.PointsMaterial).opacity = Math.max(0, this.gameBurstLife * 1.15);
    }

    if (!this.gameModeOver) {
      // Advance survival time & gently ramp up difficulty the longer you survive!
      this.gameSurvivalTime += dt;
      this.gameLevel = 1 + Math.floor(this.gameSurvivalTime / 15);
      const activeCount = Math.min(this.asteroids.length, 8 + Math.floor(this.gameSurvivalTime / 6));

      // Handle friendly shield recharge when the life bar reaches empty (ship stays completely safe!)
      if (this.gameRecharging) {
        this.gameRechargeTimer -= dt;
        if (this.gameRechargeTimer <= 0) {
          this.gameRecharging = false;
          this.gameLives = this.gameMaxLives;
          onGameOver();
        }
      }

      // Snappy, forgiving dodge steering in X/Y corridor (+Z forward!)
      const left = keys['ArrowLeft'] || keys['KeyA'] ? 1 : 0;
      const right = keys['ArrowRight'] || keys['KeyD'] ? 1 : 0;
      const up = keys['ArrowUp'] || keys['KeyW'] ? 1 : 0;
      const down = keys['ArrowDown'] || keys['KeyS'] ? 1 : 0;

      const moveX = left - right; // Looking along +Z, +X is screen-left
      const moveY = up - down;
      const dodgeSpeed = 48;

      this.gameShipX = THREE.MathUtils.clamp(this.gameShipX + moveX * dodgeSpeed * dt, -26, 26);
      this.gameShipY = THREE.MathUtils.clamp(
        this.gameShipY + moveY * dodgeSpeed * 0.88 * dt,
        this.gameLaneY - 18,
        this.gameLaneY + 18
      );
      this.shipPos.set(this.gameShipX, this.gameShipY, 0);

      // Playful banking & pitch tilt while dodging
      this.shipRoll = THREE.MathUtils.damp(this.shipRoll, -moveX * 0.56, 9, dt);
      this.shipPitch = THREE.MathUtils.damp(this.shipPitch, moveY * 0.28, 9, dt);
      this.shipYaw = THREE.MathUtils.damp(this.shipYaw, moveX * 0.14, 9, dt);

      // Gentle base pace for Arrows-only dodging; optional Space (fast) & Space + Shift (full speed) thruster boost
      const baseSpeed = Math.min(82, 48 + this.gameSurvivalTime * 0.65);
      const spaceHeld = Boolean(keys['Space']);
      const shiftHeld = Boolean(keys['ShiftLeft'] || keys['ShiftRight']);
      const targetGameSpeed = spaceHeld ? (shiftHeld ? 148 : 102) : baseSpeed;
      const targetThrottle = spaceHeld ? (shiftHeld ? 1.0 : 0.55) : 0;
      this.gameSpeed = THREE.MathUtils.damp(this.gameSpeed, targetGameSpeed, 4.5, dt);
      this.throttle = THREE.MathUtils.damp(this.throttle, targetThrottle, 5.2, dt);
      if (targetThrottle === 0 && this.throttle < 0.02) this.throttle = 0;

      // Update tumbling incoming asteroids & check forgiving hull collisions
      for (let idx = 0; idx < this.asteroids.length; idx++) {
        const ast = this.asteroids[idx];
        const isActiveSlot = idx < activeCount;

        if (!isActiveSlot && !ast.mesh.visible) {
          continue;
        }

        ast.mesh.position.z -= this.gameSpeed * ast.speedScale * dt;
        ast.mesh.rotation.x += ast.spin.x * dt;
        ast.mesh.rotation.y += ast.spin.y * dt;
        ast.mesh.rotation.z += ast.spin.z * dt;

        // Check forgiving bump impact (when asteroid passes near z=0)
        if (ast.mesh.visible && ast.mesh.position.z > -6.0 && ast.mesh.position.z < 6.0) {
          const dist = ast.mesh.position.distanceTo(this.shipPos);
          if (dist < ast.radius + 1.85) {
            ast.mesh.visible = false;
            if (this.gameInvulnTimer <= 0 && !this.gameRecharging) {
              this.triggerGameExplosion(ast.mesh.position);
              this.gameLives = Math.max(0, this.gameLives - 1);
              this.gameHitFlash = 0.72;
              this.gameShake = 1.05;
              this.gameInvulnTimer = 2.1;
              this.shipRoll += (Math.random() > 0.5 ? 1 : -1) * 0.48;
              onImpact();
              if (this.gameLives <= 0) {
                // Kid-friendly mode: NEVER destroy the ship or lock into Game Over!
                // Save best score, briefly show "Shields Recharging", and refill the life bar!
                if (this.gameScore > this.gameBestScore) {
                  this.gameBestScore = this.gameScore;
                  try {
                    window.localStorage.setItem('sol_voyage_best_score', String(this.gameBestScore));
                  } catch {
                    // ignore
                  }
                }
                this.gameRecharging = true;
                this.gameRechargeTimer = 1.9;
                this.gameInvulnTimer = 2.4;
                onGameOver();
              }
            }
            if (isActiveSlot) {
              this.respawnAsteroid(ast, 260 + Math.random() * 110, true);
            }
            continue;
          }
        }

        // Award points when an asteroid safely flies past behind the rocket
        if (ast.mesh.visible && !ast.scored && ast.mesh.position.z < -8) {
          ast.scored = true;
          this.gameScore += 10;
          if (this.gameScore > this.gameBestScore) {
            this.gameBestScore = this.gameScore;
            try {
              window.localStorage.setItem('sol_voyage_best_score', String(this.gameBestScore));
            } catch {
              // ignore
            }
          }
        }

        if (ast.mesh.position.z < -42) {
          if (isActiveSlot) {
            this.respawnAsteroid(ast, 255 + Math.random() * 110, true);
          } else {
            ast.mesh.visible = false;
          }
        } else if (isActiveSlot && !ast.mesh.visible && ast.mesh.position.z > 200) {
          ast.mesh.visible = true;
        }
      }
    } else {
      // Gentle tumble if paused
      for (const ast of this.asteroids) {
        ast.mesh.rotation.x += ast.spin.x * 0.4 * dt;
        ast.mesh.rotation.y += ast.spin.y * 0.4 * dt;
      }
    }

    this.syncShipTransform();

    // Optional, softer rocket flames (only visible while holding Space or Space + Shift)
    const power = this.gameModeOver ? 0 : Math.pow(THREE.MathUtils.clamp(this.throttle, 0, 1), 0.8);
    const flicker = (Math.sin(elapsed * 38) * 0.08 + Math.sin(elapsed * 61) * 0.04) * power;
    const showFlames = power > 0.02;
    if (this.isSaturnVActive && this.exhaustCones.length > 0) {
      const outerLen = Math.max(0.01, power * 1.9 + flicker);
      const innerLen = Math.max(0.01, power * 1.45 + flicker * 0.7);
      const spread = 0.52 + power * 0.42;
      for (let i = 0; i < this.exhaustCones.length; i++) {
        const outer = this.exhaustCones[i];
        outer.visible = showFlames;
        outer.scale.set(spread, outerLen + (i === 0 ? 0.14 * power : 0), spread);
        (outer.material as THREE.MeshBasicMaterial).opacity = power * 0.48;
      }
      for (let i = 0; i < this.exhaustInnerCones.length; i++) {
        const inner = this.exhaustInnerCones[i];
        inner.visible = showFlames;
        inner.scale.set(0.46 + power * 0.36, innerLen, 0.46 + power * 0.36);
        (inner.material as THREE.MeshBasicMaterial).opacity = power * 0.56;
      }
    } else {
      const flameLen = Math.max(0.01, power * 2.1 + flicker);
      for (const cone of this.exhaustCones) {
        cone.visible = showFlames;
        cone.scale.set(0.55 + power * 0.42, flameLen, 0.55 + power * 0.42);
        (cone.material as THREE.MeshBasicMaterial).opacity = power * 0.5;
      }
    }

    // Stream soft exhaust gas particles rearward along -Z only when thrusters are active
    if (power > 0.04) {
      const idx = this.exhaustCursor;
      this.exhaustCursor = (this.exhaustCursor + 1) % this.exhaustAges.length;
      this.exhaustPositions[idx * 3] = this.shipPos.x + (Math.random() - 0.5) * 0.75 * power;
      this.exhaustPositions[idx * 3 + 1] = this.shipPos.y + (Math.random() - 0.5) * 0.75 * power;
      this.exhaustPositions[idx * 3 + 2] = this.shipPos.z + this.exhaustTrailOffset;
      this.exhaustAges[idx] = 0;
    }
    let liveGas = 0;
    for (let i = 0; i < this.exhaustAges.length; i++) {
      if (this.exhaustAges[i] > 1.2) continue;
      this.exhaustAges[i] += dt;
      if (this.exhaustAges[i] > 0.65) {
        this.exhaustPositions[i * 3 + 1] = -99999;
        this.exhaustAges[i] = 1.3;
      } else {
        this.exhaustPositions[i * 3 + 2] -= this.gameSpeed * 0.65 * dt;
        liveGas++;
      }
    }
    const pMat = this.exhaustPoints.material as THREE.PointsMaterial;
    pMat.opacity = liveGas > 0 ? Math.min(0.42, 0.1 + power * 0.32) : 0;
    this.exhaustPoints.geometry.attributes.position.needsUpdate = true;

    // Punchy trailing chase camera behind Saturn V with smooth impact shake
    const sx = Math.sin(elapsed * 58) * this.gameShake * 1.4;
    const sy = Math.cos(elapsed * 67) * this.gameShake * 1.2;
    _camGoal.set(this.gameShipX * 0.68 + sx, this.gameShipY * 0.72 + this.gameLaneY * 0.28 + 6.5 + sy, -26);
    _camLook.set(this.gameShipX * 0.85, this.gameShipY, 36);

    camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoal.x, 8.5, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoal.y, 8.5, dt);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoal.z, 8.5, dt);
    camera.lookAt(_camLook);
    if (Math.abs(camera.fov - 66) > 0.05) {
      camera.fov = THREE.MathUtils.damp(camera.fov, 66, 5, dt);
      camera.updateProjectionMatrix();
    }
  }

  public getActiveSpaceGameMode(): SpaceGameKind {
    if (this.gameModeActive) return 'asteroids';
    return this.games.activeMode;
  }

  private saveFlightForGame(): void {
    if (!this.savedFlightState) {
      this.savedFlightState = {
        pos: this.shipPos.clone(),
        yaw: this.shipYaw,
        pitch: this.shipPitch,
        roll: this.shipRoll,
        speed: this.speed,
        throttle: this.throttle,
        overview: this.overviewMode,
        camYaw: this.camYawOffset,
        camPitch: this.camPitchOffset,
        camDist: this.camDistance,
      };
    }
  }

  private restoreFlightFromGame(): void {
    if (this.savedFlightState) {
      this.shipPos.copy(this.savedFlightState.pos);
      this.shipYaw = this.savedFlightState.yaw;
      this.shipPitch = this.savedFlightState.pitch;
      this.shipRoll = this.savedFlightState.roll;
      this.speed = this.savedFlightState.speed;
      this.throttle = this.savedFlightState.throttle;
      this.overviewMode = this.savedFlightState.overview;
      this.camYawOffset = this.savedFlightState.camYaw;
      this.camPitchOffset = this.savedFlightState.camPitch;
      this.camDistance = this.savedFlightState.camDist;
      this.savedFlightState = null;
    }
    this.syncShipTransform();
  }

  public startHoopTour(): void {
    if (this.gameModeActive) this.stopAsteroidGame();
    this.saveFlightForGame();
    this.overviewMode = false;
    const anchors = new Map<PlanetId, { id: PlanetId; name: string; radius: number; worldPos: THREE.Vector3 }>();
    this.planets.forEach((node, id) => {
      anchors.set(id, { id, name: node.def.name, radius: node.def.radius, worldPos: node.worldPos.clone() });
    });
    const res = this.games.startHoopTour(this.scene, anchors);
    this.shipPos.copy(res.spawnPos);
    this.shipYaw = res.yaw;
    this.shipPitch = res.pitch;
    this.shipRoll = 0;
    this.speed = 135;
    this.throttle = this.speed / this.maxSpeed;
    this.camYawOffset = 0;
    this.camPitchOffset = 0;
    this.syncShipTransform();
  }

  public startSpaceRace(): void {
    if (this.gameModeActive) this.stopAsteroidGame();
    this.saveFlightForGame();
    this.overviewMode = false;
    const res = this.games.startSpaceRace(this.scene, this.shipModelContainer);
    this.shipPos.copy(res.spawnPos);
    this.shipYaw = res.yaw;
    this.shipPitch = res.pitch;
    this.shipRoll = 0;
    this.speed = 0;
    this.throttle = 0.25;
    this.camYawOffset = 0;
    this.camPitchOffset = 0;
    this.syncShipTransform();
  }

  public exitSpaceGame(): void {
    if (this.gameModeActive) {
      this.stopAsteroidGame();
    }
    if (this.games.isActive()) {
      this.games.stop(this.scene);
      this.restoreFlightFromGame();
    }
  }
}
