"use client";

import React from "react";
import { motion, useReducedMotion, type Transition } from "motion/react";

export type GlowEffectProps = {
  className?: string;
  style?: React.CSSProperties;
  colors?: string[];
  mode?: "rotate" | "pulse" | "breathe" | "colorShift" | "flowHorizontal" | "static";
  blur?: number | "softest" | "soft" | "medium" | "strong" | "stronger" | "strongest" | "none";
  transition?: Transition;
  scale?: number;
  duration?: number;
  opacity?: number;
};

const FOREST_MINT_COLORS = ["#0f5132", "#059669", "#10b981", "#6ee7b7"];

const BLUR_PX: Record<Exclude<GlowEffectProps["blur"], number | undefined>, number> = {
  softest: 4,
  soft: 8,
  medium: 14,
  strong: 20,
  stronger: 28,
  strongest: 36,
  none: 0,
};

export function GlowEffect({
  className = "",
  style,
  colors = FOREST_MINT_COLORS,
  mode = "breathe",
  blur = "medium",
  transition,
  scale = 1,
  duration = 6,
  opacity = 0.45,
}: GlowEffectProps) {
  const prefersReducedMotion = useReducedMotion();
  const blurAmount = typeof blur === "number" ? blur : BLUR_PX[blur];

  const baseTransition: Transition = {
    repeat: Infinity,
    duration,
    ease: "linear",
  };

  const activeMode = prefersReducedMotion ? "static" : mode;

  const animations = {
    rotate: {
      background: [
        `conic-gradient(from 0deg at 50% 50%, ${colors.join(", ")})`,
        `conic-gradient(from 360deg at 50% 50%, ${colors.join(", ")})`,
      ],
      transition: transition ?? baseTransition,
    },
    pulse: {
      background: colors.map(
        (color) => `radial-gradient(circle at 50% 50%, ${color} 0%, transparent 72%)`
      ),
      scale: [1 * scale, 1.07 * scale, 1 * scale],
      opacity: [opacity * 0.75, opacity, opacity * 0.75],
      transition: transition ?? {
        ...baseTransition,
        repeatType: "mirror" as const,
      },
    },
    breathe: {
      background: colors.map(
        (color) => `radial-gradient(circle at 50% 50%, ${color} 0%, transparent 75%)`
      ),
      scale: [1 * scale, 1.04 * scale, 1 * scale],
      transition: transition ?? {
        ...baseTransition,
        repeatType: "mirror" as const,
      },
    },
    colorShift: {
      background: colors.map((color, index) => {
        const nextColor = colors[(index + 1) % colors.length];
        return `conic-gradient(from 0deg at 50% 50%, ${color} 0%, ${nextColor} 50%, ${color} 100%)`;
      }),
      transition: transition ?? {
        ...baseTransition,
        repeatType: "mirror" as const,
      },
    },
    flowHorizontal: {
      background: colors.map((color, index) => {
        const nextColor = colors[(index + 1) % colors.length];
        return `linear-gradient(120deg, ${color}, ${nextColor})`;
      }),
      transition: transition ?? {
        ...baseTransition,
        repeatType: "mirror" as const,
      },
    },
    static: {
      background: `linear-gradient(135deg, ${colors.join(", ")})`,
    },
  };

  return (
    <motion.div
      aria-hidden="true"
      className={`mp-glow ${className}`.trim()}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        borderRadius: "inherit",
        filter: blurAmount > 0 ? `blur(${blurAmount}px)` : undefined,
        opacity,
        transform: `scale(${scale})`,
        willChange: "transform, opacity",
        backfaceVisibility: "hidden",
        zIndex: 0,
        ...style,
      }}
      animate={animations[activeMode]}
    />
  );
}
