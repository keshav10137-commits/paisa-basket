"use client";

import React, { type ReactNode } from "react";
import { motion, useReducedMotion, type Variants } from "motion/react";

export type PresetType =
  | "fade"
  | "slide"
  | "scale"
  | "blur-slide";

export type AnimatedGroupProps = {
  children: ReactNode;
  className?: string;
  preset?: PresetType;
  stagger?: number;
  delay?: number;
};

const presetVariants: Record<PresetType, Variants> = {
  fade: {
    hidden: { opacity: 0 },
    visible: { opacity: 1 },
  },
  slide: {
    hidden: { opacity: 0, y: 14 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: 0.36, ease: [0.22, 1, 0.36, 1] },
    },
  },
  scale: {
    hidden: { opacity: 0, scale: 0.96 },
    visible: {
      opacity: 1,
      scale: 1,
      transition: { duration: 0.3, ease: [0.22, 1, 0.36, 1] },
    },
  },
  "blur-slide": {
    hidden: { opacity: 0, y: 14, filter: "blur(4px)" },
    visible: {
      opacity: 1,
      y: 0,
      filter: "blur(0px)",
      transition: { duration: 0.38, ease: [0.22, 1, 0.36, 1] },
    },
  },
};

export function AnimatedGroup({
  children,
  className = "",
  preset = "slide",
  stagger = 0.055,
  delay = 0,
}: AnimatedGroupProps) {
  const prefersReducedMotion = useReducedMotion();

  if (prefersReducedMotion) {
    return <div className={className}>{children}</div>;
  }

  const containerVariants: Variants = {
    hidden: {},
    visible: {
      transition: {
        staggerChildren: stagger,
        delayChildren: delay,
      },
    },
  };

  const itemVariants = presetVariants[preset];

  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={containerVariants}
      className={className}
    >
      {React.Children.map(children, (child, index) => {
        if (child === null || child === undefined || typeof child === "boolean") {
          return child;
        }
        return (
          <motion.div
            key={(React.isValidElement(child) && child.key != null ? String(child.key) : undefined) ?? index}
            variants={itemVariants}
            className="mp-group-item"
          >
            {child}
          </motion.div>
        );
      })}
    </motion.div>
  );
}
