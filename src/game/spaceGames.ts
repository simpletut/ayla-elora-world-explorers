import * as THREE from 'three';
import { PlanetId, SpaceGameKind, SurfaceRaceStanding } from './types';
import { SUN_RADIUS } from './worldDefinitions';

export interface SpacePlanetAnchor {
  id: PlanetId;
  name: string;
  radius: number;
  worldPos: THREE.Vector3;
}

interface SpaceHoop {
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  innerMesh: THREE.Mesh;
  planetName: string;
  pos: THREE.Vector3;
  passed: boolean;
}

interface SpaceRivalShip {
  name: string;
  colorHex: string;
  colorNum: number;
  group: THREE.Group;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  speed: number;
  baseSpeedFactor: number;
  laneX: number;
  laneY: number;
  waypointIdx: number;
  progress: number;
  finished: boolean;
  finishTime: number | null;
  finishOrder: number | null;
}

export interface SpaceGameCallbacks {
  onHoopPass: (collected: number, total: number) => void;
  onGatePass?: (passed: number, total: number) => void;
  onTourComplete: () => void;
  onCountdownTick: (value: number | null) => void;
  onRaceFinish: () => void;
}

function createCheckeredBannerTexture(): THREE.CanvasTexture {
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

const RIVAL_SHIPS: Array<{
  name: string;
  colorHex: string;
  colorNum: number;
  speedFactor: number;
  laneX: number;
  laneY: number;
}> = [
  { name: 'Red Comet', colorHex: '#ef4444', colorNum: 0xef4444, speedFactor: 0.72, laneX: -62, laneY: 16 },
  { name: 'Sky Bolt', colorHex: '#38bdf8', colorNum: 0x38bdf8, speedFactor: 0.77, laneX: -32, laneY: -14 },
  { name: 'Mint Zoom', colorHex: '#22c55e', colorNum: 0x22c55e, speedFactor: 0.82, laneX: 32, laneY: 14 },
  { name: 'Sun Spark', colorHex: '#f59e0b', colorNum: 0xf59e0b, speedFactor: 0.87, laneX: 62, laneY: -16 },
];

const TOUR_ORDER: PlanetId[] = [
  'earth',
  'moon',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
  'pluto',
  'venus',
  'mercury',
];

const _dir = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _lookMat = new THREE.Matrix4();
const _targetQuat = new THREE.Quaternion();

export class SpaceGamesController {
  public activeMode: Exclude<SpaceGameKind, 'asteroids'> = 'none';

  // Hoop Tour state
  public hoopCollected = 0;
  public hoopTotal = 10;
  public nextHoopPlanet = 'Earth';
  public tourDone = false;

  // Space Race state
  public racePosition = 1;
  public raceTotalShips = 5;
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
  private hoops: SpaceHoop[] = [];
  private raceGates: Array<{ ring: THREE.Mesh; isFinish: boolean; baseScale: number }> = [];
  private guideDots: THREE.Mesh[] = [];
  private hoopTether: THREE.Line | null = null;
  private raceTube: THREE.Mesh | null = null;
  private sparkPoints: THREE.Points | null = null;
  private sparkPos: Float32Array | null = null;
  private sparkVel: Float32Array | null = null;
  private sparkLife = 0;

  private raceWaypoints: THREE.Vector3[] = [];
  private raceCumDist: number[] = [];
  private raceTotalLen = 1;
  private rivals: SpaceRivalShip[] = [];
  private raceTimer = 0;
  private raceCountdownTimer = 0;
  private lastCountdownInt = 4;
  private playerFinished = false;
  private playerFinishTime: number | null = null;
  private playerFinishOrder: number | null = null;
  private finishOrderCounter = 0;
  private playerProgress = 0;
  private playerSegHint = 1;
  private nextGateIdx = 1;
  private disposableTextures: THREE.Texture[] = [];

  constructor() {
    this.root.name = 'space_games_root';
  }

  public isActive(): boolean {
    return this.activeMode !== 'none';
  }

  public isHoldingStart(): boolean {
    return this.activeMode === 'race' && this.raceCountdown !== null && this.raceCountdown > 0;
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
      } else if ((obj as THREE.Line).isLine) {
        const line = obj as THREE.Line;
        line.geometry?.dispose();
        (line.material as THREE.Material)?.dispose();
      }
    });
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    this.disposableTextures.forEach((t) => t.dispose());
    this.disposableTextures = [];
    this.hoops = [];
    this.raceGates = [];
    this.guideDots = [];
    this.hoopTether = null;
    this.raceTube = null;
    this.rivals = [];
    this.sparkPoints = null;
    this.sparkPos = null;
    this.sparkVel = null;
    this.sparkLife = 0;
  }

  private updateHoopTether(shipPos: THREE.Vector3, targetPos: THREE.Vector3, elapsed: number): void {
    if (!this.hoopTether) {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]);
      const mat = new THREE.LineBasicMaterial({
        color: 0x4ade80,
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.hoopTether = new THREE.Line(geo, mat);
      this.hoopTether.frustumCulled = false;
      this.root.add(this.hoopTether);
    }
    const dist = shipPos.distanceTo(targetPos);
    const startOffset = Math.min(18, dist * 0.25);
    const dir = _dir.subVectors(targetPos, shipPos).normalize();
    const arr = (this.hoopTether.geometry.getAttribute('position') as THREE.BufferAttribute)
      .array as Float32Array;
    arr[0] = shipPos.x + dir.x * startOffset;
    arr[1] = shipPos.y + dir.y * startOffset;
    arr[2] = shipPos.z + dir.z * startOffset;
    arr[3] = targetPos.x;
    arr[4] = targetPos.y;
    arr[5] = targetPos.z;
    this.hoopTether.geometry.getAttribute('position').needsUpdate = true;
    this.hoopTether.visible = dist > 32;
    (this.hoopTether.material as THREE.LineBasicMaterial).opacity =
      0.32 + Math.sin(elapsed * 4.2) * 0.14;
  }

  private updateGuideDirection(
    shipPos: THREE.Vector3,
    targetPos: THREE.Vector3,
    label: string,
    camera?: THREE.PerspectiveCamera
  ): void {
    const toTarget = _dir.subVectors(targetPos, shipPos);
    const dist = toTarget.length();
    this.guideActive = true;
    this.guideLabel = label;
    this.guideDistance = Math.max(0, Math.round(dist));

    if (camera) {
      camera.updateMatrixWorld();
      const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
      const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const rightDot = toTarget.dot(camRight);
      const upDot = toTarget.dot(camUp);
      const fwdDot = toTarget.dot(camFwd);
      const angleDeg =
        fwdDot < -dist * 0.35
          ? rightDot >= 0
            ? 145
            : -145
          : THREE.MathUtils.radToDeg(
              Math.atan2(rightDot, Math.max(0.001, Math.abs(fwdDot) * 0.35 + upDot))
            );
      this.guideAngleDeg = THREE.MathUtils.clamp(angleDeg, -180, 180);

      if (fwdDot < -dist * 0.35) this.guideHint = 'TURN AROUND';
      else if (Math.abs(rightDot) < dist * 0.22 && Math.abs(upDot) < dist * 0.22)
        this.guideHint = 'AHEAD';
      else if (Math.abs(rightDot) >= Math.abs(upDot))
        this.guideHint = rightDot < 0 ? 'LEFT' : 'RIGHT';
      else this.guideHint = upDot > 0 ? 'UP' : 'DOWN';

      // Exact screen-space reticle / edge-of-screen chevron projection
      const projected = targetPos.clone().project(camera);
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
      const padBot = 0.16;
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
  }

  private buildSparkBurst(): void {
    const count = 64;
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) pos[i * 3 + 1] = -99999;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfde047,
      size: 3.6,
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
      const el = (Math.random() - 0.5) * Math.PI;
      const spd = 24 + Math.random() * 58;
      this.sparkVel[i * 3] = Math.cos(el) * Math.cos(a) * spd;
      this.sparkVel[i * 3 + 1] = Math.sin(el) * spd;
      this.sparkVel[i * 3 + 2] = Math.cos(el) * Math.sin(a) * spd;
    }
    this.sparkPoints.geometry.attributes.position.needsUpdate = true;
    this.sparkLife = 1.1;
    (this.sparkPoints.material as THREE.PointsMaterial).opacity = 0.95;
  }

  private safeAvoidSun(p: THREE.Vector3): THREE.Vector3 {
    const minD = SUN_RADIUS + 62;
    if (p.length() < minD) {
      if (p.lengthSq() < 1) p.set(0, 0, minD);
      else p.setLength(minD);
    }
    return p;
  }

  public startHoopTour(
    scene: THREE.Scene,
    planets: Map<PlanetId, SpacePlanetAnchor>
  ): { spawnPos: THREE.Vector3; yaw: number; pitch: number } {
    this.clearRoot();
    this.root.visible = true;
    if (!this.root.parent) scene.add(this.root);

    this.activeMode = 'hoops';
    this.hoopCollected = 0;
    this.tourDone = false;
    this.raceCountdown = null;
    this.raceFinished = false;
    this.raceStandings = [];
    this.buildSparkBurst();

    // Build 10 giant scenic hoops right alongside the real planets in solar-system order!
    const hoopCoords: Array<{ pos: THREE.Vector3; planetName: string }> = [];
    for (let i = 0; i < TOUR_ORDER.length; i++) {
      const id = TOUR_ORDER[i];
      const p = planets.get(id);
      if (!p) continue;
      // Offset hoop outward/upward from the planet so flying through gives a stunning close-up fly-by
      const radial = p.worldPos.clone().normalize();
      if (radial.lengthSq() < 0.01) radial.set(1, 0, 0);
      const standOff = Math.max(46, p.radius * 2.4 + 26);
      const yLift = i % 2 === 0 ? 18 : -14;
      const hPos = p.worldPos.clone().addScaledVector(radial, standOff);
      hPos.y += yLift;
      this.safeAvoidSun(hPos);
      hoopCoords.push({ pos: hPos, planetName: p.name });
    }

    const outerGeo = new THREE.TorusGeometry(24, 1.5, 14, 48);
    const innerGeo = new THREE.TorusGeometry(19.5, 0.55, 10, 40);

    for (let i = 0; i < hoopCoords.length; i++) {
      const curr = hoopCoords[i];
      const next = hoopCoords[(i + 1) % hoopCoords.length];
      const g = new THREE.Group();
      g.position.copy(curr.pos);
      g.lookAt(next.pos);

      const isFirst = i === 0;
      const ringMat = new THREE.MeshStandardMaterial({
        color: isFirst ? 0x22c55e : 0x38bdf8,
        emissive: isFirst ? 0x16a34a : 0x0284c7,
        emissiveIntensity: isFirst ? 1.45 : 0.32,
        roughness: 0.25,
        metalness: 0.45,
      });
      const ringMesh = new THREE.Mesh(outerGeo.clone(), ringMat);
      g.add(ringMesh);

      const innerMat = new THREE.MeshBasicMaterial({
        color: isFirst ? 0x4ade80 : 0x7dd3fc,
        transparent: true,
        opacity: isFirst ? 0.9 : 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const innerMesh = new THREE.Mesh(innerGeo.clone(), innerMat);
      g.add(innerMesh);

      this.root.add(g);
      this.hoops.push({
        group: g,
        ringMesh,
        innerMesh,
        planetName: curr.planetName,
        pos: curr.pos.clone(),
        passed: false,
      });
    }
    outerGeo.dispose();
    innerGeo.dispose();

    this.hoopTotal = this.hoops.length;
    this.nextHoopPlanet = this.hoops[0]?.planetName ?? 'Space';

    // Sleek small emerald pulse orbs gliding cleanly toward the next green hoop
    const dotGeo = new THREE.SphereGeometry(1.15, 10, 8);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const dot = new THREE.Mesh(dotGeo.clone(), mat);
      this.guideDots.push(dot);
      this.root.add(dot);
    }
    dotGeo.dispose();

    // Place ship cleanly looking straight into Hoop 1 (Earth overlook!)
    const h0 = this.hoops[0].pos;
    const h1 = this.hoops[1]?.pos ?? new THREE.Vector3(0, 0, h0.z + 100);
    const approachDir = new THREE.Vector3().subVectors(h0, h1).normalize();
    const spawnPos = h0.clone().addScaledVector(approachDir, 115);
    this.safeAvoidSun(spawnPos);
    const toH0 = new THREE.Vector3().subVectors(h0, spawnPos).normalize();
    const yaw = Math.atan2(toH0.x, toH0.z);
    const pitch = Math.asin(THREE.MathUtils.clamp(toH0.y, -0.85, 0.85));
    return { spawnPos, yaw, pitch };
  }

  public startSpaceRace(
    scene: THREE.Scene,
    shipTemplate: THREE.Object3D | null
  ): { spawnPos: THREE.Vector3; yaw: number; pitch: number } {
    this.clearRoot();
    this.root.visible = true;
    if (!this.root.parent) scene.add(this.root);

    this.activeMode = 'race';
    this.tourDone = false;
    this.raceFinished = false;
    this.playerFinished = false;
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
    this.playerSegHint = 1;
    this.nextGateIdx = 1;
    this.racePosition = 1;
    this.buildSparkBurst();

    // Grand ~7,200 u sweeping 3D solar-system circuit well clear of the Sun!
    const rawWps: Array<[number, number, number]> = [
      [420, 35, -360],
      [760, 80, 120],
      [860, 20, 720],
      [460, -45, 1140],
      [-160, 40, 1220],
      [-760, 95, 920],
      [-1100, 30, 340],
      [-1060, -40, -360],
      [-720, 55, -940],
      [-140, 85, -1120],
      [480, 25, -980],
      [960, 40, -640],
    ];
    this.raceWaypoints = rawWps.map(([x, y, z]) => this.safeAvoidSun(new THREE.Vector3(x, y, z)));
    this.raceCumDist = [0];
    let total = 0;
    for (let i = 1; i < this.raceWaypoints.length; i++) {
      total += this.raceWaypoints[i].distanceTo(this.raceWaypoints[i - 1]);
      this.raceCumDist.push(total);
    }
    this.raceTotalLen = Math.max(1, total);
    this.raceDistanceLeft = Math.round(this.raceTotalLen);
    this.raceProgress = 0;

    // Start Ring
    this.buildSpaceGate(this.raceWaypoints[0], this.raceWaypoints[1], false);

    // Intermediate course rings
    for (let i = 1; i < this.raceWaypoints.length - 1; i++) {
      this.buildSpaceGate(this.raceWaypoints[i], this.raceWaypoints[i + 1], false);
    }

    // Giant Checkered Finish Line Arch / Ring!
    const last = this.raceWaypoints[this.raceWaypoints.length - 1];
    const prevLast = this.raceWaypoints[this.raceWaypoints.length - 2];
    const finishForward = new THREE.Vector3().subVectors(last, prevLast).normalize();
    this.buildSpaceGate(last, last.clone().add(finishForward), true);

    // Sleek continuous glowing racing ribbon curving cleanly through every gate
    const curve = new THREE.CatmullRomCurve3(this.raceWaypoints);
    const tubeGeo = new THREE.TubeGeometry(curve, 120, 1.35, 6, false);
    const tubeMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.raceTube = new THREE.Mesh(tubeGeo, tubeMat);
    this.root.add(this.raceTube);

    // Crisp pulsing emerald/white guide pips tracing the grand 3D race path
    const dotGeo = new THREE.SphereGeometry(1.7, 10, 8);
    const dotCount = 46;
    for (let i = 0; i < dotCount; i++) {
      const p = this.sampleCoursePoint((i + 0.5) / dotCount);
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x4ade80 : 0xffffff,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const dot = new THREE.Mesh(dotGeo.clone(), mat);
      dot.position.copy(p);
      this.guideDots.push(dot);
      this.root.add(dot);
    }
    dotGeo.dispose();

    // Compute starting frame
    const s0 = this.raceWaypoints[0];
    const s1 = this.raceWaypoints[1];
    const fwd = new THREE.Vector3().subVectors(s1, s0).normalize();
    const right = new THREE.Vector3().crossVectors(_upVec, fwd).normalize();
    const startYaw = Math.atan2(fwd.x, fwd.z);
    const startPitch = Math.asin(THREE.MathUtils.clamp(fwd.y, -0.85, 0.85));

    // Spawn 4 colorful AI rival spaceships lined up beside the player!
    RIVAL_SHIPS.forEach((spec) => {
      const g = new THREE.Group();
      if (shipTemplate) {
        const clone = shipTemplate.clone(true);
        const tint = new THREE.Color(spec.colorNum);
        clone.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh || !mesh.material) return;
          const orig = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          if (orig && 'color' in orig) {
            const m = (orig as THREE.MeshStandardMaterial).clone();
            m.color.lerp(tint, 0.6);
            mesh.material = m;
          }
        });
        g.add(clone);
      } else {
        const body = new THREE.Mesh(
          new THREE.ConeGeometry(2.2, 12, 10),
          new THREE.MeshStandardMaterial({ color: spec.colorNum, roughness: 0.35, metalness: 0.4 })
        );
        body.rotation.x = Math.PI / 2;
        g.add(body);
      }

      // Bright colored exhaust glow cone + beacon halo so every rival ship pops against black space
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(1.8, 9.5, 10),
        new THREE.MeshBasicMaterial({
          color: spec.colorNum,
          transparent: true,
          opacity: 0.82,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      flame.rotation.x = -Math.PI / 2;
      flame.position.z = -9.5;
      g.add(flame);

      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(1.5, 10, 8),
        new THREE.MeshBasicMaterial({ color: spec.colorNum })
      );
      beacon.position.y = 4.6;
      g.add(beacon);

      const pos = s0
        .clone()
        .addScaledVector(right, spec.laneX)
        .add(new THREE.Vector3(0, spec.laneY, 0));
      g.position.copy(pos);
      g.lookAt(pos.clone().add(fwd));
      this.root.add(g);

      this.rivals.push({
        name: spec.name,
        colorHex: spec.colorHex,
        colorNum: spec.colorNum,
        group: g,
        pos,
        quat: g.quaternion.clone(),
        speed: 0,
        baseSpeedFactor: spec.speedFactor,
        laneX: spec.laneX,
        laneY: spec.laneY,
        waypointIdx: 1,
        progress: 0,
        finished: false,
        finishTime: null,
        finishOrder: null,
      });
    });

    this.updateStandings();
    return { spawnPos: s0.clone(), yaw: startYaw, pitch: startPitch };
  }

  private buildSpaceGate(pos: THREE.Vector3, lookTarget: THREE.Vector3, isFinish: boolean): void {
    const g = new THREE.Group();
    g.position.copy(pos);
    g.lookAt(lookTarget);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(isFinish ? 54 : 44, isFinish ? 2.6 : 1.75, 14, 56),
      new THREE.MeshStandardMaterial({
        color: isFinish ? 0x34d399 : 0x38bdf8,
        emissive: isFinish ? 0x10b981 : 0x0284c7,
        emissiveIntensity: isFinish ? 1.0 : 0.35,
        roughness: 0.3,
      })
    );
    g.add(ring);
    this.raceGates.push({ ring, isFinish, baseScale: 1 });

    if (isFinish) {
      const tex = createCheckeredBannerTexture();
      this.disposableTextures.push(tex);
      const banner = new THREE.Mesh(
        new THREE.BoxGeometry(104, 10.5, 1.5),
        new THREE.MeshBasicMaterial({ map: tex })
      );
      banner.position.set(0, 56, 0);
      g.add(banner);

      // Tall glowing emerald skyward beacon pillars on finish line
      for (const side of [-1, 1]) {
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(1.5, 3.0, 210, 12, 1, true),
          new THREE.MeshBasicMaterial({
            color: 0x34d399,
            transparent: true,
            opacity: 0.28,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        pillar.position.set(side * 54, 0, 0);
        g.add(pillar);
      }
    }

    this.root.add(g);
  }

  private sampleCoursePoint(t: number): THREE.Vector3 {
    const target = THREE.MathUtils.clamp(t, 0, 1) * this.raceTotalLen;
    for (let i = 1; i < this.raceWaypoints.length; i++) {
      if (target <= this.raceCumDist[i] || i === this.raceWaypoints.length - 1) {
        const segLen = Math.max(0.001, this.raceCumDist[i] - this.raceCumDist[i - 1]);
        const f = THREE.MathUtils.clamp((target - this.raceCumDist[i - 1]) / segLen, 0, 1);
        return new THREE.Vector3().lerpVectors(this.raceWaypoints[i - 1], this.raceWaypoints[i], f);
      }
    }
    return this.raceWaypoints[0].clone();
  }

  private computeProgressSequential(
    pos: THREE.Vector3,
    segHint: number
  ): { progress: number; segIdx: number } {
    const startIdx = Math.max(1, segHint - 1);
    const endIdx = Math.min(this.raceWaypoints.length - 1, segHint + 2);
    let bestSq = Infinity;
    let bestArc = 0;
    let bestSeg = segHint;
    const ab = new THREE.Vector3();
    const ap = new THREE.Vector3();
    const proj = new THREE.Vector3();
    for (let i = startIdx; i <= endIdx; i++) {
      const a = this.raceWaypoints[i - 1];
      const b = this.raceWaypoints[i];
      ab.subVectors(b, a);
      const lenSq = Math.max(0.0001, ab.lengthSq());
      ap.subVectors(pos, a);
      const t = THREE.MathUtils.clamp(ap.dot(ab) / lenSq, 0, 1);
      proj.copy(a).addScaledVector(ab, t);
      const dSq = pos.distanceToSquared(proj);
      if (dSq < bestSq) {
        bestSq = dSq;
        bestArc = this.raceCumDist[i - 1] + t * Math.sqrt(lenSq);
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
        finished: this.playerFinished,
        finishTime: this.playerFinishTime,
      },
      ...this.rivals.map((r) => ({
        name: r.name,
        colorHex: r.colorHex,
        isPlayer: false,
        place: 1,
        finished: r.finished,
        finishTime: r.finishTime,
      })),
    ];
    const progMap = new Map<string, number>();
    progMap.set('You', this.playerProgress);
    for (const r of this.rivals) progMap.set(r.name, r.progress);

    const orderMap = new Map<string, number>();
    orderMap.set('You', this.playerFinishOrder ?? 999);
    for (const r of this.rivals) orderMap.set(r.name, r.finishOrder ?? 999);

    entries.sort((a, b) => {
      if (a.finished && b.finished) {
        const oa = orderMap.get(a.name) ?? 999;
        const ob = orderMap.get(b.name) ?? 999;
        if (oa !== ob) return oa - ob;
        return (a.finishTime ?? 9999) - (b.finishTime ?? 9999);
      }
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return (progMap.get(b.name) ?? 0) - (progMap.get(a.name) ?? 0);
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
    shipPos: THREE.Vector3,
    playerBaseMaxSpeed: number,
    callbacks: SpaceGameCallbacks,
    camera?: THREE.PerspectiveCamera
  ): void {
    if (this.activeMode === 'none') return;

    // Spark burst update
    if (this.sparkLife > 0 && this.sparkPos && this.sparkVel && this.sparkPoints) {
      this.sparkLife = Math.max(0, this.sparkLife - dt);
      const count = this.sparkPos.length / 3;
      for (let i = 0; i < count; i++) {
        this.sparkPos[i * 3] += this.sparkVel[i * 3] * dt;
        this.sparkPos[i * 3 + 1] += this.sparkVel[i * 3 + 1] * dt;
        this.sparkPos[i * 3 + 2] += this.sparkVel[i * 3 + 2] * dt;
      }
      this.sparkPoints.geometry.attributes.position.needsUpdate = true;
      (this.sparkPoints.material as THREE.PointsMaterial).opacity = Math.max(0, this.sparkLife);
    }

    if (this.activeMode === 'hoops') {
      const nextIdx = this.hoopCollected;
      for (let i = 0; i < this.hoops.length; i++) {
        const h = this.hoops[i];
        if (h.passed) continue;
        const isCurrent = i === nextIdx;
        h.innerMesh.rotation.z += (isCurrent ? 2.0 : 0.45) * dt;
        const pulse = isCurrent ? 1.04 + Math.sin(elapsed * 4.0) * 0.06 : 0.92;
        h.group.scale.setScalar(pulse);
        const rMat = h.ringMesh.material as THREE.MeshStandardMaterial;
        rMat.color.setHex(isCurrent ? 0x22c55e : 0x38bdf8);
        rMat.emissive.setHex(isCurrent ? 0x16a34a : 0x0284c7);
        rMat.emissiveIntensity = isCurrent ? 1.5 : 0.28;
        const iMat = h.innerMesh.material as THREE.MeshBasicMaterial;
        iMat.color.setHex(isCurrent ? 0x4ade80 : 0x7dd3fc);
        iMat.opacity = isCurrent ? 0.9 : 0.14;
      }

      if (!this.tourDone && nextIdx < this.hoops.length) {
        const active = this.hoops[nextIdx];
        this.nextHoopPlanet = active.planetName;
        this.updateGuideDirection(shipPos, active.pos, `${active.planetName} Hoop`, camera);
        this.updateHoopTether(shipPos, active.pos, elapsed);
        for (let i = 0; i < this.guideDots.length; i++) {
          const frac = ((i + (elapsed * 0.72) % 1) / this.guideDots.length) * 0.88 + 0.08;
          this.guideDots[i].position.lerpVectors(shipPos, active.pos, frac);
          this.guideDots[i].visible = true;
        }

        // Generous hoop fly-through check!
        if (shipPos.distanceTo(active.pos) < 30) {
          active.passed = true;
          active.group.visible = false;
          this.triggerSparks(active.pos);
          this.hoopCollected++;
          callbacks.onHoopPass(this.hoopCollected, this.hoopTotal);
          if (this.hoopCollected >= this.hoopTotal) {
            this.tourDone = true;
            this.guideActive = false;
            if (this.hoopTether) this.hoopTether.visible = false;
            for (const d of this.guideDots) d.visible = false;
            for (const h of this.hoops) h.group.visible = false;
            callbacks.onTourComplete();
          } else {
            this.nextHoopPlanet = this.hoops[this.hoopCollected].planetName;
          }
        }
      } else {
        this.guideActive = false;
        if (this.hoopTether) this.hoopTether.visible = false;
      }
      return;
    }

    if (this.activeMode === 'race') {
      for (let i = 0; i < this.guideDots.length; i++) {
        (this.guideDots[i].material as THREE.MeshBasicMaterial).opacity =
          0.45 + Math.sin(elapsed * 4.8 - i * 0.45) * 0.35;
      }
      if (this.raceTube) {
        (this.raceTube.material as THREE.MeshBasicMaterial).opacity =
          0.22 + Math.sin(elapsed * 3.0) * 0.07;
      }

      // Highlight the EXACT NEXT gate you are flying toward in bright neon green!
      const lastWpIdx = this.raceWaypoints.length - 1;
      if (!this.raceFinished && this.raceWaypoints.length > 1) {
        const targetWpIdx = Math.min(lastWpIdx, Math.max(1, this.nextGateIdx));
        for (let i = 0; i < this.raceGates.length; i++) {
          const gate = this.raceGates[i];
          const isNext = i === targetWpIdx;
          const rMat = gate.ring.material as THREE.MeshStandardMaterial;
          if (gate.isFinish) {
            rMat.color.setHex(0x34d399);
            rMat.emissive.setHex(0x10b981);
            rMat.emissiveIntensity = isNext ? 1.55 : 0.95;
          } else {
            rMat.color.setHex(isNext ? 0x22c55e : 0x38bdf8);
            rMat.emissive.setHex(isNext ? 0x16a34a : 0x0284c7);
            rMat.emissiveIntensity = isNext ? 1.55 : 0.28;
          }
          gate.ring.scale.setScalar(
            isNext ? 1.06 + Math.sin(elapsed * 4.2) * 0.06 : 0.96
          );
        }
        const nextWp = this.raceWaypoints[targetWpIdx];
        const isLast = targetWpIdx === lastWpIdx;
        this.updateGuideDirection(
          shipPos,
          nextWp,
          isLast ? 'Finish Line!' : `Gate ${targetWpIdx}`,
          camera
        );
      } else {
        this.guideActive = false;
      }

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
      const pRes = this.computeProgressSequential(shipPos, this.playerSegHint);
      if (pRes.segIdx > this.playerSegHint) this.playerSegHint = pRes.segIdx;
      if (pRes.progress > this.playerProgress) this.playerProgress = pRes.progress;
      this.raceProgress = this.playerProgress;
      this.raceDistanceLeft = Math.max(0, Math.round((1 - this.playerProgress) * this.raceTotalLen));

      // Check passing through the current green race gate -> spark burst + cheerful success chime + advance green highlight!
      if (!this.playerFinished && this.nextGateIdx < lastWpIdx) {
        const curGate = this.raceWaypoints[this.nextGateIdx];
        const gateDist = shipPos.distanceTo(curGate);
        const passedPlane = this.playerSegHint > this.nextGateIdx;
        if (gateDist < 68 || passedPlane) {
          this.triggerSparks(curGate);
          callbacks.onGatePass?.(this.nextGateIdx, lastWpIdx);
          this.nextGateIdx++;
        }
      }

      const finishPos = this.raceWaypoints[lastWpIdx];
      const nearEndSeg = this.playerSegHint >= lastWpIdx - 1;
      if (!this.playerFinished && (this.playerProgress >= 0.985 || (nearEndSeg && shipPos.distanceTo(finishPos) < 62))) {
        this.playerFinished = true;
        this.playerProgress = 1;
        this.finishOrderCounter++;
        this.playerFinishOrder = this.finishOrderCounter;
        this.playerFinishTime = this.raceTimer;
        this.raceDistanceLeft = 0;
        this.triggerSparks(finishPos);
        this.raceFinished = true;
        this.updateStandings();
        callbacks.onRaceFinish();
      }

      // Move 4 AI rival spaceships smoothly in 3D at exciting, close-to-player speed!
      for (const r of this.rivals) {
        if (r.finished) {
          r.speed = THREE.MathUtils.damp(r.speed, 0, 2.0, dt);
          _dir.set(0, 0, 1).applyQuaternion(r.quat);
          r.pos.addScaledVector(_dir, r.speed * dt);
          r.group.position.copy(r.pos);
          continue;
        }

        const wp = this.raceWaypoints[Math.min(r.waypointIdx, lastWpIdx)];
        _targetPos.set(wp.x + r.laneX * 0.65, wp.y + r.laneY * 0.65, wp.z);
        const dist = r.pos.distanceTo(_targetPos);

        _lookMat.lookAt(_targetPos, r.pos, _upVec);
        _targetQuat.setFromRotationMatrix(_lookMat);
        r.quat.slerp(_targetQuat, Math.min(1, dt * 3.0));

        // Competitive rubber-banding: rivals stay close beside the player instead of falling behind
        const gap = this.playerProgress - r.progress;
        const rubberBand =
          gap < -0.02
            ? THREE.MathUtils.clamp(gap * 1.15, -0.16, -0.02)
            : THREE.MathUtils.clamp(gap * 1.4, 0.0, 0.22);
        const speedFactor = THREE.MathUtils.clamp(r.baseSpeedFactor + rubberBand, 0.58, 1.04);
        const desiredSpd = playerBaseMaxSpeed * speedFactor;
        r.speed = THREE.MathUtils.damp(r.speed, desiredSpd, 1.45, dt);

        _dir.set(0, 0, 1).applyQuaternion(r.quat);
        r.pos.addScaledVector(_dir, r.speed * dt);
        r.group.position.copy(r.pos);
        r.group.quaternion.copy(r.quat);

        const rRes = this.computeProgressSequential(r.pos, r.waypointIdx);
        r.progress = Math.max(r.progress, rRes.progress);

        // IMPORTANT: Advance waypoint OR check actual distance to finish ring (never reuse stale dist!)
        if (r.waypointIdx < lastWpIdx) {
          if (dist < 56) r.waypointIdx++;
        } else {
          const finishDist = r.pos.distanceTo(finishPos);
          if (finishDist < 62 || r.progress >= 0.992) {
            r.finished = true;
            r.progress = 1;
            this.finishOrderCounter++;
            r.finishOrder = this.finishOrderCounter;
            r.finishTime = this.raceTimer;
          }
        }
      }

      this.updateStandings();
    }
  }

  public stop(scene: THREE.Scene): void {
    this.activeMode = 'none';
    this.guideActive = false;
    this.raceCountdown = null;
    this.raceFinished = false;
    this.tourDone = false;
    this.root.visible = false;
    this.clearRoot();
    if (this.root.parent === scene) {
      scene.remove(this.root);
    }
  }

  public dispose(): void {
    this.activeMode = 'none';
    this.guideActive = false;
    this.root.visible = false;
    this.clearRoot();
    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
  }
}
