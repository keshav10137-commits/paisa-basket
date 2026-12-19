"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, useSpring, useTransform, type SpringOptions } from "motion/react";

const DEFAULT_SPRING: SpringOptions = {
  stiffness: 180,
  damping: 26,
  mass: 0.7,
};

function formatInrPaise(paise: number) {
  const rounded = Math.round(paise);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: rounded % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(rounded / 100);
}

export function AnimatedNumber({
  value,
  className = "",
  springOptions = DEFAULT_SPRING,
}: {
  value: number;
  className?: string;
  springOptions?: SpringOptions;
}) {
  const prefersReducedMotion = useReducedMotion();
  const spring = useSpring(value, springOptions);
  const display = useTransform(spring, (current) => Math.round(current).toLocaleString("en-IN"));

  useEffect(() => {
    spring.set(value);
  }, [spring, value]);

  if (prefersReducedMotion) {
    return <span className={`tabular-nums ${className}`.trim()}>{Math.round(value).toLocaleString("en-IN")}</span>;
  }

  return <motion.span className={`tabular-nums ${className}`.trim()}>{display}</motion.span>;
}

export function AnimatedMoney({
  paise,
  className = "",
  springOptions = DEFAULT_SPRING,
  highlightOnChange = true,
}: {
  paise: number;
  className?: string;
  springOptions?: SpringOptions;
  highlightOnChange?: boolean;
}) {
  const prefersReducedMotion = useReducedMotion();
  const spring = useSpring(paise, springOptions);
  const display = useTransform(spring, (current) => formatInrPaise(current));
  const prevPaiseRef = useRef(paise);
  const [flashKey, setFlashKey] = useState(0);

  useEffect(() => {
    spring.set(paise);
    if (highlightOnChange && prevPaiseRef.current !== paise) {
      prevPaiseRef.current = paise;
      const t = setTimeout(() => setFlashKey((k) => k + 1), 0);
      return () => clearTimeout(t);
    }
    prevPaiseRef.current = paise;
  }, [spring, paise, highlightOnChange]);

  if (prefersReducedMotion) {
    return <span className={`tabular-nums ${className}`.trim()}>{formatInrPaise(paise)}</span>;
  }

  return (
    <motion.span
      key={highlightOnChange && flashKey > 0 ? flashKey : undefined}
      initial={highlightOnChange && flashKey > 0 ? { scale: 1.04 } : false}
      animate={{ scale: 1 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className={`tabular-nums mp-animated-money ${flashKey > 0 ? "mp-value-updated" : ""} ${className}`.trim()}
      style={{ display: "inline-block" }}
    >
      <motion.span>{display}</motion.span>
    </motion.span>
  );
}
