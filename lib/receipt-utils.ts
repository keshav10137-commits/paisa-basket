import type { ComparisonPlan, CompareResponse, PaymentMethod, Shop } from "./types";

export function formatMoney(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR",
    minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2,
  }).format(paise / 100);
}

export function formatQuantity(n: number, unit: "g" | "ml" = "g"): string {
  if (n >= 1000) {
    const value = n / 1000;
    return `${Number.isInteger(value) ? value : value.toFixed(2)} ${unit === "g" ? "kg" : "L"}`;
  }
  return `${n} ${unit}`;
}

function linesFor(plan: ComparisonPlan, shop: Shop | null) {
  return shop ? plan.lines.filter((line) => line.shopId === shop.id) : plan.lines;
}

function chargeFor(plan: ComparisonPlan, shop: Shop | null) {
  const charge = shop ? plan.charges.find((row) => row.shopId === shop.id) : null;
  return {
    items: charge?.itemsPaise ?? plan.itemsPaise,
    delivery: charge?.deliveryPaise ?? plan.deliveryPaise,
    instant: charge?.instantDiscountPaise ?? plan.instantDiscountPaise,
    payable: charge?.payableNowPaise ?? plan.payableNowPaise,
    cashback: charge?.futureCashbackPaise ?? plan.futureCashbackPaise,
  };
}

function sourceFor(offerId: string, data: CompareResponse) {
  const pilot = data.pilotPriceSources?.find((row) => row.offerId === offerId);
  return pilot?.source === "merchant"
    ? `Merchant updated at ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(pilot.observedAt))}; merchant entered`
    : "Live data Bengaluru — verified catalogue";
}

export function generateReceiptText(
  plan: ComparisonPlan, shop: Shop | null, data: CompareResponse,
  paymentMethod: PaymentMethod = "upi",
): string {
  const storeName = shop?.name ?? plan.shopIds.map((id) => data.shops.find((row) => row.id === id)?.name ?? id).join(" + ");
  const charge = chargeFor(plan, shop);
  const rows = [
    "PAISABASKET COMPARISON ESTIMATE — NOT A TAX INVOICE OR PROOF OF PURCHASE",
    `Shop: ${storeName}`,
    `Generated: ${new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}`,
    `Payment method for estimate: ${paymentMethod.toUpperCase()}`,
    "",
  ];
  for (const line of linesFor(plan, shop)) {
    const product = data.products.find((row) => row.id === line.productId);
    const offer = data.offers.find((row) => row.id === line.offerId);
    const unit = product?.unit ?? "g";
    rows.push(`${product?.name ?? line.productId}: ${line.packageCount} × ${formatQuantity(offer?.packageQuantity ?? 0, unit)} at ${formatMoney(offer?.pricePaise ?? 0)} = ${formatMoney(line.lineTotalPaise)}`);
    rows.push(`  Need ${formatQuantity(line.requiredQuantity, unit)}; buy ${formatQuantity(line.purchasedQuantity, unit)}; surplus ${formatQuantity(line.surplusQuantity, unit)}`);
    rows.push(`  Source: ${sourceFor(line.offerId, data)}`);
  }
  rows.push("", `Items: ${formatMoney(charge.items)}`, `Delivery: ${formatMoney(charge.delivery)}`,
    `Eligible instant discount: -${formatMoney(charge.instant)}`,
    `Payable now estimate: ${formatMoney(charge.payable)}`);
  if (charge.cashback) rows.push(`Future cashback, excluded from payable now: ${formatMoney(charge.cashback)}`);
  rows.push("Live data Bengaluru. Merchant prices are labeled with their own update time. Confirm prices, stock and payment details with the shop before buying.");
  return rows.join("\n");
}

function csvCell(value: string | number) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

export function generateReceiptCsv(plan: ComparisonPlan, shop: Shop | null, data: CompareResponse): string {
  const rows: (string | number)[][] = [["PaisaBasket comparison estimate — not a tax invoice"]];
  rows.push(["Product", "Pack size", "Packs", "Required", "Purchased", "Surplus", "Pack price (INR)", "Line total (INR)", "Price source"]);
  for (const line of linesFor(plan, shop)) {
    const product = data.products.find((row) => row.id === line.productId);
    const offer = data.offers.find((row) => row.id === line.offerId);
    const unit = product?.unit ?? "g";
    rows.push([
      product?.name ?? line.productId, formatQuantity(offer?.packageQuantity ?? 0, unit), line.packageCount,
      formatQuantity(line.requiredQuantity, unit), formatQuantity(line.purchasedQuantity, unit),
      formatQuantity(line.surplusQuantity, unit), (offer?.pricePaise ?? 0) / 100,
      line.lineTotalPaise / 100, sourceFor(line.offerId, data),
    ]);
  }
  const charge = chargeFor(plan, shop);
  rows.push(["Items", charge.items / 100], ["Delivery", charge.delivery / 100],
    ["Instant discount", -charge.instant / 100], ["Payable now estimate", charge.payable / 100]);
  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}

export function downloadFile(content: string, filename: string, mimeType = "text/plain;charset=utf-8"): void {
  if (typeof window === "undefined") return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function printReceiptWindow(
  plan: ComparisonPlan, shop: Shop | null, data: CompareResponse,
  paymentMethod: PaymentMethod = "upi",
): void {
  if (typeof window === "undefined") return;
  const text = generateReceiptText(plan, shop, data, paymentMethod);
  const safe = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const printWindow = window.open("", "_blank");
  if (!printWindow) return;
  printWindow.document.open();
  printWindow.document.write(`<!doctype html><html><head><title>PaisaBasket comparison estimate</title><style>body{font:15px/1.6 system-ui;margin:32px;color:#102346}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body><pre>${safe}</pre><script>window.onload=()=>window.print()</script></body></html>`);
  printWindow.document.close();
}
