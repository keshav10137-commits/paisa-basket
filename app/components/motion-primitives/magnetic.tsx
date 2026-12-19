"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring, type SpringOptions } from "motion/react";
import { useCanHover } from "./motion-provider";

const SPRING_CONFIG: SpringOptions = { stiffness: 180, damping: 16, mass: 0.25 };

export type MagneticProps = {
  children: React.ReactNode;
  intensity?: number;
  range?: number;
  actionArea?: "self" | "parent" | "global";
  springOptions?: SpringOptions;
  className?: string;
  style?: React.CSSProperties;
  disabled?: boolean;
};

export function Magnetic({
  children,
  intensity = 0.28,
  range = 90,
  actionArea = "self",
  springOptions = SPRING_CONFIG,
  className = "",
  style,
  disabled = false,
}: MagneticProps) {
  const [isHovered, setIsHovered] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();
  const canHover = useCanHover();
  const interactive = !disabled && !prefersReducedMotion && canHover;
  const effectiveHover = actionArea === "global" ? true : isHovered;

  const x = useMotionValue(0);
  const y = useMotionValue(0);

  const springX = useSpring(x, springOptions);
  const springY = useSpring(y, springOptions);

  useEffect(() => {
    if (!interactive) {
      x.set(0);
      y.set(0);
      return;
    }

    const calculateDistance = (e: MouseEvent) => {
      if (!ref.current) return;
      const rect = ref.current.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const distanceX = e.clientX - centerX;
      const distanceY = e.clientY - centerY;
      const absoluteDistance = Math.hypot(distanceX, distanceY);

      if (effectiveHover && absoluteDistance <= range) {
        const scale = 1 - absoluteDistance / range;
        x.set(distanceX * intensity * scale);
        y.set(distanceY * intensity * scale);
      } else {
        x.set(0);
        y.set(0);
      }
    };

    document.addEventListener("mousemove", calculateDistance);
    return () => {
      document.removeEventListener("mousemove", calculateDistance);
    };
  }, [interactive, effectiveHover, intensity, range, x, y]);

  useEffect(() => {
    if (!interactive || actionArea !== "parent" || !ref.current?.parentElement) return;
    const parent = ref.current.parentElement;
    const handleParentEnter = () => setIsHovered(true);
    const handleParentLeave = () => {
      setIsHovered(false);
      x.set(0);
      y.set(0);
    };
    parent.addEventListener("mouseenter", handleParentEnter);
    parent.addEventListener("mouseleave", handleParentLeave);
    return () => {
      parent.removeEventListener("mouseenter", handleParentEnter);
      parent.removeEventListener("mouseleave", handleParentLeave);
    };
  }, [actionArea, interactive, x, y]);

  const handleMouseEnter = () => {
    if (actionArea === "self" && interactive) {
      setIsHovered(true);
    }
  };

  const handleMouseLeave = () => {
    if (actionArea === "self") {
      setIsHovered(false);
      x.set(0);
      y.set(0);
    }
  };

  return (
    <motion.div
      ref={ref}
      className={`mp-magnetic ${className}`.trim()}
      onMouseEnter={actionArea === "self" ? handleMouseEnter : undefined}
      onMouseLeave={actionArea === "self" ? handleMouseLeave : undefined}
      whileHover={!disabled && !prefersReducedMotion ? { scale: 1.015 } : undefined}
      whileTap={!disabled && !prefersReducedMotion ? { scale: 0.975 } : undefined}
      transition={{ duration: 0.15 }}
      style={{
        display: "inline-flex",
        x: interactive ? springX : 0,
        y: interactive ? springY : 0,
        ...style,
      }}
    >
      {children}
    </motion.div>
  );
}
