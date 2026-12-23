import { PlanetId } from './types';

export const NARRATION_BASE_URL =
  'https://raw.githubusercontent.com/simpletut/3d-game-assets/main/audio/';

export type NarrationKey = 'intro' | 'backInSpace' | PlanetId;

const NARRATION_FILES: Record<NarrationKey, string> = {
  intro: 'intro.mp3',
  mercury: 'Mercury.mp3',
  venus: 'Venus.mp3',
  earth: 'Earth.mp3',
  moon: 'Moon.mp3',
  mars: 'Mars.mp3',
  jupiter: 'Jupiter.mp3',
  saturn: 'Saturn.mp3',
  uranus: 'Uranus.mp3',
  neptune: 'Neptune.mp3',
  pluto: 'Pluto.mp3',
  backInSpace: 'backInSpace.mp3',
};

const NARRATION_LABELS: Record<NarrationKey, string> = {
  intro: 'Introduction',
  mercury: 'Mercury',
  venus: 'Venus',
  earth: 'Earth',
  moon: 'Moon',
  mars: 'Mars',
  jupiter: 'Jupiter',
  saturn: 'Saturn',
  uranus: 'Uranus',
  neptune: 'Neptune',
  pluto: 'Pluto',
  backInSpace: 'Back in Space',
};

const ALL_KEYS: NarrationKey[] = [
  'intro',
  'mercury',
  'venus',
  'earth',
  'moon',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
  'pluto',
  'backInSpace',
];

const DEFAULT_VOLUME = 0.78;

function getNarrationUrl(key: NarrationKey): string {
  return `${NARRATION_BASE_URL}${NARRATION_FILES[key]}`;
}

/**
 * Central manager for all pre-recorded ElevenLabs narration audio clips.
 * Uses a single reusable HTMLAudioElement for playback so two narration clips
 * can never overlap, and quietly preloads tracks into the browser cache.
 */
export class NarrationManager {
  private player: HTMLAudioElement | null = null;
  private preloadCache = new Map<NarrationKey, HTMLAudioElement>();
  private preloadedAll = false;
  private unlocked = false;

  private enabled = true;
  private externallyMuted = false;
  private playing = false;
  private currentKey: NarrationKey | null = null;
  private playToken = 0;
  private disposed = false;

  private onChange: () => void;

  private readonly handleEnded = (): void => {
    this.clearPlaybackState();
  };

  private readonly handleError = (): void => {
    // Gracefully absorb load/decode errors so gameplay & animations are never interrupted
    this.clearPlaybackState();
  };

  constructor(onChange: () => void) {
    this.onChange = onChange;

    if (typeof Audio !== 'undefined') {
      this.player = new Audio();
      this.player.preload = 'auto';
      this.player.volume = DEFAULT_VOLUME;
      this.player.addEventListener('ended', this.handleEnded);
      this.player.addEventListener('error', this.handleError);

      // Warm up intro & return-to-space immediately without delaying initial scene load
      this.preloadKey('intro');
      this.preloadKey('backInSpace');
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public getCurrentLabel(): string | null {
    return this.playing && this.currentKey ? NARRATION_LABELS[this.currentKey] : null;
  }

  public getCurrentKey(): NarrationKey | null {
    return this.playing ? this.currentKey : null;
  }

  /**
   * Call inside a user gesture (e.g., clicking START) so browsers including
   * Safari/iOS allow subsequent timed narration playback.
   */
  public unlock(): void {
    if (this.disposed || this.unlocked || !this.player) return;
    this.unlocked = true;
    const token = ++this.playToken;
    try {
      if (!this.player.src) {
        this.player.src = getNarrationUrl('intro');
      }
      this.player.muted = true;
      const attempt = this.player.play();
      if (attempt && typeof attempt.then === 'function') {
        void attempt
          .then(() => {
            if (!this.disposed && this.player && token === this.playToken && !this.playing) {
              this.player.pause();
              this.player.currentTime = 0;
            }
          })
          .catch(() => {
            // Silently ignore if the browser blocks or source isn't ready yet
          })
          .finally(() => {
            if (this.player && token === this.playToken) {
              this.player.muted = false;
            }
          });
      } else if (token === this.playToken) {
        this.player.muted = false;
      }
    } catch {
      if (this.player && token === this.playToken) {
        this.player.muted = false;
      }
    }
  }

  /**
   * Preload all narration audio files in the background after the player enters the game.
   */
  public preloadAll(): void {
    if (this.disposed || this.preloadedAll || typeof Audio === 'undefined') return;
    this.preloadedAll = true;
    for (const key of ALL_KEYS) {
      this.preloadKey(key);
    }
  }

  private preloadKey(key: NarrationKey): void {
    if (this.preloadCache.has(key) || typeof Audio === 'undefined') return;
    try {
      const loader = new Audio();
      loader.preload = 'auto';
      loader.volume = DEFAULT_VOLUME;
      loader.addEventListener('error', () => {
        // Ignore preload failures gracefully (playback will handle retry/skip safely)
      });
      loader.src = getNarrationUrl(key);
      loader.load();
      this.preloadCache.set(key, loader);
    } catch {
      // Ignore preload issues in restricted environments
    }
  }

  public setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) {
      this.stop();
      return;
    }
    this.onChange();
  }

  public toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  /**
   * Respects the game's master Audio mute toggle without changing the player's
   * independent narration preference.
   */
  public setExternallyMuted(muted: boolean): void {
    if (this.externallyMuted === muted) return;
    this.externallyMuted = muted;
    if (muted) {
      this.stop();
    }
  }

  public playIntro(): void {
    this.play('intro');
  }

  public playLanding(planetId: PlanetId): void {
    this.play(planetId);
  }

  public playBackInSpace(): void {
    this.play('backInSpace');
  }

  public play(key: NarrationKey): void {
    if (this.disposed || !this.player) return;
    if (!this.enabled || this.externallyMuted) return;

    // Prevent duplicate overlap if the exact same narration is already actively playing
    if (this.playing && this.currentKey === key) return;

    // Ensure the previous narration is completely stopped before starting the new one
    this.stopInternal(false);

    const token = ++this.playToken;
    const url = getNarrationUrl(key);

    this.currentKey = key;
    this.playing = true;
    this.onChange();

    try {
      this.player.muted = false;
      this.player.volume = DEFAULT_VOLUME;
      this.player.src = url;
      this.player.currentTime = 0;

      const playPromise = this.player.play();
      if (playPromise && typeof playPromise.then === 'function') {
        void playPromise.catch(() => {
          if (token === this.playToken) {
            this.clearPlaybackState();
          }
        });
      }
    } catch {
      if (token === this.playToken) {
        this.clearPlaybackState();
      }
    }
  }

  public skip(): void {
    this.stop();
  }

  public stop(): void {
    this.stopInternal(true);
  }

  private stopInternal(notify: boolean): void {
    this.playToken++;
    const hadState = this.playing || this.currentKey !== null;
    this.playing = false;
    this.currentKey = null;

    if (this.player) {
      try {
        this.player.pause();
        if (this.player.currentTime !== 0) {
          this.player.currentTime = 0;
        }
      } catch {
        // Ignore media reset errors when no source is loaded
      }
    }

    if (notify && hadState && !this.disposed) {
      this.onChange();
    }
  }

  private clearPlaybackState(): void {
    if (!this.playing && this.currentKey === null) return;
    this.playing = false;
    this.currentKey = null;
    if (!this.disposed) {
      this.onChange();
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.stopInternal(false);
    if (this.player) {
      this.player.removeEventListener('ended', this.handleEnded);
      this.player.removeEventListener('error', this.handleError);
      this.player.removeAttribute('src');
      try {
        this.player.load();
      } catch {
        // Ignore
      }
      this.player = null;
    }
    this.preloadCache.forEach((loader) => {
      loader.removeAttribute('src');
      try {
        loader.load();
      } catch {
        // Ignore
      }
    });
    this.preloadCache.clear();
  }
}
