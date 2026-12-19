"use client";

import React, { useEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useReducedMotion } from "motion/react";

export type InfiniteSliderProps = {
  children: React.ReactNode;
  gap?: number;
  speed?: number;
  speedOnHover?: number;
  direction?: "horizontal" | "vertical";
  reverse?: boolean;
  className?: string;
  showPauseToggle?: boolean;
  pauseLabel?: string;
};

export function InfiniteSlider({
  children,
  gap = 16,
  speed = 42,
  speedOnHover = 16,
  direction = "horizontal",
  reverse = false,
  className = "",
  showPauseToggle = true,
  pauseLabel = "scrolling items",
}: InfiniteSliderProps) {
  const [isHovering, setIsHovering] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const trackRef = useRef<HTMLDivElement>(null);
  const translation = useMotionValue(0);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [cycleKey, setCycleKey] = useState(0);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    const el = trackRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setSize({ width: rect.width, height: rect.height });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [children]);

  const currentSpeed = isHovering && speedOnHover ? speedOnHover : speed;
  const active = !prefersReducedMotion && !isPaused;

  useEffect(() => {
    if (!active) return;
    const trackSize = direction === "horizontal" ? size.width : size.height;
    if (trackSize <= 0) return;

    const contentSize = trackSize + gap;
    const from = reverse ? -contentSize / 2 : 0;
    const to = reverse ? 0 : -contentSize / 2;
    const distanceToTravel = Math.abs(to - from);
    const duration = distanceToTravel / currentSpeed;
    if (!Number.isFinite(duration) || duration <= 0) return;

    let controls;
    if (isTransitioning) {
      const remainingDistance = Math.abs(translation.get() - to);
      const transitionDuration = remainingDistance / currentSpeed;
      controls = animate(translation, [translation.get(), to], {
        ease: "linear",
        duration: Math.max(0.05, transitionDuration),
        onComplete: () => {
          setIsTransitioning(false);
          setCycleKey((k) => k + 1);
        },
      });
    } else {
      controls = animate(translation, [from, to], {
        ease: "linear",
        duration,
        repeat: Infinity,
        repeatType: "loop",
        repeatDelay: 0,
        onRepeat: () => {
          translation.set(from);
        },
      });
    }

    return () => controls?.stop();
  }, [
    active,
    cycleKey,
    translation,
    currentSpeed,
    size.width,
    size.height,
    gap,
    isTransitioning,
    direction,
    reverse,
  ]);

  if (prefersReducedMotion || isPaused) {
    return (
      <div className={`mp-slider-shell ${className}`.trim()}>
        <div
          className="mp-slider-static"
          style={{
            display: "flex",
            flexDirection: direction === "horizontal" ? "row" : "column",
            gap: `${gap}px`,
            overflowX: direction === "horizontal" ? "auto" : undefined,
            paddingBottom: "4px",
          }}
        >
          {children}
        </div>
        {showPauseToggle && !prefersReducedMotion && (
          <button
            type="button"
            className="mp-slider-toggle"
            onClick={() => setIsPaused(false)}
            aria-label={`Play ${pauseLabel}`}
          >
            ▶ Play
          </button>
        )}
      </div>
    );
  }

  const hoverProps = speedOnHover
    ? {
        onHoverStart: () => {
          setIsTransitioning(true);
          setIsHovering(true);
        },
        onHoverEnd: () => {
          setIsTransitioning(true);
          setIsHovering(false);
        },
      }
    : {};

  return (
    <div className={`mp-slider-shell ${className}`.trim()}>
      <div className="mp-slider-viewport">
        <motion.div
          ref={trackRef}
          className="mp-slider-track"
          style={{
            display: "flex",
            width: "max-content",
            flexDirection: direction === "horizontal" ? "row" : "column",
            gap: `${gap}px`,
            ...(direction === "horizontal" ? { x: translation } : { y: translation }),
          }}
          {...hoverProps}
        >
          {children}
          <div
            aria-hidden="true"
            style={{
              display: "flex",
              flexDirection: direction === "horizontal" ? "row" : "column",
              gap: `${gap}px`,
            }}
          >
            {children}
          </div>
        </motion.div>
      </div>
      {showPauseToggle && (
        <button
          type="button"
          className="mp-slider-toggle"
          onClick={() => setIsPaused(true)}
          aria-label={`Pause ${pauseLabel}`}
        >
          ❚❚ Pause
        </button>
      )}
    </div>
  );
}
