import { describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { compareBasket } from "../../../lib/compare";
import { demoRequest } from "../../../lib/demo-data";
import {
  generateFallbackExplanation,
  generateGroqExplanation,
  limitSentences,
  validateComparisonResult,
} from "../../../lib/explain";

const postExplain = (body: unknown) =>
  POST(
    new Request("http://localhost/api/explain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  );

describe("lib/explain - validation & fallback", () => {
  const result = compareBasket(demoRequest);

  it("validates well-formed comparison results successfully", () => {
    const validated = validateComparisonResult(result);
    expect(validated.cheapestPayableNow.payableNowPaise).toBe(33200);
  });

  it("rejects invalid or inconsistent comparison results", () => {
    expect(() => validateComparisonResult(null)).toThrow(/must be an object/);
    expect(() => validateComparisonResult({})).toThrow(/Missing cheapestPayableNow/);

    const tampered = JSON.parse(JSON.stringify(result));
    tampered.cheapestPayableNow.payableNowPaise = 99999; // doesn't match items + delivery - discount
    expect(() => validateComparisonResult(tampered)).toThrow(/does not match/);

    const unknownShop = JSON.parse(JSON.stringify(result));
    unknownShop.cheapestPayableNow.shopIds = ["ghost-shop-999"];
    expect(() => validateComparisonResult(unknownShop)).toThrow(/Unknown shop ID/);
  });

  it("produces deterministic fallback explanations with at most 2 sentences", () => {
    const fallback = generateFallbackExplanation(result);
    expect(typeof fallback).toBe("string");
    expect(fallback.length).toBeGreaterThan(10);
    // Count sentences
    const sentenceCount = (fallback.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? []).length;
    expect(sentenceCount).toBeLessThanOrEqual(2);
    expect(fallback).toContain("Zepto");
  });

  it("limitSentences strictly clamps verbose text to at most 2 sentences", () => {
    const threeSentences = "This is sentence one. This is sentence two. This is sentence three.";
    const clamped = limitSentences(threeSentences, 2);
    expect(clamped).toBe("This is sentence one. This is sentence two.");
  });
});

describe("POST /api/explain - route & Groq integration", () => {
  const result = compareBasket(demoRequest);

  it("returns 400 for malformed JSON or invalid schema", async () => {
    const resBadJson = await postExplain("invalid-json{");
    expect(resBadJson.status).toBe(400);

    const resBadSchema = await postExplain({ result: { invalid: true } });
    expect(resBadSchema.status).toBe(400);
    const body = await resBadSchema.json();
    expect(body.error.code).toBe("INVALID_REQUEST");
  });

  it("executes fallback path when Groq API key is not provided", async () => {
    const explanationRes = await generateGroqExplanation(result, {
      apiKey: "",
    });
    expect(explanationRes.source).toBe("fallback");
    expect(explanationRes.explanation).toContain("Zepto");
    const count = (explanationRes.explanation.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? []).length;
    expect(count).toBeLessThanOrEqual(2);
  });

  it("executes fallback path gracefully when Groq returns an HTTP error", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: "Internal Server Error" }),
    });

    const explanationRes = await generateGroqExplanation(result, {
      apiKey: "test-key",
      fetchFn: mockFetch as unknown as typeof fetch,
    });

    expect(explanationRes.source).toBe("fallback");
    expect(explanationRes.explanation.length).toBeGreaterThan(0);
  });

  it("executes fallback path gracefully when Groq times out or network fails", async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error("Network timeout"));

    const explanationRes = await generateGroqExplanation(result, {
      apiKey: "test-key",
      fetchFn: mockFetch as unknown as typeof fetch,
    });

    expect(explanationRes.source).toBe("fallback");
    expect(explanationRes.explanation.length).toBeGreaterThan(0);
  });

  it("successfully parses valid Groq response and formats at most 2 sentences", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content:
                "Shop B won the basket because of the ₹25 instant UPI discount. Note that whole packs leave surplus milk.",
            },
          },
        ],
      }),
    });

    const explanationRes = await generateGroqExplanation(result, {
      apiKey: "mock-valid-key",
      fetchFn: mockFetch as unknown as typeof fetch,
    });

    expect(explanationRes.source).toBe("groq");
    expect(explanationRes.explanation).toContain("Shop B won the basket");
    const count = (explanationRes.explanation.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? []).length;
    expect(count).toBeLessThanOrEqual(2);
  });

  it("POST /api/explain returns 200 with an explanation for valid comparison result", async () => {
    const response = await postExplain({ result });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(typeof body.explanation).toBe("string");
    expect(body.explanation.length).toBeGreaterThan(0);
    expect(["groq", "fallback"]).toContain(body.source);
  });
});
