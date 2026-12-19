"use client";

import React, { Component, useSyncExternalStore, type ErrorInfo, type ReactNode } from "react";
import { Canvas } from "@react-three/fiber";
import { BasketMeshGroup } from "./basket-scene";
import { BasketPlaceholder } from "../ui";

interface Basket3DProps {
  shopId?: string;
  shopName?: string;
  className?: string;
}

interface ErrorBoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class WebGLErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.warn("WebGL 3D canvas failed, falling back to static visual:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

let cachedWebGLSupport: boolean | null = null;
function checkWebGLSupport(): boolean {
  if (typeof window === "undefined") return false;
  if (cachedWebGLSupport !== null) return cachedWebGLSupport;
  try {
    const canvas = document.createElement("canvas");
    cachedWebGLSupport = Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2") ||
          canvas.getContext("webgl") ||
          (canvas as unknown as { getContext: (type: string) => unknown }).getContext("experimental-webgl"))
    );
  } catch {
    cachedWebGLSupport = false;
  }
  return cachedWebGLSupport;
}

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

function subscribeReducedMotion(callback: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (mediaQuery.addEventListener) {
    mediaQuery.addEventListener("change", callback);
    return () => mediaQuery.removeEventListener("change", callback);
  }
  return () => {};
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false
  );
}

export default function BasketCanvas({ shopId, shopName, className = "" }: Basket3DProps) {
  const isClient = useIsClient();
  const reducedMotion = usePrefersReducedMotion();
  const hasWebGL = isClient ? checkWebGLSupport() : false;

  // During SSR or if WebGL is unavailable on this device, render accessible static fallback
  if (!isClient || !hasWebGL) {
    return <BasketPlaceholder />;
  }

  return (
    <WebGLErrorBoundary fallback={<BasketPlaceholder />}>
      <div
        className={`basket-3d-container ${className}`.trim()}
        aria-hidden="true"
        title={shopName ? `3D Grocery Basket · ${shopName}` : "3D Grocery Basket"}
      >
        <Canvas
          camera={{ position: [0, 1.25, 3.6], fov: 42 }}
          dpr={[1, 1.5]}
          gl={{
            antialias: true,
            alpha: true,
            powerPreference: "low-power",
            depth: true,
          }}
          style={{ width: "100%", height: "100%", pointerEvents: "none" }}
        >
          {/* Natural studio three-point lighting */}
          <ambientLight intensity={0.85} />
          <directionalLight position={[4, 6, 5]} intensity={1.3} color="#ffffff" />
          <directionalLight position={[-4, 3, -2]} intensity={0.6} color="#a7f3d0" />
          <directionalLight position={[0, -3, 2]} intensity={0.25} color="#e0e7ff" />

          {/* 3D Basket Mesh with procedural groceries and transition */}
          <BasketMeshGroup shopId={shopId} prefersReducedMotion={reducedMotion} />
        </Canvas>
        <span className="basket-3d-label">
          {shopName ? `3D Basket · ${shopName}` : "Interactive 3D Grocery Basket"}
        </span>
      </div>
    </WebGLErrorBoundary>
  );
}
