import * as THREE from 'three';
import {
  ArchitectureKind,
  CreatureKind,
  NasaModelKey,
  PlanetDefinition,
  VehicleKind,
} from './types';
import { createConsoleScreenTexture } from './proceduralTextures';
import type { PbrTextureSet } from './assetLoader';

export interface WallCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface WalkableBuilding {
  name: string;
  group: THREE.Group;
  position: THREE.Vector3;
  rotationY: number;
  localHalfW: number;
  localHalfD: number;
  doorHalfW: number;
  localColliders: WallCollider[];
  worldBounds: {
    cx: number;
    cz: number;
    radius: number;
  };
  containsPoint: (wx: number, wz: number) => boolean;
  resolveCollision: (pos: THREE.Vector3, radius: number) => void;
}

export interface AnimatedCreature {
  group: THREE.Group;
  kind: CreatureKind;
  home: THREE.Vector3;
  target: THREE.Vector3;
  speed: number;
  phase: number;
  waitTimer: number;
  isFlying: boolean;
  flightHeight: number;
  wings?: THREE.Object3D[];
  legs?: THREE.Object3D[];
}

export interface AnimatedNpc {
  group: THREE.Group;
  home: THREE.Vector3;
  target: THREE.Vector3;
  speed: number;
  phase: number;
  waitTimer: number;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
}

/**
 * Helper to transform a point between building local and world space
 * using Y rotation.
 */
function buildWalkableBuildingApi(
  name: string,
  group: THREE.Group,
  localHalfW: number,
  localHalfD: number,
  doorHalfW: number,
  localColliders: WallCollider[]
): WalkableBuilding {
  const worldBounds = {
    cx: group.position.x,
    cz: group.position.z,
    radius: Math.hypot(localHalfW, localHalfD) + 1.5,
  };

  const toLocal = (wx: number, wz: number): [number, number] => {
    const dx = wx - group.position.x;
    const dz = wz - group.position.z;
    const c = Math.cos(-group.rotation.y);
    const s = Math.sin(-group.rotation.y);
    return [dx * c - dz * s, dx * s + dz * c];
  };

  const toWorld = (lx: number, lz: number): [number, number] => {
    const c = Math.cos(group.rotation.y);
    const s = Math.sin(group.rotation.y);
    return [group.position.x + lx * c - lz * s, group.position.z + lx * s + lz * c];
  };

  const containsPoint = (wx: number, wz: number): boolean => {
    const [lx, lz] = toLocal(wx, wz);
    return Math.abs(lx) < localHalfW - 0.3 && Math.abs(lz) < localHalfD - 0.3;
  };

  const resolveCollision = (pos: THREE.Vector3, radius: number): void => {
    const dxh = pos.x - worldBounds.cx;
    const dzh = pos.z - worldBounds.cz;
    if (dxh * dxh + dzh * dzh > (worldBounds.radius + radius) ** 2) return;

    let [lx, lz] = toLocal(pos.x, pos.z);
    let moved = false;

    for (const c of localColliders) {
      const closestX = Math.max(c.minX, Math.min(lx, c.maxX));
      const closestZ = Math.max(c.minZ, Math.min(lz, c.maxZ));
      const dx = lx - closestX;
      const dz = lz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        if (distSq > 0.00001) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          lx += (dx / dist) * push;
          lz += (dz / dist) * push;
        } else {
          // Inside box: push out along smallest overlap
          const left = Math.abs(lx - c.minX);
          const right = Math.abs(c.maxX - lx);
          const top = Math.abs(lz - c.minZ);
          const bot = Math.abs(c.maxZ - lz);
          const m = Math.min(left, right, top, bot);
          if (m === left) lx = c.minX - radius;
          else if (m === right) lx = c.maxX + radius;
          else if (m === top) lz = c.minZ - radius;
          else lz = c.maxZ + radius;
        }
        moved = true;
      }
    }

    if (moved) {
      const [wx, wz] = toWorld(lx, lz);
      pos.x = wx;
      pos.z = wz;
    }
  };

  return {
    name,
    group,
    position: group.position.clone(),
    rotationY: group.rotation.y,
    localHalfW,
    localHalfD,
    doorHalfW,
    localColliders,
    worldBounds,
    containsPoint,
    resolveCollision,
  };
}

/**
 * Creates a walkable building with an open front doorway (+Z face),
 * interior walls, floor, ceiling, glowing screens, furniture, and interior light.
 */
export interface BuildingTextures {
  wall?: PbrTextureSet;
  floor?: PbrTextureSet;
}

export function createWalkableBuilding(
  name: string,
  architecture: ArchitectureKind,
  accentColor: number,
  worldPos: THREE.Vector3,
  rotationY: number,
  allowPointLight = true,
  textures?: BuildingTextures
): WalkableBuilding {
  const group = new THREE.Group();
  group.position.copy(worldPos);
  group.rotation.y = rotationY;

  const isDome = architecture === 'mars_dome' || architecture === 'thermal_dome' || architecture === 'lunar_module';
  const isIce = architecture === 'ice_bunker';
  const isCloud = architecture === 'cloud_pavilion';
  const isLaunch = architecture === 'launch_complex';

  const w = isLaunch ? 15 : isCloud ? 14 : 13;
  const d = isLaunch ? 13 : 12;
  const h = isDome ? 5.6 : isIce ? 4.8 : 5.4;
  const wallThick = 0.55;
  const doorW = 3.4;
  const doorH = 3.4;
  const hw = w / 2;
  const hd = d / 2;
  const dhw = doorW / 2;

  // Palette per architecture
  const wallHex = isIce
    ? 0xd2e4f2
    : isDome
    ? architecture === 'thermal_dome'
      ? 0x5c463b
      : 0xd8d3cd
    : isCloud
    ? 0xdce4ee
    : isLaunch
    ? 0xcbd5e1
    : 0x6e7278;
  const floorHex = isIce ? 0x6b8da8 : isCloud ? 0x323b4a : 0x3c4048;
  const trimHex = accentColor;
  const accentCss = '#' + accentColor.toString(16).padStart(6, '0');

  const wallTex = textures?.wall;
  const floorTex = textures?.floor;

  const wallMat = new THREE.MeshStandardMaterial({
    color: wallTex?.color ? 0xe8ecf2 : wallHex,
    map: wallTex?.color ?? undefined,
    normalMap: wallTex?.normal ?? undefined,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: wallTex?.roughness ?? undefined,
    roughness: wallTex?.roughness ? 1.0 : isIce ? 0.35 : isCloud ? 0.4 : 0.72,
    metalness: isCloud ? 0.45 : isIce ? 0.1 : 0.25,
    envMapIntensity: 0.48,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: trimHex,
    roughness: 0.32,
    metalness: 0.55,
    emissive: trimHex,
    emissiveIntensity: 0.28,
  });
  const floorMat = new THREE.MeshStandardMaterial({
    color: floorTex?.color ? 0xdce2ea : floorHex,
    map: floorTex?.color ?? undefined,
    normalMap: floorTex?.normal ?? undefined,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: floorTex?.roughness ?? undefined,
    roughness: floorTex?.roughness ? 1.0 : isIce ? 0.3 : 0.65,
    metalness: isCloud ? 0.55 : 0.2,
    envMapIntensity: 0.45,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x99d6ff,
    emissive: 0xffe0a8,
    emissiveIntensity: 0.42,
    roughness: 0.1,
    metalness: 0.15,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });

  // Raised foundation skirt so building sits cleanly on sloped terrain
  const baseSkirt = new THREE.Mesh(
    new THREE.BoxGeometry(w + 1.2, 1.8, d + 1.2),
    new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.85, metalness: 0.2 })
  );
  baseSkirt.position.y = -0.82;
  baseSkirt.receiveShadow = true;
  group.add(baseSkirt);

  // Floor slab (slightly above skirt to prevent Z-fighting)
  const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), floorMat);
  floor.position.y = 0.06;
  floor.receiveShadow = true;
  group.add(floor);

  // Entry ramp at +Z doorway
  const ramp = new THREE.Mesh(new THREE.BoxGeometry(doorW + 1.2, 0.22, 2.2), floorMat);
  ramp.position.set(0, -0.02, hd + 1.0);
  ramp.rotation.x = 0.12;
  ramp.receiveShadow = true;
  group.add(ramp);

  // Back wall (-Z)
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(w, h, wallThick), wallMat);
  backWall.position.set(0, h / 2, -hd + wallThick / 2);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  group.add(backWall);

  // Left wall (-X) with window band
  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(wallThick, h, d), wallMat);
  leftWall.position.set(-hw + wallThick / 2, h / 2, 0);
  leftWall.castShadow = true;
  leftWall.receiveShadow = true;
  group.add(leftWall);

  // Right wall (+X)
  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(wallThick, h, d), wallMat);
  rightWall.position.set(hw - wallThick / 2, h / 2, 0);
  rightWall.castShadow = true;
  rightWall.receiveShadow = true;
  group.add(rightWall);

  // Front wall (+Z) split around open doorway
  const sideW = (w - doorW) / 2;
  const frontLeft = new THREE.Mesh(new THREE.BoxGeometry(sideW, h, wallThick), wallMat);
  frontLeft.position.set(-dhw - sideW / 2, h / 2, hd - wallThick / 2);
  frontLeft.castShadow = true;
  frontLeft.receiveShadow = true;
  group.add(frontLeft);

  const frontRight = new THREE.Mesh(new THREE.BoxGeometry(sideW, h, wallThick), wallMat);
  frontRight.position.set(dhw + sideW / 2, h / 2, hd - wallThick / 2);
  frontRight.castShadow = true;
  frontRight.receiveShadow = true;
  group.add(frontRight);

  // Lintel above doorway
  const lintelH = h - doorH;
  if (lintelH > 0.1) {
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.1, lintelH, wallThick), wallMat);
    lintel.position.set(0, doorH + lintelH / 2, hd - wallThick / 2);
    lintel.castShadow = true;
    group.add(lintel);
  }

  // Glowing doorframe beacon
  const frameTop = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.5, 0.24, wallThick + 0.35), trimMat);
  frameTop.position.set(0, doorH + 0.08, hd - wallThick / 2);
  group.add(frameTop);

  const frameLeft = new THREE.Mesh(new THREE.BoxGeometry(0.24, doorH, wallThick + 0.25), trimMat);
  frameLeft.position.set(-dhw - 0.08, doorH / 2, hd - wallThick / 2);
  group.add(frameLeft);

  const frameRight = new THREE.Mesh(new THREE.BoxGeometry(0.24, doorH, wallThick + 0.25), trimMat);
  frameRight.position.set(dhw + 0.08, doorH / 2, hd - wallThick / 2);
  group.add(frameRight);

  // Exterior lit windows with metallic frames
  const winMat = glassMat;
  const winFrameMat = new THREE.MeshStandardMaterial({ color: 0x262d38, roughness: 0.45, metalness: 0.65 });
  for (const sx of [-1, 1]) {
    const wx = sx * (hw - wallThick / 2);
    const win = new THREE.Mesh(new THREE.BoxGeometry(wallThick + 0.09, 1.45, 5.2), winMat);
    win.position.set(wx, 2.55, -0.5);
    group.add(win);
    const frameH = new THREE.Mesh(new THREE.BoxGeometry(wallThick + 0.18, 0.14, 5.45), winFrameMat);
    frameH.position.set(wx, 3.3, -0.5);
    group.add(frameH);
    const frameB = new THREE.Mesh(new THREE.BoxGeometry(wallThick + 0.18, 0.14, 5.45), winFrameMat);
    frameB.position.set(wx, 1.8, -0.5);
    group.add(frameB);
    for (const wz of [-3.1, -0.5, 2.1]) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(wallThick + 0.18, 1.55, 0.14), winFrameMat);
      mullion.position.set(wx, 2.55, wz);
      group.add(mullion);
    }
  }
  // Warm lit front windows flanking the doorway
  for (const sx of [-1, 1]) {
    const fwx = sx * (dhw + sideW * 0.5);
    const fw = new THREE.Mesh(new THREE.BoxGeometry(Math.max(1.4, sideW - 1.7), 1.35, wallThick + 0.09), winMat);
    fw.position.set(fwx, 2.55, hd - wallThick / 2);
    group.add(fw);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(Math.max(1.6, sideW - 1.5), 0.14, wallThick + 0.22), winFrameMat);
    sill.position.set(fwx, 1.82, hd - wallThick / 2);
    group.add(sill);
  }

  // Roof geometry tailored to architecture
  if (isDome) {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(hw, hd) * 1.02, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.45),
      architecture === 'mars_dome' ? glassMat : wallMat
    );
    dome.position.y = h - 0.4;
    dome.scale.set(1, 0.72, 1);
    group.add(dome);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(Math.max(hw, hd) * 1.01, 0.28, 10, 32),
      trimMat
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = h;
    group.add(ring);
  } else if (isIce) {
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 0.75, d + 0.8), wallMat);
    roof.position.y = h + 0.3;
    roof.castShadow = true;
    group.add(roof);
    // Angled ice bunker armor ridge
    const ridge = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.4, w - 1, 6), wallMat);
    ridge.rotation.z = Math.PI / 2;
    ridge.position.set(0, h + 1.2, -1);
    group.add(ridge);
  } else if (isCloud) {
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(hw * 1.15, hw * 1.32, 0.65, 8), wallMat);
    roof.position.y = h + 0.3;
    group.add(roof);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.9, 5.5, 8), trimMat);
    spire.position.y = h + 3.2;
    group.add(spire);
  } else {
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.45, d + 0.6), wallMat);
    roof.position.y = h + 0.2;
    roof.castShadow = true;
    group.add(roof);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.9, 0.16, d + 0.9), trimMat);
    trim.position.y = h + 0.05;
    group.add(trim);
    // Rooftop comms antenna
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.12, 4.4, 8),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.8, roughness: 0.3 })
    );
    mast.position.set(-hw + 1.8, h + 2.4, -hd + 1.8);
    group.add(mast);
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 10, 10),
      new THREE.MeshBasicMaterial({ color: accentColor })
    );
    beacon.position.set(-hw + 1.8, h + 4.7, -hd + 1.8);
    group.add(beacon);
  }

  // Interior Ceiling Light Strip
  const lightBar = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.55, 0.12, 0.55),
    new THREE.MeshBasicMaterial({ color: 0xcbd5e1 })
  );
  lightBar.position.set(0, h - 0.18, 0);
  group.add(lightBar);

  if (allowPointLight) {
    const interiorLight = new THREE.PointLight(accentColor, 5.5, 18, 1.8);
    interiorLight.position.set(0, h - 0.7, 0);
    group.add(interiorLight);
  }

  // --- Interior Furniture & Glowing Screens ---
  const deskMat = new THREE.MeshStandardMaterial({ color: 0x2c3440, roughness: 0.48, metalness: 0.5 });
  const chairMat = new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.7, metalness: 0.2 });

  // Main command console along back wall
  const mainDesk = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.9, 1.4), deskMat);
  mainDesk.position.set(0, 0.55, -hd + 1.9);
  mainDesk.castShadow = true;
  group.add(mainDesk);

  // Two glowing telemetry screens behind desk
  const screenTex = createConsoleScreenTexture(name, accentCss);
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTex });
  for (const sx of [-2.0, 2.0]) {
    const monitorFrame = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.75, 0.15), deskMat);
    monitorFrame.position.set(sx, 2.35, -hd + 0.95);
    group.add(monitorFrame);

    const screen = new THREE.Mesh(new THREE.PlaneGeometry(2.95, 1.5), screenMat);
    screen.position.set(sx, 2.35, -hd + 1.04);
    group.add(screen);
  }

  // Chairs
  for (const cx of [-1.8, 0, 1.8]) {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.14, 0.65), chairMat);
    seat.position.set(cx, 0.52, -hd + 3.1);
    group.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.72, 0.12), chairMat);
    back.position.set(cx, 0.88, -hd + 3.38);
    group.add(back);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.45, 6), deskMat);
    stem.position.set(cx, 0.28, -hd + 3.1);
    group.add(stem);
  }

  // Side lab table / hydroponics pod / bunk depending on building
  const sideTable = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.95, 4.2), deskMat);
  sideTable.position.set(-hw + 1.65, 0.56, -0.4);
  group.add(sideTable);

  // Glowing specimen cylinders or cargo crates on side table
  for (let i = 0; i < 3; i++) {
    const pod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 1.15, 12),
      new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 0.45,
        roughness: 0.2,
        metalness: 0.3,
        transparent: true,
        opacity: 0.82,
      })
    );
    pod.position.set(-hw + 1.65, 1.55, -1.6 + i * 1.2);
    group.add(pod);
  }

  // Right-side storage lockers / crew bench
  const locker = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 2.5, 3.6),
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.55, metalness: 0.5 })
  );
  locker.position.set(hw - 1.2, 1.35, -0.6);
  group.add(locker);

  const bench = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 2.8), deskMat);
  bench.position.set(hw - 2.6, 0.35, 1.6);
  group.add(bench);

  // Central holographic table inside room
  const holoPedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.2, 0.75, 12), deskMat);
  holoPedestal.position.set(0.2, 0.46, 0.8);
  group.add(holoPedestal);

  const holoSphere = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.45, 1),
    new THREE.MeshBasicMaterial({ color: accentColor, wireframe: true, transparent: true, opacity: 0.85 })
  );
  holoSphere.position.set(0.2, 1.45, 0.8);
  holoSphere.name = 'holo_orb';
  group.add(holoSphere);

  // Door signage plaque above doorway
  const signTex = createConsoleScreenTexture(name, accentCss);
  const signMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 0.85),
    new THREE.MeshBasicMaterial({ map: signTex })
  );
  signMesh.position.set(0, doorH + 0.88, hd + 0.08);
  group.add(signMesh);

  // Wall colliders in local space (leaving doorway open!)
  const localColliders: WallCollider[] = [
    // Back wall
    { minX: -hw, maxX: hw, minZ: -hd, maxZ: -hd + wallThick + 0.15 },
    // Left wall
    { minX: -hw, maxX: -hw + wallThick + 0.15, minZ: -hd, maxZ: hd },
    // Right wall
    { minX: hw - wallThick - 0.15, maxX: hw, minZ: -hd, maxZ: hd },
    // Front left wall (stops at -dhw)
    { minX: -hw, maxX: -dhw, minZ: hd - wallThick - 0.15, maxZ: hd + 0.05 },
    // Front right wall (starts at +dhw)
    { minX: dhw, maxX: hw, minZ: hd - wallThick - 0.15, maxZ: hd + 0.05 },
    // Back desk collider
    { minX: -3.1, maxX: 3.1, minZ: -hd + 1.1, maxZ: -hd + 2.6 },
  ];

  return buildWalkableBuildingApi(name, group, hw, hd, dhw, localColliders);
}

/**
 * Composite hover vehicle for gas giant cloud cities.
 */
export function createHoverVehicle(kind: VehicleKind): THREE.Group {
  const group = new THREE.Group();
  const colorMap: Record<string, number> = {
    hover_orange: 0xf97316,
    hover_gold: 0xeab308,
    hover_cyan: 0x06b6d4,
    hover_blue: 0x3b82f6,
  };
  const accent = colorMap[kind] ?? 0x38bdf8;

  const hullMat = new THREE.MeshStandardMaterial({ color: 0xdce4ee, roughness: 0.28, metalness: 0.65 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.7 });
  const trimMat = new THREE.MeshStandardMaterial({
    color: accent,
    roughness: 0.3,
    metalness: 0.5,
    emissive: accent,
    emissiveIntensity: 0.25,
  });
  const glowMat = new THREE.MeshBasicMaterial({ color: accent });
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x102233,
    roughness: 0.08,
    metalness: 0.3,
    transparent: true,
    opacity: 0.72,
  });

  // Main sleek chassis
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.85, 4.8), hullMat);
  body.position.y = 1.25;
  body.castShadow = true;
  group.add(body);

  // Forward wedge nose
  const nose = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.62, 1.8), trimMat);
  nose.position.set(0, 1.15, 2.5);
  nose.rotation.x = 0.16;
  group.add(nose);

  // Cockpit canopy
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.1, 18, 12), canopyMat);
  canopy.scale.set(0.92, 0.68, 1.45);
  canopy.position.set(0, 1.82, 0.25);
  group.add(canopy);

  // 4 Hover thruster pods
  for (const sx of [-1.48, 1.48]) {
    for (const sz of [-1.45, 1.45]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.22, 0.45), darkMat);
      arm.position.set(sx * 0.78, 1.15, sz);
      group.add(arm);
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.64, 0.52, 14), darkMat);
      pod.position.set(sx, 0.96, sz);
      group.add(pod);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.08, 8, 16), glowMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(sx, 0.68, sz);
      group.add(ring);
    }
  }

  // Rear stabilizer fins & booster glow
  for (const sx of [-0.95, 0.95]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.1, 1.1), trimMat);
    fin.position.set(sx, 1.9, -2.0);
    fin.rotation.x = -0.3;
    group.add(fin);
    const thruster = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.35, 12), glowMat);
    thruster.rotation.x = Math.PI / 2;
    thruster.position.set(sx * 0.55, 1.25, -2.5);
    group.add(thruster);
  }

  // Headlights
  for (const sx of [-0.65, 0.65]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.12), new THREE.MeshBasicMaterial({ color: 0xfff8dc }));
    lamp.position.set(sx, 1.22, 3.36);
    group.add(lamp);
  }

  return group;
}

/**
 * Distinct procedural animal / alien creature per world (3-12 parts).
 */
export function createCreature(kind: CreatureKind, home: THREE.Vector3): AnimatedCreature {
  const group = new THREE.Group();
  group.position.copy(home);
  const wings: THREE.Object3D[] = [];
  const legs: THREE.Object3D[] = [];
  let isFlying = false;
  let flightHeight = 0;

  const makeMat = (color: number, roughness = 0.55, metalness = 0.15, emissive = 0) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      emissive,
      emissiveIntensity: emissive ? 0.55 : 0,
    });

  switch (kind) {
    case 'earth_deer': {
      const coat = makeMat(0x9a6d45, 0.85, 0.05);
      const belly = makeMat(0xd9c7ad, 0.9, 0.02);
      const antlerMat = makeMat(0x524032, 0.8, 0.05);
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 1.0, 6, 10), coat);
      body.rotation.x = Math.PI / 2;
      body.position.y = 0.95;
      body.castShadow = true;
      group.add(body);
      const chest = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), belly);
      chest.position.set(0, 0.88, 0.48);
      group.add(chest);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.65, 8), coat);
      neck.position.set(0, 1.32, 0.58);
      neck.rotation.x = 0.45;
      group.add(neck);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.48), coat);
      head.position.set(0, 1.62, 0.82);
      group.add(head);
      for (const sx of [-0.14, 0.14]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 6), coat);
        ear.position.set(sx, 1.78, 0.65);
        ear.rotation.z = sx > 0 ? -0.4 : 0.4;
        group.add(ear);
        const antler = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.42, 6), antlerMat);
        antler.position.set(sx * 0.9, 1.88, 0.72);
        antler.rotation.z = sx > 0 ? -0.55 : 0.55;
        group.add(antler);
      }
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 6), belly);
      tail.position.set(0, 1.08, -0.68);
      tail.rotation.x = -0.8;
      group.add(tail);
      for (const [lx, lz] of [[-0.2, 0.42], [0.2, 0.42], [-0.2, -0.42], [0.2, -0.42]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.88, 6), coat);
        leg.position.set(lx, 0.44, lz);
        leg.castShadow = true;
        group.add(leg);
        legs.push(leg);
      }
      break;
    }

    case 'mercury_beetle': {
      const shell = makeMat(0x4b5563, 0.25, 0.85);
      const glow = makeMat(0xf59e0b, 0.3, 0.4, 0xf59e0b);
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 10), shell);
      body.scale.set(0.95, 0.55, 1.35);
      body.position.y = 0.52;
      group.add(body);
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.35, 1.1), glow);
      crest.position.set(0, 0.85, 0);
      group.add(crest);
      for (let i = 0; i < 6; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const z = -0.45 + Math.floor(i / 2) * 0.45;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.6, 6), shell);
        leg.position.set(side * 0.65, 0.28, z);
        leg.rotation.z = side * 0.45;
        group.add(leg);
        legs.push(leg);
      }
      break;
    }

    case 'venus_strider': {
      const hide = makeMat(0x3b1d14, 0.65, 0.2);
      const magma = makeMat(0xff6b1a, 0.35, 0.1, 0xff5500);
      const dome = new THREE.Mesh(new THREE.DodecahedronGeometry(0.68, 0), hide);
      dome.position.y = 1.45;
      group.add(dome);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), magma);
      core.position.set(0, 1.38, 0.45);
      group.add(core);
      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 1.5, 6), hide);
        leg.position.set(Math.cos(ang) * 0.55, 0.72, Math.sin(ang) * 0.55);
        leg.rotation.z = -Math.cos(ang) * 0.22;
        leg.rotation.x = Math.sin(ang) * 0.22;
        group.add(leg);
        legs.push(leg);
      }
      break;
    }

    case 'moon_hopper': {
      const crystal = makeMat(0xc7d2fe, 0.15, 0.45, 0x60a5fa);
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), crystal);
      core.position.y = 0.75;
      group.add(core);
      for (const sx of [-0.42, 0.42]) {
        const shard = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.75, 5), crystal);
        shard.position.set(sx, 0.95, -0.1);
        shard.rotation.z = sx > 0 ? -0.5 : 0.5;
        group.add(shard);
        legs.push(shard);
      }
      break;
    }

    case 'mars_crab': {
      const chitin = makeMat(0xb84a2c, 0.6, 0.18);
      const eye = makeMat(0xffe4c4, 0.2, 0.3, 0xffaa66);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.82, 0.38, 7), chitin);
      body.position.y = 0.62;
      group.add(body);
      for (const sx of [-0.32, 0.32]) {
        const stalk = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), eye);
        stalk.position.set(sx, 0.92, 0.52);
        group.add(stalk);
      }
      for (let i = 0; i < 6; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const z = -0.45 + Math.floor(i / 2) * 0.45;
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.1, 0.12), chitin);
        leg.position.set(side * 0.85, 0.36, z);
        leg.rotation.z = side * -0.45;
        group.add(leg);
        legs.push(leg);
      }
      break;
    }

    case 'jupiter_ray':
    case 'saturn_glider':
    case 'neptune_manta': {
      isFlying = true;
      flightHeight = 8 + Math.random() * 11;
      const bodyColor = kind === 'jupiter_ray' ? 0xf59e0b : kind === 'saturn_glider' ? 0xfde047 : 0x38bdf8;
      const mat = makeMat(bodyColor, 0.35, 0.4, bodyColor);
      const core = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.2, 6), mat);
      core.rotation.x = Math.PI / 2;
      group.add(core);
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.09, 2.4, 6), mat);
      tail.rotation.x = Math.PI / 2;
      tail.position.z = -1.9;
      group.add(tail);
      for (const sx of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 1.35), mat);
        wing.position.set(sx * 1.15, 0, 0.1);
        group.add(wing);
        wings.push(wing);
      }
      break;
    }

    case 'uranus_jelly': {
      isFlying = true;
      flightHeight = 6 + Math.random() * 9;
      const bellMat = makeMat(0x67e8f9, 0.2, 0.2, 0x22d3ee);
      bellMat.transparent = true;
      bellMat.opacity = 0.78;
      const bell = new THREE.Mesh(new THREE.SphereGeometry(0.95, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), bellMat);
      group.add(bell);
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const tent = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.02, 2.2, 6), bellMat);
        tent.position.set(Math.cos(ang) * 0.52, -1.1, Math.sin(ang) * 0.52);
        group.add(tent);
        wings.push(tent);
      }
      break;
    }

    case 'pluto_trilobite':
    default: {
      const shell = makeMat(0x93c5fd, 0.25, 0.5, 0x3b82f6);
      for (let i = 0; i < 4; i++) {
        const seg = new THREE.Mesh(new THREE.SphereGeometry(0.5 - i * 0.07, 10, 8), shell);
        seg.scale.set(1.25, 0.45, 0.9);
        seg.position.set(0, 0.35, 0.6 - i * 0.42);
        group.add(seg);
      }
      for (let i = 0; i < 6; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const z = -0.35 + Math.floor(i / 2) * 0.4;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.03, 0.45, 5), shell);
        leg.position.set(side * 0.62, 0.2, z);
        leg.rotation.z = side * 0.5;
        group.add(leg);
        legs.push(leg);
      }
      break;
    }
  }

  return {
    group,
    kind,
    home: home.clone(),
    target: home.clone(),
    speed: isFlying ? 4.5 + Math.random() * 2.5 : 1.9 + Math.random() * 1.4,
    phase: Math.random() * Math.PI * 2,
    waitTimer: Math.random() * 2,
    isFlying,
    flightHeight,
    wings,
    legs,
  };
}

/**
 * Standing/walking people or aliens near buildings.
 */
export function createNpc(
  kind: PlanetDefinition['npcKind'],
  home: THREE.Vector3
): AnimatedNpc {
  const group = new THREE.Group();
  group.position.copy(home);

  const isAlien = kind.startsWith('alien_');
  const suitColor =
    kind === 'human'
      ? 0x2563eb
      : kind === 'engineer'
      ? 0xe2e8f0
      : kind === 'alien_cyan'
      ? 0x22d3ee
      : kind === 'alien_amber'
      ? 0xf59e0b
      : kind === 'alien_violet'
      ? 0x818cf8
      : 0xbae6fd;
  const skinColor = isAlien ? suitColor : 0xf1c29e;

  const bodyMat = new THREE.MeshStandardMaterial({ color: suitColor, roughness: 0.5, metalness: isAlien ? 0.3 : 0.1 });
  const skinMat = new THREE.MeshStandardMaterial({
    color: skinColor,
    roughness: 0.45,
    emissive: isAlien ? suitColor : 0x000000,
    emissiveIntensity: isAlien ? 0.18 : 0,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.75, 0.32), bodyMat);
  torso.position.y = 1.25;
  torso.castShadow = true;
  group.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(isAlien ? 0.28 : 0.23, 12, 10), skinMat);
  head.position.y = 1.88;
  if (isAlien) head.scale.set(0.95, 1.2, 1.0);
  head.castShadow = true;
  group.add(head);

  if (!isAlien) {
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.16, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.9 })
    );
    visor.position.set(0, 1.89, 0.19);
    group.add(visor);
  } else {
    // Glowing alien antennae / eyes
    for (const sx of [-0.1, 0.1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      eye.position.set(sx, 1.9, 0.23);
      group.add(eye);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.34, 6), skinMat);
      ant.position.set(sx * 1.4, 2.24, 0);
      ant.rotation.z = sx > 0 ? -0.3 : 0.3;
      group.add(ant);
    }
  }

  const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.62, 0.16), bodyMat);
  leftArm.position.set(-0.38, 1.24, 0);
  group.add(leftArm);
  const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.62, 0.16), bodyMat);
  rightArm.position.set(0.38, 1.24, 0);
  group.add(rightArm);

  const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.82, 0.2), darkMat);
  leftLeg.position.set(-0.15, 0.45, 0);
  group.add(leftLeg);
  const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.82, 0.2), darkMat);
  rightLeg.position.set(0.15, 0.45, 0);
  group.add(rightLeg);

  return {
    group,
    home: home.clone(),
    target: home.clone(),
    speed: 1.5 + Math.random() * 0.8,
    phase: Math.random() * Math.PI * 2,
    waitTimer: Math.random() * 4,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
  };
}

/**
 * Fallback procedural 3D stand-ins for any NASA model that fails to load.
 */
export function createFallbackModel(key: NasaModelKey): THREE.Group {
  const g = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xcbd2da, roughness: 0.58, metalness: 0.12 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.72, metalness: 0.25 });
  const midGreyMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.62, metalness: 0.3 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4a017, roughness: 0.28, metalness: 0.85 });
  const solarMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.28, metalness: 0.68 });

  if (key === 'shuttle') {
    const fuse = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 7.6, 16), whiteMat);
    fuse.rotation.x = Math.PI / 2;
    g.add(fuse);
    // Dark thermal tile belly strip
    const belly = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.55, 7.4), darkMat);
    belly.position.set(0, -0.95, 0);
    g.add(belly);
    // Black carbon-carbon nose cap
    const nose = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.6, 16), darkMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.z = 5.0;
    g.add(nose);
    // Delta wings with dark leading edges
    const wings = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.28, 4.4), whiteMat);
    wings.position.set(0, -0.35, -1.2);
    g.add(wings);
    const wingLeadL = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.32, 0.45), darkMat);
    wingLeadL.position.set(-2.0, -0.34, 0.9);
    wingLeadL.rotation.y = 0.22;
    g.add(wingLeadL);
    const wingLeadR = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.32, 0.45), darkMat);
    wingLeadR.position.set(2.0, -0.34, 0.9);
    wingLeadR.rotation.y = -0.22;
    g.add(wingLeadR);
    // Vertical tail stabilizer & rudder seam
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.7, 2.2), whiteMat);
    tail.position.set(0, 1.65, -2.8);
    g.add(tail);
    const tailEdge = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.6, 0.45), darkMat);
    tailEdge.position.set(0, 1.65, -1.85);
    g.add(tailEdge);
    // Payload bay spine seam & cockpit windows
    const bayLine = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 5.2), midGreyMat);
    bayLine.position.set(0, 1.24, -0.4);
    g.add(bayLine);
    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.56, 1.3), darkMat);
    cockpit.position.set(0, 0.88, 2.45);
    g.add(cockpit);
    for (const [ex, ey] of [[0, 0.35], [-0.52, -0.2], [0.52, -0.2]]) {
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.38, 0.75, 12), midGreyMat);
      bell.rotation.x = Math.PI / 2;
      bell.position.set(ex, ey, -4.1);
      g.add(bell);
    }
    return g;
  }

  if (key === 'saturnV') {
    // Stage 1 (S-IC) white body + black roll band
    const s1 = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.66, 4.6, 18), whiteMat);
    s1.position.y = 2.6;
    g.add(s1);
    const band1 = new THREE.Mesh(new THREE.CylinderGeometry(0.675, 0.675, 1.15, 18), darkMat);
    band1.position.y = 1.05;
    g.add(band1);
    // Interstage & Stage 2 (S-II)
    const inter1 = new THREE.Mesh(new THREE.CylinderGeometry(0.675, 0.675, 0.55, 18), darkMat);
    inter1.position.y = 5.15;
    g.add(inter1);
    const s2 = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.66, 2.8, 18), whiteMat);
    s2.position.y = 6.8;
    g.add(s2);
    // Taper to Stage 3 (S-IVB)
    const taper = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.66, 0.85, 18), darkMat);
    taper.position.y = 8.6;
    g.add(taper);
    const s3 = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 2.0, 16), whiteMat);
    s3.position.y = 10.0;
    g.add(s3);
    // Service & Command Module + Launch Escape Tower
    const sm = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.9, 14), midGreyMat);
    sm.position.y = 11.45;
    g.add(sm);
    const cm = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.62, 14), whiteMat);
    cm.position.y = 12.2;
    g.add(cm);
    const les = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.1, 0.95, 8), whiteMat);
    les.position.y = 12.85;
    g.add(les);
    // 4 stabilizing fins
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, 0.68), darkMat);
      fin.position.set(Math.sin(a) * 0.88, 0.65, Math.cos(a) * 0.88);
      fin.rotation.y = a;
      g.add(fin);
    }
    // 5 F-1 engine bells at the bottom
    const enginePos: Array<[number, number]> = [
      [0, 0],
      [-0.38, -0.32],
      [0.32, -0.38],
      [0.38, 0.32],
      [-0.32, 0.38],
    ];
    for (const [ex, ez] of enginePos) {
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.56, 12), midGreyMat);
      bell.position.set(ex, 0.14, ez);
      g.add(bell);
    }
    return g;
  }

  if (key === 'astronaut') {
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.78, 0.38), whiteMat);
    torso.position.y = 1.18;
    g.add(torso);
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.68, 0.28), whiteMat);
    pack.position.set(0, 1.24, -0.3);
    g.add(pack);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 12), whiteMat);
    helmet.position.y = 1.78;
    g.add(helmet);
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), goldMat);
    visor.position.set(0, 1.78, 0.11);
    g.add(visor);
    for (const sx of [-0.42, 0.42]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.62, 0.18), whiteMat);
      arm.position.set(sx, 1.15, 0);
      g.add(arm);
    }
    for (const sx of [-0.17, 0.17]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.8, 0.24), whiteMat);
      leg.position.set(sx, 0.42, 0);
      g.add(leg);
    }
    return g;
  }

  if (key === 'perseverance' || key === 'sev') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 3.0), whiteMat);
    body.position.y = 1.1;
    g.add(body);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 1.2, 8), whiteMat);
    mast.position.set(0, 2.0, 0.9);
    g.add(mast);
    const cam = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.28, 0.35), darkMat);
    cam.position.set(0, 2.6, 0.95);
    g.add(cam);
    for (const sx of [-1.25, 1.25]) {
      for (const sz of [-1.1, 0, 1.1]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 12), darkMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(sx, 0.42, sz);
        g.add(wheel);
      }
    }
    return g;
  }

  if (key === 'issB' || key === 'hubble' || key === 'jwst' || key === 'juno' || key === 'cassini' || key === 'voyager') {
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 2.8, 12), key === 'jwst' ? goldMat : whiteMat);
    core.rotation.z = Math.PI / 2;
    g.add(core);
    const panelL = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.08, 1.4), key === 'jwst' ? goldMat : solarMat);
    panelL.position.set(-2.6, 0, 0);
    g.add(panelL);
    const panelR = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.08, 1.4), key === 'jwst' ? goldMat : solarMat);
    panelR.position.set(2.6, 0, 0);
    g.add(panelR);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(0.95, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.4), whiteMat);
    dish.position.set(0, 0.85, 0.8);
    g.add(dish);
    return g;
  }

  if (key === 'dsnDish') {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.0, 5.5, 10), whiteMat);
    tower.position.y = 2.75;
    g.add(tower);
    const dish = new THREE.Mesh(new THREE.ConeGeometry(6.2, 2.4, 18, 1, true), whiteMat);
    dish.rotation.x = Math.PI * 0.72;
    dish.position.set(0, 7.2, 1.0);
    g.add(dish);
    return g;
  }

  // Generic NASA facility fallback
  const block = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3.2, 4.2), whiteMat);
  block.position.y = 1.6;
  g.add(block);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.35, 0.35, 4.35), goldMat);
  stripe.position.y = 2.6;
  g.add(stripe);
  return g;
}

/**
 * Procedural pine tree for Earth terrain (3-part composite).
 */
export function createEarthTree(): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.36, 3.0, 7),
    new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.92 })
  );
  trunk.position.y = 1.5;
  trunk.castShadow = true;
  g.add(trunk);

  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2d5a2c, roughness: 0.85 });
  const c1 = new THREE.Mesh(new THREE.ConeGeometry(2.2, 3.6, 8), leafMat);
  c1.position.y = 3.6;
  c1.castShadow = true;
  g.add(c1);

  const c2 = new THREE.Mesh(new THREE.ConeGeometry(1.65, 3.0, 8), leafMat);
  c2.position.y = 5.4;
  c2.castShadow = true;
  g.add(c2);

  const c3 = new THREE.Mesh(new THREE.ConeGeometry(1.0, 2.2, 8), leafMat);
  c3.position.y = 6.9;
  g.add(c3);
  return g;
}

export interface ScatterTransform {
  position: THREE.Vector3;
  rotationY: number;
  scale: number;
}

/**
 * Converts a multi-mesh Poly Haven GLTF model into grounded InstancedMesh layers
 * preserving PBR textures, foliage alphaTest/transparency, and optional alien tinting.
 */
export function buildInstancedGroupsFromModel(
  source: THREE.Group,
  transforms: ScatterTransform[],
  options?: {
    castShadow?: boolean;
    receiveShadow?: boolean;
    tintHex?: number;
    ySink?: number;
  }
): THREE.Group {
  const container = new THREE.Group();
  if (transforms.length === 0) return container;

  source.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(source);
  const center = box.getCenter(new THREE.Vector3());
  const minY = Number.isFinite(box.min.y) ? box.min.y : 0;

  const rootInverse = new THREE.Matrix4().copy(source.matrixWorld).invert();
  const baseShift = new THREE.Matrix4().makeTranslation(
    -center.x,
    -minY - (options?.ySink ?? 0.03),
    -center.z
  );

  const tintColor = options?.tintHex !== undefined ? new THREE.Color(options.tintHex) : null;
  const dummy = new THREE.Object3D();
  const finalMat = new THREE.Matrix4();
  const relMat = new THREE.Matrix4();

  source.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;

    // Compute mesh transform relative to grounded, centered source root
    relMat.multiplyMatrices(rootInverse, mesh.matrixWorld);
    relMat.premultiply(baseShift);

    const srcMat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    const mat = srcMat.clone();
    if (tintColor && 'color' in mat && mat.color) {
      mat.color.multiply(tintColor);
    }
    if (mat.alphaTest > 0 || mat.transparent) {
      mat.side = THREE.DoubleSide;
    }

    const inst = new THREE.InstancedMesh(mesh.geometry, mat, transforms.length);
    inst.castShadow = options?.castShadow ?? true;
    inst.receiveShadow = options?.receiveShadow ?? true;

    for (let i = 0; i < transforms.length; i++) {
      const tr = transforms[i];
      dummy.position.copy(tr.position);
      dummy.rotation.set(0, tr.rotationY, 0);
      dummy.scale.setScalar(tr.scale);
      dummy.updateMatrix();
      finalMat.multiplyMatrices(dummy.matrix, relMat);
      inst.setMatrixAt(i, finalMat);
    }

    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    container.add(inst);
  });

  return container;
}
