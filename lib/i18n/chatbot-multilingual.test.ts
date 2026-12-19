import { afterEach, describe, expect, it, vi } from "vitest";
import { SUPPORTED_LOCALES, type AppLocale } from "../../i18n/config";
import { getLiveBotContext, searchCatalogForQuery } from "../chatbot-live-engine";
import { POST as postChat } from "../../app/api/chat/route";

const SAMPLE_QUERIES: Record<AppLocale, string> = {
  en: "What is the price of rice and milk?",
  hi: "चावल और दूध की कीमत क्या है?",
  te: "బియ్యం మరియు పాలు ధర ఎంత?",
  ta: "அரிசி மற்றும் பால் விலை என்ன?",
  kn: "ಅಕ್ಕಿ ಮತ್ತು ಹಾಲಿನ ಬೆಲೆ ಎಷ್ಟು?",
  ml: "അരിയുടെയും പാലിന്റെയും വില എത്ര?",
  bn: "চাল এবং দুধের দাম কত?",
  mr: "तांदूळ आणि दुधाची किंमत काय आहे?",
  es: "¿Cuál es el precio del arroz y la leche?",
  fr: "Quel est le prix du riz et du lait ?",
  de: "Was kostet Reis und Milch?",
};

describe("Multilingual AI Chatbot Integration", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("matches regional-language and mixed-language grocery queries to catalog products", () => {
    expect(searchCatalogForQuery("బియ్యం మరియు పాలు").some((m) => m.product.id === "rice")).toBe(true);
    expect(searchCatalogForQuery("चावल और दूध का दाम").some((m) => m.product.id === "milk")).toBe(true);
    expect(searchCatalogForQuery("Zepto lo milk price ఎంత?").some((m) => m.product.id === "milk")).toBe(true);
    expect(searchCatalogForQuery("அரிசி விலை").some((m) => m.product.id === "rice")).toBe(true);
    expect(searchCatalogForQuery("arroz y leche").some((m) => m.product.id === "rice")).toBe(true);
    expect(searchCatalogForQuery("reis und milch").some((m) => m.product.id === "milk")).toBe(true);
  });

  it("handles questions in all 11 supported languages and responds in the selected language", async () => {
    const originalKey = process.env.GROQ_API_KEY;
    delete process.env.GROQ_API_KEY;

    try {
      for (const locale of SUPPORTED_LOCALES) {
        const res = await postChat(
          new Request("http://localhost/api/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              locale,
              messages: [{ role: "user", content: SAMPLE_QUERIES[locale] }],
            }),
          }),
        );
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.locale).toBe(locale);
        expect(body.source).toBe("fallback");
        expect(typeof body.message).toBe("string");
        expect(body.message.length).toBeGreaterThan(20);
        // Product IDs and INR currency symbol must never be translated away
        expect(body.message).toContain("₹");
      }
    } finally {
      process.env.GROQ_API_KEY = originalKey;
    }
  });

  it("injects selected language instructions into Groq system prompt while preserving history and store names", async () => {
    const originalKey = process.env.GROQ_API_KEY;
    process.env.GROQ_API_KEY = "gsk_test_multilingual";

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "నమస్కారం! Zepto వద్ద బియ్యం నమూనా ధర ₹135.",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    try {
      const res = await postChat(
        new Request("http://localhost/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            locale: "te",
            messages: [
              { role: "user", content: "Hi, I need rice." },
              { role: "assistant", content: "Sure, checking Bengaluru rice prices." },
              { role: "user", content: "Zepto లో rice ధర ఎంత?" },
            ],
          }),
        }),
      );

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.locale).toBe("te");
      expect(json.source).toBe("groq");
      expect(json.message).toContain("Zepto");

      const groqBody = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
      const systemMsg = groqBody.messages[0].content as string;
      expect(systemMsg).toContain('Telugu (తెలుగు, locale code: "te")');
      expect(systemMsg).toContain("NEVER translate product identifiers, SKUs, API fields, or retailer names");
      // Conversation history preserved across language switch
      expect(groqBody.messages).toHaveLength(4);
      expect(groqBody.messages[1].content).toBe("Hi, I need rice.");
    } finally {
      process.env.GROQ_API_KEY = originalKey;
    }
  });

  it("falls back to English when an unknown locale is provided", async () => {
    const ctx = await getLiveBotContext("What is my location?", undefined, "en");
    expect(ctx.deterministicReply).toContain("PaisaBot Sample Location Assistant");

    const res = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locale: "zz-unknown",
          messages: [{ role: "user", content: "Hello" }],
        }),
      }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.locale).toBe("en");
  });
});
