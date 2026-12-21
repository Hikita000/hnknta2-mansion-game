import {useFrame} from '@react-three/fiber';
import React, {forwardRef, useRef} from 'react';
import * as THREE from 'three';

export interface CaretakerModelProps {
  animState: 'patrol' | 'chase' | 'attack' | 'defeated';
  hitFlashRef: React.MutableRefObject<number>;
  level: number;
}

/**
 * Articulated procedural 3D model of «Смотрительница» (The Caretaker).
 * - Authored facing -Z, feet resting strictly at local Y = 0.
 * - Distinct glowing pale porcelain mask head centered around Y = 1.78
 *   for unmistakable headshot target readability.
 * - Dark burgundy Victorian cloak, iron-and-crimson lantern staff, and
 *   level-evolving crimson aura.
 */
export const CaretakerModel = forwardRef<THREE.Group, CaretakerModelProps>(
  function CaretakerModel({animState, hitFlashRef, level}, ref) {
    const leftArmRef = useRef<THREE.Group>(null);
    const rightArmRef = useRef<THREE.Group>(null);
    const headGroupRef = useRef<THREE.Group>(null);
    const cloakMatRef = useRef<THREE.MeshStandardMaterial>(null);
    const maskMatRef = useRef<THREE.MeshStandardMaterial>(null);
    const staffLightRef = useRef<THREE.PointLight>(null);

    const cloakBase = level >= 7 ? '#3d0814' : '#581326';
    const auraColor = level >= 7 ? '#ff1f4b' : '#ff4d3b';

    useFrame(({clock}, delta) => {
      const t = clock.getElapsedTime();
      const dt = Math.min(delta, 0.1);

      if (hitFlashRef.current > 0) {
        hitFlashRef.current = Math.max(0, hitFlashRef.current - dt * 4.5);
      }
      const flash = hitFlashRef.current;

      if (cloakMatRef.current) {
        cloakMatRef.current.emissiveIntensity = 0.15 + flash * 1.6;
      }
      if (maskMatRef.current) {
        maskMatRef.current.emissiveIntensity = 0.35 + flash * 1.8;
      }
      if (staffLightRef.current) {
        staffLightRef.current.intensity = 18 + Math.sin(t * 9) * 3.5;
      }

      const speed = animState === 'chase' ? 11 : animState === 'patrol' ? 6 : 14;
      const swing =
        animState === 'chase' ? 0.55 : animState === 'patrol' ? 0.25 : 0;

      if (leftArmRef.current) {
        leftArmRef.current.rotation.x =
          animState === 'attack'
            ? -0.9 + Math.sin(t * 14) * 0.4
            : Math.sin(t * speed) * swing;
      }
      if (rightArmRef.current) {
        rightArmRef.current.rotation.x =
          animState === 'attack'
            ? -1.45 + Math.sin(t * 16) * 0.75
            : -0.45 + Math.sin(t * speed + Math.PI) * swing * 0.6;
      }
      if (headGroupRef.current) {
        headGroupRef.current.rotation.z = Math.sin(t * 2.4) * 0.08;
        headGroupRef.current.rotation.x =
          animState === 'chase' ? 0.12 : Math.sin(t * 1.6) * 0.04;
      }
    });

    return (
      <group ref={ref}>
        {/* Boots resting at Y = 0 */}
        <mesh position={[-0.16, 0.08, -0.05]} castShadow>
          <boxGeometry args={[0.16, 0.16, 0.3]} />
          <meshStandardMaterial color="#18121b" roughness={0.8} />
        </mesh>
        <mesh position={[0.16, 0.08, -0.05]} castShadow>
          <boxGeometry args={[0.16, 0.16, 0.3]} />
          <meshStandardMaterial color="#18121b" roughness={0.8} />
        </mesh>

        {/* Long Sweeping Victorian Cloak Skirt (Y: 0.12 .. 1.38) */}
        <mesh position={[0, 0.78, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.28, 0.52, 1.32, 12]} />
          <meshStandardMaterial
            ref={cloakMatRef}
            color={cloakBase}
            emissive="#ff2a4b"
            emissiveIntensity={0.15}
            roughness={0.78}
          />
        </mesh>

        {/* Corset Bodice & Shoulder Mantle */}
        <mesh position={[0, 1.36, 0]} castShadow>
          <cylinderGeometry args={[0.36, 0.26, 0.44, 10]} />
          <meshStandardMaterial color="#2a0e19" roughness={0.72} />
        </mesh>
        {/* High Gothic Gold-Trimmed Collar */}
        <mesh position={[0, 1.54, 0.05]} castShadow>
          <cylinderGeometry args={[0.27, 0.34, 0.22, 10]} />
          <meshStandardMaterial color="#c9973e" metalness={0.5} roughness={0.45} />
        </mesh>

        {/* Head Assembly (Centered at Y = 1.78 — Primary Headshot Zone) */}
        <group ref={headGroupRef} position={[0, 1.78, 0]}>
          {/* Head Core */}
          <mesh castShadow>
            <sphereGeometry args={[0.25, 16, 16]} />
            <meshStandardMaterial
              ref={maskMatRef}
              color="#f3ece2"
              emissive="#ff6b6b"
              emissiveIntensity={0.35}
              roughness={0.45}
            />
          </mesh>
          {/* Silver Hair Bun & Hood Rim (behind head at +Z) */}
          <mesh position={[0, 0.08, 0.18]} castShadow>
            <sphereGeometry args={[0.18, 12, 12]} />
            <meshStandardMaterial color="#b4bcc8" roughness={0.85} />
          </mesh>
          {/* Ornate Gothic Crown/Tiara on high levels */}
          <mesh position={[0, 0.24, -0.02]}>
            <torusGeometry args={[0.17, 0.028, 8, 16]} />
            <meshStandardMaterial
              color="#eab308"
              emissive="#f59e0b"
              emissiveIntensity={0.8}
              metalness={0.7}
              roughness={0.25}
            />
          </mesh>
          {/* Glowing Crimson Eyes (facing -Z) */}
          <mesh position={[-0.085, 0.03, -0.22]}>
            <sphereGeometry args={[0.042, 8, 8]} />
            <meshStandardMaterial
              color="#ff2e4c"
              emissive="#ff1e42"
              emissiveIntensity={3.2}
            />
          </mesh>
          <mesh position={[0.085, 0.03, -0.22]}>
            <sphereGeometry args={[0.042, 8, 8]} />
            <meshStandardMaterial
              color="#ff2e4c"
              emissive="#ff1e42"
              emissiveIntensity={3.2}
            />
          </mesh>
          {/* Dark Porcelain Mask Mouth Slit (facing -Z) */}
          <mesh position={[0, -0.09, -0.225]}>
            <boxGeometry args={[0.14, 0.03, 0.04]} />
            <meshStandardMaterial color="#1f1118" roughness={0.9} />
          </mesh>
        </group>

        {/* Left Arm */}
        <group ref={leftArmRef} position={[-0.38, 1.42, 0]}>
          <mesh position={[0, -0.32, 0]} castShadow>
            <cylinderGeometry args={[0.08, 0.06, 0.66, 8]} />
            <meshStandardMaterial color={cloakBase} roughness={0.8} />
          </mesh>
          <mesh position={[0, -0.66, -0.03]}>
            <sphereGeometry args={[0.07, 8, 8]} />
            <meshStandardMaterial color="#e8ded2" roughness={0.7} />
          </mesh>
        </group>

        {/* Right Arm + Crimson Lantern Staff */}
        <group ref={rightArmRef} position={[0.38, 1.42, 0]}>
          <mesh position={[0, -0.32, 0]} castShadow>
            <cylinderGeometry args={[0.08, 0.06, 0.66, 8]} />
            <meshStandardMaterial color={cloakBase} roughness={0.8} />
          </mesh>
          {/* Ornate Iron Staff pointing forward-up */}
          <group position={[0.04, -0.58, -0.25]} rotation={[0.55, 0, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.035, 0.045, 1.9, 8]} />
              <meshStandardMaterial color="#27212e" metalness={0.65} roughness={0.4} />
            </mesh>
            {/* Glowing Crimson Lantern Orb at Top of Staff */}
            <mesh position={[0, 1.02, 0]}>
              <octahedronGeometry args={[0.18, 0]} />
              <meshStandardMaterial
                color={auraColor}
                emissive={auraColor}
                emissiveIntensity={3.0}
                roughness={0.2}
              />
            </mesh>
            <pointLight
              ref={staffLightRef}
              color={auraColor}
              intensity={18}
              distance={11}
              decay={1.4}
              position={[0, 1.05, 0]}
              castShadow={false}
            />
          </group>
        </group>
      </group>
    );
  },
);
