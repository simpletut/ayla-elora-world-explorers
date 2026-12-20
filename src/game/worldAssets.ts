import { PlanetId } from './types';

export interface PbrTextureSetUrls {
  id: string;
  color: string;
  normal: string;
  roughness: string;
}

export interface WorldModelSpec {
  id: string;
  url: string;
  count: number;
  minScale: number;
  maxScale: number;
  highPoly?: boolean; // >100k triangles: keep count very small
  tintHex?: number;
  alignYOffset?: number;
}

export interface WorldVisualProfile {
  flatGround: PbrTextureSetUrls;
  steepGround: PbrTextureSetUrls;
  groundRepeat: number;
  wallTex: PbrTextureSetUrls;
  floorTex: PbrTextureSetUrls;
  hdrSky: string;
  hdrBackgroundVisible: boolean; // false on airless worlds (black starry sky)
  hdrEnvIntensity: number;
  rocks: WorldModelSpec[];
  plants: WorldModelSpec[];
  props: WorldModelSpec[];
  hasEarthWildlife?: boolean;
  inhabitants: Array<{
    kind: 'soldier' | 'robot' | 'xbot';
    count: number;
    tintHex?: number;
    scale: number;
    emissiveHex?: number;
  }>;
}

const phTex = (id: string, colorSuffix = 'diff'): PbrTextureSetUrls => ({
  id,
  color: `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${id}/${id}_${colorSuffix}_1k.jpg`,
  normal: `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${id}/${id}_nor_gl_1k.jpg`,
  roughness: `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${id}/${id}_rough_1k.jpg`,
});

const phModel = (id: string): string =>
  `https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/${id}/${id}_1k.gltf`;

export const WORLD_GROUND_TEXTURES = {
  // Moon / Mercury
  moon_01: phTex('moon_01'),
  moon_dusted_01: phTex('moon_dusted_01'),
  moon_meteor_02: phTex('moon_meteor_02'),
  moon_footprints_01: phTex('moon_footprints_01'),
  // Mars
  red_laterite_soil_stones: phTex('red_laterite_soil_stones'),
  mud_cracked_dry_03: phTex('mud_cracked_dry_03'),
  rocky_terrain_02: phTex('rocky_terrain_02'),
  sandstone_cracks: phTex('sandstone_cracks'),
  // Venus / volcanic
  rock_boulder_dry: phTex('rock_boulder_dry'),
  dry_riverbed_rock: phTex('dry_riverbed_rock'),
  volcanic_rock_tiles: phTex('volcanic_rock_tiles'),
  // Earth
  aerial_grass_rock: phTex('aerial_grass_rock'),
  leafy_grass: phTex('leafy_grass'),
  sparse_grass: phTex('sparse_grass'),
  forrest_ground_01: phTex('forrest_ground_01'),
  brown_mud_leaves_01: phTex('brown_mud_leaves_01'),
  coast_sand_01: phTex('coast_sand_01'),
  sand_01: phTex('sand_01'),
  // Pluto / icy
  snow_02: phTex('snow_02'),
  snow_01: phTex('snow_01'),
  snow_field_aerial: phTex('snow_field_aerial', 'col'),
  // Generic rock
  gray_rocks: phTex('gray_rocks'),
  rock_face_03: phTex('rock_face_03'),
  aerial_rocks_02: phTex('aerial_rocks_02'),
  gravelly_sand: phTex('gravelly_sand'),
} as const;

export const WORLD_BUILDING_TEXTURES = {
  concrete_wall_003: phTex('concrete_wall_003'),
  concrete_floor_worn_001: phTex('concrete_floor_worn_001'),
  metal_plate: phTex('metal_plate'),
  metal_plate_02: phTex('metal_plate_02'),
  blue_metal_plate: phTex('blue_metal_plate'),
  corrugated_iron: phTex('corrugated_iron'),
  factory_wall: phTex('factory_wall'),
  rusty_metal_02: phTex('rusty_metal_02'),
  red_brick: phTex('red_brick'),
} as const;

export const WORLD_HDR_SKIES = {
  earthDay:
    'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/kloofendal_48d_partly_cloudy_puresky_2k.hdr',
  sunset:
    'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/belfast_sunset_puresky_2k.hdr',
  dusk:
    'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/qwantani_dusk_2_puresky_2k.hdr',
  overcast:
    'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/overcast_soil_puresky_2k.hdr',
  wasteland:
    'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/wasteland_clouds_puresky_2k.hdr',
  night:
    'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/kloppenheim_02_puresky_2k.hdr',
  starryNight:
    'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/rogland_clear_night_2k.hdr',
  moonLab:
    'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/moon_lab_2k.hdr',
} as const;

export const ANIMATED_MODELS = {
  horse: 'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/models/gltf/Horse.glb',
  flamingo: 'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/models/gltf/Flamingo.glb',
  parrot: 'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/models/gltf/Parrot.glb',
  stork: 'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/models/gltf/Stork.glb',
  fox: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/Fox/glTF-Binary/Fox.glb',
  robot:
    'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/models/gltf/RobotExpressive/RobotExpressive.glb',
  soldier:
    'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/models/gltf/Soldier.glb',
  xbot: 'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/models/gltf/Xbot.glb',
} as const;

// Exact sister character models hosted on GitHub (raw, CORS-accessible GLBs).
export const AYLA_MODEL_URL =
  'https://raw.githubusercontent.com/simpletut/3d-game-assets/main/characters/ayla.glb';
export const ELORA_MODEL_URL =
  'https://raw.githubusercontent.com/simpletut/3d-game-assets/main/characters/elora.glb';
export const CHARACTER_MODEL_URLS = {
  ayla: AYLA_MODEL_URL,
  elora: ELORA_MODEL_URL,
} as const;

export const SPACE_PLANET_MAPS = {
  earthColor:
    'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/textures/planets/earth_atmos_2048.jpg',
  earthNormal:
    'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/textures/planets/earth_normal_2048.jpg',
  earthSpecular:
    'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/textures/planets/earth_specular_2048.jpg',
  earthClouds:
    'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/textures/planets/earth_clouds_1024.png',
  earthLights:
    'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/textures/planets/earth_lights_2048.png',
  moonColor:
    'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/textures/planets/moon_1024.jpg',
  waterNormals:
    'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/textures/waternormals.jpg',
} as const;

export const POLYHAVEN_MODELS = {
  // Airless Moon rocks
  moon_rock_01: phModel('moon_rock_01'),
  moon_rock_02: phModel('moon_rock_02'),
  moon_rock_03: phModel('moon_rock_03'),
  moon_rock_04: phModel('moon_rock_04'),
  moon_rock_05: phModel('moon_rock_05'),
  moon_rock_06: phModel('moon_rock_06'),
  moon_rock_07: phModel('moon_rock_07'),
  // Rocky world boulders/cliffs
  rock_07: phModel('rock_07'),
  rock_09: phModel('rock_09'),
  rock_face_01: phModel('rock_face_01'),
  rock_face_02: phModel('rock_face_02'),
  boulder_01: phModel('boulder_01'),
  namaqualand_boulders_01: phModel('namaqualand_boulders_01'),
  namaqualand_stones_01: phModel('namaqualand_stones_01'),
  rock_moss_set_01: phModel('rock_moss_set_01'),
  rock_moss_set_02: phModel('rock_moss_set_02'),
  // Plants, trees, grass, flowers
  jacaranda_tree: phModel('jacaranda_tree'),
  quiver_tree_02: phModel('quiver_tree_02'),
  dead_tree_trunk_02: phModel('dead_tree_trunk_02'),
  dead_quiver_trunk: phModel('dead_quiver_trunk'),
  tree_stump_01: phModel('tree_stump_01'),
  shrub_03: phModel('shrub_03'),
  shrub_04: phModel('shrub_04'),
  weed_plant_02: phModel('weed_plant_02'),
  nettle_plant: phModel('nettle_plant'),
  dandelion_01: phModel('dandelion_01'),
  flower_gazania: phModel('flower_gazania'),
  flower_empodium: phModel('flower_empodium'),
  crystalline_iceplant: phModel('crystalline_iceplant'),
  cheiridopsis_succulent: phModel('cheiridopsis_succulent'),
  grass_bermuda_01: phModel('grass_bermuda_01'),
  dry_branches_medium_01: phModel('dry_branches_medium_01'),
  // Spaceport & outpost props
  stone_fire_pit: phModel('stone_fire_pit'),
  concrete_road_barrier_02: phModel('concrete_road_barrier_02'),
  utility_box_01: phModel('utility_box_01'),
  fire_hydrant: phModel('fire_hydrant'),
} as const;

export const WORLD_VISUAL_PROFILES: Record<PlanetId, WorldVisualProfile> = {
  mercury: {
    flatGround: WORLD_GROUND_TEXTURES.moon_meteor_02,
    steepGround: WORLD_GROUND_TEXTURES.gray_rocks,
    groundRepeat: 24,
    wallTex: WORLD_BUILDING_TEXTURES.metal_plate,
    floorTex: WORLD_BUILDING_TEXTURES.concrete_floor_worn_001,
    hdrSky: WORLD_HDR_SKIES.starryNight,
    hdrBackgroundVisible: false,
    hdrEnvIntensity: 0.22,
    rocks: [
      { id: 'moon_rock_01', url: POLYHAVEN_MODELS.moon_rock_01, count: 16, minScale: 1.6, maxScale: 4.5 },
      { id: 'moon_rock_02', url: POLYHAVEN_MODELS.moon_rock_02, count: 22, minScale: 1.2, maxScale: 3.4 },
      { id: 'moon_rock_05', url: POLYHAVEN_MODELS.moon_rock_05, count: 14, minScale: 1.4, maxScale: 3.8 },
    ],
    plants: [],
    props: [
      { id: 'concrete_road_barrier_02', url: POLYHAVEN_MODELS.concrete_road_barrier_02, count: 4, minScale: 1.0, maxScale: 1.1 },
      { id: 'utility_box_01', url: POLYHAVEN_MODELS.utility_box_01, count: 3, minScale: 1.0, maxScale: 1.1 },
    ],
    inhabitants: [
      { kind: 'robot', count: 3, tintHex: 0xd97706, scale: 1.05 },
      { kind: 'soldier', count: 2, scale: 1.0 },
    ],
  },

  venus: {
    flatGround: WORLD_GROUND_TEXTURES.dry_riverbed_rock,
    steepGround: WORLD_GROUND_TEXTURES.volcanic_rock_tiles,
    groundRepeat: 22,
    wallTex: WORLD_BUILDING_TEXTURES.rusty_metal_02,
    floorTex: WORLD_BUILDING_TEXTURES.metal_plate_02,
    hdrSky: WORLD_HDR_SKIES.wasteland,
    hdrBackgroundVisible: false,
    hdrEnvIntensity: 0.44,
    rocks: [
      { id: 'rock_face_01', url: POLYHAVEN_MODELS.rock_face_01, count: 18, minScale: 1.5, maxScale: 4.0, tintHex: 0x734730 },
      { id: 'rock_09', url: POLYHAVEN_MODELS.rock_09, count: 24, minScale: 1.2, maxScale: 3.2, tintHex: 0x5c3c28 },
      { id: 'boulder_01', url: POLYHAVEN_MODELS.boulder_01, count: 4, minScale: 2.2, maxScale: 3.8, highPoly: true, tintHex: 0x4f3222 },
      { id: 'namaqualand_boulders_01', url: POLYHAVEN_MODELS.namaqualand_boulders_01, count: 8, minScale: 1.6, maxScale: 3.2, tintHex: 0x613922 },
    ],
    plants: [
      { id: 'dead_quiver_trunk', url: POLYHAVEN_MODELS.dead_quiver_trunk, count: 18, minScale: 1.1, maxScale: 2.4, tintHex: 0xc2651f },
      { id: 'cheiridopsis_succulent', url: POLYHAVEN_MODELS.cheiridopsis_succulent, count: 5, minScale: 2.8, maxScale: 4.6, highPoly: true, tintHex: 0xf97316 },
      { id: 'dry_branches_medium_01', url: POLYHAVEN_MODELS.dry_branches_medium_01, count: 18, minScale: 1.1, maxScale: 2.2, tintHex: 0x9a3412 },
      { id: 'shrub_03', url: POLYHAVEN_MODELS.shrub_03, count: 12, minScale: 1.0, maxScale: 1.8, tintHex: 0xb45309 },
    ],
    props: [
      { id: 'utility_box_01', url: POLYHAVEN_MODELS.utility_box_01, count: 4, minScale: 1.0, maxScale: 1.15 },
      { id: 'stone_fire_pit', url: POLYHAVEN_MODELS.stone_fire_pit, count: 2, minScale: 1.3, maxScale: 1.5 },
    ],
    inhabitants: [
      { kind: 'xbot', count: 3, tintHex: 0xf59e0b, scale: 1.08, emissiveHex: 0x78350f },
      { kind: 'robot', count: 2, tintHex: 0xea580c, scale: 0.92 },
    ],
  },

  earth: {
    flatGround: WORLD_GROUND_TEXTURES.leafy_grass,
    steepGround: WORLD_GROUND_TEXTURES.aerial_grass_rock,
    groundRepeat: 26,
    wallTex: WORLD_BUILDING_TEXTURES.concrete_wall_003,
    floorTex: WORLD_BUILDING_TEXTURES.concrete_floor_worn_001,
    hdrSky: WORLD_HDR_SKIES.earthDay,
    hdrBackgroundVisible: true,
    hdrEnvIntensity: 0.45,
    rocks: [
      { id: 'rock_moss_set_01', url: POLYHAVEN_MODELS.rock_moss_set_01, count: 12, minScale: 1.2, maxScale: 2.8 },
      { id: 'rock_moss_set_02', url: POLYHAVEN_MODELS.rock_moss_set_02, count: 12, minScale: 1.0, maxScale: 2.4 },
      { id: 'namaqualand_boulders_01', url: POLYHAVEN_MODELS.namaqualand_boulders_01, count: 6, minScale: 1.8, maxScale: 3.4 },
    ],
    plants: [
      { id: 'jacaranda_tree', url: POLYHAVEN_MODELS.jacaranda_tree, count: 4, minScale: 1.0, maxScale: 1.35, highPoly: true },
      { id: 'quiver_tree_02', url: POLYHAVEN_MODELS.quiver_tree_02, count: 3, minScale: 0.9, maxScale: 1.25, highPoly: true },
      { id: 'tree_stump_01', url: POLYHAVEN_MODELS.tree_stump_01, count: 8, minScale: 1.0, maxScale: 1.5 },
      { id: 'shrub_03', url: POLYHAVEN_MODELS.shrub_03, count: 18, minScale: 1.0, maxScale: 1.9 },
      { id: 'shrub_04', url: POLYHAVEN_MODELS.shrub_04, count: 12, minScale: 1.0, maxScale: 1.8 },
      { id: 'grass_bermuda_01', url: POLYHAVEN_MODELS.grass_bermuda_01, count: 5, minScale: 1.8, maxScale: 2.8, highPoly: true },
      { id: 'dandelion_01', url: POLYHAVEN_MODELS.dandelion_01, count: 10, minScale: 1.4, maxScale: 2.4 },
      { id: 'flower_gazania', url: POLYHAVEN_MODELS.flower_gazania, count: 16, minScale: 1.5, maxScale: 2.6 },
      { id: 'flower_empodium', url: POLYHAVEN_MODELS.flower_empodium, count: 18, minScale: 1.6, maxScale: 2.8 },
      { id: 'weed_plant_02', url: POLYHAVEN_MODELS.weed_plant_02, count: 16, minScale: 1.3, maxScale: 2.2 },
    ],
    props: [
      { id: 'concrete_road_barrier_02', url: POLYHAVEN_MODELS.concrete_road_barrier_02, count: 5, minScale: 1.0, maxScale: 1.05 },
      { id: 'utility_box_01', url: POLYHAVEN_MODELS.utility_box_01, count: 3, minScale: 1.0, maxScale: 1.0 },
      { id: 'fire_hydrant', url: POLYHAVEN_MODELS.fire_hydrant, count: 2, minScale: 1.0, maxScale: 1.0 },
      { id: 'stone_fire_pit', url: POLYHAVEN_MODELS.stone_fire_pit, count: 2, minScale: 1.1, maxScale: 1.2 },
    ],
    hasEarthWildlife: true,
    inhabitants: [
      { kind: 'soldier', count: 4, scale: 1.0 },
      { kind: 'robot', count: 1, scale: 0.9 },
    ],
  },

  moon: {
    flatGround: WORLD_GROUND_TEXTURES.moon_dusted_01,
    steepGround: WORLD_GROUND_TEXTURES.moon_01,
    groundRepeat: 24,
    wallTex: WORLD_BUILDING_TEXTURES.metal_plate_02,
    floorTex: WORLD_BUILDING_TEXTURES.concrete_floor_worn_001,
    hdrSky: WORLD_HDR_SKIES.moonLab,
    hdrBackgroundVisible: false,
    hdrEnvIntensity: 0.24,
    rocks: [
      { id: 'moon_rock_03', url: POLYHAVEN_MODELS.moon_rock_03, count: 20, minScale: 1.2, maxScale: 3.8 },
      { id: 'moon_rock_04', url: POLYHAVEN_MODELS.moon_rock_04, count: 18, minScale: 1.4, maxScale: 4.2 },
      { id: 'moon_rock_06', url: POLYHAVEN_MODELS.moon_rock_06, count: 16, minScale: 1.0, maxScale: 3.2 },
      { id: 'moon_rock_07', url: POLYHAVEN_MODELS.moon_rock_07, count: 12, minScale: 1.3, maxScale: 3.6 },
    ],
    plants: [],
    props: [
      { id: 'utility_box_01', url: POLYHAVEN_MODELS.utility_box_01, count: 3, minScale: 1.0, maxScale: 1.05 },
      { id: 'concrete_road_barrier_02', url: POLYHAVEN_MODELS.concrete_road_barrier_02, count: 4, minScale: 1.0, maxScale: 1.0 },
    ],
    inhabitants: [
      { kind: 'soldier', count: 2, scale: 1.0 },
      { kind: 'robot', count: 3, tintHex: 0xe2e8f0, scale: 0.95 },
    ],
  },

  mars: {
    flatGround: WORLD_GROUND_TEXTURES.red_laterite_soil_stones,
    steepGround: WORLD_GROUND_TEXTURES.rocky_terrain_02,
    groundRepeat: 24,
    wallTex: WORLD_BUILDING_TEXTURES.corrugated_iron,
    floorTex: WORLD_BUILDING_TEXTURES.metal_plate,
    hdrSky: WORLD_HDR_SKIES.sunset,
    hdrBackgroundVisible: true,
    hdrEnvIntensity: 0.36,
    rocks: [
      { id: 'rock_07', url: POLYHAVEN_MODELS.rock_07, count: 20, minScale: 1.2, maxScale: 3.6, tintHex: 0xc26e48 },
      { id: 'rock_face_02', url: POLYHAVEN_MODELS.rock_face_02, count: 14, minScale: 1.6, maxScale: 4.2, tintHex: 0xab5834 },
      { id: 'namaqualand_stones_01', url: POLYHAVEN_MODELS.namaqualand_stones_01, count: 3, minScale: 1.8, maxScale: 3.0, highPoly: true, tintHex: 0xb85f39 },
    ],
    plants: [
      { id: 'crystalline_iceplant', url: POLYHAVEN_MODELS.crystalline_iceplant, count: 16, minScale: 1.6, maxScale: 3.0, tintHex: 0xfb7185 },
      { id: 'shrub_03', url: POLYHAVEN_MODELS.shrub_03, count: 10, minScale: 0.9, maxScale: 1.7, tintHex: 0x9a3412 },
      { id: 'dead_tree_trunk_02', url: POLYHAVEN_MODELS.dead_tree_trunk_02, count: 3, minScale: 0.9, maxScale: 1.4, highPoly: true, tintHex: 0x7c2d12 },
    ],
    props: [
      { id: 'concrete_road_barrier_02', url: POLYHAVEN_MODELS.concrete_road_barrier_02, count: 5, minScale: 1.0, maxScale: 1.05 },
      { id: 'utility_box_01', url: POLYHAVEN_MODELS.utility_box_01, count: 4, minScale: 1.0, maxScale: 1.05 },
    ],
    inhabitants: [
      { kind: 'robot', count: 3, tintHex: 0xf97316, scale: 1.0 },
      { kind: 'xbot', count: 2, tintHex: 0xea580c, scale: 1.12, emissiveHex: 0x7c2d12 },
    ],
  },

  jupiter: {
    flatGround: WORLD_GROUND_TEXTURES.sandstone_cracks,
    steepGround: WORLD_GROUND_TEXTURES.rock_face_03,
    groundRepeat: 22,
    wallTex: WORLD_BUILDING_TEXTURES.factory_wall,
    floorTex: WORLD_BUILDING_TEXTURES.metal_plate,
    hdrSky: WORLD_HDR_SKIES.wasteland,
    hdrBackgroundVisible: false,
    hdrEnvIntensity: 0.44,
    rocks: [
      { id: 'rock_face_01', url: POLYHAVEN_MODELS.rock_face_01, count: 16, minScale: 1.8, maxScale: 4.4, tintHex: 0xd99052 },
      { id: 'rock_07', url: POLYHAVEN_MODELS.rock_07, count: 20, minScale: 1.4, maxScale: 3.6, tintHex: 0xb86d3a },
      { id: 'namaqualand_boulders_01', url: POLYHAVEN_MODELS.namaqualand_boulders_01, count: 8, minScale: 1.8, maxScale: 3.8, tintHex: 0xc97f45 },
    ],
    plants: [
      { id: 'quiver_tree_02', url: POLYHAVEN_MODELS.quiver_tree_02, count: 4, minScale: 1.1, maxScale: 1.8, highPoly: true, tintHex: 0xf59e0b },
      { id: 'crystalline_iceplant', url: POLYHAVEN_MODELS.crystalline_iceplant, count: 18, minScale: 1.8, maxScale: 3.2, tintHex: 0xfbbf24 },
      { id: 'shrub_04', url: POLYHAVEN_MODELS.shrub_04, count: 14, minScale: 1.1, maxScale: 2.0, tintHex: 0xd97706 },
    ],
    props: [
      { id: 'utility_box_01', url: POLYHAVEN_MODELS.utility_box_01, count: 4, minScale: 1.0, maxScale: 1.05 },
      { id: 'concrete_road_barrier_02', url: POLYHAVEN_MODELS.concrete_road_barrier_02, count: 4, minScale: 1.0, maxScale: 1.0 },
    ],
    inhabitants: [
      { kind: 'xbot', count: 3, tintHex: 0xf59e0b, scale: 1.18, emissiveHex: 0x92400e },
      { kind: 'robot', count: 2, tintHex: 0xfbbf24, scale: 0.96 },
    ],
  },

  saturn: {
    flatGround: WORLD_GROUND_TEXTURES.coast_sand_01,
    steepGround: WORLD_GROUND_TEXTURES.rock_boulder_dry,
    groundRepeat: 24,
    wallTex: WORLD_BUILDING_TEXTURES.red_brick,
    floorTex: WORLD_BUILDING_TEXTURES.concrete_floor_worn_001,
    hdrSky: WORLD_HDR_SKIES.dusk,
    hdrBackgroundVisible: false,
    hdrEnvIntensity: 0.42,
    rocks: [
      { id: 'rock_09', url: POLYHAVEN_MODELS.rock_09, count: 18, minScale: 1.4, maxScale: 3.8, tintHex: 0xdec492 },
      { id: 'rock_face_02', url: POLYHAVEN_MODELS.rock_face_02, count: 14, minScale: 1.6, maxScale: 4.2, tintHex: 0xc2a46f },
      { id: 'namaqualand_boulders_01', url: POLYHAVEN_MODELS.namaqualand_boulders_01, count: 8, minScale: 1.7, maxScale: 3.4, tintHex: 0xe3cb9d },
    ],
    plants: [
      { id: 'flower_gazania', url: POLYHAVEN_MODELS.flower_gazania, count: 20, minScale: 1.8, maxScale: 3.0, tintHex: 0xfde047 },
      { id: 'flower_empodium', url: POLYHAVEN_MODELS.flower_empodium, count: 16, minScale: 1.7, maxScale: 2.8, tintHex: 0xfef08a },
      { id: 'shrub_03', url: POLYHAVEN_MODELS.shrub_03, count: 14, minScale: 1.0, maxScale: 1.9, tintHex: 0xd4b56a },
    ],
    props: [
      { id: 'utility_box_01', url: POLYHAVEN_MODELS.utility_box_01, count: 3, minScale: 1.0, maxScale: 1.0 },
      { id: 'stone_fire_pit', url: POLYHAVEN_MODELS.stone_fire_pit, count: 2, minScale: 1.2, maxScale: 1.3 },
    ],
    inhabitants: [
      { kind: 'xbot', count: 3, tintHex: 0xeab308, scale: 1.05, emissiveHex: 0x713f12 },
      { kind: 'robot', count: 2, tintHex: 0xfef08a, scale: 1.1 },
    ],
  },

  uranus: {
    flatGround: WORLD_GROUND_TEXTURES.snow_field_aerial,
    steepGround: WORLD_GROUND_TEXTURES.aerial_rocks_02,
    groundRepeat: 24,
    wallTex: WORLD_BUILDING_TEXTURES.blue_metal_plate,
    floorTex: WORLD_BUILDING_TEXTURES.metal_plate_02,
    hdrSky: WORLD_HDR_SKIES.dusk,
    hdrBackgroundVisible: false,
    hdrEnvIntensity: 0.38,
    rocks: [
      { id: 'moon_rock_03', url: POLYHAVEN_MODELS.moon_rock_03, count: 18, minScale: 1.5, maxScale: 4.0, tintHex: 0x8be4f0 },
      { id: 'moon_rock_05', url: POLYHAVEN_MODELS.moon_rock_05, count: 16, minScale: 1.4, maxScale: 3.6, tintHex: 0x72cddb },
      { id: 'rock_07', url: POLYHAVEN_MODELS.rock_07, count: 14, minScale: 1.3, maxScale: 3.2, tintHex: 0x9cecf5 },
    ],
    plants: [
      { id: 'crystalline_iceplant', url: POLYHAVEN_MODELS.crystalline_iceplant, count: 20, minScale: 1.8, maxScale: 3.2, tintHex: 0x67e8f9 },
      { id: 'jacaranda_tree', url: POLYHAVEN_MODELS.jacaranda_tree, count: 3, minScale: 0.9, maxScale: 1.35, highPoly: true, tintHex: 0x67e8f9 },
      { id: 'weed_plant_02', url: POLYHAVEN_MODELS.weed_plant_02, count: 14, minScale: 1.4, maxScale: 2.4, tintHex: 0x22d3ee },
    ],
    props: [
      { id: 'utility_box_01', url: POLYHAVEN_MODELS.utility_box_01, count: 3, minScale: 1.0, maxScale: 1.0 },
      { id: 'concrete_road_barrier_02', url: POLYHAVEN_MODELS.concrete_road_barrier_02, count: 3, minScale: 1.0, maxScale: 1.0 },
    ],
    inhabitants: [
      { kind: 'xbot', count: 3, tintHex: 0x22d3ee, scale: 1.15, emissiveHex: 0x164e63 },
      { kind: 'robot', count: 2, tintHex: 0x67e8f9, scale: 0.9 },
    ],
  },

  neptune: {
    flatGround: WORLD_GROUND_TEXTURES.gray_rocks,
    steepGround: WORLD_GROUND_TEXTURES.rock_face_03,
    groundRepeat: 24,
    wallTex: WORLD_BUILDING_TEXTURES.blue_metal_plate,
    floorTex: WORLD_BUILDING_TEXTURES.metal_plate,
    hdrSky: WORLD_HDR_SKIES.night,
    hdrBackgroundVisible: false,
    hdrEnvIntensity: 0.36,
    rocks: [
      { id: 'rock_face_01', url: POLYHAVEN_MODELS.rock_face_01, count: 18, minScale: 1.5, maxScale: 4.2, tintHex: 0x3b6cb8 },
      { id: 'moon_rock_04', url: POLYHAVEN_MODELS.moon_rock_04, count: 20, minScale: 1.4, maxScale: 3.8, tintHex: 0x2e589e },
      { id: 'namaqualand_boulders_01', url: POLYHAVEN_MODELS.namaqualand_boulders_01, count: 8, minScale: 1.7, maxScale: 3.5, tintHex: 0x4b7cd4 },
    ],
    plants: [
      { id: 'nettle_plant', url: POLYHAVEN_MODELS.nettle_plant, count: 18, minScale: 1.6, maxScale: 2.8, tintHex: 0x60a5fa },
      { id: 'crystalline_iceplant', url: POLYHAVEN_MODELS.crystalline_iceplant, count: 16, minScale: 1.6, maxScale: 2.9, tintHex: 0x3b82f6 },
      { id: 'shrub_04', url: POLYHAVEN_MODELS.shrub_04, count: 12, minScale: 1.1, maxScale: 2.0, tintHex: 0x2563eb },
    ],
    props: [
      { id: 'utility_box_01', url: POLYHAVEN_MODELS.utility_box_01, count: 4, minScale: 1.0, maxScale: 1.05 },
      { id: 'concrete_road_barrier_02', url: POLYHAVEN_MODELS.concrete_road_barrier_02, count: 4, minScale: 1.0, maxScale: 1.0 },
    ],
    inhabitants: [
      { kind: 'xbot', count: 3, tintHex: 0x6366f1, scale: 1.2, emissiveHex: 0x312e81 },
      { kind: 'robot', count: 2, tintHex: 0x3b82f6, scale: 1.05 },
    ],
  },

  pluto: {
    flatGround: WORLD_GROUND_TEXTURES.snow_02,
    steepGround: WORLD_GROUND_TEXTURES.snow_01,
    groundRepeat: 24,
    wallTex: WORLD_BUILDING_TEXTURES.concrete_wall_003,
    floorTex: WORLD_BUILDING_TEXTURES.blue_metal_plate,
    hdrSky: WORLD_HDR_SKIES.starryNight,
    hdrBackgroundVisible: false,
    hdrEnvIntensity: 0.24,
    rocks: [
      { id: 'moon_rock_01', url: POLYHAVEN_MODELS.moon_rock_01, count: 16, minScale: 1.4, maxScale: 4.0, tintHex: 0xbcd4eb },
      { id: 'moon_rock_03', url: POLYHAVEN_MODELS.moon_rock_03, count: 18, minScale: 1.1, maxScale: 3.4, tintHex: 0xd0e2f5 },
      { id: 'moon_rock_06', url: POLYHAVEN_MODELS.moon_rock_06, count: 14, minScale: 1.2, maxScale: 3.2, tintHex: 0x9ab3cc },
    ],
    plants: [
      { id: 'crystalline_iceplant', url: POLYHAVEN_MODELS.crystalline_iceplant, count: 14, minScale: 1.5, maxScale: 2.8, tintHex: 0x93c5fd },
    ],
    props: [
      { id: 'utility_box_01', url: POLYHAVEN_MODELS.utility_box_01, count: 3, minScale: 1.0, maxScale: 1.0 },
      { id: 'stone_fire_pit', url: POLYHAVEN_MODELS.stone_fire_pit, count: 2, minScale: 1.1, maxScale: 1.3 },
    ],
    inhabitants: [
      { kind: 'xbot', count: 3, tintHex: 0x93c5fd, scale: 1.06, emissiveHex: 0x1e3a8a },
      { kind: 'robot', count: 2, tintHex: 0xcbd5e1, scale: 0.94 },
    ],
  },
};
