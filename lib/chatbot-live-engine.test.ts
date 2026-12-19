import { describe, expect, it } from "vitest";
import {
  searchCatalogForQuery,
  getNearestStores,
  computeLiveComparison,
  getLiveBotContext,
} from "./chatbot-live-engine";
import { demoCatalog } from "./demo-data";

describe("lib/chatbot-live-engine - Live data assistant for PaisaBot", () => {
  it("provides live pinned location information for Bengaluru Central", async () => {
    const context = await getLiveBotContext("where is my location");
    expect(context.location.name).toContain("Bengaluru Central");
    expect(context.location.lat).toBeCloseTo(12.9716, 4);
    expect(context.location.lng).toBeCloseTo(77.5946, 4);
    expect(context.location.mapUrl).toContain("12.9716,77.5946");
    expect(context.deterministicReply).toContain("Bengaluru Central");
    expect(context.deterministicReply).toContain("12.9716");
  });

  it("calculates nearest stores with real distances and delivery fees", () => {
    const stores = getNearestStores(demoCatalog, 5);
    expect(stores.length).toBe(5);
    expect(stores[0].distanceKm).toBeLessThanOrEqual(stores[1].distanceKm);
    expect(stores[0].distanceKm).toBeLessThan(1.5);
    expect(stores[0].deliverable).toBe(true);
  });

  it("checks prices and stock status for searched grocery products", () => {
    const matches = searchCatalogForQuery("price of rice and oil", demoCatalog);
    expect(matches.length).toBeGreaterThanOrEqual(2);

    const rice = matches.find((m) => m.product.id === "rice");
    expect(rice).toBeDefined();
    expect(rice?.offers.length).toBeGreaterThan(0);
    expect(rice?.cheapestOffer?.priceInr).toBeGreaterThan(0);
    expect(rice?.inStockStoresCount).toBeGreaterThan(0);
  });

  it("computes the best price and deterministic comparison for basket items", () => {
    const comp = computeLiveComparison(["rice", "oil"], demoCatalog);
    expect(comp).not.toBeNull();
    expect(comp?.winnerStore).toBeTruthy();
    expect(comp?.winnerTotalPaise).toBeGreaterThan(0);
    expect(comp?.runnerUpStore).toBeTruthy();
  });

  it("generates an enriched context prompt and helpful live reply", async () => {
    const context = await getLiveBotContext("give me best price for rice and check nearest stores", demoCatalog);
    expect(context.contextPrompt).toContain("SAMPLE CATALOGUE & BENGALURU CENTRAL");
    expect(context.contextPrompt).toContain("SAMPLE MAPPED STORES");
    expect(context.contextPrompt).toContain("MATCHED PRODUCTS");
    expect(context.deterministicReply).toContain("PaisaBot");
  });
});
