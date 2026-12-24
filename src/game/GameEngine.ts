import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { AssetManager } from './assetLoader';
import { SoundEngine } from './audio';
import { NarrationManager } from './narration';
import { SpaceSceneController } from './spaceScene';
import { SurfaceSceneController } from './surfaceScene';
import { AtmosphericEntryScene } from './entryScene';
import { CharacterId, GameMode, HudSnapshot, PlanetDefinition, PlanetId } from './types';
import { PLANET_DEFINITIONS, PLANET_MAP } from './worldDefinitions';

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class GameEngine {
  private container: HTMLElement;
  private onHud: (snapshot: HudSnapshot) => void;

  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private camera: THREE.PerspectiveCamera;
  private envMapTexture: THREE.Texture | null = null;

  private isSoftwareGl: boolean;
  private assets: AssetManager;
  private audio = new SoundEngine();
  private narration!: NarrationManager;
  private space: SpaceSceneController;
  private entryScene: AtmosphericEntryScene | null = null;
  private surface: SurfaceSceneController | null = null;

  private mode: GameMode = 'loading';
  private loadingProgress = 0;
  private loadingStage = 'Initializing renderer';
  private loadingSurfaceName: string | null = null;

  private visitedPlanets = new Set<PlanetId>();
  private targetPlanetId: PlanetId | null = null;
  private activeCharacter: CharacterId = 'ayla';
  private recentDiscovery: string | null = null;
  private recentDiscoveryTimer = 0;

  // Landing / Take-off sequence state
  private sequenceTimer = 0;
  private sequenceDuration = 6.2;
  private sequenceWorld: PlanetDefinition | null = null;
  private sequencePhase: string | null = null;
  private countdown: number | null = null;
  private lastCountdownInt = 4;
  private fadeOpacity = 0;
  private landingStage: 'entry' | 'loading' | 'touchdown' = 'entry';
  private surfaceReady = false;
  private landingTouchdownDone = false;
  private rattleTimer = 0;

  // Narration sequence guards (prevent overlaps and duplicate triggers)
  private introNarrationPlayed = false;
  private pendingIntroNarration = false;
  private introNarrationDelay = 0;
  private landingNarrationFired = false;
  private pendingBackInSpaceNarration = false;
  private pendingGuidedTourStart = false;

  // Latest HUD cache fields
  private lastNearestPlanet = 'Earth';
  private lastNearestId: PlanetId = 'earth';
  private lastNearestDist = 0;
  private lastNearestGas = false;
  private lastCanLand = false;
  private lastNearShip = false;
  private lastNearVehicle = false;
  private lastAltitude = 0;
  private lastInsideBuilding: string | null = null;

  // Input & loop
  private startScreenActive = true;
  private keys: Record<string, boolean> = {};
  private clock = new THREE.Clock();
  private elapsed = 0;
  private hudEmitTimer = 0;
  private frameId = 0;
  private disposed = false;

  constructor(container: HTMLElement, onHud: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHud = onHud;
    this.isSoftwareGl = detectSoftwareGl();
    this.narration = new NarrationManager(() => {
      if (!this.disposed) this.emitHud();
    });

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.88;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    container.appendChild(this.renderer.domElement);

    // Camera
    this.camera = new THREE.PerspectiveCamera(60, w / h, 0.25, 8500);

    // Studio Environment Map (RoomEnvironment via PMREM) kept very subtle for space realism
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMapTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.assets = new AssetManager(maxAniso);
    this.assets.attachRenderer(this.renderer);
    this.space = new SpaceSceneController(maxAniso);
    this.space.scene.environment = this.envMapTexture;
    this.space.scene.environmentIntensity = 0.09;

    // GPU-only EffectComposer with OutputPass (required for proper ACES tone mapping + sRGB!)
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.renderPass = new RenderPass(this.space.scene, this.camera);
      this.composer.addPass(this.renderPass);
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(w, h),
        0.24,
        0.3,
        1.85
      );
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    }

    // Bind listeners
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.addEventListener('pointerleave', this.handlePointerLeave);
    this.renderer.domElement.addEventListener('wheel', this.handleWheel, { passive: false });

    this.emitHud();
    void this.boot();
  }

  private pointerDragging = false;
  private dragMoved = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private hoverPointerX = 0;
  private hoverPointerY = 0;
  private hoverPointerActive = false;
  private dragLookActive = false;
  private freeLookEnabled = false;

  private async boot(): Promise<void> {
    await this.space.populateAssets(this.assets, (fraction, label) => {
      this.loadingProgress = fraction;
      this.loadingStage = label;
      this.emitHud();
    });

    if (this.disposed) return;

    this.mode = 'space';
    this.loadingProgress = 1;
    this.loadingStage = 'Ready for launch';
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(this.space.shipGroup.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.space.shipGroup.quaternion);
    this.camera.position
      .copy(this.space.shipPos)
      .addScaledVector(fwd, -this.space.camDistance)
      .addScaledVector(up, 8.5);
    this.camera.lookAt(this.space.shipPos.clone().addScaledVector(fwd, 26));
    if (this.pendingGuidedTourStart && !this.startScreenActive) {
      this.pendingGuidedTourStart = false;
      this.space.startGuidedTour(this.camera);
    }
    this.clock.getDelta();
    this.emitHud();

    this.tick();
  }

  private endGuidedTour(): void {
    if (!this.space.tourActive) return;
    this.space.endGuidedTour(false, this.camera);
    this.dragLookActive = false;
    this.emitHud();
  }

  public skipGuidedTour(): void {
    this.endGuidedTour();
  }

  public toggleSolarOverview(): void {
    if (this.mode !== 'space' || this.space.getActiveSpaceGameMode() !== 'none') return;
    this.audio.unlock();
    this.endGuidedTour();
    this.space.overviewMode = !this.space.overviewMode;
    this.audio.playRadioBeep(false);
    this.emitHud();
  }

  public toggleGameMode(): void {
    if (this.mode !== 'space') return;
    this.audio.unlock();
    this.endGuidedTour();
    if (this.space.gameModeActive) {
      this.space.stopAsteroidGame();
      this.audio.playRadioBeep(false);
    } else {
      this.space.startAsteroidGame();
      this.dragLookActive = false;
      this.audio.playRadioBeep(true);
    }
    this.emitHud();
  }

  public restartGameMode(): void {
    if (this.mode !== 'space' || !this.space.gameModeActive) return;
    this.audio.unlock();
    this.space.restartAsteroidGame();
    this.audio.playRadioBeep(true);
    this.emitHud();
  }

  public startSpaceHoopTour(): void {
    if (this.mode !== 'space') return;
    this.audio.unlock();
    this.endGuidedTour();
    this.space.startHoopTour();
    this.dragLookActive = false;
    this.audio.playRadioBeep(true);
    this.emitHud();
  }

  public startSpaceRace(): void {
    if (this.mode !== 'space') return;
    this.audio.unlock();
    this.endGuidedTour();
    this.space.startSpaceRace();
    this.dragLookActive = false;
    this.audio.playCountdownBeep(false);
    this.emitHud();
  }

  public exitSpaceGame(): void {
    if (this.mode !== 'space' || this.space.getActiveSpaceGameMode() === 'none') return;
    this.audio.unlock();
    this.space.exitSpaceGame();
    this.dragLookActive = false;
    this.audio.playRadioBeep(false);
    this.emitHud();
  }

  public dismissStartScreen(): void {
    this.startScreenActive = false;
    this.visitedPlanets.clear();
    this.audio.unlock();
    this.narration.unlock();
    this.narration.preloadAll();
    if (this.mode === 'space') {
      this.space.startGuidedTour(this.camera);
    } else if (!this.space.tourCompleted) {
      this.pendingGuidedTourStart = true;
    }
    if (!this.introNarrationPlayed) {
      this.pendingIntroNarration = true;
      this.introNarrationDelay = 0.45;
    }
    this.emitHud();
  }

  public setOrbitSpeed(multiplier: number): void {
    this.space.orbitSpeedMultiplier = Math.max(0, multiplier);
    this.emitHud();
  }

  public toggleFreeLook(): void {
    this.freeLookEnabled = !this.freeLookEnabled;
    if (!this.freeLookEnabled) {
      this.dragLookActive = false;
      this.space.camYawOffset = 0;
      this.space.camPitchOffset = 0;
      if (this.surface) {
        this.surface.camYawOffset = 0;
        this.surface.camPitchOffset = 0;
      }
    }
    this.emitHud();
  }

  public setSpacePower(fraction: number): void {
    if (this.mode !== 'space' || this.space.gameModeActive) return;
    this.audio.unlock();
    this.space.setPower(fraction);
    this.emitHud();
  }

  public stopSpaceShip(): void {
    if (this.mode !== 'space' || this.space.gameModeActive) return;
    this.audio.unlock();
    this.space.stopShip();
    this.emitHud();
  }

  public setTargetPlanet(id: PlanetId | null): void {
    this.endGuidedTour();
    this.targetPlanetId = id;
    this.emitHud();
  }

  public warpToPlanet(id: PlanetId): void {
    if (this.mode !== 'space' || this.space.getActiveSpaceGameMode() !== 'none') return;
    this.audio.unlock();
    this.endGuidedTour();
    this.space.warpToPlanet(id);
    this.targetPlanetId = id;
    this.audio.playRadioBeep(true);
    this.emitHud();
  }

  public toggleAudio(): void {
    this.audio.unlock();
    const enabled = this.audio.toggle();
    this.narration.setExternallyMuted(!enabled);
    this.emitHud();
  }

  public toggleNarration(): void {
    this.narration.unlock();
    this.narration.toggle();
    this.emitHud();
  }

  public skipNarration(): void {
    this.narration.skip();
  }

  public boardShip(): void {
    if (this.mode !== 'surface' || !this.surface || this.surface.inShip) return;
    this.audio.unlock();
    this.surface.boardShip();
    this.dragLookActive = false;
    this.audio.playBoardChime(true);
    this.emitHud();
  }

  public exitShip(): void {
    if (this.mode !== 'surface' || !this.surface || !this.surface.inShip) return;
    this.audio.unlock();
    this.surface.exitShip();
    this.dragLookActive = false;
    this.audio.playBoardChime(false);
    this.emitHud();
  }

  public switchCharacter(id: CharacterId): void {
    if (this.mode !== 'surface' || !this.surface) return;
    if (this.surface.games.isActive()) return;
    this.audio.unlock();
    if (this.activeCharacter === id && this.surface.activeCharacter === id) return;
    this.activeCharacter = id;
    this.surface.switchCharacter(id);
    this.dragLookActive = false;
    this.audio.playBoardChime(id === 'ayla');
    this.emitHud();
  }

  public triggerPrimaryAction(): void {
    this.audio.unlock();
    if (this.mode === 'space' && this.lastCanLand && !this.space.gameModeActive) {
      void this.startLanding(this.lastNearestId);
    } else if (this.mode === 'surface' && this.surface?.inShip) {
      this.startTakeoff();
    } else if (this.mode === 'surface' && this.lastNearShip) {
      this.boardShip();
    } else if (this.mode === 'surface') {
      this.surface?.jump();
    }
  }

  public triggerVehicleToggle(): void {
    if (this.mode === 'surface' && this.surface && !this.surface.inShip && !this.surface.games.isActive()) {
      this.audio.unlock();
      this.surface.toggleVehicle();
      this.audio.playRadioBeep(false);
      this.emitHud();
    }
  }

  public startSurfaceStarTour(): void {
    if (this.mode !== 'surface' || !this.surface || this.surface.inShip) return;
    this.audio.unlock();
    this.surface.startStarTour();
    this.dragLookActive = false;
    this.audio.playRadioBeep(true);
    this.emitHud();
  }

  public startSurfaceRace(): void {
    if (this.mode !== 'surface' || !this.surface || this.surface.inShip) return;
    this.audio.unlock();
    this.surface.startRace();
    this.dragLookActive = false;
    this.audio.playCountdownBeep(false);
    this.emitHud();
  }

  public exitSurfaceGame(): void {
    if (this.mode !== 'surface' || !this.surface || !this.surface.games.isActive()) return;
    this.audio.unlock();
    this.surface.exitSurfaceGame();
    this.dragLookActive = false;
    this.audio.playRadioBeep(false);
    this.emitHud();
  }

  private startLanding(planetId: PlanetId): void {
    if (this.mode !== 'space') return;
    const world = PLANET_MAP[planetId];
    if (!world) return;

    this.mode = 'landing';
    this.landingStage = 'entry';
    this.surfaceReady = false;
    this.landingTouchdownDone = false;
    this.landingNarrationFired = false;
    this.pendingBackInSpaceNarration = false;
    this.sequenceWorld = world;
    this.sequenceTimer = 0;
    this.sequenceDuration = 7.2;
    this.loadingSurfaceName = null;
    this.loadingProgress = 0.05;
    this.loadingStage = `Preparing ${world.name}`;
    this.space.scene.fog = null;

    // Immediately switch into the clean, cloud-free cinematic atmospheric re-entry scene
    this.entryScene?.dispose();
    this.entryScene = new AtmosphericEntryScene(world, this.space.shipModelContainer);
    this.camera.position.set(0, 7.4, 22.8);
    this.camera.lookAt(0, -1.6, -3.5);
    this.camera.fov = 56;
    this.camera.updateProjectionMatrix();
    this.setActiveScene(this.entryScene.scene);
    this.fadeOpacity = 0.92;
    this.sequencePhase = this.entryScene.getPhaseLabel(0);
    this.audio.playRadioBeep(true);
    this.emitHud();

    // Load the actual surface environment quietly in the background — never shown half-loaded!
    const surface = new SurfaceSceneController(
      world,
      Math.min(8, this.renderer.capabilities.getMaxAnisotropy()),
      this.isSoftwareGl,
      this.renderer,
      this.activeCharacter
    );
    surface.scene.environment = this.envMapTexture;
    surface.scene.environmentIntensity = 0.14;

    void surface
      .build(this.assets, (frac, label) => {
        if (this.disposed || this.sequenceWorld?.id !== planetId) return;
        this.loadingProgress = frac;
        this.loadingStage = label;
        if (this.landingStage === 'loading') {
          this.sequencePhase = label;
        }
      })
      .then(() => {
        if (this.disposed || this.sequenceWorld?.id !== planetId) {
          surface.dispose();
          return;
        }
        surface.setShuttleBurn(0);
        surface.sequenceFx.setEntryGlow(world.entryGlowColor, 0);
        surface.shuttleGroup.position.set(0, 155, -8);
        surface.shuttleGroup.rotation.set(0.12, 0, 0);
        surface.resetSurfaceAtmosphere();
        surface.setCharactersVisible(false);
        surface.camYawOffset = 0;
        surface.camPitchOffset = 0;

        if (!this.isSoftwareGl) {
          const prevPos = this.camera.position.clone();
          const prevQuat = this.camera.quaternion.clone();
          this.camera.position.set(30, 84, 42);
          this.camera.lookAt(0, 162, -8);
          this.renderer.compile(surface.scene, this.camera);
          this.camera.position.copy(prevPos);
          this.camera.quaternion.copy(prevQuat);
        }

        this.surface = surface;
        const isFirstVisit = !this.visitedPlanets.has(planetId);
        if (isFirstVisit) {
          this.visitedPlanets.add(planetId);
        }
        this.surfaceReady = true;
        if (isFirstVisit) {
          this.emitHud();
        }
      })
      .catch((err) => {
        console.error('[Landing] Failed to load surface:', err);
        surface.dispose();
      });
  }

  private beginTouchdownSequence(): void {
    const surface = this.surface;
    const world = this.sequenceWorld;
    if (!surface || !world) return;

    this.entryScene?.dispose();
    this.entryScene = null;

    // Exact original touchdown and landing animation setup
    surface.setCharactersVisible(false);
    surface.camYawOffset = 0;
    surface.camPitchOffset = 0;
    surface.sequenceFx.resetParticles();
    surface.sequenceFx.setPlumeColor(world.isGasGiant ? 0xe2e8f0 : world.horizonColor);
    surface.shuttleGroup.position.set(0, 155, -8);
    surface.shuttleGroup.rotation.set(0.12, 0, 0);
    surface.resetSurfaceAtmosphere();
    this.camera.position.set(30, 84, 42);
    this.camera.lookAt(0, 162, -8);
    this.camera.fov = 60;
    this.camera.updateProjectionMatrix();
    this.setActiveScene(surface.scene);

    this.loadingSurfaceName = null;
    this.landingStage = 'touchdown';
    this.sequenceTimer = 0;
    this.sequenceDuration = 5.4;
    this.landingTouchdownDone = false;
    this.fadeOpacity = 1.0;
    this.sequencePhase = world.hasAtmosphere
      ? `Atmospheric Entry — ${world.name}`
      : `Powered Descent — ${world.name}`;
    this.emitHud();
  }

  private startTakeoff(): void {
    if (this.mode !== 'surface' || !this.surface) return;
    this.mode = 'takeoff';
    this.sequenceWorld = this.surface.world;
    this.sequenceTimer = 0;
    this.sequenceDuration = 9.0; // 3s ignition countdown + 6.0s heavy vertical ascent
    this.lastCountdownInt = 4;
    this.countdown = 3;
    this.fadeOpacity = 0;
    this.sequencePhase = 'Pre-Launch Countdown';
    this.surface.inShip = false;
    this.surface.setCharactersVisible(false);
    this.surface.sequenceFx.resetParticles();
    this.surface.sequenceFx.setPlumeColor(0xe2e8f0);
    this.audio.playCountdownBeep(false);
    this.emitHud();
  }

  private finishTakeoffToSpace(): void {
    const world = this.sequenceWorld;
    if (this.surface) {
      this.surface.dispose();
      this.surface = null;
    }
    this.assets.clearSurfaceAssets();
    this.setActiveScene(this.space.scene);
    if (world) {
      this.space.placeShipAbovePlanet(world.id);
    }
    this.mode = 'space';
    this.countdown = null;
    this.sequencePhase = null;
    this.fadeOpacity = 0.85;
    this.pendingBackInSpaceNarration = true;
    this.emitHud();
  }

  private setActiveScene(scene: THREE.Scene): void {
    if (this.renderPass) {
      this.renderPass.scene = scene;
    }
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
    if (this.bloomPass) this.bloomPass.resolution.set(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.startScreenActive) return;
    this.audio.unlock();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    const wasDown = this.keys[e.code];
    this.keys[e.code] = true;

    // Lock all controls during atmospheric entry — ONLY Arrow keys steer!
    if (this.mode === 'landing') {
      return;
    }

    // First keyboard press immediately ends the opening guided tour and falls through
    // so Space / Arrow keys take effect on that very same press (never interrupting intro.mp3).
    const isModifierOnly =
      e.code === 'ShiftLeft' ||
      e.code === 'ShiftRight' ||
      e.code === 'ControlLeft' ||
      e.code === 'ControlRight' ||
      e.code === 'AltLeft' ||
      e.code === 'AltRight' ||
      e.code === 'MetaLeft' ||
      e.code === 'MetaRight';
    if (this.mode === 'space' && this.space.tourActive && !isModifierOnly) {
      this.endGuidedTour();
    }

    if (!wasDown) {
      if (e.code === 'Space') {
        if (this.mode === 'space') {
          if (this.space.gameModeActive && this.space.gameModeOver) {
            this.restartGameMode();
          }
          // In regular space flight, Space is held to fly (mid speed, or full speed with Shift)
        } else {
          this.triggerPrimaryAction();
        }
      } else if (e.code === 'KeyL') {
        if (this.mode === 'space' && this.lastCanLand && !this.space.gameModeActive) {
          void this.startLanding(this.lastNearestId);
        }
      } else if (e.code === 'KeyE') {
        this.triggerVehicleToggle();
      } else if (e.code === 'KeyM') {
        this.toggleAudio();
      } else if (e.code === 'KeyO') {
        if (this.space.getActiveSpaceGameMode() === 'none') this.toggleSolarOverview();
      } else if (e.code === 'Escape') {
        if (this.mode === 'surface' && this.surface?.games.isActive()) {
          this.exitSurfaceGame();
        } else if (this.mode === 'surface' && this.surface?.inShip) {
          this.exitShip();
        } else if (this.mode === 'space' && this.space.getActiveSpaceGameMode() !== 'none') {
          this.exitSpaceGame();
        } else if (this.space.overviewMode) {
          this.toggleSolarOverview();
        }
      } else if (e.code === 'KeyC') {
        this.toggleFreeLook();
      } else if (e.code === 'KeyR') {
        this.dragLookActive = false;
        this.space.resetCameraLook();
        if (this.surface) {
          this.surface.camYawOffset = 0;
          this.surface.camPitchOffset = 0;
        }
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys[e.code] = false;
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.audio.unlock();
    this.pointerDragging = true;
    this.dragMoved = false;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.startScreenActive) return;
    if (this.mode === 'landing' || this.mode === 'takeoff') return;
    if (this.mode === 'space' && (this.space.tourActive || this.space.getActiveSpaceGameMode() !== 'none')) return;
    if (this.mode === 'surface' && this.surface?.games.isActive()) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    const rect = this.renderer.domElement.getBoundingClientRect();
    if (e.target === this.renderer.domElement && rect.width > 0 && rect.height > 0) {
      this.hoverPointerX = e.clientX - rect.left;
      this.hoverPointerY = e.clientY - rect.top;
      this.hoverPointerActive = true;
    }

    if (this.pointerDragging) {
      if (Math.abs(dx) + Math.abs(dy) > 1.5) this.dragMoved = true;
      if (this.mode === 'space') {
        if (this.space.overviewMode) {
          this.space.overviewYaw -= dx * 0.0055;
          this.space.overviewPitch = THREE.MathUtils.clamp(
            this.space.overviewPitch + dy * 0.0045,
            0.08,
            1.42
          );
        } else if (this.freeLookEnabled) {
          this.dragLookActive = true;
          this.space.camYawOffset -= dx * 0.0065;
          this.space.camPitchOffset = THREE.MathUtils.clamp(
            this.space.camPitchOffset + dy * 0.0055,
            -0.85,
            0.95
          );
        }
      } else if (this.mode === 'surface' && this.surface && this.freeLookEnabled) {
        this.dragLookActive = true;
        this.surface.camYawOffset -= dx * 0.0065;
        this.surface.camPitchOffset = THREE.MathUtils.clamp(
          this.surface.camPitchOffset + dy * 0.0055,
          -1.18,
          0.92
        );
      }
      return;
    }

    // Hover look with mouse or trackpad ONLY when Free Look is turned on (default is Camera Lock!)
    if (!this.freeLookEnabled || e.target !== this.renderer.domElement || this.dragLookActive) return;
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2; // -1..1
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2; // -1..1
    const dead = 0.08;
    const ax = Math.abs(nx) < dead ? 0 : (nx - Math.sign(nx) * dead) / (1 - dead);
    const ay = Math.abs(ny) < dead ? 0 : (ny - Math.sign(ny) * dead) / (1 - dead);

    if (this.mode === 'space' && !this.space.overviewMode) {
      this.space.camYawOffset = ax * Math.PI * 0.85;
      this.space.camPitchOffset = ay * 0.65;
    } else if (this.mode === 'surface' && this.surface) {
      this.surface.camYawOffset = -ax * Math.PI * 0.72;
      this.surface.camPitchOffset = ay < 0 ? ay * 1.05 : ay * 0.62;
    }
  };

  private handlePointerUp = (): void => {
    // Clicking without dragging releases custom drag angle so hover-look works again
    if (this.pointerDragging && !this.dragMoved) {
      this.dragLookActive = false;
    }
    this.pointerDragging = false;
  };

  private handlePointerLeave = (): void => {
    this.hoverPointerActive = false;
    if (!this.dragLookActive && !this.pointerDragging) {
      this.space.camYawOffset = 0;
      this.space.camPitchOffset = 0;
      if (this.surface) {
        this.surface.camYawOffset = 0;
        this.surface.camPitchOffset = 0;
      }
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (this.mode !== 'space' || this.space.gameModeActive) return;
    if (this.space.overviewMode) {
      this.space.overviewDistance = THREE.MathUtils.clamp(
        this.space.overviewDistance + e.deltaY * 1.9,
        420,
        4800
      );
    } else {
      this.space.camDistance = THREE.MathUtils.clamp(
        this.space.camDistance + e.deltaY * 0.05,
        16,
        95
      );
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private renderScene(scene: THREE.Scene): void {
    if (this.composer && !this.isSoftwareGl) {
      if (this.renderPass) this.renderPass.scene = scene;
      if (this.bloomPass) this.bloomPass.enabled = scene === this.space.scene;
      this.composer.render();
    } else {
      this.renderer.render(scene, this.camera);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;
    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    this.elapsed += dt;

    if (this.recentDiscoveryTimer > 0) {
      this.recentDiscoveryTimer -= dt;
      if (this.recentDiscoveryTimer <= 0) {
        this.recentDiscovery = null;
      }
    }

    // Gently fade black transition curtain out when entering space
    if (this.mode === 'space' && this.fadeOpacity > 0) {
      this.fadeOpacity = Math.max(0, this.fadeOpacity - dt * 1.4);
    }

    // Play intro narration once after START and initial Solar System view settle
    if (
      this.mode === 'space' &&
      !this.startScreenActive &&
      this.pendingIntroNarration &&
      !this.introNarrationPlayed
    ) {
      this.introNarrationDelay -= dt;
      if (this.introNarrationDelay <= 0) {
        this.pendingIntroNarration = false;
        this.introNarrationPlayed = true;
        this.narration.playIntro();
      }
    }

    // Play return-to-space narration after take-off animation & fade curtain finish
    if (
      this.mode === 'space' &&
      this.pendingBackInSpaceNarration &&
      this.fadeOpacity <= 0.05
    ) {
      this.pendingBackInSpaceNarration = false;
      this.narration.playBackInSpace();
    }

    let rocketIntensity = 0;
    let entryIntensity = 0;
    let surfaceMoving = false;
    let surfaceRunning = false;
    let vehicleSpeedRatio = 0;

    if (this.mode === 'space') {
      if (this.space.gameModeActive) {
        this.space.updateAsteroidGame(
          dt,
          this.elapsed,
          this.keys,
          this.camera,
          () => {
            this.audio.playImpactExplosion();
            this.emitHud();
          },
          () => {
            this.emitHud();
          }
        );
        this.lastCanLand = false;
      } else {
        const res = this.space.updateFlight(
          dt,
          this.elapsed,
          this.keys,
          this.camera,
          this.targetPlanetId,
          (foundName) => {
            this.recentDiscovery = foundName;
            this.recentDiscoveryTimer = 4.5;
            this.audio.playRadioBeep(true);
            this.emitHud();
          },
          {
            onHoopPass: (collected, total) => {
              this.audio.playHoopCheck(collected, total);
              this.emitHud();
            },
            onGatePass: (passed, total) => {
              this.audio.playHoopCheck(passed, total);
            },
            onTourComplete: () => {
              this.audio.playVictoryFanfare();
              this.emitHud();
            },
            onCountdownTick: (val) => {
              this.audio.playCountdownBeep(val === null);
              this.emitHud();
            },
            onRaceFinish: () => {
              this.audio.playVictoryFanfare();
              this.emitHud();
            },
          }
        );
        this.lastNearestPlanet = res.nearestPlanet.def.name;
        this.lastNearestId = res.nearestPlanet.def.id;
        this.lastNearestDist = res.nearestDistance;
        this.lastNearestGas = res.nearestPlanet.def.isGasGiant;
        this.lastCanLand = false;

        // Only trigger atmospheric entry when the rocket actually hits the planet!
        if (res.hitPlanet) {
          void this.startLanding(res.hitPlanet.def.id);
        }
      }
      this.renderScene(this.space.scene);
    } else if (this.mode === 'landing') {
      const world = this.sequenceWorld;
      if (this.landingStage === 'entry' && this.entryScene && world) {
        this.sequenceTimer += dt;
        const t = Math.min(1, this.sequenceTimer / this.sequenceDuration);

        // Smooth crossfade from space into clean atmospheric entry
        if (this.fadeOpacity > 0 && t < 0.88) {
          this.fadeOpacity = Math.max(0, this.fadeOpacity - dt * 1.45);
        } else if (t >= 0.88) {
          // Gentle fade-out curtain right as atmospheric descent completes
          this.fadeOpacity = Math.min(1, (t - 0.88) / 0.12);
        }

        const entryState = this.entryScene.update(dt, this.elapsed, t, this.keys, this.camera);
        entryIntensity = entryState.entryIntensity;
        rocketIntensity = entryState.rocketIntensity;
        this.sequencePhase = this.entryScene.getPhaseLabel(t);

        if (world.hasAtmosphere && entryIntensity > 0.25) {
          this.rattleTimer -= dt;
          if (this.rattleTimer <= 0) {
            this.rattleTimer = 0.22 + Math.random() * 0.12;
            this.audio.playRattleBurst();
          }
        }

        this.renderScene(this.entryScene.scene);

        if (t >= 1) {
          this.fadeOpacity = 1.0;
          if (this.surfaceReady && this.surface) {
            this.beginTouchdownSequence();
          } else {
            this.landingStage = 'loading';
            this.loadingSurfaceName = world.name;
            this.sequencePhase = this.loadingStage || `Preparing ${world.name}`;
            this.emitHud();
          }
        }
      } else if (this.landingStage === 'loading' && world) {
        if (this.entryScene) {
          this.renderScene(this.entryScene.scene);
        }
        if (this.surfaceReady && this.surface) {
          this.beginTouchdownSequence();
        }
      } else if (this.landingStage === 'touchdown' && this.surface && world) {
        this.sequenceTimer += dt;
        const t = Math.min(1, this.sequenceTimer / this.sequenceDuration);

        // Smoothly lift curtain from Atmospheric Entry into Touchdown & Landing
        if (this.fadeOpacity > 0) {
          this.fadeOpacity = Math.max(0, this.fadeOpacity - dt * 1.6);
        }

        this.sequencePhase = this.surface.sequenceFx.getEntryPhaseLabel(world, t);

        // Silky-smooth continuous vertical descent (decisive fall -> gentle flare -> soft touchdown, zero stall!)
        const startY = 155;
        const braking = 1 - Math.pow(1 - t, 2.05);
        const y = THREE.MathUtils.lerp(startY, 0.04, braking);
        const z = THREE.MathUtils.lerp(-8, 0, THREE.MathUtils.smoothstep(t, 0.0, 0.92));
        // Gimbal smoothly from slight entry tilt to dead upright before touchdown
        const pitch = THREE.MathUtils.lerp(0.12, 0, THREE.MathUtils.smoothstep(t, 0.15, 0.82));
        this.surface.shuttleGroup.position.set(0, y, z);
        this.surface.shuttleGroup.rotation.set(pitch, 0, 0);

        // Keep sky clouds, water, beacons, and wildlife smoothly animated during descent
        this.surface.stepAmbientAnimations(dt, this.elapsed);

        // Atmospheric entry plasma glow wrapping around the lower rocket skirt
        if (world.hasAtmosphere && t < 0.56) {
          entryIntensity = Math.sin((t / 0.56) * Math.PI) * (0.4 + world.atmosphereDensity * 0.6);
          this.surface.sequenceFx.setEntryGlow(world.entryGlowColor, entryIntensity * 0.8, dt, this.elapsed);
          this.rattleTimer -= dt;
          if (this.rattleTimer <= 0) {
            this.rattleTimer = 0.16 + Math.random() * 0.1;
            this.audio.playRattleBurst();
          }
        } else {
          this.surface.sequenceFx.setEntryGlow(world.entryGlowColor, 0, dt, this.elapsed);
        }

        // Smooth bottom 5 F-1 retro-rocket burn curve
        if (t > 0.18 && t < 0.98) {
          const burnIn = THREE.MathUtils.smoothstep(t, 0.18, 0.36);
          const burnOut = 1 - THREE.MathUtils.smoothstep(t, 0.84, 0.98);
          rocketIntensity = THREE.MathUtils.clamp(burnIn * burnOut, 0, 1);
        } else {
          rocketIntensity = 0;
        }
        this.surface.setShuttleBurn(rocketIntensity);

        // Smooth billowing radial exhaust dust as the rocket nears the pad
        if (y < 40 && t < 0.96) {
          const proximity = 1 - y / 40;
          this.surface.sequenceFx.emitBurst(
            new THREE.Vector3(0, 0.35, z),
            Math.max(1, Math.round(proximity * 4)),
            13 + proximity * 14,
            0.38,
            2.2 + proximity * 2.5
          );
        }

        // Final touchdown dust wave
        if (t > 0.92 && !this.landingTouchdownDone) {
          this.landingTouchdownDone = true;
          this.surface.sequenceFx.emitBurst(new THREE.Vector3(0, 0.5, 0), 72, 22, 1.35, 5.8);
          this.audio.playTouchdownThump();
        }
        this.surface.sequenceFx.updateParticles(dt);

        // Fluid cinematic camera tracking descent with subtle sine micro-tremor (no jarring random jumps!)
        const tremor = entryIntensity * 0.28 + rocketIntensity * 0.18;
        const shakeX = Math.sin(this.elapsed * 42) * tremor;
        const shakeY = Math.cos(this.elapsed * 53) * tremor * 0.7;
        const camGoalX = Math.sin(t * 0.95) * 18 + 26 + shakeX;
        const camGoalY = Math.max(8.5, y * 0.48 + 11) + shakeY;
        const camGoalZ = z + 42;
        this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, camGoalX, 6.5, dt);
        this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, camGoalY, 6.5, dt);
        this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, camGoalZ, 6.5, dt);
        this.camera.lookAt(0, y + 11.5, z);

        this.renderScene(this.surface.scene);

        if (t >= 1) {
          this.surface.setShuttleBurn(0);
          this.surface.sequenceFx.setEntryGlow(world.entryGlowColor, 0, dt, this.elapsed);
          this.surface.resetCharactersToPad();
          this.surface.setCharactersVisible(true);
          this.surface.camYawOffset = 0;
          this.surface.camPitchOffset = 0;
          this.dragLookActive = false;
          this.mode = 'surface';
          this.sequencePhase = null;
          this.emitHud();
          if (!this.landingNarrationFired) {
            this.landingNarrationFired = true;
            this.narration.playLanding(world.id);
          }
        }
      }
    } else if (this.mode === 'surface' && this.surface) {
      const sRes = this.surface.update(dt, this.elapsed, this.keys, this.camera, false, {
        onStarCollect: (collected, total) => {
          this.audio.playStarCollect(collected, total);
          this.emitHud();
        },
        onGatePass: (passed, total) => {
          this.audio.playHoopCheck(passed, total);
        },
        onTourComplete: () => {
          this.audio.playVictoryFanfare();
          this.emitHud();
        },
        onCountdownTick: (val) => {
          this.audio.playCountdownBeep(val === null);
          this.emitHud();
        },
        onRaceFinish: () => {
          this.audio.playVictoryFanfare();
          this.emitHud();
        },
      });
      surfaceMoving = sRes.moving;
      surfaceRunning = sRes.running;
      vehicleSpeedRatio = sRes.vehicleSpeedRatio;
      this.lastAltitude = sRes.altitude;
      this.lastInsideBuilding = sRes.insideBuilding;
      this.lastNearShip = sRes.nearShip;
      this.lastNearVehicle = sRes.nearVehicle;
      this.renderScene(this.surface.scene);
    } else if (this.mode === 'takeoff' && this.surface && this.sequenceWorld) {
      this.sequenceTimer += dt;
      this.surface.update(dt, this.elapsed, this.keys, this.camera, true);

      if (this.sequenceTimer < 3.0) {
        // Countdown & main engine ignition phase
        const rem = Math.ceil(3.0 - this.sequenceTimer);
        if (rem !== this.lastCountdownInt && rem > 0) {
          this.lastCountdownInt = rem;
          this.countdown = rem;
          this.audio.playCountdownBeep(false);
        }
        this.sequencePhase =
          this.sequenceTimer > 2.0 ? `T-Minus ${rem} — Main Engine Ignition` : `T-Minus ${rem} — Ignition Sequence`;
        rocketIntensity = this.sequenceTimer > 1.9 ? Math.min(1, (this.sequenceTimer - 1.9) * 0.95) : 0.04;
        this.surface.setShuttleBurn(rocketIntensity);
        if (this.sequenceTimer > 1.95) {
          this.surface.sequenceFx.emitBurst(new THREE.Vector3(0, 0.35, 0), 7, 22, 0.4, 2.8);
        }
        const shake = rocketIntensity * 0.72;
        this.camera.position.set(
          34 + (Math.random() - 0.5) * shake,
          10 + (Math.random() - 0.5) * shake,
          44 + (Math.random() - 0.5) * shake
        );
        this.camera.lookAt(0, 14, 0);
      } else {
        // Heavy Saturn V vertical liftoff: slow thunderous pad clear, exponential acceleration, slight gravity turn
        if (this.countdown !== null) {
          this.countdown = null;
          this.audio.playCountdownBeep(true);
        }
        const ascentT = Math.min(1, (this.sequenceTimer - 3.0) / 6.0);
        const climb = Math.pow(ascentT, 2.75) * 290;
        const turnT = Math.max(0, (ascentT - 0.25) / 0.75);
        const pitch = -turnT * 0.26;
        const downrangeZ = -(turnT * turnT) * 42;
        this.sequencePhase =
          ascentT < 0.28 ? 'Liftoff — Clearing Tower' : ascentT < 0.65 ? 'Max-Q — Vertical Ascent' : 'Pitching to Orbit';

        this.surface.shuttleGroup.position.set(0, 0.04 + climb, downrangeZ);
        this.surface.shuttleGroup.rotation.set(pitch, 0, 0);

        rocketIntensity = this.sequenceWorld.hasAtmosphere ? 1.0 - ascentT * 0.25 : 0.95;
        this.surface.setShuttleBurn(rocketIntensity);
        // Continuous downward fire-and-smoke column right underneath the rising F-1 engine bells
        const exhaustY = Math.max(0.35, climb - 1.2);
        this.surface.sequenceFx.emitBurst(
          new THREE.Vector3(0, exhaustY, downrangeZ),
          6,
          climb < 30 ? 22 : 11,
          climb < 30 ? 0.2 : -9,
          climb < 30 ? 2.6 : -2
        );

        // Darken sky smoothly as rocket climbs above atmosphere
        const skyColor = new THREE.Color(this.sequenceWorld.skyColor).lerp(new THREE.Color(0x02040a), ascentT * 0.94);
        this.surface.scene.background = skyColor;
        this.fadeOpacity = ascentT > 0.74 ? (ascentT - 0.74) / 0.26 : 0;

        // Heroic low launchpad camera looking upward as the tall rocket roars into the sky
        const shake = Math.max(0, 1 - ascentT * 0.85) * 0.92;
        this.camera.position.set(
          36 + ascentT * 18 + (Math.random() - 0.5) * shake,
          10 + climb * 0.35 + (Math.random() - 0.5) * shake,
          48 + ascentT * 22
        );
        this.camera.lookAt(0, climb + 14, downrangeZ);

        if (ascentT >= 1) {
          this.finishTakeoffToSpace();
        }
      }
      if (this.surface) {
        this.surface.sequenceFx.updateParticles(dt);
        this.renderScene(this.surface.scene);
      } else {
        this.renderScene(this.space.scene);
      }
    }

    // Update procedural Web Audio soundscape
    this.audio.update({
      dt,
      mode: this.mode,
      throttle: this.mode === 'landing' ? 1.0 : this.space.throttle,
      windLevel: this.surface?.world.windLevel ?? 0,
      airless: this.surface?.world.hasBreathingMask ?? false,
      moving: surfaceMoving,
      running: surfaceRunning,
      inVehicle: this.surface?.inVehicle ?? false,
      isHover: this.surface?.isHoverVehicle ?? false,
      vehicleSpeedRatio,
      footstepKind: this.surface?.world.footstepKind ?? 'rock',
      rocketIntensity,
      entryIntensity,
      hasCreatures: !!this.surface && !this.surface.world.hasBreathingMask,
      tourActive: this.space.tourActive,
    });

    // Throttled HUD emission (~12 Hz normally, ~38 Hz while tracking a live target reticle or hit flash)
    this.hudEmitTimer += dt;
    const guideRunning =
      (this.mode === 'surface' && Boolean(this.surface?.games.guideActive)) ||
      (this.mode === 'space' && this.space.games.guideActive);
    const emitInterval =
      (this.space.gameModeActive && this.space.gameHitFlash > 0.01) || guideRunning
        ? 0.025
        : 0.085;
    if (this.hudEmitTimer >= emitInterval) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private emitHud(): void {
    const planetList = PLANET_DEFINITIONS.map((def) => {
      const node = this.space.planets.get(def.id);
      const dist = node ? Math.max(0, Math.round(this.space.shipPos.distanceTo(node.worldPos) - def.radius)) : 0;
      return {
        id: def.id,
        name: def.name,
        subtitle: def.subtitle,
        distance: dist,
        visited: this.visitedPlanets.has(def.id),
        isGasGiant: def.isGasGiant,
        accentHex: def.accentHex,
      };
    });

    const discoveryList = this.space.discoveries.map((d) => ({
      id: d.def.id,
      name: d.def.name,
      found: d.found,
      distance: Math.round(this.space.shipPos.distanceTo(d.worldPos)),
    }));

    let nearPrompt: string | null = null;
    let nearPromptKey: string | null = null;
    if (this.mode === 'space' && this.lastCanLand && !this.space.gameModeActive) {
      nearPrompt = this.lastNearestGas
        ? `Land on ${this.lastNearestPlanet} Cloud City`
        : `Land on ${this.lastNearestPlanet}`;
      nearPromptKey = 'L';
    } else if (this.mode === 'surface' && this.surface) {
      if (this.surface.inShip || this.surface.games.isActive()) {
        nearPrompt = null;
        nearPromptKey = null;
      } else if (this.surface.inVehicle) {
        nearPrompt = `Exit ${this.surface.world.vehicleName}`;
        nearPromptKey = 'E';
      } else if (this.lastNearShip) {
        nearPrompt = 'Board Rocket';
        nearPromptKey = 'SPACE';
      } else if (this.lastNearVehicle) {
        nearPrompt = `Drive ${this.surface.world.vehicleName}`;
        nearPromptKey = 'E';
      }
    }

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const spaceLabels =
      this.mode === 'space' && !this.space.gameModeActive && !this.space.tourActive
        ? this.space.getScreenLabels(
            this.camera,
            w,
            h,
            this.hoverPointerX,
            this.hoverPointerY,
            this.hoverPointerActive,
            this.targetPlanetId
          )
        : [];
    const tourHud = this.space.getTourHudInfo();

    this.onHud({
      mode: this.mode,
      loadingProgress: this.loadingProgress,
      loadingStage: this.loadingStage,
      loadingSurfaceName: this.loadingSurfaceName,
      speed: Math.round(this.space.speed),
      maxSpeed: this.space.maxSpeed,
      throttle: this.space.throttle,
      nearestPlanet: this.lastNearestPlanet,
      nearestPlanetId: this.lastNearestId,
      nearestDistance: Math.round(this.lastNearestDist),
      nearestIsGasGiant: this.lastNearestGas,
      discoveriesFound: this.space.discoveries.filter((d) => d.found).length,
      discoveriesTotal: this.space.discoveries.length,
      recentDiscovery: this.recentDiscovery,
      planetsVisited: this.visitedPlanets.size,
      planetsTotal: PLANET_DEFINITIONS.length,
      exrSkyLoaded: this.space.skyIsExr,
      isSoftwareGl: this.isSoftwareGl,
      currentWorld: this.surface?.world ?? null,
      inShip: this.surface?.inShip ?? false,
      inVehicle: this.surface?.inVehicle ?? false,
      vehicleName: this.surface?.world.vehicleName ?? '',
      altitude: Math.round(this.lastAltitude * 10) / 10,
      insideBuilding: this.lastInsideBuilding,
      nearPrompt,
      nearPromptKey,
      sequencePhase: this.sequencePhase,
      sequenceProgress: this.sequenceDuration > 0 ? Math.min(1, this.sequenceTimer / this.sequenceDuration) : 0,
      countdown: this.countdown,
      fadeOpacity: this.fadeOpacity,
      audioEnabled: this.audio.isEnabled(),
      audioUnlocked: this.audio.isUnlocked(),
      narrationEnabled: this.narration.isEnabled(),
      narrationPlaying: this.narration.isPlaying(),
      narrationLabel: this.narration.getCurrentLabel(),
      planetList,
      discoveryList,
      targetPlanetId: this.targetPlanetId,
      solarOverview: this.space.overviewMode,
      freeLook: this.freeLookEnabled,
      orbitSpeedMultiplier: this.space.orbitSpeedMultiplier,
      spaceLabels,
      tourActive: tourHud.active,
      tourStopName: tourHud.name,
      tourStopSubtitle: tourHud.subtitle,
      tourStopIndex: tourHud.index,
      tourStopTotal: tourHud.total,
      gameModeActive: this.space.gameModeActive,
      gameModeOver: this.space.gameModeOver,
      gameModeLives: this.space.gameLives,
      gameModeMaxLives: this.space.gameMaxLives,
      gameModeScore: this.space.gameScore,
      gameModeBestScore: this.space.gameBestScore,
      gameModeHitFlash: this.space.gameHitFlash,
      gameModeLevel: this.space.gameLevel,
      gameModeSurvivalTime: Math.floor(this.space.gameSurvivalTime),
      gameModeRecharging: this.space.gameRecharging,
      surfaceGameMode: this.surface?.games.activeMode ?? 'none',
      starTourCollected: this.surface?.games.starCollected ?? 0,
      starTourTotal: this.surface?.games.starTotal ?? 10,
      starTourDone: this.surface?.games.tourDone ?? false,
      racePosition: this.surface?.games.racePosition ?? 1,
      raceTotalCars: this.surface?.games.raceTotalCars ?? 5,
      raceProgress: this.surface?.games.raceProgress ?? 0,
      raceDistanceLeft: this.surface?.games.raceDistanceLeft ?? 0,
      raceCountdown: this.surface?.games.raceCountdown ?? null,
      raceFinished: this.surface?.games.raceFinished ?? false,
      raceWinnerName: this.surface?.games.raceWinnerName ?? null,
      raceWinnerColor: this.surface?.games.raceWinnerColor ?? '#38bdf8',
      raceStandings: this.surface?.games.raceStandings ?? [],
      activeCharacter: this.surface?.activeCharacter ?? this.activeCharacter,
      characterLoadErrors: this.surface ? { ...this.surface.characterLoadErrors } : {},
      playerLoadError: this.surface?.playerLoadError ?? null,
      spaceGameMode: this.space.getActiveSpaceGameMode(),
      hoopTourCollected: this.space.games.hoopCollected,
      hoopTourTotal: this.space.games.hoopTotal,
      hoopTourNextPlanet: this.space.games.nextHoopPlanet,
      hoopTourDone: this.space.games.tourDone,
      spaceRacePosition: this.space.games.racePosition,
      spaceRaceTotalShips: this.space.games.raceTotalShips,
      spaceRaceProgress: this.space.games.raceProgress,
      spaceRaceDistanceLeft: this.space.games.raceDistanceLeft,
      spaceRaceCountdown: this.space.games.raceCountdown,
      spaceRaceFinished: this.space.games.raceFinished,
      spaceRaceWinnerName: this.space.games.raceWinnerName,
      spaceRaceWinnerColor: this.space.games.raceWinnerColor,
      spaceRaceStandings: this.space.games.raceStandings,
      guideActive:
        this.mode === 'surface'
          ? Boolean(this.surface?.games.guideActive)
          : this.mode === 'space'
          ? this.space.games.guideActive
          : false,
      guideLabel:
        this.mode === 'surface'
          ? this.surface?.games.guideLabel ?? ''
          : this.space.games.guideLabel,
      guideDistance:
        this.mode === 'surface'
          ? this.surface?.games.guideDistance ?? 0
          : this.space.games.guideDistance,
      guideAngleDeg:
        this.mode === 'surface'
          ? this.surface?.games.guideAngleDeg ?? 0
          : this.space.games.guideAngleDeg,
      guideHint:
        this.mode === 'surface'
          ? this.surface?.games.guideHint ?? 'AHEAD'
          : this.space.games.guideHint,
      guideUnit: this.mode === 'surface' ? 'm' : 'u',
      guideAccent:
        (this.mode === 'surface' ? this.surface?.games.activeMode : this.space.games.activeMode) === 'race'
          ? 'emerald'
          : 'amber',
      guideScreenX:
        this.mode === 'surface'
          ? this.surface?.games.guideScreenX ?? 0.5
          : this.space.games.guideScreenX,
      guideScreenY:
        this.mode === 'surface'
          ? this.surface?.games.guideScreenY ?? 0.5
          : this.space.games.guideScreenY,
      guideOnScreen:
        this.mode === 'surface'
          ? Boolean(this.surface?.games.guideOnScreen)
          : this.space.games.guideOnScreen,
      guideEdgeAngleDeg:
        this.mode === 'surface'
          ? this.surface?.games.guideEdgeAngleDeg ?? 0
          : this.space.games.guideEdgeAngleDeg,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('pointerleave', this.handlePointerLeave);
    this.renderer.domElement.removeEventListener('wheel', this.handleWheel);

    this.entryScene?.dispose();
    this.entryScene = null;
    this.surface?.dispose();
    this.assets.disposeLoaders();
    this.audio.dispose();
    this.narration.dispose();
    this.envMapTexture?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
