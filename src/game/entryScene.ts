import * as THREE from 'three';
import { PlanetDefinition } from './types';
import { createSoftParticleTexture } from './proceduralTextures';

/**
 * Dedicated, clean, cloud-free cinematic atmospheric re-entry scene.
 * Renders the player's actual spacecraft descending through a silky GLSL
 * planet-tinted atmospheric gradient dome with proportional re-entry flames,
 * subtle hull glow lighting, and whisper-fine slipstream lines.
 * Zero clouds, zero chunky particles, and zero partially loaded terrain.
 */
export class AtmosphericEntryScene {
  public readonly scene = new THREE.Scene();

  private readonly world: PlanetDefinition;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly horizonGlowMat: THREE.ShaderMaterial;
  private readonly craftRoot = new THREE.Group();
  private readonly tiltGroup = new THREE.Group();
  private readonly flameMat: THREE.ShaderMaterial | null = null;
  private readonly rimGlowMat: THREE.ShaderMaterial | null = null;
  private readonly innerFlameMesh: THREE.Mesh | null = null;
  private readonly flameLight: THREE.PointLight;
  private readonly starPoints: THREE.Points;
  private readonly slipstreamGeo: THREE.BufferGeometry;
  private readonly slipstreamMat: THREE.LineBasicMaterial;
  private readonly slipstreamPos: Float32Array;
  private readonly slipstreamSpeed: Float32Array;
  private readonly slipstreamLen: Float32Array;
  private readonly slipstreamAnchor: Float32Array;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly localTextures: THREE.Texture[] = [];

  private tiltPitch = 0;
  private tiltRoll = 0;
  private clonedCraft: THREE.Object3D;

  // Direction the spacecraft is plunging forward & downward (normalized)
  private readonly descentDir = new THREE.Vector3(0, -0.605, -0.796).normalize();
  private readonly slipRight = new THREE.Vector3(1, 0, 0);
  private readonly slipUp = new THREE.Vector3(0, 0.796, -0.605).normalize();

  constructor(world: PlanetDefinition, sourceShipContainer: THREE.Object3D) {
    this.world = world;
    this.scene.background = new THREE.Color(0x02040a);

    // 1. Silky full-sphere planetary atmospheric gradient dome driven directly by PlanetDefinition
    const atmoColor = new THREE.Color(world.atmosphereColor);
    const horizonColor = new THREE.Color(world.horizonColor);
    const skyColor = new THREE.Color(world.skyColor);
    const entryColor = new THREE.Color(world.entryGlowColor);
    const spaceZenith = new THREE.Color(0x02040b);

    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uProgress: { value: 0 },
        uTime: { value: 0 },
        uHasAtmo: { value: world.hasAtmosphere ? 1.0 : 0.0 },
        uDensity: { value: world.hasAtmosphere ? Math.max(0.25, world.atmosphereDensity) : 0.0 },
        uZenithSpace: { value: spaceZenith },
        uAtmoColor: { value: atmoColor },
        uHorizonColor: { value: horizonColor },
        uSkyColor: { value: skyColor },
        uEntryColor: { value: entryColor },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uProgress;
        uniform float uTime;
        uniform float uHasAtmo;
        uniform float uDensity;
        uniform vec3 uZenithSpace;
        uniform vec3 uAtmoColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSkyColor;
        uniform vec3 uEntryColor;
        varying vec3 vDir;

        void main() {
          vec3 d = normalize(vDir);

          // Soft curved planetary limb rising gently as the spacecraft descends
          float limbCurve = -0.18 + uProgress * 0.42 - (d.x * d.x) * 0.34;
          float h = d.y - limbCurve;

          // Base deep space to upper atmosphere transition
          float upperWarm = smoothstep(0.05, 0.92, uProgress) * uHasAtmo;
          vec3 zenith = mix(uZenithSpace, mix(uZenithSpace, uAtmoColor, 0.58), upperWarm);
          vec3 lowerBody = mix(uAtmoColor * 0.55, uSkyColor * 0.92, smoothstep(0.18, 0.95, uProgress));

          // Graceful multi-stop gradient across the sky sphere
          vec3 col = mix(lowerBody, zenith, smoothstep(-0.35, 0.58, h));

          if (uHasAtmo > 0.5) {
            // Luminous glowing atmospheric horizon band (subtle, silky, zero harsh lines)
            float band = exp(-pow(abs(h) * 4.2, 1.55));
            float subtleShift = 0.92 + 0.08 * sin(uTime * 1.4 + d.x * 2.5);
            vec3 bandCol = mix(uAtmoColor, uHorizonColor, 0.65);
            col += bandCol * band * (0.48 + 0.42 * uProgress) * (0.65 + 0.35 * uDensity) * subtleShift;

            // Delicate lower warmth reflecting peak re-entry below the ship
            float entryPulse = smoothstep(0.08, 0.32, uProgress) * (1.0 - smoothstep(0.76, 1.0, uProgress));
            float forwardGlow = max(0.0, dot(d, normalize(vec3(0.0, -0.58, -0.82))));
            col += uEntryColor * pow(forwardGlow, 3.2) * entryPulse * 0.22 * uDensity;
          } else {
            // Airless world: crisp velvety space with a soft minimal horizon glint
            float rim = exp(-pow(abs(h + 0.04) * 7.5, 1.8));
            col = mix(uZenithSpace, uHorizonColor * 0.22, smoothstep(0.1, -0.45, h));
            col += uHorizonColor * rim * 0.22;
          }

          // Smooth gentle fade-up in deep immersion near completion
          col = clamp(col, vec3(0.0), vec3(1.15));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(280, 48, 32), this.skyMat);
    this.scene.add(skyDome);

    // 2. Soft distant curved atmospheric glow plane beneath the descent corridor
    this.horizonGlowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: world.hasAtmosphere ? atmoColor.clone().lerp(horizonColor, 0.45) : horizonColor.clone() },
        uOpacity: { value: world.hasAtmosphere ? 0.35 : 0.12 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float dist = length(vUv - vec2(0.5)) * 2.0;
          float glow = pow(max(0.0, 1.0 - dist), 2.6);
          gl_FragColor = vec4(uColor * glow * uOpacity, glow * uOpacity);
        }
      `,
    });
    const glowPlane = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), this.horizonGlowMat);
    glowPlane.position.set(0, -34, -42);
    glowPlane.rotation.x = -Math.PI * 0.38;
    this.scene.add(glowPlane);

    // 3. Delicate pinpoint stars in upper space (fade gently out as atmosphere thickens)
    const starTex = createSoftParticleTexture();
    this.localTextures.push(starTex);
    const starCount = 420;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.52;
      const r = 220;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi) - 18;
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      map: starTex,
      size: 2.1,
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.starPoints = new THREE.Points(starGeo, starMat);
    this.scene.add(this.starPoints);

    // 4. Clean studio/orbital lighting tuned to planet palette
    this.dirLight = new THREE.DirectionalLight(0xfff6ea, 1.55);
    this.dirLight.position.set(28, 36, 24);
    this.scene.add(this.dirLight);

    this.hemiLight = new THREE.HemisphereLight(
      world.hasAtmosphere ? atmoColor : 0x64748b,
      world.hasAtmosphere ? horizonColor : 0x0f172a,
      world.hasAtmosphere ? 0.65 : 0.35
    );
    this.scene.add(this.hemiLight);

    // 5. Exact existing spacecraft cloned from spaceScene (nose along +Z in local model space)
    this.clonedCraft = sourceShipContainer.clone(true);
    this.tiltGroup.add(this.clonedCraft);

    // Base pose: oriented downward and away toward the glowing planetary horizon
    this.craftRoot.rotation.order = 'YXZ';
    this.craftRoot.rotation.set(0.65, Math.PI, 0);
    this.tiltGroup.rotation.order = 'YXZ';
    this.craftRoot.add(this.tiltGroup);
    this.scene.add(this.craftRoot);

    // 6. Proportional, silky custom GLSL re-entry flame sheath attached directly to the tilted hull
    this.flameLight = new THREE.PointLight(
      world.hasAtmosphere ? 0xff9238 : 0xbae6fd,
      0,
      26,
      1.6
    );
    this.flameLight.position.set(0, 0, world.hasAtmosphere ? 6.2 : -8.5);
    this.tiltGroup.add(this.flameLight);

    if (world.hasAtmosphere) {
      // Elegant bow-shock plasma cone wrapping softly over the nose (+Z) and trailing smoothly down the body
      const flameGeo = new THREE.ConeGeometry(2.65, 11.8, 32, 16, true);
      // Orient tip forward along +Z, skirt trailing gracefully backward along -Z
      flameGeo.rotateX(Math.PI / 2);
      flameGeo.translate(0, 0, 3.6);

      this.flameMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 0 },
          uTintColor: { value: entryColor.clone() },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewPos;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vViewPos = -mv.xyz;
            vNormalV = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uIntensity;
          uniform vec3 uTintColor;
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewPos;

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
          }

          float vnoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float a = hash(i);
            float b = hash(i + vec2(1.0, 0.0));
            float c = hash(i + vec2(0.0, 1.0));
            float d = hash(i + vec2(1.0, 1.0));
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }

          void main() {
            // vUv.y = 1 near tip (+Z nose), 0 near trailing edge (-Z skirt)
            float along = vUv.y;
            float n1 = vnoise(vec2(vUv.x * 12.0, along * 5.0 + uTime * 7.2));
            float n2 = vnoise(vec2(vUv.x * 24.0 + 3.1, along * 11.0 + uTime * 11.5));
            float streak = 0.62 + 0.38 * (n1 * 0.65 + n2 * 0.35);

            // Smooth tip glow & soft wispy tail fade (never hard polygon edges)
            float tipMask = smoothstep(0.99, 0.80, along);
            float tailFade = smoothstep(0.0, 0.56, along);
            float fresnel = pow(1.0 - abs(dot(normalize(vNormalV), normalize(vViewPos))), 1.35);

            // White-hot nose -> golden yellow -> warm orange -> subtle planet-tinted outer halo
            vec3 orange = mix(vec3(1.0, 0.42, 0.08), uTintColor, 0.22);
            vec3 yellow = vec3(1.0, 0.80, 0.30);
            vec3 whiteHot = vec3(1.0, 0.96, 0.88);
            vec3 col = mix(orange, yellow, smoothstep(0.28, 0.72, along));
            col = mix(col, whiteHot, smoothstep(0.68, 0.94, along) * (0.45 + 0.55 * fresnel));

            float alpha = tipMask * tailFade * streak * (0.28 + 0.72 * fresnel) * uIntensity * 0.78;
            gl_FragColor = vec4(col * alpha * 1.45, alpha);
          }
        `,
      });
      const flameMesh = new THREE.Mesh(flameGeo, this.flameMat);
      this.tiltGroup.add(flameMesh);

      // Subtle inner white-gold heat-shield aura hugging the forward nose cap
      const innerGeo = new THREE.ConeGeometry(1.72, 6.2, 24, 8, true);
      innerGeo.rotateX(Math.PI / 2);
      innerGeo.translate(0, 0, 5.4);
      this.rimGlowMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uIntensity: { value: 0 },
          uTime: { value: 0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uIntensity;
          uniform float uTime;
          varying vec2 vUv;
          void main() {
            float fade = smoothstep(0.0, 0.65, vUv.y) * smoothstep(1.0, 0.76, vUv.y);
            float pulse = 0.88 + 0.12 * sin(uTime * 19.0);
            float a = fade * uIntensity * pulse * 0.65;
            gl_FragColor = vec4(vec3(1.0, 0.92, 0.72) * a * 1.35, a);
          }
        `,
      });
      this.innerFlameMesh = new THREE.Mesh(innerGeo, this.rimGlowMat);
      this.tiltGroup.add(this.innerFlameMesh);
    } else {
      // Airless worlds: soft crisp pale-blue/white braking thruster glow at the rear bells (-Z)
      const retroGeo = new THREE.ConeGeometry(1.4, 5.4, 20, 1, true);
      retroGeo.rotateX(-Math.PI / 2);
      retroGeo.translate(0, 0, -9.8);
      this.rimGlowMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uIntensity: { value: 0 },
          uTime: { value: 0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uIntensity;
          uniform float uTime;
          varying vec2 vUv;
          void main() {
            float fade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
            float pulse = 0.9 + 0.1 * sin(uTime * 24.0);
            float a = fade * uIntensity * pulse * 0.62;
            gl_FragColor = vec4(vec3(0.78, 0.91, 1.0) * a * 1.3, a);
          }
        `,
      });
      this.innerFlameMesh = new THREE.Mesh(retroGeo, this.rimGlowMat);
      this.tiltGroup.add(this.innerFlameMesh);
    }

    // 7. Whisper-fine anti-aliased slipstream lines rushing past along the descent vector
    const lineCount = 96;
    this.slipstreamPos = new Float32Array(lineCount * 6);
    this.slipstreamSpeed = new Float32Array(lineCount);
    this.slipstreamLen = new Float32Array(lineCount);
    this.slipstreamAnchor = new Float32Array(lineCount * 3); // xRight, yUp, distAlong

    for (let i = 0; i < lineCount; i++) {
      // Keep a soft open tube right around the camera/rocket so lines frame the motion cleanly
      const angle = Math.random() * Math.PI * 2;
      const rad = 5.5 + Math.random() * 26.0;
      this.slipstreamAnchor[i * 3] = Math.cos(angle) * rad;
      this.slipstreamAnchor[i * 3 + 1] = Math.sin(angle) * rad;
      this.slipstreamAnchor[i * 3 + 2] = -36 + Math.random() * 72;
      this.slipstreamSpeed[i] = 36 + Math.random() * 44;
      this.slipstreamLen[i] = 4.2 + Math.random() * 7.5;
    }

    this.slipstreamGeo = new THREE.BufferGeometry();
    this.slipstreamGeo.setAttribute('position', new THREE.BufferAttribute(this.slipstreamPos, 3));
    const lineTint = world.hasAtmosphere
      ? horizonColor.clone().lerp(new THREE.Color(0xffffff), 0.58)
      : new THREE.Color(0xe2e8f0);
    this.slipstreamMat = new THREE.LineBasicMaterial({
      color: lineTint,
      transparent: true,
      opacity: world.hasAtmosphere ? 0.24 : 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(this.slipstreamGeo, this.slipstreamMat);
    lines.frustumCulled = false;
    this.scene.add(lines);
  }

  public getPhaseLabel(t: number): string {
    if (t < 0.24) {
      return `Entering ${this.world.name} Orbit`;
    }
    if (t < 0.58) {
      return this.world.hasAtmosphere
        ? `Atmospheric Re-Entry — ${this.world.name}`
        : `Powered Descent — ${this.world.name}`;
    }
    if (t < 0.86) {
      return this.world.hasAtmosphere
        ? `Descending Toward ${this.world.name}`
        : `Approaching ${this.world.name} Surface`;
    }
    return `Preparing Landing — ${this.world.name}`;
  }

  /**
   * Advances the clean atmospheric entry animation.
   * Arrow keys ONLY affect gentle visual tilt/rotation — never speed, path, or destination.
   */
  public update(
    dt: number,
    elapsed: number,
    t: number,
    keys: Record<string, boolean>,
    camera: THREE.PerspectiveCamera
  ): { entryIntensity: number; rocketIntensity: number } {
    const smoothT = THREE.MathUtils.clamp(t, 0, 1);

    // 1. Update smooth atmospheric gradient sky & gentle bottom glow
    this.skyMat.uniforms.uProgress.value = smoothT;
    this.skyMat.uniforms.uTime.value = elapsed;

    this.horizonGlowMat.uniforms.uOpacity.value = this.world.hasAtmosphere
      ? THREE.MathUtils.lerp(0.18, 0.52, THREE.MathUtils.smoothstep(smoothT, 0.05, 0.78))
      : 0.12;

    const starMat = this.starPoints.material as THREE.PointsMaterial;
    starMat.opacity = this.world.hasAtmosphere
      ? (1 - THREE.MathUtils.smoothstep(smoothT, 0.12, 0.65)) * 0.75
      : 0.86;
    this.starPoints.rotation.x += dt * 0.025;

    // 2. Subtle smooth orbital lighting shift reflecting planet atmosphere
    this.hemiLight.intensity = this.world.hasAtmosphere
      ? THREE.MathUtils.lerp(0.32, 1.15, THREE.MathUtils.smoothstep(smoothT, 0.1, 0.82))
      : 0.35;

    // 3. Limited Arrow-Key rotational control ONLY (zero drift, zero speed change, zero path interruption!)
    const steerLR = (keys['ArrowRight'] ? 1 : 0) - (keys['ArrowLeft'] ? 1 : 0);
    const steerUD = (keys['ArrowUp'] ? 1 : 0) - (keys['ArrowDown'] ? 1 : 0);
    const allowTilt = smoothT < 0.88;
    const targetRoll = allowTilt ? steerLR * 0.3 : 0; // Left dips left, Right dips right
    const targetPitch = allowTilt ? steerUD * 0.24 : 0; // Up tilts forward/down, Down tilts back/up
    this.tiltRoll = THREE.MathUtils.damp(this.tiltRoll, targetRoll, 5.2, dt);
    this.tiltPitch = THREE.MathUtils.damp(this.tiltPitch, targetPitch, 5.2, dt);

    // Subtle organic glide breathing along the fixed trajectory (purely visual poise, never drifting off-course)
    const glideBob = Math.sin(elapsed * 2.1) * 0.18;
    const glideSway = Math.cos(elapsed * 1.45) * 0.14;
    this.craftRoot.position.set(glideSway, glideBob, 0);

    // Apply visual tilt in local frame (base pose always unmistakably descends forward-downward)
    this.tiltGroup.rotation.set(this.tiltPitch, 0, this.tiltRoll);

    // 4. Proportional re-entry flame sheath & subtle hull lighting
    let entryIntensity = 0;
    let rocketIntensity = 0;
    if (this.world.hasAtmosphere) {
      const rampIn = THREE.MathUtils.smoothstep(smoothT, 0.05, 0.24);
      const gentleFade = 1 - THREE.MathUtils.smoothstep(smoothT, 0.82, 1.0) * 0.6;
      entryIntensity = rampIn * gentleFade * (0.55 + this.world.atmosphereDensity * 0.45);
      if (this.flameMat) {
        this.flameMat.uniforms.uTime.value = elapsed;
        this.flameMat.uniforms.uIntensity.value = entryIntensity;
      }
      if (this.rimGlowMat) {
        this.rimGlowMat.uniforms.uTime.value = elapsed;
        this.rimGlowMat.uniforms.uIntensity.value = entryIntensity;
      }
      this.flameLight.intensity = entryIntensity * 14.0 * (0.92 + Math.sin(elapsed * 22) * 0.08);
    } else {
      rocketIntensity = THREE.MathUtils.smoothstep(smoothT, 0.1, 0.3);
      if (this.rimGlowMat) {
        this.rimGlowMat.uniforms.uTime.value = elapsed;
        this.rimGlowMat.uniforms.uIntensity.value = rocketIntensity;
      }
      this.flameLight.intensity = rocketIntensity * 9.0;
    }

    // 5. Whisper-fine slipstream lines streaming past in the opposite direction of descent
    const speedFactor = this.world.hasAtmosphere ? 0.75 + 0.55 * entryIntensity : 0.45;
    for (let i = 0; i < this.slipstreamSpeed.length; i++) {
      let along = this.slipstreamAnchor[i * 3 + 2] - this.slipstreamSpeed[i] * speedFactor * dt;
      if (along < -42) {
        along = 36 + Math.random() * 8;
        const angle = Math.random() * Math.PI * 2;
        const rad = 5.5 + Math.random() * 26.0;
        this.slipstreamAnchor[i * 3] = Math.cos(angle) * rad;
        this.slipstreamAnchor[i * 3 + 1] = Math.sin(angle) * rad;
      }
      this.slipstreamAnchor[i * 3 + 2] = along;

      const rx = this.slipstreamAnchor[i * 3];
      const ry = this.slipstreamAnchor[i * 3 + 1];
      const len = this.slipstreamLen[i] * (0.75 + 0.4 * speedFactor);

      const b = i * 6;
      const sx = this.slipRight.x * rx + this.slipUp.x * ry + this.descentDir.x * along;
      const sy = this.slipRight.y * rx + this.slipUp.y * ry + this.descentDir.y * along;
      const sz = this.slipRight.z * rx + this.slipUp.z * ry + this.descentDir.z * along;

      this.slipstreamPos[b] = sx;
      this.slipstreamPos[b + 1] = sy;
      this.slipstreamPos[b + 2] = sz;
      this.slipstreamPos[b + 3] = sx - this.descentDir.x * len;
      this.slipstreamPos[b + 4] = sy - this.descentDir.y * len;
      this.slipstreamPos[b + 5] = sz - this.descentDir.z * len;
    }
    this.slipstreamGeo.attributes.position.needsUpdate = true;

    this.slipstreamMat.opacity = this.world.hasAtmosphere
      ? (0.14 + 0.2 * entryIntensity) * (1 - THREE.MathUtils.smoothstep(smoothT, 0.88, 1.0) * 0.5)
      : 0.12;

    // 6. Smooth, consistent cinematic camera framing the spacecraft & atmospheric glow below
    const microShake = this.world.hasAtmosphere ? entryIntensity * 0.08 : 0.02;
    const camX = Math.sin(elapsed * 0.55) * 0.65 + Math.sin(elapsed * 37) * microShake;
    const camY = 7.4 + Math.cos(elapsed * 0.45) * 0.3 + Math.cos(elapsed * 43) * microShake * 0.7;
    const camZ = 22.8 - smoothT * 1.6;
    camera.position.x = THREE.MathUtils.damp(camera.position.x, camX, 4.5, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, camY, 4.5, dt);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, camZ, 4.5, dt);
    camera.lookAt(0, -1.6, -3.5);

    if (Math.abs(camera.fov - 56) > 0.05) {
      camera.fov = THREE.MathUtils.damp(camera.fov, 56, 3.0, dt);
      camera.updateProjectionMatrix();
    }

    return { entryIntensity, rocketIntensity };
  }

  public dispose(): void {
    // Only dispose geometries/materials owned directly by this entry scene (never cloned space ship assets!)
    const sharedCraftNodes = new Set<THREE.Object3D>();
    this.clonedCraft.traverse((o) => sharedCraftNodes.add(o));

    this.scene.traverse((obj) => {
      if (sharedCraftNodes.has(obj)) return;
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh || (obj as THREE.Points).isPoints || (obj as THREE.LineSegments).isLineSegments) {
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) m?.dispose();
      }
    });
    this.localTextures.forEach((t) => t.dispose());
    this.localTextures.length = 0;
  }
}
