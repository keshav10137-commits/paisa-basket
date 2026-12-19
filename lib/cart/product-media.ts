export interface ProductVisual {
  emoji: string;
  bg: string;
  fg: string;
  badge: string;
}

const CATEGORY_VISUALS: Array<{ match: RegExp; visual: ProductVisual }> = [
  { match: /rice|grain|atta|flour|dal|pulse/i, visual: { emoji: "🌾", bg: "#fef3c7", fg: "#92400e", badge: "Staples" } },
  { match: /oil|ghee/i, visual: { emoji: "🫒", bg: "#ecfccb", fg: "#3f6212", badge: "Cooking" } },
  { match: /dairy|milk|bread|butter|paneer|curd|egg/i, visual: { emoji: "🥛", bg: "#e0f2fe", fg: "#075985", badge: "Dairy" } },
  { match: /tea|coffee|drink|beverage|juice|snack|noodle|cookie|biscuit/i, visual: { emoji: "🍵", bg: "#fce7f3", fg: "#9d174d", badge: "Snacks" } },
  { match: /clean|detergent|soap|wash|toilet|household|care/i, visual: { emoji: "🧴", bg: "#ede9fe", fg: "#5b21b6", badge: "Home Care" } },
  { match: /fruit|veg|fresh|onion|potato|tomato/i, visual: { emoji: "🥬", bg: "#dcfce7", fg: "#166534", badge: "Fresh" } },
  { match: /spice|masala|salt|sugar/i, visual: { emoji: "🧂", bg: "#ffedd5", fg: "#9a3412", badge: "Pantry" } },
];

export function getProductVisual(productName: string, category?: string): ProductVisual {
  const haystack = `${category ?? ""} ${productName}`;
  for (const entry of CATEGORY_VISUALS) {
    if (entry.match.test(haystack)) return entry.visual;
  }
  return { emoji: "🛒", bg: "#d1fae5", fg: "#065f46", badge: "Grocery" };
}

export function getProductImageDataUri(productName: string, category?: string): string {
  const v = getProductVisual(productName, category);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="20" fill="${v.bg}"/><text x="48" y="58" text-anchor="middle" font-size="42">${v.emoji}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
