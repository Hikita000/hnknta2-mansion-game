import {Canvas, useFrame, useThree} from '@react-three/fiber';
import {Bloom, EffectComposer} from '@react-three/postprocessing';
import {
  CapsuleCollider,
  Physics,
  type RapierRigidBody,
  RigidBody,
} from '@react-three/rapier';
import type {MutableRefObject} from 'react';
import React, {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import {CaretakerModel} from './CaretakerModel';
import {
  AUTO_AIM_CONE_DEGS,
  AUTO_AIM_PULL_RATES,
  AUTO_FIRE_DELAYS,
  getConfig,
  getEffectiveWeapon,
} from './constants';
import {InputSnapshot, useInput} from './input';
import {
  getRoomName,
  hasLineOfSight,
  MANSION_WALLS,
  MANSION_WAYPOINTS,
  MansionEnvironment,
  PICKUP_SPAWNS,
  rayIntersectsBox,
} from './MansionEnvironment';
import {approach, shapeStick} from './TouchControls';
import type {
  AdminFlags,
  HudTelemetry,
  SceneCommand,
  TouchState,
  UpgradeState,
  WeaponId,
} from './types';
import {isBodyAlive, toVec3} from './utils';
import {gameAudio, GameState, usePageVisibility} from './utils/helper';

declare interface PlaygroundWindow extends Window {
  __PLAYGROUND_RENDER_ON_CAPTURE__?: boolean;
  __PLAYGROUND_WRAP_WEBGL_RENDERER__?: unknown;
}

// Pre-allocated zero-GC scratch objects for useFrame loops
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _moveVec = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _gunOffset = new THREE.Vector3();
const _gunQuat = new THREE.Quaternion();
const _gunEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _sparkDummy = new THREE.Object3D();
const _sparkColor = new THREE.Color();

const PLAYER_SPAWN: [number, number, number] = [-14.2, 0, -15.4];
const BOSS_SPAWNS: readonly [number, number, number][] = [
  [12, 0, 12],
  [0, 0, 15],
  [13, 0, -12],
  [-12, 0, 12],
];
const MAX_SPARKS = 48;

interface SparkSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  isHeadshot: boolean;
}

interface PickupRuntime {
  id: string;
  x: number;
  z: number;
  kind: 'ammo' | 'medkit';
  available: boolean;
  respawnTimer: number;
}

/** Finds nearest waypoint index to world (x, z). */
function findNearestWaypoint(x: number, z: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < MANSION_WAYPOINTS.length; i++) {
    const wp = MANSION_WAYPOINTS[i];
    const d = (wp.x - x) * (wp.x - x) + (wp.z - z) * (wp.z - z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** BFS next-step waypoint from startIdx toward goalIdx on the mansion graph. */
function findNextWaypointStep(startIdx: number, goalIdx: number): number {
  if (startIdx === goalIdx) return goalIdx;
  const visited = new Uint8Array(MANSION_WAYPOINTS.length);
  const parent = new Int16Array(MANSION_WAYPOINTS.length).fill(-1);
  const queue: number[] = [startIdx];
  visited[startIdx] = 1;
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    if (cur === goalIdx) break;
    const neighbors = MANSION_WAYPOINTS[cur].neighbors;
    for (let i = 0; i < neighbors.length; i++) {
      const nxt = neighbors[i];
      if (!visited[nxt]) {
        visited[nxt] = 1;
        parent[nxt] = cur;
        queue.push(nxt);
      }
    }
  }
  if (!visited[goalIdx]) return startIdx;
  let step = goalIdx;
  while (parent[step] !== -1 && parent[step] !== startIdx) {
    step = parent[step];
  }
  return step;
}

/** Ray-vs-Sphere intersection returning smallest t >= 0 or null. */
function rayIntersectsSphere(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  maxDist: number,
): number | null {
  const lx = ox - cx;
  const ly = oy - cy;
  const lz = oz - cz;
  const b = lx * dx + ly * dy + lz * dz;
  const c = lx * lx + ly * ly + lz * lz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t >= 0 && t <= maxDist) return t;
  return null;
}

/** Ray-vs-vertical-cylinder hitbox for Caretaker torso/body. */
function rayIntersectsBody(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  bx: number,
  bz: number,
  minY: number,
  maxY: number,
  radius: number,
  maxDist: number,
): number | null {
  const a = dx * dx + dz * dz;
  const lx = ox - bx;
  const lz = oz - bz;
  if (a < 1e-6) return null;
  const b = 2 * (lx * dx + lz * dz);
  const c = lx * lx + lz * lz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0 || t > maxDist) return null;
  const hitY = oy + dy * t;
  if (hitY >= minY && hitY <= maxY) return t;
  return null;
}

/** Responsive portrait FOV controller (keeps framing wide on 360x800 portrait screens). */
function CameraSetup() {
  const {camera, size} = useThree();

  useEffect(() => {
    if (camera instanceof THREE.PerspectiveCamera) {
      const baseFov = getConfig('fov');
      const aspect = size.width / Math.max(1, size.height);
      camera.fov =
        aspect < 1
          ? Math.min(82, baseFov / Math.pow(Math.max(aspect, 0.45), 0.42))
          : baseFov;
      camera.updateProjectionMatrix();
    }
  }, [camera, size.width, size.height]);

  return null;
}

/** First-person 3D weapon viewmodel synced imperatively to camera in useFrame. */
function WeaponViewModel({
  weaponId,
  groupRef,
  muzzleFlashRef,
}: {
  weaponId: WeaponId;
  groupRef: React.RefObject<THREE.Group>;
  muzzleFlashRef: React.RefObject<THREE.Mesh>;
}) {
  const weapon = getEffectiveWeapon(weaponId);

  return (
    <group ref={groupRef}>
      {/* Grip */}
      <mesh position={[0, -0.09, 0.08]} rotation={[0.25, 0, 0]}>
        <boxGeometry args={[0.055, 0.14, 0.075]} />
        <meshStandardMaterial color="#1f1a24" roughness={0.85} />
      </mesh>
      {/* Main Receiver */}
      <mesh position={[0, 0, -0.04]}>
        <boxGeometry args={[0.068, 0.075, weapon.barrelLength * 0.72]} />
        <meshStandardMaterial
          color={weapon.bodyColor}
          metalness={0.55}
          roughness={0.38}
        />
      </mesh>
      {/* Barrel / Slide */}
      <mesh position={[0, 0.015, -weapon.barrelLength * 0.45]}>
        <boxGeometry args={[0.048, 0.048, weapon.barrelLength * 0.85]} />
        <meshStandardMaterial
          color={weapon.accentColor}
          metalness={0.7}
          roughness={0.28}
        />
      </mesh>
      {/* Glowing Rear Iron Sights */}
      <mesh position={[-0.018, 0.048, 0.04]}>
        <boxGeometry args={[0.01, 0.014, 0.014]} />
        <meshStandardMaterial
          color="#34d399"
          emissive="#10b981"
          emissiveIntensity={2.0}
        />
      </mesh>
      <mesh position={[0.018, 0.048, 0.04]}>
        <boxGeometry args={[0.01, 0.014, 0.014]} />
        <meshStandardMaterial
          color="#34d399"
          emissive="#10b981"
          emissiveIntensity={2.0}
        />
      </mesh>
      {/* Muzzle Flash */}
      <mesh
        ref={muzzleFlashRef}
        position={[0, 0.02, -weapon.barrelLength * 0.92]}
        visible={false}>
        <octahedronGeometry args={[0.09, 0]} />
        <meshBasicMaterial color="#ffe484" />
      </mesh>
    </group>
  );
}

/** Interactive ammo crates and medkits rendered cleanly across the mansion. */
function MansionPickups({
  pickupsRef,
}: {
  pickupsRef: MutableRefObject<PickupRuntime[]>;
}) {
  const meshRefs = useRef<(THREE.Group | null)[]>([]);

  useFrame(({clock}) => {
    const t = clock.getElapsedTime();
    const list = pickupsRef.current;
    for (let i = 0; i < list.length; i++) {
      const grp = meshRefs.current[i];
      if (!grp) continue;
      const item = list[i];
      grp.visible = item.available;
      if (item.available) {
        grp.position.y = 0.42 + Math.sin(t * 2.8 + i) * 0.09;
        grp.rotation.y = t * 1.1 + i;
      }
    }
  });

  return (
    <group>
      {PICKUP_SPAWNS.map((spawn, idx) => (
        <group
          key={spawn.id}
          ref={(el) => {
            meshRefs.current[idx] = el;
          }}
          position={[spawn.x, 0.42, spawn.z]}>
          {spawn.kind === 'ammo' ? (
            <>
              <mesh castShadow>
                <boxGeometry args={[0.56, 0.34, 0.38]} />
                <meshStandardMaterial
                  color="#6b4b22"
                  emissive="#d97706"
                  emissiveIntensity={0.45}
                  roughness={0.5}
                />
              </mesh>
              <mesh position={[0, 0.19, 0]}>
                <boxGeometry args={[0.42, 0.06, 0.24]} />
                <meshStandardMaterial
                  color="#fbbf24"
                  emissive="#f59e0b"
                  emissiveIntensity={1.6}
                />
              </mesh>
            </>
          ) : (
            <>
              <mesh castShadow>
                <boxGeometry args={[0.48, 0.36, 0.36]} />
                <meshStandardMaterial
                  color="#e2e8f0"
                  emissive="#10b981"
                  emissiveIntensity={0.4}
                  roughness={0.4}
                />
              </mesh>
              <mesh position={[0, 0.02, 0.19]}>
                <boxGeometry args={[0.22, 0.07, 0.04]} />
                <meshStandardMaterial
                  color="#10b981"
                  emissive="#10b981"
                  emissiveIntensity={1.8}
                />
              </mesh>
              <mesh position={[0, 0.02, 0.19]}>
                <boxGeometry args={[0.07, 0.22, 0.04]} />
                <meshStandardMaterial
                  color="#10b981"
                  emissive="#10b981"
                  emissiveIntensity={1.8}
                />
              </mesh>
            </>
          )}
        </group>
      ))}
    </group>
  );
}

interface SceneProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  inputRef: MutableRefObject<InputSnapshot>;
  touchRef: MutableRefObject<TouchState>;
  gameStateRef: MutableRefObject<GameState>;
  isPaused: boolean;
  equippedWeapon: WeaponId;
  upgrades: UpgradeState;
  adminFlags: AdminFlags;
  assistOn: boolean;
  sceneCommand: SceneCommand | null;
  onHudUpdate: (hud: HudTelemetry) => void;
  onRewardCoins: (coins: number, scoreDelta: number) => void;
  onLevelCleared: (level: number, bonusCoins: number, bonusScore: number) => void;
  onPlayerDefeated: () => void;
}

function Scene({
  gameState,
  inputRef,
  touchRef,
  gameStateRef,
  isPaused,
  equippedWeapon,
  upgrades,
  adminFlags,
  assistOn,
  sceneCommand,
  onHudUpdate,
  onRewardCoins,
  onLevelCleared,
  onPlayerDefeated,
}: SceneProps) {
  const {camera, gl} = useThree();
  const playerBodyRef = useRef<RapierRigidBody>(null);
  const playerLightRef = useRef<THREE.PointLight>(null);
  const bossGroupRef = useRef<THREE.Group>(null);
  const weaponGroupRef = useRef<THREE.Group>(null);
  const muzzleFlashRef = useRef<THREE.Mesh>(null);
  const sparksMeshRef = useRef<THREE.InstancedMesh>(null);
  const bossHitFlashRef = useRef(0);

  const [bossAnimState, setBossAnimState] = useState<
    'patrol' | 'chase' | 'attack' | 'defeated'
  >('patrol');
  const bossAnimRef = useRef<'patrol' | 'chase' | 'attack' | 'defeated'>(
    'patrol',
  );

  // Latest React props mirrored into refs for zero-stale useFrame access
  const upgradesRef = useRef(upgrades);
  upgradesRef.current = upgrades;
  const adminRef = useRef(adminFlags);
  adminRef.current = adminFlags;
  const assistRef = useRef(assistOn);
  assistRef.current = assistOn;
  const weaponIdRef = useRef(equippedWeapon);
  weaponIdRef.current = equippedWeapon;
  const pausedRef = useRef(isPaused);
  pausedRef.current = isPaused;

  const currentLevel = Math.max(1, gameState.level ?? 1);
  const initialMaxHp =
    getConfig('playerBaseHp') + upgrades.hpLevel * getConfig('hpPerUpgrade');
  const initialBossMaxHp =
    getConfig('bossBaseHp') + (currentLevel - 1) * getConfig('bossHpPerLevel');
  const initialWeapon = getEffectiveWeapon(equippedWeapon);
  const bossSpawn = BOSS_SPAWNS[(currentLevel - 1) % BOSS_SPAWNS.length];

  // Core mutable simulation state (strictly outside React state for 60 FPS smoothness)
  const simRef = useRef({
    yaw: -Math.PI * 0.48, // Face out of the bedroom toward doorway (+X)
    pitch: 0.04,
    wakeTime: 0,
    playerHp: initialMaxHp,
    playerMaxHp: initialMaxHp,
    magAmmo: initialWeapon.magSize,
    reserveAmmo: getConfig('startingReserveAmmo'),
    fireCooldown: 0,
    reloading: false,
    reloadTimer: 0,
    recoil: 0,
    muzzleTimer: 0,
    walkBob: 0,
    stepTimer: 0,
    vx: 0,
    vz: 0,
    autoFireCharge: 0,
    autoAimLocked: false,
    // Boss runtime
    bossX: bossSpawn[0],
    bossZ: bossSpawn[2],
    bossRotY: 0,
    bossHp: initialBossMaxHp,
    bossMaxHp: initialBossMaxHp,
    bossAlive: true,
    bossTargetWp: findNearestWaypoint(bossSpawn[0], bossSpawn[2]),
    bossAlertTimer: 0,
    bossLastKnownX: PLAYER_SPAWN[0],
    bossLastKnownZ: PLAYER_SPAWN[2],
    bossAttackCooldown: 1.0,
    bossStunTimer: 0,
    // Juice / feedback
    hitMarker: 'none' as 'none' | 'body' | 'head',
    hitMarkerTimer: 0,
    hitDamage: 0,
    damageFlash: 0,
    shakeTimer: 0,
    pickupMessage: '',
    pickupMessageTimer: 0,
    hudTimer: 0,
    levelCompletedSent: false,
    defeatSent: false,
    // Desktop extra inputs
    mouseDown: false,
    mouseDragging: false,
    mouseLookDx: 0,
    mouseLookDy: 0,
    lastMouseX: 0,
    lastMouseY: 0,
    wasFirePressed: false,
    reloadKeyQueued: false,
  });

  const pickupsRef = useRef<PickupRuntime[]>(
    PICKUP_SPAWNS.map((p) => ({
      ...p,
      available: true,
      respawnTimer: 0,
    })),
  );

  const sparksRef = useRef<SparkSlot[]>(
    Array.from({length: MAX_SPARKS}, () => ({
      active: false,
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.3,
      isHeadshot: false,
    })),
  );

  const spawnSparks = useCallback(
    (x: number, y: number, z: number, count: number, isHeadshot: boolean) => {
      const pool = sparksRef.current;
      let spawned = 0;
      for (let i = 0; i < pool.length && spawned < count; i++) {
        if (!pool[i].active) {
          const s = pool[i];
          s.active = true;
          s.x = x;
          s.y = y;
          s.z = z;
          const ang = Math.random() * Math.PI * 2;
          const spd = (isHeadshot ? 3.8 : 2.5) * (0.4 + Math.random() * 0.8);
          s.vx = Math.cos(ang) * spd;
          s.vy = 1.0 + Math.random() * 2.8;
          s.vz = Math.sin(ang) * spd;
          s.maxLife = isHeadshot ? 0.36 : 0.24;
          s.life = s.maxLife;
          s.isHeadshot = isHeadshot;
          spawned++;
        }
      }
    },
    [],
  );

  // Sync playerMaxHp whenever hpLevel changes
  useEffect(() => {
    const newMax =
      getConfig('playerBaseHp') + upgrades.hpLevel * getConfig('hpPerUpgrade');
    simRef.current.playerMaxHp = newMax;
    if (simRef.current.playerHp > newMax) {
      simRef.current.playerHp = newMax;
    }
  }, [upgrades.hpLevel]);

  // Process discrete commands from App.tsx (Shop, Upgrades, Admin Panel)
  const lastCommandIdRef = useRef<number>(0);
  useEffect(() => {
    if (!sceneCommand || sceneCommand.id === lastCommandIdRef.current) return;
    lastCommandIdRef.current = sceneCommand.id;
    const sim = simRef.current;

    if (sceneCommand.type === 'APPLY_HP_UPGRADE') {
      const newMax =
        getConfig('playerBaseHp') +
        upgradesRef.current.hpLevel * getConfig('hpPerUpgrade');
      sim.playerMaxHp = newMax;
      sim.playerHp = Math.min(newMax, sim.playerHp + (sceneCommand.hpBonus ?? 20));
    } else if (sceneCommand.type === 'HEAL_FULL') {
      sim.playerHp = sim.playerMaxHp;
      sim.pickupMessage = 'Полное здоровье восстановлено';
      sim.pickupMessageTimer = 2.0;
    } else if (sceneCommand.type === 'REFILL_AMMO') {
      const w = getEffectiveWeapon(weaponIdRef.current);
      sim.magAmmo = w.magSize;
      sim.reserveAmmo = getConfig('maxReserveAmmo');
      sim.reloading = false;
      sim.pickupMessage = 'Боезапас пополнен до максимума';
      sim.pickupMessageTimer = 2.0;
    } else if (sceneCommand.type === 'SWITCH_WEAPON' && sceneCommand.weaponId) {
      const w = getEffectiveWeapon(sceneCommand.weaponId);
      sim.magAmmo = w.magSize;
      sim.reloading = false;
      sim.reloadTimer = 0;
      sim.fireCooldown = 0.15;
    } else if (sceneCommand.type === 'RELOAD') {
      sim.reloadKeyQueued = true;
    } else if (sceneCommand.type === 'KILL_BOSS' && sim.bossAlive) {
      sim.bossHp = 0;
      sim.bossAlive = false;
      bossAnimRef.current = 'defeated';
      setBossAnimState('defeated');
      if (!sim.levelCompletedSent) {
        sim.levelCompletedSent = true;
        gameAudio.playLevelUpStinger();
        const lvl = Math.max(1, gameStateRef.current.level ?? 1);
        onLevelCleared(lvl, 120 + lvl * 45, 250 + lvl * 100);
      }
    }
  }, [sceneCommand, gameStateRef, onLevelCleared]);

  // Desktop mouse look (PointerLock + drag-to-look fallback) & R key for reload
  useEffect(() => {
    const dom = gl.domElement;

    const onMouseDown = (e: MouseEvent) => {
      if (pausedRef.current || gameStateRef.current.status !== 'PLAYING') return;
      if (e.button !== 0) return;
      simRef.current.mouseDown = true;
      simRef.current.mouseDragging = true;
      simRef.current.lastMouseX = e.clientX;
      simRef.current.lastMouseY = e.clientY;
      // Request pointer lock on desktop canvas click for crisp FPS aim
      if (
        !touchRef.current.usingTouch &&
        document.pointerLockElement !== dom &&
        typeof dom.requestPointerLock === 'function'
      ) {
        Promise.resolve(dom.requestPointerLock()).catch(() => {});
      }
    };

    const onMouseUp = () => {
      simRef.current.mouseDown = false;
      simRef.current.mouseDragging = false;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (pausedRef.current || gameStateRef.current.status !== 'PLAYING') return;
      if (document.pointerLockElement === dom) {
        simRef.current.mouseLookDx += e.movementX;
        simRef.current.mouseLookDy += e.movementY;
      } else if (simRef.current.mouseDragging) {
        const dx = e.clientX - simRef.current.lastMouseX;
        const dy = e.clientY - simRef.current.lastMouseY;
        simRef.current.lastMouseX = e.clientX;
        simRef.current.lastMouseY = e.clientY;
        simRef.current.mouseLookDx += dx * 1.4;
        simRef.current.mouseLookDy += dy * 1.4;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (pausedRef.current || gameStateRef.current.status !== 'PLAYING') return;
      if (e.code === 'KeyR' || e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') {
        simRef.current.reloadKeyQueued = true;
      }
    };

    const onBlur = () => {
      simRef.current.mouseDown = false;
      simRef.current.mouseDragging = false;
    };

    dom.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onBlur);

    return () => {
      dom.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onBlur);
      if (document.pointerLockElement === dom && document.exitPointerLock) {
        try {
          document.exitPointerLock();
        } catch {
          // Ignore exitPointerLock errors
        }
      }
    };
  }, [gl, gameStateRef, touchRef]);

  // Release pointer lock whenever a modal/pause screen opens
  useEffect(() => {
    if (
      (isPaused || gameState.status !== 'PLAYING') &&
      document.pointerLockElement &&
      document.exitPointerLock
    ) {
      try {
        document.exitPointerLock();
      } catch {
        // Ignore
      }
    }
  }, [isPaused, gameState.status]);

  // Main 60Hz FPS simulation loop
  useFrame((_, rawDelta) => {
    if (pausedRef.current || gameStateRef.current.status !== 'PLAYING') return;
    const body = playerBodyRef.current;
    if (!body || !isBodyAlive(body)) return;

    const dt = Math.min(rawDelta, 0.1);
    const sim = simRef.current;
    const t = touchRef.current;
    const actions = inputRef.current?.actions;
    const weapon = getEffectiveWeapon(weaponIdRef.current);
    const upg = upgradesRef.current;
    const admin = adminRef.current;
    const extraAssist = assistRef.current;
    const lvl = Math.max(1, gameStateRef.current.level ?? 1);

    // 1. Bed Wake-Up / Launch Grace Beat (1.5s)
    sim.wakeTime += dt;
    const wakeProgress = Math.min(1, sim.wakeTime / 1.35);
    const wakeEase = 1 - Math.pow(1 - wakeProgress, 3);
    const inLaunchGrace = sim.wakeTime < 1.65;

    // 2. Camera Look (Mouse + Touch Right-Half Drag)
    const mouseSens = getConfig('mouseLookSensitivity');
    const touchSens = getConfig('touchLookSensitivity');

    if (sim.mouseLookDx !== 0 || sim.mouseLookDy !== 0) {
      sim.yaw -= sim.mouseLookDx * mouseSens;
      sim.pitch -= sim.mouseLookDy * mouseSens;
      sim.mouseLookDx = 0;
      sim.mouseLookDy = 0;
    }
    if (t.lookDeltaX !== 0 || t.lookDeltaY !== 0) {
      sim.yaw -= t.lookDeltaX * touchSens;
      sim.pitch -= t.lookDeltaY * touchSens;
      t.lookDeltaX = 0;
      t.lookDeltaY = 0;
    }
    sim.pitch = THREE.MathUtils.clamp(sim.pitch, -1.05, 1.05);

    // 3. Player Movement (Keyboard WASD/Arrows + Analog FloatingStick)
    const pTrans = body.translation();
    let moveX = 0;
    let moveZ = 0;

    if (!inLaunchGrace || sim.wakeTime > 0.6) {
      if (actions) {
        if (actions.left) moveX -= 1;
        if (actions.right) moveX += 1;
        if (actions.up) moveZ -= 1; // -Z is forward
        if (actions.down) moveZ += 1;
      }
      if (t.stickActive) {
        const shaped = shapeStick(
          t.stickX,
          t.stickY,
          getConfig('touchDeadZone'),
          getConfig('touchSteerExpo'),
        );
        moveX += shaped.x;
        moveZ += shaped.y;
      }
    }

    const moveMag = Math.hypot(moveX, moveZ);
    if (moveMag > 1) {
      moveX /= moveMag;
      moveZ /= moveMag;
    }

    // Rotate input vector by player camera yaw (-Z forward convention)
    const sinY = Math.sin(sim.yaw);
    const cosY = Math.cos(sim.yaw);
    const worldDirX = -sinY * -moveZ + cosY * moveX;
    const worldDirZ = -cosY * -moveZ - sinY * moveX;

    const moveSpeed = getConfig('playerMoveSpeed');
    const targetVx = worldDirX * moveSpeed;
    const targetVz = worldDirZ * moveSpeed;
    const accelRate =
      moveMag > 0.05 ? getConfig('steerRate') : getConfig('steerReturnRate');

    sim.vx = approach(sim.vx, targetVx, accelRate, dt);
    sim.vz = approach(sim.vz, targetVz, accelRate, dt);

    const curVel = body.linvel();
    body.setLinvel(toVec3({x: sim.vx, y: curVel.y, z: sim.vz}), true);

    // Walk bob & wooden floorboards footsteps
    const horizSpeed = Math.hypot(sim.vx, sim.vz);
    if (horizSpeed > 0.6) {
      sim.walkBob += dt * horizSpeed * 1.45;
      sim.stepTimer -= dt;
      if (sim.stepTimer <= 0) {
        sim.stepTimer = 0.44;
        gameAudio.playFootstepWood();
      }
    }

    // Sync camera to player eye position (with smooth rise from bed)
    const eyeY = THREE.MathUtils.lerp(1.02, 1.65, wakeEase);
    const bobY = Math.sin(sim.walkBob) * 0.032 * Math.min(1, horizSpeed / 5);
    const shakeAmt =
      sim.shakeTimer > 0 ? Math.sin(sim.wakeTime * 65) * 0.045 * sim.shakeTimer : 0;
    if (sim.shakeTimer > 0) sim.shakeTimer = Math.max(0, sim.shakeTimer - dt * 4);

    camera.position.set(pTrans.x + shakeAmt, pTrans.y + eyeY + bobY, pTrans.z);
    camera.rotation.order = 'YXZ';

    // 4. Auto-Aim (Автоприцельность Lv 0..5 + Touch Ergonomic Aim Assist)
    const bossHeadX = sim.bossX;
    const bossHeadY = 1.78;
    const bossHeadZ = sim.bossZ;
    const bossDist = Math.hypot(
      bossHeadX - camera.position.x,
      bossHeadZ - camera.position.z,
    );
    const bossVisible =
      sim.bossAlive &&
      hasLineOfSight(
        camera.position.x,
        camera.position.y,
        camera.position.z,
        bossHeadX,
        bossHeadY,
        bossHeadZ,
      );

    sim.autoAimLocked = false;
    let aimOnBoss = false;

    if (sim.bossAlive && bossVisible && !inLaunchGrace) {
      _toTarget.set(
        bossHeadX - camera.position.x,
        bossHeadY - camera.position.y,
        bossHeadZ - camera.position.z,
      );
      const dist3D = _toTarget.length();
      if (dist3D > 0.2) {
        _toTarget.divideScalar(dist3D);
        _camForward.set(
          -Math.sin(sim.yaw) * Math.cos(sim.pitch),
          Math.sin(sim.pitch),
          -Math.cos(sim.yaw) * Math.cos(sim.pitch),
        );
        const dot = THREE.MathUtils.clamp(_camForward.dot(_toTarget), -1, 1);
        const angleDeg = THREE.MathUtils.radToDeg(Math.acos(dot));

        // Combine character upgrade Auto-Aim with subtle ergonomic touch aim-assist
        const upgradeCone = AUTO_AIM_CONE_DEGS[upg.autoAimLevel] ?? 0;
        const touchCone = t.usingTouch ? getConfig('aimAssistDegrees') : 0;
        const effectiveCone = Math.max(upgradeCone, touchCone);
        const pullRate =
          upg.autoAimLevel > 0
            ? AUTO_AIM_PULL_RATES[upg.autoAimLevel]
            : t.usingTouch
              ? 1.5
              : 0;

        if (effectiveCone > 0 && angleDeg <= effectiveCone) {
          sim.autoAimLocked = true;
          const desiredYaw = Math.atan2(
            -(bossHeadX - camera.position.x),
            -(bossHeadZ - camera.position.z),
          );
          const horizDist = Math.max(
            0.1,
            Math.hypot(
              bossHeadX - camera.position.x,
              bossHeadZ - camera.position.z,
            ),
          );
          const desiredPitch = Math.atan2(
            bossHeadY - camera.position.y,
            horizDist,
          );

          const yawDiff =
            THREE.MathUtils.euclideanModulo(
              desiredYaw - sim.yaw + Math.PI,
              Math.PI * 2,
            ) - Math.PI;
          const pitchDiff = desiredPitch - sim.pitch;
          const blend = 1 - Math.exp(-pullRate * dt);
          sim.yaw += yawDiff * blend;
          sim.pitch = THREE.MathUtils.clamp(
            sim.pitch + pitchDiff * blend,
            -1.05,
            1.05,
          );
        }

        // Check if crosshair is aimed at Caretaker (for Auto-Fire)
        const lockAngleLimit = extraAssist ? 9.5 : 7.0;
        if (angleDeg <= lockAngleLimit) {
          aimOnBoss = true;
        }
      }
    }

    // Apply final camera Euler with wake-up roll + recoil pitch kick
    const wakeRoll = (1 - wakeEase) * 0.34;
    camera.rotation.set(
      THREE.MathUtils.clamp(sim.pitch + sim.recoil * 0.45, -1.1, 1.1),
      sim.yaw,
      wakeRoll,
    );

    if (playerLightRef.current) {
      playerLightRef.current.position.set(
        camera.position.x,
        camera.position.y + 0.15,
        camera.position.z,
      );
    }

    // 5. Reload Logic (R key, Touch Reload tap, or auto-reload on empty)
    if (sim.recoil > 0) sim.recoil = Math.max(0, sim.recoil - dt * 4.5);
    if (sim.muzzleTimer > 0) {
      sim.muzzleTimer -= dt;
      if (muzzleFlashRef.current) {
        muzzleFlashRef.current.visible = sim.muzzleTimer > 0;
        muzzleFlashRef.current.rotation.z += dt * 35;
      }
    }
    if (sim.fireCooldown > 0) sim.fireCooldown = Math.max(0, sim.fireCooldown - dt);

    const wantsReload =
      sim.reloadKeyQueued || (t.taps.reload ?? 0) > 0;
    sim.reloadKeyQueued = false;
    if ((t.taps.reload ?? 0) > 0) t.taps.reload = 0;

    if (
      wantsReload &&
      !sim.reloading &&
      sim.magAmmo < weapon.magSize &&
      (admin.infiniteAmmo || sim.reserveAmmo > 0)
    ) {
      sim.reloading = true;
      sim.reloadTimer = weapon.reloadDuration;
      gameAudio.playCrispClick();
    }

    if (sim.reloading) {
      sim.reloadTimer -= dt;
      if (sim.reloadTimer <= 0) {
        sim.reloading = false;
        if (admin.infiniteAmmo) {
          sim.magAmmo = weapon.magSize;
        } else {
          const needed = weapon.magSize - sim.magAmmo;
          const loaded = Math.min(needed, sim.reserveAmmo);
          sim.magAmmo += loaded;
          sim.reserveAmmo -= loaded;
        }
        gameAudio.playConfirmSelect();
      }
    }

    // 6. Firing + Auto-Fire (Автострельба Lv 1..5)
    let autoFireTriggered = false;
    if (upg.autoFireLevel > 0 && aimOnBoss && !sim.reloading && sim.bossAlive) {
      const delay = AUTO_FIRE_DELAYS[upg.autoFireLevel] ?? 0.6;
      sim.autoFireCharge = Math.min(1, sim.autoFireCharge + dt / delay);
      if (sim.autoFireCharge >= 1 && sim.fireCooldown <= 0) {
        autoFireTriggered = true;
        sim.autoFireCharge = 0;
      }
    } else {
      sim.autoFireCharge = Math.max(0, sim.autoFireCharge - dt * 2.5);
    }

    const manualFireHeld =
      sim.mouseDown ||
      Boolean(actions?.confirm) ||
      Boolean(t.held.fire);
    const manualTap = (t.taps.fire ?? 0) > 0;
    if (manualTap) t.taps.fire = 0;

    const triggerManual = weapon.autoFireCapable
      ? manualFireHeld || manualTap
      : (manualFireHeld && !sim.wasFirePressed) || manualTap;
    sim.wasFirePressed = manualFireHeld;

    if (
      !inLaunchGrace &&
      (triggerManual || autoFireTriggered) &&
      !sim.reloading &&
      sim.fireCooldown <= 0
    ) {
      if (sim.magAmmo > 0 || admin.infiniteAmmo) {
        if (!admin.infiniteAmmo) {
          sim.magAmmo = Math.max(0, sim.magAmmo - 1);
        }
        sim.fireCooldown = weapon.fireInterval;
        sim.recoil = weapon.recoilKick;
        sim.muzzleTimer = 0.055;
        if (muzzleFlashRef.current) muzzleFlashRef.current.visible = true;
        gameAudio.playGunshotBlast();

        // Gunshots alert the Caretaker (hearing range grows with level)
        const hearRange = 14 + lvl * 3.5;
        if (bossDist <= hearRange) {
          sim.bossAlertTimer = 6 + lvl * 0.8;
          sim.bossLastKnownX = pTrans.x;
          sim.bossLastKnownZ = pTrans.z;
        }

        // Hitscan Raycast: Check walls first, then Head sphere vs Body cylinder
        camera.getWorldDirection(_rayDir);
        const maxRange = 45;
        let wallDist = maxRange;
        for (let i = 0; i < MANSION_WALLS.length; i++) {
          const box = MANSION_WALLS[i];
          if (box.kind === 'furniture' && box.h < 1.25) continue;
          const hitD = rayIntersectsBox(
            camera.position.x,
            camera.position.y,
            camera.position.z,
            _rayDir.x,
            _rayDir.y,
            _rayDir.z,
            box,
            wallDist,
          );
          if (hitD !== null && hitD < wallDist) {
            wallDist = hitD;
          }
        }

        const headRadius = extraAssist || t.usingTouch ? 0.36 : 0.31;
        const headHitT = sim.bossAlive
          ? rayIntersectsSphere(
              camera.position.x,
              camera.position.y,
              camera.position.z,
              _rayDir.x,
              _rayDir.y,
              _rayDir.z,
              sim.bossX,
              1.78,
              sim.bossZ,
              headRadius,
              wallDist,
            )
          : null;

        const bodyHitT = sim.bossAlive
          ? rayIntersectsBody(
              camera.position.x,
              camera.position.y,
              camera.position.z,
              _rayDir.x,
              _rayDir.y,
              _rayDir.z,
              sim.bossX,
              sim.bossZ,
              0.08,
              1.56,
              0.48,
              wallDist,
            )
          : null;

        if (headHitT !== null && (bodyHitT === null || headHitT <= bodyHitT + 0.25)) {
          // HEADSHOT!
          const dmg = weapon.headDamage;
          sim.bossHp = Math.max(0, sim.bossHp - dmg);
          bossHitFlashRef.current = 1.0;
          sim.hitMarker = 'head';
          sim.hitDamage = dmg;
          sim.hitMarkerTimer = 0.45;
          sim.bossAlertTimer = 10;
          sim.bossLastKnownX = pTrans.x;
          sim.bossLastKnownZ = pTrans.z;
          sim.bossStunTimer = 0.14;
          gameAudio.playCoinPickup();
          spawnSparks(
            camera.position.x + _rayDir.x * headHitT,
            camera.position.y + _rayDir.y * headHitT,
            camera.position.z + _rayDir.z * headHitT,
            14,
            true,
          );
          onRewardCoins(15, 40);
        } else if (bodyHitT !== null) {
          // BODY SHOT!
          const dmg = weapon.bodyDamage;
          sim.bossHp = Math.max(0, sim.bossHp - dmg);
          bossHitFlashRef.current = 0.7;
          sim.hitMarker = 'body';
          sim.hitDamage = dmg;
          sim.hitMarkerTimer = 0.35;
          sim.bossAlertTimer = 9;
          sim.bossLastKnownX = pTrans.x;
          sim.bossLastKnownZ = pTrans.z;
          gameAudio.playMeleePunch();
          spawnSparks(
            camera.position.x + _rayDir.x * bodyHitT,
            camera.position.y + _rayDir.y * bodyHitT,
            camera.position.z + _rayDir.z * bodyHitT,
            8,
            false,
          );
          onRewardCoins(6, 15);
        } else if (wallDist < maxRange) {
          spawnSparks(
            camera.position.x + _rayDir.x * wallDist,
            camera.position.y + _rayDir.y * wallDist,
            camera.position.z + _rayDir.z * wallDist,
            5,
            false,
          );
        }

        // Check Boss Defeated!
        if (sim.bossAlive && sim.bossHp <= 0) {
          sim.bossAlive = false;
          bossAnimRef.current = 'defeated';
          setBossAnimState('defeated');
          if (!sim.levelCompletedSent) {
            sim.levelCompletedSent = true;
            gameAudio.playLevelUpStinger();
            const bonusCoins = 100 + lvl * 45;
            const bonusScore = 250 + lvl * 100;
            onLevelCleared(lvl, bonusCoins, bonusScore);
          }
        }

        // Auto-reload if magazine hits 0 and reserve ammo remains
        if (sim.magAmmo === 0 && !admin.infiniteAmmo && sim.reserveAmmo > 0) {
          sim.reloading = true;
          sim.reloadTimer = weapon.reloadDuration;
        }
      } else {
        // Empty click
        sim.fireCooldown = 0.25;
        gameAudio.playCrispClick();
        if (sim.reserveAmmo > 0) {
          sim.reloading = true;
          sim.reloadTimer = weapon.reloadDuration;
        } else {
          sim.pickupMessage = 'Нет патронов! Ищите ящики в комнатах';
          sim.pickupMessageTimer = 1.8;
        }
      }
    }

    // 7. Position First-Person Weapon ViewModel cleanly in camera space
    if (weaponGroupRef.current) {
      const reloadTilt = sim.reloading
        ? Math.sin((1 - sim.reloadTimer / weapon.reloadDuration) * Math.PI) * 0.55
        : 0;
      const bobX = Math.cos(sim.walkBob * 0.5) * 0.014 * Math.min(1, horizSpeed / 5);
      const bobGunY = Math.abs(Math.sin(sim.walkBob)) * 0.015 * Math.min(1, horizSpeed / 5);
      _gunOffset
        .set(0.24 + bobX, -0.22 - bobGunY - reloadTilt * 0.14, -0.42 + sim.recoil * 0.45)
        .applyQuaternion(camera.quaternion);
      weaponGroupRef.current.position.copy(camera.position).add(_gunOffset);
      _gunEuler.set(sim.recoil * 1.1 - reloadTilt * 0.85, 0, reloadTilt * 0.4);
      _gunQuat.setFromEuler(_gunEuler);
      weaponGroupRef.current.quaternion.copy(camera.quaternion).multiply(_gunQuat);
    }

    // 8. Pickups Collection & Respawn (Ammo capped strictly at maxReserveAmmo = 60!)
    const maxReserve = getConfig('maxReserveAmmo');
    const pickupRad = extraAssist ? 2.25 : 1.75;
    const pickupList = pickupsRef.current;
    for (let i = 0; i < pickupList.length; i++) {
      const p = pickupList[i];
      if (!p.available) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) {
          p.available = true;
        }
        continue;
      }
      const d = Math.hypot(pTrans.x - p.x, pTrans.z - p.z);
      if (d <= pickupRad) {
        if (p.kind === 'ammo') {
          if (sim.reserveAmmo < maxReserve) {
            const added = Math.min(
              getConfig('ammoCrateAmount'),
              maxReserve - sim.reserveAmmo,
            );
            sim.reserveAmmo += added;
            p.available = false;
            p.respawnTimer = 15;
            gameAudio.playCoinPickup();
            sim.pickupMessage = `+${added} патронов (${sim.reserveAmmo}/${maxReserve})`;
            sim.pickupMessageTimer = 2.0;
          }
        } else if (p.kind === 'medkit') {
          if (sim.playerHp < sim.playerMaxHp) {
            const healed = Math.min(35, sim.playerMaxHp - sim.playerHp);
            sim.playerHp += healed;
            p.available = false;
            p.respawnTimer = 22;
            gameAudio.playPowerupChime();
            sim.pickupMessage = `+${Math.round(healed)} ХП (Аптечка)`;
            sim.pickupMessageTimer = 2.0;
          }
        }
      }
    }

    // 9. Smart Caretaker AI Navigation & Attacks (gets smarter & faster per level)
    if (sim.bossAlive && bossGroupRef.current) {
      if (sim.bossStunTimer > 0) sim.bossStunTimer -= dt;
      if (sim.bossAlertTimer > 0) sim.bossAlertTimer -= dt;
      if (sim.bossAttackCooldown > 0) sim.bossAttackCooldown -= dt;

      // Detection: sees player with line of sight or senses nearby footsteps
      const senseDist = 5.5 + lvl * 1.1;
      if (bossVisible || bossDist < senseDist) {
        sim.bossAlertTimer = Math.max(sim.bossAlertTimer, 5 + lvl * 0.9);
        sim.bossLastKnownX = pTrans.x;
        sim.bossLastKnownZ = pTrans.z;
      }

      // Compute smart movement target
      let moveTargetX = sim.bossX;
      let moveTargetZ = sim.bossZ;
      let nextAnim: 'patrol' | 'chase' | 'attack' | 'defeated' = 'patrol';

      const enraged = lvl >= 4 && sim.bossHp < sim.bossMaxHp * 0.5;
      const assistSpeedFactor = extraAssist ? 0.84 : 1.0;
      const levelSpeed =
        (getConfig('bossBaseSpeed') + (lvl - 1) * 0.25) *
        (enraged ? 1.16 : 1.0) *
        assistSpeedFactor;

      if (!inLaunchGrace && sim.bossStunTimer <= 0) {
        if (bossVisible && bossDist < 26) {
          // Direct pursuit when in sight
          moveTargetX = pTrans.x;
          moveTargetZ = pTrans.z;
          nextAnim = bossDist <= 2.15 ? 'attack' : 'chase';
        } else if (sim.bossAlertTimer > 0 || lvl >= 3) {
          // On higher levels (3+), Caretaker actively hunts player through rooms using BFS waypoints
          const bossWp = findNearestWaypoint(sim.bossX, sim.bossZ);
          const goalX = lvl >= 5 ? pTrans.x : sim.bossLastKnownX;
          const goalZ = lvl >= 5 ? pTrans.z : sim.bossLastKnownZ;
          const goalWp = findNearestWaypoint(goalX, goalZ);
          const stepWp = findNextWaypointStep(bossWp, goalWp);
          moveTargetX = MANSION_WAYPOINTS[stepWp].x;
          moveTargetZ = MANSION_WAYPOINTS[stepWp].z;
          nextAnim = 'chase';
        } else {
          // Patrol waypoints across the mansion
          const wp = MANSION_WAYPOINTS[sim.bossTargetWp];
          if (Math.hypot(wp.x - sim.bossX, wp.z - sim.bossZ) < 1.3) {
            const nbs = wp.neighbors;
            sim.bossTargetWp = nbs[Math.floor(Math.random() * nbs.length)];
          }
          moveTargetX = MANSION_WAYPOINTS[sim.bossTargetWp].x;
          moveTargetZ = MANSION_WAYPOINTS[sim.bossTargetWp].z;
          nextAnim = 'patrol';
        }

        const dx = moveTargetX - sim.bossX;
        const dz = moveTargetZ - sim.bossZ;
        const distToGoal = Math.hypot(dx, dz);
        const speed = nextAnim === 'patrol' ? levelSpeed * 0.72 : levelSpeed;

        if (distToGoal > 0.35 && bossDist > 1.45) {
          const stepX = (dx / distToGoal) * speed * dt;
          const stepZ = (dz / distToGoal) * speed * dt;

          // Simple wall slide collision check against MANSION_WALLS so Caretaker never clips walls
          const canStand = (nx: number, nz: number): boolean => {
            const rad = 0.55;
            if (Math.abs(nx) > 21.1 || Math.abs(nz) > 21.1) return false;
            for (let i = 0; i < MANSION_WALLS.length; i++) {
              const b = MANSION_WALLS[i];
              if (
                nx > b.x - b.w * 0.5 - rad &&
                nx < b.x + b.w * 0.5 + rad &&
                nz > b.z - b.d * 0.5 - rad &&
                nz < b.z + b.d * 0.5 + rad
              ) {
                return false;
              }
            }
            return true;
          };

          if (canStand(sim.bossX + stepX, sim.bossZ + stepZ)) {
            sim.bossX += stepX;
            sim.bossZ += stepZ;
          } else if (canStand(sim.bossX + stepX, sim.bossZ)) {
            sim.bossX += stepX;
          } else if (canStand(sim.bossX, sim.bossZ + stepZ)) {
            sim.bossZ += stepZ;
          }

          // Model faces -Z -> Math.atan2(-dx, -dz)
          const targetRot = Math.atan2(-dx, -dz);
          const diff =
            THREE.MathUtils.euclideanModulo(
              targetRot - sim.bossRotY + Math.PI,
              Math.PI * 2,
            ) - Math.PI;
          sim.bossRotY += THREE.MathUtils.clamp(diff, -7 * dt, 7 * dt);
        }

        // Melee Attack on Player
        if (bossDist <= 2.15 && sim.bossAttackCooldown <= 0) {
          nextAnim = 'attack';
          sim.bossAttackCooldown =
            Math.max(0.65, 1.25 - lvl * 0.05) * (extraAssist ? 1.25 : 1.0);
          if (!admin.godMode) {
            const dmg = getConfig('bossBaseDamage') + (lvl - 1) * 2;
            sim.playerHp = Math.max(0, sim.playerHp - dmg);
            sim.damageFlash = 1.0;
            sim.shakeTimer = 1.0;
            gameAudio.playMeleePunch();
            if (sim.playerHp <= 0 && !sim.defeatSent) {
              sim.defeatSent = true;
              onPlayerDefeated();
            }
          }
        }
      }

      bossGroupRef.current.position.set(sim.bossX, 0, sim.bossZ);
      bossGroupRef.current.rotation.y = sim.bossRotY;

      if (nextAnim !== bossAnimRef.current) {
        bossAnimRef.current = nextAnim;
        setBossAnimState(nextAnim);
      }
    } else if (!sim.bossAlive && bossGroupRef.current) {
      // Smoothly sink/fade fallen Caretaker
      bossGroupRef.current.position.y = approach(
        bossGroupRef.current.position.y,
        -2.2,
        3.5,
        dt,
      );
    }

    // 10. Update Instanced Impact Sparks (zero allocation)
    if (sparksMeshRef.current) {
      const pool = sparksRef.current;
      for (let i = 0; i < pool.length; i++) {
        const s = pool[i];
        if (!s.active) {
          _sparkDummy.position.set(0, -50, 0);
          _sparkDummy.scale.setScalar(0.001);
          _sparkDummy.updateMatrix();
          sparksMeshRef.current.setMatrixAt(i, _sparkDummy.matrix);
          continue;
        }
        s.life -= dt;
        if (s.life <= 0) {
          s.active = false;
          _sparkDummy.position.set(0, -50, 0);
          _sparkDummy.scale.setScalar(0.001);
          _sparkDummy.updateMatrix();
          sparksMeshRef.current.setMatrixAt(i, _sparkDummy.matrix);
          continue;
        }
        s.vy -= 9.5 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        const frac = s.life / s.maxLife;
        _sparkDummy.position.set(s.x, s.y, s.z);
        _sparkDummy.scale.setScalar(frac * (s.isHeadshot ? 0.14 : 0.09));
        _sparkDummy.updateMatrix();
        sparksMeshRef.current.setMatrixAt(i, _sparkDummy.matrix);
        _sparkColor.set(s.isHeadshot ? '#fbbf24' : '#ff4d4f');
        sparksMeshRef.current.setColorAt(i, _sparkColor);
      }
      sparksMeshRef.current.instanceMatrix.needsUpdate = true;
      if (sparksMeshRef.current.instanceColor) {
        sparksMeshRef.current.instanceColor.needsUpdate = true;
      }
    }

    // 11. Decay HUD timers & push throttled telemetry (~15 Hz)
    if (sim.hitMarkerTimer > 0) {
      sim.hitMarkerTimer -= dt;
      if (sim.hitMarkerTimer <= 0) sim.hitMarker = 'none';
    }
    if (sim.damageFlash > 0) sim.damageFlash = Math.max(0, sim.damageFlash - dt * 2.2);
    if (sim.pickupMessageTimer > 0) {
      sim.pickupMessageTimer -= dt;
      if (sim.pickupMessageTimer <= 0) sim.pickupMessage = '';
    }

    sim.hudTimer -= dt;
    if (sim.hudTimer <= 0) {
      sim.hudTimer = 0.065;
      // Bearing angle to Caretaker relative to player forward (-Z)
      const angleToBoss = Math.atan2(
        -(sim.bossX - pTrans.x),
        -(sim.bossZ - pTrans.z),
      );
      const relRad =
        THREE.MathUtils.euclideanModulo(
          angleToBoss - sim.yaw + Math.PI,
          Math.PI * 2,
        ) - Math.PI;
      const bearingDeg = -THREE.MathUtils.radToDeg(relRad);

      let countdown = '';
      if (sim.wakeTime < 0.55) countdown = 'ПРОБУЖДЕНИЕ...';
      else if (sim.wakeTime < 1.1) countdown = 'ПРИГОТОВЬСЯ';
      else if (sim.wakeTime < 1.65) countdown = 'В БОЙ!';

      onHudUpdate({
        playerHp: Math.ceil(sim.playerHp),
        playerMaxHp: sim.playerMaxHp,
        bossHp: Math.ceil(sim.bossHp),
        bossMaxHp: sim.bossMaxHp,
        magAmmo: sim.magAmmo,
        magSize: weapon.magSize,
        reserveAmmo: sim.reserveAmmo,
        maxReserveAmmo: maxReserve,
        reloading: sim.reloading,
        reloadProgress: sim.reloading
          ? 1 - sim.reloadTimer / weapon.reloadDuration
          : 0,
        bossDistance: Math.round(bossDist),
        bossBearingDeg: Math.round(bearingDeg),
        bossVisible,
        autoAimLocked: sim.autoAimLocked,
        autoFireCharge: sim.autoFireCharge,
        hitMarker: sim.hitMarker,
        hitDamage: sim.hitDamage,
        damageFlash: sim.damageFlash,
        pickupMessage: sim.pickupMessage,
        roomName: getRoomName(pTrans.x, pTrans.z),
        wakingUp: wakeProgress < 0.98,
        launchCountdown: countdown,
      });
    }
  });

  return (
    <group>
      {/* Large Multi-Room Mansion */}
      <MansionEnvironment />

      {/* Interactive Ammo Crates & Medkits */}
      <MansionPickups pickupsRef={pickupsRef} />

      {/* Player Physics Capsule (starts beside Wake-Up Bed in Bedroom) */}
      <RigidBody
        ref={playerBodyRef}
        colliders={false}
        mass={1}
        type="dynamic"
        position={PLAYER_SPAWN}
        linearDamping={0}
        lockRotations
        name="player">
        <CapsuleCollider args={[0.45, 0.36]} position={[0, 0.81, 0]} friction={0} />
      </RigidBody>

      {/* Player Lantern Aura PointLight (guarantees crisp visibility in every room) */}
      <pointLight
        ref={playerLightRef}
        color="#ffe1b0"
        intensity={36}
        distance={15}
        decay={1.25}
        castShadow={false}
      />

      {/* First-Person 3D Weapon Viewmodel */}
      <WeaponViewModel
        weaponId={equippedWeapon}
        groupRef={weaponGroupRef}
        muzzleFlashRef={muzzleFlashRef}
      />

      {/* The Caretaker Boss («Смотрительница») */}
      <CaretakerModel
        ref={bossGroupRef}
        animState={bossAnimState}
        hitFlashRef={bossHitFlashRef}
        level={currentLevel}
      />

      {/* Instanced Impact Spark Pool */}
      <instancedMesh
        ref={sparksMeshRef}
        args={[undefined, undefined, MAX_SPARKS]}
        frustumCulled={false}>
        <octahedronGeometry args={[1, 0]} />
        <meshBasicMaterial color="#ffffff" />
      </instancedMesh>
    </group>
  );
}

// Allocation-free sun rig
const sunFocus = new THREE.Vector3();
const sunForward = new THREE.Vector3();
const SUN_OFFSET: readonly [number, number, number] = [10, 22, 12];
const SUN_SHADOW_EXTENT = 24;

function SunLight() {
  const lightRef = useRef<THREE.DirectionalLight>(null);
  const {camera} = useThree();

  useFrame(() => {
    const light = lightRef.current;
    if (!light) return;
    camera.getWorldDirection(sunForward);
    sunFocus.copy(camera.position).addScaledVector(sunForward, 10);
    sunFocus.y = 0;
    light.position.set(
      sunFocus.x + SUN_OFFSET[0],
      sunFocus.y + SUN_OFFSET[1],
      sunFocus.z + SUN_OFFSET[2],
    );
    light.target.position.copy(sunFocus);
    light.target.updateMatrixWorld();
  });

  return (
    <directionalLight
      ref={lightRef}
      intensity={getConfig('sunIntensity')}
      color={getConfig('sunColor')}
      castShadow
      shadow-mapSize={[1024, 1024]}
      shadow-camera-near={0.5}
      shadow-camera-far={70}
      shadow-camera-left={-SUN_SHADOW_EXTENT}
      shadow-camera-right={SUN_SHADOW_EXTENT}
      shadow-camera-top={SUN_SHADOW_EXTENT}
      shadow-camera-bottom={-SUN_SHADOW_EXTENT}
      shadow-bias={-0.0005}
      shadow-normalBias={0.02}
    />
  );
}

function canCreateWebGLContext(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 1;
    probeCanvas.height = 1;
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    probeCanvas.width = 0;
    probeCanvas.height = 0;
    return true;
  } catch {
    return false;
  }
}

function WebGlUnavailableFallback() {
  return (
    <div
      role="alert"
      className="w-full h-full flex items-center justify-center bg-zinc-950 text-zinc-300 p-6 text-center text-sm">
      3D-графика недоступна на этом устройстве.
    </div>
  );
}

const WEBGL_CONTEXT_ERROR_RE = /webgl2? context/i;

class CanvasErrorBoundary extends Component<
  {readonly children: React.ReactNode},
  {readonly error: Error | null}
> {
  state: {readonly error: Error | null} = {error: null};

  static getDerivedStateFromError(error: Error) {
    return {error};
  }

  componentDidCatch(error: Error) {
    if (WEBGL_CONTEXT_ERROR_RE.test(error?.message ?? '')) {
      console.error(error);
    }
  }

  render() {
    const {error} = this.state;
    if (error) {
      if (!WEBGL_CONTEXT_ERROR_RE.test(error.message ?? '')) {
        throw error;
      }
      return <WebGlUnavailableFallback />;
    }
    return this.props.children;
  }
}

function CanvasSleepInvalidator({
  isPaused,
  visible,
}: {
  readonly isPaused: boolean;
  readonly visible: boolean;
}): null {
  const invalidate = useThree((state) => state.invalidate);
  const gl = useThree((state) => state.gl);
  const clock = useThree((state) => state.clock);
  const frameloop = useThree((state) => state.frameloop);
  const maxElapsedRef = useRef(0);
  const prevFrameloopRef = useRef(frameloop);

  useFrame((state, delta) => {
    const frameClock = state?.clock;
    if (typeof frameClock?.elapsedTime !== 'number') return;
    if (frameClock.elapsedTime < maxElapsedRef.current) {
      const safeDelta = Number.isFinite(delta)
        ? Math.min(Math.max(delta, 0), 0.1)
        : 0;
      frameClock.elapsedTime = maxElapsedRef.current + safeDelta;
    }
    maxElapsedRef.current = frameClock.elapsedTime;
  }, -100);

  useEffect(() => {
    if (
      typeof clock?.elapsedTime === 'number' &&
      clock.elapsedTime < maxElapsedRef.current
    ) {
      clock.elapsedTime = maxElapsedRef.current;
    }
    const prevFrameloop = prevFrameloopRef.current;
    prevFrameloopRef.current = frameloop;
    if (!visible || frameloop === 'never' || typeof invalidate !== 'function') {
      return;
    }
    if (isPaused || prevFrameloop !== 'always') {
      invalidate();
    }
    if (!isPaused) return;
    const canvas = gl?.domElement;
    if (
      typeof canvas?.addEventListener !== 'function' ||
      typeof canvas.removeEventListener !== 'function'
    ) {
      return;
    }
    const handleContextRestored = () => invalidate();
    canvas.addEventListener('webglcontextrestored', handleContextRestored);
    return () => {
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
    };
  }, [clock, frameloop, gl, invalidate, isPaused, visible]);
  return null;
}

const STATIC_CAMERA_CONFIG = {
  fov: getConfig('fov'),
  near: 0.08,
  far: 120,
  position: [-14.2, 1.3, -15.4] as [number, number, number],
};

/** Main 3D Canvas & Physics component. */
export function Game({
  gameState,
  setGameState,
  gameStateRef,
  externalInputRef,
  touchRef,
  isPausedOverlayOpen,
  equippedWeapon,
  upgrades,
  adminFlags,
  assistOn,
  sceneCommand,
  onHudUpdate,
  onRewardCoins,
  onLevelCleared,
  onPlayerDefeated,
}: {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  gameStateRef: React.MutableRefObject<GameState>;
  externalInputRef?: React.MutableRefObject<InputSnapshot>;
  touchRef: React.MutableRefObject<TouchState>;
  isPausedOverlayOpen: boolean;
  equippedWeapon: WeaponId;
  upgrades: UpgradeState;
  adminFlags: AdminFlags;
  assistOn: boolean;
  sceneCommand: SceneCommand | null;
  onHudUpdate: (hud: HudTelemetry) => void;
  onRewardCoins: (coins: number, scoreDelta: number) => void;
  onLevelCleared: (level: number, bonusCoins: number, bonusScore: number) => void;
  onPlayerDefeated: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Preserve native useInput(containerRef, {enabled: true, externalInputRef}) so keyboard always stays bound
  const inputRef = useInput(containerRef, {enabled: true, externalInputRef});
  const [webGlAvailable, setWebGlAvailable] = useState(canCreateWebGLContext);
  const isPageVisible = usePageVisibility();
  const pgWindow =
    typeof window !== 'undefined' ? (window as PlaygroundWindow) : undefined;
  const isHeadlessRenderThrottled =
    pgWindow?.__PLAYGROUND_RENDER_ON_CAPTURE__ === true ||
    typeof pgWindow?.__PLAYGROUND_WRAP_WEBGL_RENDERER__ === 'function';

  const effectivePaused = isPausedOverlayOpen || gameState.status !== 'PLAYING';
  const sceneBg = useMemo(
    () => ({background: new THREE.Color(getConfig('backgroundColor'))}),
    [],
  );

  const createGlRenderer = useCallback(
    (defaultProps: Record<string, unknown>) => {
      try {
        const context =
          !defaultProps.context &&
          defaultProps.canvas instanceof HTMLCanvasElement
            ? (defaultProps.canvas.getContext('webgl2', {
                alpha: false,
                antialias: false,
                powerPreference: 'high-performance',
                preserveDrawingBuffer: false,
              }) ?? undefined)
            : undefined;
        const renderer = new THREE.WebGLRenderer({
          ...defaultProps,
          ...(context ? {context} : {}),
          alpha: false,
          antialias: false,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: false,
        });
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.1;
        return renderer;
      } catch (err) {
        console.error(err);
        setWebGlAvailable(false);
        return new Promise<never>(() => {});
      }
    },
    [],
  );

  return (
    <div ref={containerRef} className="w-full h-full canvas-wrapper">
      {webGlAvailable ? (
        <CanvasErrorBoundary>
          <Canvas
            frameloop={
              !isPageVisible
                ? 'never'
                : effectivePaused && !isHeadlessRenderThrottled
                  ? 'demand'
                  : 'always'
            }
            shadows
            dpr={[1, 1.25]}
            camera={STATIC_CAMERA_CONFIG}
            gl={createGlRenderer}
            scene={sceneBg}
            className="w-full h-full block">
            <fog
              attach="fog"
              args={[getConfig('backgroundColor'), 12, 46]}
            />
            <CanvasSleepInvalidator
              isPaused={effectivePaused}
              visible={isPageVisible}
            />
            <Suspense fallback={null}>
              <CameraSetup />

              {/* Inlined High-Intensity 3-Point Gothic Lighting Rig */}
              <ambientLight
                color={getConfig('ambientColor')}
                intensity={getConfig('ambientIntensity')}
              />
              <SunLight />
              <hemisphereLight
                color={getConfig('hemiSkyColor')}
                groundColor={getConfig('hemiGroundColor')}
                intensity={getConfig('hemiIntensity')}
              />

              <Physics
                gravity={[0, getConfig('gravity'), 0]}
                paused={effectivePaused}
                timeStep={1 / 60}
                interpolate={false}>
                <Scene
                  gameState={gameState}
                  setGameState={setGameState}
                  inputRef={inputRef}
                  touchRef={touchRef}
                  gameStateRef={gameStateRef}
                  isPaused={effectivePaused}
                  equippedWeapon={equippedWeapon}
                  upgrades={upgrades}
                  adminFlags={adminFlags}
                  assistOn={assistOn}
                  sceneCommand={sceneCommand}
                  onHudUpdate={onHudUpdate}
                  onRewardCoins={onRewardCoins}
                  onLevelCleared={onLevelCleared}
                  onPlayerDefeated={onPlayerDefeated}
                />
              </Physics>

              <EffectComposer multisampling={4}>
                <Bloom
                  luminanceThreshold={1.1}
                  luminanceSmoothing={0.85}
                  intensity={0.45}
                  mipmapBlur
                />
              </EffectComposer>
            </Suspense>
          </Canvas>
        </CanvasErrorBoundary>
      ) : (
        <WebGlUnavailableFallback />
      )}
    </div>
  );
}
