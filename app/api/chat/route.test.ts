import { describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const postChat = (body: unknown) =>
  POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  );

describe("POST /api/chat - Groq chatbot route", () => {
  it("rejects non-JSON payload with HTTP 400", async () => {
    const res = await postChat("invalid-json{");
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("INVALID_JSON");
  });

  it("rejects payload missing messages with HTTP 400", async () => {
    const res = await postChat({});
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("INVALID_REQUEST");
  });

  it("rejects empty messages array with HTTP 400", async () => {
    const res = await postChat({ messages: [] });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("INVALID_REQUEST");
  });

  it("returns fallback reply if GROQ_API_KEY is not set", async () => {
    const originalKey = process.env.GROQ_API_KEY;
    try {
      delete process.env.GROQ_API_KEY;
      const res = await postChat({
        messages: [{ role: "user", content: "How do I save money on groceries?" }],
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.source).toBe("fallback");
      expect(json.message).toContain("PaisaBot");
    } finally {
      process.env.GROQ_API_KEY = originalKey;
    }
  });

  it("handles Groq error and returns fallback response", async () => {
    const originalKey = process.env.GROQ_API_KEY;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Rate limited", { status: 429 })
    );

    try {
      process.env.GROQ_API_KEY = "gsk_test_key";
      const res = await postChat({
        messages: [{ role: "user", content: "Hi" }],
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.source).toBe("fallback");
      expect(json.message).toContain("PaisaBot");
    } finally {
      fetchSpy.mockRestore();
      process.env.GROQ_API_KEY = originalKey;
    }
  });

  it("returns AI reply when Groq succeeds", async () => {
    const originalKey = process.env.GROQ_API_KEY;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "To save the most, bundle your high-volume staples like atta and rice in 5kg packs!",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    try {
      process.env.GROQ_API_KEY = "gsk_test_key";
      const res = await postChat({
        messages: [{ role: "user", content: "Best way to save on atta?" }],
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.source).toBe("groq");
      expect(json.message).toContain("bundle your high-volume staples");
    } finally {
      fetchSpy.mockRestore();
      process.env.GROQ_API_KEY = originalKey;
    }
  });
});
