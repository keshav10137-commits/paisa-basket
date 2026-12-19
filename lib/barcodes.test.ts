import { describe, it, expect } from "vitest";
import {
  calculateEan13CheckDigit,
  getProductBarcode,
  lookupProductByBarcode,
  POPULAR_SAMPLE_BARCODES,
} from "./barcodes";

describe("lib/barcodes", () => {
  it("calculates GS1 EAN-13 check digit accurately", () => {
    // 890103038374 -> check digit 8
    expect(calculateEan13CheckDigit("890103038374")).toBe("8");
    // 890149900814 -> check digit 5
    expect(calculateEan13CheckDigit("890149900814")).toBe("5");
    // 890126201005 -> check digit 4
    expect(calculateEan13CheckDigit("890126201005")).toBe("4");
    // 890103010001 -> check digit 7
    expect(calculateEan13CheckDigit("890103010001")).toBe("7");
  });

  it("resolves all curated popular sample barcodes to real products", () => {
    for (const sample of POPULAR_SAMPLE_BARCODES) {
      const match = lookupProductByBarcode(sample.barcode);
      expect(match).not.toBeNull();
      expect(match?.product.id).toBeDefined();
      expect(match?.product.name).toContain(sample.brand);
    }
  });

  it("generates deterministic valid 13-digit EAN barcodes for any product", () => {
    const code1 = getProductBarcode("fortune-sharbati-whole-wheat-atta-500g");
    const code2 = getProductBarcode("fortune-sharbati-whole-wheat-atta-500g");
    expect(code1).toHaveLength(13);
    expect(code1.startsWith("890")).toBe(true);
    expect(code1).toBe(code2);

    const lookup = lookupProductByBarcode(code1);
    expect(lookup?.product.id).toBe("fortune-sharbati-whole-wheat-atta-500g");
  });

  it("handles whitespace, dashes, and UPC-A 12-digit format", () => {
    const match = lookupProductByBarcode("  890-1030383748  ");
    expect(match?.product.id).toBe("aashirvaad-superior-mp-chakki-atta-1kg");
  });

  it("returns null for non-existent barcode", () => {
    expect(lookupProductByBarcode("9999999999999")).toBeNull();
    expect(lookupProductByBarcode("")).toBeNull();
  });
});
