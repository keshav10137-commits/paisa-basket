import { cookies } from "next/headers";
import type { SaveBasketInput, SavedBasket } from "./saved-baskets";

export const DEMO_SESSION_COOKIE = "paisabasket_demo_session";
export const DEMO_BASKETS_COOKIE = "paisabasket_demo_baskets";
export const DEMO_ACCOUNT_EMAIL = "demo@paisabasket.in";

const DEFAULT_DEMO_BASKETS: SavedBasket[] = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    name: "Bengaluru Essentials (Demo)",
    items: [
      { productId: "rice", requiredQuantity: 2000 },
      { productId: "oil", requiredQuantity: 1000 },
      { productId: "milk", requiredQuantity: 1000 },
    ],
    paymentMethod: "upi",
    upiOfferEligible: true,
    budgetPaise: 35000,
    createdAt: "2026-12-15T08:00:00.000Z",
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    name: "Weekly Family Ration (Demo)",
    items: [
      { productId: "aashirvaad-superior-mp-chakki-atta-5kg", requiredQuantity: 5000 },
      { productId: "rice", requiredQuantity: 2000 },
      { productId: "tata-sampann-unpolished-toor-dal-1kg", requiredQuantity: 1000 },
      { productId: "oil", requiredQuantity: 1000 },
      { productId: "tata-salt-vacuum-evaporated-iodized-1kg", requiredQuantity: 1000 },
      { productId: "tata-tea-premium-desh-ki-chai-500g", requiredQuantity: 500 },
    ],
    paymentMethod: "upi",
    upiOfferEligible: true,
    budgetPaise: 130000,
    createdAt: "2026-12-14T10:30:00.000Z",
  },
];

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 60 * 60 * 24,
};

export async function hasDemoSession(): Promise<boolean> {
  try {
    const cookieStore = await cookies();
    return cookieStore.get(DEMO_SESSION_COOKIE)?.value === "1";
  } catch {
    return false;
  }
}

export async function enableDemoSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(DEMO_SESSION_COOKIE, "1", COOKIE_OPTIONS);
}

export async function clearDemoSession(): Promise<void> {
  try {
    const cookieStore = await cookies();
    cookieStore.delete(DEMO_SESSION_COOKIE);
    cookieStore.delete(DEMO_BASKETS_COOKIE);
  } catch {
    // No request cookie store available (e.g. unit tests)
  }
}

export async function readDemoBaskets(): Promise<SavedBasket[]> {
  try {
    const cookieStore = await cookies();
    const raw = cookieStore.get(DEMO_BASKETS_COOKIE)?.value;
    if (!raw) return DEFAULT_DEMO_BASKETS;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_DEMO_BASKETS;
    return parsed as SavedBasket[];
  } catch {
    return DEFAULT_DEMO_BASKETS;
  }
}

export async function appendDemoBasket(input: SaveBasketInput): Promise<SavedBasket> {
  const existing = await readDemoBaskets();
  const created: SavedBasket = {
    ...input,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  const updated = [created, ...existing].slice(0, 10);
  const cookieStore = await cookies();
  cookieStore.set(DEMO_BASKETS_COOKIE, JSON.stringify(updated), COOKIE_OPTIONS);
  return created;
}
