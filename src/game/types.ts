export type PlanetId =
  | 'mercury'
  | 'venus'
  | 'earth'
  | 'moon'
  | 'mars'
  | 'jupiter'
  | 'saturn'
  | 'uranus'
  | 'neptune'
  | 'pluto';

export type GameMode = 'loading' | 'space' | 'landing' | 'surface' | 'takeoff';

export type SurfaceGameKind = 'none' | 'stars' | 'race';
export type SpaceGameKind = 'none' | 'asteroids' | 'hoops' | 'race';

export type CharacterId = 'ayla' | 'elora';

export interface CharacterMeta {
  id: CharacterId;
  name: string;
  age: number;
  avatarUrl: string;
  targetHeight: number;
  knownBytes: number;
}

export const CHARACTER_LIST: CharacterMeta[] = [
  {
    id: 'ayla',
    name: 'Ayla',
    age: 5,
    avatarUrl: 'https://raw.githubusercontent.com/simpletut/3d-game-assets/main/other/ayla_avatar.png',
    targetHeight: 2.05,
    knownBytes: 15326684,
  },
  {
    id: 'elora',
    name: 'Elora',
    age: 3,
    avatarUrl: 'https://raw.githubusercontent.com/simpletut/3d-game-assets/main/other/elora_avatar.png',
    targetHeight: 1.62,
    knownBytes: 20173696,
  },
];

export const CHARACTER_MAP: Record<CharacterId, CharacterMeta> = {
  ayla: CHARACTER_LIST[0],
  elora: CHARACTER_LIST[1],
};

export interface SurfaceRaceStanding {
  name: string;
  colorHex: string;
  isPlayer: boolean;
  place: number;
  finished: boolean;
  finishTime: number | null;
}

export type SurfaceFootstepKind = 'dust' | 'rock' | 'ice' | 'metal' | 'grass';

export type WeatherKind =
  | 'none'
  | 'dust'
  | 'ash'
  | 'rain'
  | 'snow'
  | 'storm'
  | 'haze'
  | 'clouds';

export type ArchitectureKind =
  | 'solar_bunker'
  | 'thermal_dome'
  | 'launch_complex'
  | 'lunar_module'
  | 'mars_dome'
  | 'cloud_pavilion'
  | 'ice_bunker';

export type VehicleKind = 'perseverance' | 'sev' | 'hover_orange' | 'hover_gold' | 'hover_cyan' | 'hover_blue';

export type CreatureKind =
  | 'mercury_beetle'
  | 'venus_strider'
  | 'earth_deer'
  | 'moon_hopper'
  | 'mars_crab'
  | 'jupiter_ray'
  | 'saturn_glider'
  | 'uranus_jelly'
  | 'neptune_manta'
  | 'pluto_trilobite';

export interface PlanetDefinition {
  id: PlanetId;
  name: string;
  subtitle: string;
  isGasGiant: boolean;
  hasAtmosphere: boolean;
  hasBreathingMask: boolean;
  atmosphereDensity: number; // 0 (vacuum) to 1 (crushing Venus/gas giant)
  atmosphereColor: number;
  atmosphereIntensity: number;
  entryGlowColor: number;

  // Space scale (compressed so interplanetary trips take 20-60s)
  radius: number;
  orbitRadius: number; // distance from Sun (or parent for Moon)
  orbitAngle: number; // initial angle (radians)
  orbitSpeed: number; // gentle orbital angular velocity
  rotationSpeed: number;
  axialTilt: number;
  parentId?: PlanetId;
  rings?: {
    innerScale: number;
    outerScale: number;
    colorA: string;
    colorB: string;
    opacity: number;
  };
  textureKey?: keyof typeof NASA_ASSETS.textures;
  proceduralTexture?: 'mercury' | 'uranus';
  hasClouds?: boolean;

  // Surface world configuration
  skyColor: number;
  horizonColor: number;
  fogColor: number;
  fogDensity: number;
  sunLightColor: number;
  sunLightIntensity: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  sunDiskScale: number;
  sunElevation: number; // radians above horizon
  groundColor: string;
  groundSecondaryColor: string;
  rockColor: number;
  terrainRoughness: number;
  terrainMetalness: number;
  terrainHeightScale: number;
  terrainFrequency: number;
  hasCraterNoise?: boolean;
  hasCanyons?: boolean;
  hasWater?: boolean;
  hasLava?: boolean;
  hasTrees?: boolean;
  hasRingsInSky?: boolean;
  skyCompanion?: {
    textureKey: keyof typeof NASA_ASSETS.textures;
    size: number;
    position: [number, number, number];
    name: string;
  };
  gravity: number; // m/s^2 equivalent
  jumpVelocity: number;
  windLevel: number; // 0 to 1
  weather: WeatherKind;
  footstepKind: SurfaceFootstepKind;
  architecture: ArchitectureKind;
  buildingNames: [string, string, string];
  buildingAccentColor: number;
  vehicleKind: VehicleKind;
  vehicleName: string;
  creatureKind: CreatureKind;
  creatureName: string;
  npcKind: 'human' | 'engineer' | 'alien_cyan' | 'alien_amber' | 'alien_violet' | 'alien_ice';
  extraNasaModels: Array<{
    assetKey: NasaModelKey;
    label: string;
    offset: [number, number, number];
    targetSize: number;
    rotationY: number;
  }>;
  description: string;
  accentHex: string;
}

export interface DiscoveryTarget {
  id: string;
  name: string;
  assetKey: NasaModelKey;
  targetSize: number;
  parentId?: PlanetId;
  offsetFromParent?: [number, number, number];
  worldPosition?: [number, number, number];
  description: string;
}

export interface HudPlanetInfo {
  id: PlanetId;
  name: string;
  subtitle: string;
  distance: number;
  visited: boolean;
  isGasGiant: boolean;
  accentHex: string;
}

export interface SpacePlanetLabel {
  id: PlanetId;
  name: string;
  subtitle: string;
  x: number;
  y: number;
  distance: number;
  accentHex: string;
  isHovered: boolean;
}

export interface HudSnapshot {
  mode: GameMode;
  loadingProgress: number;
  loadingStage: string;
  loadingSurfaceName: string | null;

  // Space telemetry
  speed: number;
  maxSpeed: number;
  throttle: number;
  nearestPlanet: string;
  nearestPlanetId: PlanetId;
  nearestDistance: number;
  nearestIsGasGiant: boolean;
  discoveriesFound: number;
  discoveriesTotal: number;
  recentDiscovery: string | null;
  planetsVisited: number;
  planetsTotal: number;
  exrSkyLoaded: boolean;
  isSoftwareGl: boolean;

  // Surface telemetry
  currentWorld: PlanetDefinition | null;
  inVehicle: boolean;
  inShip: boolean;
  vehicleName: string;
  altitude: number;
  insideBuilding: string | null;
  nearPrompt: string | null;
  nearPromptKey: string | null;

  // Sequences
  sequencePhase: string | null;
  sequenceProgress: number;
  countdown: number | null;
  fadeOpacity: number;

  // Audio
  audioEnabled: boolean;
  audioUnlocked: boolean;
  narrationEnabled: boolean;
  narrationPlaying: boolean;
  narrationLabel: string | null;

  // Compass / navigation list
  planetList: HudPlanetInfo[];
  discoveryList: Array<{ id: string; name: string; found: boolean; distance: number }>;
  targetPlanetId: PlanetId | null;
  solarOverview: boolean;
  freeLook: boolean;
  orbitSpeedMultiplier: number;
  spaceLabels: SpacePlanetLabel[];
  tourActive: boolean;
  tourStopName: string;
  tourStopSubtitle: string;
  tourStopIndex: number;
  tourStopTotal: number;

  // Asteroid Dodge Game Mode (optional space mini-game)
  gameModeActive: boolean;
  gameModeOver: boolean;
  gameModeLives: number;
  gameModeMaxLives: number;
  gameModeScore: number;
  gameModeBestScore: number;
  gameModeHitFlash: number;
  gameModeLevel: number;
  gameModeSurvivalTime: number;
  gameModeRecharging: boolean;

  // Planet Surface Driving Game Modes (Star Tour & Race)
  surfaceGameMode: SurfaceGameKind;
  starTourCollected: number;
  starTourTotal: number;
  starTourDone: boolean;
  racePosition: number;
  raceTotalCars: number;
  raceProgress: number;
  raceDistanceLeft: number;
  raceCountdown: number | null;
  raceFinished: boolean;
  raceWinnerName: string | null;
  raceWinnerColor: string;
  raceStandings: SurfaceRaceStanding[];
  activeCharacter: CharacterId;
  characterLoadErrors: Partial<Record<CharacterId, string>>;
  playerLoadError: string | null;

  // Space Ship Game Modes (Hoop Tour & Space Race)
  spaceGameMode: SpaceGameKind;
  hoopTourCollected: number;
  hoopTourTotal: number;
  hoopTourNextPlanet: string;
  hoopTourDone: boolean;
  spaceRacePosition: number;
  spaceRaceTotalShips: number;
  spaceRaceProgress: number;
  spaceRaceDistanceLeft: number;
  spaceRaceCountdown: number | null;
  spaceRaceFinished: boolean;
  spaceRaceWinnerName: string | null;
  spaceRaceWinnerColor: string;
  spaceRaceStandings: SurfaceRaceStanding[];

  // Shared next-target arrow guide & screen reticle (tours & races)
  guideActive: boolean;
  guideLabel: string;
  guideDistance: number;
  guideAngleDeg: number;
  guideHint: string;
  guideUnit: 'm' | 'u';
  guideAccent: 'amber' | 'emerald';
  guideScreenX: number;
  guideScreenY: number;
  guideOnScreen: boolean;
  guideEdgeAngleDeg: number;
}

export const NASA_ASSETS = {
  lighting: {
    starmapExr:
      'https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004800/a004851/starmap_2020_4k.exr',
  },
  models: {
    shuttle:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Space%20Shuttle%20%28D%29/Space%20Shuttle%20%28D%29.glb',
    astronaut:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Astronaut/Astronaut.glb',
    issB:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/International%20Space%20Station%20%28ISS%29%20%28B%29/International%20Space%20Station%20%28ISS%29%20%28B%29.glb',
    hubble:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Hubble%20Space%20Telescope%20%28B%29/Hubble%20Space%20Telescope%20%28B%29.glb',
    voyager:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Voyager%20Probe%20%28B%29/Voyager%20Probe%20%28B%29.glb',
    cassini:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Cassini-Huygens%20%28A%29/Cassini-Huygens%20%28A%29.glb',
    juno:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Juno%20%28A%29/Juno%20%28A%29.glb',
    jwst:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/James%20Webb%20Space%20Telescope%20%28A%29/James%20Webb%20Space%20Telescope%20%28A%29.glb',
    vab:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Vehicle%20Assembly%20Building%20%28VAB%29/Vehicle%20Assembly%20Building%20%28VAB%29.glb',
    hdu1:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Habitat%20Demonstration%20Unit/Habitat%20Demonstration%20Unit%20%28part%201%29.glb',
    hdu2:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Habitat%20Demonstration%20Unit/Habitat%20Demonstration%20Unit%20%28part%202%29.glb',
    missionControl:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/JSC%20Mission%20Control%20Room/JSC%20Mission%20Control%20Room.glb',
    dsnDish:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Deep%20Space%20Network%2070-meter/Deep%20Space%20Network%2070-meter.glb',
    baseStation:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Base%20Station/Base%20Station.glb',
    perseverance:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Mars%202020%20Perseverance%20Rover/Mars%202020%20Perseverance%20Rover.glb',
    sev:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Space%20Exploration%20Vehicle/Space%20Exploration%20Vehicle.glb',
    apolloLM:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Apollo%20Lunar%20Module/Apollo%20Lunar%20Module.glb',
    vikingLander:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Viking%20Lander/Viking%20Lander.glb',
    ingenuity:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Ingenuity%20Mars%20Helicopter/Ingenuity%20Mars%20Helicopter.glb',
    mobileLauncher:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Mobile%20Launcher/Mobile%20Launcher%20%28assembled%29.glb',
    saturnV:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Saturn%20V/Saturn%20V.glb',
  },
  textures: {
    tycho:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/Images%20and%20Textures/Tycho%20Star%20Map/Tycho%20Star%20Map.jpg',
    venus:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/Images%20and%20Textures/Venus/Venus.jpg',
    earth:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/Images%20and%20Textures/Earth%20%28B%29/Earth%20%28B%29.jpg',
    moon:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/Images%20and%20Textures/Moon/Moon.jpg',
    mars:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/Images%20and%20Textures/Mars/Mars.jpg',
    jupiter:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/Images%20and%20Textures/Jupiter/Jupiter.jpg',
    saturn:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/Images%20and%20Textures/Saturn/Saturn.jpg',
    neptune:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/Images%20and%20Textures/Neptune/Neptune.jpg',
    pluto:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/Images%20and%20Textures/Pluto/Pluto.jpg',
    charon:
      'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/Images%20and%20Textures/Pluto%20-%20Charon/Pluto%20-%20Charon.jpg',
  },
} as const;

export type NasaModelKey = keyof typeof NASA_ASSETS.models;
export type NasaTextureKey = keyof typeof NASA_ASSETS.textures;
