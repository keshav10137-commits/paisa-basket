import { readFileSync } from "fs";
import { join } from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { signN8nPayload } from "./security";
import {
  PriceEventValidationError,
  processPriceMonitoringEvent,
  type PriceEventStore,
} from "./price-event";
import { POST as postPriceEvent } from "../../app/api/automation/n8n/price-event/route";

function createInMemoryPriceEventStore(): PriceEventStore & {
  events: Map<string, string>;
  monitoring: Map<string, { latestPricePaise: number; lowestPricePaise: number; lastEventId: string }>;
  history: { productId: string; pricePaise: number; priceDeltaPaise: number }[];
  notifications: Map<string, { status: string; attempts: number; lastError?: string | null; nextRetryAt?: Date | null }>;
} {
  const events = new Map<string, string>();
  const monitoring = new Map<string, { latestPricePaise: number; lowestPricePaise: number; lastEventId: string }>();
  const history: { productId: string; pricePaise: number; priceDeltaPaise: number }[] = [];
  const notifications = new Map<
    string,
    { status: string; attempts: number; lastError?: string | null; nextRetryAt?: Date | null }
  >();

  return {
    events,
    monitoring,
    history,
    notifications,
    async findAutomationEvent(eventId) {
      const status = events.get(eventId);
      return status ? { status } : null;
    },
    async createAutomationEvent({ eventId }) {
      if (!events.has(eventId)) events.set(eventId, "pending");
    },
    async markAutomationEvent(eventId, status) {
      events.set(eventId, status);
    },
    async findMonitoringRecord(productId, retailerId) {
      return monitoring.get(`${productId}:${retailerId}`) ?? null;
    },
    async upsertMonitoringRecord(input) {
      monitoring.set(`${input.productId}:${input.retailerId}`, {
        latestPricePaise: input.latestPricePaise,
        lowestPricePaise: input.lowestPricePaise,
        lastEventId: input.lastEventId,
      });
    },
    async insertPriceHistory(input) {
      history.push({
        productId: input.productId,
        pricePaise: input.pricePaise,
        priceDeltaPaise: input.priceDeltaPaise,
      });
    },
    async findNotificationByDedupe(dedupeKey) {
      const row = notifications.get(dedupeKey);
      return row ? { status: row.status, attempts: row.attempts } : null;
    },
    async upsertNotificationLog(input) {
      notifications.set(input.dedupeKey, {
        status: input.status,
        attempts: input.attempts,
        lastError: input.lastError,
        nextRetryAt: input.nextRetryAt,
      });
    },
  };
}

const samplePriceEvent = {
  event_id: "evt_price_20261219_001",
  product_id: "rice",
  offer_id: "b-rice",
  product_name: "Sona Masoori Rice 2 kg",
  retailer_id: "shop-b",
  retailer_name: "Zepto (Richmond Town)",
  category: "Rice & Rice Products",
  price_paise: 9900,
  target_price_paise: 10500,
  available: true,
  recipient_email: "keshav10137@gmail.com",
  source: "n8n_price_monitor",
};

describe("Price-monitoring event workflow (validation, dedupe, persistence, email & retry)", () => {
  it("processes a valid price event, persists history, upserts monitoring, sends email, and prevents duplicates", async () => {
    const store = createInMemoryPriceEventStore();
    const sendEmailFn = vi.fn().mockResolvedValue({
      ok: true,
      providerMessageId: "re_msg_001",
      errorMessage: null,
      retryable: false,
    });

    const first = await processPriceMonitoringEvent(samplePriceEvent, { store, sendEmailFn });
    expect(first).toMatchObject({
      status: "processed",
      duplicate: false,
      eventId: samplePriceEvent.event_id,
      priceHistoryInserted: true,
      monitoringUpserted: true,
      emailTriggered: true,
      emailSent: true,
      notificationStatus: "sent",
    });
    expect(store.history).toHaveLength(1);
    expect(store.monitoring.get("rice:shop-b")).toMatchObject({
      latestPricePaise: 9900,
      lowestPricePaise: 9900,
      lastEventId: samplePriceEvent.event_id,
    });
    expect(sendEmailFn).toHaveBeenCalledTimes(1);

    // Duplicate event_id must not re-insert price history or re-send email
    const duplicate = await processPriceMonitoringEvent(samplePriceEvent, { store, sendEmailFn });
    expect(duplicate).toMatchObject({
      status: "duplicate",
      duplicate: true,
      priceHistoryInserted: false,
      monitoringUpserted: false,
      emailSent: false,
      notificationStatus: "duplicate_skipped",
    });
    expect(store.history).toHaveLength(1);
    expect(sendEmailFn).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed price-event payloads with PriceEventValidationError", async () => {
    const store = createInMemoryPriceEventStore();
    await expect(
      processPriceMonitoringEvent(
        {
          event_id: "x",
          product_id: "",
          price_paise: -10,
          recipient_email: "not-an-email",
        },
        { store },
      ),
    ).rejects.toBeInstanceOf(PriceEventValidationError);
  });

  it("logs failed Resend notifications with retry backoff without failing monitoring persistence", async () => {
    const store = createInMemoryPriceEventStore();
    const sendEmailFn = vi.fn().mockResolvedValue({
      ok: false,
      providerMessageId: null,
      errorMessage: "Resend API responded with status 503",
      retryable: true,
    });

    const result = await processPriceMonitoringEvent(samplePriceEvent, { store, sendEmailFn });
    expect(result).toMatchObject({
      status: "processed",
      priceHistoryInserted: true,
      monitoringUpserted: true,
      emailTriggered: true,
      emailSent: false,
      notificationStatus: "failed",
    });

    const logged = store.notifications.get(`price_event:${samplePriceEvent.event_id}`);
    expect(logged?.status).toBe("failed");
    expect(logged?.attempts).toBe(1);
    expect(logged?.nextRetryAt).toBeInstanceOf(Date);
    expect(store.events.get(samplePriceEvent.event_id)).toBe("completed");
  });

  it("persists history & monitoring without sending email when price threshold is not reached", async () => {
    const store = createInMemoryPriceEventStore();
    const sendEmailFn = vi.fn();

    const result = await processPriceMonitoringEvent(
      {
        ...samplePriceEvent,
        event_id: "evt_price_above_target_002",
        price_paise: 12500,
        target_price_paise: 10500,
      },
      { store, sendEmailFn },
    );

    expect(result).toMatchObject({
      status: "processed",
      priceHistoryInserted: true,
      monitoringUpserted: true,
      emailTriggered: false,
      emailSent: false,
      notificationStatus: "skipped",
    });
    expect(sendEmailFn).not.toHaveBeenCalled();
  });

  it("validates 01-grocery-price-monitoring.json structure, connections, and zero hardcoded secrets", () => {
    const raw = readFileSync(
      join(process.cwd(), "n8n/workflows/01-grocery-price-monitoring.json"),
      "utf8",
    );
    expect(raw).not.toMatch(/re_[A-Za-z0-9_]{10,}/);
    const workflow = JSON.parse(raw) as {
      active: boolean;
      nodes: { id: string; name: string }[];
      connections: Record<string, { main: { node: string }[][] }>;
    };
    expect(workflow.active).toBe(false);
    const nodeNames = new Set(workflow.nodes.map((n) => n.name));
    expect(nodeNames.has("Webhook Trigger (Header Auth)")).toBe(true);
    expect(nodeNames.has("Already Processed?")).toBe(true);
    expect(nodeNames.has("Threshold Reached & Recipient?")).toBe(true);
    expect(nodeNames.has("Send Email via Resend")).toBe(true);
    for (const [source, outputs] of Object.entries(workflow.connections)) {
      expect(nodeNames.has(source)).toBe(true);
      for (const branch of outputs.main) {
        for (const edge of branch) {
          expect(nodeNames.has(edge.node)).toBe(true);
        }
      }
    }
  });
});

describe("POST /api/automation/n8n/price-event route security", () => {
  beforeEach(() => {
    vi.stubEnv("N8N_WEBHOOK_SECRET", "test-n8n-webhook-secret-32-chars-min");
  });

  it("blocks unsigned requests with 401 and malformed JSON/payloads with 400", async () => {
    const unsigned = new Request("http://localhost/api/automation/n8n/price-event", {
      method: "POST",
      body: JSON.stringify(samplePriceEvent),
    }) as unknown as NextRequest;
    expect((await postPriceEvent(unsigned)).status).toBe(401);

    const badBody = JSON.stringify({ event_id: "bad" });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = signN8nPayload(badBody, ts, "test-n8n-webhook-secret-32-chars-min");
    const signedBad = new Request("http://localhost/api/automation/n8n/price-event", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-paisabasket-timestamp": ts,
        "x-paisabasket-signature": sig,
      },
      body: badBody,
    }) as unknown as NextRequest;
    const res = await postPriceEvent(signedBad);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("INVALID_PRICE_EVENT");
  });
});
