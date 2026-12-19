"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { Product } from "@/lib/types";
import {
  lookupProductByBarcode,
  POPULAR_SAMPLE_BARCODES,
  type SampleBarcode,
} from "@/lib/barcodes";
import {
  parseBarcodeInput,
  validateImageUploadFile,
} from "../../lib/security/input-validation";

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onProductScanned: (product: Product, quantityValue?: string, unit?: "g" | "kg" | "ml" | "l") => void;
}

type ScanTab = "camera" | "photo" | "manual";

/**
 * Synthesizes a soft, pleasant scanner chime via Web Audio API
 */
function playScanChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime); // A5 note
    osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.12); // E6 note

    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.24);
  } catch {
    // AudioContext blocked or unsupported, fail silently
  }
}

export function BarcodeScannerModal({
  isOpen,
  onClose,
  onProductScanned,
}: BarcodeScannerModalProps) {
  const [activeTab, setActiveTab] = useState<ScanTab>("camera");
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [hasCameraSupport, setHasCameraSupport] = useState(true);

  // Scanned item state
  const [lastScannedCode, setLastScannedCode] = useState<string>("");
  const [matchedProduct, setMatchedProduct] = useState<Product | null>(null);
  const [scannedQty, setScannedQty] = useState<string>("1");
  const [scannedUnit, setScannedUnit] = useState<"g" | "kg" | "ml" | "l">("kg");
  const [addedSuccessMessage, setAddedSuccessMessage] = useState<string | null>(null);

  // Manual code input
  const [manualCode, setManualCode] = useState("");
  const [manualSearchError, setManualSearchError] = useState<string | null>(null);

  // File upload scan state
  const [fileScanStatus, setFileScanStatus] = useState<string | null>(null);

  const scannerContainerRef = useRef<HTMLDivElement>(null);
  const html5QrCodeRef = useRef<unknown>(null);
  const isScanningRef = useRef(false);

  // Stop camera stream safely
  const stopScanner = useCallback(async () => {
    if (html5QrCodeRef.current && isScanningRef.current) {
      try {
        const scanner = html5QrCodeRef.current as {
          stop: () => Promise<void>;
          clear: () => Promise<void>;
        };
        await scanner.stop();
        await scanner.clear();
      } catch (err) {
        console.warn("Error stopping Html5Qrcode scanner:", err);
      } finally {
        isScanningRef.current = false;
        html5QrCodeRef.current = null;
      }
    }
  }, []);

  // Handle a successfully resolved barcode
  const handleBarcodeDetected = useCallback(
    (barcode: string) => {
      const match = lookupProductByBarcode(barcode);
      setLastScannedCode(barcode);
      playScanChime();

      if (match) {
        setMatchedProduct(match.product);
        const defaultU = match.product.unit === "g" ? "kg" : "l";
        setScannedUnit(defaultU);
        setScannedQty("1");
        // Automatically add to basket immediately on scan like real retail checkout scanner
        onProductScanned(match.product, "1", defaultU);
        setAddedSuccessMessage(`✓ Automatically added "${match.product.name}" (1 ${defaultU === "l" ? "L" : defaultU}) to your basket!`);
        setManualSearchError(null);
      } else {
        setMatchedProduct(null);
        setAddedSuccessMessage(null);
        setManualSearchError(`Barcode "${barcode}" detected, but not found in catalog.`);
      }
    },
    [onProductScanned]
  );

  // Start Html5Qrcode camera scanning
  const startCameraScanner = useCallback(async () => {
    if (typeof window === "undefined" || !scannerContainerRef.current) return;
    await stopScanner();

    setCameraLoading(true);
    setCameraError(null);

    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scannerId = "paisa-barcode-reader";
      
      // Ensure element exists in DOM
      if (!document.getElementById(scannerId)) {
        setCameraLoading(false);
        return;
      }

      const html5QrCode = new Html5Qrcode(scannerId);
      html5QrCodeRef.current = html5QrCode;

      const config = {
        fps: 10,
        qrbox: { width: 280, height: 180 },
        aspectRatio: 1.333,
      };

      await html5QrCode.start(
        { facingMode: "environment" },
        config,
        (decodedText: string) => {
          if (!isScanningRef.current) return;
          // Temporarily pause to avoid rapid re-triggers
          handleBarcodeDetected(decodedText);
        },
        () => {
          // Frame decode error (normal when no barcode in frame)
        }
      );

      isScanningRef.current = true;
      setCameraLoading(false);
      setHasCameraSupport(true);
    } catch (err) {
      console.warn("Could not start live camera scanner:", err);
      isScanningRef.current = false;
      setCameraLoading(false);
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.includes("NotAllowedError") || errMsg.includes("Permission")) {
        setCameraError("Camera permission was denied. Please allow camera access in browser settings, or use photo upload / manual input.");
      } else if (errMsg.includes("NotFoundError") || errMsg.includes("DevicesNotFoundError")) {
        setCameraError("No video camera found on this device. Please upload a photo of the barcode or use manual input.");
        setHasCameraSupport(false);
      } else {
        setCameraError("Camera scanner unavailable on this device. Please use photo upload or manual input.");
      }
    }
  }, [handleBarcodeDetected, stopScanner]);

  // Handle activeTab changes
  useEffect(() => {
    if (!isOpen) {
      void stopScanner();
      return;
    }

    if (activeTab === "camera") {
      const timer = setTimeout(() => {
        void startCameraScanner();
      }, 150);
      return () => {
        clearTimeout(timer);
        void stopScanner();
      };
    } else {
      void stopScanner();
    }
  }, [isOpen, activeTab, startCameraScanner, stopScanner]);

  // Clean up on unmount or modal close
  useEffect(() => {
    return () => {
      void stopScanner();
    };
  }, [stopScanner]);

  // Keyboard accessibility (ESC to close)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Handle image file scan
  async function handleFileUpload(file: File) {
    const check = validateImageUploadFile(file);
    if (!check.ok) {
      setFileScanStatus(check.error);
      return;
    }
    setFileScanStatus("Scanning photo for barcode...");
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const tempScanner = new Html5Qrcode("paisa-barcode-file-reader");
      const decodedText = await tempScanner.scanFile(file, true);
      await tempScanner.clear();
      setFileScanStatus(null);
      handleBarcodeDetected(decodedText);
    } catch {
      setFileScanStatus("No readable barcode detected in this image. Ensure the barcode is clear, focused, and well lit.");
    }
  }

  // Handle manual input search
  function handleManualSearch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const parsed = parseBarcodeInput(manualCode);
    if (!parsed.ok) {
      setManualSearchError("Enter a valid 4–32 character alphanumeric barcode.");
      return;
    }
    handleBarcodeDetected(parsed.value);
  }



  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void stopScanner();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, stopScanner, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
      <motion.div
        className="barcode-modal-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="barcode-scanner-title"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            void stopScanner();
            onClose();
          }
        }}
      >
        <motion.div
          className="barcode-modal-card"
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        >
        {/* Header */}
        <div className="barcode-modal-header">
          <div className="barcode-modal-title-group">
            <span className="barcode-scanner-icon" aria-hidden="true">📷</span>
            <div>
              <h3 id="barcode-scanner-title">Product Barcode Scanner</h3>
              <p className="barcode-modal-subtitle">
                Scan grocery pack barcodes to instantly add items to your comparison basket
              </p>
            </div>
          </div>
          <button
            type="button"
            className="barcode-close-btn"
            onClick={() => {
              void stopScanner();
              onClose();
            }}
            aria-label="Close barcode scanner"
          >
            ✕
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="barcode-tabs-bar" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "camera"}
            className={`barcode-tab ${activeTab === "camera" ? "active" : ""}`}
            onClick={() => setActiveTab("camera")}
          >
            📸 Live Camera
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "photo"}
            className={`barcode-tab ${activeTab === "photo" ? "active" : ""}`}
            onClick={() => setActiveTab("photo")}
          >
            📁 Upload Photo
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "manual"}
            className={`barcode-tab ${activeTab === "manual" ? "active" : ""}`}
            onClick={() => setActiveTab("manual")}
          >
            ⚡ Sample & Type Code
          </button>
        </div>

        {/* Scanner Content Area */}
        <div className="barcode-modal-body">
          {/* Scanned Match Result Panel - Displayed immediately at the top upon scan */}
          {matchedProduct && (
            <div className="scanned-result-panel">
              <div className="scanned-result-header">
                <span className="scanned-badge">✓ Product Identified</span>
                <span className="scanned-code-tag">Code: {lastScannedCode}</span>
              </div>

              <div className="scanned-product-info">
                <div>
                  <h4 className="scanned-product-name">{matchedProduct.name}</h4>
                  <p className="scanned-product-cat">
                    Category: <strong>{matchedProduct.category ?? "Staples"}</strong> · Base unit: {matchedProduct.unit}
                  </p>
                </div>

                <div className="scanned-quantity-row">
                  <label htmlFor="scanned-qty-input" style={{ fontSize: "13px", fontWeight: 700 }}>
                    Quantity:
                  </label>
                  <div className="quantity-control" style={{ maxWidth: "160px" }}>
                    <input
                      id="scanned-qty-input"
                      type="number"
                      min="0.1"
                      step="any"
                      value={scannedQty}
                      onChange={(e) => {
                        setScannedQty(e.target.value);
                        if (matchedProduct && e.target.value) {
                          onProductScanned(matchedProduct, e.target.value, scannedUnit);
                        }
                      }}
                      style={{ width: "75px" }}
                    />
                    <select
                      value={scannedUnit}
                      onChange={(e) => {
                        const u = e.target.value as "g" | "kg" | "ml" | "l";
                        setScannedUnit(u);
                        if (matchedProduct && scannedQty) {
                          onProductScanned(matchedProduct, scannedQty, u);
                        }
                      }}
                      style={{ width: "65px" }}
                    >
                      {(matchedProduct.unit === "g" ? ["kg", "g"] : ["l", "ml"]).map((u) => (
                        <option value={u} key={u}>
                          {u === "l" ? "L" : u}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {addedSuccessMessage && (
                <div className="added-celebration-toast">
                  <span>🎉</span>
                  <strong>{addedSuccessMessage}</strong>
                </div>
              )}

              <div className="scanned-actions-row">
                <button
                  type="button"
                  className="primary-button"
                  style={{ minHeight: "42px", padding: "8px 18px", fontSize: "13px" }}
                  onClick={() => {
                    void stopScanner();
                    onClose();
                  }}
                >
                  ✓ Done & View Basket
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  style={{ minHeight: "42px", padding: "8px 18px", fontSize: "13px" }}
                  onClick={() => {
                    setMatchedProduct(null);
                    setAddedSuccessMessage(null);
                    if (activeTab === "camera") {
                      void startCameraScanner();
                    }
                  }}
                >
                  Scan Next Item
                </button>
              </div>
            </div>
          )}

          {/* TAB 1: Live Camera View */}
          {activeTab === "camera" && (
            <div className="camera-view-container">
              <div className="scanner-frame-wrapper">
                <div id="paisa-barcode-reader" ref={scannerContainerRef} className="scanner-video-element" />

                {cameraLoading && (
                  <div className="camera-overlay-message">
                    <span className="camera-spinner" aria-hidden="true" />
                    <p>Initializing camera...</p>
                  </div>
                )}

                {cameraError && (
                  <div className="camera-overlay-message error">
                    <span style={{ fontSize: "28px" }}>⚠️</span>
                    <p>{cameraError}</p>
                    <button
                      type="button"
                      className="primary-button"
                      style={{ padding: "8px 16px", minHeight: "40px", fontSize: "13px" }}
                      onClick={() => setActiveTab("manual")}
                    >
                      Use Sample Barcodes or Type Code
                    </button>
                  </div>
                )}

                {!cameraLoading && !cameraError && (
                  <div className="scanner-laser" aria-hidden="true" />
                )}
              </div>

              <div className="camera-help-bar">
                <span>💡 Center barcode within the frame. Works on FMCG groceries (EAN-13, UPC).</span>
                {hasCameraSupport && !cameraError && (
                  <button
                    type="button"
                    className="restart-camera-btn"
                    onClick={() => void startCameraScanner()}
                  >
                    🔄 Restart Camera
                  </button>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: Upload Photo */}
          {activeTab === "photo" && (
            <div className="photo-upload-container">
              <div id="paisa-barcode-file-reader" style={{ display: "none" }} />
              <div className="upload-dropzone">
                <span style={{ fontSize: "42px" }} aria-hidden="true">🖼️</span>
                <h4>Upload or snap a barcode picture</h4>
                <p className="muted" style={{ fontSize: "13px" }}>
                  Take a picture with your phone camera or select a screenshot/photo of the product barcode.
                </p>
                <label className="upload-file-button">
                  Choose Photo
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    capture="environment"
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleFileUpload(file);
                    }}
                  />
                </label>
              </div>

              {fileScanStatus && (
                <div className={`scan-status-alert ${fileScanStatus.includes("No readable") ? "error" : "info"}`}>
                  {fileScanStatus}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Sample & Manual Barcodes */}
          {activeTab === "manual" && (
            <div className="manual-input-container">
              <form onSubmit={handleManualSearch} className="manual-code-form">
                <label htmlFor="manual-barcode-input" className="field-label">
                  Enter 13-digit EAN Barcode or Product Code:
                </label>
                <div className="manual-code-input-row">
                  <input
                    id="manual-barcode-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={32}
                    placeholder="e.g. 8901030383748"
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    className="manual-code-input"
                  />
                  <button type="submit" className="primary-button manual-search-btn">
                    Lookup
                  </button>
                </div>
              </form>

              {manualSearchError && (
                <div className="scan-status-alert error">
                  {manualSearchError}
                </div>
              )}

              <div className="sample-barcodes-section">
                <span className="field-label">Click a popular grocery barcode to test:</span>
                <div className="sample-barcodes-grid">
                  {POPULAR_SAMPLE_BARCODES.map((item: SampleBarcode) => (
                    <button
                      key={item.barcode}
                      type="button"
                      className="sample-barcode-card"
                      onClick={() => {
                        setManualCode(item.barcode);
                        handleBarcodeDetected(item.barcode);
                      }}
                    >
                      <div className="sample-barcode-meta">
                        <strong>{item.name}</strong>
                        <small>{item.category}</small>
                      </div>
                      <span className="sample-barcode-code">{item.barcode}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="barcode-modal-footer">
          <span className="footer-tip">
            Scanned products are added with honest package sizing and price comparison across all 50+ stores.
          </span>
          <button
            type="button"
            className="primary-button"
            style={{ minHeight: "44px", padding: "10px 20px" }}
            onClick={() => {
              void stopScanner();
              onClose();
            }}
          >
            Done & View Basket
          </button>
        </div>
      </motion.div>
    </motion.div>
      )}
    </AnimatePresence>
  );
}

export default BarcodeScannerModal;
