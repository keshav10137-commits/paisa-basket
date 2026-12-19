import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPostHogConfig, isSensitiveRoute } from "./config";
import { CONSENT_STORAGE_KEY, readAnalyticsConsent, writeAnalyticsConsent } from "./consent";
import {
  bandCartValue,
  bandDiscountAmount,
  GROCERY_EVENTS,
  sanitizeAnalyticsProperties,
  TRAVEL_EVENTS,
} from "./events";
import {
  __resetAnalyticsForTests,
  applyConsentChange,
  identifyUser,
  initPostHog,
  isAnalyticsInitialized,
  resetIdentity,
  syncSessionRecordingForPath,
  trackGroceryEvent,
  trackPageView,
  trackTravelEvent,
} from "./client";
import { captureServerEvent, requestHasAnalyticsConsent } from "./server";

function installFakeBrowser(pathname = "/") {
  const store = new Map<string, string>();
  const listeners = new Map<string, Set<EventListener>>();

  const fakeLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };

  const fakeWindow = {
    innerWidth: 1280,
    location: { origin: "https://paisabasket.vercel.app", pathname },
    localStorage: fakeLocalStorage,
    addEventListener: (type: string, cb: EventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(cb);
    },
    removeEventListener: (type: string, cb: EventListener) => {
      listeners.get(type)?.delete(cb);
    },
    dispatchEvent: (event: Event) => {
      listeners.get(event.type)?.forEach((cb) => cb(event));
      return true;
    },
  };

  vi.stubGlobal("window", fakeWindow);
  return { fakeLocalStorage, fakeWindow };
}

function makeMockPostHog() {
  return {
    init: vi.fn(),
    opt_in_capturing: vi.fn(),
    opt_out_capturing: vi.fn(),
    capture: vi.fn(),
    identify: vi.fn(),
    reset: vi.fn(),
    startSessionRecording: vi.fn(),
    stopSessionRecording: vi.fn(),
    get_distinct_id: vi.fn(() => "anon-1"),
  };
}

const prodConfig = getPostHogConfig({
  key: "phc_test_public_project_key",
  host: "https://eu.i.posthog.com/",
  nodeEnv: "production",
  enableReplay: "true",
});

beforeEach(() => {
  installFakeBrowser();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PostHog config & privacy sanitization", () => {
  it("supports production vs development gating and rejects personal phx_ keys", () => {
    const devDisabled = getPostHogConfig({
      key: "phc_valid",
      host: "https://us.i.posthog.com",
      nodeEnv: "development",
      enableDev: "false",
    });
    expect(devDisabled.configured).toBe(true);
    expect(devDisabled.enabledInCurrentEnv).toBe(false);

    const devEnabled = getPostHogConfig({
      key: "phc_valid",
      host: "https://us.i.posthog.com",
      nodeEnv: "development",
      enableDev: "true",
    });
    expect(devEnabled.enabledInCurrentEnv).toBe(true);

    const personalKey = getPostHogConfig({
      key: "phx_should_never_be_in_browser",
      nodeEnv: "production",
    });
    expect(personalKey.configured).toBe(false);
    expect(personalKey.key).toBeNull();

    expect(prodConfig.host).toBe("https://eu.i.posthog.com");
    expect(prodConfig.uiHost).toBe("https://eu.posthog.com");
  });

  it("identifies sensitive routes accurately for Session Replay exclusion", () => {
    expect(isSensitiveRoute("/login")).toBe(true);
    expect(isSensitiveRoute("/login/reset-password")).toBe(true);
    expect(isSensitiveRoute("/checkout")).toBe(true);
    expect(isSensitiveRoute("/orders/123")).toBe(true);
    expect(isSensitiveRoute("/merchant/payments")).toBe(true);
    expect(isSensitiveRoute("/zepto")).toBe(true);
    expect(isSensitiveRoute("/")).toBe(false);
    expect(isSensitiveRoute("/compare")).toBe(false);
  });

  it("strips PII, secrets, addresses, tokens, and payment references from event properties", () => {
    const cleaned = sanitizeAnalyticsProperties({
      retailer_id: "shop-b",
      product_count: 3,
      cart_value_band: bandCartValue(33200),
      discount_amount_band: bandDiscountAmount(2500),
      email: "user@example.com",
      customer_name: "Keshav",
      password: "secret-password",
      otp: "123456",
      access_token: "eyJhbGciOiJIUzI1NiJ9",
      delivery_address: "42 MG Road",
      pincode: "560001",
      payment_reference: "UPI123456789",
      leaked_email_in_custom: "hello@domain.com",
      leaked_key: "re_12345678",
      leaked_phone: "+91 9876543210",
    });

    expect(cleaned).toEqual({
      retailer_id: "shop-b",
      product_count: 3,
      cart_value_band: "200-499",
      discount_amount_band: "25-49",
    });
  });
});

describe("PostHog client lifecycle, identity, consent, and deduplication", () => {
  it("does not initialize before consent is granted, and initializes only once after consent", () => {
    const mock = makeMockPostHog();
    __resetAnalyticsForTests(mock);

    expect(readAnalyticsConsent()).toBe("unknown");
    expect(initPostHog(prodConfig)).toBe(false);
    expect(mock.init).not.toHaveBeenCalled();

    writeAnalyticsConsent("granted");
    expect(initPostHog(prodConfig)).toBe(true);
    expect(initPostHog(prodConfig)).toBe(true);
    expect(isAnalyticsInitialized()).toBe(true);
    expect(mock.init).toHaveBeenCalledTimes(1);
    expect(mock.init).toHaveBeenCalledWith(
      "phc_test_public_project_key",
      expect.objectContaining({
        api_host: "https://eu.i.posthog.com",
        capture_pageview: false,
        autocapture: false,
        opt_out_capturing_by_default: true,
        disable_session_recording: true,
        session_recording: expect.objectContaining({ maskAllInputs: true }),
      }),
    );
  });

  it("tracks deduplicated route pageviews and toggles Session Replay off on sensitive routes", () => {
    const mock = makeMockPostHog();
    __resetAnalyticsForTests(mock);
    writeAnalyticsConsent("granted");
    initPostHog(prodConfig);

    expect(trackPageView("/compare", "items=rice&email=secret@example.com")).toBe(true);
    expect(trackPageView("/compare", "items=rice&email=secret@example.com")).toBe(false);
    expect(mock.capture).toHaveBeenCalledTimes(1);
    expect(mock.capture).toHaveBeenCalledWith(
      "$pageview",
      expect.objectContaining({
        $current_url: "https://paisabasket.vercel.app/compare",
        $pathname: "/compare",
        sensitive_route: false,
      }),
    );

    syncSessionRecordingForPath("/compare", prodConfig);
    expect(mock.startSessionRecording).toHaveBeenCalledTimes(1);

    syncSessionRecordingForPath("/checkout", prodConfig);
    expect(mock.stopSessionRecording).toHaveBeenCalledTimes(1);
  });

  it("identifies authenticated users by internal ID only, prevents duplicates, and resets on logout", () => {
    const mock = makeMockPostHog();
    __resetAnalyticsForTests(mock);
    writeAnalyticsConsent("granted");
    initPostHog(prodConfig);

    expect(identifyUser("user@example.com")).toBe(false);
    expect(mock.identify).not.toHaveBeenCalled();

    expect(identifyUser("11111111-1111-4111-8111-111111111111")).toBe(true);
    expect(identifyUser("11111111-1111-4111-8111-111111111111")).toBe(false);
    expect(mock.identify).toHaveBeenCalledTimes(1);
    expect(mock.identify).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", {
      auth_provider: "supabase",
    });

    expect(resetIdentity()).toBe(true);
    expect(mock.reset).toHaveBeenCalledTimes(1);
    expect(mock.stopSessionRecording).toHaveBeenCalledTimes(1);
  });

  it("opts out and resets on consent withdrawal and deduplicates business & travel events", () => {
    const mock = makeMockPostHog();
    __resetAnalyticsForTests(mock);
    writeAnalyticsConsent("granted");
    initPostHog(prodConfig);

    expect(
      trackGroceryEvent(
        GROCERY_EVENTS.ADD_TO_CART,
        {
          retailer_id: "shop-b",
          product_count: 2,
          cart_value_band: "200-499",
          page_name: "/cart",
        },
        { dedupeKey: "cart-op-1" },
      ),
    ).toBe(true);
    expect(
      trackGroceryEvent(
        GROCERY_EVENTS.ADD_TO_CART,
        {
          retailer_id: "shop-b",
          product_count: 2,
          cart_value_band: "200-499",
          page_name: "/cart",
        },
        { dedupeKey: "cart-op-1" },
      ),
    ).toBe(false);

    expect(
      trackTravelEvent(TRAVEL_EVENTS.FLIGHT_SEARCH, {
        trip_type: "one_way",
        passenger_count: 1,
        origin_code: "BLR",
        destination_code: "DEL",
      }),
    ).toBe(true);
    expect(mock.capture).toHaveBeenCalledTimes(2);

    window.localStorage.setItem(CONSENT_STORAGE_KEY, "denied");
    applyConsentChange(false, prodConfig);
    expect(mock.opt_out_capturing).toHaveBeenCalledTimes(1);
    expect(mock.reset).toHaveBeenCalledTimes(1);
    expect(
      trackGroceryEvent(GROCERY_EVENTS.COMPARISON_VIEWED, {
        product_count: 3,
        cart_value_band: "200-499",
        discount_amount_band: "25-49",
      }),
    ).toBe(false);
  });
});

describe("PostHog server-confirmed capture", () => {
  it("sends idempotent $insert_id events only when consent and env are enabled", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 1 }), { status: 200 }));

    expect(requestHasAnalyticsConsent(new Request("http://localhost/api/checkout"))).toBe(false);
    expect(
      requestHasAnalyticsConsent(
        new Request("http://localhost/api/checkout", {
          headers: { "x-analytics-consent": "granted" },
        }),
      ),
    ).toBe(true);

    // Blocked when consent is not granted
    const skipped = await captureServerEvent(
      GROCERY_EVENTS.ORDER_CREATED,
      {
        order_id: "ord-1",
        retailer_id: "shop-b",
        product_count: 2,
        cart_value_band: "200-499",
        discount_amount_band: "25-49",
        payment_method: "upi",
        order_status: "pending_confirmation",
        source: "server",
      },
      {
        distinctId: "11111111-1111-4111-8111-111111111111",
        insertId: "order_created:ord-1",
        consentGranted: false,
        fetchFn,
        configOverride: prodConfig,
      },
    );
    expect(skipped).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();

    // Sent with $insert_id when consent is granted
    const sent = await captureServerEvent(
      GROCERY_EVENTS.ORDER_CREATED,
      {
        order_id: "ord-1",
        retailer_id: "shop-b",
        product_count: 2,
        cart_value_band: "200-499",
        discount_amount_band: "25-49",
        payment_method: "upi",
        order_status: "pending_confirmation",
        source: "server",
      },
      {
        distinctId: "11111111-1111-4111-8111-111111111111",
        insertId: "order_created:ord-1",
        consentGranted: true,
        fetchFn,
        configOverride: prodConfig,
      },
    );
    expect(sent).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body));
    expect(payload.event).toBe("order_created");
    expect(payload.distinct_id).toBe("11111111-1111-4111-8111-111111111111");
    expect(payload.properties.$insert_id).toBe("order_created:ord-1");
    expect(payload.properties.email).toBeUndefined();

    // Never throws when PostHog ingestion errors
    const failingFetch = vi.fn().mockRejectedValue(new Error("network down"));
    const failed = await captureServerEvent(
      GROCERY_EVENTS.CHECKOUT_COMPLETED,
      {
        order_id: "ord-2",
        retailer_id: "shop-b",
        product_count: 1,
        cart_value_band: "1-199",
        discount_amount_band: "0",
        payment_method: "cash",
        source: "server",
      },
      {
        distinctId: "11111111-1111-4111-8111-111111111111",
        insertId: "checkout_completed:ord-2",
        consentGranted: true,
        fetchFn: failingFetch,
        configOverride: prodConfig,
      },
    );
    expect(failed).toBe(false);
  });
});
