import {useFrame} from '@react-three/fiber';
import {CuboidCollider, RigidBody} from '@react-three/rapier';
import React, {useMemo, useRef} from 'react';
import * as THREE from 'three';

/** Axis-aligned wall/obstacle box in world XZ for raycast occlusion & AI path checks. */
export interface WallBox {
  id: string;
  x: number; // center X
  y: number; // center Y
  z: number; // center Z
  w: number; // full width X
  h: number; // full height Y
  d: number; // full depth Z
  color?: string;
  kind?: 'wall' | 'pillar' | 'furniture';
}

export interface MansionWaypoint {
  id: number;
  x: number;
  z: number;
  room: string;
  neighbors: number[];
}

export interface PickupSpawn {
  id: string;
  x: number;
  z: number;
  kind: 'ammo' | 'medkit';
}

const WALL_H = 4.6;
const WALL_Y = WALL_H / 2;
const WALL_T = 0.7;

/**
 * Large 44m x 44m Gothic Mansion floorplan (-22..+22 on X and Z):
 *  - NW: Спальня (Bedroom, wake-up bed at [-16, 0, -16])
 *  - Center: Главный зал (Grand Hall, x: -6..6, z: -22..22)
 *  - NE: Библиотека (Library, x: 6..22, z: -22..-6)
 *  - SW: Столовая (Dining Hall, x: -22..-6, z: 6..22)
 *  - SE: Кухня (Kitchen, x: 6..22, z: 6..22)
 *  - West & East Galleries (z: -6..6) connecting North & South wings cleanly
 */
export const MANSION_WALLS: readonly WallBox[] = [
  // --- Outer Perimeter (physically seals the entire mansion) ---
  {id: 'outer-n', x: 0, y: WALL_Y, z: -22, w: 44.7, h: WALL_H, d: WALL_T, kind: 'wall'},
  {id: 'outer-s', x: 0, y: WALL_Y, z: 22, w: 44.7, h: WALL_H, d: WALL_T, kind: 'wall'},
  {id: 'outer-w', x: -22, y: WALL_Y, z: 0, w: WALL_T, h: WALL_H, d: 44.7, kind: 'wall'},
  {id: 'outer-e', x: 22, y: WALL_Y, z: 0, w: WALL_T, h: WALL_H, d: 44.7, kind: 'wall'},

  // --- West Inner Vertical Wall (x = -6) with 3 wide doorways (z=-14, z=0, z=14) ---
  {id: 'iw-1', x: -6, y: WALL_Y, z: -19, w: WALL_T, h: WALL_H, d: 6.0, kind: 'wall'},
  {id: 'iw-2', x: -6, y: WALL_Y, z: -7, w: WALL_T, h: WALL_H, d: 10.0, kind: 'wall'},
  {id: 'iw-3', x: -6, y: WALL_Y, z: 7, w: WALL_T, h: WALL_H, d: 10.0, kind: 'wall'},
  {id: 'iw-4', x: -6, y: WALL_Y, z: 19, w: WALL_T, h: WALL_H, d: 6.0, kind: 'wall'},

  // --- East Inner Vertical Wall (x = 6) with 3 wide doorways (z=-14, z=0, z=14) ---
  {id: 'ie-1', x: 6, y: WALL_Y, z: -19, w: WALL_T, h: WALL_H, d: 6.0, kind: 'wall'},
  {id: 'ie-2', x: 6, y: WALL_Y, z: -7, w: WALL_T, h: WALL_H, d: 10.0, kind: 'wall'},
  {id: 'ie-3', x: 6, y: WALL_Y, z: 7, w: WALL_T, h: WALL_H, d: 10.0, kind: 'wall'},
  {id: 'ie-4', x: 6, y: WALL_Y, z: 19, w: WALL_T, h: WALL_H, d: 6.0, kind: 'wall'},

  // --- North Wing Dividers (z = -6) with doorway on west (x=-14) & east (x=14) ---
  {id: 'in-w1', x: -19, y: WALL_Y, z: -6, w: 6.0, h: WALL_H, d: WALL_T, kind: 'wall'},
  {id: 'in-w2', x: -9, y: WALL_Y, z: -6, w: 6.0, h: WALL_H, d: WALL_T, kind: 'wall'},
  {id: 'in-e1', x: 9, y: WALL_Y, z: -6, w: 6.0, h: WALL_H, d: WALL_T, kind: 'wall'},
  {id: 'in-e2', x: 19, y: WALL_Y, z: -6, w: 6.0, h: WALL_H, d: WALL_T, kind: 'wall'},

  // --- South Wing Dividers (z = 6) with doorway on west (x=-14) & east (x=14) ---
  {id: 'is-w1', x: -19, y: WALL_Y, z: 6, w: 6.0, h: WALL_H, d: WALL_T, kind: 'wall'},
  {id: 'is-w2', x: -9, y: WALL_Y, z: 6, w: 6.0, h: WALL_H, d: WALL_T, kind: 'wall'},
  {id: 'is-e1', x: 9, y: WALL_Y, z: 6, w: 6.0, h: WALL_H, d: WALL_T, kind: 'wall'},
  {id: 'is-e2', x: 19, y: WALL_Y, z: 6, w: 6.0, h: WALL_H, d: WALL_T, kind: 'wall'},

  // --- Grand Hall Pillars (cover & sightline breaks) ---
  {id: 'pil-1', x: -3.2, y: WALL_Y, z: -10, w: 1.0, h: WALL_H, d: 1.0, kind: 'pillar'},
  {id: 'pil-2', x: 3.2, y: WALL_Y, z: -10, w: 1.0, h: WALL_H, d: 1.0, kind: 'pillar'},
  {id: 'pil-3', x: -3.2, y: WALL_Y, z: 10, w: 1.0, h: WALL_H, d: 1.0, kind: 'pillar'},
  {id: 'pil-4', x: 3.2, y: WALL_Y, z: 10, w: 1.0, h: WALL_H, d: 1.0, kind: 'pillar'},

  // --- Major Furniture Colliders (for line-of-sight & cover) ---
  // Dining table (SW)
  {id: 'furn-dining', x: -14, y: 0.55, z: 14, w: 4.8, h: 1.1, d: 2.2, kind: 'furniture'},
  // Library bookshelves (NE)
  {id: 'furn-shelf-1', x: 14, y: 1.6, z: -17.5, w: 4.4, h: 3.2, d: 1.1, kind: 'furniture'},
  {id: 'furn-shelf-2', x: 18.5, y: 1.6, z: -12, w: 1.1, h: 3.2, d: 4.4, kind: 'furniture'},
  // Kitchen island (SE)
  {id: 'furn-kitchen', x: 14, y: 0.6, z: 14, w: 4.0, h: 1.2, d: 2.0, kind: 'furniture'},
  // Bedroom wardrobe (NW)
  {id: 'furn-wardrobe', x: -20.5, y: 1.5, z: -11, w: 1.2, h: 3.0, d: 3.2, kind: 'furniture'},
];

/** Connected waypoint graph across all 6 rooms + doorways for smart Caretaker pathing. */
export const MANSION_WAYPOINTS: readonly MansionWaypoint[] = [
  {id: 0, x: -12.5, z: -14, room: 'Спальня', neighbors: [1, 2]},
  {id: 1, x: -6, z: -14, room: 'Главный зал', neighbors: [0, 3]},
  {id: 2, x: -14, z: -6, room: 'Западная галерея', neighbors: [0, 6]},
  {id: 3, x: 0, z: -14, room: 'Главный зал', neighbors: [1, 4, 7]},
  {id: 4, x: 6, z: -14, room: 'Библиотека', neighbors: [3, 5]},
  {id: 5, x: 13.5, z: -13, room: 'Библиотека', neighbors: [4, 9]},
  {id: 6, x: -14, z: 0, room: 'Западная галерея', neighbors: [2, 10, 12]},
  {id: 7, x: 0, z: 0, room: 'Главный зал', neighbors: [3, 10, 8, 13]},
  {id: 8, x: 6, z: 0, room: 'Восточная галерея', neighbors: [7, 11]},
  {id: 9, x: 14, z: -6, room: 'Восточная галерея', neighbors: [5, 11]},
  {id: 10, x: -6, z: 0, room: 'Западная галерея', neighbors: [6, 7]},
  {id: 11, x: 14, z: 0, room: 'Восточная галерея', neighbors: [8, 9, 15]},
  {id: 12, x: -14, z: 6, room: 'Столовая', neighbors: [6, 16]},
  {id: 13, x: 0, z: 14, room: 'Главный зал', neighbors: [7, 14, 17]},
  {id: 14, x: -6, z: 14, room: 'Столовая', neighbors: [13, 16]},
  {id: 15, x: 14, z: 6, room: 'Кухня', neighbors: [11, 18]},
  {id: 16, x: -10.5, z: 11, room: 'Столовая', neighbors: [12, 14]},
  {id: 17, x: 6, z: 14, room: 'Кухня', neighbors: [13, 18]},
  {id: 18, x: 10.5, z: 11, room: 'Кухня', neighbors: [15, 17]},
];

/** Ammo crate and medkit pickup locations distributed across the mansion. */
export const PICKUP_SPAWNS: readonly PickupSpawn[] = [
  {id: 'ammo-bed', x: -10.5, z: -18.5, kind: 'ammo'},
  {id: 'ammo-hall-n', x: 0, z: -18.5, kind: 'ammo'},
  {id: 'ammo-lib', x: 13.5, z: -10.5, kind: 'ammo'},
  {id: 'ammo-gal-w', x: -17.5, z: 0, kind: 'ammo'},
  {id: 'ammo-gal-e', x: 17.5, z: 0, kind: 'ammo'},
  {id: 'ammo-dining', x: -18.5, z: 17.5, kind: 'ammo'},
  {id: 'ammo-kitchen', x: 18.5, z: 17.5, kind: 'ammo'},
  {id: 'med-hall-s', x: 0, z: 18.5, kind: 'medkit'},
  {id: 'med-lib', x: 19, z: -19, kind: 'medkit'},
  {id: 'med-dining', x: -19, z: 10, kind: 'medkit'},
];

/** Returns Russian room name for HUD orientation based on player XZ position. */
export function getRoomName(x: number, z: number): string {
  if (x >= -6 && x <= 6) return 'Главный зал';
  if (x < -6 && z < -6) return 'Спальня';
  if (x > 6 && z < -6) return 'Библиотека';
  if (x < -6 && z > 6) return 'Столовая';
  if (x > 6 && z > 6) return 'Кухня';
  return x < 0 ? 'Западная галерея' : 'Восточная галерея';
}

/** Ray-vs-AABB intersection returning distance t >= 0 or null. */
export function rayIntersectsBox(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  box: WallBox,
  maxDist: number,
): number | null {
  const minX = box.x - box.w * 0.5;
  const maxX = box.x + box.w * 0.5;
  const minY = box.y - box.h * 0.5;
  const maxY = box.y + box.h * 0.5;
  const minZ = box.z - box.d * 0.5;
  const maxZ = box.z + box.d * 0.5;

  let tmin = 0;
  let tmax = maxDist;

  if (Math.abs(dx) < 1e-6) {
    if (ox < minX || ox > maxX) return null;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dy) < 1e-6) {
    if (oy < minY || oy > maxY) return null;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dz) < 1e-6) {
    if (oz < minZ || oz > maxZ) return null;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  return tmin >= 0 && tmin <= maxDist ? tmin : null;
}

/** Checks whether segment from A to B is unobstructed by mansion walls/pillars. */
export function hasLineOfSight(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): boolean {
  const vx = bx - ax;
  const vy = by - ay;
  const vz = bz - az;
  const dist = Math.hypot(vx, vy, vz);
  if (dist < 0.05) return true;
  const dx = vx / dist;
  const dy = vy / dist;
  const dz = vz / dist;
  for (let i = 0; i < MANSION_WALLS.length; i++) {
    const box = MANSION_WALLS[i];
    if (box.kind === 'furniture' && box.h < 1.3) continue; // Low tables don't block sight/shots
    const hit = rayIntersectsBox(ax, ay, az, dx, dy, dz, box, dist - 0.15);
    if (hit !== null) return false;
  }
  return true;
}

/** Procedural CanvasTexture helper (no external images). */
function makeCanvasTexture(
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1,
  size = 256,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    draw(ctx, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Flickering wall sconce candle light for rich Gothic atmosphere. */
function WallSconce({
  position,
  intensity = 18,
}: {
  position: [number, number, number];
  intensity?: number;
  [key: string]: any;
}) {
  const lightRef = useRef<THREE.PointLight>(null);
  const phase = useMemo(
    () => (position[0] * 1.7 + position[2] * 2.3) % 6.28,
    [position],
  );

  useFrame(({clock}) => {
    if (!lightRef.current) return;
    const t = clock.getElapsedTime();
    lightRef.current.intensity =
      intensity +
      Math.sin(t * 9.5 + phase) * 2.4 +
      Math.sin(t * 19.3 + phase) * 1.1;
  });

  return (
    <group position={position}>
      {/* Wrought iron bracket */}
      <mesh position={[0, -0.15, 0]}>
        <cylinderGeometry args={[0.04, 0.06, 0.45, 6]} />
        <meshStandardMaterial color="#2a2433" metalness={0.6} roughness={0.5} />
      </mesh>
      {/* Glowing amber lantern orb */}
      <mesh position={[0, 0.14, 0]}>
        <sphereGeometry args={[0.14, 10, 10]} />
        <meshStandardMaterial
          color="#ffcf77"
          emissive="#ff922b"
          emissiveIntensity={2.4}
          roughness={0.2}
        />
      </mesh>
      <pointLight
        ref={lightRef}
        color="#ffaa4c"
        intensity={intensity}
        distance={16}
        decay={1.4}
        castShadow={false}
      />
    </group>
  );
}

/** Detailed 4-poster Wake-Up Bed in the Master Bedroom (NW corner). */
function WakeUpBed() {
  return (
    <RigidBody type="fixed" position={[-16.2, 0, -16.6]} colliders={false}>
      <CuboidCollider args={[1.3, 0.55, 1.85]} position={[0, 0.55, 0]} />
      <group>
        {/* Dark mahogany frame */}
        <mesh position={[0, 0.32, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.5, 0.45, 3.6]} />
          <meshStandardMaterial color="#3b2119" roughness={0.75} />
        </mesh>
        {/* Mattress */}
        <mesh position={[0, 0.64, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.3, 0.28, 3.4]} />
          <meshStandardMaterial color="#d8cfc4" roughness={0.9} />
        </mesh>
        {/* Crimson quilt blanket */}
        <mesh position={[0, 0.72, 0.45]} castShadow receiveShadow>
          <boxGeometry args={[2.36, 0.16, 2.35]} />
          <meshStandardMaterial color="#6e1d2a" roughness={0.85} />
        </mesh>
        {/* Pillows */}
        <mesh position={[-0.55, 0.85, -1.25]} castShadow>
          <boxGeometry args={[0.85, 0.2, 0.55]} />
          <meshStandardMaterial color="#efe9df" roughness={0.9} />
        </mesh>
        <mesh position={[0.55, 0.85, -1.25]} castShadow>
          <boxGeometry args={[0.85, 0.2, 0.55]} />
          <meshStandardMaterial color="#efe9df" roughness={0.9} />
        </mesh>
        {/* Headboard & 4 tall Gothic posts */}
        <mesh position={[0, 1.35, -1.72]} castShadow>
          <boxGeometry args={[2.55, 1.7, 0.18]} />
          <meshStandardMaterial color="#2e1812" roughness={0.7} />
        </mesh>
        {[
          [-1.2, -1.7],
          [1.2, -1.7],
          [-1.2, 1.7],
          [1.2, 1.7],
        ].map(([px, pz], idx) => (
          <mesh key={idx} position={[px, 1.35, pz]} castShadow>
            <cylinderGeometry args={[0.07, 0.08, 2.7, 8]} />
            <meshStandardMaterial color="#2e1812" roughness={0.7} />
          </mesh>
        ))}
      </group>
    </RigidBody>
  );
}

/** Floating drifting atmospheric dust particles across the mansion. */
function AtmosphericDust() {
  const pointsRef = useRef<THREE.Points>(null);
  const geometry = useMemo(() => {
    const count = 240;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 40;
      positions[i * 3 + 1] = 0.4 + Math.random() * 3.8;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 40;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, []);

  useFrame(({clock}) => {
    if (!pointsRef.current) return;
    pointsRef.current.position.y = Math.sin(clock.getElapsedTime() * 0.45) * 0.18;
  });

  return (
    <points ref={pointsRef} geometry={geometry}>
      <pointsMaterial
        color="#d8c8a8"
        size={0.07}
        transparent
        opacity={0.45}
        depthWrite={false}
      />
    </points>
  );
}

/** Complete multi-room Gothic Mansion architecture, props, textures, and lighting. */
export const MansionEnvironment = React.memo(function MansionEnvironment() {
  const {floorTex, wallTex, ceilingTex, rugTex} = useMemo(() => {
    // Dark oak plank flooring
    const fTex = makeCanvasTexture(
      (ctx, w, h) => {
        ctx.fillStyle = '#3c2b22';
        ctx.fillRect(0, 0, w, h);
        const plankH = h / 8;
        for (let r = 0; r < 8; r++) {
          ctx.fillStyle = r % 2 === 0 ? '#453227' : '#39281f';
          ctx.fillRect(0, r * plankH, w, plankH - 2);
          ctx.fillStyle = '#241812';
          ctx.fillRect(0, (r + 1) * plankH - 2, w, 2);
          const seamX = ((r * 83) % w) | 0;
          ctx.fillRect(seamX, r * plankH, 2, plankH);
          // Wood grain streaks
          ctx.fillStyle = 'rgba(20,12,8,0.18)';
          for (let g = 0; g < 6; g++) {
            ctx.fillRect(
              0,
              r * plankH + g * (plankH / 6),
              w,
              1,
            );
          }
        }
      },
      12,
      12,
    );

    // Gothic paneled stone/damask wallpaper
    const wTex = makeCanvasTexture(
      (ctx, w, h) => {
        ctx.fillStyle = '#332b42';
        ctx.fillRect(0, 0, w, h);
        // Subtle damask vertical stripes
        for (let x = 0; x < w; x += 32) {
          ctx.fillStyle = 'rgba(255,255,255,0.035)';
          ctx.fillRect(x, 0, 12, h);
        }
        // Dark timber wainscoting on lower third
        ctx.fillStyle = '#291d19';
        ctx.fillRect(0, h * 0.66, w, h * 0.34);
        ctx.fillStyle = '#523c31';
        ctx.fillRect(0, h * 0.65, w, 6);
        // Panel trim rectangles
        ctx.strokeStyle = '#3f2c24';
        ctx.lineWidth = 4;
        for (let x = 12; x < w; x += 64) {
          ctx.strokeRect(x, h * 0.72, 44, h * 0.22);
        }
      },
      2,
      1,
    );

    // Coffered dark timber ceiling
    const cTex = makeCanvasTexture(
      (ctx, w, h) => {
        ctx.fillStyle = '#201a2a';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#15101c';
        ctx.lineWidth = 10;
        ctx.strokeRect(8, 8, w - 16, h - 16);
        ctx.strokeRect(w / 2, 0, 1, h);
        ctx.strokeRect(0, h / 2, w, 1);
      },
      10,
      10,
    );

    // Ornate crimson Victorian carpet
    const rTex = makeCanvasTexture(
      (ctx, w, h) => {
        ctx.fillStyle = '#6b1826';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#c9973e';
        ctx.lineWidth = 10;
        ctx.strokeRect(14, 14, w - 28, h - 28);
        ctx.strokeStyle = '#470e18';
        ctx.lineWidth = 4;
        ctx.strokeRect(30, 30, w - 60, h - 60);
      },
      1,
      4,
    );

    return {floorTex: fTex, wallTex: wTex, ceilingTex: cTex, rugTex: rTex};
  }, []);

  const sconcePositions: readonly [number, number, number][] = [
    [-14, 2.8, -21.4],
    [0, 2.8, -21.4],
    [14, 2.8, -21.4],
    [-21.4, 2.8, 0],
    [21.4, 2.8, 0],
    [-14, 2.8, 21.4],
    [0, 2.8, 21.4],
    [14, 2.8, 21.4],
  ];

  return (
    <group>
      {/* Thick Solid Ground Floor (surface at y = 0, prevents tunneling) */}
      <RigidBody type="fixed" friction={1} name="mansion-floor">
        <mesh position={[0, -0.5, 0]} receiveShadow>
          <boxGeometry args={[46, 1, 46]} />
          <meshStandardMaterial map={floorTex} roughness={0.85} />
        </mesh>
      </RigidBody>

      {/* Mansion Ceiling */}
      <mesh position={[0, WALL_H + 0.15, 0]} receiveShadow>
        <boxGeometry args={[45, 0.3, 45]} />
        <meshStandardMaterial map={ceilingTex} roughness={0.92} />
      </mesh>

      {/* Grand Hall Crimson Runner Carpet */}
      <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[4.4, 38]} />
        <meshStandardMaterial map={rugTex} roughness={0.95} />
      </mesh>
      {/* Bedroom Rug */}
      <mesh position={[-14, 0.015, -13]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[7, 6]} />
        <meshStandardMaterial color="#4e1d36" roughness={0.95} />
      </mesh>

      {/* Structural Walls & Pillars with Exact Rapier CuboidColliders */}
      {MANSION_WALLS.filter((w) => w.kind === 'wall' || w.kind === 'pillar').map(
        (box) => (
          <RigidBody
            key={box.id}
            type="fixed"
            position={[box.x, box.y, box.z]}
            colliders={false}
            name={box.id}>
            <CuboidCollider args={[box.w * 0.5, box.h * 0.5, box.d * 0.5]} />
            <mesh castShadow receiveShadow>
              <boxGeometry args={[box.w, box.h, box.d]} />
              <meshStandardMaterial
                map={box.kind === 'wall' ? wallTex : undefined}
                color={box.kind === 'pillar' ? '#4a3d59' : '#d6cde4'}
                roughness={0.88}
              />
            </mesh>
            {/* Baseboard & Crown Trim on Pillars */}
            {box.kind === 'pillar' && (
              <>
                <mesh position={[0, -WALL_H * 0.5 + 0.25, 0]}>
                  <boxGeometry args={[1.28, 0.5, 1.28]} />
                  <meshStandardMaterial color="#2e2438" roughness={0.8} />
                </mesh>
                <mesh position={[0, WALL_H * 0.5 - 0.22, 0]}>
                  <boxGeometry args={[1.28, 0.44, 1.28]} />
                  <meshStandardMaterial color="#2e2438" roughness={0.8} />
                </mesh>
              </>
            )}
          </RigidBody>
        ),
      )}

      {/* Wake-Up Bed in Bedroom (NW) */}
      <WakeUpBed />

      {/* Nightstand next to bed */}
      <RigidBody type="fixed" position={[-13.9, 0, -17.6]} colliders={false}>
        <CuboidCollider args={[0.45, 0.4, 0.45]} position={[0, 0.4, 0]} />
        <mesh position={[0, 0.4, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.85, 0.8, 0.85]} />
          <meshStandardMaterial color="#3c241b" roughness={0.75} />
        </mesh>
        <mesh position={[0, 0.95, 0]}>
          <cylinderGeometry args={[0.16, 0.22, 0.28, 10]} />
          <meshStandardMaterial
            color="#ffe5a3"
            emissive="#ffaa33"
            emissiveIntensity={1.6}
          />
        </mesh>
      </RigidBody>

      {/* Bedroom Wardrobe */}
      <RigidBody type="fixed" position={[-20.5, 0, -11]} colliders={false}>
        <CuboidCollider args={[0.6, 1.5, 1.6]} position={[0, 1.5, 0]} />
        <mesh position={[0, 1.5, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.2, 3.0, 3.2]} />
          <meshStandardMaterial color="#2e1d18" roughness={0.8} />
        </mesh>
      </RigidBody>

      {/* Dining Hall Banquet Table (SW) */}
      <RigidBody type="fixed" position={[-14, 0, 14]} colliders={false}>
        <CuboidCollider args={[2.4, 0.55, 1.1]} position={[0, 0.55, 0]} />
        <mesh position={[0, 0.95, 0]} castShadow receiveShadow>
          <boxGeometry args={[4.8, 0.16, 2.2]} />
          <meshStandardMaterial color="#4a2b1d" roughness={0.7} />
        </mesh>
        <mesh position={[-1.9, 0.45, -0.8]} castShadow>
          <boxGeometry args={[0.22, 0.9, 0.22]} />
          <meshStandardMaterial color="#2e1a12" roughness={0.8} />
        </mesh>
        <mesh position={[1.9, 0.45, -0.8]} castShadow>
          <boxGeometry args={[0.22, 0.9, 0.22]} />
          <meshStandardMaterial color="#2e1a12" roughness={0.8} />
        </mesh>
        <mesh position={[-1.9, 0.45, 0.8]} castShadow>
          <boxGeometry args={[0.22, 0.9, 0.22]} />
          <meshStandardMaterial color="#2e1a12" roughness={0.8} />
        </mesh>
        <mesh position={[1.9, 0.45, 0.8]} castShadow>
          <boxGeometry args={[0.22, 0.9, 0.22]} />
          <meshStandardMaterial color="#2e1a12" roughness={0.8} />
        </mesh>
        {/* Brass Candelabra on Table */}
        <mesh position={[0, 1.25, 0]}>
          <cylinderGeometry args={[0.06, 0.15, 0.45, 8]} />
          <meshStandardMaterial color="#d4a043" metalness={0.7} roughness={0.3} />
        </mesh>
        <mesh position={[0, 1.56, 0]}>
          <sphereGeometry args={[0.1, 8, 8]} />
          <meshStandardMaterial
            color="#fff0b3"
            emissive="#ff9f2e"
            emissiveIntensity={2.2}
          />
        </mesh>
      </RigidBody>

      {/* Library Bookshelves (NE) */}
      <RigidBody type="fixed" position={[14, 0, -17.5]} colliders={false}>
        <CuboidCollider args={[2.2, 1.6, 0.55]} position={[0, 1.6, 0]} />
        <mesh position={[0, 1.6, 0]} castShadow receiveShadow>
          <boxGeometry args={[4.4, 3.2, 1.1]} />
          <meshStandardMaterial color="#382319" roughness={0.82} />
        </mesh>
        {[0.8, 1.5, 2.2, 2.8].map((y, idx) => (
          <mesh key={idx} position={[0, y, 0.42]}>
            <boxGeometry args={[3.9, 0.36, 0.35]} />
            <meshStandardMaterial
              color={idx % 2 === 0 ? '#7c2d3b' : '#2d4b6e'}
              roughness={0.85}
            />
          </mesh>
        ))}
      </RigidBody>

      <RigidBody type="fixed" position={[18.5, 0, -12]} colliders={false}>
        <CuboidCollider args={[0.55, 1.6, 2.2]} position={[0, 1.6, 0]} />
        <mesh position={[0, 1.6, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.1, 3.2, 4.4]} />
          <meshStandardMaterial color="#382319" roughness={0.82} />
        </mesh>
      </RigidBody>

      {/* Kitchen Stone Island (SE) */}
      <RigidBody type="fixed" position={[14, 0, 14]} colliders={false}>
        <CuboidCollider args={[2.0, 0.6, 1.0]} position={[0, 0.6, 0]} />
        <mesh position={[0, 0.55, 0]} castShadow receiveShadow>
          <boxGeometry args={[3.9, 1.1, 1.9]} />
          <meshStandardMaterial color="#4e4652" roughness={0.85} />
        </mesh>
        <mesh position={[0, 1.15, 0]} castShadow receiveShadow>
          <boxGeometry args={[4.1, 0.12, 2.1]} />
          <meshStandardMaterial color="#78716c" roughness={0.5} />
        </mesh>
      </RigidBody>

      {/* Grand Hall Hanging Chandelier */}
      <group position={[0, WALL_H - 0.85, 0]}>
        <mesh position={[0, 0.4, 0]}>
          <cylinderGeometry args={[0.05, 0.05, 0.9, 8]} />
          <meshStandardMaterial color="#b58932" metalness={0.75} roughness={0.3} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[1.15, 0.06, 8, 24]} />
          <meshStandardMaterial color="#c99a3b" metalness={0.75} roughness={0.3} />
        </mesh>
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const ang = (i / 6) * Math.PI * 2;
          return (
            <mesh
              key={i}
              position={[Math.cos(ang) * 1.15, 0.16, Math.sin(ang) * 1.15]}>
              <sphereGeometry args={[0.11, 8, 8]} />
              <meshStandardMaterial
                color="#fff3c4"
                emissive="#ffaa33"
                emissiveIntensity={2.5}
              />
            </mesh>
          );
        })}
        <pointLight
          color="#ffbe6b"
          intensity={32}
          distance={26}
          decay={1.25}
          castShadow={false}
        />
      </group>

      {/* Wall Sconces Around the Mansion */}
      {sconcePositions.map((pos, idx) => (
        <WallSconce key={idx} position={pos} intensity={20} />
      ))}

      {/* Atmospheric Dust Motes */}
      <AtmosphericDust />
    </group>
  );
});
