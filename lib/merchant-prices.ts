export function parsePricePaise(value: string): number | null {
  if (!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(value)) return null;
  const [rupees, fraction = ""] = value.split(".");
  const paise = Number(rupees) * 100 + Number(fraction.padEnd(2, "0"));
  return paise >= 1 && paise <= 100000000 ? paise : null;
}

export function parseMerchantUpdate(value: unknown): { pricePaise: number; inStock: boolean } {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Enter a price and stock status.");
  const input = value as Record<string, unknown>;
  if (!Number.isSafeInteger(input.pricePaise) || Number(input.pricePaise) < 1 || Number(input.pricePaise) > 100000000)
    throw new Error("Price must be between ₹0.01 and ₹10,00,000.00.");
  if (typeof input.inStock !== "boolean") throw new Error("Choose whether the pack is in stock.");
  return { pricePaise: Number(input.pricePaise), inStock: input.inStock };
}
