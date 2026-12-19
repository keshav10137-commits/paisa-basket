"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, useSpring, useTransform, type SpringOptions } from "motion/react";
import { useCanHover } from "./motion-provider";

export type SpotlightProps = {
  className?: string;
  size?: number;
  springOptions?: SpringOptions;
  color?: string;
};

export function Spotlight({
  className = "",
  size = 240,
  springOptions = { bounce: 0, stiffness: 280, damping: 28 },
  color = "rgba(16, 185, 129, 0.16)",
}: SpotlightProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [parentElement, setParentElement] = useState<HTMLElement | null>(null);
  const prefersReducedMotion = useReducedMotion();
  const canHover = useCanHover();

  const mouseX = useSpring(0, springOptions);
  const mouseY = useSpring(0, springOptions);

  const spotlightLeft = useTransform(mouseX, (x) => `${x - size / 2}px`);
  const spotlightTop = useTransform(mouseY, (y) => `${y - size / 2}px`);

  useEffect(() => {
    if (containerRef.current) {
      const parent = containerRef.current.parentElement;
      if (parent) {
        if (getComputedStyle(parent).position === "static") {
          parent.style.position = "relative";
        }
        parent.style.overflow = "hidden";
        parent.classList.add("mp-spotlight-parent");
        setParentElement(parent);
      }
    }
  }, []);

  const handleMouseMove = useCallback(
    (event: MouseEvent) => {
      if (!parentElement || prefersReducedMotion || !canHover) return;
      const { left, top } = parentElement.getBoundingClientRect();
      mouseX.set(event.clientX - left);
      mouseY.set(event.clientY - top);
    },
    [mouseX, mouseY, parentElement, prefersReducedMotion, canHover]
  );

  useEffect(() => {
    if (!parentElement || prefersReducedMotion || !canHover) return;

    const abortController = new AbortController();

    parentElement.addEventListener("mousemove", handleMouseMove, {
      signal: abortController.signal,
    });
    parentElement.addEventListener("mouseenter", () => setIsHovered(true), {
      signal: abortController.signal,
    });
    parentElement.addEventListener("mouseleave", () => setIsHovered(false), {
      signal: abortController.signal,
    });

    return () => {
      abortController.abort();
    };
  }, [parentElement, handleMouseMove, prefersReducedMotion, canHover]);

  if (prefersReducedMotion || !canHover) {
    return null;
  }

  return (
    <motion.div
      ref={containerRef}
      aria-hidden="true"
      className={`mp-spotlight ${className}`.trim()}
      style={{
        position: "absolute",
        pointerEvents: "none",
        borderRadius: "9999px",
        width: size,
        height: size,
        left: spotlightLeft,
        top: spotlightTop,
        background: `radial-gradient(circle at center, ${color} 0%, rgba(167, 243, 208, 0.08) 45%, transparent 72%)`,
        filter: "blur(18px)",
        opacity: isHovered ? 1 : 0,
        transition: "opacity 0.22s ease",
        zIndex: 0,
      }}
    />
  );
}
