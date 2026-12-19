import { demoCatalog } from "./demo-data";
import { PILOT_SHOP_ID } from "./pilot-catalog";
import { formatMoney, formatQuantity } from "./receipt-utils";
import type { Catalog, CompareResponse, ComparisonPlan } from "./types";

export class ExplainValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExplainValidationError";
  }
}

/**
 * Validates a submitted comparison result against trusted server data and mathematical consistency.
 * Groq must never generate prices, offers, amounts, availability, or the winner.
 */
export function validateComparisonResult(input: unknown, catalog: Catalog = demoCatalog): CompareResponse {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new ExplainValidationError("Comparison result must be an object.");
  }

  const data = input as Partial<CompareResponse>;
  if (!data.cheapestPayableNow || typeof data.cheapestPayableNow !== "object") {
    throw new ExplainValidationError("Missing cheapestPayableNow plan.");
  }

  const winner = data.cheapestPayableNow as ComparisonPlan;
  if (!Array.isArray(winner.shopIds) || winner.shopIds.length === 0) {
    throw new ExplainValidationError("Winner plan must include at least one shop ID.");
  }

  const knownShopIds = new Set([...catalog.shops.map((s) => s.id), PILOT_SHOP_ID]);
  for (const shopId of winner.shopIds) {
    if (!knownShopIds.has(shopId)) {
      throw new ExplainValidationError(`Unknown shop ID referenced in plan: ${shopId}.`);
    }
  }

  // Validate non-negative safe integers
  const numFields: (keyof ComparisonPlan)[] = [
    "itemsPaise",
    "deliveryPaise",
    "instantDiscountPaise",
    "payableNowPaise",
    "futureCashbackPaise",
  ];
  for (const field of numFields) {
    const val = winner[field];
    if (typeof val !== "number" || !Number.isSafeInteger(val) || val < 0) {
      throw new ExplainValidationError(`Invalid numeric amount for ${field}: ${String(val)}.`);
    }
  }

  // Validate mathematical consistency
  const expectedPayable = winner.itemsPaise + winner.deliveryPaise - winner.instantDiscountPaise;
  if (winner.payableNowPaise !== expectedPayable) {
    throw new ExplainValidationError(
      `Payable now (${winner.payableNowPaise}) does not match items + delivery - discount (${expectedPayable}).`
    );
  }

  // Validate lines array
  if (!Array.isArray(winner.lines) || winner.lines.length === 0) {
    throw new ExplainValidationError("Winner plan must contain line items.");
  }

  return data as CompareResponse;
}

/**
 * Clamps any text output to at most two sentences.
 */
export function limitSentences(text: string, maxSentences: number = 2): string {
  const clean = text.replace(/\s+/g, " ").trim().replace(/^["']|["']$/g, "");
  // Match sentences ending in ., !, or ?
  const sentences = clean.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g);
  if (!sentences || sentences.length <= maxSentences) {
    return clean;
  }
  return sentences.slice(0, maxSentences).join("").trim();
}

/**
 * Deterministic fallback explanation if Groq is unavailable, fails, or times out.
 * Returns at most two short, objective sentences explaining the winner and relevant factors.
 */
export function generateFallbackExplanation(result: CompareResponse): string {
  const winner = result.cheapestPayableNow;
  const winnerName = winner.shopIds
    .map((id) => result.shops.find((s) => s.id === id)?.name ?? id)
    .join(" + ");

  const s1 =
    winner.shopIds.length === 1
      ? `${winnerName} wins your basket with the lowest payable total of ${formatMoney(winner.payableNowPaise)}.`
      : `Splitting items between ${winnerName} gives the cheapest payable total of ${formatMoney(winner.payableNowPaise)}.`;

  let s2 = "All required grocery quantities are fulfilled with delivery fees included.";
  if (winner.instantDiscountPaise > 0) {
    s2 = `An instant discount of ${formatMoney(winner.instantDiscountPaise)} reduced the payable total below competing options.`;
  } else if (winner.deliveryPaise === 0) {
    s2 = "Free delivery helped keep this total lower than stores charging delivery fees.";
  } else if (winner.futureCashbackPaise > 0) {
    s2 = `Note that ${formatMoney(winner.futureCashbackPaise)} cashback is separate and not deducted today.`;
  } else if (winner.lines.some((l) => l.surplusQuantity > 0)) {
    const surplusLine = winner.lines.find((l) => l.surplusQuantity > 0)!;
    const prod = result.products.find((p) => p.id === surplusLine.productId);
    s2 = `Whole packages leave ${formatQuantity(surplusLine.surplusQuantity, prod?.unit ?? "g")} surplus ${prod?.name?.toLowerCase() ?? ""}.`.trim();
  } else if (result.oneShopPlans.length > 1) {
    const runnerUp = result.oneShopPlans[1];
    const diff = runnerUp.payableNowPaise - winner.payableNowPaise;
    if (diff > 0) {
      const runnerUpName = runnerUp.shopIds.map((id) => result.shops.find((s) => s.id === id)?.name ?? id).join(" + ");
      s2 = `This beats the next best single-store option (${runnerUpName}) by ${formatMoney(diff)}.`;
    }
  }

  return limitSentences(`${s1} ${s2}`, 2);
}

/**
 * Builds factual prompt for Groq from deterministic calculation data only.
 */
function buildFactsSummary(result: CompareResponse): string {
  const winner = result.cheapestPayableNow;
  const winnerName = winner.shopIds
    .map((id) => result.shops.find((s) => s.id === id)?.name ?? id)
    .join(" + ");

  const linesSummary = winner.lines
    .map((l) => {
      const p = result.products.find((prod) => prod.id === l.productId);
      const name = p?.name ?? l.productId;
      const unit = p?.unit ?? "g";
      const surplus = l.surplusQuantity > 0 ? ` (+${formatQuantity(l.surplusQuantity, unit)} surplus)` : "";
      return `${name}${surplus}`;
    })
    .join(", ");

  let competingNote = "No single-store alternative covered all items.";
  if (result.oneShopPlans.length > 1) {
    const runnerUp = result.oneShopPlans.find((p) => p.id !== winner.id);
    if (runnerUp) {
      const runnerUpName = runnerUp.shopIds.map((id) => result.shops.find((s) => s.id === id)?.name ?? id).join(" + ");
      competingNote = `Next best store was ${runnerUpName} at ${formatMoney(runnerUp.payableNowPaise)}.`;
    }
  }

  const warningsNote = result.warnings.length > 0 ? result.warnings.join(" ") : "None";

  return `
Facts from deterministic engine:
- Calculated Winner: ${winnerName}
- Winner Payable Now: ${formatMoney(winner.payableNowPaise)}
- Item Subtotal: ${formatMoney(winner.itemsPaise)}
- Delivery Fee: ${formatMoney(winner.deliveryPaise)}
- Instant Discount Applied: ${formatMoney(winner.instantDiscountPaise)}
- Future Cashback (not deducted): ${formatMoney(winner.futureCashbackPaise)}
- Items Fulfilled: ${linesSummary}
- Competing Stores: ${competingNote}
- Engine Warnings: ${warningsNote}
`.trim();
}

/**
 * Calls Groq to generate a concise 1-2 sentence explanation based strictly on engine facts.
 * Falls back deterministically if Groq is unconfigured, times out, or fails.
 */
export async function generateGroqExplanation(
  result: CompareResponse,
  options?: {
    apiKey?: string;
    model?: string;
    timeoutMs?: number;
    fetchFn?: typeof fetch;
  }
): Promise<{ explanation: string; source: "groq" | "fallback"; model?: string }> {
  const apiKey = options?.apiKey ?? process.env.GROQ_API_KEY;
  const model = options?.model ?? process.env.GROQ_MODEL ?? "qwen/qwen3.8-27b";
  const timeoutMs = options?.timeoutMs ?? 5000;
  const customFetch = options?.fetchFn ?? fetch;

  if (!apiKey || apiKey.trim() === "" || apiKey === "your_groq_api_key_here") {
    return {
      explanation: generateFallbackExplanation(result),
      source: "fallback",
    };
  }

  const facts = buildFactsSummary(result);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await customFetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content:
              "You are a concise financial explainer for PaisaBasket grocery comparisons in India. Your task is to explain why the calculated winning store won, based strictly on the provided facts. Rules: 1. You must NOT calculate, invent, or alter any numbers, prices, or store names. 2. Write at most two short sentences (maximum 35 words total). 3. Explain the winning advantage (e.g. lower total, instant discount, or delivery fee savings) and mention any relevant warning (e.g. surplus quantity or cashback). 4. Do not include any greeting or conversational filler.",
          },
          {
            role: "user",
            content: facts,
          },
        ],
        max_tokens: 1024,
        temperature: 0.2,
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      console.warn(`Groq API responded with status ${response.status}`);
      return {
        explanation: generateFallbackExplanation(result),
        source: "fallback",
      };
    }

    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content?.trim();

    if (!content) {
      return {
        explanation: generateFallbackExplanation(result),
        source: "fallback",
      };
    }

    const finalExplanation = limitSentences(content, 2);
    return {
      explanation: finalExplanation,
      source: "groq",
      model,
    };
  } catch (err) {
    clearTimeout(timeoutId);
    console.warn("Groq request failed or timed out:", err instanceof Error ? err.message : err);
    return {
      explanation: generateFallbackExplanation(result),
      source: "fallback",
    };
  }
}
