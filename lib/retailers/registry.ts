import type { RetailerAdapter, RetailerId } from "./types";
import { ZeptoMcpAdapter } from "./zepto/adapter";

const adapters = new Map<RetailerId, RetailerAdapter>();

export function registerRetailerAdapter(adapter: RetailerAdapter) {
  adapters.set(adapter.retailerId, adapter);
}

export function getRetailerAdapter(retailerId: RetailerId): RetailerAdapter {
  const adapter = adapters.get(retailerId);
  if (!adapter) {
    throw new Error(`Retailer adapter "${retailerId}" is not registered.`);
  }
  return adapter;
}

export function listRetailerAdapters(): Array<{ retailerId: RetailerId; displayName: string }> {
  return Array.from(adapters.values()).map((a) => ({
    retailerId: a.retailerId,
    displayName: a.displayName,
  }));
}

// Register official Zepto MCP adapter.
// Future retailers (e.g., Swiggy Instamart) register here without altering compareBasket().
registerRetailerAdapter(new ZeptoMcpAdapter());
