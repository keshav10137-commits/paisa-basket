"use client";

import React, { useRef, useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface BasketSceneProps {
  shopId?: string;
  prefersReducedMotion?: boolean;
}

// Store accent colors for subtle visual feedback
const STORE_ACCENTS: Record<string, string> = {
  "shop-b": "#8b5cf6", // Zepto purple
  "zepto": "#8b5cf6",
  "blinkit": "#f59e0b", // Blinkit yellow
  "shop-a": "#f59e0b",
  "dmart": "#2563eb", // DMart blue
  "instamart": "#ea580c", // Instamart orange
  "reliance": "#dc2626", // Reliance red
  "bigbasket": "#16a34a", // BigBasket green
  "pilot-local": "#0d9488", // Local pilot teal
};

export function BasketMeshGroup({ shopId, prefersReducedMotion = false }: BasketSceneProps) {
  const groupRef = useRef<THREE.Group>(null);
  const accentRef = useRef<THREE.MeshStandardMaterial>(null);

  // High-performance transition tracker in ref (no React re-renders during 60fps frame loop)
  const transitionProgressRef = useRef(0);

  // Trigger subtle transition when shop changes
  useEffect(() => {
    if (!prefersReducedMotion) {
      transitionProgressRef.current = 1.0;
    }
  }, [shopId, prefersReducedMotion]);

  // Target accent color based on shop
  const targetColorHex =
    (shopId && STORE_ACCENTS[shopId]) ||
    (shopId && STORE_ACCENTS[shopId.split("-")[0]]) ||
    "#0d9488";
  const targetColor = useRef(new THREE.Color(targetColorHex));

  useEffect(() => {
    targetColor.current.set(targetColorHex);
  }, [targetColorHex]);

  useFrame((state, delta) => {
    if (!groupRef.current) return;

    if (prefersReducedMotion) {
      // Fixed resting angle with no continuous motion
      groupRef.current.position.y = 0;
      groupRef.current.rotation.set(0.18, 0.45, 0);
      if (accentRef.current) {
        accentRef.current.color.lerp(targetColor.current, 0.1);
      }
      return;
    }

    const t = state.clock.getElapsedTime();

    // Handle transition decay smoothly in 60fps frame loop
    let bounceOffset = 0;
    if (transitionProgressRef.current > 0) {
      bounceOffset = Math.sin(transitionProgressRef.current * Math.PI) * 0.18;
      transitionProgressRef.current = Math.max(0, transitionProgressRef.current - delta * 2.2);
    }

    // Gentle hover bobbing and rotation
    groupRef.current.position.y = Math.sin(t * 1.6) * 0.06 + bounceOffset;

    // During shop change transition, give a gentle extra twist
    const spinBoost = transitionProgressRef.current * 1.5;
    groupRef.current.rotation.y += delta * (0.35 + spinBoost);
    groupRef.current.rotation.x = Math.sin(t * 1.1) * 0.04 + 0.12;

    // Smoothly interpolate tag accent color
    if (accentRef.current) {
      accentRef.current.color.lerp(targetColor.current, 0.12);
    }
  });

  return (
    <group ref={groupRef} position={[0, 0, 0]} scale={1.15}>
      {/* --- BASKET STRUCTURE --- */}

      {/* Basket Base */}
      <mesh position={[0, -0.45, 0]}>
        <cylinderGeometry args={[0.78, 0.65, 0.12, 20]} />
        <meshStandardMaterial color="#0f766e" roughness={0.35} metalness={0.15} />
      </mesh>

      {/* Basket Body Wall (Tapered Open Cylinder) */}
      <mesh position={[0, 0.02, 0]}>
        <cylinderGeometry args={[1.05, 0.78, 0.85, 20, 1, true]} />
        <meshStandardMaterial color="#14b8a6" roughness={0.4} metalness={0.1} side={THREE.DoubleSide} />
      </mesh>

      {/* Basket Upper Rim */}
      <mesh position={[0, 0.45, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.06, 0.045, 12, 32]} />
        <meshStandardMaterial color="#0f766e" roughness={0.3} metalness={0.2} />
      </mesh>

      {/* Vertical Reinforcing Ribs */}
      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
        const rad = (deg * Math.PI) / 180;
        const x = Math.cos(rad) * 0.92;
        const z = Math.sin(rad) * 0.92;
        return (
          <mesh key={deg} position={[x, 0.02, z]}>
            <cylinderGeometry args={[0.025, 0.025, 0.86, 6]} />
            <meshStandardMaterial color="#0d9488" roughness={0.5} />
          </mesh>
        );
      })}

      {/* Dual Arched Handles */}
      <mesh position={[0, 0.7, 0]} rotation={[0, 0, 0]}>
        <torusGeometry args={[0.75, 0.038, 10, 24, Math.PI]} />
        <meshStandardMaterial color="#042f2e" roughness={0.3} metalness={0.3} />
      </mesh>

      {/* Shop Brand Badge / Ribbon on front of basket */}
      <mesh position={[0, 0.1, 0.98]} rotation={[0.2, 0, 0]}>
        <boxGeometry args={[0.45, 0.22, 0.05]} />
        <meshStandardMaterial ref={accentRef} color={targetColorHex} roughness={0.25} metalness={0.2} />
      </mesh>

      {/* --- GROCERY PACK SHAPES --- */}

      {/* 1. Rice Sack (Warm grain beige package) */}
      <group position={[-0.32, 0.1, -0.05]} rotation={[-0.1, 0.2, 0.05]}>
        <mesh>
          <boxGeometry args={[0.48, 0.65, 0.38]} />
          <meshStandardMaterial color="#fef3c7" roughness={0.65} metalness={0.05} />
        </mesh>
        {/* Rice Bag Green Seal */}
        <mesh position={[0, 0.12, 0.2]}>
          <boxGeometry args={[0.34, 0.18, 0.02]} />
          <meshStandardMaterial color="#065f46" roughness={0.4} />
        </mesh>
      </group>

      {/* 2. Milk Carton / Bottle (Crisp white cylinder + blue cap) */}
      <group position={[0.28, 0.2, -0.1]} rotation={[0.08, -0.15, -0.05]}>
        <mesh>
          <cylinderGeometry args={[0.22, 0.24, 0.78, 16]} />
          <meshStandardMaterial color="#ffffff" roughness={0.25} metalness={0.05} />
        </mesh>
        <mesh position={[0, 0, 0]}>
          <cylinderGeometry args={[0.225, 0.245, 0.3, 16]} />
          <meshStandardMaterial color="#38bdf8" roughness={0.3} />
        </mesh>
        <mesh position={[0, 0.44, 0]}>
          <cylinderGeometry args={[0.1, 0.14, 0.1, 16]} />
          <meshStandardMaterial color="#ffffff" roughness={0.3} />
        </mesh>
        <mesh position={[0, 0.51, 0]}>
          <cylinderGeometry args={[0.11, 0.11, 0.06, 16]} />
          <meshStandardMaterial color="#0284c7" roughness={0.2} />
        </mesh>
      </group>

      {/* 3. Golden Cooking Oil Bottle (Translucent amber + green cap) */}
      <group position={[0.02, 0.16, 0.26]} rotation={[0.12, 0.3, -0.08]}>
        <mesh>
          <cylinderGeometry args={[0.18, 0.19, 0.68, 16]} />
          <meshStandardMaterial color="#f59e0b" roughness={0.15} metalness={0.1} transparent opacity={0.92} />
        </mesh>
        <mesh position={[0, 0.38, 0]}>
          <cylinderGeometry args={[0.08, 0.12, 0.1, 16]} />
          <meshStandardMaterial color="#10b981" roughness={0.3} />
        </mesh>
      </group>

      {/* 4. Fresh Fruit / Apple (Vibrant red sphere + stem) */}
      <group position={[-0.22, -0.04, 0.38]}>
        <mesh>
          <sphereGeometry args={[0.18, 16, 14]} />
          <meshStandardMaterial color="#ef4444" roughness={0.28} metalness={0.1} />
        </mesh>
        <mesh position={[0, 0.17, 0]} rotation={[0, 0, 0.2]}>
          <cylinderGeometry args={[0.015, 0.02, 0.07, 6]} />
          <meshStandardMaterial color="#78350f" roughness={0.8} />
        </mesh>
        <mesh position={[0.03, 0.18, 0]} rotation={[0.4, 0, 0.8]}>
          <boxGeometry args={[0.06, 0.02, 0.04]} />
          <meshStandardMaterial color="#22c55e" roughness={0.4} />
        </mesh>
      </group>
    </group>
  );
}
