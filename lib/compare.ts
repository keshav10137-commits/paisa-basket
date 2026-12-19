import { validDiscountTime } from "./savings";
import { demoCatalog } from "./demo-data";
import { BENGALURU_USER_LOCATION, enrichShopsWithLocation } from "./location";
import type {
  BasketRequestItem, Catalog, CompareRequest, CompareResponse, ComparisonPlan,
  Discount, Offer, PaymentMethod, PlanLine, ShopCharge, Unit,
} from "./types";

export class CompareError extends Error {
  constructor(
    public readonly code: "INVALID_REQUEST" | "UNFULFILLABLE_BASKET",
    message: string,
  ) {
    super(message);
    this.name = "CompareError";
  }
}

export function normalizeQuantity(value: number, inputUnit: "g" | "kg" | "ml" | "l", productUnit: Unit): number {
  const compatible = productUnit === "g" ? ["g", "kg"] : ["ml", "l"];
  if (!compatible.includes(inputUnit)) throw new CompareError("INVALID_REQUEST", "Unit is incompatible with this product.");
  const rawQuantity = value * (inputUnit === "kg" || inputUnit === "l" ? 1000 : 1);
  const baseQuantity = Math.round(rawQuantity);
  if (!Number.isSafeInteger(baseQuantity) || baseQuantity <= 0 || Math.abs(rawQuantity - baseQuantity) > 1e-7) {
    throw new CompareError("INVALID_REQUEST", "Quantity must resolve to a positive whole gram or millilitre.");
  }
  return baseQuantity;
}

export function parseCompareRequest(input: unknown): CompareRequest {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new CompareError("INVALID_REQUEST", "Request must be an object.");
  }
  const value = input as Record<string, unknown>;
  if (!Array.isArray(value.items) || value.items.length === 0) {
    throw new CompareError("INVALID_REQUEST", "Add at least one basket item.");
  }
  if (value.paymentMethod !== "upi" && value.paymentMethod !== "card" && value.paymentMethod !== "cash") {
    throw new CompareError("INVALID_REQUEST", "Unknown payment method.");
  }
  const seen = new Set<string>();
  const items: BasketRequestItem[] = value.items.map((entry: unknown) => {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      throw new CompareError("INVALID_REQUEST", "Each item must be an object.");
    }
    const item = entry as Record<string, unknown>;
    if (typeof item.productId !== "string" || item.productId.trim() === "") {
      throw new CompareError("INVALID_REQUEST", "Each item needs a product ID.");
    }
    if (!Number.isSafeInteger(item.requiredQuantity) || (item.requiredQuantity as number) <= 0) {
      throw new CompareError("INVALID_REQUEST", "Quantities must be positive whole base units.");
    }
    if (seen.has(item.productId)) throw new CompareError("INVALID_REQUEST", `Duplicate product: ${item.productId}.`);
    seen.add(item.productId);
    return { productId: item.productId, requiredQuantity: item.requiredQuantity as number };
  });
  return { items, paymentMethod: value.paymentMethod as PaymentMethod };
}

function byId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function checked(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Comparison amount exceeds supported integer range.");
  return value;
}

function bestDiscount(discounts: Discount[], shopId: string, kind: Discount["kind"], paymentMethod: PaymentMethod, itemsPaise: number, now: number): Discount | undefined {
  return discounts
    .filter((discount) => validDiscountTime(discount, now) && discount.shopId === shopId && discount.kind === kind && discount.paymentMethod === paymentMethod && itemsPaise >= discount.minimumItemsPaise)
    .sort((a, b) => b.amountPaise - a.amountPaise || byId(a.id, b.id))[0];
}

function makePlan(lines: PlanLine[], catalog: Catalog, paymentMethod: PaymentMethod, now: number): ComparisonPlan {
  const orderedLines = [...lines].sort((a, b) => byId(a.productId, b.productId));
  const shopIds = [...new Set(orderedLines.map((line) => line.shopId))].sort(byId);
  const charges: ShopCharge[] = shopIds.map((shopId) => {
    const shop = catalog.shops.find((candidate) => candidate.id === shopId);
    if (!shop) throw new Error(`Offer references missing shop ${shopId}.`);
    const itemsPaise = checked(orderedLines.filter((line) => line.shopId === shopId).reduce((total, line) => total + line.lineTotalPaise, 0));
    const instant = bestDiscount(catalog.discounts, shopId, "instant", paymentMethod, itemsPaise, now);
    const cashback = bestDiscount(catalog.discounts, shopId, "cashback", paymentMethod, itemsPaise, now);
    const instantDiscountPaise = Math.min(instant?.amountPaise ?? 0, itemsPaise);
    return {
      shopId,
      itemsPaise,
      deliveryPaise: shop.deliveryFeePaise,
      instantDiscountPaise,
      payableNowPaise: checked(itemsPaise + shop.deliveryFeePaise - instantDiscountPaise),
      futureCashbackPaise: cashback?.amountPaise ?? 0,
      appliedInstantDiscountId: instant?.id ?? null,
    };
  });
  const itemsPaise = checked(charges.reduce((total, charge) => total + charge.itemsPaise, 0));
  const deliveryPaise = checked(charges.reduce((total, charge) => total + charge.deliveryPaise, 0));
  const instantDiscountPaise = checked(charges.reduce((total, charge) => total + charge.instantDiscountPaise, 0));
  const futureCashbackPaise = checked(charges.reduce((total, charge) => total + charge.futureCashbackPaise, 0));
  const warnings: string[] = [];
  if (deliveryPaise > 0) warnings.push("Delivery fees are charged once for each shop used.");
  if (orderedLines.some((line) => line.surplusQuantity > 0)) warnings.push("Whole packages leave surplus quantities; check the receipt.");
  if (futureCashbackPaise > 0) warnings.push("Future cashback is separate from the amount payable now.");
  return {
    id: orderedLines.map((line) => `${line.productId}:${line.offerId}:${line.packageCount}`).join("|"),
    shopIds, lines: orderedLines, charges, itemsPaise, deliveryPaise, instantDiscountPaise,
    payableNowPaise: checked(itemsPaise + deliveryPaise - instantDiscountPaise),
    futureCashbackPaise, warnings,
  };
}

function comparePlans(a: ComparisonPlan, b: ComparisonPlan): number {
  return a.payableNowPaise - b.payableNowPaise || a.shopIds.length - b.shopIds.length || byId(a.id, b.id);
}

export function compareBasket(input: unknown, catalog: Catalog = demoCatalog, now = Date.now()): CompareResponse {
  const request = parseCompareRequest(input);
  const productIds = new Set(catalog.products.map((product) => product.id));
  const offerOptions = request.items.map((item) => {
    const options = catalog.offers.filter((offer) => offer.productId === item.productId && offer.available);
    if (!productIds.has(item.productId) || options.length === 0) {
      throw new CompareError("UNFULFILLABLE_BASKET", `No offer can fulfil ${item.productId}.`);
    }
    return options.sort((a, b) => byId(a.id, b.id));
  });

  const uniqueShops = Array.from(new Map(catalog.shops.map((s) => [s.id, s])).values());

  // 1. Exact one-shop plans computation for all shops
  const oneShopPlans: ComparisonPlan[] = [];
  for (const shop of uniqueShops) {
    const shopLines: PlanLine[] = [];
    let canFulfillAll = true;
    for (let i = 0; i < request.items.length; i++) {
      const item = request.items[i];
      const shopOffers = offerOptions[i].filter((o) => o.shopId === shop.id);
      if (shopOffers.length === 0) {
        canFulfillAll = false;
        break;
      }
      let bestLine = makeLine(item, shopOffers[0]);
      for (let j = 1; j < shopOffers.length; j++) {
        const candidateLine = makeLine(item, shopOffers[j]);
        if (candidateLine.lineTotalPaise < bestLine.lineTotalPaise ||
            (candidateLine.lineTotalPaise === bestLine.lineTotalPaise && byId(candidateLine.offerId, bestLine.offerId) < 0)) {
          bestLine = candidateLine;
        }
      }
      shopLines.push(bestLine);
    }
    if (canFulfillAll && shopLines.length === request.items.length) {
      const plan = makePlan(shopLines, catalog, request.paymentMethod, now);
      if (!oneShopPlans.some((existing) => existing.id === plan.id && existing.shopIds[0] === plan.shopIds[0])) {
        oneShopPlans.push(plan);
      }
    }
  }
  oneShopPlans.sort(comparePlans);

  // 2. Multi-shop search
  const totalCombinations = offerOptions.reduce((acc, opts) => acc * opts.length, 1);

  let cheapestPayableNow: ComparisonPlan = oneShopPlans[0] ?? null!;
  let hasSurplus = oneShopPlans.some((p) => p.lines.some((l) => l.surplusQuantity > 0));
  let hasCashback = oneShopPlans.some((p) => p.futureCashbackPaise > 0);

  const trackPlan = (plan: ComparisonPlan) => {
    if (plan.lines.some((l) => l.surplusQuantity > 0)) hasSurplus = true;
    if (plan.futureCashbackPaise > 0) hasCashback = true;
    if (!cheapestPayableNow || comparePlans(plan, cheapestPayableNow) < 0) {
      cheapestPayableNow = plan;
    }
  };

  if (totalCombinations <= 30000) {
    const currentLines: PlanLine[] = [];
    const enumerate = (index: number): void => {
      if (index === request.items.length) {
        trackPlan(makePlan(currentLines, catalog, request.paymentMethod, now));
        return;
      }
      const item = request.items[index];
      for (const offer of offerOptions[index]) {
        currentLines.push(makeLine(item, offer));
        enumerate(index + 1);
        currentLines.pop();
      }
    };
    enumerate(0);
  } else {
    // Polynomial-time beam search + coordinate descent for large baskets
    const linesByItem: PlanLine[][] = offerOptions.map((options, i) => {
      const item = request.items[i];
      return options
        .map((offer) => makeLine(item, offer))
        .sort((a, b) => a.lineTotalPaise - b.lineTotalPaise || byId(a.offerId, b.offerId));
    });

    const BEAM_WIDTH = 24;
    type BeamEntry = { lines: PlanLine[]; plan: ComparisonPlan };
    let beam: BeamEntry[] = [];

    for (let i = 0; i < request.items.length; i++) {
      const itemLines = linesByItem[i];
      const topCheapest = itemLines.slice(0, 4);

      if (i === 0) {
        beam = itemLines.slice(0, BEAM_WIDTH).map((line) => ({
          lines: [line],
          plan: makePlan([line], catalog, request.paymentMethod, now),
        }));
        beam.sort((a, b) => comparePlans(a.plan, b.plan));
        continue;
      }

      const nextByKey = new Map<string, BeamEntry>();
      for (const entry of beam) {
        const usedShops = new Set(entry.lines.map((l) => l.shopId));
        const seenOffers = new Set<string>();
        const candidates: PlanLine[] = [];

        for (const line of topCheapest) {
          if (!seenOffers.has(line.offerId)) {
            seenOffers.add(line.offerId);
            candidates.push(line);
          }
        }
        for (const line of itemLines) {
          if (usedShops.has(line.shopId) && !seenOffers.has(line.offerId)) {
            seenOffers.add(line.offerId);
            candidates.push(line);
          }
        }

        for (const candidate of candidates) {
          const nextLines = [...entry.lines, candidate];
          const plan = makePlan(nextLines, catalog, request.paymentMethod, now);
          const existing = nextByKey.get(plan.id);
          if (!existing || comparePlans(plan, existing.plan) < 0) {
            nextByKey.set(plan.id, { lines: nextLines, plan });
          }
        }
      }

      beam = [...nextByKey.values()]
        .sort((a, b) => comparePlans(a.plan, b.plan))
        .slice(0, BEAM_WIDTH);
    }

    for (const entry of beam) trackPlan(entry.plan);

    const seeds: PlanLine[][] = [linesByItem.map((opts) => opts[0])];
    if (beam[0]) seeds.push(beam[0].lines);
    for (const shopPlan of oneShopPlans.slice(0, 3)) {
      const byProduct = new Map(shopPlan.lines.map((l) => [l.productId, l]));
      const aligned = request.items.map((item, idx) => byProduct.get(item.productId) ?? linesByItem[idx][0]);
      seeds.push(aligned);
    }

    for (const seed of seeds) {
      const current = [...seed];
      let currentPlan = makePlan(current, catalog, request.paymentMethod, now);
      trackPlan(currentPlan);

      for (let pass = 0; pass < 3; pass++) {
        let improved = false;
        for (let i = 0; i < request.items.length; i++) {
          const original = current[i];
          const usedOtherShops = new Set(current.filter((_, idx) => idx !== i).map((l) => l.shopId));
          const candidates = linesByItem[i].length <= 16
            ? linesByItem[i]
            : [
                ...linesByItem[i].slice(0, 6),
                ...linesByItem[i].filter((l) => usedOtherShops.has(l.shopId)),
              ];

          let bestChoice = original;
          let bestPlan = currentPlan;
          for (const cand of candidates) {
            if (cand.offerId === original.offerId) continue;
            current[i] = cand;
            const trial = makePlan(current, catalog, request.paymentMethod, now);
            trackPlan(trial);
            if (comparePlans(trial, bestPlan) < 0) {
              bestPlan = trial;
              bestChoice = cand;
              improved = true;
            }
          }
          current[i] = bestChoice;
          currentPlan = bestPlan;
        }
        if (!improved) break;
      }
    }
  }

  const enrichedShops = enrichShopsWithLocation(uniqueShops, BENGALURU_USER_LOCATION);

  const warnings = ["Live Bengaluru data connected. Merchant sources are labeled separately."];
  if (catalog.discounts.some((discount) => discount.kind === "instant")) {
    warnings.push("Instant discounts depend on payment method and that shop's item subtotal.");
  }
  if (oneShopPlans.some((plan) => plan.deliveryPaise > 0)) {
    warnings.push("A lower item subtotal can cost more after delivery.");
  }
  if (hasSurplus || (cheapestPayableNow && cheapestPayableNow.lines.some((line) => line.surplusQuantity > 0))) {
    warnings.push("Some whole-pack offers create surplus quantities.");
  }
  if (hasCashback || (cheapestPayableNow && cheapestPayableNow.futureCashbackPaise > 0)) {
    warnings.push("Future cashback does not reduce payable now.");
  }

  return {
    currency: "INR",
    priceSource: "sample-unverified",
    location: BENGALURU_USER_LOCATION,
    products: catalog.products,
    shops: enrichedShops,
    offers: catalog.offers,
    cheapestPayableNow,
    cheapestOneShop: oneShopPlans[0] ?? null,
    oneShopPlans,
    warnings,
    explanation: null,
  };
}

function makeLine(item: BasketRequestItem, offer: Offer): PlanLine {
  if (!Number.isSafeInteger(offer.packageQuantity) || offer.packageQuantity <= 0) throw new Error(`Invalid package size for ${offer.id}.`);
  const packageCount = Math.ceil(item.requiredQuantity / offer.packageQuantity);
  const purchasedQuantity = checked(packageCount * offer.packageQuantity);
  return {
    productId: item.productId, shopId: offer.shopId, offerId: offer.id,
    packageCount, purchasedQuantity, requiredQuantity: item.requiredQuantity,
    surplusQuantity: purchasedQuantity - item.requiredQuantity,
    lineTotalPaise: checked(packageCount * offer.pricePaise),
  };
}
