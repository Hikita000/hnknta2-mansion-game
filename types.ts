// tslint:disable
/* eslint-disable */

/** 3D Vector. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 3D Position as a tuple. */
export type Position3D = [number, number, number];

/** Represents an object in the 3D scene. */
export interface Entity3D {
  id: string | number;
  type?: string;
  position: Vec3 | Position3D;
  rotation?: Vec3 | Position3D;
  scale?: Vec3 | Position3D;
  velocity?: Vec3;
  active?: boolean;
  [key: string]: any;
}

/** Represents a particle in a particle system. */
export interface Particle {
  id: string | number;
  position: Vec3 | Position3D;
  velocity?: Vec3 | Position3D;
  life: number;
  maxLife: number;
  color?: string;
  size?: number;
  [key: string]: any;
}

/** Weapon identifier in the arsenal shop. */
export type WeaponId = 'pistol' | 'revolver' | 'smg' | 'shotgun' | 'rifle';

/** Static definition of a weapon in the shop. */
export interface WeaponDef {
  id: WeaponId;
  name: string;
  desc: string;
  cost: number;
  bodyDamage: number;
  headDamage: number;
  magSize: number;
  fireInterval: number; // seconds between shots
  reloadDuration: number; // seconds
  autoFireCapable: boolean;
  recoilKick: number;
  bodyColor: string;
  accentColor: string;
  barrelLength: number;
}

/** Character upgrade levels (each capped at 0..5). */
export interface UpgradeState {
  hpLevel: number; // 0..5 -> 100..200 HP (+20/level)
  autoAimLevel: number; // 0..5 -> faster/stronger lock onto boss head
  autoFireLevel: number; // 0..5 -> shorter auto-fire delay when aiming at boss
}

/** Admin panel runtime cheats (unlocked with PIN 5612). */
export interface AdminFlags {
  godMode: boolean;
  infiniteAmmo: boolean;
}

/** Command sent from UI modals/admin panel into the 3D scene loop. */
export interface SceneCommand {
  id: number;
  type:
    | 'RELOAD'
    | 'HEAL_FULL'
    | 'REFILL_AMMO'
    | 'KILL_BOSS'
    | 'SWITCH_WEAPON'
    | 'APPLY_HP_UPGRADE';
  weaponId?: WeaponId;
  hpBonus?: number;
}

/** Live HUD telemetry pushed from Game.tsx to App.tsx on discrete changes/throttled ticks. */
export interface HudTelemetry {
  playerHp: number;
  playerMaxHp: number;
  bossHp: number;
  bossMaxHp: number;
  magAmmo: number;
  magSize: number;
  reserveAmmo: number;
  maxReserveAmmo: number;
  reloading: boolean;
  reloadProgress: number;
  bossDistance: number;
  bossBearingDeg: number; // -180..180 relative to player look direction
  bossVisible: boolean;
  autoAimLocked: boolean;
  autoFireCharge: number; // 0..1
  hitMarker: 'none' | 'body' | 'head';
  hitDamage: number;
  damageFlash: number; // 0..1
  pickupMessage: string;
  roomName: string;
  wakingUp: boolean;
  launchCountdown: string;
}

/** Touch control state shared between TouchControls and Game.tsx via ref. */
export interface TouchState {
  stickX: number;
  stickY: number;
  stickActive: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
  held: Record<string, boolean>;
  taps: Record<string, number>;
  usingTouch: boolean;
}
