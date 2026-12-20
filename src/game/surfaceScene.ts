import * as THREE from 'three';
import {
  CHARACTER_MAP,
  CharacterId,
  PlanetDefinition,
} from './types';
import { AssetManager, normalizeModel, PbrTextureSet } from './assetLoader';
import {
  AnimatedCreature,
  AnimatedNpc,
  buildInstancedGroupsFromModel,
  createCreature,
  createEarthTree,
  createNpc,
  ScatterTransform,
  WalkableBuilding,
} from './proceduralModels';
import {
  createContactShadowTexture,
  createLandingPadTexture,
  createRingTexture,
  createSoftParticleTexture,
  createTerrainDetailTexture,
} from './proceduralTextures';
import { SequenceEffects } from './sequences';
import {
  ANIMATED_MODELS,
  CHARACTER_MODEL_URLS,
  SPACE_PLANET_MAPS,
  WORLD_VISUAL_PROFILES,
  WorldModelSpec,
  WorldVisualProfile,
} from './worldAssets';
import { ExtraWorldPropsController } from './extraWorldAssets';
import { SurfaceGameCallbacks, SurfaceGamesController } from './surfaceGames';

const _vec3 = new THREE.Vector3();
const _camGoal = new THREE.Vector3();
const _camLook = new THREE.Vector3();

function pseudoNoise(x: number, z: number): number {
  return (
    Math.sin(x * 1.13 + Math.cos(z * 0.91) * 1.6) * 0.5 +
    Math.cos(z * 1.37 - Math.sin(x * 0.77) * 1.3) * 0.35 +
    Math.sin((x + z) * 0.63) * 0.15
  );
}

interface AnimatedGlbActor {
  group: THREE.Group;
  home: THREE.Vector3;
  target: THREE.Vector3;
  speed: number;
  waitTimer: number;
  isFlying: boolean;
  flightHeight: number;
  orbitRadius: number;
  orbitAngle: number;
  orbitSpeed: number;
  phase: number;
}

interface SisterActor {
  id: CharacterId;
  name: string;
  group: THREE.Group;
  model: THREE.Group | null;
  mixer: THREE.AnimationMixer | null;
  actions: {
    idle?: THREE.AnimationAction;
    walk?: THREE.AnimationAction;
    casualWalk?: THREE.AnimationAction;
    run?: THREE.AnimationAction;
    fastRun?: THREE.AnimationAction;
    gesture?: THREE.AnimationAction;
  };
  danceActions: THREE.AnimationAction[];
  activeAction: THREE.AnimationAction | null;
  onFinished: ((e: { action: THREE.AnimationAction }) => void) | null;
  pos: THREE.Vector3;
  yaw: number;
  velY: number;
  grounded: boolean;
  moveSpeed: number;
  runBlend: number;
  idleTimer: number;
  isDancing: boolean;
  lastDanceIdx: number;
  cached: boolean;
  // Friendly AI state while this sister is NOT player-controlled
  aiTarget: THREE.Vector3;
  aiWaitTimer: number;
  aiGestureCooldown: number;
  aiPlayingGesture: boolean;
  aiJogging: boolean;
}

export interface SurfaceUpdateResult {
  moving: boolean;
  running: boolean;
  vehicleSpeedRatio: number;
  altitude: number;
  insideBuilding: string | null;
  nearShip: boolean;
  nearVehicle: boolean;
}

export class SurfaceSceneController {
  public readonly scene = new THREE.Scene();
  public readonly world: PlanetDefinition;
  public readonly profile: WorldVisualProfile;
  public readonly isHoverVehicle: boolean;
  public readonly sequenceFx = new SequenceEffects();

  // Key actors & objects
  public readonly shuttleGroup = new THREE.Group();
  public readonly astronautGroup = new THREE.Group();
  public activeCharacter: CharacterId = 'ayla';
  private sisters = new Map<CharacterId, SisterActor>();
  private charactersVisibleDuringSeq = true;
  public characterLoadErrors: Partial<Record<CharacterId, string>> = {};
  public get playerLoadError(): string | null {
    return (
      this.characterLoadErrors[this.activeCharacter] ??
      this.characterLoadErrors.ayla ??
      this.characterLoadErrors.elora ??
      null
    );
  }
  public readonly vehicleGroup = new THREE.Group();
  private vehicleModel: THREE.Group | null = null;

  public readonly buildings: WalkableBuilding[] = [];
  private readonly nasaObstacles: Array<{
    x: number;
    z: number;
    radius: number;
    label: string;
    rotationY: number;
  }> = [];
  private readonly creatures: AnimatedCreature[] = [];
  private readonly npcs: AnimatedNpc[] = [];
  private readonly mixers: THREE.AnimationMixer[] = [];
  private readonly animatedActors: AnimatedGlbActor[] = [];
  private readonly extraProps = new ExtraWorldPropsController();
  public readonly games = new SurfaceGamesController();

  // Coordinates & state
  public readonly padPos = new THREE.Vector3(0, 0, 0);
  public readonly playerPos = new THREE.Vector3(0, 0, 12);
  public playerYaw = 0;
  public playerVelY = 0;
  public grounded = true;

  public vehiclePos = new THREE.Vector3(16, 0, 14);
  public vehicleYaw = -0.35;
  public vehicleSpeed = 0;
  public inVehicle = false;
  public inShip = false;

  // Free-look camera offsets around astronaut / vehicle
  public camYawOffset = 0;
  public camPitchOffset = 0;

  private readonly maxPlayRadius: number;
  private weatherPoints: THREE.Points | null = null;
  private weatherPositions: Float32Array | null = null;
  private cloudDeckMeshes: THREE.Mesh[] = [];
  private cloudDeckBaseOpacity: number[] = [];
  private entryCloudPuffs: Array<{
    sprite: THREE.Sprite;
    baseOpacity: number;
    angle: number;
    radius: number;
    yOffset: number;
    speed: number;
    drift: number;
  }> = [];
  private entryStormPoints: THREE.Points | null = null;
  private entryStormPositions: Float32Array | null = null;
  private entryStormSpeeds: Float32Array | null = null;
  private highSkyObjects: THREE.Object3D[] = [];
  private stormFlash = 0;
  private nextLightningTimer = 1.1;
  private sunLightRef: THREE.DirectionalLight | null = null;
  private hemiLightRef: THREE.HemisphereLight | null = null;
  private baseSunIntensity = 1.0;
  private baseHemiIntensity = 0.5;
  private spaceBgColor = new THREE.Color(0x02040a);
  private targetBgColor = new THREE.Color();
  private targetFogColor = new THREE.Color();
  private cloudHazeColor = new THREE.Color();
  private lightningColor = new THREE.Color(0xdbeafe);
  private waterNormalTex: THREE.Texture | null = null;
  private shuttleFlameCones: THREE.Mesh[] = [];
  private rocketInnerCones: THREE.Mesh[] = [];
  private rocketEngineLight: THREE.PointLight | null = null;
  private disposableTextures: THREE.Texture[] = [];
  private hdrEnvRenderTarget: THREE.WebGLRenderTarget | null = null;
  private hdrBgTexture: THREE.DataTexture | null = null;
  private baseEnvIntensity = 0.14;
  private skyDomeMesh: THREE.Mesh | null = null;
  private skyShaderMat: THREE.ShaderMaterial | null = null;
  private beaconMeshes: THREE.Mesh[] = [];
  private renderer: THREE.WebGLRenderer | null;
  private maxAnisotropy: number;
  private isSoftwareGl: boolean;
  private particleTex = createSoftParticleTexture();
  private shadowTex = createContactShadowTexture();

  constructor(
    world: PlanetDefinition,
    maxAnisotropy = 4,
    isSoftwareGl = false,
    renderer: THREE.WebGLRenderer | null = null,
    initialCharacter: CharacterId = 'ayla'
  ) {
    this.world = world;
    this.profile = WORLD_VISUAL_PROFILES[world.id];
    this.maxAnisotropy = maxAnisotropy;
    this.isSoftwareGl = isSoftwareGl;
    this.renderer = renderer;
    this.activeCharacter = initialCharacter;
    this.isHoverVehicle = false;
    this.maxPlayRadius = 210;

    this.disposableTextures.push(this.particleTex, this.shadowTex);

    this.scene.background = new THREE.Color(world.skyColor);
    if (this.world.hasAtmosphere) {
      this.scene.fog = new THREE.FogExp2(world.fogColor, world.fogDensity);
    } else {
      this.scene.fog = new THREE.FogExp2(0x04070e, 0.0012);
    }
    this.scene.add(this.sequenceFx.plumePoints);
    this.shuttleGroup.add(this.sequenceFx.entryGroup);
  }

  public groundHeightAt(x: number, z: number): number {
    const r = Math.hypot(x, z);
    // Flat central landing complex plateau (radius 46) blending smoothly into terrain
    const flatBlend = THREE.MathUtils.smoothstep(r, 46, 98);
    if (flatBlend <= 0.001) return 0;

    const f = this.world.terrainFrequency;
    // Richer 3-octave heightmap for hills, dunes, ridges
    let h =
      pseudoNoise(x * f, z * f) * this.world.terrainHeightScale +
      pseudoNoise(x * f * 2.35 + 17, z * f * 2.35 - 11) * (this.world.terrainHeightScale * 0.36) +
      pseudoNoise(x * f * 5.1 - 31, z * f * 5.1 + 23) * (this.world.terrainHeightScale * 0.14);

    if (this.world.id === 'mars' || this.world.id === 'venus') {
      // Sweeping dune / volcanic ridge undulation
      h += Math.sin(x * 0.045 + Math.cos(z * 0.03) * 1.4) * 2.4;
    }

    if (this.world.hasCraterNoise) {
      // Sculpt realistic broad craters with raised rims
      const craters: Array<[number, number, number, number]> = [
        [105, -75, 46, 5.8],
        [-92, 88, 38, 4.9],
        [-138, -62, 32, 4.2],
        [44, 134, 28, 3.6],
      ];
      for (const [cx, cz, rad, depth] of craters) {
        const d = Math.hypot(x - cx, z - cz);
        if (d < rad) {
          const t = d / rad;
          if (t < 0.72) {
            h -= Math.cos((t / 0.72) * Math.PI * 0.5) * depth;
          } else {
            const rimT = (t - 0.72) / 0.28;
            h += Math.sin(rimT * Math.PI) * (depth * 0.45);
          }
        }
      }
    }

    if (this.world.hasCanyons) {
      // Deep canyon valley ridge on Mars
      const canyon = Math.abs(Math.sin((x + z * 0.35) * 0.016));
      if (canyon < 0.28) {
        h -= (0.28 - canyon) * 34;
      }
    }

    if (this.world.hasWater) {
      // Coastal lake basin off to the east
      const lakeDist = Math.hypot(x - 118, z - 36);
      if (lakeDist < 58) {
        h -= (1 - lakeDist / 58) * 9.0;
      }
    }

    return h * flatBlend;
  }

  public async build(
    assets: AssetManager,
    onProgress?: (fraction: number, label: string) => void
  ): Promise<void> {
    onProgress?.(0.08, `Loading ${this.world.name} sky & ground textures`);
    this.buildLightingAndSky(assets);

    // Parallel load HDR sky + dual ground PBR sets + water normals (skipping unused procedural building wall/floor fetches!)
    const [hdrTex, flatGround, steepGround, waterNorm] = await Promise.all([
      assets.loadHdrTexture(this.profile.hdrSky, 20000),
      assets.loadPbrTextureSet(
        this.profile.flatGround,
        this.profile.groundRepeat,
        this.profile.groundRepeat,
        16000
      ),
      assets.loadPbrTextureSet(
        this.profile.steepGround,
        this.profile.groundRepeat,
        this.profile.groundRepeat,
        16000
      ),
      this.world.hasWater
        ? assets.loadExternalTexture(SPACE_PLANET_MAPS.waterNormals, 'surface', false, 6, 6, 14000)
        : Promise.resolve(null),
    ]);

    this.applyHdrSky(hdrTex);

    onProgress?.(0.28, 'Sculpting PBR terrain');
    this.buildRockyTerrain(flatGround, steepGround, waterNorm);
    this.buildLandingPad();

    // Seed obstacle anchors from real NASA outpost models so rocks/props/NPCs align neatly around them
    this.nasaObstacles.length = 0;
    for (const extra of this.world.extraNasaModels) {
      this.nasaObstacles.push({
        x: extra.offset[0],
        z: extra.offset[2],
        radius: Math.max(3.0, extra.targetSize * 0.34),
        label: extra.label,
        rotationY: extra.rotationY,
      });
    }

    onProgress?.(0.42, 'Building NASA outpost structures');
    const nasaLoads = this.world.extraNasaModels.map((extra, idx) =>
      assets.loadModel(extra.assetKey, 'surface', 14000).then((raw) => {
        const norm = normalizeModel(raw, {
          targetSize: extra.targetSize,
          alignBottom: true,
          rotationY: extra.rotationY,
        });
        const ex = extra.offset[0];
        const ez = extra.offset[2];
        norm.position.set(ex, this.groundHeightAt(ex, ez), ez);
        this.scene.add(norm);

        // Refine collision radius from actual horizontal footprint of the real NASA GLB
        norm.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(norm);
        const sz = box.getSize(new THREE.Vector3());
        const fitR = Math.max(2.2, Math.min(20, Math.min(sz.x, sz.z) * 0.42));
        if (this.nasaObstacles[idx]) {
          this.nasaObstacles[idx].radius = fitR;
        }
      })
    );

    this.buildWeatherParticles();

    onProgress?.(0.56, 'Scattering rocks, flora and outpost props');
    const sceneryPromise = this.buildPolyHavenScenery(assets);

    onProgress?.(0.68, 'Spawning animated wildlife and inhabitants');
    const lifePromise = this.spawnAnimatedLife(assets);

    onProgress?.(0.78, 'Deploying Saturn V rocket & explorer');
    const loads: Promise<void>[] = [...nasaLoads, sceneryPromise, lifePromise];

    loads.push(
      assets.loadModel('saturnV', 'space', 18000).then((raw) => {
        const rocketHeight = 32;
        const norm = normalizeModel(raw, {
          targetSize: rocketHeight,
          alignBottom: true,
        });
        this.shuttleGroup.add(norm);
        this.addSaturnVLaunchFlames(rocketHeight / 12.99);
        this.shuttleGroup.position.copy(this.padPos);
        this.shuttleGroup.position.y = 0.04;
        this.scene.add(this.shuttleGroup);
      })
    );

    // Load sister characters: Ayla (age 5, default) and Elora (age 3) in parallel from GitHub
    loads.push(this.loadSisterCharacters(assets, onProgress));

    loads.push(this.loadVehicle(assets));

    await Promise.all(loads);
    // Progressively load extra Khronos glTF props in the background (non-blocking, additive only)
    this.extraProps.startLoading(
      this.scene,
      assets,
      this.world,
      (x, z) => this.groundHeightAt(x, z),
      this.nasaObstacles,
      this.isSoftwareGl
    );
    onProgress?.(1.0, `${this.world.name} ready`);
  }

  private async loadSisterCharacters(
    assets: AssetManager,
    onProgress?: (fraction: number, stage: string) => void
  ): Promise<void> {
    this.characterLoadErrors = {};
    this.sisters.clear();

    const progressById: Record<CharacterId, number> = { ayla: 0, elora: 0 };
    const reportProgress = () => {
      const avg = (progressById.ayla + progressById.elora) * 0.5;
      onProgress?.(0.5 + avg * 0.35, `Loading Ayla & Elora (${Math.round(avg * 100)}%)`);
    };

    const loadOne = async (id: CharacterId, spawnX: number, spawnZ: number, spawnYaw: number) => {
      const meta = CHARACTER_MAP[id];
      const url = CHARACTER_MODEL_URLS[id];
      const spawnY = this.groundHeightAt(spawnX, spawnZ);

      const group = new THREE.Group();
      const shadowScale = id === 'elora' ? 0.78 : 1.0;
      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(1.75 * shadowScale, 1.75 * shadowScale),
        new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false })
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.04;
      group.add(shadow);

      const sister: SisterActor = {
        id,
        name: meta.name,
        group,
        model: null,
        mixer: null,
        actions: {},
        danceActions: [],
        activeAction: null,
        onFinished: null,
        pos: new THREE.Vector3(spawnX, spawnY, spawnZ),
        yaw: spawnYaw,
        velY: 0,
        grounded: true,
        moveSpeed: 0,
        runBlend: 0,
        idleTimer: 0,
        isDancing: false,
        lastDanceIdx: -1,
        cached: false,
        aiTarget: new THREE.Vector3(spawnX, spawnY, spawnZ),
        aiWaitTimer: id === 'elora' ? 2.8 : 4.2,
        aiGestureCooldown: 5.5 + Math.random() * 4,
        aiPlayingGesture: false,
        aiJogging: false,
      };
      this.pickPadTarget(sister);

      const { model: animated, error } = await assets.loadCharacterModel(
        url,
        meta.name,
        meta.knownBytes,
        (frac) => {
          progressById[id] = frac;
          reportProgress();
        },
        90000
      );

      if (animated) {
        // Both Ayla and Elora use Mixamo rigs (LeftUpLeg at +X, RightUpLeg at -X) -> face +Z natively.
        // Preserve original geometry, proportions, materials, colours, skeleton, and skin weights.
        // Heights: Ayla (age 5) = 2.05m, Elora (age 3) = 1.62m.
        const actor = this.normalizeAnimatedActor(animated.scene, meta.targetHeight, {
          rotationY: 0,
        });
        sister.model = actor;
        sister.cached = true;
        group.add(actor);

        const mixer = new THREE.AnimationMixer(animated.scene);
        sister.mixer = mixer;

        const byName = (exact: string) =>
          animated.animations.find((c) => c.name.toLowerCase() === exact.toLowerCase());
        const bySub = (sub: string) =>
          animated.animations.find((c) => c.name.toLowerCase().includes(sub.toLowerCase()));

        console.info(
          `[${meta.name}] Loaded animation clips:`,
          animated.animations.map((c) => `${c.name} (${c.duration.toFixed(2)}s)`)
        );

        const idleClip =
          byName('Idle') ?? byName('Alert') ?? bySub('idle') ?? byName('Agree_Gesture') ?? animated.animations[0];
        const walkClip = byName('Walking') ?? bySub('walk');
        const casualWalkClip = byName('Casual_Walk');
        const runClip = byName('Running') ?? byName('Run_03') ?? bySub('run');
        const fastRunClip = byName('RunFast') ?? bySub('runfast') ?? bySub('sprint');
        const gestureClip = byName('Agree_Gesture');
        const danceClips = animated.animations.filter((c) => c.name.toLowerCase().includes('dance'));

        if (idleClip) {
          const a = mixer.clipAction(idleClip);
          a.setLoop(THREE.LoopRepeat, Infinity);
          sister.actions.idle = a;
        }
        if (walkClip) {
          const a = mixer.clipAction(walkClip);
          a.setLoop(THREE.LoopRepeat, Infinity);
          sister.actions.walk = a;
        }
        if (casualWalkClip) {
          const a = mixer.clipAction(casualWalkClip);
          a.setLoop(THREE.LoopRepeat, Infinity);
          sister.actions.casualWalk = a;
        }
        if (runClip) {
          const a = mixer.clipAction(runClip);
          a.setLoop(THREE.LoopRepeat, Infinity);
          sister.actions.run = a;
        }
        if (fastRunClip) {
          const a = mixer.clipAction(fastRunClip);
          a.setLoop(THREE.LoopRepeat, Infinity);
          sister.actions.fastRun = a;
        }
        if (gestureClip) {
          const a = mixer.clipAction(gestureClip);
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = true;
          sister.actions.gesture = a;
        }

        sister.danceActions = danceClips.map((clip) => {
          const a = mixer.clipAction(clip);
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = true;
          return a;
        });

        const finishedHandler = (ev: { action: THREE.AnimationAction }) => {
          if (sister.isDancing && sister.danceActions.includes(ev.action)) {
            this.startNextDance(sister);
          } else if (sister.aiPlayingGesture && ev.action === sister.actions.gesture) {
            sister.aiPlayingGesture = false;
            this.setSisterAnimation(sister, 'idle', 1.0, 0.3);
          }
        };
        sister.onFinished = finishedHandler;
        mixer.addEventListener('finished', finishedHandler);

        if (sister.actions.idle) {
          sister.actions.idle.play();
          sister.activeAction = sister.actions.idle;
        }
      } else {
        // Do NOT silently fall back to the old character or a substitute model
        this.characterLoadErrors[id] =
          error ?? `Unable to load ${meta.name} 3D model from GitHub. Please check that the file URL is reachable.`;
        console.error(`[${meta.name}]`, this.characterLoadErrors[id]);
      }

      group.position.copy(sister.pos);
      group.rotation.y = sister.yaw;
      this.scene.add(group);
      this.sisters.set(id, sister);
    };

    await Promise.all([
      loadOne('ayla', 0, 16, 0),
      loadOne('elora', -3.6, 15.2, 0.32),
    ]);

    const active = this.sisters.get(this.activeCharacter);
    if (active) {
      this.playerPos.copy(active.pos);
      this.playerYaw = active.yaw;
      this.grounded = true;
      this.playerVelY = 0;
    }
    this.syncCharacterVisibility();
  }

  private pickPadTarget(sister: SisterActor): void {
    // Roam freely around the spaceship landing pad while staying clear of the Saturn V hull
    for (let attempt = 0; attempt < 18; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 9.5 + Math.random() * 14.5;
      const x = this.padPos.x + Math.cos(angle) * radius;
      const z = this.padPos.z + Math.sin(angle) * radius;
      let blocked = false;
      for (const obs of this.nasaObstacles) {
        if (Math.hypot(x - obs.x, z - obs.z) < obs.radius + 2.4) {
          blocked = true;
          break;
        }
      }
      if (!blocked && Math.hypot(x - this.vehiclePos.x, z - this.vehiclePos.z) < 4.5) {
        blocked = true;
      }
      if (!blocked) {
        sister.aiTarget.set(x, this.groundHeightAt(x, z), z);
        sister.aiJogging = Math.random() < 0.28;
        return;
      }
    }
    const fx = this.padPos.x + (sister.id === 'elora' ? -11 : 11);
    const fz = this.padPos.z + 12;
    sister.aiTarget.set(fx, this.groundHeightAt(fx, fz), fz);
    sister.aiJogging = false;
  }

  public setCharactersVisible(visible: boolean): void {
    this.charactersVisibleDuringSeq = visible;
    this.syncCharacterVisibility();
  }

  private syncCharacterVisibility(): void {
    for (const [id, sister] of this.sisters) {
      if (!this.charactersVisibleDuringSeq) {
        sister.group.visible = false;
      } else if (id === this.activeCharacter) {
        sister.group.visible = !this.inVehicle && !this.inShip;
      } else {
        // The non-active sister stays visible around the landing pad!
        sister.group.visible = true;
      }
    }
  }

  public switchCharacter(id: CharacterId): void {
    if (this.activeCharacter === id) return;
    if (this.games.isActive()) return;

    const prev = this.sisters.get(this.activeCharacter);
    const next = this.sisters.get(id);
    if (!next) return;

    // If driving a vehicle or inside the rocket, place the player smoothly with the newly selected sister
    if (this.inVehicle) {
      this.inVehicle = false;
      this.vehicleSpeed = 0;
      if (prev) {
        const sideX = this.vehiclePos.x + Math.cos(this.vehicleYaw) * 3.8;
        const sideZ = this.vehiclePos.z - Math.sin(this.vehicleYaw) * 3.8;
        prev.pos.set(sideX, this.groundHeightAt(sideX, sideZ), sideZ);
        prev.yaw = this.vehicleYaw;
      }
    }
    if (this.inShip) {
      this.inShip = false;
    }

    if (prev) {
      prev.pos.copy(this.playerPos);
      prev.yaw = this.playerYaw;
      prev.velY = 0;
      prev.grounded = true;
      prev.idleTimer = 0;
      prev.isDancing = false;
      prev.aiWaitTimer = 0.6;
      this.pickPadTarget(prev);
      prev.group.position.copy(prev.pos);
      prev.group.rotation.y = prev.yaw;
    }

    this.activeCharacter = id;
    next.aiPlayingGesture = false;
    next.isDancing = false;
    next.idleTimer = 0;
    next.runBlend = 0;
    this.playerPos.copy(next.pos);
    this.playerYaw = next.yaw;
    this.playerVelY = 0;
    this.grounded = true;
    this.camYawOffset = 0;
    this.camPitchOffset = 0;
    this.syncCharacterVisibility();
  }

  public resetCharactersToPad(): void {
    const ayla = this.sisters.get('ayla');
    const elora = this.sisters.get('elora');
    if (ayla) {
      ayla.pos.set(0, this.groundHeightAt(0, 16), 16);
      ayla.yaw = 0;
      ayla.velY = 0;
      ayla.grounded = true;
      ayla.group.position.copy(ayla.pos);
      ayla.group.rotation.y = 0;
    }
    if (elora) {
      elora.pos.set(-3.6, this.groundHeightAt(-3.6, 15.2), 15.2);
      elora.yaw = 0.32;
      elora.velY = 0;
      elora.grounded = true;
      elora.group.position.copy(elora.pos);
      elora.group.rotation.y = 0.32;
    }
    const active = this.sisters.get(this.activeCharacter);
    if (active) {
      this.playerPos.copy(active.pos);
      this.playerYaw = active.yaw;
    }
  }

  private startNextDance(sister: SisterActor): void {
    if (sister.danceActions.length === 0) return;
    let pick = 0;
    if (sister.danceActions.length > 1) {
      const candidates: number[] = [];
      for (let i = 0; i < sister.danceActions.length; i++) {
        if (i !== sister.lastDanceIdx) candidates.push(i);
      }
      pick = candidates[Math.floor(Math.random() * candidates.length)];
    }
    sister.lastDanceIdx = pick;
    sister.isDancing = true;
    sister.aiPlayingGesture = false;
    const target = sister.danceActions[pick];
    target.timeScale = 1.0;
    if (sister.activeAction && sister.activeAction !== target) {
      sister.activeAction.fadeOut(0.32);
    }
    target.reset().fadeIn(0.32).play();
    sister.activeAction = target;
  }

  private setSisterAnimation(
    sister: SisterActor,
    state: 'idle' | 'walk' | 'casualWalk' | 'run' | 'fastRun' | 'gesture',
    speedMultiplier = 1,
    fadeDuration = 0.2
  ): void {
    const target =
      (state === 'fastRun'
        ? sister.actions.fastRun ?? sister.actions.run
        : state === 'run'
        ? sister.actions.run
        : state === 'casualWalk'
        ? sister.actions.casualWalk ?? sister.actions.walk
        : state === 'walk'
        ? sister.actions.walk
        : state === 'gesture'
        ? sister.actions.gesture ?? sister.actions.idle
        : sister.actions.idle) ?? sister.actions.idle;
    if (!target) return;

    sister.isDancing = false;
    if (state !== 'gesture') {
      sister.aiPlayingGesture = false;
    }
    target.timeScale = speedMultiplier;
    if (sister.activeAction === target) return;

    if (sister.activeAction) {
      sister.activeAction.fadeOut(fadeDuration);
    }
    target.reset().fadeIn(fadeDuration).play();
    sister.activeAction = target;
  }

  private updateSisterAi(sister: SisterActor, dt: number, elapsed: number): void {
    const padDist = Math.hypot(sister.pos.x - this.padPos.x, sister.pos.z - this.padPos.z);
    const toTargetX = sister.aiTarget.x - sister.pos.x;
    const toTargetZ = sister.aiTarget.z - sister.pos.z;
    const targetDist = Math.hypot(toTargetX, toTargetZ);

    const walkSpeed = sister.id === 'elora' ? 2.6 : 3.2;
    const jogSpeed = sister.id === 'elora' ? 4.9 : 5.8;
    const returnRunSpeed = sister.id === 'elora' ? 7.6 : 9.2;

    if (targetDist > 1.25) {
      const returningHome = padDist > 26;
      const useRun = returningHome || sister.aiJogging;
      const speed = returningHome ? returnRunSpeed : sister.aiJogging ? jogSpeed : walkSpeed;

      const desiredYaw = Math.atan2(toTargetX, toTargetZ);
      const diff = Math.atan2(Math.sin(desiredYaw - sister.yaw), Math.cos(desiredYaw - sister.yaw));
      sister.yaw += THREE.MathUtils.clamp(diff, -3.2 * dt, 3.2 * dt);

      sister.pos.x += Math.sin(sister.yaw) * speed * dt;
      sister.pos.z += Math.cos(sister.yaw) * speed * dt;

      // Gently keep clear of the Saturn V hull in the center of the pad
      const centerDist = Math.hypot(sister.pos.x - this.padPos.x, sister.pos.z - this.padPos.z);
      if (centerDist < 8.2 && centerDist > 0.01) {
        const push = 8.2 / centerDist;
        sister.pos.x = this.padPos.x + (sister.pos.x - this.padPos.x) * push;
        sister.pos.z = this.padPos.z + (sister.pos.z - this.padPos.z) * push;
      }

      this.resolveObstacleCollisions(sister.pos, 0.8);
      sister.pos.y = this.groundHeightAt(sister.pos.x, sister.pos.z);

      sister.moveSpeed = THREE.MathUtils.damp(sister.moveSpeed, speed, 5.5, dt);
      if (sister.mixer) {
        if (useRun) {
          this.setSisterAnimation(
            sister,
            'run',
            THREE.MathUtils.clamp(sister.moveSpeed / (sister.id === 'elora' ? 7.2 : 9.0), 0.72, 1.15),
            0.25
          );
        } else if (sister.actions.casualWalk) {
          this.setSisterAnimation(
            sister,
            'casualWalk',
            THREE.MathUtils.clamp(sister.moveSpeed / (sister.id === 'elora' ? 2.8 : 3.2), 0.82, 1.2),
            0.25
          );
        } else {
          this.setSisterAnimation(
            sister,
            'walk',
            THREE.MathUtils.clamp(sister.moveSpeed / (sister.id === 'elora' ? 4.4 : 5.4), 0.65, 1.05),
            0.25
          );
        }
      }
      sister.aiWaitTimer = 3.2 + Math.random() * 5.0;
    } else {
      sister.moveSpeed = THREE.MathUtils.damp(sister.moveSpeed, 0, 6.0, dt);
      sister.pos.y = this.groundHeightAt(sister.pos.x, sister.pos.z);
      sister.aiWaitTimer -= dt;
      sister.aiGestureCooldown -= dt;

      // Face toward active sister when she's nearby, otherwise look toward the rocket or horizon
      const distToActive = Math.hypot(this.playerPos.x - sister.pos.x, this.playerPos.z - sister.pos.z);
      if (!this.inShip && !this.inVehicle && distToActive < 14 && distToActive > 0.5) {
        const lookYaw = Math.atan2(this.playerPos.x - sister.pos.x, this.playerPos.z - sister.pos.z);
        const diff = Math.atan2(Math.sin(lookYaw - sister.yaw), Math.cos(lookYaw - sister.yaw));
        sister.yaw += THREE.MathUtils.clamp(diff, -2.0 * dt, 2.0 * dt);
      }

      if (sister.mixer) {
        if (sister.aiPlayingGesture) {
          // Let gesture clip finish naturally
        } else if (sister.actions.gesture && sister.aiGestureCooldown <= 0 && Math.sin(elapsed + sister.pos.x) > 0.25) {
          sister.aiPlayingGesture = true;
          sister.aiGestureCooldown = 14 + Math.random() * 10;
          this.setSisterAnimation(sister, 'gesture', 1.0, 0.35);
        } else {
          this.setSisterAnimation(sister, 'idle', 1.0, 0.3);
        }
      }

      if (sister.aiWaitTimer <= 0 && !sister.aiPlayingGesture) {
        this.pickPadTarget(sister);
      }
    }

    sister.group.position.copy(sister.pos);
    sister.group.rotation.y = sister.yaw;
    if (sister.mixer) {
      sister.mixer.update(dt);
    }
  }

  private applyHdrSky(hdrTex: THREE.DataTexture | null): void {
    if (!hdrTex) return;
    if (this.renderer) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      pmrem.compileEquirectangularShader();
      this.hdrEnvRenderTarget = pmrem.fromEquirectangular(hdrTex);
      pmrem.dispose();
      this.scene.environment = this.hdrEnvRenderTarget.texture;
      this.baseEnvIntensity = this.profile.hdrEnvIntensity;
      this.scene.environmentIntensity = this.baseEnvIntensity;
    }

    if (this.profile.hdrBackgroundVisible) {
      this.hdrBgTexture = hdrTex;
      this.scene.background = hdrTex;
      if (this.skyDomeMesh) {
        this.scene.remove(this.skyDomeMesh);
        this.skyDomeMesh.geometry.dispose();
        (this.skyDomeMesh.material as THREE.Material).dispose();
        this.skyDomeMesh = null;
      }
      this.skyShaderMat = null;
    } else {
      // Keep custom animated atmospheric GLSL sky dome or NASA Milky Way starfield dome visible
      const fallbackBg = this.world.hasAtmosphere ? this.world.skyColor : 0x02040a;
      this.scene.background = new THREE.Color(fallbackBg);
    }
  }

  private async loadVehicle(assets: AssetManager): Promise<void> {
    const key = this.world.vehicleKind === 'perseverance' ? 'perseverance' : 'sev';
    const raw = await assets.loadModel(key, 'surface', 15000);
    const norm = normalizeModel(raw, {
      targetSize: key === 'perseverance' ? 6.2 : 6.6,
      alignBottom: true,
    });
    this.vehicleModel = norm;
    this.vehicleGroup.add(norm);

    // Dual working headlights + subtle planet-themed accent marker lights
    const headY = key === 'perseverance' ? 1.55 : 2.15;
    const headZ = key === 'perseverance' ? 2.45 : 2.75;
    const spreadX = key === 'perseverance' ? 0.78 : 0.95;

    const lensMat = new THREE.MeshBasicMaterial({ color: 0xfff7dc });
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfff2cc,
      transparent: true,
      opacity: this.world.hasAtmosphere && this.world.id === 'earth' ? 0.08 : 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), lensMat);
      lens.position.set(side * spreadX, headY, headZ);
      this.vehicleGroup.add(lens);

      const coneGeo = new THREE.ConeGeometry(1.4, 9.0, 12, 1, true);
      coneGeo.translate(0, -4.5, 0);
      const beam = new THREE.Mesh(coneGeo, beamMat);
      beam.position.set(side * spreadX, headY, headZ + 0.05);
      beam.rotation.x = -Math.PI * 0.45;
      this.vehicleGroup.add(beam);
    }

    const headLight = new THREE.PointLight(
      0xfff0cc,
      this.world.id === 'earth' ? 4.5 : 8.5,
      24,
      1.6
    );
    headLight.position.set(0, headY + 0.1, headZ + 1.8);
    this.vehicleGroup.add(headLight);

    // Subtle planet-themed roof accent beacon so every rover feels custom-fitted
    const accentMat = new THREE.MeshBasicMaterial({ color: this.world.buildingAccentColor });
    const mastTop = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), accentMat);
    mastTop.position.set(0, key === 'perseverance' ? 3.25 : 3.45, key === 'perseverance' ? 0.9 : -0.8);
    this.vehicleGroup.add(mastTop);

    const accentGlow = new THREE.PointLight(this.world.buildingAccentColor, 2.2, 9, 1.8);
    accentGlow.position.copy(mastTop.position);
    this.vehicleGroup.add(accentGlow);

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(6.8, 6.8),
      new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.05;
    this.vehicleGroup.add(shadow);

    const vx = 18;
    const vz = 14;
    this.vehiclePos.set(vx, this.groundHeightAt(vx, vz), vz);
    this.vehicleGroup.position.copy(this.vehiclePos);
    this.vehicleGroup.rotation.y = this.vehicleYaw;
    this.scene.add(this.vehicleGroup);
  }

  private addSaturnVLaunchFlames(scale: number): void {
    // Exact 5 F-1 nozzle offsets relative to Saturn V.glb center (1 center + 4 outer cross)
    const rawNozzles: Array<[number, number]> = [
      [0, 0],
      [-0.455, -0.335],
      [0.335, -0.455],
      [0.46, 0.335],
      [-0.33, 0.455],
    ];
    const bellRadius = Math.max(0.45, 0.24 * scale);
    const outerLen = 11.5;
    const innerLen = 6.8;

    // ConeGeometry default: wide base at -h/2, pointy tip at +h/2.
    // Translate +h/2 so wide base sits at y=0, then rotateX(Math.PI) so flame shoots STRAIGHT DOWN (-Y).
    const outerGeo = new THREE.ConeGeometry(bellRadius * 1.25, outerLen, 14, 1, true);
    outerGeo.translate(0, outerLen * 0.5, 0);
    const innerGeo = new THREE.ConeGeometry(bellRadius * 0.65, innerLen, 12, 1, true);
    innerGeo.translate(0, innerLen * 0.5, 0);

    for (const [rx, rz] of rawNozzles) {
      const fx = rx * scale;
      const fz = rz * scale;

      const outerCone = new THREE.Mesh(
        outerGeo.clone(),
        new THREE.MeshBasicMaterial({
          color: 0xff7b24,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      outerCone.rotation.x = Math.PI;
      outerCone.position.set(fx, 0.26, fz);
      outerCone.visible = false;
      this.shuttleGroup.add(outerCone);
      this.shuttleFlameCones.push(outerCone);

      const innerCone = new THREE.Mesh(
        innerGeo.clone(),
        new THREE.MeshBasicMaterial({
          color: 0xfff5c8,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      innerCone.rotation.x = Math.PI;
      innerCone.position.set(fx, 0.28, fz);
      innerCone.visible = false;
      this.shuttleGroup.add(innerCone);
      this.rocketInnerCones.push(innerCone);
    }

    outerGeo.dispose();
    innerGeo.dispose();

    // Dynamic fire glow light underneath the F-1 engines during ignition / landing / liftoff
    const engineLight = new THREE.PointLight(0xff8c2b, 0, 48, 1.4);
    engineLight.position.set(0, -1.8, 0);
    this.shuttleGroup.add(engineLight);
    this.rocketEngineLight = engineLight;
  }

  public setShuttleBurn(intensity: number): void {
    const active = intensity > 0.02;
    const flicker = Math.random() * 0.28;
    for (let i = 0; i < this.shuttleFlameCones.length; i++) {
      const cone = this.shuttleFlameCones[i];
      cone.visible = active;
      const mat = cone.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.min(0.92, intensity * 0.92);
      const len = 0.38 + intensity * 1.45 + flicker + (i === 0 ? 0.14 : 0);
      const spread = 0.72 + intensity * 0.55;
      cone.scale.set(spread, len, spread);
    }
    for (let i = 0; i < this.rocketInnerCones.length; i++) {
      const inner = this.rocketInnerCones[i];
      inner.visible = active;
      const mat = inner.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.min(0.96, intensity * 1.05);
      const len = 0.32 + intensity * 1.25 + flicker * 0.8 + (i === 0 ? 0.12 : 0);
      const spread = 0.65 + intensity * 0.42;
      inner.scale.set(spread, len, spread);
    }
    if (this.rocketEngineLight) {
      this.rocketEngineLight.intensity = active ? intensity * (28 + Math.random() * 10) : 0;
    }
  }

  private createAtmosphericSkyDome(sunDirNorm: THREE.Vector3): THREE.Mesh {
    const palettes: Record<
      string,
      {
        zenith: number;
        mid: number;
        horizon: number;
        cloud: number;
        sun: number;
        bandScale: number;
        cloudDensity: number;
        lightning: number;
        eyeStrength: number;
      }
    > = {
      venus: {
        zenith: 0x6e3210,
        mid: 0xbd6522,
        horizon: 0xf0a64d,
        cloud: 0xffd28a,
        sun: 0xffe4aa,
        bandScale: 4.5,
        cloudDensity: 0.92,
        lightning: 0.0,
        eyeStrength: 0.0,
      },
      jupiter: {
        zenith: 0x5c2f18,
        mid: 0xc27744,
        horizon: 0xf0be86,
        cloud: 0xfae1be,
        sun: 0xffedd0,
        bandScale: 10.5,
        cloudDensity: 0.85,
        lightning: 0.25,
        eyeStrength: 1.0,
      },
      saturn: {
        zenith: 0x5e5034,
        mid: 0xb89f6d,
        horizon: 0xebdab2,
        cloud: 0xfaf0d7,
        sun: 0xfff5db,
        bandScale: 8.5,
        cloudDensity: 0.62,
        lightning: 0.0,
        eyeStrength: 0.0,
      },
      uranus: {
        zenith: 0x1b5969,
        mid: 0x4ca6b8,
        horizon: 0xaef0fa,
        cloud: 0xe3fbff,
        sun: 0xebfaff,
        bandScale: 6.5,
        cloudDensity: 0.52,
        lightning: 0.0,
        eyeStrength: 0.0,
      },
      neptune: {
        zenith: 0x07153d,
        mid: 0x1a4499,
        horizon: 0x4a87e8,
        cloud: 0x99c4ff,
        sun: 0xdceeff,
        bandScale: 9.0,
        cloudDensity: 0.78,
        lightning: 1.0,
        eyeStrength: 0.0,
      },
    };

    const p = palettes[this.world.id] ?? palettes.jupiter;
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 1.0 },
        uSunDir: { value: sunDirNorm.clone() },
        uZenithColor: { value: new THREE.Color(p.zenith) },
        uMidColor: { value: new THREE.Color(p.mid) },
        uHorizonColor: { value: new THREE.Color(p.horizon) },
        uCloudColor: { value: new THREE.Color(p.cloud) },
        uSunColor: { value: new THREE.Color(p.sun) },
        uBandScale: { value: p.bandScale },
        uCloudDensity: { value: p.cloudDensity },
        uLightning: { value: p.lightning },
        uEyeStrength: { value: p.eyeStrength },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform vec3 uSunDir;
        uniform vec3 uZenithColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uCloudColor;
        uniform vec3 uSunColor;
        uniform float uBandScale;
        uniform float uCloudDensity;
        uniform float uLightning;
        uniform float uEyeStrength;
        varying vec3 vDir;

        float hash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        float noise(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(
              mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x),
              f.y
            ),
            mix(
              mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x),
              f.y
            ),
            f.z
          );
        }

        float fbm(vec3 p) {
          float v = 0.0;
          float a = 0.52;
          for (int i = 0; i < 5; i++) {
            v += a * noise(p);
            p = p * 2.04 + vec3(13.1, 7.7, 5.3);
            a *= 0.48;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
          float elev = max(d.y, 0.0);

          // Silky atmospheric gradient
          vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, elev));
          col = mix(col, uZenithColor, smoothstep(0.22, 0.88, elev));

          // Seamless 3D swirling zonal cloud bands
          float flow = uTime * 0.018;
          vec3 warpP = vec3(d.x * 2.8 + flow, d.y * uBandScale * 0.55, d.z * 2.8 - flow * 0.6);
          float warp = fbm(warpP);
          vec3 bandP = vec3(d.x * 2.2 + warp * 0.65 + flow * 1.4, (d.y + warp * 0.09) * uBandScale, d.z * 2.2 - warp * 0.45);
          float bands = sin(bandP.y * 3.14159 + warp * 3.2) * 0.5 + 0.5;
          float wisps = fbm(vec3(d.x * 5.2 + flow * 1.8, d.y * 7.5, d.z * 5.2 - flow));
          float cloudMask = smoothstep(0.24, 0.82, bands * 0.58 + wisps * 0.48) * uCloudDensity;
          cloudMask *= smoothstep(-0.08, 0.16, d.y);
          col = mix(col, mix(uMidColor, uCloudColor, wisps * 0.85 + 0.15), cloudMask * 0.68);

          // Jupiter Great Red Eye vortex swirling overhead
          if (uEyeStrength > 0.01) {
            vec3 eyeCenter = normalize(vec3(-0.48, 0.42, -0.76));
            vec3 rel = d - eyeCenter;
            float dist = length(vec2(rel.x * 0.72, rel.y * 1.45));
            float angle = atan(rel.y, rel.x) + (1.0 - smoothstep(0.0, 0.28, dist)) * 3.2 + uTime * 0.12;
            float swirl = sin(angle * 3.0 + dist * 28.0) * 0.5 + 0.5;
            float eyeMask = 1.0 - smoothstep(0.06, 0.26, dist);
            vec3 eyeCol = mix(vec3(0.68, 0.22, 0.12), vec3(0.95, 0.58, 0.34), swirl * 0.65 + dist * 1.4);
            col = mix(col, eyeCol, eyeMask * 0.82 * uEyeStrength);
          }

          // Subtle sheet lightning flashes inside deep storms (Neptune / Jupiter)
          if (uLightning > 0.01) {
            float pulse = pow(max(0.0, sin(uTime * 0.9 + noise(vec3(uTime * 0.35, 1.2, 3.4)) * 6.28)), 14.0);
            float patchMask = smoothstep(0.62, 0.85, fbm(d * 3.4 + vec3(uTime * 0.08, 0.0, -uTime * 0.05)));
            col += vec3(0.55, 0.78, 1.0) * pulse * patchMask * uLightning * 0.45 * smoothstep(0.05, 0.4, elev);
          }

          // Soft solar Mie forward scattering halo
          float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSunColor * pow(sunDot, 12.0) * 0.28;
          col += uSunColor * pow(sunDot, 96.0) * 0.42;

          // Rich warm/cool horizon blend matching fog
          float horizonHaze = pow(1.0 - smoothstep(0.0, 0.30, abs(d.y)), 1.6);
          col = mix(col, uHorizonColor, horizonHaze * 0.68);

          // Slightly darken below horizon line
          col *= mix(0.62, 1.0, smoothstep(-0.12, 0.04, d.y));

          // Clamp cleanly to prevent bloom/ACES spikes
          col = clamp(col, vec3(0.0), vec3(1.25));
          gl_FragColor = vec4(col, uOpacity);
        }
      `,
    });

    this.skyShaderMat = mat;
    return new THREE.Mesh(new THREE.SphereGeometry(480, 48, 32), mat);
  }

  private buildLightingAndSky(assets: AssetManager): void {
    const isAirless = !this.world.hasAtmosphere;
    const usesCustomAtmosphereSky = this.world.hasAtmosphere && !this.profile.hdrBackgroundVisible;

    // Key sun light: soft shadows on worlds with air, hard crisp shadows on airless worlds
    const dir = new THREE.DirectionalLight(
      this.world.sunLightColor,
      this.world.sunLightIntensity * (isAirless ? 0.88 : 0.74)
    );
    const elev = this.world.sunElevation;
    dir.position.set(Math.cos(elev) * 165, Math.sin(elev) * 165, -95);
    if (!this.isSoftwareGl) {
      dir.castShadow = true;
      dir.shadow.mapSize.set(2048, 2048);
      dir.shadow.camera.near = 20;
      dir.shadow.camera.far = 430;
      const b = 105;
      dir.shadow.camera.left = -b;
      dir.shadow.camera.right = b;
      dir.shadow.camera.top = b;
      dir.shadow.camera.bottom = -b;
      dir.shadow.bias = -0.0004;
      dir.shadow.normalBias = 0.02;
      dir.shadow.radius = isAirless ? 0.7 : 2.8;
    }
    this.sunLightRef = dir;
    this.baseSunIntensity = dir.intensity;
    this.scene.add(dir);

    const hemi = new THREE.HemisphereLight(
      this.world.hemiSkyColor,
      this.world.hemiGroundColor,
      this.world.hemiIntensity * (isAirless ? 0.2 : 0.56)
    );
    this.hemiLightRef = hemi;
    this.baseHemiIntensity = hemi.intensity;
    this.scene.add(hemi);

    this.buildEntryCloudLayers();

    // Visible Sun disk + soft glow sprite in the sky
    const sunDirNorm = dir.position.clone().normalize();
    const sunPos = sunDirNorm.clone().multiplyScalar(390);
    const sunDisk = new THREE.Mesh(
      new THREE.SphereGeometry(14 * this.world.sunDiskScale, 20, 16),
      new THREE.MeshBasicMaterial({ color: this.world.sunLightColor })
    );
    sunDisk.position.copy(sunPos);
    this.scene.add(sunDisk);

    const sunGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.particleTex,
        color: this.world.sunLightColor,
        transparent: true,
        opacity: this.world.id === 'mercury' ? 0.78 : usesCustomAtmosphereSky ? 0.52 : 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    sunGlow.position.copy(sunPos);
    sunGlow.scale.setScalar(72 * this.world.sunDiskScale);
    this.scene.add(sunGlow);

    // Smooth circular glowing stars (NO square pixel Minecraft blocks!)
    if (isAirless || this.world.id === 'neptune') {
      const count = this.world.id === 'neptune' ? 580 : 1500;
      const pos = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      const starPalette = [
        new THREE.Color(0xffffff),
        new THREE.Color(0xdbeafe),
        new THREE.Color(0xfef3c7),
        new THREE.Color(0xbfdbfe),
      ];
      for (let i = 0; i < count; i++) {
        const r = 425;
        const theta = Math.random() * Math.PI * 2;
        const maxPhi = this.world.id === 'neptune' ? Math.PI * 0.36 : Math.PI * 0.49;
        const phi = Math.random() * maxPhi;
        pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        pos[i * 3 + 1] = r * Math.cos(phi) + 12;
        pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
        const c = starPalette[i % starPalette.length];
        const b = 0.65 + Math.random() * 0.35;
        colors[i * 3] = c.r * b;
        colors[i * 3 + 1] = c.g * b;
        colors[i * 3 + 2] = c.b * b;
      }
      const sGeo = new THREE.BufferGeometry();
      sGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      sGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const sMat = new THREE.PointsMaterial({
        map: this.particleTex,
        size: this.world.id === 'neptune' ? 3.2 : 3.8,
        vertexColors: true,
        transparent: true,
        opacity: this.world.id === 'neptune' ? 0.55 : 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.scene.add(new THREE.Points(sGeo, sMat));
    }

    // Sky companion body (Earth from Moon, Io from Jupiter, Titan from Saturn, Titania from Uranus, Triton from Neptune, Charon from Pluto)
    if (this.world.skyCompanion) {
      const comp = this.world.skyCompanion;
      const cached =
        comp.textureKey === 'earth'
          ? assets.getCachedExternalTexture(SPACE_PLANET_MAPS.earthColor) ??
            assets.getCachedTexture(comp.textureKey)
          : assets.getCachedTexture(comp.textureKey);
      const glowColors: Record<string, number> = {
        earth: 0x60a5fa,
        jupiter: 0xfbbf24,
        venus: 0xf59e0b,
        moon: 0x67e8f9,
        pluto: 0x93c5fd,
      };
      const tintColors: Record<string, number> = {
        Io: 0xffe082,
        Titan: 0xfbbf6b,
        Titania: 0xc2f2fa,
        Triton: 0xc7d9fa,
        Charon: 0xcbd5e1,
      };
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(comp.size, 36, 28),
        new THREE.MeshStandardMaterial({
          map: cached ?? undefined,
          color: cached ? tintColors[comp.name] ?? 0xffffff : glowColors[comp.textureKey] ?? 0x60a5fa,
          emissive: glowColors[comp.textureKey] ?? 0x1e293b,
          emissiveIntensity: comp.name === 'Earth' ? 0.35 : 0.22,
          roughness: 0.85,
        })
      );
      mesh.position.set(...comp.position);
      this.highSkyObjects.push(mesh);
      this.scene.add(mesh);

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.particleTex,
          color: glowColors[comp.textureKey] ?? 0x93c5fd,
          transparent: true,
          opacity: comp.name === 'Earth' ? 0.44 : 0.34,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      halo.position.copy(mesh.position);
      halo.scale.setScalar(comp.size * 3.15);
      this.highSkyObjects.push(halo);
      this.scene.add(halo);
    }

    // Sweeping planetary rings arching across Saturn's (golden) and Uranus's (ice cyan) skies
    if (this.world.hasRingsInSky) {
      const isUranus = this.world.id === 'uranus';
      const ringTex = createRingTexture(
        isUranus ? '#a5f3fc' : '#efe0b4',
        isUranus ? '#4b8b9c' : '#a89268'
      );
      this.disposableTextures.push(ringTex);
      const ringArc = new THREE.Mesh(
        new THREE.RingGeometry(210, isUranus ? 340 : 395, 112, 1),
        new THREE.MeshBasicMaterial({
          map: ringTex,
          transparent: true,
          opacity: isUranus ? 0.48 : 0.78,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      const pos = ringArc.geometry.attributes.position;
      const uv = ringArc.geometry.attributes.uv;
      const span = isUranus ? 130 : 185;
      for (let i = 0; i < pos.count; i++) {
        const d = Math.hypot(pos.getX(i), pos.getY(i));
        uv.setXY(i, (d - 210) / span, 0.5);
      }
      if (isUranus) {
        ringArc.position.set(40, -90, -140);
        ringArc.rotation.x = -Math.PI * 0.16;
        ringArc.rotation.y = 0.25;
        ringArc.rotation.z = -0.58;
      } else {
        ringArc.position.set(0, -140, -110);
        ringArc.rotation.x = -Math.PI * 0.28;
        ringArc.rotation.z = 0.28;
      }
      this.highSkyObjects.push(ringArc);
      this.scene.add(ringArc);
    }

    // Sky Dome selection:
    // - Atmospheric non-HDR worlds (Venus, Jupiter, Saturn, Uranus, Neptune): custom animated GLSL sky shader
    // - Airless worlds (Mercury, Moon, Pluto): smooth spherical NASA Milky Way starfield dome + delicate horizon haze
    // - Earth & Mars: simple fallback dome until Poly Haven HDR sky loads
    if (usesCustomAtmosphereSky) {
      const skyDome = this.createAtmosphericSkyDome(sunDirNorm);
      this.skyDomeMesh = skyDome;
      this.scene.add(skyDome);
    } else if (isAirless) {
      const starMap = assets.getExrSky() ?? assets.getCachedTexture('tycho');
      const starMat = new THREE.MeshBasicMaterial({
        map: starMap ?? undefined,
        color: starMap ? 0xcbd5e1 : 0x02040a,
        side: THREE.BackSide,
        depthWrite: false,
        transparent: true,
        opacity: 0.72,
      });
      const starDome = new THREE.Mesh(new THREE.SphereGeometry(480, 48, 32), starMat);
      this.skyDomeMesh = starDome;
      this.scene.add(starDome);

      // Subtle horizon glow ring on Mercury (warm amber solar glint) & Pluto (indigo nitrogen haze)
      if (this.world.id === 'mercury' || this.world.id === 'pluto') {
        const hazeColor = this.world.id === 'mercury' ? 0xd98a42 : 0x5c85d6;
        const hazeMat = new THREE.ShaderMaterial({
          side: THREE.BackSide,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uColor: { value: new THREE.Color(hazeColor) },
            uStrength: { value: this.world.id === 'mercury' ? 0.34 : 0.42 },
          },
          vertexShader: /* glsl */ `
            varying vec3 vDir;
            void main() {
              vDir = normalize(position);
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: /* glsl */ `
            uniform vec3 uColor;
            uniform float uStrength;
            varying vec3 vDir;
            void main() {
              float band = exp(-pow(abs(vDir.y) * 5.2, 1.6)) * smoothstep(-0.08, 0.04, vDir.y);
              gl_FragColor = vec4(uColor * band * uStrength, band * uStrength);
            }
          `,
        });
        const hazeDome = new THREE.Mesh(new THREE.SphereGeometry(460, 40, 24), hazeMat);
        this.scene.add(hazeDome);
      }
    } else {
      const skyDome = new THREE.Mesh(
        new THREE.SphereGeometry(480, 24, 16),
        new THREE.MeshBasicMaterial({
          color: this.world.skyColor,
          side: THREE.BackSide,
          depthWrite: false,
          transparent: true,
          opacity: 1.0,
        })
      );
      this.skyDomeMesh = skyDome;
      this.scene.add(skyDome);
    }
  }

  private buildRockyTerrain(
    flatGround: PbrTextureSet,
    steepGround: PbrTextureSet,
    waterNorm: THREE.Texture | null
  ): void {
    const size = 580;
    const segs = 192;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, this.groundHeightAt(x, z));
    }
    geo.computeVertexNormals();

    const terrainTintMap: Record<string, number> = {
      venus: 0xdc9866,
      jupiter: 0xf0b57c,
      saturn: 0xf7e3b3,
      uranus: 0x9ae4f2,
      neptune: 0x5c8de0,
      pluto: 0xdce8fa,
    };
    const terrainTint = terrainTintMap[this.world.id] ?? 0xffffff;

    let mat: THREE.MeshStandardMaterial;
    if (flatGround.color) {
      mat = new THREE.MeshStandardMaterial({
        color: terrainTint,
        map: flatGround.color,
        normalMap: flatGround.normal ?? undefined,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: flatGround.roughness ?? undefined,
        roughness: flatGround.roughness ? 1.0 : this.world.terrainRoughness,
        metalness: this.world.terrainMetalness,
        envMapIntensity: 0.44,
      });

      // Blend steep rock PBR set by world-space normal slope via onBeforeCompile
      if (steepGround.color) {
        const repeat = this.profile.groundRepeat;
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.uSteepMap = { value: steepGround.color };
          shader.uniforms.uSteepRough = { value: steepGround.roughness ?? flatGround.roughness };
          shader.uniforms.uHasSteepRough = { value: steepGround.roughness ? 1.0 : 0.0 };
          shader.uniforms.uSteepRepeat = { value: repeat };

          shader.vertexShader = shader.vertexShader
            .replace(
              '#include <common>',
              `#include <common>
              varying vec3 vTerrainWorldNormal;
              varying vec2 vSlopeUv;`
            )
            .replace(
              '#include <beginnormal_vertex>',
              `#include <beginnormal_vertex>
              vec3 rawTerrainN = mat3(modelMatrix) * objectNormal;
              vTerrainWorldNormal = length(rawTerrainN) > 0.0001 ? normalize(rawTerrainN) : vec3(0.0, 1.0, 0.0);
              vSlopeUv = uv;`
            );

          shader.fragmentShader = shader.fragmentShader
            .replace(
              '#include <common>',
              `#include <common>
              uniform sampler2D uSteepMap;
              uniform sampler2D uSteepRough;
              uniform float uHasSteepRough;
              uniform float uSteepRepeat;
              varying vec3 vTerrainWorldNormal;
              varying vec2 vSlopeUv;`
            )
            .replace(
              '#include <map_fragment>',
              `#include <map_fragment>
              float slopeFlat = smoothstep(0.68, 0.92, clamp(vTerrainWorldNormal.y, 0.0, 1.0));
              vec3 steepAlbedo = clamp(texture2D(uSteepMap, vSlopeUv * uSteepRepeat).rgb, vec3(0.0), vec3(4.0));
              diffuseColor.rgb = mix(steepAlbedo, diffuseColor.rgb, slopeFlat);`
            )
            .replace(
              '#include <roughnessmap_fragment>',
              `#include <roughnessmap_fragment>
              if (uHasSteepRough > 0.5) {
                float slopeFlatR = smoothstep(0.68, 0.92, clamp(vTerrainWorldNormal.y, 0.0, 1.0));
                float steepR = clamp(texture2D(uSteepRough, vSlopeUv * uSteepRepeat).g, 0.08, 1.0);
                roughnessFactor = clamp(mix(steepR, roughnessFactor, slopeFlatR), 0.08, 1.0);
              } else {
                roughnessFactor = clamp(roughnessFactor, 0.08, 1.0);
              }`
            );
        };
        mat.customProgramCacheKey = () => `slope-blend-${this.world.id}`;
      }
    } else {
      // Procedural fallback if external ground textures fail to load
      const kind =
        this.world.footstepKind === 'ice'
          ? 'ice'
          : this.world.footstepKind === 'grass'
          ? 'grass'
          : this.world.footstepKind === 'dust'
          ? 'dust'
          : 'rock';
      const detailTex = createTerrainDetailTexture(
        this.world.groundColor,
        this.world.groundSecondaryColor,
        kind,
        this.maxAnisotropy
      );
      this.disposableTextures.push(detailTex);
      mat = new THREE.MeshStandardMaterial({
        map: detailTex,
        roughness: this.world.terrainRoughness,
        metalness: this.world.terrainMetalness,
      });
    }

    const terrain = new THREE.Mesh(geo, mat);
    terrain.receiveShadow = true;
    this.scene.add(terrain);

    // Water lake on Earth with animated normal map
    if (this.world.hasWater) {
      this.waterNormalTex = waterNorm;
      const water = new THREE.Mesh(
        new THREE.CircleGeometry(62, 56),
        new THREE.MeshPhysicalMaterial({
          color: 0x1a689f,
          normalMap: waterNorm ?? undefined,
          normalScale: new THREE.Vector2(0.55, 0.55),
          roughness: 0.14,
          metalness: 0.2,
          transparent: true,
          opacity: 0.88,
          envMapIntensity: 0.8,
        })
      );
      water.rotation.x = -Math.PI / 2;
      water.position.set(118, -1.6, 36);
      water.receiveShadow = true;
      this.scene.add(water);
    }

    // Glowing lava fissures/pools on Venus
    if (this.world.hasLava) {
      const lavaMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f });
      const pools: Array<[number, number, number]> = [
        [-84, 52, 20],
        [92, -62, 24],
        [45, 96, 15],
        [-115, -28, 18],
      ];
      for (const [lx, lz, lr] of pools) {
        const y = this.groundHeightAt(lx, lz);
        const pool = new THREE.Mesh(new THREE.CircleGeometry(lr, 24), lavaMat);
        pool.rotation.x = -Math.PI / 2;
        pool.position.set(lx, y + 0.18, lz);
        this.scene.add(pool);

        const glow = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.particleTex,
            color: 0xff6b21,
            transparent: true,
            opacity: 0.42,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        glow.position.set(lx, y + 2.5, lz);
        glow.scale.setScalar(lr * 2.4);
        this.scene.add(glow);
      }
    }
  }


  private buildLandingPad(): void {
    const accentCss = this.world.accentHex;
    const padTex = createLandingPadTexture(accentCss);
    this.disposableTextures.push(padTex);
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(15.5, 16.5, 0.26, 32),
      new THREE.MeshStandardMaterial({
        map: padTex,
        roughness: 0.62,
        metalness: 0.35,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    pad.position.set(0, 0.04, 0);
    pad.receiveShadow = true;
    this.scene.add(pad);

    // 6 soft edge marker lights
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 8, 8),
        new THREE.MeshBasicMaterial({ color: this.world.buildingAccentColor })
      );
      bulb.position.set(Math.cos(a) * 15.2, 0.38, Math.sin(a) * 15.2);
      this.scene.add(bulb);
    }
  }

  private resolveObstacleCollisions(pos: THREE.Vector3, entityRadius: number): void {
    for (const obs of this.nasaObstacles) {
      const dx = pos.x - obs.x;
      const dz = pos.z - obs.z;
      const dist = Math.hypot(dx, dz);
      const minDist = obs.radius + entityRadius;
      if (dist < minDist) {
        if (dist > 0.001) {
          const push = minDist / dist;
          pos.x = obs.x + dx * push;
          pos.z = obs.z + dz * push;
        } else {
          pos.z = obs.z + minDist;
        }
      }
    }
  }

  private isClearOfStructures(x: number, z: number, minPadDist: number, minBuildingDist: number): boolean {
    if (Math.hypot(x, z) < minPadDist) return false;
    if (this.world.hasWater && Math.hypot(x - 118, z - 36) < 64) return false;
    for (const obs of this.nasaObstacles) {
      if (Math.hypot(x - obs.x, z - obs.z) < Math.max(minBuildingDist, obs.radius + 3.5)) return false;
    }
    return true;
  }

  private makeScatterTransforms(
    spec: WorldModelSpec,
    mode: 'rocks' | 'plants' | 'props'
  ): ScatterTransform[] {
    const transforms: ScatterTransform[] = [];
    if (mode === 'props') {
      let placed = 0;
      for (let attempt = 0; attempt < spec.count * 12 && placed < spec.count; attempt++) {
        const obs = this.nasaObstacles[attempt % Math.max(1, this.nasaObstacles.length)];
        if (!obs) break;
        const sideAng = obs.rotationY + (Math.random() - 0.5) * Math.PI * 1.4;
        const dist = obs.radius + 4.5 + Math.random() * 8.5;
        const x = obs.x + Math.sin(sideAng) * dist;
        const z = obs.z + Math.cos(sideAng) * dist;
        if (Math.hypot(x, z) < 22) continue;
        if (this.nasaObstacles.some((ob) => Math.hypot(x - ob.x, z - ob.z) < ob.radius + 2.5)) continue;
        transforms.push({
          position: new THREE.Vector3(x, this.groundHeightAt(x, z), z),
          rotationY: obs.rotationY + (Math.random() - 0.5) * 1.1,
          scale: spec.minScale + Math.random() * (spec.maxScale - spec.minScale),
        });
        placed++;
      }
      return transforms;
    }

    const minR = mode === 'rocks' ? 50 : 48;
    const maxR = mode === 'rocks' ? 225 : 185;
    let placed = 0;
    for (let attempt = 0; attempt < spec.count * 8 && placed < spec.count; attempt++) {
      const a = Math.random() * Math.PI * 2;
      const d = minR + Math.random() * (maxR - minR);
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      if (!this.isClearOfStructures(x, z, 46, 13)) continue;
      transforms.push({
        position: new THREE.Vector3(x, this.groundHeightAt(x, z), z),
        rotationY: Math.random() * Math.PI * 2,
        scale: spec.minScale + Math.random() * (spec.maxScale - spec.minScale),
      });
      placed++;
    }
    return transforms;
  }

  private async buildPolyHavenScenery(assets: AssetManager): Promise<void> {
    const rockPromises = this.profile.rocks.map(async (spec) => {
      const model = await assets.loadPolyHavenModel(spec.url, 18000);
      if (!model) return false;
      const transforms = this.makeScatterTransforms(spec, 'rocks');
      const group = buildInstancedGroupsFromModel(model, transforms, {
        castShadow: !this.isSoftwareGl && !spec.highPoly,
        receiveShadow: true,
        tintHex: spec.tintHex,
        ySink: 0.12,
      });
      this.scene.add(group);
      return true;
    });

    const plantPromises = this.profile.plants.map(async (spec) => {
      const model = await assets.loadPolyHavenModel(spec.url, 18000);
      if (!model) return false;
      const transforms = this.makeScatterTransforms(spec, 'plants');
      const group = buildInstancedGroupsFromModel(model, transforms, {
        castShadow: !this.isSoftwareGl && !spec.highPoly,
        receiveShadow: true,
        tintHex: spec.tintHex,
        ySink: 0.04,
      });
      this.scene.add(group);
      return true;
    });

    const propPromises = this.profile.props.map(async (spec) => {
      const model = await assets.loadPolyHavenModel(spec.url, 18000);
      if (!model) return false;
      const transforms = this.makeScatterTransforms(spec, 'props');
      const group = buildInstancedGroupsFromModel(model, transforms, {
        castShadow: !this.isSoftwareGl,
        receiveShadow: true,
        tintHex: spec.tintHex,
        ySink: 0.02,
      });
      this.scene.add(group);
      return true;
    });

    const [rockResults, plantResults] = await Promise.all([
      Promise.all(rockPromises),
      Promise.all(plantPromises),
      Promise.all(propPromises),
    ]);

    // Fallback rock scatter if external rock models all failed
    if (this.profile.rocks.length > 0 && !rockResults.some(Boolean)) {
      this.spawnFallbackRocks();
    }

    // Fallback pine trees on Earth if external plant models all failed
    if (this.world.hasTrees && !plantResults.some(Boolean)) {
      for (let i = 0; i < 36; i++) {
        const a = Math.random() * Math.PI * 2;
        const dist = 58 + Math.random() * 115;
        const x = Math.cos(a) * dist;
        const z = Math.sin(a) * dist;
        if (Math.hypot(x - 118, z - 36) < 62) continue;
        const y = this.groundHeightAt(x, z);
        const tree = createEarthTree();
        tree.scale.setScalar(0.85 + Math.random() * 0.55);
        tree.position.set(x, y, z);
        tree.rotation.y = Math.random() * Math.PI * 2;
        this.scene.add(tree);
      }
    }

    // Translucent crystalline ice spires on Pluto & Uranus for dramatic alien skylines
    if (this.world.id === 'pluto' || this.world.id === 'uranus') {
      const isUranus = this.world.id === 'uranus';
      const spireMat = new THREE.MeshStandardMaterial({
        color: isUranus ? 0x67e8f9 : 0xc2d9f5,
        emissive: isUranus ? 0x0e7490 : 0x1e3a8a,
        emissiveIntensity: isUranus ? 0.28 : 0.14,
        roughness: 0.22,
        metalness: 0.25,
        transparent: true,
        opacity: isUranus ? 0.84 : 0.92,
      });
      for (let i = 0; i < 24; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = 68 + Math.random() * 135;
        const x = Math.cos(a) * d;
        const z = Math.sin(a) * d;
        const y = this.groundHeightAt(x, z);
        const h = 5 + Math.random() * 14;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(1.4 + Math.random() * 2.1, h, 5), spireMat);
        spire.position.set(x, y + h * 0.42, z);
        spire.rotation.z = (Math.random() - 0.5) * 0.26;
        this.scene.add(spire);
      }
    }

    // Volcanic basalt pillars framing Venus's lava fields
    if (this.world.id === 'venus') {
      const pillarMat = new THREE.MeshStandardMaterial({
        color: 0x3b261b,
        emissive: 0x5c1f08,
        emissiveIntensity: 0.18,
        roughness: 0.82,
        metalness: 0.15,
      });
      for (let i = 0; i < 18; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = 72 + Math.random() * 125;
        const x = Math.cos(a) * d;
        const z = Math.sin(a) * d;
        const y = this.groundHeightAt(x, z);
        const h = 6 + Math.random() * 14;
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.2, h, 6), pillarMat);
        pillar.position.set(x, y + h * 0.4, z);
        pillar.rotation.z = (Math.random() - 0.5) * 0.18;
        this.scene.add(pillar);
      }
    }

    // Glowing aerostat relay towers around the perimeter of Jupiter, Saturn, Uranus, and Neptune
    if (this.world.isGasGiant) {
      const towerMat = new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.45,
        metalness: 0.72,
      });
      const glowMat = new THREE.MeshBasicMaterial({
        color: this.world.buildingAccentColor,
      });
      const towerCount = 8;
      for (let i = 0; i < towerCount; i++) {
        const a = (i / towerCount) * Math.PI * 2 + 0.25;
        const d = 108 + (i % 2) * 44;
        const x = Math.cos(a) * d;
        const z = Math.sin(a) * d;
        const y = this.groundHeightAt(x, z);
        const h = 20 + (i % 3) * 8;

        const base = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 3.2, 3.2, 8), towerMat);
        base.position.set(x, y + 1.2, z);
        this.scene.add(base);

        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.95, h, 8), towerMat);
        shaft.position.set(x, y + h * 0.5, z);
        this.scene.add(shaft);

        const ring = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.26, 8, 24), glowMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(x, y + h * 0.85, z);
        this.scene.add(ring);
        this.beaconMeshes.push(ring);

        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.95, 12, 10), glowMat);
        beacon.position.set(x, y + h + 0.6, z);
        this.scene.add(beacon);

        const halo = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.particleTex,
            color: this.world.buildingAccentColor,
            transparent: true,
            opacity: 0.45,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        halo.position.set(x, y + h + 0.6, z);
        halo.scale.setScalar(9.5);
        this.scene.add(halo);
      }
    }
  }

  private spawnFallbackRocks(): void {
    const rockCount = 90;
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: this.world.rockColor,
      roughness: this.world.id === 'pluto' ? 0.5 : 0.9,
      metalness: this.world.id === 'pluto' ? 0.2 : 0.05,
    });
    const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rockMesh.castShadow = !this.isSoftwareGl;
    rockMesh.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let placed = 0;
    for (let i = 0; i < 240 && placed < rockCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 54 + Math.random() * 170;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const y = this.groundHeightAt(x, z);
      const s = 0.8 + Math.random() * 3.5;
      dummy.position.set(x, y + s * 0.3, z);
      dummy.rotation.set(Math.random() * 2, Math.random() * 6, Math.random() * 2);
      dummy.scale.set(s * (0.8 + Math.random() * 0.5), s * (0.55 + Math.random() * 0.55), s);
      dummy.updateMatrix();
      rockMesh.setMatrixAt(placed, dummy.matrix);
      color.setHex(this.world.rockColor).multiplyScalar(0.82 + Math.random() * 0.32);
      rockMesh.setColorAt(placed, color);
      placed++;
    }
    rockMesh.count = placed;
    rockMesh.instanceMatrix.needsUpdate = true;
    if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
    rockMesh.computeBoundingSphere();
    this.scene.add(rockMesh);
  }

  private buildWeatherParticles(): void {
    if (this.world.weather === 'none') return;

    const count = this.world.weather === 'storm' ? 420 : this.world.weather === 'clouds' ? 90 : 260;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 180;
      positions[i * 3 + 1] = this.world.weather === 'clouds' ? 45 + Math.random() * 40 : Math.random() * 34;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 180;
    }
    this.weatherPositions = positions;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const colorMap: Record<string, number> = {
      dust: 0xd98e62,
      ash: 0xffa65e,
      snow: 0xe0f2fe,
      storm: this.world.id === 'neptune' ? 0x93c5fd : 0xfcd34d,
      haze: this.world.horizonColor,
      clouds: 0xffffff,
      rain: 0x93c5fd,
    };

    const mat = new THREE.PointsMaterial({
      map: this.particleTex,
      color: colorMap[this.world.weather] ?? 0xffffff,
      size: this.world.weather === 'clouds' ? 32 : this.world.weather === 'snow' ? 1.1 : 2.2,
      transparent: true,
      opacity: this.world.weather === 'clouds' ? 0.35 : 0.48,
      depthWrite: false,
    });

    this.weatherPoints = new THREE.Points(geo, mat);
    this.weatherPoints.frustumCulled = false;
    this.scene.add(this.weatherPoints);
  }

  private normalizeAnimatedActor(
    raw: THREE.Group,
    targetHeight: number,
    options?: {
      rotationY?: number;
      tintHex?: number;
      emissiveHex?: number;
      centerVertically?: boolean;
    }
  ): THREE.Group {
    const wrapper = new THREE.Group();
    if (options?.rotationY) raw.rotation.y = options.rotationY;
    raw.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(raw);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const dim = Math.max(size.y, 0.001);
    const scale = targetHeight / dim;

    raw.scale.setScalar(scale);
    raw.position.x = -center.x * scale;
    raw.position.z = -center.z * scale;
    raw.position.y = options?.centerVertically ? -center.y * scale : -box.min.y * scale;

    const tint = options?.tintHex !== undefined ? new THREE.Color(options.tintHex) : null;
    const emissive = options?.emissiveHex !== undefined ? new THREE.Color(options.emissiveHex) : null;

    raw.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = !this.isSoftwareGl;
        mesh.receiveShadow = true;
        if (mesh.material && (tint || emissive)) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          const cloned = mats.map((m) => {
            const cm = m.clone() as THREE.MeshStandardMaterial;
            if (tint && cm.color) cm.color.multiply(tint);
            if (emissive && 'emissive' in cm && cm.emissive) {
              cm.emissive.copy(emissive);
              cm.emissiveIntensity = 0.25;
            }
            return cm;
          });
          mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0];
        }
      }
    });

    wrapper.add(raw);
    return wrapper;
  }

  private playPreferredAnimation(
    root: THREE.Object3D,
    animations: THREE.AnimationClip[],
    preferredNames: string[]
  ): void {
    if (!animations || animations.length === 0) return;
    let clip: THREE.AnimationClip | undefined;
    for (const name of preferredNames) {
      clip = animations.find((a) => a.name.toLowerCase().includes(name.toLowerCase()));
      if (clip) break;
    }
    clip = clip ?? animations[0];
    const mixer = new THREE.AnimationMixer(root);
    const action = mixer.clipAction(clip);
    action.play();
    mixer.update(Math.random() * clip.duration);
    this.mixers.push(mixer);
  }

  private async spawnAnimatedLife(assets: AssetManager): Promise<void> {
    const tasks: Promise<void>[] = [];
    let anyNpcSpawned = false;

    // 1. Earth animated wildlife: Horse & Fox on ground; Flamingo, Parrot, Stork flying
    if (this.profile.hasEarthWildlife) {
      const groundSpecs = [
        { url: ANIMATED_MODELS.horse, count: 3, height: 2.0, speed: 4.8, anims: ['horse', 'gallop', 'run'] },
        { url: ANIMATED_MODELS.fox, count: 3, height: 0.95, speed: 3.1, anims: ['walk', 'run', 'survey'] },
      ];
      for (const spec of groundSpecs) {
        tasks.push(
          (async () => {
            let loadedAny = false;
            for (let i = 0; i < spec.count; i++) {
              const res = await assets.loadAnimatedModel(spec.url, 18000);
              if (!res) continue;
              loadedAny = true;
              const actor = this.normalizeAnimatedActor(res.scene, spec.height);
              const a = Math.random() * Math.PI * 2;
              const d = 52 + Math.random() * 58;
              const x = Math.cos(a) * d;
              const z = Math.sin(a) * d;
              const home = new THREE.Vector3(x, this.groundHeightAt(x, z), z);
              actor.position.copy(home);
              this.scene.add(actor);
              this.playPreferredAnimation(res.scene, res.animations, spec.anims);
              this.animatedActors.push({
                group: actor,
                home: home.clone(),
                target: home.clone(),
                speed: spec.speed * (0.85 + Math.random() * 0.3),
                waitTimer: Math.random() * 2,
                isFlying: false,
                flightHeight: 0,
                orbitRadius: 0,
                orbitAngle: 0,
                orbitSpeed: 0,
                phase: Math.random() * Math.PI * 2,
              });
            }
            if (!loadedAny) {
              const c = createCreature('earth_deer', new THREE.Vector3(62, this.groundHeightAt(62, 18), 18));
              this.creatures.push(c);
              this.scene.add(c.group);
            }
          })()
        );
      }

      const birdSpecs = [
        { url: ANIMATED_MODELS.flamingo, count: 4, height: 1.5, minH: 15, maxH: 24, speed: 0.28 },
        { url: ANIMATED_MODELS.parrot, count: 4, height: 1.0, minH: 18, maxH: 28, speed: 0.36 },
        { url: ANIMATED_MODELS.stork, count: 3, height: 1.6, minH: 22, maxH: 34, speed: 0.24 },
      ];
      for (const spec of birdSpecs) {
        tasks.push(
          (async () => {
            for (let i = 0; i < spec.count; i++) {
              const res = await assets.loadAnimatedModel(spec.url, 18000);
              if (!res) continue;
              const actor = this.normalizeAnimatedActor(res.scene, spec.height, {
                centerVertically: true,
              });
              const orbitRadius = 38 + Math.random() * 58;
              const orbitAngle = Math.random() * Math.PI * 2;
              const flightHeight = spec.minH + Math.random() * (spec.maxH - spec.minH);
              actor.position.set(
                Math.cos(orbitAngle) * orbitRadius,
                flightHeight,
                Math.sin(orbitAngle) * orbitRadius
              );
              this.scene.add(actor);
              this.playPreferredAnimation(res.scene, res.animations, ['fly', 'take']);
              this.animatedActors.push({
                group: actor,
                home: actor.position.clone(),
                target: actor.position.clone(),
                speed: 0,
                waitTimer: 0,
                isFlying: true,
                flightHeight,
                orbitRadius,
                orbitAngle,
                orbitSpeed: spec.speed * (0.85 + Math.random() * 0.3),
                phase: Math.random() * Math.PI * 2,
              });
            }
          })()
        );
      }
    }

    // 1b. Soaring alien sky-creatures gliding high above Jupiter, Saturn, Uranus, and Neptune
    if (this.world.isGasGiant) {
      const skyTintMap: Record<string, { tint: number; emissive: number; url: string; h: number }> = {
        jupiter: { tint: 0xffc078, emissive: 0x92400e, url: ANIMATED_MODELS.stork, h: 3.4 },
        saturn: { tint: 0xfef08a, emissive: 0x854d0e, url: ANIMATED_MODELS.flamingo, h: 3.0 },
        uranus: { tint: 0x67e8f9, emissive: 0x0e7490, url: ANIMATED_MODELS.parrot, h: 2.8 },
        neptune: { tint: 0x60a5fa, emissive: 0x1e40af, url: ANIMATED_MODELS.stork, h: 3.6 },
      };
      const skySpec = skyTintMap[this.world.id] ?? skyTintMap.jupiter;
      tasks.push(
        (async () => {
          for (let i = 0; i < 6; i++) {
            const res = await assets.loadAnimatedModel(skySpec.url, 18000);
            if (!res) continue;
            const actor = this.normalizeAnimatedActor(res.scene, skySpec.h, {
              centerVertically: true,
              tintHex: skySpec.tint,
              emissiveHex: skySpec.emissive,
            });
            const orbitRadius = 46 + Math.random() * 88;
            const orbitAngle = Math.random() * Math.PI * 2;
            const flightHeight = 20 + Math.random() * 28;
            actor.position.set(
              Math.cos(orbitAngle) * orbitRadius,
              flightHeight,
              Math.sin(orbitAngle) * orbitRadius
            );
            this.scene.add(actor);
            this.playPreferredAnimation(res.scene, res.animations, ['fly', 'take']);
            this.animatedActors.push({
              group: actor,
              home: actor.position.clone(),
              target: actor.position.clone(),
              speed: 0,
              waitTimer: 0,
              isFlying: true,
              flightHeight,
              orbitRadius,
              orbitAngle,
              orbitSpeed: (0.16 + Math.random() * 0.14) * (i % 2 === 0 ? 1 : -1),
              phase: Math.random() * Math.PI * 2,
            });
          }
        })()
      );
    }

    // 2. Animated inhabitants & aliens near buildings (Soldier, RobotExpressive, Xbot)
    let slotIdx = 0;
    for (const inh of this.profile.inhabitants) {
      const url =
        inh.kind === 'soldier'
          ? ANIMATED_MODELS.soldier
          : inh.kind === 'robot'
          ? ANIMATED_MODELS.robot
          : ANIMATED_MODELS.xbot;
      const preferredAnims =
        inh.kind === 'robot'
          ? ['Walking', 'Wave', 'Idle']
          : inh.kind === 'soldier'
          ? ['Walk', 'Idle']
          : ['walk', 'idle'];

      tasks.push(
        (async () => {
          for (let i = 0; i < inh.count; i++) {
            const res = await assets.loadAnimatedModel(url, 18000);
            if (!res) continue;
            anyNpcSpawned = true;
            const mySlot = slotIdx++;
            const obs = this.nasaObstacles[mySlot % Math.max(1, this.nasaObstacles.length)];
            const angle = obs ? obs.rotationY : mySlot * 1.2;
            const standOff = obs ? obs.radius + 3.8 : 10;
            const fx = (obs ? obs.x : 0) + Math.sin(angle) * standOff + ((mySlot % 3) - 1) * 3.6;
            const fz = (obs ? obs.z : -24) + Math.cos(angle) * standOff + (i % 2 === 0 ? 1.5 : -1.5);
            const fy = this.groundHeightAt(fx, fz);

            const actor = this.normalizeAnimatedActor(res.scene, 2.0 * inh.scale, {
              rotationY: inh.kind === 'soldier' ? Math.PI : 0,
              tintHex: inh.tintHex,
              emissiveHex: inh.emissiveHex,
            });
            const home = new THREE.Vector3(fx, fy, fz);
            actor.position.copy(home);
            this.scene.add(actor);
            this.playPreferredAnimation(res.scene, res.animations, preferredAnims);
            this.animatedActors.push({
              group: actor,
              home: home.clone(),
              target: home.clone(),
              speed: 1.5 + Math.random() * 0.8,
              waitTimer: Math.random() * 3,
              isFlying: false,
              flightHeight: 0,
              orbitRadius: 0,
              orbitAngle: 0,
              orbitSpeed: 0,
              phase: Math.random() * Math.PI * 2,
            });
          }
        })()
      );
    }

    await Promise.all(tasks);

    // Fallback primitive NPCs only if every animated model failed to load
    if (!anyNpcSpawned) {
      this.nasaObstacles.slice(0, 3).forEach((obs) => {
        const angle = obs.rotationY;
        const fx = obs.x + Math.sin(angle) * (obs.radius + 3.5);
        const fz = obs.z + Math.cos(angle) * (obs.radius + 3.5);
        const fy = this.groundHeightAt(fx, fz);
        const npc = createNpc(this.world.npcKind, new THREE.Vector3(fx, fy, fz));
        this.npcs.push(npc);
        this.scene.add(npc.group);
      });
    }
  }

  public startStarTour(): void {
    const res = this.games.startStarTour(
      this.scene,
      this.world,
      this.nasaObstacles,
      (x, z) => this.groundHeightAt(x, z),
      this.maxPlayRadius,
      this.inVehicle ? this.vehiclePos : this.playerPos,
      this.inVehicle ? this.vehicleYaw : this.playerYaw,
      this.inVehicle,
      this.vehicleSpeed
    );
    this.inShip = false;
    this.inVehicle = true;
    this.syncCharacterVisibility();
    this.vehiclePos.copy(res.spawnPos);
    this.vehicleYaw = res.spawnYaw;
    this.vehicleSpeed = 0;
    this.vehicleGroup.position.copy(this.vehiclePos);
    this.vehicleGroup.rotation.y = this.vehicleYaw;
    this.playerPos.copy(this.vehiclePos);
    this.playerYaw = this.vehicleYaw;
    this.camYawOffset = 0;
    this.camPitchOffset = 0;
  }

  public startRace(): void {
    const res = this.games.startRace(
      this.scene,
      this.world,
      this.nasaObstacles,
      (x, z) => this.groundHeightAt(x, z),
      this.maxPlayRadius,
      this.vehicleModel,
      this.inVehicle ? this.vehiclePos : this.playerPos,
      this.inVehicle ? this.vehicleYaw : this.playerYaw,
      this.inVehicle,
      this.vehicleSpeed
    );
    this.inShip = false;
    this.inVehicle = true;
    this.syncCharacterVisibility();
    this.vehiclePos.copy(res.spawnPos);
    this.vehicleYaw = res.spawnYaw;
    this.vehicleSpeed = 0;
    this.vehicleGroup.position.copy(this.vehiclePos);
    this.vehicleGroup.rotation.y = this.vehicleYaw;
    this.playerPos.copy(this.vehiclePos);
    this.playerYaw = this.vehicleYaw;
    this.camYawOffset = 0;
    this.camPitchOffset = 0;
  }

  public exitSurfaceGame(): void {
    const prev = this.games.stop(this.scene);
    this.camYawOffset = 0;
    this.camPitchOffset = 0;
    if (prev) {
      this.inVehicle = prev.inVehicle;
      this.vehicleSpeed = 0;
      if (prev.inVehicle) {
        this.vehiclePos.copy(prev.pos);
        this.vehicleYaw = prev.yaw;
        this.vehicleGroup.position.copy(prev.pos);
        this.vehicleGroup.rotation.y = prev.yaw;
        this.playerPos.copy(prev.pos);
        this.playerYaw = prev.yaw;
      } else {
        this.playerPos.copy(prev.pos);
        this.playerYaw = prev.yaw;
        const active = this.sisters.get(this.activeCharacter);
        if (active) {
          active.pos.copy(prev.pos);
          active.yaw = prev.yaw;
          active.group.position.copy(prev.pos);
          active.group.rotation.y = prev.yaw;
        }
      }
      this.syncCharacterVisibility();
    }
  }

  public toggleVehicle(): boolean {
    if (this.games.isActive()) return this.inVehicle;
    if (this.inVehicle) {
      this.inVehicle = false;
      const sideX = this.vehiclePos.x + Math.cos(this.vehicleYaw) * 3.8;
      const sideZ = this.vehiclePos.z - Math.sin(this.vehicleYaw) * 3.8;
      this.playerPos.set(sideX, this.groundHeightAt(sideX, sideZ), sideZ);
      const active = this.sisters.get(this.activeCharacter);
      if (active) {
        active.pos.copy(this.playerPos);
        active.yaw = this.playerYaw;
        active.group.position.copy(this.playerPos);
        active.group.rotation.y = this.playerYaw;
      }
      this.syncCharacterVisibility();
      this.vehicleSpeed = 0;
      return false;
    } else if (this.playerPos.distanceTo(this.vehiclePos) < 7.8) {
      this.inVehicle = true;
      this.syncCharacterVisibility();
      return true;
    }
    return this.inVehicle;
  }

  public jump(): void {
    if (!this.inVehicle && this.grounded) {
      this.playerVelY = this.world.jumpVelocity;
      this.grounded = false;
    }
  }

  public update(
    dt: number,
    elapsed: number,
    keys: Record<string, boolean>,
    camera: THREE.PerspectiveCamera,
    freezeControls = false,
    gameCallbacks?: SurfaceGameCallbacks
  ): SurfaceUpdateResult {
    const useWasd = this.games.isActive();
    const holdStart = this.games.isHoldingStart();
    const leftKey = keys['ArrowLeft'] || (useWasd && keys['KeyA']);
    const rightKey = keys['ArrowRight'] || (useWasd && keys['KeyD']);
    const upKey = keys['ArrowUp'] || (useWasd && keys['KeyW']);
    const downKey = keys['ArrowDown'] || (useWasd && keys['KeyS']);
    const turn = freezeControls || holdStart ? 0 : (leftKey ? 1 : 0) - (rightKey ? 1 : 0);
    const move = freezeControls || holdStart ? 0 : (upKey ? 1 : 0) - (downKey ? 1 : 0);
    const running = !!(keys['ShiftLeft'] || keys['ShiftRight']);

    let moving = false;
    let vehicleSpeedRatio = 0;

    if (this.inShip) {
      // Boarded inside the Saturn V awaiting launch or exit
      moving = false;
    } else if (this.inVehicle) {
      const baseAccel = this.games.activeMode === 'race' ? 28 : this.isHoverVehicle ? 26 : 19;
      const baseMaxSpd = this.games.activeMode === 'race' ? 28 : this.isHoverVehicle ? 28 : 19;
      const boostActive = running && !holdStart;
      const accel = boostActive ? baseAccel * 1.48 : baseAccel;
      const maxSpd = boostActive ? baseMaxSpd * 1.55 : baseMaxSpd;
      if (holdStart) {
        this.vehicleSpeed = 0;
      } else if (move !== 0) {
        this.vehicleSpeed = THREE.MathUtils.clamp(
          this.vehicleSpeed + move * accel * dt,
          -maxSpd * 0.55,
          maxSpd
        );
      } else {
        this.vehicleSpeed = THREE.MathUtils.damp(this.vehicleSpeed, 0, 3.6, dt);
      }
      if (Math.abs(turn) > 0.01 && (Math.abs(this.vehicleSpeed) > 0.4 || this.isHoverVehicle)) {
        const steerSign = this.vehicleSpeed >= -0.2 ? 1 : -1;
        this.vehicleYaw += turn * 1.9 * steerSign * dt;
      }

      this.vehiclePos.x += Math.sin(this.vehicleYaw) * this.vehicleSpeed * dt;
      this.vehiclePos.z += Math.cos(this.vehicleYaw) * this.vehicleSpeed * dt;

      const d = Math.hypot(this.vehiclePos.x, this.vehiclePos.z);
      if (d > this.maxPlayRadius - 5) {
        const s = (this.maxPlayRadius - 5) / d;
        this.vehiclePos.x *= s;
        this.vehiclePos.z *= s;
        this.vehicleSpeed *= 0.4;
      }

      this.resolveObstacleCollisions(this.vehiclePos, 3.0);

      const groundY = this.groundHeightAt(this.vehiclePos.x, this.vehiclePos.z);
      const hoverBob = this.isHoverVehicle ? 0.5 + Math.sin(elapsed * 3.8) * 0.18 : 0;
      this.vehiclePos.y = groundY + hoverBob;
      this.vehicleGroup.position.copy(this.vehiclePos);
      this.vehicleGroup.rotation.y = this.vehicleYaw;
      if (this.isHoverVehicle && this.vehicleModel) {
        this.vehicleModel.rotation.z = THREE.MathUtils.damp(
          this.vehicleModel.rotation.z,
          turn * 0.16,
          6,
          dt
        );
      }

      this.playerPos.copy(this.vehiclePos);
      this.playerYaw = this.vehicleYaw;
      moving = Math.abs(this.vehicleSpeed) > 0.6;
      vehicleSpeedRatio = Math.min(1, Math.abs(this.vehicleSpeed) / maxSpd);
    } else {
      if (turn !== 0) {
        this.playerYaw += turn * 2.55 * dt;
      }
      const speed = running ? 13.5 : 7.4;
      if (move !== 0) {
        this.playerPos.x += Math.sin(this.playerYaw) * move * speed * dt;
        this.playerPos.z += Math.cos(this.playerYaw) * move * speed * dt;
        moving = true;
      }

      const dist = Math.hypot(this.playerPos.x, this.playerPos.z);
      if (dist > this.maxPlayRadius) {
        const s = this.maxPlayRadius / dist;
        this.playerPos.x *= s;
        this.playerPos.z *= s;
      }

      this.resolveObstacleCollisions(this.playerPos, 0.85);

      const floorY = this.groundHeightAt(this.playerPos.x, this.playerPos.z);
      this.playerVelY -= Math.max(2.2, this.world.gravity * 1.9) * dt;
      this.playerPos.y += this.playerVelY * dt;
      if (this.playerPos.y <= floorY) {
        this.playerPos.y = floorY;
        this.playerVelY = 0;
        this.grounded = true;
      }

      const active = this.sisters.get(this.activeCharacter);
      if (active) {
        active.pos.copy(this.playerPos);
        active.yaw = this.playerYaw;
        active.grounded = this.grounded;
        active.group.position.copy(this.playerPos);
        active.group.rotation.y = this.playerYaw;

        if (active.mixer) {
          const speedScale = active.id === 'elora' ? 0.85 : 1.0;
          const targetSpeed = moving ? (running ? 13.5 * speedScale : 7.4 * speedScale) : 0;
          active.moveSpeed = THREE.MathUtils.damp(active.moveSpeed, targetSpeed, 6.0, dt);

          if (moving) {
            active.idleTimer = 0;
            if (running) {
              active.runBlend = Math.min(1.5, active.runBlend + dt);
              if (active.runBlend >= 0.75 && active.actions.fastRun) {
                this.setSisterAnimation(
                  active,
                  'fastRun',
                  move < 0 ? -0.95 : THREE.MathUtils.clamp(active.moveSpeed / (12.6 * speedScale), 0.92, 1.15),
                  0.22
                );
              } else {
                this.setSisterAnimation(
                  active,
                  'run',
                  move < 0 ? -0.95 : THREE.MathUtils.clamp(active.moveSpeed / (10.2 * speedScale), 0.9, 1.18),
                  0.2
                );
              }
            } else {
              active.runBlend = 0;
              this.setSisterAnimation(
                active,
                'walk',
                move < 0 ? -0.95 : THREE.MathUtils.clamp(active.moveSpeed / (6.8 * speedScale), 0.85, 1.18),
                0.2
              );
            }
          } else {
            active.runBlend = 0;
            if (turn !== 0 || !this.grounded) {
              active.idleTimer = 0;
              this.setSisterAnimation(active, 'idle', 1.0, 0.22);
            } else {
              active.idleTimer += dt;
              if (active.idleTimer >= 8.0 && active.danceActions.length > 0) {
                if (!active.isDancing) {
                  this.startNextDance(active);
                }
              } else {
                this.setSisterAnimation(active, 'idle', 1.0, 0.22);
              }
            }
          }
          active.mixer.update(dt);
        }
      }
    }

    // Friendly landing-pad AI for the non-active sister (always hangs out near the spaceship!)
    if (this.charactersVisibleDuringSeq) {
      for (const [id, sister] of this.sisters) {
        if (id !== this.activeCharacter) {
          this.updateSisterAi(sister, dt, elapsed);
        }
      }
    }

    // Animate custom atmospheric sky shader dome (clouds, Great Red Eye swirl, distant storm lightning)
    if (this.skyShaderMat) {
      this.skyShaderMat.uniforms.uTime.value = elapsed;
    }

    // Gently pulse / spin gas giant perimeter beacon rings
    for (let i = 0; i < this.beaconMeshes.length; i++) {
      const ring = this.beaconMeshes[i];
      ring.rotation.z += 0.55 * dt;
      const s = 0.94 + Math.sin(elapsed * 2.0 + i * 0.9) * 0.08;
      ring.scale.setScalar(s);
    }

    // Animate water normal map ripples on Earth
    if (this.waterNormalTex) {
      this.waterNormalTex.offset.x += 0.028 * dt;
      this.waterNormalTex.offset.y += 0.017 * dt;
    }

    // Animate cloud decks if present
    if (this.cloudDeckMeshes.length > 0) {
      this.cloudDeckMeshes.forEach((m, i) => {
        const mat = m.material as THREE.MeshBasicMaterial;
        if (mat.map) {
          mat.map.offset.x += (0.015 + i * 0.008) * dt * (this.world.windLevel + 0.3);
        }
      });
    }

    // Rotate holographic orbs inside buildings
    for (const b of this.buildings) {
      const orb = b.group.getObjectByName('holo_orb');
      if (orb) {
        orb.rotation.y += 0.9 * dt;
        orb.rotation.x += 0.4 * dt;
      }
    }

    // Advance all skeletal/morph AnimationMixers
    for (const mixer of this.mixers) {
      mixer.update(dt);
    }
    this.extraProps.update(dt, elapsed);

    if (this.games.isActive() && gameCallbacks) {
      const raceMaxSpd = this.games.activeMode === 'race' ? 28 : this.isHoverVehicle ? 28 : 19;
      this.games.update(
        dt,
        elapsed,
        this.playerPos,
        raceMaxSpd,
        this.isHoverVehicle,
        (x, z) => this.groundHeightAt(x, z),
        gameCallbacks,
        this.playerYaw
      );
    }

    // Move animated GLB wildlife & inhabitants
    for (const a of this.animatedActors) {
      if (a.isFlying) {
        a.orbitAngle += a.orbitSpeed * dt;
        const x = Math.cos(a.orbitAngle) * a.orbitRadius;
        const z = Math.sin(a.orbitAngle) * a.orbitRadius;
        const y = a.flightHeight + Math.sin(elapsed * 1.4 + a.phase) * 2.1;
        const nx = -Math.sin(a.orbitAngle) * Math.sign(a.orbitSpeed || 1);
        const nz = Math.cos(a.orbitAngle) * Math.sign(a.orbitSpeed || 1);
        a.group.position.set(x, y, z);
        a.group.rotation.y = Math.atan2(nx, nz);
      } else {
        a.waitTimer -= dt;
        const dx = a.target.x - a.group.position.x;
        const dz = a.target.z - a.group.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.7) {
          const nx = dx / dist;
          const nz = dz / dist;
          const nextX = a.group.position.x + nx * a.speed * dt;
          const nextZ = a.group.position.z + nz * a.speed * dt;
          a.group.position.x = nextX;
          a.group.position.z = nextZ;
          a.group.rotation.y = Math.atan2(nx, nz);
        } else if (a.waitTimer <= 0) {
          const ang = Math.random() * Math.PI * 2;
          const rad = 4 + Math.random() * (a.speed > 2.5 ? 24 : 7.5);
          const tx = a.home.x + Math.cos(ang) * rad;
          const tz = a.home.z + Math.sin(ang) * rad;
          if (this.isClearOfStructures(tx, tz, 19, 7.5)) {
            a.target.set(tx, 0, tz);
          }
          a.waitTimer = 1.8 + Math.random() * 3.5;
        }
        a.group.position.y = this.groundHeightAt(a.group.position.x, a.group.position.z);
      }
    }

    // Fallback primitive creatures if any spawned
    for (const c of this.creatures) {
      c.phase += dt * 4;
      c.waitTimer -= dt;
      const distT = c.group.position.distanceTo(c.target);
      if (distT < 1.2 || c.waitTimer < -7) {
        if (c.waitTimer <= 0) {
          const ang = Math.random() * Math.PI * 2;
          const rad = 6 + Math.random() * 18;
          c.target.set(c.home.x + Math.cos(ang) * rad, 0, c.home.z + Math.sin(ang) * rad);
          c.waitTimer = 3 + Math.random() * 5;
        }
      } else {
        _vec3.subVectors(c.target, c.group.position);
        _vec3.y = 0;
        _vec3.normalize();
        c.group.position.addScaledVector(_vec3, c.speed * dt);
        c.group.rotation.y = Math.atan2(_vec3.x, _vec3.z);
      }
      c.group.position.y = this.groundHeightAt(c.group.position.x, c.group.position.z);
      if (c.legs) {
        c.legs.forEach((l, idx) => {
          l.rotation.x = Math.sin(c.phase * 1.8 + idx * 1.4) * 0.28;
        });
      }
    }

    // Fallback primitive NPCs if any spawned
    for (const npc of this.npcs) {
      npc.phase += dt * 4.5;
      npc.waitTimer -= dt;
      const dx = npc.target.x - npc.group.position.x;
      const dz = npc.target.z - npc.group.position.z;
      const dist = Math.hypot(dx, dz);
      let walking = false;
      if (dist > 0.6) {
        const nx = dx / dist;
        const nz = dz / dist;
        npc.group.position.x += nx * npc.speed * dt;
        npc.group.position.z += nz * npc.speed * dt;
        npc.group.rotation.y = Math.atan2(nx, nz);
        walking = true;
      } else if (npc.waitTimer <= 0) {
        const a = Math.random() * Math.PI * 2;
        const r = 2 + Math.random() * 6.5;
        npc.target.set(npc.home.x + Math.cos(a) * r, 0, npc.home.z + Math.sin(a) * r);
        npc.waitTimer = 2.5 + Math.random() * 4;
      }
      npc.group.position.y = this.groundHeightAt(npc.group.position.x, npc.group.position.z);
      const swing = walking ? Math.sin(npc.phase) * 0.52 : 0;
      npc.leftArm.rotation.x = swing;
      npc.rightArm.rotation.x = -swing;
      npc.leftLeg.rotation.x = -swing;
      npc.rightLeg.rotation.x = swing;
    }

    // Weather particles
    if (this.weatherPoints && this.weatherPositions) {
      const windSpeed = 4 + this.world.windLevel * 28;
      const fallSpeed = this.world.weather === 'snow' ? 3.2 : this.world.weather === 'ash' ? 1.8 : 0.4;
      for (let i = 0; i < this.weatherPositions.length; i += 3) {
        this.weatherPositions[i] += windSpeed * dt;
        this.weatherPositions[i + 1] -= fallSpeed * dt;
        if (this.weatherPositions[i] > 90) this.weatherPositions[i] = -90;
        if (this.weatherPositions[i + 1] < 0) this.weatherPositions[i + 1] = 32;
      }
      this.weatherPoints.geometry.attributes.position.needsUpdate = true;
    }

    this.sequenceFx.updateParticles(dt);

    // Check if inside any building
    let insideBuilding: string | null = null;
    for (const b of this.buildings) {
      if (b.containsPoint(this.playerPos.x, this.playerPos.z)) {
        insideBuilding = b.name;
        break;
      }
    }

    // Third-person camera with full 360° yaw AND full skyward pitch (look all the way up at the sky!)
    if (!freezeControls) {
      if (this.inShip) {
        // Dramatic launchpad camera framing the towering Saturn V while awaiting Launch or Exit
        const orbitYaw = this.camYawOffset * 0.6;
        const rad = 36;
        _camGoal.set(
          Math.sin(orbitYaw + 0.55) * rad,
          Math.max(8, 13.5 + this.camPitchOffset * 8),
          Math.cos(orbitYaw + 0.55) * rad
        );
        _camLook.set(0, 14.0, 0);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoal.x, 5.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoal.y, 5.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoal.z, 5.5, dt);
        camera.lookAt(_camLook);
      } else {
        const boostPull = this.inVehicle && running && Math.abs(this.vehicleSpeed) > 10 ? 2.8 : 0;
        const isLittleSister = !this.inVehicle && this.activeCharacter === 'elora';
        const backDist = this.inVehicle ? 20.5 + boostPull : isLittleSister ? 6.6 : 7.4;
        const baseHeight = this.inVehicle ? 8.2 : isLittleSister ? 2.55 : 2.95;
        const eyeHeight = this.inVehicle ? 2.6 : isLittleSister ? 1.38 : 1.7;
        const baseYaw = this.inVehicle ? this.vehicleYaw : this.playerYaw;
        // Lock chase camera straight behind rover during Star Tour & Race so track direction is crystal clear!
        if (this.games.isActive()) {
          this.camYawOffset = 0;
          this.camPitchOffset = 0;
        }
        const totalYaw = baseYaw + this.camYawOffset;
        const focusPos = this.inVehicle ? this.vehiclePos : this.playerPos;

        const pitch = this.camPitchOffset; // negative = look UP at sky, positive = look DOWN from above
        const horizFactor = pitch < 0 ? Math.max(0.55, Math.cos(pitch * 0.65)) : Math.cos(pitch);
        const camGoalX = focusPos.x - Math.sin(totalYaw) * backDist * horizFactor;
        const camGoalZ = focusPos.z - Math.cos(totalYaw) * backDist * horizFactor;
        const terrainUnderCam = this.groundHeightAt(camGoalX, camGoalZ);

        let camGoalY: number;
        let lookY: number;
        if (pitch < 0) {
          // Looking UP: crouch camera smoothly behind/below shoulder and aim gaze straight skyward!
          const upAngle = Math.min(1.24, -pitch);
          camGoalY = Math.max(
            terrainUnderCam + 0.85,
            focusPos.y + baseHeight - Math.sin(upAngle) * 1.9
          );
          lookY = focusPos.y + eyeHeight + Math.tan(upAngle) * backDist * horizFactor;
        } else {
          // Looking DOWN: elevate camera over character/rover and keep gaze anchored on them
          camGoalY = Math.max(
            terrainUnderCam + 1.0,
            focusPos.y + baseHeight + Math.sin(pitch) * backDist * 0.88
          );
          lookY = focusPos.y + eyeHeight * (1 - pitch * 0.25);
        }

        const driveLookAhead = this.inVehicle ? 8.5 : 0;
        const lookAhead = pitch < -0.15 ? Math.max(driveLookAhead, Math.min(6, (-pitch - 0.15) * 4.5)) : driveLookAhead;
        _camGoal.set(camGoalX, camGoalY, camGoalZ);
        _camLook.set(
          focusPos.x + Math.sin(totalYaw) * lookAhead,
          lookY,
          focusPos.z + Math.cos(totalYaw) * lookAhead
        );

        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoal.x, 9.0, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoal.y, 9.0, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoal.z, 9.0, dt);
        camera.lookAt(_camLook);
        const targetFov = this.inVehicle
          ? running && Math.abs(this.vehicleSpeed) > 10
            ? 68
            : 62
          : 60;
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 5.0, dt);
          camera.updateProjectionMatrix();
        }
      }
    }

    if (this.games.isActive()) {
      this.games.updateScreenProjection(camera);
    }

    const nearShip = !this.inVehicle && !this.inShip && this.playerPos.distanceTo(this.padPos) < 18.5;
    const nearVehicle = !this.inVehicle && !this.inShip && this.playerPos.distanceTo(this.vehiclePos) < 7.8;
    const floorHere = this.groundHeightAt(this.playerPos.x, this.playerPos.z);

    return {
      moving,
      running,
      vehicleSpeedRatio,
      altitude: Math.max(0, this.playerPos.y - floorHere),
      insideBuilding,
      nearShip,
      nearVehicle,
    };
  }

  public boardShip(): void {
    if (this.inVehicle) return;
    this.inShip = true;
    this.syncCharacterVisibility();
    this.vehicleSpeed = 0;
    this.camYawOffset = 0;
    this.camPitchOffset = 0;
  }

  public exitShip(): void {
    if (!this.inShip) return;
    this.inShip = false;
    this.playerPos.set(0, this.groundHeightAt(0, 16), 16);
    this.playerYaw = 0;
    const active = this.sisters.get(this.activeCharacter);
    if (active) {
      active.pos.copy(this.playerPos);
      active.yaw = 0;
      active.group.position.copy(this.playerPos);
      active.group.rotation.y = 0;
    }
    this.syncCharacterVisibility();
    this.camYawOffset = 0;
    this.camPitchOffset = 0;
  }

  private createCloudLayerTexture(density: number): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, size, size);
      // Soft overlapping radial puffs create silky volumetric clouds with zero network requests
      const puffCount = Math.round(38 + density * 44);
      for (let i = 0; i < puffCount; i++) {
        const px = Math.random() * size;
        const py = Math.random() * size;
        const r = 24 + Math.random() * (42 + density * 24);
        const alpha = (0.14 + Math.random() * 0.2) * (0.65 + density * 0.45);
        for (const ox of [-size, 0, size]) {
          for (const oy of [-size, 0, size]) {
            const g = ctx.createRadialGradient(px + ox, py + oy, r * 0.08, px + ox, py + oy, r);
            g.addColorStop(0, `rgba(255, 255, 255, ${alpha.toFixed(3)})`);
            g.addColorStop(0.55, `rgba(245, 248, 255, ${(alpha * 0.45).toFixed(3)})`);
            g.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(px + ox, py + oy, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2.4, 2.4);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.disposableTextures.push(tex);
    return tex;
  }

  private buildEntryCloudLayers(): void {
    this.cloudDeckMeshes = [];
    this.cloudDeckBaseOpacity = [];
    this.entryCloudPuffs = [];
    this.entryStormPoints = null;
    this.entryStormPositions = null;
    this.entryStormSpeeds = null;

    // Airless worlds (Moon, Mercury) have NO cloud layers — stark crisp vacuum descent!
    const specs: Record<string, Array<{ y: number; color: number; opacity: number; density: number }>> = {
      earth: [
        { y: 78, color: 0xeef6ff, opacity: 0.44, density: 0.72 },
        { y: 112, color: 0xffffff, opacity: 0.62, density: 0.85 },
        { y: 148, color: 0xcfe2f7, opacity: 0.76, density: 0.92 },
        { y: 185, color: 0xffffff, opacity: 0.78, density: 0.9 },
        { y: 224, color: 0xdbeeff, opacity: 0.68, density: 0.82 },
        { y: 266, color: 0xbfdcf7, opacity: 0.56, density: 0.7 },
        { y: 310, color: 0x99ccff, opacity: 0.42, density: 0.58 },
        { y: 356, color: 0x8cc2ff, opacity: 0.28, density: 0.45 },
      ],
      venus: [
        { y: 75, color: 0xde8d3c, opacity: 0.64, density: 0.94 },
        { y: 108, color: 0xf2b563, opacity: 0.8, density: 0.98 },
        { y: 144, color: 0xc96e26, opacity: 0.88, density: 0.98 },
        { y: 182, color: 0xe69c4c, opacity: 0.86, density: 0.96 },
        { y: 222, color: 0xf5c47a, opacity: 0.78, density: 0.94 },
        { y: 264, color: 0xd98434, opacity: 0.64, density: 0.9 },
        { y: 308, color: 0xb86624, opacity: 0.5, density: 0.82 },
        { y: 355, color: 0x9e501c, opacity: 0.34, density: 0.72 },
      ],
      mars: [
        { y: 88, color: 0xde926d, opacity: 0.32, density: 0.52 },
        { y: 132, color: 0xc97b55, opacity: 0.48, density: 0.64 },
        { y: 178, color: 0xd4855c, opacity: 0.52, density: 0.62 },
        { y: 224, color: 0xb56442, opacity: 0.4, density: 0.5 },
        { y: 274, color: 0xc2714a, opacity: 0.28, density: 0.42 },
        { y: 326, color: 0xa85a3a, opacity: 0.18, density: 0.34 },
      ],
      jupiter: [
        { y: 78, color: 0xf5d7b0, opacity: 0.68, density: 0.94 },
        { y: 112, color: 0xcf7b40, opacity: 0.82, density: 0.98 },
        { y: 148, color: 0xd99052, opacity: 0.88, density: 0.98 },
        { y: 186, color: 0xf2caa0, opacity: 0.84, density: 0.96 },
        { y: 226, color: 0xb86b3a, opacity: 0.76, density: 0.92 },
        { y: 268, color: 0xe6a870, opacity: 0.64, density: 0.88 },
        { y: 312, color: 0xc97f4a, opacity: 0.48, density: 0.8 },
        { y: 356, color: 0xa35a30, opacity: 0.34, density: 0.68 },
      ],
      saturn: [
        { y: 80, color: 0xf7e7be, opacity: 0.58, density: 0.86 },
        { y: 116, color: 0xd9be8a, opacity: 0.72, density: 0.92 },
        { y: 152, color: 0xe3cb9d, opacity: 0.82, density: 0.95 },
        { y: 192, color: 0xfaf0d7, opacity: 0.78, density: 0.9 },
        { y: 234, color: 0xcfb27c, opacity: 0.68, density: 0.84 },
        { y: 278, color: 0xe6d2a8, opacity: 0.54, density: 0.76 },
        { y: 326, color: 0xf0e0bc, opacity: 0.38, density: 0.64 },
      ],
      uranus: [
        { y: 82, color: 0x9ef0f7, opacity: 0.52, density: 0.76 },
        { y: 122, color: 0x67e8f9, opacity: 0.68, density: 0.84 },
        { y: 164, color: 0xbff6ff, opacity: 0.76, density: 0.86 },
        { y: 208, color: 0x56d8eb, opacity: 0.68, density: 0.8 },
        { y: 254, color: 0x94e8f5, opacity: 0.54, density: 0.7 },
        { y: 304, color: 0x7be0f0, opacity: 0.4, density: 0.6 },
        { y: 350, color: 0xcff8ff, opacity: 0.28, density: 0.48 },
      ],
      neptune: [
        { y: 78, color: 0x4580f0, opacity: 0.62, density: 0.88 },
        { y: 114, color: 0x2e6bff, opacity: 0.78, density: 0.95 },
        { y: 152, color: 0x1d4ed8, opacity: 0.86, density: 0.96 },
        { y: 192, color: 0x6ba0ff, opacity: 0.82, density: 0.92 },
        { y: 232, color: 0x2b62e8, opacity: 0.74, density: 0.88 },
        { y: 274, color: 0x8bb8ff, opacity: 0.6, density: 0.78 },
        { y: 318, color: 0x1e40af, opacity: 0.46, density: 0.68 },
        { y: 358, color: 0x5b8df5, opacity: 0.32, density: 0.56 },
      ],
      pluto: [
        { y: 105, color: 0xbdd7ff, opacity: 0.28, density: 0.42 },
        { y: 165, color: 0x8fb8ff, opacity: 0.38, density: 0.5 },
        { y: 230, color: 0xd0e4ff, opacity: 0.32, density: 0.44 },
        { y: 295, color: 0x7aa4eb, opacity: 0.22, density: 0.36 },
      ],
    };

    const layers = specs[this.world.id];
    if (!layers || layers.length === 0) return;

    this.cloudHazeColor.setHex(layers[Math.min(2, layers.length - 1)].color);
    const lightningHexMap: Record<string, number> = {
      earth: 0xe0f2fe,
      venus: 0xffd27d,
      jupiter: 0xffe4b5,
      saturn: 0xfff3c4,
      uranus: 0xcffafe,
      neptune: 0x93c5fd,
    };
    this.lightningColor.setHex(lightningHexMap[this.world.id] ?? 0xe0f2fe);

    // 260 fast atmospheric storm streaks (rain / ash / dust / ice needles) rushing past during entry
    const streakCount = this.isSoftwareGl ? 110 : 260;
    this.entryStormPositions = new Float32Array(streakCount * 3);
    this.entryStormSpeeds = new Float32Array(streakCount);
    for (let i = 0; i < streakCount; i++) {
      this.entryStormPositions[i * 3] = (Math.random() - 0.5) * 140;
      this.entryStormPositions[i * 3 + 1] = (Math.random() - 0.5) * 180;
      this.entryStormPositions[i * 3 + 2] = (Math.random() - 0.5) * 140;
      this.entryStormSpeeds[i] = 105 + Math.random() * 115;
    }
    const streakColorMap: Record<string, number> = {
      earth: 0xe2f0ff,
      venus: 0xffb85c,
      mars: 0xe89b72,
      jupiter: 0xf7c288,
      saturn: 0xfaf0d0,
      uranus: 0xb2f5ff,
      neptune: 0x7cb3ff,
      pluto: 0xdbeafe,
    };
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(this.entryStormPositions, 3));
    const sMat = new THREE.PointsMaterial({
      map: this.particleTex,
      color: streakColorMap[this.world.id] ?? 0xffffff,
      size: this.world.id === 'venus' || this.world.id === 'jupiter' ? 2.4 : 1.7,
      transparent: true,
      opacity: 0,
      blending: this.world.id === 'venus' ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false,
    });
    this.entryStormPoints = new THREE.Points(sGeo, sMat);
    this.entryStormPoints.frustumCulled = false;
    this.entryStormPoints.visible = false;
    this.scene.add(this.entryStormPoints);
  }

  /**
   * Drives the rushing volumetric cloud tunnel, fast storm streaks, and sheet lightning
   * right around the plunging ship during locked atmospheric entry.
   */
  public stepEntryAtmosphere(
    dt: number,
    elapsed: number,
    t: number,
    shipX: number,
    shipY: number,
    shipZ: number
  ): void {
    if (!this.world.hasAtmosphere) return;

    // Fade cloud puffs & storm streaks thickly through mid-entry, clearing smoothly beneath the cloud deck
    const puffFadeIn = THREE.MathUtils.smoothstep(t, 0.08, 0.24);
    const puffFadeOut = 1 - THREE.MathUtils.smoothstep(t, 0.62, 0.78);
    const puffStrength = puffFadeIn * puffFadeOut;

    for (let i = 0; i < this.entryCloudPuffs.length; i++) {
      const p = this.entryCloudPuffs[i];
      p.yOffset += p.speed * dt;
      if (p.yOffset > 110) p.yOffset = -90;
      p.angle += p.drift * dt;
      const sx = shipX + Math.cos(p.angle) * p.radius;
      const sy = shipY + p.yOffset;
      const sz = shipZ + Math.sin(p.angle) * p.radius;
      p.sprite.position.set(sx, sy, sz);
      const mat = p.sprite.material as THREE.SpriteMaterial;
      mat.opacity = p.baseOpacity * puffStrength * (0.85 + Math.sin(elapsed * 2 + i) * 0.15);
      p.sprite.visible = mat.opacity > 0.015;
    }

    if (this.entryStormPoints && this.entryStormPositions && this.entryStormSpeeds) {
      const stormIn = THREE.MathUtils.smoothstep(t, 0.14, 0.30);
      const stormOut = 1 - THREE.MathUtils.smoothstep(t, 0.64, 0.80);
      const stormAlpha = stormIn * stormOut * Math.min(1, 0.35 + this.world.atmosphereDensity * 0.7);
      const sMat = this.entryStormPoints.material as THREE.PointsMaterial;
      sMat.opacity = stormAlpha * 0.75;
      this.entryStormPoints.visible = stormAlpha > 0.02;
      if (this.entryStormPoints.visible) {
        this.entryStormPoints.position.set(shipX, shipY, shipZ);
        for (let i = 0; i < this.entryStormSpeeds.length; i++) {
          this.entryStormPositions[i * 3 + 1] += this.entryStormSpeeds[i] * dt;
          if (this.entryStormPositions[i * 3 + 1] > 95) {
            this.entryStormPositions[i * 3] = (Math.random() - 0.5) * 140;
            this.entryStormPositions[i * 3 + 1] = -90 - Math.random() * 15;
            this.entryStormPositions[i * 3 + 2] = (Math.random() - 0.5) * 140;
          }
        }
        this.entryStormPoints.geometry.attributes.position.needsUpdate = true;
      }
    }

    // Periodic dramatic sheet-lightning flashes inside the storm clouds
    const stormy =
      this.world.id === 'earth' ||
      this.world.id === 'venus' ||
      this.world.id === 'jupiter' ||
      this.world.id === 'saturn' ||
      this.world.id === 'uranus' ||
      this.world.id === 'neptune';
    if (stormy && t > 0.24 && t < 0.72) {
      this.nextLightningTimer -= dt;
      if (this.nextLightningTimer <= 0) {
        this.stormFlash = 0.72 + Math.random() * 0.28;
        this.nextLightningTimer =
          this.world.id === 'jupiter' || this.world.id === 'neptune' || this.world.id === 'venus'
            ? 0.55 + Math.random() * 1.1
            : 1.0 + Math.random() * 1.6;
      }
    }
    this.stormFlash = Math.max(0, this.stormFlash - dt * 3.8);
  }

  /**
   * Smoothly transition lighting, sky dome, fog, and volumetric cloud density from
   * dark orbital space -> upper atmospheric haze -> cloud pass-through -> sunlit surface.
   * Called every frame during the landing descent sequence (t in 0..1).
   */
  public setDescentEnvironment(t: number): void {
    const skyBlend = THREE.MathUtils.smoothstep(t, 0.08, 0.72);
    const lightBlend = THREE.MathUtils.smoothstep(t, 0.14, 0.78);
    const flash = this.stormFlash;

    // Hide distant companion moons & rings during thick atmospheric entry so only pure atmosphere surrounds the ship
    const showHighSky = !this.world.hasAtmosphere || t >= 0.68;
    for (let i = 0; i < this.highSkyObjects.length; i++) {
      this.highSkyObjects[i].visible = showHighSky;
    }

    // 1. Sky background & dome smoothly wake from deep-space black -> upper atmosphere -> planet skyColor
    this.targetBgColor
      .setHex(this.world.atmosphereColor)
      .lerp(new THREE.Color(this.world.skyColor), THREE.MathUtils.smoothstep(t, 0.35, 0.78));
    if (flash > 0.01) {
      this.targetBgColor.lerp(this.lightningColor, flash * 0.48);
    }
    if (!(this.scene.background instanceof THREE.Color)) {
      this.scene.background = new THREE.Color(this.spaceBgColor);
    }
    this.scene.background
      .copy(this.spaceBgColor)
      .lerp(this.targetBgColor, this.world.hasAtmosphere ? skyBlend : skyBlend * 0.4);
    if (this.skyShaderMat && this.skyDomeMesh) {
      this.skyShaderMat.uniforms.uOpacity.value = skyBlend;
      this.skyDomeMesh.visible = skyBlend > 0.01;
    } else if (this.skyDomeMesh && this.world.hasAtmosphere) {
      const m = this.skyDomeMesh.material as THREE.MeshBasicMaterial;
      m.opacity = skyBlend;
      this.skyDomeMesh.visible = skyBlend > 0.01;
    }

    // 2. Fog starts ultra-clear in orbit, swells thickly INSIDE the storm clouds, then reveals crisp terrain below!
    if (this.scene.fog instanceof THREE.FogExp2) {
      if (this.world.hasAtmosphere) {
        const cloudCenter = 0.46;
        const cloudDist = Math.abs(t - cloudCenter);
        const cloudPeak = Math.max(0, 1 - cloudDist / 0.24);
        const cloudSurge = cloudPeak * cloudPeak * (0.012 + this.world.atmosphereDensity * 0.014);
        const baseDensity = THREE.MathUtils.lerp(
          0.00022,
          this.world.fogDensity,
          THREE.MathUtils.smoothstep(t, 0.25, 0.85)
        );
        this.scene.fog.density = Math.max(baseDensity, cloudSurge);

        this.targetFogColor
          .copy(this.spaceBgColor)
          .lerp(new THREE.Color(this.world.atmosphereColor), THREE.MathUtils.smoothstep(t, 0.08, 0.34))
          .lerp(this.cloudHazeColor, cloudPeak * 0.72)
          .lerp(new THREE.Color(this.world.fogColor), THREE.MathUtils.smoothstep(t, 0.58, 0.84));
        if (flash > 0.01) {
          this.targetFogColor.lerp(this.lightningColor, flash * 0.58);
        }
        this.scene.fog.color.copy(this.targetFogColor);
      } else {
        this.scene.fog.color.setHex(this.world.fogColor);
        this.scene.fog.density = THREE.MathUtils.lerp(0.00018, 0.0012, skyBlend);
      }
    }

    // 3. Lighting warms from stark orbital contrast to full planetary daylight + lightning flashes
    if (this.sunLightRef) {
      this.sunLightRef.intensity =
        this.baseSunIntensity * (THREE.MathUtils.lerp(0.48, 1.0, lightBlend) + flash * 0.65);
    }
    if (this.hemiLightRef) {
      this.hemiLightRef.intensity =
        this.baseHemiIntensity * (THREE.MathUtils.lerp(0.16, 1.0, lightBlend) + flash * 1.15);
    }
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.05, this.baseEnvIntensity, lightBlend) + flash * 0.14;

    // 4. Horizontal cloud decks stay lush during descent and soften delicately into high-sky wisps on the ground
    const settleFade = 1 - THREE.MathUtils.smoothstep(t, 0.72, 1.0) * 0.62;
    const appearFade = THREE.MathUtils.smoothstep(t, 0.0, 0.12);
    for (let i = 0; i < this.cloudDeckMeshes.length; i++) {
      const m = this.cloudDeckMeshes[i];
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.opacity = this.cloudDeckBaseOpacity[i] * appearFade * settleFade;
      m.visible = mat.opacity > 0.01;
    }
  }

  public resetSurfaceAtmosphere(): void {
    this.stormFlash = 0;
    for (let i = 0; i < this.highSkyObjects.length; i++) {
      this.highSkyObjects[i].visible = true;
    }
    for (let i = 0; i < this.entryCloudPuffs.length; i++) {
      this.entryCloudPuffs[i].sprite.visible = false;
    }
    if (this.entryStormPoints) {
      this.entryStormPoints.visible = false;
    }
    this.scene.background = this.hdrBgTexture ?? new THREE.Color(this.world.skyColor);
    if (this.skyShaderMat && this.skyDomeMesh) {
      this.skyShaderMat.uniforms.uOpacity.value = 1.0;
      this.skyDomeMesh.visible = true;
    } else if (this.skyDomeMesh && this.world.hasAtmosphere) {
      const m = this.skyDomeMesh.material as THREE.MeshBasicMaterial;
      m.opacity = 1.0;
      this.skyDomeMesh.visible = true;
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      if (this.world.hasAtmosphere) {
        this.scene.fog.color.setHex(this.world.fogColor);
        this.scene.fog.density = this.world.fogDensity;
      } else {
        this.scene.fog.color.setHex(0x04070e);
        this.scene.fog.density = 0.0012;
      }
    }
    if (this.sunLightRef) this.sunLightRef.intensity = this.baseSunIntensity;
    if (this.hemiLightRef) this.hemiLightRef.intensity = this.baseHemiIntensity;
    this.scene.environmentIntensity = this.baseEnvIntensity;
    for (let i = 0; i < this.cloudDeckMeshes.length; i++) {
      const mat = this.cloudDeckMeshes[i].material as THREE.MeshBasicMaterial;
      mat.opacity = this.cloudDeckBaseOpacity[i] * 0.38;
      this.cloudDeckMeshes[i].visible = mat.opacity > 0.01;
    }
  }

  /**
   * Returns the exact active-character chase camera position and look-at target so
   * the touchdown sequence can glide seamlessly into gameplay with ZERO snap!
   */
  public getActiveChaseCameraPose(): { pos: THREE.Vector3; look: THREE.Vector3 } {
    const isLittleSister = !this.inVehicle && this.activeCharacter === 'elora';
    const backDist = isLittleSister ? 6.6 : 7.4;
    const baseHeight = isLittleSister ? 2.55 : 2.95;
    const eyeHeight = isLittleSister ? 1.38 : 1.7;
    const posX = this.playerPos.x - Math.sin(this.playerYaw) * backDist;
    const posZ = this.playerPos.z - Math.cos(this.playerYaw) * backDist;
    const terrainY = this.groundHeightAt(posX, posZ);
    const posY = Math.max(terrainY + 1.0, this.playerPos.y + baseHeight);
    return {
      pos: new THREE.Vector3(posX, posY, posZ),
      look: new THREE.Vector3(this.playerPos.x, this.playerPos.y + eyeHeight, this.playerPos.z),
    };
  }

  public stepAmbientAnimations(dt: number, elapsed: number): void {
    if (this.skyShaderMat) {
      this.skyShaderMat.uniforms.uTime.value = elapsed;
    }
    for (let i = 0; i < this.cloudDeckMeshes.length; i++) {
      const m = this.cloudDeckMeshes[i];
      const mat = m.material as THREE.MeshBasicMaterial;
      if (mat.map) {
        mat.map.offset.x += (0.014 + i * 0.006) * dt * (this.world.windLevel + 0.3);
        mat.map.offset.y += (0.006 + i * 0.003) * dt;
      }
    }
    for (let i = 0; i < this.beaconMeshes.length; i++) {
      const ring = this.beaconMeshes[i];
      ring.rotation.z += 0.55 * dt;
      ring.scale.setScalar(0.94 + Math.sin(elapsed * 2.0 + i * 0.9) * 0.08);
    }
    if (this.waterNormalTex) {
      this.waterNormalTex.offset.x += 0.028 * dt;
      this.waterNormalTex.offset.y += 0.017 * dt;
    }
    for (const mixer of this.mixers) {
      mixer.update(dt);
    }
    for (const sister of this.sisters.values()) {
      sister.mixer?.update(dt);
    }
    this.extraProps.update(dt, elapsed);
  }

  public dispose(): void {
    this.games.dispose();
    this.extraProps.dispose();

    const cachedModels = new Set<THREE.Object3D>();
    for (const sister of this.sisters.values()) {
      if (sister.mixer) {
        if (sister.onFinished) {
          sister.mixer.removeEventListener('finished', sister.onFinished);
          sister.onFinished = null;
        }
        sister.mixer.stopAllAction();
        sister.mixer.uncacheRoot(sister.mixer.getRoot());
        sister.mixer = null;
      }
      sister.activeAction = null;
      sister.actions = {};
      sister.danceActions = [];
      sister.isDancing = false;
      if (sister.cached && sister.model) {
        cachedModels.add(sister.model);
      }
    }
    this.sisters.clear();

    for (const mixer of this.mixers) {
      mixer.stopAllAction();
      mixer.uncacheRoot(mixer.getRoot());
    }
    this.mixers.length = 0;
    this.animatedActors.length = 0;
    this.beaconMeshes.length = 0;
    this.nasaObstacles.length = 0;
    this.skyShaderMat = null;

    if (this.hdrEnvRenderTarget) {
      this.hdrEnvRenderTarget.dispose();
      this.hdrEnvRenderTarget = null;
    }

    this.sequenceFx.dispose();
    this.disposableTextures.forEach((t) => t.dispose());
    this.disposableTextures = [];

    const sharedSpaceObjects = new Set<THREE.Object3D>();
    this.sequenceFx.entryGroup.traverse((o) => sharedSpaceObjects.add(o));
    this.shuttleGroup.traverse((o) => {
      if (
        o !== this.shuttleGroup &&
        !this.shuttleFlameCones.includes(o as THREE.Mesh) &&
        !this.rocketInnerCones.includes(o as THREE.Mesh) &&
        o !== this.rocketEngineLight &&
        !sharedSpaceObjects.has(o)
      ) {
        sharedSpaceObjects.add(o);
      }
    });
    cachedModels.forEach((root) => {
      root.traverse((o) => sharedSpaceObjects.add(o));
    });

    const seenGeos = new Set<THREE.BufferGeometry>();
    const seenMats = new Set<THREE.Material>();
    this.scene.traverse((obj) => {
      if (sharedSpaceObjects.has(obj)) return;
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh || (obj as THREE.Points).isPoints || (obj as THREE.Line).isLine) {
        if (mesh.geometry && !seenGeos.has(mesh.geometry)) {
          seenGeos.add(mesh.geometry);
          mesh.geometry.dispose();
        }
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m && !seenMats.has(m)) {
            seenMats.add(m);
            m.dispose();
          }
        }
      }
    });
  }
}
