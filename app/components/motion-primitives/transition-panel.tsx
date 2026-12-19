"use client";

import React from "react";
import { AnimatePresence, motion, useReducedMotion, type Transition, type Variant } from "motion/react";

export type TransitionPanelProps = {
  children: React.ReactNode[];
  className?: string;
  transition?: Transition;
  activeIndex: number;
  variants?: { enter: Variant; center: Variant; exit: Variant };
};

const DEFAULT_VARIANTS = {
  enter: { opacity: 0, y: 8 },
  center: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6 },
};

const DEFAULT_TRANSITION: Transition = {
  duration: 0.22,
  ease: [0.22, 1, 0.36, 1],
};

export function TransitionPanel({
  children,
  className = "",
  transition = DEFAULT_TRANSITION,
  variants = DEFAULT_VARIANTS,
  activeIndex,
}: TransitionPanelProps) {
  const prefersReducedMotion = useReducedMotion();

  if (prefersReducedMotion) {
    return <div className={className}>{children[activeIndex]}</div>;
  }

  return (
    <div className={className} style={{ position: "relative" }}>
      <AnimatePresence initial={false} mode="wait">
        <motion.div
          key={activeIndex}
          variants={variants}
          transition={transition}
          initial="enter"
          animate="center"
          exit="exit"
        >
          {children[activeIndex]}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
