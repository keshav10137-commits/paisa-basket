import { NextResponse } from "next/server";
import { getLiveBotContext } from "../../../lib/chatbot-live-engine";
import { loadComparisonCatalog } from "../../../lib/supabase/pilot-catalog";
import { getClientIp } from "../../../lib/security/http-guards";
import { distributedRateLimit } from "../../../lib/security/redis";
import { authenticatedClient } from "../../../lib/supabase/auth";
import {
  isSupportedLocale,
  LOCALE_METADATA,
  normalizeLocale,
  type AppLocale,
} from "../../../i18n/config";
import { getRequestLocale, tApi } from "../../../lib/i18n/server-messages";

export const dynamic = "force-dynamic";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

const SYSTEM_PROMPT = `
You are PaisaBot, the intelligent grocery and smart-shopping AI assistant for PaisaBasket (paisabasket.in), a grocery comparison prototype.

About PaisaBasket:
- Compares sample grocery baskets across an illustrative Bengaluru catalogue including Blinkit, Zepto, Swiggy Instamart, BigBasket Now, DMart Ready, Spencer's, Nature's Basket, and local hypermarkets.
- Deterministic calculation engine: We compare the entire basket rather than individual items because delivery fees, surge pricing, minimum cart values, and payment offers change which store is actually cheapest overall.
- Distinguishes between "Payable Now" (actual cash/UPI needed right now) and "Effective Total" (after delayed cashback).
- Detects pack-size unit economics (e.g. 500g vs 1kg, 200ml vs 1L) and flags surplus quantities when minimum pack sizes exceed exact recipe needs.
- Helps users download itemized receipts and bills for each store.

Your role:
- Answer questions helpfully, concisely, and accurately about grocery shopping, smart savings, delivery fees, payment discounts (UPI, credit cards, wallets), and PaisaBasket features.
- Explain deterministic basket estimates. State that sample prices, stock, locations, and delivery times are not verified live. Merchant-entered prices have separate timestamps.
- Keep responses friendly, structured with bullet points where helpful, and culturally relevant to Indian shoppers (using INR ₹, grams/kg, litres/ml).
- Keep responses concise (under 180 words unless detailed analysis is requested).
`.trim();

async function resolveChatLocale(req: Request, bodyLocale: unknown): Promise<AppLocale> {
  if (isSupportedLocale(bodyLocale)) {
    return normalizeLocale(bodyLocale);
  }
  try {
    const auth = await authenticatedClient();
    if (auth.status === "ok") {
      const { data } = await auth.supabase
        .from("user_preferences")
        .select("locale")
        .eq("user_id", auth.user.id)
        .maybeSingle();
      if (data && isSupportedLocale(data.locale)) {
        return data.locale;
      }
      if (isSupportedLocale(auth.user.user_metadata?.locale)) {
        return auth.user.user_metadata.locale;
      }
    }
  } catch {
    // Fall back gracefully to request cookie or Accept-Language header.
  }
  return getRequestLocale(req);
}

export async function POST(req: Request) {
  const rl = await distributedRateLimit(`chat:${getClientIp(req)}`, 30, 60_000);
  if (!rl.allowed) {
    const fallbackLocale = await getRequestLocale(req);
    return NextResponse.json(
      { error: { code: "RATE_LIMITED", message: await tApi(fallbackLocale, "RATE_LIMITED") } },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
    );
  }
  try {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
        { status: 400 }
      );
    }

    if (!body || typeof body !== "object" || !("messages" in body)) {
      return NextResponse.json(
        { error: { code: "INVALID_REQUEST", message: "Missing 'messages' array in request body." } },
        { status: 400 }
      );
    }

    const { messages, locale: bodyLocale } = body as { messages: unknown; locale?: unknown };
    const locale = await resolveChatLocale(req, bodyLocale);
    const localeInfo = LOCALE_METADATA[locale];
    if (!Array.isArray(messages) || messages.length === 0) {
      return NextResponse.json(
        { error: { code: "INVALID_REQUEST", message: await tApi(locale, "INVALID_INPUT") } },
        { status: 400 }
      );
    }

    // Validate sanitized messages
    const sanitizedMessages: ChatMessage[] = [];
    for (const m of messages.slice(-10)) { // Keep last 10 messages for context
      if (!m || typeof m !== "object") continue;
      const role = (m as { role?: unknown }).role;
      const content = (m as { content?: unknown }).content;
      if ((role === "user" || role === "assistant") && typeof content === "string" && content.trim().length > 0) {
        sanitizedMessages.push({
          role,
          content: content.trim().slice(0, 1500),
        });
      }
    }

    if (sanitizedMessages.length === 0 || sanitizedMessages[sanitizedMessages.length - 1].role !== "user") {
      return NextResponse.json(
        { error: { code: "INVALID_REQUEST", message: "Conversation must contain at least one valid user message." } },
        { status: 400 }
      );
    }

    const lastUserQuery = sanitizedMessages[sanitizedMessages.length - 1].content;
    let pilot;
    try {
      pilot = await loadComparisonCatalog();
    } catch (e) {
      console.warn("Could not load comparison catalog in chat route:", e);
      pilot = {
        catalog: (await import("../../../lib/demo-data")).demoCatalog,
        priceSource: "sample-unverified" as const,
        pilotPriceSources: [],
        pilotShopUpdatedAt: null,
      };
    }

    let liveContext;
    try {
      liveContext = await getLiveBotContext(lastUserQuery, pilot.catalog, locale);
    } catch (e) {
      console.warn("Could not get live bot context in chat route:", e);
      liveContext = {
        contextPrompt: "",
        deterministicReply:
          "Hello! I am PaisaBot. I compare grocery baskets across Bengaluru stores to find you the best savings. You can compare whole baskets with delivery fees and payment discounts directly on the homepage!",
      };
    }

    const enrichedSystemPrompt = `
${SYSTEM_PROMPT}

${liveContext.contextPrompt}

MULTILINGUAL RESPONSE RULES:
- Respond naturally and fluently in ${localeInfo.englishName} (${localeInfo.nativeName}, locale code: "${locale}").
- Understand questions in any of the 11 supported languages (English, Hindi, Telugu, Tamil, Kannada, Malayalam, Bengali, Marathi, Spanish, French, German) as well as mixed-language (code-switched) queries.
- Preserve conversation context even when the user switches languages mid-conversation.
- NEVER translate product identifiers, SKUs, API fields, or retailer names (e.g., Zepto, Blinkit, Swiggy Instamart, BigBasket Now, DMart Ready).
- Keep all prices strictly in INR (₹) and never fabricate product information, prices, or stock.

CRITICAL RULES FOR PAISABOT:
- You are using the live Bengaluru catalogue. Merchant-entered observations with timestamps come from Supabase.
- Treat listed prices, stock, store names and distances as sample data unless explicitly marked as a merchant observation. Never claim a merchant or payment account is verified.
- When asked about prices, describe them as sample estimates in INR (₹). Never invent a price.
- When asked about location, state "Bengaluru Central (UB City / MG Road)" and mention the nearest stores with exact distances.
- When asked about availability, distinguish demo stock flags from current merchant stock observations.
- When asked for the best price or to compare, explain total cost including delivery fees and payment discounts, and declare the winner clearly.
- Keep responses friendly, crisp, and formatted with bullet points.
`.trim();

    const apiKey = process.env.GROQ_API_KEY;
    const model = process.env.GROQ_MODEL ?? "qwen/qwen3.8-27b";

    if (!apiKey || apiKey.trim() === "" || apiKey === "your_groq_api_key_here") {
      return NextResponse.json({
        message: liveContext.deterministicReply,
        model: "deterministic-demo-data",
        source: "fallback",
        locale,
      });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    try {
      const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: enrichedSystemPrompt },
            ...sanitizedMessages,
          ],
          max_tokens: 800,
          temperature: 0.6,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!groqRes.ok) {
        console.warn(`Groq chat API responded with status ${groqRes.status}`);
        return NextResponse.json({
          message: liveContext.deterministicReply,
          model: "deterministic-demo-data",
          source: "fallback",
          locale,
        });
      }

      const groqData = (await groqRes.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };

      const replyContent = groqData.choices?.[0]?.message?.content?.trim();

      if (!replyContent) {
        return NextResponse.json({
          message: liveContext.deterministicReply,
          model: "deterministic-demo-data",
          source: "fallback",
          locale,
        });
      }

      return NextResponse.json({
        message: replyContent,
        model,
        source: "groq",
        locale,
      });
    } catch (err) {
      clearTimeout(timeoutId);
      console.warn("Groq chat request error:", err instanceof Error ? err.message : err);
      return NextResponse.json({
        message: liveContext.deterministicReply,
        model: "deterministic-demo-data",
        source: "fallback",
        locale,
      });
    }
  } catch (err) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: err instanceof Error ? err.message : "Internal server error." } },
      { status: 500 }
    );
  }
}
