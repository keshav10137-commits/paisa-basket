import { describe, expect, it } from "vitest";
import {
  MAX_BARCODE_IMAGE_BYTES,
  parseBarcodeInput,
  parseSafeIdentifier,
  parseStrictPositiveInt,
  sanitizePlainText,
  validateImageUploadFile,
} from "./input-validation";

describe("Strict input validation and sanitization", () => {
  it("strips HTML/script tags and control characters from plain text", () => {
    const dirty = "Milk <script>alert(1)</script>\u0000 1L";
    expect(sanitizePlainText(dirty, 100)).toBe("Milk alert(1) 1L");
    expect(sanitizePlainText(12345 as unknown as string, 100)).toBe("");
  });

  it("rejects SQL injection, command injection, and wrong types in identifiers", () => {
    expect(parseSafeIdentifier("milk-1l", "productId").ok).toBe(true);
    expect(parseSafeIdentifier("milk' OR '1'='1", "productId").ok).toBe(false);
    expect(parseSafeIdentifier("milk; rm -rf /", "productId").ok).toBe(false);
    expect(parseSafeIdentifier("$(whoami)", "productId").ok).toBe(false);
    expect(parseSafeIdentifier(12345, "productId").ok).toBe(false);
    expect(parseSafeIdentifier("", "productId").ok).toBe(false);
  });

  it("enforces strict integer bounds", () => {
    expect(parseStrictPositiveInt(5000, { field: "targetPricePaise", min: 1, max: 100_000 })).toEqual({
      ok: true,
      value: 5000,
    });
    expect(parseStrictPositiveInt("5000", { field: "targetPricePaise", min: 1, max: 100_000 }).ok).toBe(false);
    expect(parseStrictPositiveInt(12.34, { field: "targetPricePaise", min: 1, max: 100_000 }).ok).toBe(false);
    expect(parseStrictPositiveInt(0, { field: "targetPricePaise", min: 1, max: 100_000 }).ok).toBe(false);
    expect(parseStrictPositiveInt(999_999, { field: "targetPricePaise", min: 1, max: 100_000 }).ok).toBe(false);
  });

  it("validates barcode inputs strictly", () => {
    expect(parseBarcodeInput("8901030383748")).toEqual({
      ok: true,
      value: "8901030383748",
    });
    expect(parseBarcodeInput("<img src=x onerror=alert(1)>").ok).toBe(false);
    expect(parseBarcodeInput("12").ok).toBe(false);
  });

  it("rejects SVG, executable, empty, and oversized uploads while allowing valid raster images", () => {
    expect(
      validateImageUploadFile({ name: "barcode.png", type: "image/png", size: 2048 }),
    ).toEqual({ ok: true });

    expect(
      validateImageUploadFile({ name: "xss.svg", type: "image/svg+xml", size: 1024 }).ok,
    ).toBe(false);
    expect(
      validateImageUploadFile({ name: "payload.html", type: "text/html", size: 1024 }).ok,
    ).toBe(false);
    expect(
      validateImageUploadFile({
        name: "huge.jpg",
        type: "image/jpeg",
        size: MAX_BARCODE_IMAGE_BYTES + 1,
      }).ok,
    ).toBe(false);
    expect(
      validateImageUploadFile({ name: "empty.png", type: "image/png", size: 0 }).ok,
    ).toBe(false);
  });
});
