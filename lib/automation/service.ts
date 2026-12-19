import * as Sentry from "@sentry/nextjs";
import { getPrismaClient } from "../prisma";
import { loadComparisonCatalog } from "../supabase/pilot-catalog";
import { sendViaResendApi } from "../email/resend";
import { renderPriceDropEmail, renderOrderEmail } from "../email/templates";
import type { EmailOutboxType, OrderEmailTemplateData } from "../orders/types";
import { acquireShortLock } from "../security/redis";

function requirePrisma() {
  const prisma = getPrismaClient();
  if (!prisma) {
    throw new Error("DATABASE_URL is not configured for automation workflows.");
  }
  return prisma;
}

export interface PriceCheckSummary {
  executionId: string;
  checkedOffers: number;
  recordedChanges: number;
  priceDrops: number;
  priceIncreases: number;
  unavailableCount: number;
  priceSource: string;
}

export interface PriceAlertsSummary {
  executionId: string;
  evaluatedAlerts: number;
  matchedAlerts: number;
  emailsSent: number;
  duplicatesSkipped: number;
  failures: number;
}

export interface MaintenanceSummary {
  executionId: string;
  staleCartsDeleted: number;
  expiredAlertsUpdated: number;
  oldHistoryPruned: number;
  outboxRetried: number;
  outboxSucceeded: number;
}

export async function runPriceMonitoringCheck(
  executionId: string,
): Promise<PriceCheckSummary> {
  const startedAt = Date.now();
  const locked = await acquireShortLock(`price-check:${executionId}`, 60);
  const prisma = requirePrisma();

  if (!locked) {
    return {
      executionId,
      checkedOffers: 0,
      recordedChanges: 0,
      priceDrops: 0,
      priceIncreases: 0,
      unavailableCount: 0,
      priceSource: "duplicate_locked",
    };
  }

  try {
    const loaded = await loadComparisonCatalog();
    const { catalog, priceSource } = loaded;
    const productMap = new Map(catalog.products.map((p) => [p.id, p]));
    const shopMap = new Map(catalog.shops.map((s) => [s.id, s]));

    const latestRows = await prisma.productPriceHistory.findMany({
      distinct: ["offerId"],
      orderBy: { recordedAt: "desc" },
      select: { offerId: true, pricePaise: true, available: true },
    });
    const prevByOffer = new Map(latestRows.map((r) => [r.offerId, r]));

    let recordedChanges = 0;
    let priceDrops = 0;
    let priceIncreases = 0;
    let unavailableCount = 0;

    const toInsert: {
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
    }[] = [];

    for (const offer of catalog.offers) {
      if (!offer.available) unavailableCount += 1;
      const product = productMap.get(offer.productId);
      const shop = shopMap.get(offer.shopId);
      if (!product || !shop) continue;

      const prev = prevByOffer.get(offer.id);
      const prevPrice = prev?.pricePaise ?? null;
      const delta = prevPrice !== null ? offer.pricePaise - prevPrice : 0;

      const changed =
        !prev || prev.pricePaise !== offer.pricePaise || prev.available !== offer.available;
      if (!changed) continue;

      recordedChanges += 1;
      if (delta < 0) priceDrops += 1;
      if (delta > 0) priceIncreases += 1;

      toInsert.push({
        productId: offer.productId,
        offerId: offer.id,
        retailerId: offer.shopId,
        retailerName: shop.name,
        productName: product.name,
        category: product.category ?? null,
        pricePaise: offer.pricePaise,
        previousPricePaise: prevPrice,
        priceDeltaPaise: delta,
        available: offer.available,
        source: priceSource,
      });
    }

    if (toInsert.length > 0) {
      await prisma.productPriceHistory.createMany({ data: toInsert });
    }

    const summary: PriceCheckSummary = {
      executionId,
      checkedOffers: catalog.offers.length,
      recordedChanges,
      priceDrops,
      priceIncreases,
      unavailableCount,
      priceSource,
    };

    await prisma.workflowExecutionLog.upsert({
      where: { executionId },
      create: {
        executionId,
        workflowName: "grocery_price_monitoring",
        triggerType: "schedule",
        status: "succeeded",
        durationMs: Date.now() - startedAt,
        summary: summary as unknown as object,
      },
      update: {
        status: "succeeded",
        durationMs: Date.now() - startedAt,
        summary: summary as unknown as object,
      },
    });

    return summary;
  } catch (err) {
    Sentry.captureException(err, { tags: { module: "n8n_price_monitoring" } });
    await prisma.workflowExecutionLog
      .upsert({
        where: { executionId },
        create: {
          executionId,
          workflowName: "grocery_price_monitoring",
          triggerType: "schedule",
          status: "failed",
          durationMs: Date.now() - startedAt,
          errorMessage: err instanceof Error ? err.message.slice(0, 300) : "Price check failed",
        },
        update: {
          status: "failed",
          errorMessage: err instanceof Error ? err.message.slice(0, 300) : "Price check failed",
        },
      })
      .catch(() => {});
    throw err;
  }
}

export async function runPriceDropAlerts(
  executionId: string,
  options?: { sendEmailFn?: typeof sendViaResendApi },
): Promise<PriceAlertsSummary> {
  const startedAt = Date.now();
  const prisma = requirePrisma();
  const sendEmail = options?.sendEmailFn ?? sendViaResendApi;

  const { catalog } = await loadComparisonCatalog();
  const shopMap = new Map(catalog.shops.map((s) => [s.id, s]));

  const now = new Date();
  const activeAlerts = await prisma.productPriceAlert.findMany({
    where: { status: "active" },
    take: 200,
  });

  let matchedAlerts = 0;
  let emailsSent = 0;
  let duplicatesSkipped = 0;
  let failures = 0;
  const dateBucket = now.toISOString().slice(0, 10);

  for (const alert of activeAlerts) {
    if (alert.expiresAt && alert.expiresAt <= now) {
      await prisma.productPriceAlert.update({
        where: { id: alert.id },
        data: { status: "expired" },
      });
      continue;
    }

    const matchingOffers = catalog.offers
      .filter((o) => {
        if (!o.available) return false;
        if (alert.offerId && o.id !== alert.offerId) return false;
        if (alert.retailerId && o.shopId !== alert.retailerId) return false;
        return o.productId === alert.productId && o.pricePaise <= alert.targetPricePaise;
      })
      .sort((a, b) => a.pricePaise - b.pricePaise);

    const bestOffer = matchingOffers[0];
    if (!bestOffer) continue;

    matchedAlerts += 1;
    const retailerName = shopMap.get(bestOffer.shopId)?.name ?? bestOffer.shopId;
    const savingsPaise = Math.max(0, alert.targetPricePaise - bestOffer.pricePaise);

    if (!alert.emailEnabled) {
      await prisma.productPriceAlert.update({
        where: { id: alert.id },
        data: { status: "triggered", lastTriggeredAt: now },
      });
      continue;
    }

    const dedupeKey = `price_drop:${alert.id}:${bestOffer.id}:${dateBucket}`;
    const existingLog = await prisma.notificationLog.findUnique({ where: { dedupeKey } });
    if (existingLog && existingLog.status === "sent") {
      duplicatesSkipped += 1;
      continue;
    }

    const rendered = renderPriceDropEmail({
      productName: alert.productName,
      retailerName,
      targetPricePaise: alert.targetPricePaise,
      currentPricePaise: bestOffer.pricePaise,
      savingsPaise,
    });

    await prisma.notificationLog.upsert({
      where: { dedupeKey },
      create: {
        userId: alert.userId,
        alertId: alert.id,
        notificationType: "price_drop_alert",
        dedupeKey,
        recipientEmail: alert.recipientEmail,
        subject: rendered.subject,
        status: "pending",
      },
      update: { attempts: { increment: 1 } },
    });

    const result = await sendEmail({
      to: alert.recipientEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      idempotencyKey: dedupeKey,
    });

    if (result.ok) {
      emailsSent += 1;
      await prisma.notificationLog.update({
        where: { dedupeKey },
        data: {
          status: "sent",
          providerMessageId: result.providerMessageId,
          sentAt: new Date(),
          lastError: null,
        },
      });
      await prisma.productPriceAlert.update({
        where: { id: alert.id },
        data: { status: "triggered", lastTriggeredAt: now },
      });
    } else {
      failures += 1;
      await prisma.notificationLog.update({
        where: { dedupeKey },
        data: {
          status: "failed",
          lastError: result.errorMessage,
        },
      });
    }
  }

  const summary: PriceAlertsSummary = {
    executionId,
    evaluatedAlerts: activeAlerts.length,
    matchedAlerts,
    emailsSent,
    duplicatesSkipped,
    failures,
  };

  await prisma.workflowExecutionLog.upsert({
    where: { executionId },
    create: {
      executionId,
      workflowName: "price_drop_alerts",
      triggerType: "schedule",
      status: "succeeded",
      durationMs: Date.now() - startedAt,
      summary: summary as unknown as object,
    },
    update: {
      status: "succeeded",
      durationMs: Date.now() - startedAt,
      summary: summary as unknown as object,
    },
  });

  return summary;
}

export async function runBackgroundMaintenance(
  executionId: string,
  options?: { sendEmailFn?: typeof sendViaResendApi },
): Promise<MaintenanceSummary> {
  const startedAt = Date.now();
  const prisma = requirePrisma();
  const sendEmail = options?.sendEmailFn ?? sendViaResendApi;
  const now = new Date();

  const staleCartCutoff = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
  const historyCutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);

  // Clean only abandoned carts (>14d old). Never delete active orders or payment records.
  const staleCarts = await prisma.groceryCart.deleteMany({
    where: { updatedAt: { lt: staleCartCutoff } },
  });

  const expiredAlerts = await prisma.productPriceAlert.updateMany({
    where: { status: "active", expiresAt: { lt: now } },
    data: { status: "expired" },
  });

  const prunedHistory = await prisma.productPriceHistory.deleteMany({
    where: { recordedAt: { lt: historyCutoff } },
  });

  const retryCandidates = await prisma.emailOutbox.findMany({
    where: {
      status: { in: ["pending", "retrying"] },
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
    },
    take: 25,
  });

  let outboxRetried = 0;
  let outboxSucceeded = 0;

  for (const row of retryCandidates) {
    if (row.attempts >= row.maxAttempts) continue;
    outboxRetried += 1;
    const payload = row.payload as unknown as OrderEmailTemplateData;
    const rendered = renderOrderEmail(row.emailType as EmailOutboxType, payload);
    const res = await sendEmail({
      to: row.recipientEmail,
      subject: row.subject || rendered.subject,
      html: rendered.html,
      text: rendered.text,
      idempotencyKey: row.idempotencyKey,
    });

    if (res.ok) {
      outboxSucceeded += 1;
      await prisma.emailOutbox.update({
        where: { id: row.id },
        data: {
          status: "sent",
          attempts: row.attempts + 1,
          providerMessageId: res.providerMessageId,
          sentAt: new Date(),
          lastError: null,
          nextRetryAt: null,
        },
      });
    } else {
      const nextAttempts = row.attempts + 1;
      const exhausted = !res.retryable || nextAttempts >= row.maxAttempts;
      await prisma.emailOutbox.update({
        where: { id: row.id },
        data: {
          status: exhausted ? "failed" : "retrying",
          attempts: nextAttempts,
          lastError: res.errorMessage,
          nextRetryAt: exhausted ? null : new Date(Date.now() + 60_000 * nextAttempts),
        },
      });
    }
  }

  const summary: MaintenanceSummary = {
    executionId,
    staleCartsDeleted: staleCarts.count,
    expiredAlertsUpdated: expiredAlerts.count,
    oldHistoryPruned: prunedHistory.count,
    outboxRetried,
    outboxSucceeded,
  };

  await prisma.workflowExecutionLog.upsert({
    where: { executionId },
    create: {
      executionId,
      workflowName: "background_maintenance",
      triggerType: "schedule",
      status: "succeeded",
      durationMs: Date.now() - startedAt,
      summary: summary as unknown as object,
    },
    update: {
      status: "succeeded",
      durationMs: Date.now() - startedAt,
      summary: summary as unknown as object,
    },
  });

  return summary;
}

export async function getAuthoritativeOrderForAutomation(orderId: string) {
  const prisma = requirePrisma();
  const order = await prisma.groceryOrder.findUnique({
    where: { id: orderId },
    include: {
      items: true,
      statusHistory: { orderBy: { recordedAt: "desc" } },
    },
  });

  if (!order) return null;

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    retailerId: order.retailerId,
    retailerName: order.retailerName,
    status: order.status,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    subtotalPaise: order.subtotalPaise,
    discountPaise: order.discountPaise,
    deliveryFeePaise: order.deliveryFeePaise,
    totalPaise: order.totalPaise,
    itemCount: order.items.reduce((sum, i) => sum + i.quantity, 0),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    statusHistory: order.statusHistory.map((h) => ({
      status: h.status,
      note: h.note,
      recordedAt: h.recordedAt.toISOString(),
    })),
  };
}

export async function recordWorkflowExecution(input: {
  executionId: string;
  workflowName: string;
  triggerType?: string;
  status: "started" | "succeeded" | "failed";
  durationMs?: number;
  summary?: Record<string, unknown>;
  errorMessage?: string;
  eventId?: string;
}) {
  const prisma = requirePrisma();
  const log = await prisma.workflowExecutionLog.upsert({
    where: { executionId: input.executionId },
    create: {
      executionId: input.executionId,
      workflowName: input.workflowName,
      triggerType: input.triggerType ?? "webhook",
      status: input.status,
      durationMs: input.durationMs ?? null,
      summary: (input.summary as object) ?? undefined,
      errorMessage: input.errorMessage?.slice(0, 300) ?? null,
    },
    update: {
      status: input.status,
      durationMs: input.durationMs ?? null,
      summary: (input.summary as object) ?? undefined,
      errorMessage: input.errorMessage?.slice(0, 300) ?? null,
    },
  });

  if (input.eventId) {
    await prisma.automationEvent
      .update({
        where: { eventId: input.eventId },
        data: {
          status: input.status === "succeeded" ? "completed" : input.status === "failed" ? "failed" : "dispatched",
          lastError: input.errorMessage?.slice(0, 300) ?? null,
        },
      })
      .catch(() => {});
  }

  return log;
}
