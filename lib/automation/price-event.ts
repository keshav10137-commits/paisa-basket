import * as Sentry from "@sentry/nextjs";
import { getPrismaClient } from "../prisma";
import { sendViaResendApi } from "../email/resend";
import { renderPriceDropEmail } from "../email/templates";

export class PriceEventValidationError extends Error {
  readonly status = 400;
  readonly code = "INVALID_PRICE_EVENT";
  readonly errors: string[];

  constructor(errors: string[]) {
    super(errors[0] ?? "Malformed price-event payload.");
    this.errors = errors;
  }
}

export interface ValidatedPriceEvent {
  eventId: string;
  productId: string;
  offerId: string;
  productName: string;
  retailerId: string;
  retailerName: string;
  category: string | null;
  pricePaise: number;
  targetPricePaise: number | null;
  available: boolean;
  recipientEmail: string | null;
  source: string;
  timestamp: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parsePriceEventPayload(raw: unknown): ValidatedPriceEvent {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new PriceEventValidationError(["Payload must be a JSON object."]);
  }

  const body = raw as Record<string, unknown>;
  const errors: string[] = [];

  const str = (key: string) => (typeof body[key] === "string" ? body[key].trim() : "");

  const eventId = str("event_id") || str("eventId");
  const productId = str("product_id") || str("productId");
  const productName = str("product_name") || str("productName");
  const retailerId = str("retailer_id") || str("retailerId");
  const retailerName = str("retailer_name") || str("retailerName");
  const offerId = str("offer_id") || str("offerId") || `${retailerId}-${productId}`;
  const category = str("category") || null;
  const source = str("source") || "n8n_webhook";

  if (eventId.length < 4) errors.push("event_id must be a non-empty string (min 4 characters).");
  if (!productId) errors.push("product_id is required.");
  if (!productName) errors.push("product_name is required.");
  if (!retailerId) errors.push("retailer_id is required.");
  if (!retailerName) errors.push("retailer_name is required.");

  const rawPrice = body.price_paise ?? body.pricePaise;
  if (typeof rawPrice !== "number" || !Number.isInteger(rawPrice) || rawPrice < 0) {
    errors.push("price_paise must be a non-negative integer.");
  }

  let targetPricePaise: number | null = null;
  const rawTarget = body.target_price_paise ?? body.targetPricePaise;
  if (rawTarget !== undefined && rawTarget !== null) {
    if (typeof rawTarget !== "number" || !Number.isInteger(rawTarget) || rawTarget <= 0) {
      errors.push("target_price_paise must be a positive integer when provided.");
    } else {
      targetPricePaise = rawTarget;
    }
  }

  let available = true;
  if (body.available !== undefined) {
    if (typeof body.available !== "boolean") {
      errors.push("available must be a boolean.");
    } else {
      available = body.available;
    }
  }

  const rawEmail = str("recipient_email") || str("recipientEmail");
  let recipientEmail: string | null = null;
  if (rawEmail) {
    if (!EMAIL_RE.test(rawEmail)) {
      errors.push("recipient_email must be a valid email address.");
    } else {
      recipientEmail = rawEmail.toLowerCase();
    }
  }

  const rawTs = str("timestamp");
  const timestamp =
    rawTs && !Number.isNaN(Date.parse(rawTs)) ? new Date(rawTs).toISOString() : new Date().toISOString();

  if (errors.length > 0) {
    throw new PriceEventValidationError(errors);
  }

  return {
    eventId,
    productId,
    offerId,
    productName,
    retailerId,
    retailerName,
    category,
    pricePaise: rawPrice as number,
    targetPricePaise,
    available,
    recipientEmail,
    source,
    timestamp,
  };
}

export interface PriceEventProcessResult {
  status: "processed" | "duplicate";
  duplicate: boolean;
  eventId: string;
  priceHistoryInserted: boolean;
  monitoringUpserted: boolean;
  emailTriggered: boolean;
  emailSent: boolean;
  notificationStatus: "skipped" | "sent" | "failed" | "duplicate_skipped";
  notificationError?: string | null;
}

export interface PriceEventStore {
  findAutomationEvent(eventId: string): Promise<{ status: string } | null>;
  createAutomationEvent(input: {
    eventId: string;
    payload: ValidatedPriceEvent;
  }): Promise<void>;
  markAutomationEvent(eventId: string, status: "completed" | "failed", error?: string | null): Promise<void>;
  findMonitoringRecord(productId: string, retailerId: string): Promise<{
    latestPricePaise: number;
    lowestPricePaise: number;
  } | null>;
  upsertMonitoringRecord(input: {
    productId: string;
    retailerId: string;
    retailerName: string;
    productName: string;
    latestPricePaise: number;
    previousPricePaise: number | null;
    lowestPricePaise: number;
    targetPricePaise: number | null;
    available: boolean;
    lastEventId: string;
  }): Promise<void>;
  insertPriceHistory(input: {
    productId: string;
    offerId: string;
    retailerId: string;
    retailerName: string;
    productName: string;
    category: string | null;
    pricePaise: number;
    previousPricePaise: number | null;
    priceDeltaPaise: number;
    available: boolean;
    source: string;
  }): Promise<void>;
  findNotificationByDedupe(dedupeKey: string): Promise<{ status: string; attempts: number } | null>;
  upsertNotificationLog(input: {
    notificationType: string;
    dedupeKey: string;
    recipientEmail: string;
    subject: string;
    status: "pending" | "sent" | "failed";
    attempts: number;
    providerMessageId?: string | null;
    lastError?: string | null;
    nextRetryAt?: Date | null;
    sentAt?: Date | null;
  }): Promise<void>;
}

function createPrismaPriceEventStore(): PriceEventStore {
  const prisma = getPrismaClient();
  if (!prisma) {
    throw new Error("DATABASE_URL is not configured for price-event persistence.");
  }

  return {
    async findAutomationEvent(eventId) {
      return prisma.automationEvent.findUnique({
        where: { eventId },
        select: { status: true },
      });
    },
    async createAutomationEvent({ eventId, payload }) {
      await prisma.automationEvent.upsert({
        where: { eventId },
        create: {
          eventId,
          eventType: "price.monitoring_event",
          status: "pending",
          attempts: 1,
          payload: payload as unknown as object,
        },
        update: {
          attempts: { increment: 1 },
        },
      });
    },
    async markAutomationEvent(eventId, status, error = null) {
      await prisma.automationEvent.update({
        where: { eventId },
        data: { status, lastError: error ?? null, dispatchedAt: new Date() },
      });
    },
    async findMonitoringRecord(productId, retailerId) {
      return prisma.priceMonitoringRecord.findUnique({
        where: { productId_retailerId: { productId, retailerId } },
        select: { latestPricePaise: true, lowestPricePaise: true },
      });
    },
    async upsertMonitoringRecord(input) {
      await prisma.priceMonitoringRecord.upsert({
        where: {
          productId_retailerId: {
            productId: input.productId,
            retailerId: input.retailerId,
          },
        },
        create: {
          productId: input.productId,
          retailerId: input.retailerId,
          retailerName: input.retailerName,
          productName: input.productName,
          latestPricePaise: input.latestPricePaise,
          previousPricePaise: input.previousPricePaise,
          lowestPricePaise: input.lowestPricePaise,
          targetPricePaise: input.targetPricePaise,
          available: input.available,
          lastEventId: input.lastEventId,
          lastCheckedAt: new Date(),
        },
        update: {
          retailerName: input.retailerName,
          productName: input.productName,
          latestPricePaise: input.latestPricePaise,
          previousPricePaise: input.previousPricePaise,
          lowestPricePaise: input.lowestPricePaise,
          targetPricePaise: input.targetPricePaise,
          available: input.available,
          lastEventId: input.lastEventId,
          lastCheckedAt: new Date(),
        },
      });
    },
    async insertPriceHistory(input) {
      await prisma.productPriceHistory.create({ data: input });
    },
    async findNotificationByDedupe(dedupeKey) {
      return prisma.notificationLog.findUnique({
        where: { dedupeKey },
        select: { status: true, attempts: true },
      });
    },
    async upsertNotificationLog(input) {
      await prisma.notificationLog.upsert({
        where: { dedupeKey: input.dedupeKey },
        create: {
          notificationType: input.notificationType,
          dedupeKey: input.dedupeKey,
          recipientEmail: input.recipientEmail,
          subject: input.subject,
          status: input.status,
          attempts: input.attempts,
          providerMessageId: input.providerMessageId ?? null,
          lastError: input.lastError ?? null,
          nextRetryAt: input.nextRetryAt ?? null,
          sentAt: input.sentAt ?? null,
        },
        update: {
          status: input.status,
          attempts: input.attempts,
          providerMessageId: input.providerMessageId ?? null,
          lastError: input.lastError ?? null,
          nextRetryAt: input.nextRetryAt ?? null,
          sentAt: input.sentAt ?? null,
        },
      });
    },
  };
}

export async function processPriceMonitoringEvent(
  rawPayload: unknown,
  options?: {
    store?: PriceEventStore;
    sendEmailFn?: typeof sendViaResendApi;
  },
): Promise<PriceEventProcessResult> {
  const event = parsePriceEventPayload(rawPayload);
  const store = options?.store ?? createPrismaPriceEventStore();
  const sendEmail = options?.sendEmailFn ?? sendViaResendApi;

  // 1. Duplicate event detection using event_id
  const existingEvent = await store.findAutomationEvent(event.eventId);
  if (existingEvent && (existingEvent.status === "completed" || existingEvent.status === "dispatched")) {
    return {
      status: "duplicate",
      duplicate: true,
      eventId: event.eventId,
      priceHistoryInserted: false,
      monitoringUpserted: false,
      emailTriggered: false,
      emailSent: false,
      notificationStatus: "duplicate_skipped",
    };
  }

  await store.createAutomationEvent({ eventId: event.eventId, payload: event });

  // 2. Monitoring record upsert & 3. Persistent price history storage
  const existingMonitor = await store.findMonitoringRecord(event.productId, event.retailerId);
  const previousPricePaise = existingMonitor?.latestPricePaise ?? null;
  const lowestPricePaise = existingMonitor
    ? Math.min(existingMonitor.lowestPricePaise, event.pricePaise)
    : event.pricePaise;
  const priceDeltaPaise =
    previousPricePaise !== null ? event.pricePaise - previousPricePaise : 0;

  await store.upsertMonitoringRecord({
    productId: event.productId,
    retailerId: event.retailerId,
    retailerName: event.retailerName,
    productName: event.productName,
    latestPricePaise: event.pricePaise,
    previousPricePaise,
    lowestPricePaise,
    targetPricePaise: event.targetPricePaise,
    available: event.available,
    lastEventId: event.eventId,
  });

  await store.insertPriceHistory({
    productId: event.productId,
    offerId: event.offerId,
    retailerId: event.retailerId,
    retailerName: event.retailerName,
    productName: event.productName,
    category: event.category,
    pricePaise: event.pricePaise,
    previousPricePaise,
    priceDeltaPaise,
    available: event.available,
    source: event.source,
  });

  // 4. Duplicate-safe notification & failed notification logging with retry metadata
  let emailTriggered = false;
  let emailSent = false;
  let notificationStatus: PriceEventProcessResult["notificationStatus"] = "skipped";
  let notificationError: string | null = null;

  const isPriceMatch =
    event.available &&
    event.recipientEmail !== null &&
    ((event.targetPricePaise !== null && event.pricePaise <= event.targetPricePaise) ||
      priceDeltaPaise < 0);

  if (isPriceMatch && event.recipientEmail) {
    emailTriggered = true;
    const dedupeKey = `price_event:${event.eventId}`;
    const existingNotif = await store.findNotificationByDedupe(dedupeKey);

    if (existingNotif?.status === "sent") {
      notificationStatus = "duplicate_skipped";
    } else {
      const targetForCalc = event.targetPricePaise ?? previousPricePaise ?? event.pricePaise;
      const savingsPaise = Math.max(0, targetForCalc - event.pricePaise);
      const rendered = renderPriceDropEmail({
        productName: event.productName,
        retailerName: event.retailerName,
        targetPricePaise: targetForCalc,
        currentPricePaise: event.pricePaise,
        savingsPaise,
      });

      const nextAttempt = (existingNotif?.attempts ?? 0) + 1;
      const sendRes = await sendEmail({
        to: event.recipientEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        idempotencyKey: dedupeKey,
      });

      if (sendRes.ok) {
        emailSent = true;
        notificationStatus = "sent";
        await store.upsertNotificationLog({
          notificationType: "price_drop_alert",
          dedupeKey,
          recipientEmail: event.recipientEmail,
          subject: rendered.subject,
          status: "sent",
          attempts: nextAttempt,
          providerMessageId: sendRes.providerMessageId,
          sentAt: new Date(),
        });
      } else {
        notificationStatus = "failed";
        notificationError = sendRes.errorMessage;
        const backoffMs = 60_000 * Math.pow(2, nextAttempt - 1);
        await store.upsertNotificationLog({
          notificationType: "price_drop_alert",
          dedupeKey,
          recipientEmail: event.recipientEmail,
          subject: rendered.subject,
          status: "failed",
          attempts: nextAttempt,
          lastError: sendRes.errorMessage,
          nextRetryAt: sendRes.retryable ? new Date(Date.now() + backoffMs) : null,
        });
        Sentry.captureMessage(`Price alert Resend failed for ${event.eventId}: ${sendRes.errorMessage}`, {
          level: "warning",
          tags: { module: "price_event_notification" },
        });
      }
    }
  }

  await store.markAutomationEvent(event.eventId, "completed");

  return {
    status: "processed",
    duplicate: false,
    eventId: event.eventId,
    priceHistoryInserted: true,
    monitoringUpserted: true,
    emailTriggered,
    emailSent,
    notificationStatus,
    notificationError,
  };
}

export async function retryFailedPriceNotifications(options?: {
  sendEmailFn?: typeof sendViaResendApi;
}): Promise<{ retried: number; succeeded: number; failed: number }> {
  const prisma = getPrismaClient();
  if (!prisma) {
    throw new Error("DATABASE_URL is not configured.");
  }
  const sendEmail = options?.sendEmailFn ?? sendViaResendApi;
  const now = new Date();

  const failedRows = await prisma.notificationLog.findMany({
    where: {
      status: "failed",
      notificationType: "price_drop_alert",
      attempts: { lt: 3 },
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
    },
    take: 25,
  });

  let retried = 0;
  let succeeded = 0;
  let failed = 0;

  for (const row of failedRows) {
    retried += 1;
    const res = await sendEmail({
      to: row.recipientEmail,
      subject: row.subject,
      html: `<p>${row.subject}</p>`,
      text: row.subject,
      idempotencyKey: row.dedupeKey,
    });

    const attempts = row.attempts + 1;
    if (res.ok) {
      succeeded += 1;
      await prisma.notificationLog.update({
        where: { id: row.id },
        data: {
          status: "sent",
          attempts,
          providerMessageId: res.providerMessageId,
          sentAt: new Date(),
          lastError: null,
          nextRetryAt: null,
        },
      });
    } else {
      failed += 1;
      await prisma.notificationLog.update({
        where: { id: row.id },
        data: {
          status: "failed",
          attempts,
          lastError: res.errorMessage,
          nextRetryAt: res.retryable && attempts < 3 ? new Date(Date.now() + 60_000 * attempts) : null,
        },
      });
    }
  }

  return { retried, succeeded, failed };
}
