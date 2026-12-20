import * as THREE from 'three';
import { PlanetDefinition, SurfaceGameKind, SurfaceRaceStanding } from './types';

interface CourseObstacle {
  x: number;
  z: number;
  radius: number;
}

interface TourStar {
  group: THREE.Group;
  starMesh: THREE.Mesh;
  haloMesh: THREE.Mesh;
  beamMesh: THREE.Mesh;
  pos: THREE.Vector3;
  collected: boolean;
}

interface RaceCar {
  name: string;
  colorHex: string;
  colorNum: number;
  group: THREE.Group;
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
  baseSpeedFactor: number;
  laneOffset: number;
  waypointIdx: number;
  progress: number;
  finished: boolean;
  finishTime: number | null;
  finishOrder: number | null;
  bobPhase: number;
}

export interface SurfaceGameCallbacks {
  onStarCollect: (collected: number, total: number) => void;
  onGatePass?: (passed: number, total: number) => void;
  onTourComplete: () => void;
  onCountdownTick: (value: number | null) => void;
  onRaceFinish: () => void;
}

function createStarShape(outerR: number, innerR: number, points = 5): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function createCheckeredTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const cols = 16;
  const rows = 4;
  const cw = canvas.width / cols;
  const ch = canvas.height / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#0f172a';
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const RIVAL_SPECS: Array<{ name: string; colorHex: string; colorNum: number; speedFactor: number; lane: number }> = [
  { name: 'Red Comet', colorHex: '#ef4444', colorNum: 0xef4444, speedFactor: 0.78, lane: -14.0 },
  { name: 'Sky Bolt', colorHex: '#38bdf8', colorNum: 0x38bdf8, speedFactor: 0.83, lane: -7.2 },
  { name: 'Mint Zoom', colorHex: '#22c55e', colorNum: 0x22c55e, speedFactor: 0.88, lane: 7.2 },
  { name: 'Sun Spark', colorHex: '#f59e0b', colorNum: 0xf59e0b, speedFactor: 0.93, lane: 14.0 },
];

export class SurfaceGamesController {
  public activeMode: SurfaceGameKind = 'none';

  // Star Tour state
  public starCollected = 0;
  public starTotal = 10;
  public tourDone = false;

  // Race state
  public racePosition = 1;
  public raceTotalCars = 5;
  public raceProgress = 0;
  public raceDistanceLeft = 0;
  public raceCountdown: number | null = null;
  public raceFinished = false;
  public raceWinnerName: string | null = null;
  public raceWinnerColor = '#38bdf8';
  public raceStandings: SurfaceRaceStanding[] = [];

  // Next-target direction guide (on-screen reticle / edge-of-screen chevron)
  public guideActive = false;
  public guideLabel = '';
  public guideDistance = 0;
  public guideAngleDeg = 0;
  public guideHint = 'AHEAD';
  public guideScreenX = 0.5;
  public guideScreenY = 0.5;
  public guideOnScreen = true;
  public guideEdgeAngleDeg = 0;

  private root = new THREE.Group();
  private guideDots: THREE.Mesh[] = [];
  private tourRibbon: THREE.Mesh | null = null;
  private raceRibbon: THREE.Mesh | null = null;
  private raceCenterRibbon: THREE.Mesh | null = null;
  private waypointPostGroups: Array<{ orbs: THREE.Mesh[]; posts: THREE.Mesh[] }> = [];
  private currentGuideTarget = new THREE.Vector3();
  private hasGuideTarget = false;
  private tourStars: TourStar[] = [];
  private sparkPoints: THREE.Points | null = null;
  private sparkPos: Float32Array | null = null;
  private sparkVel: Float32Array | null = null;
  private sparkLife = 0;

  private raceWaypoints: THREE.Vector2[] = [];
  private raceCumDist: number[] = [];
  private raceTotalLen = 1;
  private raceCars: RaceCar[] = [];
  private raceTimer = 0;
  private raceCountdownTimer = 0;
  private lastCountdownInt = 4;
  private playerRaceFinished = false;
  private playerFinishTime: number | null = null;
  private playerFinishOrder: number | null = null;
  private finishOrderCounter = 0;
  private playerProgress = 0;
  private playerRaceSegmentHint = 1;
  private nextGateIdx = 1;

  private disposableTextures: THREE.Texture[] = [];
  private savedState: {
    pos: THREE.Vector3;
    yaw: number;
    inVehicle: boolean;
    speed: number;
  } | null = null;

  constructor() {
    this.root.name = 'surface_games_root';
  }

  public isActive(): boolean {
    return this.activeMode !== 'none';
  }

  public isHoldingStart(): boolean {
    return this.activeMode === 'race' && this.raceCountdown !== null && this.raceCountdown > 0;
  }

  private pushClear(
    x: number,
    z: number,
    world: PlanetDefinition,
    obstacles: ReadonlyArray<CourseObstacle>,
    maxPlayRadius: number
  ): THREE.Vector2 {
    const p = new THREE.Vector2(x, z);
    // Stay clear of rocket pad center
    const padDist = p.length();
    if (padDist < 42) {
      if (padDist < 0.1) p.set(0, 42);
      else p.multiplyScalar(42 / padDist);
    }
    // Stay clear of Earth coastal lake basin (118, 36)
    if (world.hasWater) {
      const dx = p.x - 118;
      const dz = p.y - 36;
      const ld = Math.hypot(dx, dz);
      if (ld < 68) {
        if (ld < 0.1) p.set(50, 36);
        else {
          p.x = 118 + (dx / ld) * 68;
          p.y = 36 + (dz / ld) * 68;
        }
      }
    }
    // Push gently clear of NASA outpost structures
    for (let pass = 0; pass < 2; pass++) {
      for (const obs of obstacles) {
        const dx = p.x - obs.x;
        const dz = p.y - obs.z;
        const d = Math.hypot(dx, dz);
        const minR = obs.radius + 16;
        if (d < minR) {
          if (d < 0.1) p.x = obs.x + minR;
          else {
            p.x = obs.x + (dx / d) * minR;
            p.y = obs.z + (dz / d) * minR;
          }
        }
      }
    }
    const maxR = maxPlayRadius - 18;
    const len = p.length();
    if (len > maxR) p.multiplyScalar(maxR / len);
    return p;
  }

  private clearRoot(): void {
    this.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) m?.dispose();
      } else if ((obj as THREE.Points).isPoints) {
        const pts = obj as THREE.Points;
        pts.geometry?.dispose();
        (pts.material as THREE.Material)?.dispose();
      }
    });
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    this.disposableTextures.forEach((t) => t.dispose());
    this.disposableTextures = [];
    this.guideDots = [];
    this.tourRibbon = null;
    this.raceRibbon = null;
    this.raceCenterRibbon = null;
    this.waypointPostGroups = [];
    this.hasGuideTarget = false;
    this.tourStars = [];
    this.raceCars = [];
    this.sparkPoints = null;
    this.sparkPos = null;
    this.sparkVel = null;
    this.sparkLife = 0;
  }

  private buildRibbonGeometry(
    points: THREE.Vector3[],
    halfWidth: number
  ): THREE.BufferGeometry {
    const n = points.length;
    const positions = new Float32Array(n * 2 * 3);
    const indices: number[] = [];
    for (let i = 0; i < n; i++) {
      const prev = points[Math.max(0, i - 1)];
      const next = points[Math.min(n - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      const rx = -tz;
      const rz = tx;
      const p = points[i];
      positions[i * 6 + 0] = p.x - rx * halfWidth;
      positions[i * 6 + 1] = p.y;
      positions[i * 6 + 2] = p.z - rz * halfWidth;
      positions[i * 6 + 3] = p.x + rx * halfWidth;
      positions[i * 6 + 4] = p.y;
      positions[i * 6 + 5] = p.z + rz * halfWidth;
      if (i < n - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    return geo;
  }

  private updateTourRibbon(
    playerPos: THREE.Vector3,
    targetPos: THREE.Vector3,
    groundHeightAt: (x: number, z: number) => number,
    elapsed: number
  ): void {
    const segs = 22;
    if (!this.tourRibbon) {
      const dummyPts = Array.from({ length: segs }, () => new THREE.Vector3());
      const geo = this.buildRibbonGeometry(dummyPts, 0.95);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.tourRibbon = new THREE.Mesh(geo, mat);
      this.tourRibbon.frustumCulled = false;
      this.root.add(this.tourRibbon);
    }

    const dx = targetPos.x - playerPos.x;
    const dz = targetPos.z - playerPos.z;
    const len = Math.hypot(dx, dz) || 1;
    const rx = -dz / len;
    const rz = dx / len;
    const startFrac = Math.min(0.18, 6.5 / len);
    const halfWidth = 0.85;
    const posAttr = this.tourRibbon.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < segs; i++) {
      const t = startFrac + (i / (segs - 1)) * (1 - startFrac);
      const px = THREE.MathUtils.lerp(playerPos.x, targetPos.x, t);
      const pz = THREE.MathUtils.lerp(playerPos.z, targetPos.z, t);
      const gy = groundHeightAt(px, pz) + 1.05;
      // Slightly taper width near the very tip
      const w = i === segs - 1 ? halfWidth * 0.65 : halfWidth;
      arr[i * 6 + 0] = px - rx * w;
      arr[i * 6 + 1] = gy;
      arr[i * 6 + 2] = pz - rz * w;
      arr[i * 6 + 3] = px + rx * w;
      arr[i * 6 + 4] = gy;
      arr[i * 6 + 5] = pz + rz * w;
    }
    posAttr.needsUpdate = true;
    this.tourRibbon.visible = len > 8;
    const mat = this.tourRibbon.material as THREE.MeshBasicMaterial;
    mat.opacity = 0.36 + Math.sin(elapsed * 4.5) * 0.14;
  }

  private updateGuideDirection(
    playerPos: THREE.Vector3,
    playerYaw: number,
    targetX: number,
    targetY: number,
    targetZ: number,
    label: string
  ): void {
    const dx = targetX - playerPos.x;
    const dz = targetZ - playerPos.z;
    const dist = Math.hypot(dx, dz);
    this.guideActive = true;
    this.guideLabel = label;
    this.guideDistance = Math.max(0, Math.round(dist));
    this.currentGuideTarget.set(targetX, targetY, targetZ);
    this.hasGuideTarget = true;

    // In Three.js rover coords: forward = (sin(yaw), cos(yaw)); turning LEFT adds +yaw (+X is screen left)
    const fwdDot = dx * Math.sin(playerYaw) + dz * Math.cos(playerYaw);
    const leftDot = dx * Math.cos(playerYaw) - dz * Math.sin(playerYaw);
    const rightDot = -leftDot;
    const angleDeg = THREE.MathUtils.radToDeg(Math.atan2(rightDot, fwdDot));
    this.guideAngleDeg = angleDeg;

    if (Math.abs(angleDeg) < 28) this.guideHint = 'AHEAD';
    else if (Math.abs(angleDeg) > 135) this.guideHint = 'TURN AROUND';
    else if (angleDeg < 0) this.guideHint = 'LEFT';
    else this.guideHint = 'RIGHT';
  }

  public updateScreenProjection(camera: THREE.PerspectiveCamera): void {
    if (!this.guideActive || !this.hasGuideTarget) return;
    camera.updateMatrixWorld();
    const projected = this.currentGuideTarget.clone().project(camera);
    const inFront = projected.z < 1 && projected.z > -1;
    let sx = projected.x * 0.5 + 0.5;
    let sy = -projected.y * 0.5 + 0.5;

    if (!inFront) {
      sx = 1 - sx;
      sy = 1 - sy;
      let dx = sx - 0.5;
      let dy = sy - 0.5;
      if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
        dx = 0;
        dy = 1;
      }
      const len = Math.hypot(dx, dy) || 1;
      sx = 0.5 + (dx / len) * 2.0;
      sy = 0.5 + (dy / len) * 2.0;
    }

    const padX = 0.06;
    const padTop = 0.12;
    const padBot = 0.14;
    const onScreen =
      inFront && sx >= padX && sx <= 1 - padX && sy >= padTop && sy <= 1 - padBot;

    if (!onScreen) {
      let dx = sx - 0.5;
      let dy = sy - 0.5;
      if (Math.abs(dx) < 0.0001 && Math.abs(dy) < 0.0001) {
        dx = 0;
        dy = 1;
      }
      const halfW = 0.5 - padX;
      const topH = 0.5 - padTop;
      const botH = 0.5 - padBot;
      const scaleX = Math.abs(dx) > 0.0001 ? halfW / Math.abs(dx) : Infinity;
      const scaleY =
        dy < -0.0001 ? topH / Math.abs(dy) : dy > 0.0001 ? botH / Math.abs(dy) : Infinity;
      const s = Math.min(scaleX, scaleY);
      sx = 0.5 + dx * s;
      sy = 0.5 + dy * s;
      this.guideEdgeAngleDeg = THREE.MathUtils.radToDeg(Math.atan2(dy, dx));
    } else {
      this.guideEdgeAngleDeg = 0;
    }

    this.guideScreenX = THREE.MathUtils.clamp(sx, padX, 1 - padX);
    this.guideScreenY = THREE.MathUtils.clamp(sy, padTop, 1 - padBot);
    this.guideOnScreen = onScreen;
  }

  private buildSparkBurst(): void {
    const count = 42;
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) pos[i * 3 + 1] = -99999;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfde047,
      size: 1.5,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.sparkPos = pos;
    this.sparkVel = vel;
    this.sparkPoints = pts;
    this.root.add(pts);
  }

  private triggerSparks(origin: THREE.Vector3): void {
    if (!this.sparkPos || !this.sparkVel || !this.sparkPoints) return;
    const count = this.sparkPos.length / 3;
    for (let i = 0; i < count; i++) {
      this.sparkPos[i * 3] = origin.x;
      this.sparkPos[i * 3 + 1] = origin.y;
      this.sparkPos[i * 3 + 2] = origin.z;
      const a = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 14;
      this.sparkVel[i * 3] = Math.cos(a) * spd;
      this.sparkVel[i * 3 + 1] = 6 + Math.random() * 11;
      this.sparkVel[i * 3 + 2] = Math.sin(a) * spd;
    }
    this.sparkPoints.geometry.attributes.position.needsUpdate = true;
    this.sparkLife = 0.95;
    (this.sparkPoints.material as THREE.PointsMaterial).opacity = 0.95;
  }

  private savePlayerIfNeeded(pos: THREE.Vector3, yaw: number, inVehicle: boolean, speed: number): void {
    if (!this.savedState) {
      this.savedState = {
        pos: pos.clone(),
        yaw,
        inVehicle,
        speed,
      };
    }
  }

  public startStarTour(
    scene: THREE.Scene,
    world: PlanetDefinition,
    obstacles: ReadonlyArray<CourseObstacle>,
    groundHeightAt: (x: number, z: number) => number,
    maxPlayRadius: number,
    playerPos: THREE.Vector3,
    playerYaw: number,
    inVehicle: boolean,
    vehicleSpeed: number
  ): { spawnPos: THREE.Vector3; spawnYaw: number } {
    this.savePlayerIfNeeded(playerPos, playerYaw, inVehicle, vehicleSpeed);
    this.clearRoot();
    if (!this.root.parent) scene.add(this.root);

    this.activeMode = 'stars';
    this.starCollected = 0;
    this.tourDone = false;
    this.raceCountdown = null;
    this.raceFinished = false;
    this.raceStandings = [];

    this.buildSparkBurst();

    // Scenic 10-star guided loop around the planet (clear of pad, buildings & Earth lake)
    const rawPts: Array<[number, number]> = [
      [-18, 52],
      [-58, 74],
      [-108, 60],
      [-136, 12],
      [-130, -52],
      [-98, -112],
      [-32, -138],
      [34, -118],
      [48, -68],
      [26, 48],
    ];

    const starShape = createStarShape(2.6, 1.15, 5);
    const starGeo = new THREE.ExtrudeGeometry(starShape, {
      depth: 0.9,
      bevelEnabled: true,
      bevelThickness: 0.25,
      bevelSize: 0.22,
      bevelSegments: 2,
    });
    starGeo.center();

    const haloGeo = new THREE.TorusGeometry(3.4, 0.22, 10, 28);
    const beamGeo = new THREE.CylinderGeometry(0.45, 1.9, 68, 14, 1, true);
    beamGeo.translate(0, 34, 0);

    for (let i = 0; i < rawPts.length; i++) {
      const safe = this.pushClear(rawPts[i][0], rawPts[i][1], world, obstacles, maxPlayRadius);
      const gy = groundHeightAt(safe.x, safe.y);
      const g = new THREE.Group();
      g.position.set(safe.x, gy, safe.y);

      const starMat = new THREE.MeshStandardMaterial({
        color: i === 0 ? 0x22c55e : 0xfacc15,
        emissive: i === 0 ? 0x16a34a : 0xd97706,
        emissiveIntensity: i === 0 ? 1.45 : 0.3,
        roughness: 0.22,
        metalness: 0.45,
      });
      const starMesh = new THREE.Mesh(starGeo.clone(), starMat);
      starMesh.position.y = 3.6;
      g.add(starMesh);

      const haloMat = new THREE.MeshBasicMaterial({
        color: i === 0 ? 0x4ade80 : 0xfef08a,
        transparent: true,
        opacity: i === 0 ? 0.85 : 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const haloMesh = new THREE.Mesh(haloGeo.clone(), haloMat);
      haloMesh.position.y = 3.6;
      haloMesh.rotation.x = Math.PI / 2;
      g.add(haloMesh);

      const beamMat = new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        transparent: true,
        opacity: i === 0 ? 0.28 : 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const beamMesh = new THREE.Mesh(beamGeo.clone(), beamMat);
      beamMesh.visible = i === 0;
      g.add(beamMesh);

      this.root.add(g);
      this.tourStars.push({
        group: g,
        starMesh,
        haloMesh,
        beamMesh,
        pos: new THREE.Vector3(safe.x, gy + 3.6, safe.y),
        collected: false,
      });
    }
    starGeo.dispose();
    haloGeo.dispose();
    beamGeo.dispose();

    this.starTotal = this.tourStars.length;

    // Animated floating emerald guide dots gliding along the terrain toward the next green star
    const dotGeo = new THREE.SphereGeometry(0.62, 12, 10);
    for (let i = 0; i < 7; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const dot = new THREE.Mesh(dotGeo.clone(), mat);
      this.guideDots.push(dot);
      this.root.add(dot);
    }
    dotGeo.dispose();

    // Start player slightly before Star 1 facing right toward it!
    const first = this.tourStars[0].pos;
    const spawnX = 12;
    const spawnZ = 42;
    const spawnY = groundHeightAt(spawnX, spawnZ);
    const spawnYaw = Math.atan2(first.x - spawnX, first.z - spawnZ);
    return { spawnPos: new THREE.Vector3(spawnX, spawnY, spawnZ), spawnYaw };
  }

  public startRace(
    scene: THREE.Scene,
    world: PlanetDefinition,
    obstacles: ReadonlyArray<CourseObstacle>,
    groundHeightAt: (x: number, z: number) => number,
    maxPlayRadius: number,
    vehicleModel: THREE.Group | null,
    playerPos: THREE.Vector3,
    playerYaw: number,
    inVehicle: boolean,
    vehicleSpeed: number
  ): { spawnPos: THREE.Vector3; spawnYaw: number } {
    this.savePlayerIfNeeded(playerPos, playerYaw, inVehicle, vehicleSpeed);
    this.clearRoot();
    if (!this.root.parent) scene.add(this.root);

    this.activeMode = 'race';
    this.tourDone = false;
    this.raceFinished = false;
    this.playerRaceFinished = false;
    this.playerFinishTime = null;
    this.playerFinishOrder = null;
    this.finishOrderCounter = 0;
    this.raceWinnerName = null;
    this.raceWinnerColor = '#38bdf8';
    this.raceTimer = 0;
    this.raceCountdownTimer = 3.0;
    this.lastCountdownInt = 4;
    this.raceCountdown = 3;
    this.playerProgress = 0;
    this.playerRaceSegmentHint = 1;
    this.nextGateIdx = 1;
    this.racePosition = 1;

    // Grand ~1,040m full-planet perimeter circuit (clear of pad, NASA buildings, and Earth lake)
    const rawCourse: Array<[number, number]> = [
      [-14, 152],
      [-76, 156],
      [-136, 118],
      [-172, 54],
      [-176, -18],
      [-152, -92],
      [-98, -148],
      [-24, -172],
      [58, -162],
      [128, -120],
      [168, -62],
      [186, 12],
      [182, 82],
      [136, 136],
      [68, 156],
    ];
    this.raceWaypoints = rawCourse.map(([x, z]) =>
      this.pushClear(x, z, world, obstacles, maxPlayRadius)
    );
    this.raceCumDist = [0];
    let total = 0;
    for (let i = 1; i < this.raceWaypoints.length; i++) {
      total += this.raceWaypoints[i].distanceTo(this.raceWaypoints[i - 1]);
      this.raceCumDist.push(total);
    }
    this.raceTotalLen = Math.max(1, total);
    this.raceDistanceLeft = Math.round(this.raceTotalLen);
    this.raceProgress = 0;

    // Start line arch
    const s0 = this.raceWaypoints[0];
    const s1 = this.raceWaypoints[1];
    const startYaw = Math.atan2(s1.x - s0.x, s1.y - s0.y);
    this.buildArchGate(s0.x, s0.y, startYaw, groundHeightAt, false);

    // Intermediate checkpoint marker pylons (starting from Gate 1!)
    for (let i = 1; i < this.raceWaypoints.length - 1; i++) {
      const prev = this.raceWaypoints[i - 1];
      const curr = this.raceWaypoints[i];
      const next = this.raceWaypoints[i + 1];
      const yaw = Math.atan2(next.x - prev.x, next.y - prev.y);
      this.buildWaypointPosts(curr.x, curr.y, yaw, groundHeightAt);
    }

    // Checkered Finish Line Arch!
    const last = this.raceWaypoints[this.raceWaypoints.length - 1];
    const prevLast = this.raceWaypoints[this.raceWaypoints.length - 2];
    const finishYaw = Math.atan2(last.x - prevLast.x, last.y - prevLast.y);
    this.buildArchGate(last.x, last.y, finishYaw, groundHeightAt, true);

    // Build dense terrain-hugging glowing road ribbon across the entire course so hills never hide it!
    const ribbonSamples = 170;
    const roadPts: THREE.Vector3[] = [];
    const centerPts: THREE.Vector3[] = [];
    for (let i = 0; i <= ribbonSamples; i++) {
      const p = this.sampleCoursePoint(i / ribbonSamples);
      const gy = groundHeightAt(p.x, p.y);
      roadPts.push(new THREE.Vector3(p.x, gy + 0.9, p.y));
      centerPts.push(new THREE.Vector3(p.x, gy + 1.05, p.y));
    }
    const roadGeo = this.buildRibbonGeometry(roadPts, 3.2);
    const roadMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.raceRibbon = new THREE.Mesh(roadGeo, roadMat);
    this.root.add(this.raceRibbon);

    const centerGeo = this.buildRibbonGeometry(centerPts, 0.52);
    const centerMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.raceCenterRibbon = new THREE.Mesh(centerGeo, centerMat);
    this.root.add(this.raceCenterRibbon);

    // Raised pulsing marker beads floating cleanly above the terrain ribbon
    const dotGeo = new THREE.SphereGeometry(0.58, 10, 8);
    const dotCount = 38;
    for (let i = 0; i < dotCount; i++) {
      const p = this.sampleCoursePoint((i + 0.5) / dotCount);
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x4ade80 : 0xffffff,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const dot = new THREE.Mesh(dotGeo.clone(), mat);
      dot.position.set(p.x, groundHeightAt(p.x, p.y) + 1.85, p.y);
      this.guideDots.push(dot);
      this.root.add(dot);
    }
    dotGeo.dispose();

    // Right vector perpendicular to start line
    const rightX = Math.cos(startYaw);
    const rightZ = -Math.sin(startYaw);

    // Spawn 4 colorful AI rival cars cleanly alongside the player!
    RIVAL_SPECS.forEach((spec, idx) => {
      const carGroup = new THREE.Group();
      if (vehicleModel) {
        const clone = vehicleModel.clone(true);
        const tint = new THREE.Color(spec.colorNum);
        clone.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh || !mesh.material) return;
          const orig = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          if (orig && 'color' in orig) {
            const mat = (orig as THREE.MeshStandardMaterial).clone();
            mat.color.lerp(tint, 0.58);
            mesh.material = mat;
          }
        });
        carGroup.add(clone);
      } else {
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(3.2, 2.0, 5.2),
          new THREE.MeshStandardMaterial({ color: spec.colorNum, roughness: 0.4, metalness: 0.2 })
        );
        body.position.y = 1.0;
        carGroup.add(body);
      }

      // Bright colored roof beacon so every rival is unmistakable
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.65, 12, 10),
        new THREE.MeshBasicMaterial({ color: spec.colorNum })
      );
      beacon.position.set(0, 4.1, 0);
      carGroup.add(beacon);

      const cx = s0.x + rightX * spec.lane;
      const cz = s0.y + rightZ * spec.lane;
      const cy = groundHeightAt(cx, cz);
      carGroup.position.set(cx, cy, cz);
      carGroup.rotation.y = startYaw;
      this.root.add(carGroup);

      this.raceCars.push({
        name: spec.name,
        colorHex: spec.colorHex,
        colorNum: spec.colorNum,
        group: carGroup,
        pos: new THREE.Vector3(cx, cy, cz),
        yaw: startYaw,
        speed: 0,
        baseSpeedFactor: spec.speedFactor,
        laneOffset: spec.lane * 0.72,
        waypointIdx: 1,
        progress: 0,
        finished: false,
        finishTime: null,
        finishOrder: null,
        bobPhase: idx * 1.3,
      });
    });

    this.buildSparkBurst();
    this.updateStandings();

    return {
      spawnPos: new THREE.Vector3(s0.x, groundHeightAt(s0.x, s0.y), s0.y),
      spawnYaw: startYaw,
    };
  }

  private buildArchGate(
    x: number,
    z: number,
    yaw: number,
    groundHeightAt: (x: number, z: number) => number,
    isFinish: boolean
  ): void {
    const g = new THREE.Group();
    g.position.set(x, groundHeightAt(x, z), z);
    g.rotation.y = yaw;

    const halfWidth = 17.5;
    const height = 11.5;
    const pillarGeo = new THREE.CylinderGeometry(0.55, 0.72, height, 12);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: isFinish ? 0xf8fafc : 0x38bdf8,
      emissive: isFinish ? 0x10b981 : 0x0284c7,
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });

    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(pillarGeo.clone(), pillarMat.clone());
      p.position.set(side * halfWidth, height * 0.5, 0);
      g.add(p);

      // Vertical sky beacon on the finish line so you can see it from across the planet!
      if (isFinish) {
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.5, 1.4, 72, 12, 1, true),
          new THREE.MeshBasicMaterial({
            color: 0x34d399,
            transparent: true,
            opacity: 0.24,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        beam.position.set(side * halfWidth, height + 36, 0);
        g.add(beam);
      }
    }
    pillarGeo.dispose();

    const bannerGeo = new THREE.BoxGeometry(halfWidth * 2 + 1.4, 2.2, 0.55);
    let bannerMat: THREE.MeshBasicMaterial;
    if (isFinish) {
      const tex = createCheckeredTexture();
      this.disposableTextures.push(tex);
      bannerMat = new THREE.MeshBasicMaterial({ map: tex });
    } else {
      bannerMat = new THREE.MeshBasicMaterial({ color: 0x0ea5e9 });
    }
    const banner = new THREE.Mesh(bannerGeo, bannerMat);
    banner.position.set(0, height - 0.6, 0);
    g.add(banner);

    this.root.add(g);
  }

  private buildWaypointPosts(
    x: number,
    z: number,
    yaw: number,
    groundHeightAt: (x: number, z: number) => number
  ): void {
    // Sample ground height at EACH post's own world position so uneven hills never bury them!
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const halfSpan = 17.0;
    const postH = 11.5;
    const postGeo = new THREE.CylinderGeometry(0.38, 0.52, postH, 10);
    const orbGeo = new THREE.SphereGeometry(1.35, 14, 12);
    const orbs: THREE.Mesh[] = [];
    const posts: THREE.Mesh[] = [];

    for (const side of [-1, 1]) {
      const px = x + rightX * side * halfSpan;
      const pz = z + rightZ * side * halfSpan;
      const gy = groundHeightAt(px, pz);

      const post = new THREE.Mesh(
        postGeo.clone(),
        new THREE.MeshStandardMaterial({
          color: 0xe2e8f0,
          emissive: 0x0284c7,
          emissiveIntensity: 0.25,
          roughness: 0.35,
        })
      );
      post.position.set(px, gy + postH * 0.5 - 0.8, pz);
      this.root.add(post);
      posts.push(post);

      const orb = new THREE.Mesh(
        orbGeo.clone(),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      );
      orb.position.set(px, gy + postH + 0.4, pz);
      this.root.add(orb);
      orbs.push(orb);
    }
    postGeo.dispose();
    orbGeo.dispose();
    this.waypointPostGroups.push({ orbs, posts });
  }

  private sampleCoursePoint(t: number): THREE.Vector2 {
    const targetDist = THREE.MathUtils.clamp(t, 0, 1) * this.raceTotalLen;
    for (let i = 1; i < this.raceWaypoints.length; i++) {
      if (targetDist <= this.raceCumDist[i] || i === this.raceWaypoints.length - 1) {
        const segLen = Math.max(0.001, this.raceCumDist[i] - this.raceCumDist[i - 1]);
        const f = THREE.MathUtils.clamp((targetDist - this.raceCumDist[i - 1]) / segLen, 0, 1);
        return new THREE.Vector2().lerpVectors(this.raceWaypoints[i - 1], this.raceWaypoints[i], f);
      }
    }
    return this.raceWaypoints[0].clone();
  }

  private computeProgressSequential(
    x: number,
    z: number,
    segHint: number
  ): { progress: number; segIdx: number } {
    const startIdx = Math.max(1, segHint - 1);
    const endIdx = Math.min(this.raceWaypoints.length - 1, segHint + 2);
    let bestDistSq = Infinity;
    let bestArc = 0;
    let bestSeg = segHint;
    for (let i = startIdx; i <= endIdx; i++) {
      const a = this.raceWaypoints[i - 1];
      const b = this.raceWaypoints[i];
      const abx = b.x - a.x;
      const abz = b.y - a.y;
      const abLenSq = Math.max(0.0001, abx * abx + abz * abz);
      const t = THREE.MathUtils.clamp(((x - a.x) * abx + (z - a.y) * abz) / abLenSq, 0, 1);
      const px = a.x + abx * t;
      const pz = a.y + abz * t;
      const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestArc = this.raceCumDist[i - 1] + t * Math.sqrt(abLenSq);
        bestSeg = i;
      }
    }
    return {
      progress: THREE.MathUtils.clamp(bestArc / this.raceTotalLen, 0, 1),
      segIdx: bestSeg,
    };
  }

  private updateStandings(): void {
    const entries: SurfaceRaceStanding[] = [
      {
        name: 'You',
        colorHex: '#38bdf8',
        isPlayer: true,
        place: 1,
        finished: this.playerRaceFinished,
        finishTime: this.playerFinishTime,
      },
      ...this.raceCars.map((c) => ({
        name: c.name,
        colorHex: c.colorHex,
        isPlayer: false,
        place: 1,
        finished: c.finished,
        finishTime: c.finishTime,
      })),
    ];

    const scoreMap = new Map<string, number>();
    scoreMap.set('You', this.playerProgress);
    for (const c of this.raceCars) scoreMap.set(c.name, c.progress);

    const orderMap = new Map<string, number>();
    orderMap.set('You', this.playerFinishOrder ?? 999);
    for (const c of this.raceCars) orderMap.set(c.name, c.finishOrder ?? 999);

    entries.sort((a, b) => {
      if (a.finished && b.finished) {
        const oa = orderMap.get(a.name) ?? 999;
        const ob = orderMap.get(b.name) ?? 999;
        if (oa !== ob) return oa - ob;
        return (a.finishTime ?? 9999) - (b.finishTime ?? 9999);
      }
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return (scoreMap.get(b.name) ?? 0) - (scoreMap.get(a.name) ?? 0);
    });

    entries.forEach((e, idx) => {
      e.place = idx + 1;
      if (e.isPlayer) this.racePosition = e.place;
    });
    this.raceStandings = entries;
    if (this.raceFinished && entries.length > 0 && entries[0].finished) {
      this.raceWinnerName = entries[0].name;
      this.raceWinnerColor = entries[0].colorHex;
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerMaxSpd: number,
    isHover: boolean,
    groundHeightAt: (x: number, z: number) => number,
    callbacks: SurfaceGameCallbacks,
    playerYaw = 0
  ): void {
    if (this.activeMode === 'none') return;

    // Spark burst particles
    if (this.sparkLife > 0 && this.sparkPos && this.sparkVel && this.sparkPoints) {
      this.sparkLife = Math.max(0, this.sparkLife - dt);
      const count = this.sparkPos.length / 3;
      for (let i = 0; i < count; i++) {
        this.sparkPos[i * 3] += this.sparkVel[i * 3] * dt;
        this.sparkPos[i * 3 + 1] += this.sparkVel[i * 3 + 1] * dt;
        this.sparkPos[i * 3 + 2] += this.sparkVel[i * 3 + 2] * dt;
        this.sparkVel[i * 3 + 1] -= 18 * dt;
      }
      this.sparkPoints.geometry.attributes.position.needsUpdate = true;
      (this.sparkPoints.material as THREE.PointsMaterial).opacity = Math.max(0, this.sparkLife);
    }

    if (this.activeMode === 'stars') {
      const nextIdx = this.starCollected;
      for (let i = 0; i < this.tourStars.length; i++) {
        const s = this.tourStars[i];
        if (s.collected) continue;
        const isCurrent = i === nextIdx;
        s.starMesh.rotation.y += (isCurrent ? 2.6 : 0.9) * dt;
        s.starMesh.position.y = 3.6 + Math.sin(elapsed * (isCurrent ? 3.5 : 1.8) + i) * 0.55;
        s.haloMesh.position.y = s.starMesh.position.y;
        s.haloMesh.rotation.z -= dt * (isCurrent ? 2.2 : 0.8);
        s.beamMesh.visible = isCurrent;
        s.starMesh.scale.setScalar(isCurrent ? 1.2 + Math.sin(elapsed * 4.2) * 0.08 : 0.88);
        const sMat = s.starMesh.material as THREE.MeshStandardMaterial;
        sMat.color.setHex(isCurrent ? 0x22c55e : 0xfacc15);
        sMat.emissive.setHex(isCurrent ? 0x16a34a : 0xd97706);
        sMat.emissiveIntensity = isCurrent ? 1.45 : 0.25;
        const hMat = s.haloMesh.material as THREE.MeshBasicMaterial;
        hMat.color.setHex(isCurrent ? 0x4ade80 : 0xfef08a);
        hMat.opacity = isCurrent ? 0.86 : 0.14;
      }

      if (!this.tourDone && nextIdx < this.tourStars.length) {
        const activeStar = this.tourStars[nextIdx];
        this.updateGuideDirection(
          playerPos,
          playerYaw,
          activeStar.pos.x,
          activeStar.pos.y + 0.5,
          activeStar.pos.z,
          `Star ${nextIdx + 1}`
        );
        // Terrain-hugging glowing green ribbon + gliding pulse orbs straight to the next green star
        this.updateTourRibbon(playerPos, activeStar.pos, groundHeightAt, elapsed);
        for (let i = 0; i < this.guideDots.length; i++) {
          const frac = ((i + (elapsed * 0.85) % 1) / this.guideDots.length) * 0.9 + 0.07;
          const dx = THREE.MathUtils.lerp(playerPos.x, activeStar.pos.x, frac);
          const dz = THREE.MathUtils.lerp(playerPos.z, activeStar.pos.z, frac);
          const dy = groundHeightAt(dx, dz) + 1.85 + Math.sin(elapsed * 4 + i) * 0.28;
          this.guideDots[i].position.set(dx, dy, dz);
          this.guideDots[i].visible = true;
        }

        // Generous kid-friendly collection radius!
        const dist = Math.hypot(playerPos.x - activeStar.pos.x, playerPos.z - activeStar.pos.z);
        if (dist < 8.8) {
          activeStar.collected = true;
          activeStar.group.visible = false;
          this.triggerSparks(activeStar.pos);
          this.starCollected++;
          callbacks.onStarCollect(this.starCollected, this.starTotal);

          if (this.starCollected >= this.starTotal) {
            this.tourDone = true;
            this.guideActive = false;
            this.hasGuideTarget = false;
            if (this.tourRibbon) this.tourRibbon.visible = false;
            for (const d of this.guideDots) d.visible = false;
            callbacks.onTourComplete();
          }
        }
      } else {
        this.guideActive = false;
        this.hasGuideTarget = false;
        if (this.tourRibbon) this.tourRibbon.visible = false;
      }
      return;
    }

    if (this.activeMode === 'race') {
      // Animate race guide beads & center ribbon gently
      for (let i = 0; i < this.guideDots.length; i++) {
        const mat = this.guideDots[i].material as THREE.MeshBasicMaterial;
        mat.opacity = 0.45 + Math.sin(elapsed * 5.0 - i * 0.55) * 0.35;
      }
      if (this.raceCenterRibbon) {
        (this.raceCenterRibbon.material as THREE.MeshBasicMaterial).opacity =
          0.56 + Math.sin(elapsed * 3.8) * 0.16;
      }

      // Highlight the EXACT NEXT checkpoint gate in bright neon green & point screen marker right at it!
      const lastWpIdx = this.raceWaypoints.length - 1;
      if (!this.raceFinished && this.raceWaypoints.length > 1) {
        const targetWpIdx = Math.min(lastWpIdx, Math.max(1, this.nextGateIdx));
        // waypointPostGroups[0] corresponds to raceWaypoints[1]
        for (let gIdx = 0; gIdx < this.waypointPostGroups.length; gIdx++) {
          const wpIdx = gIdx + 1;
          const isNext = wpIdx === targetWpIdx;
          const wg = this.waypointPostGroups[gIdx];
          for (const orb of wg.orbs) {
            (orb.material as THREE.MeshBasicMaterial).color.setHex(isNext ? 0x4ade80 : 0x38bdf8);
            orb.scale.setScalar(isNext ? 1.35 + Math.sin(elapsed * 5.0) * 0.14 : 0.92);
          }
          for (const post of wg.posts) {
            const pMat = post.material as THREE.MeshStandardMaterial;
            pMat.emissive.setHex(isNext ? 0x22c55e : 0x0284c7);
            pMat.emissiveIntensity = isNext ? 0.95 : 0.22;
          }
        }
        const nextWp = this.raceWaypoints[targetWpIdx];
        const nextGy = groundHeightAt(nextWp.x, nextWp.y);
        const isLast = targetWpIdx === lastWpIdx;
        this.updateGuideDirection(
          playerPos,
          playerYaw,
          nextWp.x,
          nextGy + (isLast ? 8.5 : 6.0),
          nextWp.y,
          isLast ? 'Finish Line!' : `Gate ${targetWpIdx}`
        );
      } else {
        this.guideActive = false;
        this.hasGuideTarget = false;
      }

      // 3-2-1-GO start countdown
      if (this.raceCountdownTimer > 0) {
        this.raceCountdownTimer -= dt;
        const rem = Math.ceil(this.raceCountdownTimer);
        if (rem !== this.lastCountdownInt && rem > 0) {
          this.lastCountdownInt = rem;
          this.raceCountdown = rem;
          callbacks.onCountdownTick(rem);
        }
        if (this.raceCountdownTimer <= 0) {
          this.raceCountdown = null;
          callbacks.onCountdownTick(null);
        }
        return;
      }

      this.raceTimer += dt;

      // Update player progress sequentially along the circuit & check real finish line
      const pRes = this.computeProgressSequential(playerPos.x, playerPos.z, this.playerRaceSegmentHint);
      if (pRes.segIdx > this.playerRaceSegmentHint) {
        this.playerRaceSegmentHint = pRes.segIdx;
      }
      if (pRes.progress > this.playerProgress) {
        this.playerProgress = pRes.progress;
      }
      this.raceProgress = this.playerProgress;
      this.raceDistanceLeft = Math.max(0, Math.round((1 - this.playerProgress) * this.raceTotalLen));

      // Check passing through current green checkpoint gate -> spark burst + chime + advance!
      if (!this.playerRaceFinished && this.nextGateIdx < lastWpIdx) {
        const curGate = this.raceWaypoints[this.nextGateIdx];
        const gateDist = Math.hypot(playerPos.x - curGate.x, playerPos.z - curGate.y);
        const passedPlane = this.playerRaceSegmentHint > this.nextGateIdx;
        if (gateDist < 26 || passedPlane) {
          this.triggerSparks(new THREE.Vector3(curGate.x, groundHeightAt(curGate.x, curGate.y) + 5, curGate.y));
          callbacks.onGatePass?.(this.nextGateIdx, lastWpIdx);
          this.nextGateIdx++;
        }
      }

      const finishPt = this.raceWaypoints[lastWpIdx];
      const distFinish = Math.hypot(playerPos.x - finishPt.x, playerPos.z - finishPt.y);
      const nearEndSeg = this.playerRaceSegmentHint >= lastWpIdx - 1;
      if (!this.playerRaceFinished && (this.playerProgress >= 0.985 || (nearEndSeg && distFinish < 18.5))) {
        this.playerRaceFinished = true;
        this.playerProgress = 1;
        this.finishOrderCounter++;
        this.playerFinishOrder = this.finishOrderCounter;
        this.playerFinishTime = this.raceTimer;
        this.raceDistanceLeft = 0;
        this.triggerSparks(new THREE.Vector3(finishPt.x, groundHeightAt(finishPt.x, finishPt.y) + 4, finishPt.y));
        this.raceFinished = true;
        this.updateStandings();
        callbacks.onRaceFinish();
      }

      // Move 4 AI rival rovers smoothly along the course at competitive, close-to-player speed!
      for (const car of this.raceCars) {
        if (car.finished) {
          car.speed = THREE.MathUtils.damp(car.speed, 0, 3.0, dt);
          car.pos.x += Math.sin(car.yaw) * car.speed * dt;
          car.pos.z += Math.cos(car.yaw) * car.speed * dt;
          car.pos.y = groundHeightAt(car.pos.x, car.pos.z) + (isHover ? 0.5 + Math.sin(elapsed * 3.8 + car.bobPhase) * 0.16 : 0);
          car.group.position.copy(car.pos);
          continue;
        }

        const wp = this.raceWaypoints[Math.min(car.waypointIdx, lastWpIdx)];
        const prevWp = this.raceWaypoints[Math.max(0, car.waypointIdx - 1)];
        const segYaw = Math.atan2(wp.x - prevWp.x, wp.y - prevWp.y);
        const rx = Math.cos(segYaw);
        const rz = -Math.sin(segYaw);

        const targetX = wp.x + rx * car.laneOffset;
        const targetZ = wp.y + rz * car.laneOffset;
        const dx = targetX - car.pos.x;
        const dz = targetZ - car.pos.z;
        const dist = Math.hypot(dx, dz);

        const desiredYaw = Math.atan2(dx, dz);
        let diff = desiredYaw - car.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        car.yaw += THREE.MathUtils.clamp(diff, -2.8 * dt, 2.8 * dt);

        // Competitive rubber-banding: rivals stay close beside the player instead of falling behind
        const gap = this.playerProgress - car.progress;
        const rubberBand =
          gap < -0.02
            ? THREE.MathUtils.clamp(gap * 1.1, -0.16, -0.02)
            : THREE.MathUtils.clamp(gap * 1.35, 0.0, 0.22);
        const speedFactor = THREE.MathUtils.clamp(car.baseSpeedFactor + rubberBand, 0.62, 1.08);
        const desiredSpd = playerMaxSpd * speedFactor;
        car.speed = THREE.MathUtils.damp(car.speed, desiredSpd, 1.45, dt);

        car.pos.x += Math.sin(car.yaw) * car.speed * dt;
        car.pos.z += Math.cos(car.yaw) * car.speed * dt;
        const gy = groundHeightAt(car.pos.x, car.pos.z);
        car.pos.y = gy + (isHover ? 0.5 + Math.sin(elapsed * 3.8 + car.bobPhase) * 0.16 : 0);
        car.group.position.copy(car.pos);
        car.group.rotation.y = car.yaw;

        const cRes = this.computeProgressSequential(car.pos.x, car.pos.z, car.waypointIdx);
        car.progress = Math.max(car.progress, cRes.progress);

        // IMPORTANT: Advance waypoint OR check actual distance to finish line (never reuse stale dist!)
        if (car.waypointIdx < lastWpIdx) {
          if (dist < 16) car.waypointIdx++;
        } else {
          const rivalFinishDist = Math.hypot(car.pos.x - finishPt.x, car.pos.z - finishPt.y);
          if (rivalFinishDist < 18.5 || car.progress >= 0.992) {
            car.finished = true;
            car.progress = 1;
            this.finishOrderCounter++;
            car.finishOrder = this.finishOrderCounter;
            car.finishTime = this.raceTimer;
          }
        }
      }

      this.updateStandings();
    }
  }

  public stop(scene: THREE.Scene): {
    pos: THREE.Vector3;
    yaw: number;
    inVehicle: boolean;
    speed: number;
  } | null {
    this.activeMode = 'none';
    this.guideActive = false;
    this.raceCountdown = null;
    this.raceFinished = false;
    this.tourDone = false;
    this.clearRoot();
    if (this.root.parent === scene) {
      scene.remove(this.root);
    }
    const restored = this.savedState;
    this.savedState = null;
    return restored;
  }

  public dispose(): void {
    this.activeMode = 'none';
    this.guideActive = false;
    this.clearRoot();
    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
    this.savedState = null;
  }
}
