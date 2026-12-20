import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { NASA_ASSETS, NasaModelKey, NasaTextureKey } from './types';
import { PbrTextureSetUrls } from './worldAssets';
import { createFallbackModel } from './proceduralModels';

THREE.Cache.enabled = true;

export const ARTEMIS_ORION_URL =
  'https://eyes.nasa.gov/assets/static/models/sc_artemis/artemis_ii.gltf';

export interface PbrTextureSet {
  color: THREE.Texture | null;
  normal: THREE.Texture | null;
  roughness: THREE.Texture | null;
}

export interface AnimatedModelResult {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

export interface NormalizeOptions {
  targetSize: number;
  alignBottom?: boolean;
  rotationY?: number;
  rotationX?: number;
  rotationZ?: number;
  rotationOrder?: THREE.EulerOrder;
}

/**
 * Measures any loaded NASA GLB with a bounding box and normalizes scale,
 * center, orientation, shadow flags, and optional bottom alignment.
 */
export function normalizeModel(source: THREE.Object3D, opts: NormalizeOptions): THREE.Group {
  const wrapper = new THREE.Group();
  const inner = source.clone(true);

  if (opts.rotationOrder) inner.rotation.order = opts.rotationOrder;
  if (opts.rotationX) inner.rotation.x = opts.rotationX;
  if (opts.rotationY) inner.rotation.y = opts.rotationY;
  if (opts.rotationZ) inner.rotation.z = opts.rotationZ;

  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const scale = opts.targetSize / maxDim;

  inner.scale.setScalar(scale);
  inner.position.x = -center.x * scale;
  inner.position.z = -center.z * scale;
  inner.position.y = opts.alignBottom ? -box.min.y * scale : -center.y * scale;

  inner.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const sm = m as THREE.MeshStandardMaterial & {
            transmission?: number;
            specularIntensity?: number;
            specularColor?: THREE.Color;
          };
          if ('envMapIntensity' in sm) {
            sm.envMapIntensity = sm.metalness > 0.65 ? 0.35 : 0.12;
          }
          if (typeof sm.roughness === 'number' && sm.metalness < 0.5 && sm.roughness < 0.42) {
            sm.roughness = 0.52;
          }
          if (typeof sm.transmission === 'number' && sm.transmission > 0.2) {
            // NASA GLBs like VAB/Perseverance export KHR_materials_transmission=1 on solid shells
            sm.transmission = 0;
            sm.transparent = false;
            sm.opacity = 1;
            sm.needsUpdate = true;
          }
          if (typeof sm.specularIntensity === 'number' && sm.specularIntensity > 0.6) {
            sm.specularIntensity = 0.4;
          }
          if (sm.specularColor) {
            sm.specularColor.setRGB(
              Math.min(1, sm.specularColor.r),
              Math.min(1, sm.specularColor.g),
              Math.min(1, sm.specularColor.b)
            );
          }
          if ('map' in sm && sm.map) {
            sm.map.colorSpace = THREE.SRGBColorSpace;
          }
        }
      }
    }
  });

  wrapper.add(inner);
  return wrapper;
}

function disposeObjectResources(root: THREE.Object3D): void {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  const seenTex = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      if (mesh.geometry && !seenGeos.has(mesh.geometry)) {
        seenGeos.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m || seenMats.has(m)) continue;
        seenMats.add(m);
        const sm = m as THREE.MeshStandardMaterial;
        for (const t of [sm.map, sm.normalMap, sm.roughnessMap, sm.metalnessMap, sm.aoMap, sm.emissiveMap, sm.alphaMap]) {
          if (t && !seenTex.has(t)) {
            seenTex.add(t);
            t.dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

export class AssetManager {
  private gltfLoader: GLTFLoader;
  private dracoLoader = new DRACOLoader();
  private ktx2Loader: KTX2Loader | null = null;
  private artemisLoader: GLTFLoader | null = null;
  private polyHavenLoader: GLTFLoader;
  private animGltfLoader = new GLTFLoader();
  private texLoader = new THREE.TextureLoader();
  private exrLoader = new EXRLoader();
  private hdrLoader = new HDRLoader();

  private spaceModels = new Map<NasaModelKey, THREE.Group>();
  private surfaceModels = new Map<NasaModelKey, THREE.Group>();
  private textures = new Map<NasaTextureKey, THREE.Texture>();
  private spaceExternalTextures = new Map<string, THREE.Texture>();

  // Surface-only external asset caches (disposed on take-off)
  private polyHavenModels = new Map<string, THREE.Group>();
  private animatedModels = new Map<string, AnimatedModelResult>();
  private surfaceTextures = new Map<string, THREE.Texture>();
  private surfaceHdrTextures = new Map<string, THREE.DataTexture>();
  private extraModels = new Map<string, AnimatedModelResult>();

  private exrSkyTexture: THREE.Texture | null = null;
  private maxAnisotropy = 4;

  constructor(maxAnisotropy = 4) {
    this.maxAnisotropy = maxAnisotropy;
    this.texLoader.setCrossOrigin('anonymous');
    this.hdrLoader.setCrossOrigin('anonymous');
    this.dracoLoader.setDecoderPath('/draco/');
    this.dracoLoader.preload();

    // NASA Base Station.glb references an un-embedded BASE_UV.JPG that does not exist on GitHub;
    // substitute a valid 1x1 neutral slate PNG data URI to prevent GLTFLoader texture errors.
    const nasaManager = new THREE.LoadingManager();
    const fallbackBaseUv =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOYNGcFAAOaAdcMrHdiAAAAAElFTkSuQmCC';
    nasaManager.setURLModifier((url) =>
      /base_uv\.jpg$/i.test(url) ? fallbackBaseUv : url
    );
    this.gltfLoader = new GLTFLoader(nasaManager);
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this.animGltfLoader.setCrossOrigin('anonymous');

    // Required Poly Haven URL rule: redirect gltf/1k/<id>/textures/ -> jpg/1k/<id>/
    const phManager = new THREE.LoadingManager();
    phManager.setURLModifier((url) =>
      url.replace(/\/Models\/gltf\/1k\/([^\/]+)\/textures\//, '/Models/jpg/1k/$1/')
    );
    this.polyHavenLoader = new GLTFLoader(phManager);
    this.polyHavenLoader.setCrossOrigin('anonymous');
  }

  /**
   * Initialize KTX2Loader (Basis Universal) matching Three.js 0.187.0.
   * Must be called with the active WebGLRenderer before loading Orion (Artemis II).
   */
  public attachRenderer(renderer: THREE.WebGLRenderer): void {
    if (this.ktx2Loader) {
      this.ktx2Loader.detectSupport(renderer);
      return;
    }
    this.ktx2Loader = new KTX2Loader()
      .setTranscoderPath('/basis/')
      .detectSupport(renderer);

    const artemisManager = new THREE.LoadingManager();
    this.artemisLoader = new GLTFLoader(artemisManager);
    this.artemisLoader.setCrossOrigin('anonymous');
    this.artemisLoader.setDRACOLoader(this.dracoLoader);
    this.artemisLoader.setKTX2Loader(this.ktx2Loader);
  }

  /**
   * Load the NASA Orion (Artemis II) spacecraft model using both DRACOLoader and KTX2Loader.
   * Preserves authentic clearcoat and transmission materials. Returns null and logs an error
   * on failure so the game can fall back cleanly to the Space Shuttle.
   */
  public loadArtemisOrion(timeoutMs = 60000): Promise<THREE.Group | null> {
    if (!this.artemisLoader || !this.ktx2Loader) {
      console.error(
        '[Artemis Orion] KTX2Loader not initialized; call assets.attachRenderer(renderer) first.'
      );
      return Promise.resolve(null);
    }

    return new Promise((resolve) => {
      let done = false;
      const finish = (group: THREE.Group | null, err?: unknown) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (!group) {
          console.error('[Artemis Orion] Failed to load artemis_ii.gltf:', err ?? 'Unknown error');
          resolve(null);
          return;
        }
        group.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          if (!mesh.material) return;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            const sm = m as THREE.MeshPhysicalMaterial;
            if (sm.map) {
              sm.map.anisotropy = this.maxAnisotropy;
            }
            if (sm.normalMap) sm.normalMap.anisotropy = this.maxAnisotropy;
            if (sm.roughnessMap) sm.roughnessMap.anisotropy = this.maxAnisotropy;
            if (sm.metalnessMap) sm.metalnessMap.anisotropy = this.maxAnisotropy;
            // space.scene.environmentIntensity is tuned low (0.09) for legacy NASA probes;
            // boost Orion's per-material envMapIntensity so its clearcoat, metallic foil,
            // solar panels, and glass transmission gleam naturally in deep space.
            if ('envMapIntensity' in sm) {
              const hasGlass = typeof sm.transmission === 'number' && sm.transmission > 0.1;
              const isMetallic = typeof sm.metalness === 'number' && sm.metalness > 0.5;
              sm.envMapIntensity = hasGlass ? 9.5 : isMetallic ? 8.5 : 5.2;
            }
            sm.needsUpdate = true;
          }
        });
        resolve(group);
      };

      const timer = window.setTimeout(
        () => finish(null, new Error(`Timed out after ${timeoutMs}ms`)),
        timeoutMs
      );
      this.artemisLoader!.load(
        ARTEMIS_ORION_URL,
        (gltf) => finish(gltf.scene),
        undefined,
        (err) => finish(null, err)
      );
    });
  }

  public getCachedTexture(key: NasaTextureKey): THREE.Texture | null {
    return this.textures.get(key) ?? null;
  }

  public getCachedExternalTexture(url: string): THREE.Texture | null {
    return this.spaceExternalTextures.get(url) ?? this.surfaceTextures.get(url) ?? null;
  }

  public getExrSky(): THREE.Texture | null {
    return this.exrSkyTexture;
  }

  public loadTexture(key: NasaTextureKey, timeoutMs = 14000): Promise<THREE.Texture | null> {
    if (this.textures.has(key)) return Promise.resolve(this.textures.get(key)!);
    const url = NASA_ASSETS.textures[key];
    return new Promise((resolve) => {
      let done = false;
      const finish = (tex: THREE.Texture | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (tex) {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = this.maxAnisotropy;
          this.textures.set(key, tex);
        }
        resolve(tex);
      };
      const timer = window.setTimeout(() => finish(null), timeoutMs);
      this.texLoader.load(
        url,
        (tex) => finish(tex),
        undefined,
        () => finish(null)
      );
    });
  }

  public loadExternalTexture(
    url: string,
    bucket: 'space' | 'surface',
    isColor: boolean,
    repeatX = 1,
    repeatY = 1,
    timeoutMs = 15000
  ): Promise<THREE.Texture | null> {
    const cache = bucket === 'space' ? this.spaceExternalTextures : this.surfaceTextures;
    const cacheKey = repeatX === 1 && repeatY === 1 ? url : `${url}|${repeatX}x${repeatY}`;
    if (cache.has(cacheKey)) return Promise.resolve(cache.get(cacheKey)!);

    return new Promise((resolve) => {
      let done = false;
      const finish = (tex: THREE.Texture | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (tex) {
          tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.anisotropy = this.maxAnisotropy;
          if (repeatX !== 1 || repeatY !== 1) {
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            tex.repeat.set(repeatX, repeatY);
          }
          tex.needsUpdate = true;
          cache.set(cacheKey, tex);
        }
        resolve(tex);
      };
      const timer = window.setTimeout(() => finish(null), timeoutMs);
      this.texLoader.load(
        url,
        (tex) => finish(tex),
        undefined,
        () => finish(null)
      );
    });
  }

  public async loadPbrTextureSet(
    set: PbrTextureSetUrls,
    repeatX: number,
    repeatY: number,
    timeoutMs = 15000
  ): Promise<PbrTextureSet> {
    const [color, normal, roughness] = await Promise.all([
      this.loadExternalTexture(set.color, 'surface', true, repeatX, repeatY, timeoutMs),
      this.loadExternalTexture(set.normal, 'surface', false, repeatX, repeatY, timeoutMs),
      this.loadExternalTexture(set.roughness, 'surface', false, repeatX, repeatY, timeoutMs),
    ]);
    return { color, normal, roughness };
  }

  private clampHdrTexture(tex: THREE.DataTexture, maxVal = 6.0): void {
    const data = tex.image?.data as Uint16Array | Float32Array | undefined;
    if (!data || data.length < 4) return;

    const isHalf = tex.type === THREE.HalfFloatType && data instanceof Uint16Array;
    const isFloat = tex.type === THREE.FloatType && data instanceof Float32Array;
    if (!isHalf && !isFloat) return;

    const read = (idx: number): number =>
      isHalf ? THREE.DataUtils.fromHalfFloat(data[idx]) : data[idx];
    const write = (idx: number, val: number): void => {
      if (isHalf) data[idx] = THREE.DataUtils.toHalfFloat(val);
      else data[idx] = val;
    };

    const one = isHalf ? THREE.DataUtils.toHalfFloat(1.0) : 1.0;

    for (let i = 0; i < data.length; i += 4) {
      let r = read(i);
      let g = read(i + 1);
      let b = read(i + 2);

      if (!Number.isFinite(r) || r < 0) r = 0;
      if (!Number.isFinite(g) || g < 0) g = 0;
      if (!Number.isFinite(b) || b < 0) b = 0;

      // Preserve hue when clamping extreme HDR sun spikes (which hit 65504 in HalfFloat)
      const peak = Math.max(r, g, b);
      if (peak > maxVal) {
        const scale = maxVal / peak;
        r *= scale;
        g *= scale;
        b *= scale;
      }

      write(i, r);
      write(i + 1, g);
      write(i + 2, b);
      data[i + 3] = one;
    }
    tex.needsUpdate = true;
  }

  public loadHdrTexture(url: string, timeoutMs = 22000): Promise<THREE.DataTexture | null> {
    if (this.surfaceHdrTextures.has(url)) return Promise.resolve(this.surfaceHdrTextures.get(url)!);
    return new Promise((resolve) => {
      let done = false;
      const finish = (tex: THREE.DataTexture | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (tex) {
          this.clampHdrTexture(tex, 6.0);
          tex.mapping = THREE.EquirectangularReflectionMapping;
          this.surfaceHdrTextures.set(url, tex);
        }
        resolve(tex);
      };
      const timer = window.setTimeout(() => finish(null), timeoutMs);
      this.hdrLoader.load(
        url,
        (tex) => finish(tex),
        undefined,
        () => finish(null)
      );
    });
  }

  public loadExrSky(timeoutMs = 28000): Promise<THREE.Texture | null> {
    if (this.exrSkyTexture) return Promise.resolve(this.exrSkyTexture);
    return new Promise((resolve) => {
      let done = false;
      const finish = (tex: THREE.Texture | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (tex) {
          this.clampHdrTexture(tex as THREE.DataTexture, 4.0);
          tex.mapping = THREE.EquirectangularReflectionMapping;
          tex.colorSpace = THREE.LinearSRGBColorSpace;
          this.exrSkyTexture = tex;
        }
        resolve(tex);
      };
      const timer = window.setTimeout(() => finish(null), timeoutMs);
      this.exrLoader.load(
        NASA_ASSETS.lighting.starmapExr,
        (tex) => finish(tex),
        undefined,
        () => finish(null)
      );
    });
  }

  public loadModel(
    key: NasaModelKey,
    bucket: 'space' | 'surface',
    timeoutMs = 20000
  ): Promise<THREE.Group> {
    const cache = bucket === 'space' ? this.spaceModels : this.surfaceModels;
    if (cache.has(key)) return Promise.resolve(cache.get(key)!.clone(true));
    if (this.spaceModels.has(key)) return Promise.resolve(this.spaceModels.get(key)!.clone(true));

    const url = NASA_ASSETS.models[key];
    return new Promise((resolve) => {
      let done = false;
      const finish = (group: THREE.Group, store: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (store) cache.set(key, group);
        resolve(group.clone(true));
      };
      const timer = window.setTimeout(() => finish(createFallbackModel(key), false), timeoutMs);
      this.gltfLoader.load(
        url,
        (gltf) => finish(gltf.scene, true),
        undefined,
        () => finish(createFallbackModel(key), false)
      );
    });
  }

  public loadPolyHavenModel(url: string, timeoutMs = 20000): Promise<THREE.Group | null> {
    if (this.polyHavenModels.has(url)) {
      return Promise.resolve(this.polyHavenModels.get(url)!);
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = (group: THREE.Group | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (group) {
          group.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (mesh.isMesh && mesh.material) {
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const m of mats) {
                const sm = m as THREE.MeshStandardMaterial;
                if (sm.map) {
                  sm.map.colorSpace = THREE.SRGBColorSpace;
                  sm.map.anisotropy = this.maxAnisotropy;
                }
                if (sm.normalMap) sm.normalMap.colorSpace = THREE.NoColorSpace;
                if (sm.roughnessMap) sm.roughnessMap.colorSpace = THREE.NoColorSpace;
                if (sm.metalnessMap) sm.metalnessMap.colorSpace = THREE.NoColorSpace;
                if (sm.aoMap) sm.aoMap.colorSpace = THREE.NoColorSpace;
                if ('envMapIntensity' in sm) {
                  sm.envMapIntensity = 0.55;
                }
              }
            }
          });
          this.polyHavenModels.set(url, group);
        }
        resolve(group);
      };
      const timer = window.setTimeout(() => finish(null), timeoutMs);
      this.polyHavenLoader.load(
        url,
        (gltf) => finish(gltf.scene),
        undefined,
        () => finish(null)
      );
    });
  }

  public loadAnimatedModel(url: string, timeoutMs = 22000): Promise<AnimatedModelResult | null> {
    if (this.animatedModels.has(url)) {
      const cached = this.animatedModels.get(url)!;
      return Promise.resolve({
        scene: skeletonClone(cached.scene) as THREE.Group,
        animations: cached.animations,
      });
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = (result: AnimatedModelResult | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (result) {
          result.scene.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (mesh.isMesh && mesh.material) {
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const m of mats) {
                const sm = m as THREE.MeshStandardMaterial;
                if (sm.map) sm.map.colorSpace = THREE.SRGBColorSpace;
                if ('envMapIntensity' in sm) sm.envMapIntensity = 0.5;
              }
            }
          });
          this.animatedModels.set(url, result);
          resolve({
            scene: skeletonClone(result.scene) as THREE.Group,
            animations: result.animations,
          });
          return;
        }
        resolve(null);
      };
      const timer = window.setTimeout(() => finish(null), timeoutMs);
      this.animGltfLoader.load(
        url,
        (gltf) => finish({ scene: gltf.scene, animations: gltf.animations ?? [] }),
        undefined,
        () => finish(null)
      );
    });
  }

  private characterModels = new Map<string, AnimatedModelResult>();

  /**
   * Load a sister character GLB (Ayla or Elora) from her hosted GitHub URL while
   * preserving her original geometry, skeleton, skin weights, colours, materials,
   * textures, and animation clips. Cached across planet landings so each GLB
   * downloads only once per session.
   */
  public loadCharacterModel(
    url: string,
    label: string,
    knownBytes: number,
    onProgress?: (fraction: number) => void,
    timeoutMs = 90000
  ): Promise<{ model: AnimatedModelResult | null; error: string | null }> {
    const cached = this.characterModels.get(url);
    if (cached) {
      onProgress?.(1);
      return Promise.resolve({
        model: {
          scene: skeletonClone(cached.scene) as THREE.Group,
          animations: cached.animations,
        },
        error: null,
      });
    }

    return new Promise((resolve) => {
      let done = false;
      const finish = (result: AnimatedModelResult | null, errMsg: string | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (result) {
          result.scene.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (mesh.isMesh && mesh.material) {
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const m of mats) {
                const sm = m as THREE.MeshStandardMaterial;
                if (sm.map) {
                  sm.map.colorSpace = THREE.SRGBColorSpace;
                  sm.map.anisotropy = Math.min(4, this.maxAnisotropy);
                }
                if (sm.emissiveMap) sm.emissiveMap.colorSpace = THREE.SRGBColorSpace;
                if (sm.normalMap) sm.normalMap.colorSpace = THREE.NoColorSpace;
                if (sm.roughnessMap) sm.roughnessMap.colorSpace = THREE.NoColorSpace;
                if (sm.metalnessMap) sm.metalnessMap.colorSpace = THREE.NoColorSpace;
                if (sm.aoMap) sm.aoMap.colorSpace = THREE.NoColorSpace;
                if ('envMapIntensity' in sm) sm.envMapIntensity = 0.55;
              }
            }
          });
          this.characterModels.set(url, result);
          onProgress?.(1);
          resolve({
            model: {
              scene: skeletonClone(result.scene) as THREE.Group,
              animations: result.animations,
            },
            error: null,
          });
          return;
        }
        resolve({ model: null, error: errMsg ?? `Unknown error loading ${label} GLB model.` });
      };

      const timer = window.setTimeout(
        () => finish(null, `Timed out downloading ${label} model after ${Math.round(timeoutMs / 1000)}s.`),
        timeoutMs
      );

      this.animGltfLoader.load(
        url,
        (gltf) => finish({ scene: gltf.scene, animations: gltf.animations ?? [] }, null),
        (evt) => {
          if (evt.lengthComputable && evt.total > 0) {
            onProgress?.(Math.min(0.99, evt.loaded / evt.total));
          } else if (evt.loaded > 0 && knownBytes > 0) {
            onProgress?.(Math.min(0.95, evt.loaded / knownBytes));
          }
        },
        (err) => {
          const msg =
            err instanceof Error
              ? err.message
              : typeof err === 'string'
              ? err
              : `Network or CORS error fetching ${label} model from GitHub.`;
          finish(null, `Failed to load ${label} model: ${msg}`);
        }
      );
    });
  }

  /**
   * Load an additional external glTF/GLB asset while preserving its original
   * materials, colours, textures, and animations. Cached separately and freed
   * automatically on take-off in clearSurfaceAssets().
   */
  public loadExtraModel(url: string, timeoutMs = 22000): Promise<AnimatedModelResult | null> {
    if (this.extraModels.has(url)) {
      const cached = this.extraModels.get(url)!;
      return Promise.resolve({
        scene: (cached.animations.length > 0 ? skeletonClone(cached.scene) : cached.scene.clone(true)) as THREE.Group,
        animations: cached.animations,
      });
    }

    const downscaleTex = (tex: THREE.Texture | null | undefined, maxDim = 512) => {
      if (!tex || !tex.image) return;
      const img = tex.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap;
      const w = (img as { width?: number }).width ?? 0;
      const h = (img as { height?: number }).height ?? 0;
      if (w <= maxDim && h <= maxDim) return;
      try {
        const scale = maxDim / Math.max(w, h);
        const tw = Math.max(2, Math.round(w * scale));
        const th = Math.max(2, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img as CanvasImageSource, 0, 0, tw, th);
        tex.image = canvas;
        tex.needsUpdate = true;
      } catch {
        // Keep original texture if canvas resize is unavailable
      }
    };

    return new Promise((resolve) => {
      let done = false;
      const finish = (result: AnimatedModelResult | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (result) {
          const seenTex = new Set<THREE.Texture>();
          const prepTex = (tex: THREE.Texture | null | undefined, isColor: boolean) => {
            if (!tex || seenTex.has(tex)) return;
            seenTex.add(tex);
            if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = Math.min(4, this.maxAnisotropy);
            downscaleTex(tex, 512);
          };

          result.scene.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (mesh.isMesh && mesh.material) {
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const m of mats) {
                const sm = m as THREE.MeshPhysicalMaterial;
                prepTex(sm.map, true);
                prepTex(sm.emissiveMap, true);
                prepTex(sm.normalMap, false);
                prepTex(sm.roughnessMap, false);
                prepTex(sm.metalnessMap, false);
                prepTex(sm.aoMap, false);

                // Avoid Three.js full-scene transmission render pass (causes severe frame hangs!)
                // while keeping glass props looking glossy and see-through.
                if (typeof sm.transmission === 'number' && sm.transmission > 0.01) {
                  const origT = sm.transmission;
                  sm.transmission = 0;
                  sm.transparent = true;
                  sm.opacity = Math.max(0.28, 1 - origT * 0.68);
                  sm.roughness = Math.min(0.14, typeof sm.roughness === 'number' ? sm.roughness : 0.1);
                  sm.depthWrite = false;
                  sm.needsUpdate = true;
                }
                if ('envMapIntensity' in sm) {
                  sm.envMapIntensity = 0.55;
                }
              }
            }
          });
          this.extraModels.set(url, result);
          resolve({
            scene: (result.animations.length > 0 ? skeletonClone(result.scene) : result.scene.clone(true)) as THREE.Group,
            animations: result.animations,
          });
          return;
        }
        resolve(null);
      };
      const timer = window.setTimeout(() => finish(null), timeoutMs);
      this.animGltfLoader.load(
        url,
        (gltf) => finish({ scene: gltf.scene, animations: gltf.animations ?? [] }),
        undefined,
        () => finish(null)
      );
    });
  }

  /**
   * Free all surface-only models, Poly Haven assets, animated caches,
   * PBR ground/wall textures, and HDR sky maps on take-off.
   */
  public clearSurfaceAssets(): void {
    this.surfaceModels.forEach((group) => disposeObjectResources(group));
    this.surfaceModels.clear();

    this.polyHavenModels.forEach((group) => disposeObjectResources(group));
    this.polyHavenModels.clear();

    this.animatedModels.forEach((entry) => disposeObjectResources(entry.scene));
    this.animatedModels.clear();

    this.extraModels.forEach((entry) => disposeObjectResources(entry.scene));
    this.extraModels.clear();

    this.surfaceTextures.forEach((tex) => tex.dispose());
    this.surfaceTextures.clear();

    this.surfaceHdrTextures.forEach((tex) => tex.dispose());
    this.surfaceHdrTextures.clear();
  }

  public clearSurfaceModels(): void {
    this.clearSurfaceAssets();
  }

  public disposeLoaders(): void {
    this.characterModels.forEach((entry) => disposeObjectResources(entry.scene));
    this.characterModels.clear();
    this.ktx2Loader?.dispose();
    this.ktx2Loader = null;
    this.dracoLoader.dispose();
  }
}
