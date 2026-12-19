import CompareView from "./view";
import { demoRequest } from "@/lib/demo-data";
import type { CompareRequest, PaymentMethod } from "@/lib/types";

type SearchParams = Record<string, string | string[] | undefined>;
export default async function ComparePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const read = (key: string) => typeof params[key] === "string" ? params[key] as string : undefined;
  const payment = read("payment");
  const paymentMethod: PaymentMethod = payment === "card" || payment === "cash" ? payment : "upi";
  const selected = [...new Set(read("items")?.split(",").map(s => s.trim()).filter(Boolean) ?? [])];
  let items: CompareRequest["items"];
  if (selected.length > 0) {
    items = selected.map(id => {
      const q = Number(read(id));
      const demoItem = demoRequest.items.find(i => i.productId === id);
      const requiredQuantity = Number.isSafeInteger(q) && q > 0 ? q : (demoItem?.requiredQuantity ?? 1000);
      return { productId: id, requiredQuantity };
    });
  } else {
    items = demoRequest.items;
  }
  const request: CompareRequest = { items, paymentMethod };
  const budget = read("budget") === undefined ? 35000 : read("budget") === "" ? null : Math.round(Number(read("budget")) * 100);
  const eligible = read("eligible") !== "off";
  return <CompareView key={JSON.stringify([request, budget, eligible])} initialRequest={request} initialEligible={eligible} budgetPaise={budget !== null && Number.isSafeInteger(budget) && budget >= 0 ? budget : null} />;
}
