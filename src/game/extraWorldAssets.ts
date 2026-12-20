import * as THREE from 'three';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { AssetManager, normalizeModel } from './assetLoader';
import { buildInstancedGroupsFromModel, ScatterTransform } from './proceduralModels';
import { PlanetDefinition } from './types';

export interface ExtraAssetEntry {
  id: string;
  url: string;
  license: string;
  attributionRequired: boolean;
  category: 'home_prop' | 'vehicle' | 'spaceport';
  note: string;
}

/**
 * Additional Khronos Group glTF Sample Assets (attribution/license notes preserved).
 * Source: https://github.com/KhronosGroup/glTF-Sample-Assets
 */
export const EXTRA_WORLD_ASSETS: Record<string, ExtraAssetEntry> = {
  barramundi_fish: {
    id: 'barramundi_fish',
    url: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/BarramundiFish/glTF-Binary/BarramundiFish.glb',
    license: 'CC0',
    attributionRequired: false,
    category: 'home_prop',
    note: 'Fish prop for Earth lake (Khronos glTF Sample Assets)',
  },
  traffic_cone: {
    id: 'traffic_cone',
    url: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/TrafficCone/glTF-Binary/TrafficCone.glb',
    license: 'CC BY 4.0',
    attributionRequired: true,
    category: 'spaceport',
    note: 'Landing-pad safety prop (CC BY 4.0)',
  },
  flight_helmet: {
    id: 'flight_helmet',
    url: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/FlightHelmet/glTF/FlightHelmet.gltf',
    license: 'CC0',
    attributionRequired: false,
    category: 'spaceport',
    note: 'Pilot display helmet (direct raw glTF URL, Khronos glTF Sample Assets)',
  },
};

interface SwimmingFishActor {
  group: THREE.Group;
  centerX: number;
  centerZ: number;
  orbitRadius: number;
  angle: number;
  speed: number;
  depthY: number;
  phase: number;
}

interface PlacementTask {
  id: string;
  url: string;
  apply: (source: THREE.Group, animations: THREE.AnimationClip[]) => void;
}

export interface ExtraObstaclesAnchor {
  x: number;
  z: number;
  radius: number;
  rotationY: number;
}

/**
 * Isolated additive controller that loads the supplied Khronos glTF sample
 * assets progressively in the background (without blocking landing or modifying
 * any existing scene layout, controls, or gameplay systems).
 */
export class ExtraWorldPropsController {
  public readonly root = new THREE.Group();
  private readonly mixers: THREE.AnimationMixer[] = [];
  private readonly fishActors: SwimmingFishActor[] = [];
  private disposed = false;

  constructor() {
    this.root.name = 'extra_world_assets';
  }

  public startLoading(
    scene: THREE.Scene,
    assets: AssetManager,
    world: PlanetDefinition,
    groundHeightAt: (x: number, z: number) => number,
    obstacles: ReadonlyArray<ExtraObstaclesAnchor>,
    isSoftwareGl: boolean
  ): void {
    if (this.disposed) return;
    scene.add(this.root);

    const tasks = this.buildTasksForWorld(world, groundHeightAt, obstacles, isSoftwareGl);
    void this.runProgressiveQueue(assets, tasks, 1);
  }

  private buildTasksForWorld(
    world: PlanetDefinition,
    groundHeightAt: (x: number, z: number) => number,
    obstacles: ReadonlyArray<ExtraObstaclesAnchor>,
    isSoftwareGl: boolean
  ): PlacementTask[] {
    const tasks: PlacementTask[] = [];
    const castShadow = !isSoftwareGl;

    const findClearSpot = (
      preferredX: number,
      preferredZ: number,
      padMinDist: number
    ): { x: number; z: number } => {
      if (Math.hypot(preferredX, preferredZ) >= padMinDist) {
        return { x: preferredX, z: preferredZ };
      }
      const len = Math.max(0.01, Math.hypot(preferredX, preferredZ));
      return {
        x: (preferredX / len) * padMinDist,
        z: (preferredZ / len) * padMinDist,
      };
    };

    // 1. Traffic cones ringing the landing-pad perimeter (InstancedMesh, all worlds)
    tasks.push({
      id: 'traffic_cone',
      url: EXTRA_WORLD_ASSETS.traffic_cone.url,
      apply: (source) => {
        const ringRadius = 21.5;
        const coneCount = 8;
        const transforms: ScatterTransform[] = [];
        for (let i = 0; i < coneCount; i++) {
          const angle = (i / coneCount) * Math.PI * 2 + Math.PI / 8;
          const x = Math.cos(angle) * ringRadius;
          const z = Math.sin(angle) * ringRadius;
          // Keep clear of default rover spawn (16, 14) and player spawn (0, 16)
          if (Math.hypot(x - 16, z - 14) < 5.0) continue;
          if (Math.hypot(x, z - 16) < 3.5) continue;
          if (obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.radius + 1.8)) continue;
          transforms.push({
            position: new THREE.Vector3(x, groundHeightAt(x, z), z),
            rotationY: angle,
            scale: 1.0,
          });
        }
        if (transforms.length === 0) return;

        // Normalize single cone geometry to ~1.05m tall before instancing
        const normalized = normalizeModel(source, {
          targetSize: 1.05,
          alignBottom: true,
        });
        const instanced = buildInstancedGroupsFromModel(normalized, transforms, {
          castShadow,
          receiveShadow: true,
          ySink: 0.02,
        });
        this.root.add(instanced);
      },
    });

    // 2. Flight helmet display stand near the outpost (all worlds)
    tasks.push({
      id: 'flight_helmet',
      url: EXTRA_WORLD_ASSETS.flight_helmet.url,
      apply: (source, animations) => {
        let spotX = 24;
        let spotZ = -6;
        if (world.id !== 'earth' && obstacles.length > 0) {
          const anchor = obstacles[0];
          const sideAng = anchor.rotationY + 0.85;
          spotX = anchor.x + Math.sin(sideAng) * (anchor.radius + 4.5);
          spotZ = anchor.z + Math.cos(sideAng) * (anchor.radius + 4.5);
        }
        const safe = findClearSpot(spotX, spotZ, 22);
        const y = groundHeightAt(safe.x, safe.z);

        const standGroup = new THREE.Group();
        standGroup.position.set(safe.x, y, safe.z);
        standGroup.rotation.y = Math.atan2(-safe.x, -safe.z);

        // Low museum pedestal so the helmet reads as a display prop
        const pedestal = new THREE.Mesh(
          new THREE.CylinderGeometry(0.46, 0.56, 1.05, 20),
          new THREE.MeshStandardMaterial({
            color: 0x334155,
            roughness: 0.55,
            metalness: 0.35,
          })
        );
        pedestal.position.y = 0.525;
        pedestal.castShadow = castShadow;
        pedestal.receiveShadow = true;
        standGroup.add(pedestal);

        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.5, 0.5, 0.06, 20),
          new THREE.MeshStandardMaterial({
            color: 0x94a3b8,
            roughness: 0.35,
            metalness: 0.72,
          })
        );
        cap.position.y = 1.06;
        cap.receiveShadow = true;
        standGroup.add(cap);

        const helmet = this.wrapNormalized(source, 0.9, true, castShadow);
        helmet.position.y = 1.09;
        standGroup.add(helmet);
        this.attachAnimations(source, animations);
        this.root.add(standGroup);
      },
    });

    // Earth-specific lake fish (all NASA buildings & vehicles are preserved separately)
    if (world.id === 'earth') {
      // Swimming Barramundi fish inside the existing Earth coastal lake (118, -1.6, 36)
      if (world.hasWater) {
        tasks.push({
          id: 'barramundi_fish',
          url: EXTRA_WORLD_ASSETS.barramundi_fish.url,
          apply: (source, animations) => {
            const fishCount = 6;
            for (let i = 0; i < fishCount; i++) {
              const cloned = animations.length > 0 ? skeletonClone(source) : source.clone(true);
              const fish = this.wrapNormalized(cloned, 1.55 + (i % 3) * 0.28, false, false, Math.PI * 0.5);
              const orbitRadius = 11 + (i % 4) * 5.2;
              const angle = (i / fishCount) * Math.PI * 2;
              const depthY = -2.35 - (i % 3) * 0.55;
              const speed = (i % 2 === 0 ? 1 : -1) * (0.22 + (i % 3) * 0.06);
              fish.position.set(
                118 + Math.cos(angle) * orbitRadius,
                depthY,
                36 + Math.sin(angle) * orbitRadius
              );
              this.attachAnimations(cloned, animations);
              this.root.add(fish);
              this.fishActors.push({
                group: fish,
                centerX: 118,
                centerZ: 36,
                orbitRadius,
                angle,
                speed,
                depthY,
                phase: i * 1.17,
              });
            }
          },
        });
      }
    }

    return tasks;
  }

  private wrapNormalized(
    source: THREE.Object3D,
    targetSize: number,
    alignBottom: boolean,
    castShadow: boolean,
    rotationY = 0
  ): THREE.Group {
    const wrapper = new THREE.Group();
    const inner = source;
    if (rotationY !== 0) inner.rotation.y = rotationY;
    inner.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(inner);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const scale = targetSize / maxDim;

    inner.scale.setScalar(scale);
    inner.position.x = -center.x * scale;
    inner.position.z = -center.z * scale;
    inner.position.y = alignBottom ? -box.min.y * scale : -center.y * scale;

    let triCount = 0;
    inner.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      if (mesh.geometry.index) triCount += mesh.geometry.index.count / 3;
      else if (mesh.geometry.attributes.position) triCount += mesh.geometry.attributes.position.count / 3;
    });
    const allowShadow = castShadow && triCount <= 15000;

    inner.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = allowShadow;
      mesh.receiveShadow = true;
    });

    wrapper.add(inner);
    return wrapper;
  }

  private attachAnimations(root: THREE.Object3D, animations: THREE.AnimationClip[]): void {
    if (!animations || animations.length === 0) return;
    const mixer = new THREE.AnimationMixer(root);
    for (const clip of animations) {
      mixer.clipAction(clip).play();
    }
    this.mixers.push(mixer);
  }

  private async runProgressiveQueue(
    assets: AssetManager,
    tasks: PlacementTask[],
    concurrency: number
  ): Promise<void> {
    const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
    // Give the player a smooth initial second after landing before streaming bonus props
    await sleep(900);
    if (this.disposed) return;

    let index = 0;
    const worker = async () => {
      while (!this.disposed) {
        const i = index++;
        if (i >= tasks.length) return;
        const task = tasks[i];
        try {
          const loaded = await assets.loadExtraModel(task.url, 22000);
          if (this.disposed) return;
          if (!loaded) {
            console.warn(`[ExtraAssets] Skipped "${task.id}" — could not load ${task.url}`);
            continue;
          }
          task.apply(loaded.scene, loaded.animations);
        } catch (err) {
          console.warn(`[ExtraAssets] Skipped "${task.id}" due to error:`, err);
        }
        // Yield briefly between models so main thread & GPU stay silky smooth
        await sleep(450);
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker());
    await Promise.all(workers);
  }

  public update(dt: number, elapsed: number): void {
    if (this.disposed) return;

    for (const mixer of this.mixers) {
      mixer.update(dt);
    }

    // Smooth circular swimming motion for the Earth lake fish
    for (const f of this.fishActors) {
      f.angle += f.speed * dt;
      const x = f.centerX + Math.cos(f.angle) * f.orbitRadius;
      const z = f.centerZ + Math.sin(f.angle) * f.orbitRadius;
      const bob = Math.sin(elapsed * 2.1 + f.phase) * 0.16;
      const dirX = -Math.sin(f.angle) * Math.sign(f.speed || 1);
      const dirZ = Math.cos(f.angle) * Math.sign(f.speed || 1);
      f.group.position.set(x, f.depthY + bob, z);
      f.group.rotation.y = Math.atan2(dirX, dirZ) + Math.sin(elapsed * 5.8 + f.phase) * 0.09;
    }
  }

  public dispose(): void {
    this.disposed = true;
    for (const mixer of this.mixers) {
      mixer.stopAllAction();
      mixer.uncacheRoot(mixer.getRoot());
    }
    this.mixers.length = 0;
    this.fishActors.length = 0;

    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
  }
}
