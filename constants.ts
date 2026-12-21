import type {MusicTrack} from './utils/helper';
import type {WeaponDef, WeaponId} from './types';

/** Visual & typographic theme for «Осада Поместья». */
export const THEME = {
  fontFamily: "'Cinzel', 'Cormorant Garamond', Georgia, serif",
  uiFontFamily: "'Rubik', system-ui, -apple-system, sans-serif",
  bgDark: '#0e0b16',
  panelBg: '#171224',
  panelBorder: '#4c3558',
  crimson: '#dc2626',
  crimsonGlow: '#ff3b5c',
  amber: '#f59e0b',
  gold: '#fbbf24',
  emerald: '#10b981',
  textPrimary: '#f8fafc',
  textMuted: '#cbd5e1',
};

/** Game configuration schema (single source of truth). */
export const CONFIG = {
  // --- Game ---
  title: {
    value: 'Осада Поместья',
    type: 'string',
    label: 'Game Title',
    group: 'GAME',
  },
  baseCanvasWidth: {
    value: 1280,
    type: 'number',
    label: 'Base Canvas Width',
    group: 'GAME',
  },
  baseCanvasHeight: {
    value: 720,
    type: 'number',
    label: 'Base Canvas Height',
    group: 'GAME',
  },
  totalLevels: {
    value: 10,
    type: 'number',
    label: 'Total Levels',
    group: 'Rules',
    min: 3,
    max: 15,
    step: 1,
  },
  maxUpgradeLevel: {
    value: 5,
    type: 'number',
    label: 'Max Upgrade Level',
    group: 'Rules',
    min: 3,
    max: 5,
    step: 1,
  },
  adminCode: {
    value: '5612',
    type: 'string',
    label: 'Admin Panel PIN',
    group: 'Rules',
  },

  // --- Rules / Combat ---
  playerBaseHp: {
    value: 100,
    type: 'number',
    label: 'Player Starting HP',
    group: 'Rules',
    min: 60,
    max: 200,
    step: 10,
  },
  hpPerUpgrade: {
    value: 20,
    type: 'number',
    label: 'HP per Upgrade Level',
    group: 'Rules',
    min: 10,
    max: 40,
    step: 5,
  },
  bossBaseHp: {
    value: 200,
    type: 'number',
    label: 'Caretaker Level 1 HP',
    group: 'Rules',
    min: 100,
    max: 400,
    step: 20,
  },
  bossHpPerLevel: {
    value: 65,
    type: 'number',
    label: 'Caretaker HP Gain / Level',
    group: 'Rules',
    min: 20,
    max: 120,
    step: 5,
  },
  pistolBodyDamage: {
    value: 10,
    type: 'number',
    label: 'Pistol Body Damage',
    group: 'Rules',
    min: 5,
    max: 30,
    step: 1,
  },
  pistolHeadDamage: {
    value: 30,
    type: 'number',
    label: 'Pistol Headshot Damage',
    group: 'Rules',
    min: 15,
    max: 60,
    step: 5,
  },
  startingMagAmmo: {
    value: 15,
    type: 'number',
    label: 'Starting Pistol Magazine',
    group: 'Rules',
    min: 8,
    max: 20,
    step: 1,
  },
  startingReserveAmmo: {
    value: 30,
    type: 'number',
    label: 'Starting Reserve Ammo',
    group: 'Rules',
    min: 15,
    max: 60,
    step: 5,
  },
  maxReserveAmmo: {
    value: 60,
    type: 'number',
    label: 'Max Collectible Reserve Ammo',
    group: 'Rules',
    min: 30,
    max: 120,
    step: 10,
  },
  ammoCrateAmount: {
    value: 15,
    type: 'number',
    label: 'Bullets per Ammo Crate',
    group: 'Rules',
    min: 10,
    max: 30,
    step: 5,
  },
  bossBaseSpeed: {
    value: 3.1,
    type: 'number',
    label: 'Caretaker Base Speed',
    group: 'Rules',
    min: 1.5,
    max: 6.0,
    step: 0.1,
  },
  bossBaseDamage: {
    value: 16,
    type: 'number',
    label: 'Caretaker Base Attack Damage',
    group: 'Rules',
    min: 8,
    max: 35,
    step: 2,
  },
  playerMoveSpeed: {
    value: 6.4,
    type: 'number',
    label: 'Player Move Speed',
    group: 'Physics',
    min: 4.0,
    max: 10.0,
    step: 0.2,
  },

  // --- Camera ---
  fov: {
    value: 68,
    type: 'number',
    label: 'Field of View',
    group: 'Camera',
    min: 45,
    max: 95,
    step: 2,
  },
  cameraX: {
    value: -14,
    type: 'number',
    label: 'Camera X',
    group: 'Camera',
  },
  cameraY: {
    value: 1.65,
    type: 'number',
    label: 'Camera Y',
    group: 'Camera',
  },
  cameraZ: {
    value: -14,
    type: 'number',
    label: 'Camera Z',
    group: 'Camera',
  },

  // --- Visuals / Theme ---
  backgroundColor: {
    value: '#141122',
    type: 'color',
    label: 'Background Color',
    group: 'THEME',
  },
  primaryColor: {
    value: '#dc2626',
    type: 'color',
    label: 'Primary Color',
    group: 'THEME',
  },
  fontFamily: {
    value: "'Rubik', system-ui, sans-serif",
    type: 'string',
    label: 'Font Family',
    group: 'THEME',
  },
  ambientColor: {
    value: '#5b5678',
    type: 'color',
    label: 'Ambient Light Color',
    group: 'Visuals',
  },
  ambientIntensity: {
    value: 1.65,
    type: 'number',
    label: 'Ambient Intensity',
    group: 'Visuals',
    min: 1.5,
    max: 4.0,
    step: 0.1,
  },
  sunColor: {
    value: '#c8d6ff',
    type: 'color',
    label: 'Moonlight Color',
    group: 'Visuals',
  },
  sunIntensity: {
    value: 3.2,
    type: 'number',
    label: 'Moonlight Intensity',
    group: 'Visuals',
    min: 3.0,
    max: 6.0,
    step: 0.1,
  },
  hemiSkyColor: {
    value: '#7b8cc2',
    type: 'color',
    label: 'Hemisphere Sky Color',
    group: 'Visuals',
  },
  hemiGroundColor: {
    value: '#6b4f3a',
    type: 'color',
    label: 'Hemisphere Ground Color',
    group: 'Visuals',
  },
  hemiIntensity: {
    value: 1.15,
    type: 'number',
    label: 'Hemisphere Intensity',
    group: 'Visuals',
    min: 0.5,
    max: 2.0,
    step: 0.1,
  },

  // --- Physics ---
  gravity: {
    value: -14.0,
    type: 'number',
    label: 'Gravity',
    group: 'Physics',
    min: -30,
    max: -5,
    step: 0.5,
  },

  // --- Controls ---
  touchDeadZone: {
    value: 0.14,
    type: 'number',
    label: 'Touch Stick Dead Zone',
    group: 'CONTROLS',
  },
  touchSteerExpo: {
    value: 1.5,
    type: 'number',
    label: 'Touch Stick Response Curve',
    group: 'CONTROLS',
  },
  steerRate: {
    value: 14,
    type: 'number',
    label: 'Move Acceleration Rate',
    group: 'CONTROLS',
  },
  steerReturnRate: {
    value: 18,
    type: 'number',
    label: 'Move Deceleration Rate',
    group: 'CONTROLS',
  },
  stickRadiusPx: {
    value: 56,
    type: 'number',
    label: 'Touch Stick Radius PX',
    group: 'CONTROLS',
  },
  touchLookSensitivity: {
    value: 0.0055,
    type: 'number',
    label: 'Touch Look Sensitivity',
    group: 'CONTROLS',
  },
  mouseLookSensitivity: {
    value: 0.0026,
    type: 'number',
    label: 'Mouse Look Sensitivity',
    group: 'CONTROLS',
  },
  aimAssistDegrees: {
    value: 10,
    type: 'number',
    label: 'Touch Aim Assist Cone Deg',
    group: 'CONTROLS',
  },
  autoAccelerateOnTouch: {
    value: false,
    type: 'boolean',
    label: 'Auto Accelerate On Touch',
    group: 'CONTROLS',
  },

  // --- System ---
  targetFPS: {
    value: 60,
    type: 'number',
    label: 'Target FPS',
    group: 'SYSTEM',
  },
  stepMs: {
    value: 1000 / 60,
    type: 'number',
    label: 'Step MS',
    group: 'SYSTEM',
  },
  maxSubSteps: {
    value: 5,
    type: 'number',
    label: 'Max Sub Steps',
    group: 'SYSTEM',
  },

  // --- Audio ---
  defaultMusicVolume: {
    value: 0.18,
    type: 'number',
    label: 'Default Music Volume',
    group: 'AUDIO',
    min: 0,
    max: 1,
    step: 0.05,
  },
  defaultSfxVolume: {
    value: 0.65,
    type: 'number',
    label: 'Default SFX Volume',
    group: 'AUDIO',
    min: 0,
    max: 1,
    step: 0.05,
  },
  backgroundMusicUrl: {
    value:
      'https://storage.googleapis.com/assets-gen-playground/musiclibrary/haunted_hollow.mp3',
    type: 'string',
    label: 'Background Music URL',
    group: 'AUDIO',
  },
};

// Merge customized config values if present (injected by Playground)
const {playgroundConfig} = globalThis as {
  playgroundConfig?: Record<string, unknown>;
};
if (playgroundConfig) {
  for (const [key, value] of Object.entries(playgroundConfig)) {
    if (key in CONFIG) {
      Object.assign(CONFIG[key as keyof typeof CONFIG], {value});
    }
  }
}

/** Type helper for reading values in game code. */
export type ConfigKey = keyof typeof CONFIG;

/** Gets a configuration value by key. */
export function getConfig<K extends ConfigKey>(
  key: K,
): (typeof CONFIG)[K]['value'] {
  return CONFIG[key].value;
}

/** Weapon catalog for the in-game shop. */
export const WEAPONS: readonly WeaponDef[] = [
  {
    id: 'pistol',
    name: 'Пистолет 9мм',
    desc: 'Надёжный стартовый пистолет. Магазин 15, точный выстрел в голову.',
    cost: 0,
    bodyDamage: 10,
    headDamage: 30,
    magSize: 15,
    fireInterval: 0.28,
    reloadDuration: 1.15,
    autoFireCapable: false,
    recoilKick: 0.09,
    bodyColor: '#374151',
    accentColor: '#9ca3af',
    barrelLength: 0.32,
  },
  {
    id: 'revolver',
    name: 'Револьвер «Магнум»',
    desc: 'Тяжёлый калибр с сокрушительным уроном по голове.',
    cost: 220,
    bodyDamage: 22,
    headDamage: 65,
    magSize: 6,
    fireInterval: 0.48,
    reloadDuration: 1.45,
    autoFireCapable: false,
    recoilKick: 0.16,
    bodyColor: '#52525b',
    accentColor: '#f59e0b',
    barrelLength: 0.42,
  },
  {
    id: 'smg',
    name: 'ПП «Тень»',
    desc: 'Высокая скорострельность и вместительный магазин на 25 патронов.',
    cost: 450,
    bodyDamage: 12,
    headDamage: 34,
    magSize: 25,
    fireInterval: 0.13,
    reloadDuration: 1.35,
    autoFireCapable: true,
    recoilKick: 0.06,
    bodyColor: '#1f2937',
    accentColor: '#38bdf8',
    barrelLength: 0.46,
  },
  {
    id: 'shotgun',
    name: 'Дробовик «Гром»',
    desc: 'Мощный заряд для ближнего и среднего боя в коридорах.',
    cost: 750,
    bodyDamage: 36,
    headDamage: 92,
    magSize: 8,
    fireInterval: 0.62,
    reloadDuration: 1.6,
    autoFireCapable: false,
    recoilKick: 0.22,
    bodyColor: '#451a03',
    accentColor: '#fb923c',
    barrelLength: 0.58,
  },
  {
    id: 'rifle',
    name: 'Карабин «Охотник»',
    desc: 'Элитное оружие поместья: максимальный урон и высокая точность.',
    cost: 1150,
    bodyDamage: 42,
    headDamage: 125,
    magSize: 12,
    fireInterval: 0.32,
    reloadDuration: 1.4,
    autoFireCapable: true,
    recoilKick: 0.14,
    bodyColor: '#1e1b4b',
    accentColor: '#f43f5e',
    barrelLength: 0.66,
  },
];

export const WEAPON_MAP: Record<WeaponId, WeaponDef> = WEAPONS.reduce(
  (acc, w) => {
    acc[w.id] = w;
    return acc;
  },
  {} as Record<WeaponId, WeaponDef>,
);

/** Returns weapon stats synchronized with dynamic CONFIG for the starter pistol. */
export function getEffectiveWeapon(id: WeaponId): WeaponDef {
  const base = WEAPON_MAP[id] ?? WEAPONS[0];
  if (id === 'pistol') {
    return {
      ...base,
      bodyDamage: getConfig('pistolBodyDamage'),
      headDamage: getConfig('pistolHeadDamage'),
      magSize: getConfig('startingMagAmmo'),
    };
  }
  return base;
}

/** Upgrade costs per level (index 0 = level 1 cost .. index 4 = level 5 cost). */
export const UPGRADE_COSTS = {
  hp: [80, 140, 220, 320, 450],
  autoAim: [90, 160, 250, 360, 500],
  autoFire: [110, 190, 290, 410, 560],
} as const;

/** Auto-fire delay (seconds) for upgrade levels 1..5 (0 = disabled). */
export const AUTO_FIRE_DELAYS = [0, 1.15, 0.85, 0.6, 0.4, 0.24] as const;

/** Auto-aim pull rate (rad/sec) and cone (degrees) for upgrade levels 0..5. */
export const AUTO_AIM_PULL_RATES = [0, 2.2, 3.8, 5.6, 8.0, 11.5] as const;
export const AUTO_AIM_CONE_DEGS = [0, 12, 16, 20, 25, 32] as const;

export const PRESETS = {};

/** Background music tracks available for the game to use. */
export const AVAILABLE_MUSIC_TRACKS: readonly MusicTrack[] = [
  {
    name: 'haunted_hollow',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/haunted_hollow.mp3',
    description:
      'Dark, creeping horror drones with dissonant strings and a slow pulse.',
  },
  {
    name: 'titan_clash',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/titan_clash.mp3',
    description:
      'Epic, relentless orchestral battle music with war drums and brass.',
  },
];
