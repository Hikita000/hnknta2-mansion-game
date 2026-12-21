// tslint:disable
/* eslint-disable */
import {
  Activity,
  Gamepad,
  Home,
  Info,
  Play,
  RotateCw,
  Settings,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AUTO_FIRE_DELAYS,
  getConfig,
  getEffectiveWeapon,
  UPGRADE_COSTS,
  WEAPONS,
} from './constants';
import {Game} from './Game';
import {createInitialInputSnapshot, type InputSnapshot} from './input';
import {
  createTouchState,
  TouchControls,
  useTouchMode,
  useTouchReset,
} from './TouchControls';
import type {
  AdminFlags,
  HudTelemetry,
  SceneCommand,
  UpgradeState,
  WeaponId,
} from './types';
import BackgroundMusic from './utils/BackgroundMusic';
import {
  gameAudio,
  GameState,
  MenuOverlay,
  useAutoFocus,
} from './utils/helper';
import {
  usePlayground,
  usePlaygroundGameLifecycle,
  usePlaygroundResume,
} from './utils/usePlayground';

const TOTAL_LEVELS = getConfig('totalLevels');
const MAX_UPGRADE = getConfig('maxUpgradeLevel');

const INITIAL_HUD: HudTelemetry = {
  playerHp: getConfig('playerBaseHp'),
  playerMaxHp: getConfig('playerBaseHp'),
  bossHp: getConfig('bossBaseHp'),
  bossMaxHp: getConfig('bossBaseHp'),
  magAmmo: getConfig('startingMagAmmo'),
  magSize: getConfig('startingMagAmmo'),
  reserveAmmo: getConfig('startingReserveAmmo'),
  maxReserveAmmo: getConfig('maxReserveAmmo'),
  reloading: false,
  reloadProgress: 0,
  bossDistance: 20,
  bossBearingDeg: 0,
  bossVisible: false,
  autoAimLocked: false,
  autoFireCharge: 0,
  hitMarker: 'none',
  hitDamage: 0,
  damageFlash: 0,
  pickupMessage: '',
  roomName: 'Спальня',
  wakingUp: true,
  launchCountdown: '',
};

/** Maps relative bearing degrees (-180..180) to a crisp directional arrow. */
function bearingToArrow(deg: number): string {
  const a = ((deg % 360) + 360) % 360;
  if (a < 22.5 || a >= 337.5) return '↑';
  if (a < 67.5) return '↗';
  if (a < 112.5) return '→';
  if (a < 157.5) return '↘';
  if (a < 202.5) return '↓';
  if (a < 247.5) return '↙';
  if (a < 292.5) return '←';
  return '↖';
}

export default function App() {
  // --- PLAYGROUND SDK INTEGRATION ---
  const {sdk, isReady} = usePlayground();
  const sharedInputRef = useRef<InputSnapshot>(createInitialInputSnapshot());
  const touchRef = useRef(createTouchState());
  const showTouchControls = useTouchMode(touchRef);

  // Do not remove: Playground save/resume
  const {initialLevel, initialScore, persistenceEnabled, autoStartPending} =
    usePlaygroundResume({
      isReady,
      onAutoStart: () => {
        if (gameStateRef.current.status === 'START') {
          initGame();
        }
      },
    });

  const startLevel = Math.min(Math.max(1, initialLevel), TOTAL_LEVELS);
  const startScore = initialScore;

  const levelStartScoreRef = useRef(startScore);
  const prevLevelRef = useRef(startLevel);
  const runWonRef = useRef(false);

  const [gameState, setGameState] = useState<GameState>({
    status: 'START',
    score: startScore,
    level: startLevel,
  });
  const gameStateRef = useRef(gameState);
  gameStateRef.current = gameState;

  const [gameKey, setGameKey] = useState(0);

  // Overlay & Audio UI states (separate from gameState.status so Canvas stays rendered!)
  const [isGameMenuOpen, setIsGameMenuOpen] = useState(false);
  const [isHowToPlayOpen, setIsHowToPlayOpen] = useState(false);
  const [isShopOpen, setIsShopOpen] = useState(false);
  const [shopTab, setShopTab] = useState<'weapons' | 'upgrades' | 'admin'>(
    'weapons',
  );
  const [sfxMuted, setSfxMuted] = useState(false);
  const [isMusicMuted, setIsMusicMuted] = useState(false);
  const [assistOn, setAssistOn] = useState(false);
  const [showDesktopHint, setShowDesktopHint] = useState(true);

  // Progression: Coins, Weapons, Character Upgrades (max 5 levels), Admin Panel (5612)
  const [coins, setCoins] = useState<number>(60);
  const [ownedWeapons, setOwnedWeapons] = useState<WeaponId[]>(['pistol']);
  const [equippedWeapon, setEquippedWeapon] = useState<WeaponId>('pistol');
  const [upgrades, setUpgrades] = useState<UpgradeState>({
    hpLevel: 0,
    autoAimLevel: 0,
    autoFireLevel: 0,
  });
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [adminPinInput, setAdminPinInput] = useState('');
  const [adminPinError, setAdminPinError] = useState('');
  const [adminFlags, setAdminFlags] = useState<AdminFlags>({
    godMode: false,
    infiniteAmmo: false,
  });
  const [lastClearBonus, setLastClearBonus] = useState<{
    coins: number;
    score: number;
  }>({coins: 0, score: 0});

  const [hud, setHud] = useState<HudTelemetry>(INITIAL_HUD);
  const [sceneCommand, setSceneCommand] = useState<SceneCommand | null>(null);
  const cmdSeqRef = useRef(1);

  const sendSceneCommand = useCallback(
    (cmd: Omit<SceneCommand, 'id'>) => {
      const nextId = ++cmdSeqRef.current;
      setSceneCommand({...cmd, id: nextId});
    },
    [],
  );

  // Reset touch state on status/menu/pad changes (placed AFTER useState declarations)
  const anyOverlayOpen = isGameMenuOpen || isHowToPlayOpen || isShopOpen;
  useTouchReset(touchRef, gameState.status, showTouchControls, anyOverlayOpen);

  // Google Fonts for thematic Gothic + Cyrillic Rubik typography
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (document.getElementById('mansion-siege-fonts')) return;
    const link = document.createElement('link');
    link.id = 'mansion-siege-fonts';
    link.rel = 'stylesheet';
    link.href =
      'https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=Rubik:wght@400;600;700;900&display=swap';
    document.head.appendChild(link);
  }, []);

  useEffect(() => {
    gameAudio.setVolume(getConfig('defaultSfxVolume'));
  }, []);

  // Sync levelStartScoreRef when level advances
  useEffect(() => {
    if (gameState.level !== prevLevelRef.current) {
      prevLevelRef.current = gameState.level;
      levelStartScoreRef.current = gameStateRef.current.score;
    }
  }, [gameState.level]);

  useEffect(() => {
    if (gameState.status === 'VICTORY') {
      runWonRef.current = true;
      gameAudio.playVictoryFanfare();
    } else if (gameState.status === 'GAME_OVER') {
      gameAudio.playDefeatMotif();
    }
  }, [gameState.status]);

  // Back-key handshake
  useEffect(() => {
    const canHandleBackKey = ['PLAYING', 'PAUSED'].includes(gameState.status);
    (window as unknown as Record<string, unknown>).canHandleBackKey =
      canHandleBackKey;
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(
        {
          type: 'PLAYGROUND_CAN_HANDLE_BACK_KEY',
          value: canHandleBackKey,
        },
        '*',
      );
    }
  }, [gameState.status]);

  // Auto-hide desktop control hint after 6 seconds of playing
  useEffect(() => {
    if (gameState.status !== 'PLAYING') return;
    setShowDesktopHint(true);
    const id = window.setTimeout(() => setShowDesktopHint(false), 6000);
    return () => window.clearTimeout(id);
  }, [gameState.status, gameKey]);

  // Escape key & B key (Shop) shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === 'INPUT') return;

      if (e.key === 'Escape' || e.code === 'Escape') {
        if (isHowToPlayOpen) {
          setIsHowToPlayOpen(false);
          return;
        }
        if (isShopOpen) {
          setIsShopOpen(false);
          return;
        }
        if (gameStateRef.current.status === 'PLAYING') {
          setIsGameMenuOpen((prev) => !prev);
        }
      } else if (
        (e.code === 'KeyB' || e.key === 'b' || e.key === 'B' || e.key === 'и' || e.key === 'И') &&
        gameStateRef.current.status === 'PLAYING' &&
        !isGameMenuOpen &&
        !isHowToPlayOpen
      ) {
        setIsShopOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isHowToPlayOpen, isShopOpen, isGameMenuOpen]);

  // --- Game Init / Run Control ---
  const startRun = useCallback(
    (level: number, score: number, fullResetProgress = false) => {
      const clampedLevel = Math.min(Math.max(1, level), TOTAL_LEVELS);
      levelStartScoreRef.current = score;
      prevLevelRef.current = clampedLevel;
      runWonRef.current = false;
      Object.assign(sharedInputRef.current, createInitialInputSnapshot());
      setIsGameMenuOpen(false);
      setIsHowToPlayOpen(false);
      setIsShopOpen(false);
      if (fullResetProgress) {
        setCoins(60);
        setOwnedWeapons(['pistol']);
        setEquippedWeapon('pistol');
        setUpgrades({hpLevel: 0, autoAimLevel: 0, autoFireLevel: 0});
      }
      setHud((prev) => ({
        ...INITIAL_HUD,
        playerMaxHp:
          getConfig('playerBaseHp') +
          (fullResetProgress ? 0 : upgrades.hpLevel) *
            getConfig('hpPerUpgrade'),
        playerHp:
          getConfig('playerBaseHp') +
          (fullResetProgress ? 0 : upgrades.hpLevel) *
            getConfig('hpPerUpgrade'),
        bossMaxHp:
          getConfig('bossBaseHp') +
          (clampedLevel - 1) * getConfig('bossHpPerLevel'),
        bossHp:
          getConfig('bossBaseHp') +
          (clampedLevel - 1) * getConfig('bossHpPerLevel'),
        magAmmo: getEffectiveWeapon(
          fullResetProgress ? 'pistol' : equippedWeapon,
        ).magSize,
        magSize: getEffectiveWeapon(
          fullResetProgress ? 'pistol' : equippedWeapon,
        ).magSize,
        reserveAmmo: getConfig('startingReserveAmmo'),
        roomName: prev.roomName || 'Спальня',
      }));
      setGameState((prev) => ({
        ...prev,
        status: 'PLAYING',
        level: clampedLevel,
        score,
      }));
      setGameKey((prev) => prev + 1);
      if (sdk) {
        sdk.startGame();
      }
    },
    [sdk, upgrades.hpLevel, equippedWeapon],
  );

  // START and TRY AGAIN
  const initGame = useCallback(() => {
    if (persistenceEnabled && !runWonRef.current) {
      startRun(gameStateRef.current.level, levelStartScoreRef.current, false);
    } else {
      startRun(1, 0, true);
    }
  }, [startRun, persistenceEnabled]);

  // PLAY AGAIN after VICTORY
  const resetGame = useCallback(() => {
    startRun(1, 0, true);
  }, [startRun]);

  // Advance to next level (1..9 -> 2..10)
  const startNextLevel = useCallback(() => {
    const nextLvl = Math.min(TOTAL_LEVELS, (gameStateRef.current.level ?? 1) + 1);
    startRun(nextLvl, gameStateRef.current.score, false);
  }, [startRun]);

  // --- PLAYGROUND SDK SCORE & LIFECYCLE REPORTING ---
  usePlaygroundGameLifecycle(gameState, sdk);

  // Auto-start when ?autoplay is in URL
  const hasAutoplayed = useRef(false);
  useEffect(() => {
    if (
      !hasAutoplayed.current &&
      new URLSearchParams(window.location.search).has('autoplay')
    ) {
      hasAutoplayed.current = true;
      initGame();
    }
  }, [initGame]);

  // Callbacks from 3D Game loop
  const handleRewardCoins = useCallback((coinDelta: number, scoreDelta: number) => {
    setCoins((c) => c + coinDelta);
    setGameState((prev) => ({...prev, score: prev.score + scoreDelta}));
  }, []);

  const handleLevelCleared = useCallback(
    (clearedLevel: number, bonusCoins: number, bonusScore: number) => {
      setCoins((c) => c + bonusCoins);
      setLastClearBonus({coins: bonusCoins, score: bonusScore});
      setGameState((prev) => ({
        ...prev,
        score: prev.score + bonusScore,
        // End final level (10) directly with 'VICTORY', never 'LEVEL_COMPLETE'
        status: clearedLevel >= TOTAL_LEVELS ? 'VICTORY' : 'LEVEL_COMPLETE',
      }));
    },
    [],
  );

  const handlePlayerDefeated = useCallback(() => {
    setIsShopOpen(false);
    setIsGameMenuOpen(false);
    setGameState((prev) => ({...prev, status: 'GAME_OVER'}));
  }, []);

  // --- Shop & Upgrade Handlers ---
  const handleBuyOrEquipWeapon = (weaponId: WeaponId) => {
    const def = getEffectiveWeapon(weaponId);
    if (ownedWeapons.includes(weaponId)) {
      setEquippedWeapon(weaponId);
      sendSceneCommand({type: 'SWITCH_WEAPON', weaponId});
      gameAudio.playCrispClick();
      return;
    }
    if (coins < def.cost) {
      gameAudio.playErrorBuzz();
      return;
    }
    setCoins((c) => c - def.cost);
    setOwnedWeapons((prev) => [...prev, weaponId]);
    setEquippedWeapon(weaponId);
    sendSceneCommand({type: 'SWITCH_WEAPON', weaponId});
    gameAudio.playPowerupChime();
  };

  const handleBuyUpgrade = (kind: 'hp' | 'autoAim' | 'autoFire') => {
    const curLvl =
      kind === 'hp'
        ? upgrades.hpLevel
        : kind === 'autoAim'
          ? upgrades.autoAimLevel
          : upgrades.autoFireLevel;
    if (curLvl >= MAX_UPGRADE) return;
    const cost = UPGRADE_COSTS[kind][curLvl];
    if (coins < cost) {
      gameAudio.playErrorBuzz();
      return;
    }
    setCoins((c) => c - cost);
    setUpgrades((prev) => ({
      ...prev,
      hpLevel: kind === 'hp' ? prev.hpLevel + 1 : prev.hpLevel,
      autoAimLevel: kind === 'autoAim' ? prev.autoAimLevel + 1 : prev.autoAimLevel,
      autoFireLevel:
        kind === 'autoFire' ? prev.autoFireLevel + 1 : prev.autoFireLevel,
    }));
    if (kind === 'hp') {
      sendSceneCommand({
        type: 'APPLY_HP_UPGRADE',
        hpBonus: getConfig('hpPerUpgrade'),
      });
    }
    gameAudio.playPowerupChime();
  };

  // --- Admin Panel (PIN 5612) ---
  const submitAdminPin = (pinValue?: string) => {
    const code = pinValue ?? adminPinInput;
    if (code === getConfig('adminCode')) {
      setAdminUnlocked(true);
      setAdminPinError('');
      setAdminPinInput('');
      gameAudio.playConfirmSelect();
    } else {
      setAdminPinError('Неверный код! Попробуйте ещё раз.');
      setAdminPinInput('');
      gameAudio.playErrorBuzz();
    }
  };

  const appendPinDigit = (digit: string) => {
    gameAudio.playCrispClick();
    setAdminPinError('');
    const next = (adminPinInput + digit).slice(0, 4);
    setAdminPinInput(next);
    if (next.length === 4) {
      submitAdminPin(next);
    }
  };

  const startBtnRef = useAutoFocus<HTMLButtonElement>(
    gameState.status === 'START' && !autoStartPending && !isHowToPlayOpen,
  );
  const resumeBtnRef = useAutoFocus<HTMLButtonElement>(
    isGameMenuOpen && !isHowToPlayOpen,
  );
  const nextLvlBtnRef = useAutoFocus<HTMLButtonElement>(
    gameState.status === 'LEVEL_COMPLETE' && !isShopOpen,
  );
  const retryBtnRef = useAutoFocus<HTMLButtonElement>(
    gameState.status === 'GAME_OVER' || gameState.status === 'VICTORY',
  );

  const isMusicPlaying =
    ['PLAYING', 'LEVEL_COMPLETE'].includes(gameState.status) && !isGameMenuOpen;

  const bossHpPct = Math.max(
    0,
    Math.min(100, (hud.bossHp / Math.max(1, hud.bossMaxHp)) * 100),
  );
  const playerHpPct = Math.max(
    0,
    Math.min(100, (hud.playerHp / Math.max(1, hud.playerMaxHp)) * 100),
  );

  return (
    <div
      className="fixed inset-0 overflow-hidden touch-none flex flex-col bg-[#0e0b16] text-slate-100 select-none"
      style={{fontFamily: "'Rubik', system-ui, sans-serif"}}>
      <BackgroundMusic
        url={getConfig('backgroundMusicUrl')}
        isPlaying={isMusicPlaying}
        isMuted={isMusicMuted}
        volume={getConfig('defaultMusicVolume')}
      />

      {/* COMPACT TOP HUD BAR (fits 360px portrait & landscape, top-right exclusively Menu) */}
      {gameState.status === 'PLAYING' && (
        <header className="w-full max-w-full overflow-x-hidden flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1 px-2 sm:px-3 py-1.5 bg-[#120d1d]/95 border-b border-purple-900/60 z-20 shrink-0">
          {/* Left Readouts + Shop Trigger (flex-wrap min-w-0 prevents 360px clipping) */}
          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 min-w-0 flex-1">
            {/* Level */}
            <div className="px-1.5 py-0.5 rounded bg-purple-950/90 border border-purple-700/60 text-[10px] sm:text-xs font-bold text-amber-200 whitespace-nowrap">
              Ур.{gameState.level}/{TOTAL_LEVELS}
            </div>

            {/* Player HP */}
            <div
              className={`px-1.5 py-0.5 rounded border text-[10px] sm:text-xs font-bold whitespace-nowrap flex items-center gap-1 ${
                playerHpPct <= 30
                  ? 'bg-red-950/90 border-red-500 text-red-200 animate-pulse'
                  : 'bg-emerald-950/80 border-emerald-700/60 text-emerald-200'
              }`}>
              <Activity size={12} />
              <span>
                {adminFlags.godMode ? '∞' : hud.playerHp}/{hud.playerMaxHp}
              </span>
            </div>

            {/* Boss HP + Distance + Direction Arrow */}
            <div className="px-1.5 py-0.5 rounded bg-rose-950/90 border border-rose-700/70 text-[10px] sm:text-xs font-bold text-rose-200 whitespace-nowrap flex items-center gap-1">
              <span className="max-[400px]:hidden">Босс</span>
              <span>
                {hud.bossHp}/{hud.bossMaxHp}
              </span>
              <span className="text-amber-300 font-black">
                {bearingToArrow(hud.bossBearingDeg)} {hud.bossDistance}м
              </span>
            </div>

            {/* Ammo Pill (always compact; touch Reload button also shows ammo) */}
            <div className="px-1.5 py-0.5 rounded bg-slate-900/90 border border-amber-600/50 text-[10px] sm:text-xs font-bold text-amber-300 whitespace-nowrap">
              {hud.reloading
                ? 'Заряд...'
                : `${hud.magAmmo}/${adminFlags.infiniteAmmo ? '∞' : hud.reserveAmmo}`}
            </div>

            {/* Coins + Quick Shop Button */}
            <button
              type="button"
              onClick={() => {
                gameAudio.playCrispClick();
                setIsShopOpen(true);
              }}
              className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/70 text-[10px] sm:text-xs font-extrabold text-amber-200 whitespace-nowrap transition-colors">
              {coins} м · Магазин
            </button>
          </div>

          {/* Exclusively Top-Right Persistent Game Menu Button */}
          <button
            type="button"
            aria-label="Меню игры"
            onClick={() => {
              gameAudio.playCrispClick();
              setIsGameMenuOpen(true);
            }}
            className="shrink-0 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-500 text-xs font-bold text-white transition-colors">
            Меню
          </button>
        </header>
      )}

      {/* MAIN 3D VIEWPORT CONTAINER */}
      <div className="flex-1 w-full min-h-0 relative bg-[#0e0b16] overflow-hidden">
        <Game
          key={gameKey}
          gameState={gameState}
          setGameState={setGameState}
          gameStateRef={gameStateRef}
          externalInputRef={sharedInputRef}
          touchRef={touchRef}
          isPausedOverlayOpen={anyOverlayOpen}
          equippedWeapon={equippedWeapon}
          upgrades={upgrades}
          adminFlags={adminFlags}
          assistOn={assistOn}
          sceneCommand={sceneCommand}
          onHudUpdate={setHud}
          onRewardCoins={handleRewardCoins}
          onLevelCleared={handleLevelCleared}
          onPlayerDefeated={handlePlayerDefeated}
        />

        {/* PLAYING OVERLAYS (Crosshair, Hitmarker, Boss HP Thin Bar, Damage Vignette, Launch Beat) */}
        {gameState.status === 'PLAYING' && !anyOverlayOpen && (
          <>
            {/* Damage Red Vignette */}
            {hud.damageFlash > 0.02 && (
              <div
                className="absolute inset-0 pointer-events-none z-10"
                style={{
                  background: `radial-gradient(circle, transparent 48%, rgba(220, 38, 38, ${Math.min(0.65, hud.damageFlash * 0.65)}) 100%)`,
                }}
              />
            )}

            {/* Slim Boss Health Bar + Current Room Pill at Top-Center */}
            <div className="absolute top-2 left-1/2 -translate-x-1/2 z-10 pointer-events-none flex flex-col items-center gap-1 w-48 sm:w-64">
              <div className="w-full h-1.5 rounded-full bg-black/60 border border-rose-500/40 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-red-600 to-rose-400 transition-all duration-100"
                  style={{width: `${bossHpPct}%`}}
                />
              </div>
              <div className="px-2 py-0.5 rounded-full bg-black/50 text-[10px] text-slate-200 font-semibold tracking-wide">
                {hud.roomName} · Очки: {gameState.score}
              </div>
              {hud.pickupMessage && (
                <div className="px-2.5 py-0.5 rounded bg-amber-500/90 text-black text-[11px] font-extrabold shadow">
                  {hud.pickupMessage}
                </div>
              )}
            </div>

            {/* Wake-Up / Launch Beat Centered Badge */}
            {hud.launchCountdown && (
              <div className="absolute top-1/4 left-1/2 -translate-x-1/2 z-20 pointer-events-none">
                <div className="px-4 py-1.5 rounded-full bg-black/75 border border-amber-400/70 text-amber-200 text-sm font-black tracking-widest uppercase shadow-xl">
                  {hud.launchCountdown}
                </div>
              </div>
            )}

            {/* Center FPS Crosshair + Auto-Aim Lock + Auto-Fire Progress + Hitmarker */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
              <div className="relative flex items-center justify-center w-12 h-12">
                {/* Auto-Fire Charge Ring */}
                {hud.autoFireCharge > 0.02 && (
                  <svg
                    className="absolute inset-0 w-12 h-12 -rotate-90"
                    viewBox="0 0 48 48">
                    <circle
                      cx="24"
                      cy="24"
                      r="18"
                      fill="none"
                      stroke="rgba(251, 191, 36, 0.25)"
                      strokeWidth="3"
                    />
                    <circle
                      cx="24"
                      cy="24"
                      r="18"
                      fill="none"
                      stroke="#fbbf24"
                      strokeWidth="3"
                      strokeDasharray={113}
                      strokeDashoffset={113 * (1 - hud.autoFireCharge)}
                    />
                  </svg>
                )}

                {/* Crosshair ticks */}
                <div
                  className={`w-1.5 h-1.5 rounded-full ${
                    hud.autoAimLocked
                      ? 'bg-amber-300 shadow-[0_0_8px_#fbbf24]'
                      : 'bg-white'
                  }`}
                />
                <div
                  className={`absolute -top-0.5 w-0.5 h-2.5 ${
                    hud.autoAimLocked ? 'bg-amber-300' : 'bg-white/80'
                  }`}
                />
                <div
                  className={`absolute -bottom-0.5 w-0.5 h-2.5 ${
                    hud.autoAimLocked ? 'bg-amber-300' : 'bg-white/80'
                  }`}
                />
                <div
                  className={`absolute -left-0.5 h-0.5 w-2.5 ${
                    hud.autoAimLocked ? 'bg-amber-300' : 'bg-white/80'
                  }`}
                />
                <div
                  className={`absolute -right-0.5 h-0.5 w-2.5 ${
                    hud.autoAimLocked ? 'bg-amber-300' : 'bg-white/80'
                  }`}
                />

                {/* Hitmarker Floating Feedback */}
                {hud.hitMarker !== 'none' && (
                  <div
                    className={`absolute -top-7 whitespace-nowrap text-xs font-black tracking-wide drop-shadow ${
                      hud.hitMarker === 'head'
                        ? 'text-amber-300 scale-110'
                        : 'text-white'
                    }`}>
                    {hud.hitMarker === 'head'
                      ? `ГОЛОВА! -${hud.hitDamage}`
                      : `-${hud.hitDamage}`}
                  </div>
                )}
              </div>
            </div>

            {/* Auto-hiding Desktop Control Hint (hidden when touch controls active) */}
            {!showTouchControls && showDesktopHint && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 pointer-events-none">
                <div className="px-3 py-1 rounded-full bg-black/65 border border-slate-700 text-slate-200 text-[11px] whitespace-nowrap">
                  WASD — ход · Клик/Мышь — обзор и выстрел · R — перезарядка · B — магазин
                </div>
              </div>
            )}
          </>
        )}

        {/* MOBILE TWO-THUMB TOUCH CONTROLS (HTML DOM sibling outside <Game />) */}
        {showTouchControls &&
          gameState.status === 'PLAYING' &&
          !anyOverlayOpen && (
            <TouchControls
              touch={touchRef}
              magAmmo={hud.magAmmo}
              reserveAmmo={hud.reserveAmmo}
              infiniteAmmo={adminFlags.infiniteAmmo}
              reloading={hud.reloading}
            />
          )}
      </div>

      {/* ======================== ROOT-LEVEL MODALS ======================== */}

      {/* START SCREEN (gated on !autoStartPending for Save/Resume) */}
      {gameState.status === 'START' && !autoStartPending && (
        <MenuOverlay
          tone="neutral"
          zIndex={40}
          backdropClassName="bg-[#090710]/85 backdrop-blur-sm">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col items-center bg-[#171224] border-2 border-purple-700/70 rounded-xl p-5 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-1.5 shadow-2xl">
            <div className="px-2.5 py-0.5 rounded-full bg-red-950/90 border border-red-600/60 text-rose-300 text-[10px] font-bold tracking-widest uppercase [@media(max-height:450px)]:hidden">
              10 уровней · Хоррор-шутер
            </div>
            <h1
              className="text-3xl sm:text-4xl [@media(max-height:450px)]:text-2xl font-black text-amber-300 text-center leading-tight tracking-wide"
              style={{fontFamily: "'Cinzel', Georgia, serif"}}>
              {getConfig('title')}
            </h1>
            <p className="text-xs sm:text-sm text-slate-200 text-center line-clamp-2">
              Проснись в большом особняке с пистолетом (15/30), побеждай
              Смотрительницу выстрелами в голову, прокачивай ХП, автоприцел и
              автострельбу!
            </p>

            {/* Primary CTA always above secondary buttons */}
            <div className="w-full grid grid-cols-1 [@media(max-height:450px)]:grid-cols-2 gap-2">
              <button
                ref={startBtnRef}
                type="button"
                onClick={() => {
                  gameAudio.playConfirmSelect();
                  initGame();
                }}
                data-testid="start-button"
                className="w-full min-h-[48px] px-4 py-2.5 [@media(max-height:450px)]:py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-black text-base sm:text-lg [@media(max-height:450px)]:text-sm transition-colors flex items-center justify-center gap-2 shadow-lg">
                <Play size={20} />
                НАЧАТЬ ИГРУ
              </button>
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setIsHowToPlayOpen(true);
                }}
                className="w-full min-h-[48px] px-4 py-2.5 [@media(max-height:450px)]:py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-500 text-slate-100 font-bold text-sm sm:text-base [@media(max-height:450px)]:text-sm transition-colors flex items-center justify-center gap-2">
                <Info size={18} />
                Как играть
              </button>
            </div>
          </div>
        </MenuOverlay>
      )}

      {/* GAME MENU / PAUSE OVERLAY (strictly <= 4 button rows: ONLY Resume full-width + 2-col grid) */}
      {isGameMenuOpen && (
        <MenuOverlay
          tone="neutral"
          zIndex={40}
          backdropClassName="bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col items-center bg-[#171224] border-2 border-purple-700/80 rounded-xl p-5 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-1.5 shadow-2xl">
            <h2
              className="text-2xl sm:text-3xl [@media(max-height:450px)]:text-xl font-black text-amber-300 text-center leading-tight"
              style={{fontFamily: "'Cinzel', Georgia, serif"}}>
              ПАУЗА · УР. {gameState.level}/{TOTAL_LEVELS}
            </h2>

            {/* Row 1: ONLY Resume is full-width */}
            <button
              ref={resumeBtnRef}
              type="button"
              onClick={() => {
                gameAudio.playCrispClick();
                setIsGameMenuOpen(false);
              }}
              className="w-full min-h-[48px] px-4 py-2.5 [@media(max-height:450px)]:py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black text-base sm:text-lg [@media(max-height:450px)]:text-sm transition-colors flex items-center justify-center gap-2">
              <Play size={20} />
              Продолжить
            </button>

            {/* Rows 2–4: ALL secondary buttons in 2-col grid */}
            <div className="w-full grid grid-cols-2 gap-2 [@media(max-height:450px)]:gap-1.5">
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setIsGameMenuOpen(false);
                  startRun(
                    gameStateRef.current.level,
                    levelStartScoreRef.current,
                    false,
                  );
                }}
                className="min-h-[48px] px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5">
                <RotateCw size={16} />
                Заново
              </button>

              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setIsGameMenuOpen(false);
                  setIsShopOpen(false);
                  setIsHowToPlayOpen(false);
                  setGameState((prev) => ({...prev, status: 'START'}));
                }}
                className="min-h-[48px] px-3 py-2 rounded-lg bg-rose-800 hover:bg-rose-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5">
                <Home size={16} />
                В меню
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = gameAudio.toggleMute();
                  setSfxMuted(next);
                }}
                className="min-h-[48px] px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5">
                {sfxMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                SFX: {sfxMuted ? 'Выкл' : 'Вкл'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMusicMuted((m) => !m);
                }}
                className="min-h-[48px] px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5">
                {isMusicMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                Музыка: {isMusicMuted ? 'Выкл' : 'Вкл'}
              </button>

              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setAssistOn((a) => !a);
                }}
                className={`min-h-[48px] px-3 py-2 rounded-lg border font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 ${
                  assistOn
                    ? 'bg-cyan-700 border-cyan-400 text-white'
                    : 'bg-slate-800 border-slate-600 text-slate-100 hover:bg-slate-700'
                }`}>
                <Gamepad size={16} />
                Assist: {assistOn ? 'On' : 'Off'}
              </button>

              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setIsHowToPlayOpen(true);
                }}
                className="min-h-[48px] px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5">
                <Info size={16} />
                Как играть
              </button>
            </div>
          </div>
        </MenuOverlay>
      )}

      {/* SHOP / UPGRADES / ADMIN PANEL (5612) MODAL */}
      {isShopOpen && (
        <MenuOverlay
          tone="neutral"
          zIndex={45}
          backdropClassName="bg-black/85 backdrop-blur-sm">
          <div className="w-full max-w-lg max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col bg-[#161124] border-2 border-amber-500/60 rounded-xl p-4 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-2 shadow-2xl">
            {/* Top Header Row */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-lg sm:text-xl font-black text-amber-300">
                  АРСЕНАЛ И ПРОКАЧКА
                </h2>
                <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400 text-amber-200 text-xs font-extrabold">
                  {coins} монет
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setIsShopOpen(false);
                }}
                className="min-h-[40px] px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-500 text-white text-xs font-bold">
                Закрыть
              </button>
            </div>

            {/* 3 Tabs: Weapons / Upgrades / Admin (5612) */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => setShopTab('weapons')}
                className={`min-h-[44px] px-2 py-1.5 rounded-lg text-xs sm:text-sm font-bold border transition-colors ${
                  shopTab === 'weapons'
                    ? 'bg-red-600 border-rose-300 text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}>
                Оружие
              </button>
              <button
                type="button"
                onClick={() => setShopTab('upgrades')}
                className={`min-h-[44px] px-2 py-1.5 rounded-lg text-xs sm:text-sm font-bold border transition-colors ${
                  shopTab === 'upgrades'
                    ? 'bg-emerald-600 border-emerald-300 text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}>
                Прокачка (5)
              </button>
              <button
                type="button"
                onClick={() => setShopTab('admin')}
                className={`min-h-[44px] px-2 py-1.5 rounded-lg text-xs sm:text-sm font-bold border transition-colors flex items-center justify-center gap-1 ${
                  shopTab === 'admin'
                    ? 'bg-purple-600 border-purple-300 text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}>
                <Settings size={14} />
                Админ
              </button>
            </div>

            {/* TAB 1: WEAPON SHOP */}
            {shopTab === 'weapons' && (
              <div className="flex flex-col gap-2">
                {WEAPONS.map((w) => {
                  const eff = getEffectiveWeapon(w.id);
                  const owned = ownedWeapons.includes(w.id);
                  const active = equippedWeapon === w.id;
                  const canAfford = coins >= eff.cost;
                  return (
                    <div
                      key={w.id}
                      className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                        active
                          ? 'bg-amber-950/40 border-amber-400'
                          : 'bg-slate-900/90 border-slate-700'
                      }`}>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white flex items-center gap-1.5">
                          <span>{eff.name}</span>
                          {active && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-400 text-black text-[10px] font-black">
                              В РУКАХ
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-300">
                          Тело: <strong className="text-white">{eff.bodyDamage}</strong> ·
                          Голова: <strong className="text-amber-300">{eff.headDamage}</strong> ·
                          Магазин: <strong className="text-cyan-300">{eff.magSize}</strong>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleBuyOrEquipWeapon(w.id)}
                        disabled={!owned && !canAfford}
                        className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-black shrink-0 transition-colors ${
                          active
                            ? 'bg-emerald-700 text-white'
                            : owned
                              ? 'bg-slate-700 hover:bg-slate-600 text-white'
                              : canAfford
                                ? 'bg-amber-500 hover:bg-amber-400 text-black'
                                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        }`}>
                        {active ? 'Выбрано' : owned ? 'Взять' : `${eff.cost} м`}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* TAB 2: CHARACTER UPGRADES (Max 5 Levels Each) */}
            {shopTab === 'upgrades' && (
              <div className="flex flex-col gap-2.5">
                {/* 1. HP Upgrade (100 -> 200 HP over 5 levels) */}
                <div className="p-3 rounded-lg bg-slate-900/90 border border-emerald-700/60 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-emerald-300">
                      ХП (Здоровье) · Ур. {upgrades.hpLevel}/{MAX_UPGRADE}
                    </div>
                    <div className="text-[11px] text-slate-300">
                      Макс. ХП:{' '}
                      <strong className="text-white">
                        {getConfig('playerBaseHp') +
                          upgrades.hpLevel * getConfig('hpPerUpgrade')}
                      </strong>{' '}
                      / 200 (+20 ХП за уровень)
                    </div>
                    <div className="flex gap-1 mt-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <div
                          key={n}
                          className={`h-1.5 w-6 rounded-full ${
                            n <= upgrades.hpLevel
                              ? 'bg-emerald-400'
                              : 'bg-slate-700'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={
                      upgrades.hpLevel >= MAX_UPGRADE ||
                      coins < UPGRADE_COSTS.hp[upgrades.hpLevel]
                    }
                    onClick={() => handleBuyUpgrade('hp')}
                    className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-black shrink-0 ${
                      upgrades.hpLevel >= MAX_UPGRADE
                        ? 'bg-emerald-900 text-emerald-300'
                        : coins >= UPGRADE_COSTS.hp[upgrades.hpLevel]
                          ? 'bg-emerald-500 hover:bg-emerald-400 text-black'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    }`}>
                    {upgrades.hpLevel >= MAX_UPGRADE
                      ? 'МАКС'
                      : `${UPGRADE_COSTS.hp[upgrades.hpLevel]} м`}
                  </button>
                </div>

                {/* 2. Auto-Aim Upgrade (faster lock onto head) */}
                <div className="p-3 rounded-lg bg-slate-900/90 border border-cyan-700/60 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-cyan-300">
                      Автоприцельность · Ур. {upgrades.autoAimLevel}/{MAX_UPGRADE}
                    </div>
                    <div className="text-[11px] text-slate-300">
                      Быстрее наводит прицел прямо в голову Смотрительницы
                    </div>
                    <div className="flex gap-1 mt-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <div
                          key={n}
                          className={`h-1.5 w-6 rounded-full ${
                            n <= upgrades.autoAimLevel
                              ? 'bg-cyan-400'
                              : 'bg-slate-700'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={
                      upgrades.autoAimLevel >= MAX_UPGRADE ||
                      coins < UPGRADE_COSTS.autoAim[upgrades.autoAimLevel]
                    }
                    onClick={() => handleBuyUpgrade('autoAim')}
                    className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-black shrink-0 ${
                      upgrades.autoAimLevel >= MAX_UPGRADE
                        ? 'bg-cyan-900 text-cyan-300'
                        : coins >= UPGRADE_COSTS.autoAim[upgrades.autoAimLevel]
                          ? 'bg-cyan-400 hover:bg-cyan-300 text-black'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    }`}>
                    {upgrades.autoAimLevel >= MAX_UPGRADE
                      ? 'МАКС'
                      : `${UPGRADE_COSTS.autoAim[upgrades.autoAimLevel]} м`}
                  </button>
                </div>

                {/* 3. Auto-Fire Upgrade (auto shoots after delay when aiming at boss) */}
                <div className="p-3 rounded-lg bg-slate-900/90 border border-amber-700/60 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-amber-300">
                      Автострельба · Ур. {upgrades.autoFireLevel}/{MAX_UPGRADE}
                    </div>
                    <div className="text-[11px] text-slate-300">
                      {upgrades.autoFireLevel === 0
                        ? 'Выкл. Стреляет сама при наведении на врага'
                        : `Автовыстрел через ${AUTO_FIRE_DELAYS[upgrades.autoFireLevel]} сек. при наведении`}
                    </div>
                    <div className="flex gap-1 mt-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <div
                          key={n}
                          className={`h-1.5 w-6 rounded-full ${
                            n <= upgrades.autoFireLevel
                              ? 'bg-amber-400'
                              : 'bg-slate-700'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={
                      upgrades.autoFireLevel >= MAX_UPGRADE ||
                      coins < UPGRADE_COSTS.autoFire[upgrades.autoFireLevel]
                    }
                    onClick={() => handleBuyUpgrade('autoFire')}
                    className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-black shrink-0 ${
                      upgrades.autoFireLevel >= MAX_UPGRADE
                        ? 'bg-amber-900 text-amber-300'
                        : coins >=
                            UPGRADE_COSTS.autoFire[upgrades.autoFireLevel]
                          ? 'bg-amber-400 hover:bg-amber-300 text-black'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    }`}>
                    {upgrades.autoFireLevel >= MAX_UPGRADE
                      ? 'МАКС'
                      : `${UPGRADE_COSTS.autoFire[upgrades.autoFireLevel]} м`}
                  </button>
                </div>
              </div>
            )}

            {/* TAB 3: ADMIN PANEL (PIN Code 5612) */}
            {shopTab === 'admin' && !adminUnlocked && (
              <div className="flex flex-col items-center gap-2.5 p-2 bg-slate-900/80 rounded-lg border border-purple-700/60">
                <div className="text-sm font-bold text-purple-200">
                  Введите код доступа к Админ-панели
                </div>
                <div className="flex gap-2">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="w-10 h-10 rounded-lg bg-slate-950 border-2 border-purple-500 flex items-center justify-center text-lg font-black text-amber-300">
                      {adminPinInput[i] ? '•' : ''}
                    </div>
                  ))}
                </div>
                {adminPinError && (
                  <div className="text-xs font-bold text-rose-400">
                    {adminPinError}
                  </div>
                )}
                {/* Touch-friendly Numeric Keypad */}
                <div className="grid grid-cols-3 gap-1.5 w-full max-w-[230px]">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'OK'].map(
                    (key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          if (key === 'C') {
                            setAdminPinInput('');
                            setAdminPinError('');
                          } else if (key === 'OK') {
                            submitAdminPin();
                          } else {
                            appendPinDigit(key);
                          }
                        }}
                        className={`min-h-[44px] rounded-lg font-black text-sm border transition-colors ${
                          key === 'OK'
                            ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-300 text-white'
                            : key === 'C'
                              ? 'bg-rose-800 hover:bg-rose-700 border-rose-400 text-white'
                              : 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-white'
                        }`}>
                        {key}
                      </button>
                    ),
                  )}
                </div>
              </div>
            )}

            {shopTab === 'admin' && adminUnlocked && (
              <div className="flex flex-col gap-2">
                <div className="text-xs font-bold text-purple-300 uppercase tracking-wider">
                  Админ-панель активна (код 5612)
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      gameAudio.playConfirmSelect();
                      setAdminFlags((f) => ({...f, godMode: !f.godMode}));
                    }}
                    className={`min-h-[44px] px-2 py-1.5 rounded-lg text-xs font-bold border ${
                      adminFlags.godMode
                        ? 'bg-emerald-600 border-emerald-300 text-white'
                        : 'bg-slate-800 border-slate-600 text-slate-200'
                    }`}>
                    Бессмертие: {adminFlags.godMode ? 'ВКЛ' : 'ВЫКЛ'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      gameAudio.playConfirmSelect();
                      setAdminFlags((f) => ({
                        ...f,
                        infiniteAmmo: !f.infiniteAmmo,
                      }));
                    }}
                    className={`min-h-[44px] px-2 py-1.5 rounded-lg text-xs font-bold border ${
                      adminFlags.infiniteAmmo
                        ? 'bg-amber-500 border-amber-200 text-black'
                        : 'bg-slate-800 border-slate-600 text-slate-200'
                    }`}>
                    Беск. патроны: {adminFlags.infiniteAmmo ? 'ВКЛ' : 'ВЫКЛ'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      gameAudio.playCoinPickup();
                      setCoins((c) => c + 1000);
                    }}
                    className="min-h-[44px] px-2 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold">
                    +1000 монет
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      gameAudio.playPowerupChime();
                      setUpgrades({
                        hpLevel: MAX_UPGRADE,
                        autoAimLevel: MAX_UPGRADE,
                        autoFireLevel: MAX_UPGRADE,
                      });
                      sendSceneCommand({type: 'APPLY_HP_UPGRADE', hpBonus: 100});
                    }}
                    className="min-h-[44px] px-2 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold">
                    Макс. прокачка (5/5)
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      gameAudio.playPowerupChime();
                      setOwnedWeapons(WEAPONS.map((w) => w.id));
                    }}
                    className="min-h-[44px] px-2 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold">
                    Открыть всё оружие
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      gameAudio.playConfirmSelect();
                      sendSceneCommand({type: 'HEAL_FULL'});
                      sendSceneCommand({type: 'REFILL_AMMO'});
                    }}
                    className="min-h-[44px] px-2 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold">
                    Полное ХП и патроны
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsShopOpen(false);
                      sendSceneCommand({type: 'KILL_BOSS'});
                    }}
                    className="col-span-2 min-h-[44px] px-2 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-black flex items-center justify-center gap-1.5">
                    <Zap size={15} />
                    Мгновенно победить босса
                  </button>
                </div>

                {/* Jump to Level 1..10 */}
                <div className="mt-1">
                  <div className="text-[11px] font-bold text-slate-300 mb-1">
                    Перейти на уровень (1–{TOTAL_LEVELS}):
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {Array.from({length: TOTAL_LEVELS}, (_, idx) => idx + 1).map(
                      (lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => {
                            gameAudio.playConfirmSelect();
                            startRun(lvl, gameStateRef.current.score, false);
                          }}
                          className={`min-h-[40px] rounded font-black text-xs border ${
                            gameState.level === lvl
                              ? 'bg-amber-400 text-black border-amber-200'
                              : 'bg-slate-800 hover:bg-slate-700 text-white border-slate-600'
                          }`}>
                          {lvl}
                        </button>
                      ),
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </MenuOverlay>
      )}

      {/* HOW TO PLAY MODAL (highest zIndex=60, solid background, returns cleanly to trigger screen) */}
      {isHowToPlayOpen && (
        <MenuOverlay
          tone="neutral"
          zIndex={60}
          backdropClassName="bg-black/90 backdrop-blur-md">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col bg-[#161124] border-2 border-amber-400/70 rounded-xl p-5 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-1.5 shadow-2xl">
            <h2 className="text-xl sm:text-2xl font-black text-amber-300 text-center">
              КАК ИГРАТЬ
            </h2>
            <div className="text-xs sm:text-sm text-slate-200 space-y-2 leading-snug">
              <p>
                <strong className="text-amber-300">Цель:</strong> Пройдите все{' '}
                {TOTAL_LEVELS} уровней особняка, побеждая Смотрительницу. С
                каждым уровнем она становится умнее, быстрее и получает больше ХП.
              </p>
              <p>
                <strong className="text-amber-300">Стрельба и урон:</strong>{' '}
                Выстрел из пистолета в тело наносит <strong>10 урона</strong>, а
                точное попадание в голову — <strong>30 урона</strong>! Магазин
                пистолета вмещает 15 патронов, запас можно собирать в ящиках до 60.
              </p>
              <p>
                <strong className="text-amber-300">Управление:</strong> На
                смартфоне — левый стик для ходьбы, свайп по правой части для
                обзора, кнопки «Огонь» и «Заряд». На ПК — WASD, мышь (клик), R и B.
              </p>
              <p>
                <strong className="text-amber-300">Магазин и прокачка:</strong>{' '}
                Тратьте монеты на новое оружие и улучшайте ХП (до 200),
                Автоприцельность и Автострельбу до 5 уровня.
              </p>
            </div>
            <button
              type="button"
              autoFocus
              onClick={() => {
                gameAudio.playCrispClick();
                setIsHowToPlayOpen(false);
              }}
              className="w-full min-h-[48px] px-4 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-black font-black text-sm sm:text-base transition-colors">
              Закрыть
            </button>
          </div>
        </MenuOverlay>
      )}

      {/* LEVEL COMPLETE MODAL (Levels 1..9) */}
      {gameState.status === 'LEVEL_COMPLETE' && !isShopOpen && (
        <MenuOverlay
          tone="victory"
          zIndex={40}
          backdropClassName="bg-emerald-950/85 backdrop-blur-sm">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col items-center bg-[#151c24] border-2 border-emerald-400/80 rounded-xl p-5 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-1.5 shadow-2xl">
            <h2
              className="text-2xl sm:text-3xl [@media(max-height:450px)]:text-xl font-black text-emerald-300 text-center"
              style={{fontFamily: "'Cinzel', Georgia, serif"}}>
              УРОВЕНЬ {gameState.level} ПРОЙДЕН!
            </h2>
            <p className="text-xs sm:text-sm text-slate-200 text-center">
              Награда: <strong className="text-amber-300">+{lastClearBonus.coins} монет</strong> ·{' '}
              <strong className="text-emerald-300">+{lastClearBonus.score} очков</strong>.
              На уровне {gameState.level + 1} у Смотрительницы будет{' '}
              <strong>
                {getConfig('bossBaseHp') +
                  gameState.level * getConfig('bossHpPerLevel')}{' '}
                ХП
              </strong>
              !
            </p>
            <div className="w-full grid grid-cols-1 [@media(max-height:450px)]:grid-cols-2 gap-2">
              <button
                ref={nextLvlBtnRef}
                type="button"
                onClick={() => {
                  gameAudio.playConfirmSelect();
                  startNextLevel();
                }}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-black text-sm sm:text-base flex items-center justify-center gap-2">
                <Play size={18} />
                Уровень {gameState.level + 1}
              </button>
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setIsShopOpen(true);
                }}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-black text-sm sm:text-base">
                Магазин и прокачка ({coins} м)
              </button>
            </div>
          </div>
        </MenuOverlay>
      )}

      {/* GAME OVER MODAL */}
      {gameState.status === 'GAME_OVER' && (
        <MenuOverlay
          tone="danger"
          zIndex={40}
          backdropClassName="bg-red-950/85 backdrop-blur-sm">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col items-center bg-[#1c1018] border-2 border-red-500/80 rounded-xl p-5 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-1.5 shadow-2xl">
            <h2
              className="text-3xl sm:text-4xl [@media(max-height:450px)]:text-2xl font-black text-rose-400 text-center"
              style={{fontFamily: "'Cinzel', Georgia, serif"}}>
              ПОРАЖЕНИЕ
            </h2>
            <p className="text-xs sm:text-sm text-slate-200 text-center">
              Уровень {gameState.level}/{TOTAL_LEVELS} · Итоговый счёт:{' '}
              <strong className="text-amber-300">{gameState.score}</strong>
            </p>
            <div className="w-full grid grid-cols-1 [@media(max-height:450px)]:grid-cols-2 gap-2">
              <button
                ref={retryBtnRef}
                type="button"
                onClick={() => {
                  gameAudio.playConfirmSelect();
                  initGame();
                }}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-black text-sm sm:text-base flex items-center justify-center gap-2">
                <RotateCw size={18} />
                Попробовать снова
              </button>
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setGameState((prev) => ({...prev, status: 'START'}));
                }}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-500 text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2">
                <Home size={18} />
                В главное меню
              </button>
            </div>
          </div>
        </MenuOverlay>
      )}

      {/* VICTORY MODAL (After Level 10) */}
      {gameState.status === 'VICTORY' && (
        <MenuOverlay
          tone="victory"
          zIndex={40}
          backdropClassName="bg-emerald-950/90 backdrop-blur-sm">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col items-center bg-[#121e1b] border-2 border-amber-400 rounded-xl p-5 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-1.5 shadow-2xl">
            <Trophy
              size={36}
              className="text-amber-300 [@media(max-height:450px)]:hidden"
            />
            <h2
              className="text-3xl sm:text-4xl [@media(max-height:450px)]:text-2xl font-black text-amber-300 text-center"
              style={{fontFamily: "'Cinzel', Georgia, serif"}}>
              ПОБЕДА!
            </h2>
            <p className="text-xs sm:text-sm text-slate-200 text-center">
              Все {TOTAL_LEVELS} уровней особняка пройдены! Итоговый счёт:{' '}
              <strong className="text-amber-300">{gameState.score}</strong>
            </p>
            <div className="w-full grid grid-cols-1 [@media(max-height:450px)]:grid-cols-2 gap-2">
              <button
                ref={retryBtnRef}
                type="button"
                onClick={() => {
                  gameAudio.playConfirmSelect();
                  resetGame();
                }}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-black font-black text-sm sm:text-base flex items-center justify-center gap-2">
                <RotateCw size={18} />
                Играть снова
              </button>
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setGameState((prev) => ({...prev, status: 'START'}));
                }}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-500 text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2">
                <Home size={18} />
                В главное меню
              </button>
            </div>
          </div>
        </MenuOverlay>
      )}
    </div>
  );
}
