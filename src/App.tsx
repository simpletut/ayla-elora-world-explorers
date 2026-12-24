import { useEffect, useRef, useState } from 'react';
import {
  Compass,
  Volume2,
  VolumeX,
  ChevronDown,
  ChevronUp,
  Navigation,
  Check,
  Orbit,
  Pause,
  FastForward,
  Rocket,
  LogOut,
  Heart,
  Gamepad2,
  RotateCcw,
  Star,
  Flag,
  Trophy,
  ChevronRight,
  Lock,
  Eye,
  Map as MapIcon,
  Mic,
  MicOff,
  SkipForward,
} from 'lucide-react';

function formatOrdinal(n: number): string {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}
import { GameEngine } from './game/GameEngine';
import { CHARACTER_LIST, HudSnapshot, PlanetId } from './game/types';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [journeyOpen, setJourneyOpen] = useState(false);
  const [showStartScreen, setShowStartScreen] = useState(true);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new GameEngine(el, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleWarp = (id: PlanetId) => {
    engineRef.current?.warpToPlanet(id);
    setNavOpen(false);
  };

  const handleTarget = (id: PlanetId) => {
    engineRef.current?.setTargetPlanet(hud?.targetPlanetId === id ? null : id);
  };

  const handleStartGame = () => {
    setJourneyOpen(false);
    setShowStartScreen(false);
    engineRef.current?.dismissStartScreen();
  };

  const isLoading = !hud || hud.mode === 'loading';
  const isSurfaceLoading = hud?.mode === 'landing' && !!hud.loadingSurfaceName;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#03060c] text-slate-100">
      {/* Isolated WebGL canvas mount */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Floating Planet Name Labels (Hover in Orbit/Space + Automatic Fly-by Proximity) */}
      {hud && hud.mode === 'space' && !hud.gameModeActive && hud.spaceLabels.length > 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
          {hud.spaceLabels.map((lbl) => (
            <div
              key={lbl.id}
              className="absolute will-change-transform"
              style={{
                transform: `translate(${lbl.x}px, ${lbl.y}px) translate(-50%, -100%)`,
              }}
            >
              <div
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-1 whitespace-nowrap shadow-lg ${
                  lbl.isHovered
                    ? 'border-white/40 bg-[rgba(8,16,32,0.92)] text-white'
                    : 'border-white/18 bg-[rgba(6,11,22,0.78)] text-slate-100'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: lbl.accentHex }}
                />
                <span className="font-display text-xs font-semibold tracking-wide">
                  {lbl.name}
                </span>
                {lbl.isHovered && (
                  <span className="text-[11px] text-slate-400 border-l border-white/15 pl-2">
                    {lbl.subtitle}
                  </span>
                )}
                <span className="font-mono-num text-[10px] text-sky-300">
                  {lbl.distance} u
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Red impact flash overlay during Asteroid Dodge hits */}
      {hud && hud.gameModeActive && hud.gameModeHitFlash > 0.01 && (
        <div
          className="pointer-events-none absolute inset-0 z-20 transition-opacity duration-75"
          style={{
            background:
              'radial-gradient(circle at center, rgba(220,38,38,0.18) 0%, rgba(185,28,28,0.68) 100%)',
            opacity: Math.min(0.85, hud.gameModeHitFlash),
          }}
        />
      )}

      {/* Sky / orbit transition fade curtain */}
      {hud && hud.fadeOpacity > 0.01 && (
        <div
          className="pointer-events-none absolute inset-0 bg-[#02040a] z-20"
          style={{ opacity: Math.min(1, hud.fadeOpacity) }}
        />
      )}

      {/* One-time Illustrated Start Screen */}
      {showStartScreen && (
        <div className="absolute inset-0 z-50 flex items-center justify-center overflow-hidden bg-[#0a1a36]">
          {/* Soft blurred full-bleed backdrop for non-16:9 screens */}
          <img
            src="https://raw.githubusercontent.com/simpletut/3d-game-assets/main/other/start.png"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover blur-2xl opacity-75 select-none"
            draggable={false}
          />
          {/* Exact 16:9 cover artwork with aligned clickable Start button hotspot */}
          <div className="relative aspect-video w-full max-w-[100vw] max-h-[100vh] shadow-2xl">
            <img
              src="https://raw.githubusercontent.com/simpletut/3d-game-assets/main/other/start.png"
              alt="Ayla & Elora: World Explorers"
              className="h-full w-full object-fill select-none"
              draggable={false}
            />
            <button
              type="button"
              onClick={handleStartGame}
              aria-label="Start Ayla & Elora: World Explorers"
              style={{
                left: '58.0%',
                top: '60.8%',
                width: '28.6%',
                height: '15.8%',
              }}
              className="absolute cursor-pointer rounded-full bg-transparent transition-all duration-150 hover:bg-white/12 hover:shadow-[0_0_32px_rgba(253,224,71,0.75)] hover:ring-4 hover:ring-yellow-200/80 active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-yellow-300"
            />
          </div>
        </div>
      )}

      {/* Initial Loading Screen (only visible if Start is clicked before background preload completes) */}
      {!showStartScreen && isLoading && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#03060c] px-6">
          <div className="w-full max-w-md space-y-6 text-center">
            <div className="space-y-2">
              <p className="font-mono-num text-xs tracking-[0.26em] text-sky-400">
                EXPLORE · DISCOVER · ADVENTURE
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
                Ayla &amp; Elora: World Explorers
              </h1>
              <p className="text-sm text-slate-400">
                Preparing planets, spacecraft, and worlds for takeoff.
              </p>
            </div>

            <div className="space-y-2.5 pt-2">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-sky-400 transition-all duration-200"
                  style={{ width: `${Math.round((hud?.loadingProgress ?? 0.05) * 100)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400 font-mono-num">
                <span className="truncate pr-3">{hud?.loadingStage ?? 'Initializing renderer'}</span>
                <span>{Math.round((hud?.loadingProgress ?? 0.05) * 100)}%</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Surface Lazy-Loading Overlay during Landing */}
      {isSurfaceLoading && hud && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[rgba(3,6,12,0.82)] px-6">
          <div className="w-full max-w-sm rounded-xl border border-white/15 bg-[rgba(10,16,28,0.92)] p-6 text-center space-y-4">
            <p className="font-mono-num text-xs tracking-[0.2em] text-amber-400">
              Preparing Descent
            </p>
            <h2 className="font-display text-2xl font-semibold text-white">
              {hud.loadingSurfaceName}
            </h2>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-amber-400 transition-all duration-200"
                style={{ width: `${Math.round(hud.loadingProgress * 100)}%` }}
              />
            </div>
            <p className="text-xs text-slate-300 font-mono-num">{hud.sequencePhase}</p>
          </div>
        </div>
      )}

      {/* Explicit error notice if a sister GLB model cannot load (never silently substituted) */}
      {hud && hud.mode === 'surface' && Object.keys(hud.characterLoadErrors).length > 0 && (
        <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-30 max-w-md rounded-xl border border-rose-400/60 bg-[rgba(68,16,24,0.94)] px-4 py-3 text-center shadow-2xl space-y-1">
          <p className="font-display text-sm font-semibold text-rose-100">
            Could not load character model
          </p>
          {Object.entries(hud.characterLoadErrors).map(([cid, msg]) => (
            <p key={cid} className="text-xs text-rose-200/90">
              {msg}
            </p>
          ))}
        </div>
      )}

      {/* Active HUD */}
      {hud && !isLoading && (
        <>
          {/* Top-Left Compact Telemetry Bar (Space or Surface) */}
          <div className="pointer-events-none absolute top-4 left-4 z-10 flex flex-col gap-2">
            <div className="pointer-events-auto flex items-center gap-4 rounded-lg border border-white/12 bg-[rgba(6,11,22,0.78)] px-4 py-2.5">
              <div>
                <div className="font-display text-sm font-semibold tracking-wide text-white leading-tight">
                  {hud.mode === 'surface' && hud.currentWorld
                    ? hud.currentWorld.name
                    : 'Ayla & Elora: World Explorers'}
                </div>
                <div className="text-[11px] text-slate-400 leading-tight mt-0.5">
                  {hud.mode === 'surface' && hud.currentWorld
                    ? hud.inShip
                      ? 'Inside Saturn V'
                      : hud.insideBuilding
                      ? `Inside ${hud.insideBuilding}`
                      : hud.inVehicle
                      ? `Driving ${hud.vehicleName}`
                      : hud.currentWorld.subtitle
                    : hud.tourActive
                    ? 'Guided Tour'
                    : hud.gameModeActive
                    ? 'Asteroid Dodge'
                    : `Near ${hud.nearestPlanet}`}
                </div>
              </div>

              {!hud.tourActive && <div className="h-7 w-px bg-white/12" />}

              {hud.tourActive ? null : hud.mode === 'space' ? (
                <div className="flex items-center gap-4 font-mono-num text-xs">
                  <div>
                    <span className="text-slate-400 mr-1.5">Speed</span>
                    <span className="text-white font-semibold">{hud.speed}</span>
                    <span className="text-slate-500 ml-0.5">u/s</span>
                  </div>
                  <div>
                    <span className="text-slate-400 mr-1.5">Dist</span>
                    <span className="text-sky-300 font-semibold">{hud.nearestDistance}</span>
                    <span className="text-slate-500 ml-0.5">u</span>
                  </div>
                  <div className="hidden sm:block">
                    <span className="text-slate-400 mr-1.5">Visited</span>
                    <span className="text-white font-semibold">
                      {hud.planetsVisited}/{hud.planetsTotal}
                    </span>
                  </div>
                  <div className="hidden sm:block">
                    <span className="text-slate-400 mr-1.5">Probes</span>
                    <span className="text-emerald-300 font-semibold">
                      {hud.discoveriesFound}/{hud.discoveriesTotal}
                    </span>
                  </div>
                </div>
              ) : (
                hud.currentWorld && (
                  <div className="flex items-center gap-4 font-mono-num text-xs">
                    <div>
                      <span className="text-slate-400 mr-1.5">Gravity</span>
                      <span className="text-white font-semibold">
                        {hud.currentWorld.gravity.toFixed(1)}
                      </span>
                      <span className="text-slate-500 ml-0.5">m/s²</span>
                    </div>
                    <div>
                      <span className="text-slate-400 mr-1.5">Alt</span>
                      <span className="text-sky-300 font-semibold">{hud.altitude.toFixed(1)}</span>
                      <span className="text-slate-500 ml-0.5">m</span>
                    </div>
                    <div className="hidden sm:block text-slate-300">
                      {hud.currentWorld.hasAtmosphere ? 'Atmosphere' : 'Vacuum'}
                    </div>
                  </div>
                )
              )}
            </div>
          </div>

          {/* Top-Right Compact Controls (Game Mode, Orbit View, Solar Map & Audio) */}
          <div className="absolute top-4 right-4 z-10 flex items-center gap-2">
            {hud.mode === 'space' && !hud.tourActive && (
              hud.spaceGameMode !== 'none' ? (
                <button
                  type="button"
                  onClick={() => engineRef.current?.exitSpaceGame()}
                  className="flex items-center gap-1.5 rounded-lg border border-rose-400/50 bg-[rgba(68,16,24,0.88)] px-3 py-2 text-xs font-medium text-rose-100 hover:bg-[rgba(96,22,34,0.95)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5 text-rose-300" />
                  <span>
                    {hud.spaceGameMode === 'hoops'
                      ? 'Exit Tour'
                      : hud.spaceGameMode === 'race'
                      ? 'Exit Race'
                      : 'Exit Game'}
                  </span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setNavOpen(false);
                      engineRef.current?.startSpaceHoopTour();
                    }}
                    className="flex items-center gap-1.5 rounded-lg border border-sky-400/45 bg-[rgba(12,34,62,0.88)] px-3 py-2 text-xs font-medium text-sky-100 hover:bg-[rgba(18,52,92,0.95)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Orbit className="w-3.5 h-3.5 text-amber-300" />
                    <span>Hoop Tour</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNavOpen(false);
                      engineRef.current?.startSpaceRace();
                    }}
                    className="flex items-center gap-1.5 rounded-lg border border-emerald-400/45 bg-[rgba(10,44,32,0.88)] px-3 py-2 text-xs font-medium text-emerald-100 hover:bg-[rgba(14,66,46,0.95)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Space Race</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNavOpen(false);
                      engineRef.current?.toggleGameMode();
                    }}
                    className="flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-[rgba(48,28,8,0.86)] px-3 py-2 text-xs font-medium text-amber-100 hover:bg-[rgba(72,42,10,0.95)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Gamepad2 className="w-3.5 h-3.5 text-amber-300" />
                    <span>Asteroids</span>
                  </button>
                  {!hud.solarOverview && (
                    <button
                      type="button"
                      onClick={() => engineRef.current?.toggleFreeLook()}
                      title="Toggle Free Look (C)"
                      className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        hud.freeLook
                          ? 'border-sky-400/60 bg-[rgba(14,45,84,0.9)] text-sky-100 hover:bg-[rgba(18,58,108,0.95)]'
                          : 'border-white/12 bg-[rgba(6,11,22,0.82)] text-slate-100 hover:bg-[rgba(15,25,45,0.9)]'
                      }`}
                    >
                      {hud.freeLook ? (
                        <Eye className="w-3.5 h-3.5 text-sky-300" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-slate-300" />
                      )}
                      <span>{hud.freeLook ? 'Lock Cam' : 'Free Look'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => engineRef.current?.toggleSolarOverview()}
                    className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      hud.solarOverview
                        ? 'border-sky-400/60 bg-[rgba(14,45,84,0.9)] text-sky-100 hover:bg-[rgba(18,58,108,0.95)]'
                        : 'border-white/12 bg-[rgba(6,11,22,0.82)] text-slate-100 hover:bg-[rgba(15,25,45,0.9)]'
                    }`}
                  >
                    <Orbit className="w-3.5 h-3.5 text-sky-400" />
                    <span>{hud.solarOverview ? 'Exit Orbit' : 'Orbit'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNavOpen((v) => !v)}
                    className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-[rgba(6,11,22,0.82)] px-3 py-2 text-xs font-medium text-slate-100 hover:bg-[rgba(15,25,45,0.9)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5 text-sky-400" />
                    <span>Solar Map</span>
                    {navOpen ? (
                      <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                </>
              )
            )}
            {hud.mode === 'surface' && !hud.inShip && (
              hud.surfaceGameMode !== 'none' ? (
                <button
                  type="button"
                  onClick={() => engineRef.current?.exitSurfaceGame()}
                  className="flex items-center gap-1.5 rounded-lg border border-rose-400/50 bg-[rgba(68,16,24,0.88)] px-3 py-2 text-xs font-medium text-rose-100 hover:bg-[rgba(96,22,34,0.95)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5 text-rose-300" />
                  <span>{hud.surfaceGameMode === 'stars' ? 'Exit Tour' : 'Exit Race'}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.startSurfaceStarTour()}
                    className="flex items-center gap-1.5 rounded-lg border border-amber-400/45 bg-[rgba(54,36,8,0.86)] px-3 py-2 text-xs font-medium text-amber-100 hover:bg-[rgba(82,54,12,0.95)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Star className="w-3.5 h-3.5 text-amber-300 fill-amber-300" />
                    <span>Star Tour</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.startSurfaceRace()}
                    className="flex items-center gap-1.5 rounded-lg border border-emerald-400/45 bg-[rgba(10,44,32,0.86)] px-3 py-2 text-xs font-medium text-emerald-100 hover:bg-[rgba(14,66,46,0.95)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Race</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.toggleFreeLook()}
                    title="Toggle Free Look (C)"
                    className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      hud.freeLook
                        ? 'border-sky-400/60 bg-[rgba(14,45,84,0.9)] text-sky-100 hover:bg-[rgba(18,58,108,0.95)]'
                        : 'border-white/12 bg-[rgba(6,11,22,0.82)] text-slate-100 hover:bg-[rgba(15,25,45,0.9)]'
                    }`}
                  >
                    {hud.freeLook ? (
                      <Eye className="w-3.5 h-3.5 text-sky-300" />
                    ) : (
                      <Lock className="w-3.5 h-3.5 text-slate-300" />
                    )}
                    <span>{hud.freeLook ? 'Lock Cam' : 'Free Look'}</span>
                  </button>
                </>
              )
            )}
            {hud.narrationPlaying && (
              <button
                type="button"
                onClick={() => engineRef.current?.skipNarration()}
                aria-label={`Skip ${hud.narrationLabel ?? 'narration'}`}
                title={`Skip ${hud.narrationLabel ?? 'narration'}`}
                className="flex items-center gap-1.5 rounded-lg border border-amber-400/45 bg-[rgba(48,32,8,0.88)] px-3 py-2 text-xs font-medium text-amber-100 hover:bg-[rgba(74,48,12,0.95)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5 text-amber-300" />
                <span className="hidden sm:inline">Skip</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => engineRef.current?.toggleNarration()}
              aria-label={hud.narrationEnabled ? 'Mute narration' : 'Unmute narration'}
              title={hud.narrationEnabled ? 'Mute narration' : 'Unmute narration'}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                hud.narrationPlaying
                  ? 'border-emerald-400/50 bg-[rgba(10,32,26,0.9)] text-emerald-100 hover:bg-[rgba(14,44,36,0.95)]'
                  : 'border-white/12 bg-[rgba(6,11,22,0.82)] text-slate-100 hover:bg-[rgba(15,25,45,0.9)]'
              }`}
            >
              {hud.narrationEnabled ? (
                <Mic className={`w-3.5 h-3.5 ${hud.narrationPlaying ? 'text-emerald-400' : 'text-sky-400'}`} />
              ) : (
                <MicOff className="w-3.5 h-3.5 text-slate-500" />
              )}
              <span className="hidden sm:inline">{hud.narrationEnabled ? 'Voice' : 'Voice Off'}</span>
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.toggleAudio()}
              aria-label={hud.audioEnabled ? 'Mute sound' : 'Unmute sound'}
              className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-[rgba(6,11,22,0.82)] px-3 py-2 text-xs font-medium text-slate-100 hover:bg-[rgba(15,25,45,0.9)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {hud.audioEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-sky-400" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-500" />
              )}
              <span className="hidden sm:inline">{hud.audioEnabled ? 'Audio' : 'Muted'}</span>
            </button>
          </div>

          {/* Expandable Solar System Map Drawer (Space only) */}
          {hud.mode === 'space' && !hud.tourActive && hud.spaceGameMode === 'none' && navOpen && (
            <div className="absolute top-16 right-4 z-20 w-72 rounded-xl border border-white/15 bg-[rgba(6,11,22,0.94)] p-3 shadow-2xl">
              <div className="flex items-center justify-between px-1 pb-2 border-b border-white/10">
                <span className="font-display text-xs font-semibold tracking-wider text-slate-200">
                  Destinations
                </span>
                <span className="font-mono-num text-[11px] text-slate-400">
                  Click to guide · Jump
                </span>
              </div>

              <div className="hud-scroll mt-2 max-h-64 overflow-y-auto space-y-1 pr-1">
                {hud.planetList.map((p) => {
                  const isTarget = hud.targetPlanetId === p.id;
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-xs ${
                        isTarget ? 'bg-sky-500/20 border border-sky-400/40' : 'hover:bg-white/5 border border-transparent'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleTarget(p.id)}
                        className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: p.accentHex }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-slate-100 font-medium truncate">
                            <span>{p.name}</span>
                            {p.visited && <Check className="w-3 h-3 text-emerald-400 shrink-0" />}
                          </div>
                          <div className="font-mono-num text-[10px] text-slate-400">
                            {p.distance} u
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleWarp(p.id)}
                        title={`Warp near ${p.name}`}
                        className="ml-2 flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium bg-white/10 hover:bg-sky-500/30 text-slate-100 transition-colors cursor-pointer shrink-0"
                      >
                        <Navigation className="w-3 h-3" />
                        <span>Go</span>
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="mt-2 pt-2 border-t border-white/10">
                <div className="flex items-center gap-1.5 px-1 pb-1.5 text-[11px] font-display font-semibold text-slate-300">
                  <Orbit className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Spacecraft ({hud.discoveriesFound}/{hud.discoveriesTotal})</span>
                </div>
                <div className="grid grid-cols-1 gap-1 text-[11px] px-1">
                  {hud.discoveryList.map((d) => (
                    <div key={d.id} className="flex items-center justify-between text-slate-400">
                      <span className={d.found ? 'text-emerald-300 font-medium truncate pr-2' : 'truncate pr-2'}>
                        {d.name}
                      </span>
                      <span className="font-mono-num shrink-0">
                        {d.found ? 'Found' : `${d.distance} u`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Discovery Notification Banner */}
          {hud.recentDiscovery && hud.mode === 'space' && (
            <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-20 rounded-lg border border-emerald-400/40 bg-[rgba(6,24,20,0.9)] px-5 py-2.5 text-center">
              <div className="font-mono-num text-[10px] tracking-[0.18em] text-emerald-300">
                Spacecraft Discovered
              </div>
              <div className="font-display text-sm font-semibold text-white">
                {hud.recentDiscovery}
              </div>
            </div>
          )}

          {/* Landing / Take-off Sequence Banner & Countdown */}
          {(hud.mode === 'landing' || hud.mode === 'takeoff') && !isSurfaceLoading && (
            <div className="pointer-events-none absolute inset-x-0 top-16 flex flex-col items-center z-20 gap-3 px-4">
              {hud.countdown !== null && (
                <div className="font-display text-7xl font-bold text-amber-400 drop-shadow-[0_4px_24px_rgba(245,158,11,0.55)]">
                  T-{hud.countdown}
                </div>
              )}
              {hud.sequencePhase && (
                <div className="rounded-lg border border-white/15 bg-[rgba(6,11,22,0.84)] px-5 py-2 font-mono-num text-xs tracking-wider text-slate-100">
                  {hud.sequencePhase}
                </div>
              )}
            </div>
          )}

          {/* Asteroid Dodge Game Mode Life Bar (Bottom-Right Corner!) */}
          {hud.mode === 'space' && hud.gameModeActive && (
            <>
              {hud.gameModeRecharging && (
                <div className="pointer-events-none absolute top-6 left-1/2 -translate-x-1/2 z-20 rounded-lg border border-sky-400/50 bg-[rgba(12,32,64,0.92)] px-5 py-2 font-display text-sm font-semibold text-sky-100 shadow-lg">
                  Shields Recharging — Keep Flying!
                </div>
              )}

              <div className="pointer-events-none absolute bottom-4 right-4 z-20 flex flex-col gap-2 rounded-xl border border-amber-400/35 bg-[rgba(10,12,24,0.9)] px-4 py-2.5 shadow-xl min-w-[186px]">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono-num text-[10px] font-semibold tracking-wider text-slate-300 uppercase">
                    Life
                  </span>
                  <div className="flex items-center gap-1" aria-label={`Lives remaining: ${hud.gameModeLives} of ${hud.gameModeMaxLives}`}>
                    {Array.from({ length: hud.gameModeMaxLives }).map((_, idx) => {
                      const alive = idx < hud.gameModeLives;
                      return (
                        <Heart
                          key={idx}
                          className={`w-4 h-4 transition-all ${
                            alive
                              ? 'text-rose-500 fill-rose-500 drop-shadow-[0_0_5px_rgba(244,63,94,0.65)]'
                              : 'text-slate-600 fill-slate-800/50 scale-90'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="h-3 w-full overflow-hidden rounded-full bg-slate-800 border border-white/10">
                  <div
                    className={`h-full transition-all duration-300 ${
                      hud.gameModeRecharging
                        ? 'bg-sky-400 animate-pulse w-full'
                        : hud.gameModeLives >= 3
                        ? 'bg-emerald-400'
                        : hud.gameModeLives === 2
                        ? 'bg-amber-400'
                        : 'bg-rose-500'
                    }`}
                    style={
                      hud.gameModeRecharging
                        ? undefined
                        : { width: `${Math.max(0, Math.min(100, (hud.gameModeLives / Math.max(1, hud.gameModeMaxLives)) * 100))}%` }
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-3 font-mono-num text-xs pt-0.5 border-t border-white/10">
                  <div>
                    <span className="text-slate-400 mr-1">Lv</span>
                    <span className="text-sky-300 font-semibold">{hud.gameModeLevel}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 mr-1">Score</span>
                    <span className="text-amber-300 font-semibold">{hud.gameModeScore}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 mr-1">Best</span>
                    <span className="text-white font-semibold">{hud.gameModeBestScore}</span>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Off-Screen Target Pointer: only appears at the screen edge when the next green gate/star/hoop is out of view */}
          {hud.guideActive && !hud.guideOnScreen && (hud.mode === 'surface' || hud.mode === 'space') && (
            <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
              <div
                className="absolute will-change-transform flex flex-col items-center gap-1"
                style={{
                  left: `${(hud.guideScreenX * 100).toFixed(2)}%`,
                  top: `${(hud.guideScreenY * 100).toFixed(2)}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-emerald-400/90 bg-[rgba(8,32,20,0.9)] text-emerald-300 shadow-[0_0_16px_rgba(74,222,128,0.6)]">
                  <ChevronRight
                    className="w-5 h-5 stroke-[3]"
                    style={{ transform: `rotate(${Math.round(hud.guideEdgeAngleDeg)}deg)` }}
                  />
                </div>
                <div className="rounded-full border border-emerald-400/45 bg-[rgba(6,18,14,0.88)] px-2 py-0.5 font-mono-num text-[10px] font-semibold text-emerald-200 whitespace-nowrap shadow-lg">
                  {hud.guideDistance}
                  {hud.guideUnit}
                </div>
              </div>
            </div>
          )}

          {/* Space Hoop Tour Counter (Bottom-Right Corner!) */}
          {hud.mode === 'space' && hud.spaceGameMode === 'hoops' && (
            <div className="pointer-events-none absolute bottom-4 right-4 z-20 flex flex-col gap-1.5 rounded-xl border border-amber-400/45 bg-[rgba(10,14,26,0.9)] px-4 py-2.5 shadow-xl min-w-[180px]">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  <Orbit className="w-4 h-4 text-amber-300" />
                  <span className="font-mono-num text-[11px] font-semibold tracking-wider text-amber-200 uppercase">
                    Hoops
                  </span>
                </div>
                <span className="font-display text-xl font-bold text-white leading-none">
                  {hud.hoopTourCollected}
                  <span className="text-slate-400 text-sm font-normal"> / {hud.hoopTourTotal}</span>
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800 border border-white/10">
                <div
                  className="h-full bg-amber-400 transition-all duration-300"
                  style={{ width: `${Math.min(100, (hud.hoopTourCollected / Math.max(1, hud.hoopTourTotal)) * 100)}%` }}
                />
              </div>
              {!hud.hoopTourDone && (
                <div className="flex items-center justify-between gap-2 font-mono-num text-[11px] text-emerald-300">
                  <span>Next: {hud.hoopTourNextPlanet}</span>
                  {hud.guideActive && <span className="text-slate-300">{hud.guideDistance} u</span>}
                </div>
              )}
            </div>
          )}

          {/* Space Hoop Tour Complete Card */}
          {hud.mode === 'space' && hud.spaceGameMode === 'hoops' && hud.hoopTourDone && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-[rgba(4,6,14,0.5)] px-4">
              <div className="w-full max-w-sm rounded-2xl border border-amber-400/50 bg-[rgba(12,16,28,0.96)] p-6 text-center shadow-2xl space-y-5">
                <div className="flex justify-center">
                  <Star className="w-12 h-12 text-amber-300 fill-amber-300 drop-shadow-[0_0_20px_rgba(251,191,36,0.65)]" />
                </div>
                <div className="space-y-1">
                  <p className="font-mono-num text-xs tracking-[0.22em] text-amber-300">
                    {hud.hoopTourCollected} / {hud.hoopTourTotal} HOOPS PASSED
                  </p>
                  <h2 className="font-display text-3xl font-bold text-white">
                    Tour Complete!
                  </h2>
                </div>
                <div className="flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.startSpaceHoopTour()}
                    className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-amber-400/50 bg-amber-500/25 px-4 py-2.5 text-sm font-semibold text-amber-100 hover:bg-amber-500/35 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Fly Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.exitSpaceGame()}
                    className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-medium text-slate-100 hover:bg-white/20 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Keep Flying</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Space Race 3-2-1 Countdown */}
          {hud.mode === 'space' && hud.spaceGameMode === 'race' && hud.spaceRaceCountdown !== null && (
            <div className="pointer-events-none absolute inset-x-0 top-24 flex justify-center z-20">
              <div className="font-display text-8xl font-bold text-emerald-300 drop-shadow-[0_4px_28px_rgba(52,211,153,0.6)]">
                {hud.spaceRaceCountdown}
              </div>
            </div>
          )}

          {/* Space Race Position Indicator (Bottom-Right Corner!) */}
          {hud.mode === 'space' && hud.spaceGameMode === 'race' && (
            <div className="pointer-events-none absolute bottom-4 right-4 z-20 flex flex-col gap-1.5 rounded-xl border border-emerald-400/45 bg-[rgba(10,16,24,0.9)] px-4 py-2.5 shadow-xl min-w-[176px]">
              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-1">
                  <span
                    className={`font-display text-3xl font-bold leading-none ${
                      hud.spaceRacePosition === 1
                        ? 'text-amber-300'
                        : hud.spaceRacePosition === 2
                        ? 'text-slate-100'
                        : hud.spaceRacePosition === 3
                        ? 'text-orange-300'
                        : 'text-sky-300'
                    }`}
                  >
                    {formatOrdinal(hud.spaceRacePosition)}
                  </span>
                  <span className="font-mono-num text-xs text-slate-400">
                    of {hud.spaceRaceTotalShips}
                  </span>
                </div>
                <span className="font-mono-num text-xs text-emerald-300 font-semibold">
                  {hud.spaceRaceDistanceLeft} u
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800 border border-white/10">
                <div
                  className="h-full bg-emerald-400 transition-all duration-150"
                  style={{ width: `${Math.min(100, Math.round(hud.spaceRaceProgress * 100))}%` }}
                />
              </div>
              {hud.guideActive && !hud.spaceRaceFinished && (
                <div className="flex items-center justify-between gap-2 font-mono-num text-[11px] text-emerald-300">
                  <span>{hud.guideLabel}</span>
                  <span className="text-slate-300">{hud.guideDistance} u</span>
                </div>
              )}
            </div>
          )}

          {/* Space Race Winner Screen */}
          {hud.mode === 'space' && hud.spaceGameMode === 'race' && hud.spaceRaceFinished && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-[rgba(4,6,14,0.55)] px-4">
              <div className="w-full max-w-sm rounded-2xl border border-emerald-400/45 bg-[rgba(10,14,26,0.96)] p-6 text-center shadow-2xl space-y-4">
                <div className="flex justify-center">
                  <Trophy
                    className="w-12 h-12 drop-shadow-[0_0_20px_rgba(251,191,36,0.65)]"
                    style={{ color: hud.spaceRaceWinnerColor }}
                  />
                </div>
                <div className="space-y-1">
                  <p className="font-mono-num text-xs tracking-[0.22em] text-emerald-300">
                    FINISH LINE · {formatOrdinal(hud.spaceRacePosition).toUpperCase()} PLACE
                  </p>
                  <h2 className="font-display text-3xl font-bold text-white">
                    {hud.spaceRaceWinnerName === 'You' ? 'You Won!' : `${hud.spaceRaceWinnerName} Wins!`}
                  </h2>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/5 p-2.5 space-y-1 text-left">
                  {hud.spaceRaceStandings.map((s) => (
                    <div
                      key={s.name}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs ${
                        s.isPlayer ? 'bg-sky-500/20 border border-sky-400/35 text-white font-semibold' : 'text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num w-8 text-slate-400">{formatOrdinal(s.place)}</span>
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: s.colorHex }}
                        />
                        <span>{s.name}</span>
                      </div>
                      <span className="font-mono-num text-[11px] text-slate-400">
                        {s.finishTime !== null ? `${s.finishTime.toFixed(1)}s` : 'Racing'}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.startSpaceRace()}
                    className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-emerald-400/50 bg-emerald-500/25 px-4 py-2.5 text-sm font-semibold text-emerald-100 hover:bg-emerald-500/35 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Race Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.exitSpaceGame()}
                    className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-medium text-slate-100 hover:bg-white/20 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Keep Flying</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Planet Surface Star Tour Counter (Bottom-Right Corner!) */}
          {hud.mode === 'surface' && hud.surfaceGameMode === 'stars' && (
            <div className="pointer-events-none absolute bottom-4 right-4 z-20 flex flex-col gap-1.5 rounded-xl border border-amber-400/45 bg-[rgba(14,12,24,0.9)] px-4 py-2.5 shadow-xl min-w-[168px]">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  <Star className="w-5 h-5 text-amber-300 fill-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.7)]" />
                  <span className="font-mono-num text-[11px] font-semibold tracking-wider text-amber-200 uppercase">
                    Stars
                  </span>
                </div>
                <span className="font-display text-xl font-bold text-white leading-none">
                  {hud.starTourCollected}
                  <span className="text-slate-400 text-sm font-normal"> / {hud.starTourTotal}</span>
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800 border border-white/10">
                <div
                  className="h-full bg-amber-400 transition-all duration-300"
                  style={{ width: `${Math.min(100, (hud.starTourCollected / Math.max(1, hud.starTourTotal)) * 100)}%` }}
                />
              </div>
              {hud.guideActive && !hud.starTourDone && (
                <div className="flex items-center justify-between gap-2 font-mono-num text-[11px] text-emerald-300">
                  <span>{hud.guideLabel}</span>
                  <span className="text-slate-300">{hud.guideDistance}m</span>
                </div>
              )}
            </div>
          )}

          {/* Star Tour Complete Celebration Card */}
          {hud.mode === 'surface' && hud.surfaceGameMode === 'stars' && hud.starTourDone && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-[rgba(4,6,14,0.48)] px-4">
              <div className="w-full max-w-sm rounded-2xl border border-amber-400/50 bg-[rgba(12,16,28,0.95)] p-6 text-center shadow-2xl space-y-5">
                <div className="flex justify-center">
                  <Star className="w-12 h-12 text-amber-300 fill-amber-300 drop-shadow-[0_0_20px_rgba(251,191,36,0.65)]" />
                </div>
                <div className="space-y-1">
                  <p className="font-mono-num text-xs tracking-[0.22em] text-amber-300">
                    {hud.starTourCollected} / {hud.starTourTotal} STARS COLLECTED
                  </p>
                  <h2 className="font-display text-3xl font-bold text-white">
                    Tour Complete!
                  </h2>
                </div>
                <div className="flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.startSurfaceStarTour()}
                    className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-amber-400/50 bg-amber-500/25 px-4 py-2.5 text-sm font-semibold text-amber-100 hover:bg-amber-500/35 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Play Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.exitSurfaceGame()}
                    className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-medium text-slate-100 hover:bg-white/20 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Keep Exploring</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Planet Surface Race 3-2-1 Countdown */}
          {hud.mode === 'surface' && hud.surfaceGameMode === 'race' && hud.raceCountdown !== null && (
            <div className="pointer-events-none absolute inset-x-0 top-24 flex justify-center z-20">
              <div className="font-display text-8xl font-bold text-emerald-300 drop-shadow-[0_4px_28px_rgba(52,211,153,0.6)]">
                {hud.raceCountdown}
              </div>
            </div>
          )}

          {/* Planet Surface Race Position Indicator (Bottom-Right Corner!) */}
          {hud.mode === 'surface' && hud.surfaceGameMode === 'race' && (
            <div className="pointer-events-none absolute bottom-4 right-4 z-20 flex flex-col gap-1.5 rounded-xl border border-emerald-400/45 bg-[rgba(10,16,24,0.9)] px-4 py-2.5 shadow-xl min-w-[168px]">
              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-1">
                  <span
                    className={`font-display text-3xl font-bold leading-none ${
                      hud.racePosition === 1
                        ? 'text-amber-300'
                        : hud.racePosition === 2
                        ? 'text-slate-100'
                        : hud.racePosition === 3
                        ? 'text-orange-300'
                        : 'text-sky-300'
                    }`}
                  >
                    {formatOrdinal(hud.racePosition)}
                  </span>
                  <span className="font-mono-num text-xs text-slate-400">
                    of {hud.raceTotalCars}
                  </span>
                </div>
                <span className="font-mono-num text-xs text-emerald-300 font-semibold">
                  {hud.raceDistanceLeft}m
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800 border border-white/10">
                <div
                  className="h-full bg-emerald-400 transition-all duration-150"
                  style={{ width: `${Math.min(100, Math.round(hud.raceProgress * 100))}%` }}
                />
              </div>
              {hud.guideActive && !hud.raceFinished && (
                <div className="flex items-center justify-between gap-2 font-mono-num text-[11px] text-emerald-300">
                  <span>{hud.guideLabel}</span>
                  <span className="text-slate-300">{hud.guideDistance}m</span>
                </div>
              )}
            </div>
          )}

          {/* Planet Surface Race Winner Screen */}
          {hud.mode === 'surface' && hud.surfaceGameMode === 'race' && hud.raceFinished && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-[rgba(4,6,14,0.55)] px-4">
              <div className="w-full max-w-sm rounded-2xl border border-emerald-400/45 bg-[rgba(10,14,26,0.96)] p-6 text-center shadow-2xl space-y-4">
                <div className="flex justify-center">
                  <Trophy
                    className="w-12 h-12 drop-shadow-[0_0_20px_rgba(251,191,36,0.65)]"
                    style={{ color: hud.raceWinnerColor }}
                  />
                </div>
                <div className="space-y-1">
                  <p className="font-mono-num text-xs tracking-[0.22em] text-emerald-300">
                    FINISH LINE · {formatOrdinal(hud.racePosition).toUpperCase()} PLACE
                  </p>
                  <h2 className="font-display text-3xl font-bold text-white">
                    {hud.raceWinnerName === 'You' ? 'You Won!' : `${hud.raceWinnerName} Wins!`}
                  </h2>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/5 p-2.5 space-y-1 text-left">
                  {hud.raceStandings.map((s) => (
                    <div
                      key={s.name}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs ${
                        s.isPlayer ? 'bg-sky-500/20 border border-sky-400/35 text-white font-semibold' : 'text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num w-8 text-slate-400">{formatOrdinal(s.place)}</span>
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: s.colorHex }}
                        />
                        <span>{s.name}</span>
                      </div>
                      <span className="font-mono-num text-[11px] text-slate-400">
                        {s.finishTime !== null ? `${s.finishTime.toFixed(1)}s` : 'Racing'}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.startSurfaceRace()}
                    className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-emerald-400/50 bg-emerald-500/25 px-4 py-2.5 text-sm font-semibold text-emerald-100 hover:bg-emerald-500/35 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Race Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.exitSurfaceGame()}
                    className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-medium text-slate-100 hover:bg-white/20 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Keep Exploring</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Friendly Game Restart (kept non-destructive; shown only if gameModeOver is ever true) */}
          {hud.mode === 'space' && hud.gameModeActive && hud.gameModeOver && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-[rgba(4,6,14,0.52)] px-4">
              <div className="w-full max-w-sm rounded-2xl border border-sky-400/35 bg-[rgba(10,14,26,0.95)] p-6 text-center shadow-2xl space-y-5">
                <h2 className="font-display text-3xl font-bold text-white">
                  Great Flying!
                </h2>
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/10 bg-white/5 p-3 font-mono-num">
                  <div>
                    <div className="text-[11px] text-slate-400">Score</div>
                    <div className="text-xl font-bold text-amber-300">{hud.gameModeScore}</div>
                  </div>
                  <div className="border-l border-white/10">
                    <div className="text-[11px] text-slate-400">Best Score</div>
                    <div className="text-xl font-bold text-white">{hud.gameModeBestScore}</div>
                  </div>
                </div>
                <div className="flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.restartGameMode()}
                    className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-amber-400/50 bg-amber-500/25 px-4 py-2.5 text-sm font-semibold text-amber-100 hover:bg-amber-500/35 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Play Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.toggleGameMode()}
                    className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-medium text-slate-100 hover:bg-white/20 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Exit to Space</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Orbit Speed Controls (visible in both Orbit View and regular Space Flight!) */}
          {hud.mode === 'space' && !hud.tourActive && hud.spaceGameMode === 'none' && (
            <div className="absolute bottom-14 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1 rounded-lg border border-white/15 bg-[rgba(6,11,22,0.88)] p-1 shadow-lg">
              <span className="flex items-center gap-1.5 px-2.5 text-[11px] font-medium text-slate-300 whitespace-nowrap">
                <FastForward className="w-3.5 h-3.5 text-sky-400" />
                <span>Orbit Speed</span>
              </span>
              {[
                { label: 'Pause', value: 0 },
                { label: '1×', value: 1 },
                { label: '50×', value: 50 },
                { label: '200×', value: 200 },
                { label: '500×', value: 500 },
                { label: '1200×', value: 1200 },
              ].map((opt) => {
                const active = hud.orbitSpeedMultiplier === opt.value;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => engineRef.current?.setOrbitSpeed(opt.value)}
                    className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-mono-num font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-sky-500/30 border border-sky-400/50 text-sky-100'
                        : 'border border-transparent text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {opt.value === 0 && <Pause className="w-3 h-3" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Interactive Take-Off Dual Buttons (when boarded inside rocket on surface) */}
          {hud.mode === 'surface' && hud.inShip && (
            <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-10 flex items-center gap-3">
              <button
                type="button"
                onClick={() => engineRef.current?.triggerPrimaryAction()}
                className="flex items-center gap-2.5 rounded-lg border border-amber-400/60 bg-[rgba(64,34,8,0.92)] px-5 py-2.5 text-sm font-semibold text-amber-100 hover:bg-[rgba(92,48,10,0.96)] shadow-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <span className="font-mono-num rounded bg-amber-500/25 border border-amber-400/50 px-2 py-0.5 text-xs font-semibold text-amber-200">
                  SPACE
                </span>
                <Rocket className="w-4 h-4 text-amber-300" />
                <span>Launch</span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.exitShip()}
                className="flex items-center gap-2.5 rounded-lg border border-white/20 bg-[rgba(10,16,30,0.9)] px-5 py-2.5 text-sm font-medium text-slate-100 hover:bg-[rgba(22,32,54,0.95)] shadow-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <span className="font-mono-num rounded bg-white/10 border border-white/20 px-2 py-0.5 text-xs font-semibold text-slate-200">
                  ESC
                </span>
                <LogOut className="w-4 h-4 text-slate-300" />
                <span>Exit Ship</span>
              </button>
            </div>
          )}

          {/* Contextual Action Prompt (e.g., "Press SPACE to land on Mars" or "Board Rocket") */}
          {hud.nearPrompt && hud.nearPromptKey && !(hud.mode === 'surface' && hud.inShip) && (hud.mode === 'space' || hud.mode === 'surface') && (
            <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-10">
              <button
                type="button"
                onClick={() =>
                  hud.nearPromptKey === 'E'
                    ? engineRef.current?.triggerVehicleToggle()
                    : engineRef.current?.triggerPrimaryAction()
                }
                className="flex items-center gap-2.5 rounded-lg border border-sky-400/45 bg-[rgba(6,14,28,0.88)] px-5 py-2.5 text-sm font-medium text-white hover:bg-[rgba(12,26,48,0.95)] transition-colors cursor-pointer whitespace-nowrap"
              >
                <span className="font-mono-num rounded bg-sky-500/25 border border-sky-400/40 px-2 py-0.5 text-xs font-semibold text-sky-200">
                  {hud.nearPromptKey}
                </span>
                <span>{hud.nearPrompt}</span>
              </button>
            </div>
          )}

          {/* Rocket Power Bar (Bottom-Left Corner when flying in space!) */}
          {hud.mode === 'space' && !hud.solarOverview && !hud.tourActive && hud.spaceGameMode !== 'asteroids' && (
            <div className="pointer-events-none absolute bottom-4 left-4 z-20 flex flex-col gap-2 rounded-xl border border-white/15 bg-[rgba(8,14,26,0.9)] px-3.5 py-2.5 shadow-xl min-w-[204px]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Rocket className="w-3.5 h-3.5 text-sky-400" />
                  <span className="font-mono-num text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                    Power
                  </span>
                </div>
                <span
                  className={`font-mono-num text-xs font-bold ${
                    hud.speed <= 0.5
                      ? 'text-slate-400'
                      : hud.throttle > 0.72
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                  }`}
                >
                  {hud.speed <= 0.5
                    ? 'STOPPED'
                    : hud.throttle > 0.72
                    ? 'FULL SPEED'
                    : 'MID SPEED'}
                </span>
              </div>

              <div className="relative h-3.5 w-full overflow-hidden rounded-full bg-slate-800 border border-white/10">
                <div
                  className={`h-full transition-all duration-100 ${
                    hud.throttle > 0.72
                      ? 'bg-gradient-to-r from-emerald-400 via-amber-400 to-orange-400'
                      : 'bg-gradient-to-r from-sky-400 to-emerald-400'
                  }`}
                  style={{ width: `${Math.min(100, Math.round(hud.throttle * 100))}%` }}
                />
                {/* Mid-speed notch (Space alone = 55%) */}
                <div
                  className="absolute top-0 bottom-0 w-px bg-white/45"
                  style={{ left: '55%' }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-[10px] font-mono-num text-slate-400">
                <span className={hud.speed > 0.5 && hud.throttle <= 0.72 ? 'text-emerald-300 font-semibold' : ''}>
                  Space · Mid
                </span>
                <span className={hud.throttle > 0.72 ? 'text-amber-300 font-semibold' : ''}>
                  + Shift · Full
                </span>
              </div>
            </div>
          )}

          {/* Bottom-Left Sister Character Switcher (when landed!) */}
          {hud.mode === 'surface' && !hud.inShip && (
            <div className="absolute bottom-4 left-4 z-20 flex items-center gap-3 rounded-2xl border border-white/12 bg-[rgba(6,11,22,0.82)] px-3 py-2.5 shadow-xl">
              {CHARACTER_LIST.map((char) => {
                const isActive = hud.activeCharacter === char.id;
                const locked = hud.surfaceGameMode !== 'none';
                return (
                  <button
                    key={char.id}
                    type="button"
                    disabled={locked}
                    onClick={() => engineRef.current?.switchCharacter(char.id)}
                    aria-label={`Play as ${char.name}, age ${char.age}`}
                    aria-pressed={isActive}
                    className={`group flex flex-col items-center gap-1 transition-all duration-200 ${
                      locked ? 'cursor-default' : 'cursor-pointer'
                    } ${isActive ? 'opacity-100' : locked ? 'opacity-50' : 'opacity-80 hover:opacity-100'}`}
                  >
                    <div
                      className={`relative h-14 w-14 overflow-hidden rounded-full bg-white transition-all duration-200 ${
                        isActive
                          ? 'ring-[3px] ring-amber-400 border-2 border-amber-200 shadow-[0_0_18px_rgba(251,191,36,0.72)] scale-105'
                          : 'border-2 border-white/25 group-hover:border-amber-300/70'
                      }`}
                    >
                      <img
                        src={char.avatarUrl}
                        alt={char.name}
                        className="h-full w-full object-cover object-top select-none"
                        draggable={false}
                      />
                    </div>
                    <div className="flex items-center gap-1 leading-none">
                      <span
                        className={`font-display text-xs font-semibold ${
                          isActive ? 'text-amber-300' : 'text-slate-200'
                        }`}
                      >
                        {char.name}
                      </span>
                      <span className="font-mono-num text-[10px] text-slate-400">
                        {char.age}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Guided Tour Documentary Caption (bottom-center above control hint) */}
          {hud.mode === 'space' && hud.tourActive && (
            <div className="pointer-events-none absolute bottom-16 left-1/2 -translate-x-1/2 z-20 max-w-[78vw]">
              <div className="flex flex-col items-center gap-0.5 rounded-2xl border border-sky-400/35 bg-[rgba(6,11,22,0.86)] px-6 py-2.5 text-center shadow-2xl">
                <div className="flex items-center gap-2.5">
                  <span className="font-display text-lg font-bold tracking-wide text-white leading-tight">
                    {hud.tourStopName}
                  </span>
                  {hud.tourStopIndex > 0 && (
                    <span className="font-mono-num text-[11px] font-medium text-sky-300/90">
                      {hud.tourStopIndex}/{hud.tourStopTotal}
                    </span>
                  )}
                </div>
                <span className="text-xs text-slate-300">
                  {hud.tourStopSubtitle}
                </span>
              </div>
            </div>
          )}

          {/* Always-visible minimal bottom controls hint */}
          <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-10 max-w-[94vw]">
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 rounded-lg border border-white/10 bg-[rgba(6,11,22,0.72)] px-4 py-1.5 text-[11px] text-slate-300 whitespace-nowrap">
              {hud.mode === 'landing' ? (
                <>
                  <span><strong className="text-amber-300 font-mono-num">Arrows</strong> Tilt Spacecraft</span>
                  <span className="text-slate-600">·</span>
                  <span className="text-slate-300">Automatic Descent</span>
                </>
              ) : hud.mode === 'space' ? (
                hud.tourActive ? (
                  <>
                    <span className="text-sky-300 font-medium">Guided Solar System Tour</span>
                    <span className="text-slate-600">·</span>
                    <span>Press <strong className="text-white font-mono-num">Space</strong> or <strong className="text-white font-mono-num">Arrows</strong> to Fly</span>
                    <span className="text-slate-600">·</span>
                    <button
                      type="button"
                      onClick={() => engineRef.current?.skipGuidedTour()}
                      className="pointer-events-auto rounded border border-sky-400/45 bg-sky-500/20 px-2.5 py-0.5 text-[11px] font-medium text-sky-100 hover:bg-sky-500/35 transition-colors cursor-pointer"
                    >
                      Skip Tour
                    </button>
                  </>
                ) : hud.spaceGameMode === 'asteroids' ? (
                  <>
                    <span><strong className="text-white font-mono-num">Arrows / WASD</strong> Dodge</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">Space</strong> Fast</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">Shift</strong> Full Speed</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">Esc</strong> Exit Game</span>
                  </>
                ) : hud.spaceGameMode === 'hoops' ? (
                  <>
                    <span><strong className="text-white font-mono-num">Arrows</strong> Steer</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">Space</strong> Fly</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">Space + Shift</strong> Full Speed</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">Esc</strong> Exit Tour</span>
                  </>
                ) : hud.spaceGameMode === 'race' ? (
                  <>
                    <span><strong className="text-white font-mono-num">Arrows</strong> Steer</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">Space</strong> Fly</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">Space + Shift</strong> Full Speed</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">Esc</strong> Exit Race</span>
                  </>
                ) : hud.solarOverview ? (
                  <>
                    <span><strong className="text-white font-mono-num">Drag</strong> Orbit System</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">Scroll</strong> Zoom</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">O / Esc</strong> Back to Ship</span>
                  </>
                ) : (
                  <>
                    <span><strong className="text-white font-mono-num">Arrows</strong> Steer</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">Space</strong> Fly</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">Shift</strong> Full Speed</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">C</strong> {hud.freeLook ? 'Lock Cam' : 'Free Look'}</span>
                    <span className="text-slate-600">·</span>
                    <span><strong className="text-white font-mono-num">O</strong> Orbit</span>
                    <span className="text-slate-600">·</span>
                    <span>Fly into Planet to Land</span>
                  </>
                )
              ) : hud.inShip ? (
                <>
                  <span><strong className="text-white font-mono-num">Space</strong> Launch</span>
                  <span className="text-slate-600">·</span>
                  <span><strong className="text-white font-mono-num">Esc</strong> Exit Ship</span>
                  <span className="text-slate-600">·</span>
                  <span><strong className="text-white font-mono-num">C</strong> {hud.freeLook ? 'Lock Cam' : 'Free Look'}</span>
                </>
              ) : hud.surfaceGameMode === 'stars' ? (
                <>
                  <span><strong className="text-white font-mono-num">Arrows / WASD</strong> Follow the Stars</span>
                  <span className="text-slate-600">·</span>
                  <span><strong className="text-white font-mono-num">Shift</strong> Fast</span>
                  <span className="text-slate-600">·</span>
                  <span><strong className="text-white font-mono-num">Esc</strong> Exit Tour</span>
                </>
              ) : hud.surfaceGameMode === 'race' ? (
                <>
                  <span><strong className="text-white font-mono-num">Arrows / WASD</strong> Drive</span>
                  <span className="text-slate-600">·</span>
                  <span><strong className="text-white font-mono-num">Shift</strong> Fast</span>
                  <span className="text-slate-600">·</span>
                  <span><strong className="text-white font-mono-num">Esc</strong> Exit Race</span>
                </>
              ) : (
                <>
                  <span><strong className="text-white font-mono-num">Arrows</strong> {hud.inVehicle ? 'Drive' : 'Walk'}</span>
                  <span className="text-slate-600">·</span>
                  <span><strong className="text-white font-mono-num">Shift</strong> {hud.inVehicle ? 'Fast' : 'Run'}</span>
                  <span className="text-slate-600">·</span>
                  <span><strong className="text-white font-mono-num">C</strong> {hud.freeLook ? 'Lock Cam' : 'Free Look'}</span>
                  <span className="text-slate-600">·</span>
                  <span><strong className="text-white font-mono-num">Space</strong> {hud.nearPromptKey === 'SPACE' ? 'Board Rocket' : 'Jump'}</span>
                  <span className="text-slate-600">·</span>
                  <span><strong className="text-white font-mono-num">E</strong> {hud.inVehicle ? 'Exit Vehicle' : 'Enter Vehicle'}</span>
                </>
              )}
            </div>
          </div>

          {/* Bottom-Right In-Game Journey Tracker (session-only planet checklist) */}
          {hud.mode !== 'landing' &&
            !hud.tourActive &&
            hud.spaceGameMode === 'none' &&
            hud.surfaceGameMode === 'none' && (
              <div className="absolute bottom-4 right-4 z-20 flex flex-col items-end gap-2">
                {/* Smoothly expanding upward panel */}
                <div
                  aria-hidden={!journeyOpen}
                  className={`w-60 origin-bottom-right overflow-hidden rounded-xl border border-white/15 bg-[rgba(6,11,22,0.94)] shadow-2xl transition-all duration-200 ease-out ${
                    journeyOpen
                      ? 'max-h-[340px] opacity-100 translate-y-0 scale-100 pointer-events-auto'
                      : 'max-h-0 opacity-0 translate-y-2 scale-95 pointer-events-none border-transparent'
                  }`}
                >
                  <div className="p-3">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                      <span className="font-display text-xs font-semibold tracking-wide text-slate-100">
                        Journey Tracker
                      </span>
                      <span
                        className={`font-mono-num text-[11px] font-semibold ${
                          hud.planetsVisited >= hud.planetsTotal
                            ? 'text-emerald-300'
                            : 'text-slate-300'
                        }`}
                      >
                        {hud.planetsVisited} / {hud.planetsTotal}
                      </span>
                    </div>

                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800 border border-white/10">
                      <div
                        className="h-full bg-emerald-400 transition-all duration-300"
                        style={{
                          width: `${Math.min(
                            100,
                            (hud.planetsVisited / Math.max(1, hud.planetsTotal)) * 100
                          )}%`,
                        }}
                      />
                    </div>

                    <ul className="hud-scroll mt-2.5 max-h-56 overflow-y-auto space-y-1 pr-1">
                      {hud.planetList.map((p) => (
                        <li
                          key={p.id}
                          className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                            p.visited
                              ? 'bg-emerald-500/12 border border-emerald-400/25'
                              : 'bg-white/[0.02] border border-transparent'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 transition-opacity ${
                                p.visited ? 'opacity-100' : 'opacity-45'
                              }`}
                              style={{ backgroundColor: p.accentHex }}
                            />
                            <span
                              className={`truncate transition-colors ${
                                p.visited
                                  ? 'text-emerald-100 font-medium'
                                  : 'text-slate-400'
                              }`}
                            >
                              {p.name}
                            </span>
                          </div>

                          <span
                            aria-label={p.visited ? `${p.name} visited` : `${p.name} not visited`}
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors ${
                              p.visited
                                ? 'bg-emerald-500 text-slate-950'
                                : 'border border-slate-600/80 bg-transparent'
                            }`}
                          >
                            {p.visited && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Compact unobtrusive bottom-right toggle button */}
                <button
                  type="button"
                  onClick={() => setJourneyOpen((prev) => !prev)}
                  aria-expanded={journeyOpen}
                  aria-label="Toggle Journey Tracker"
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium shadow-xl transition-colors cursor-pointer ${
                    journeyOpen
                      ? 'border-emerald-400/45 bg-[rgba(10,24,28,0.94)] text-emerald-100'
                      : 'border-white/15 bg-[rgba(8,14,26,0.88)] text-slate-100 hover:bg-[rgba(14,24,44,0.95)]'
                  }`}
                >
                  <MapIcon
                    className={`w-3.5 h-3.5 ${
                      hud.planetsVisited >= hud.planetsTotal
                        ? 'text-emerald-400'
                        : 'text-sky-400'
                    }`}
                  />
                  <span className="font-display">Journey</span>
                  <span
                    className={`font-mono-num text-[11px] ${
                      hud.planetsVisited > 0 ? 'text-emerald-300' : 'text-slate-400'
                    }`}
                  >
                    {hud.planetsVisited}/{hud.planetsTotal}
                  </span>
                  <ChevronUp
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
                      journeyOpen ? 'rotate-180' : 'rotate-0'
                    }`}
                  />
                </button>
              </div>
            )}
        </>
      )}
    </div>
  );
}
