import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { signN8nPayload } from "../../../../lib/automation/security";

const {
  runPriceMonitoringCheck,
  runPriceDropAlerts,
  runBackgroundMaintenance,
  getAuthoritativeOrderForAutomation,
  recordWorkflowExecution,
  authenticatedClient,
} = vi.hoisted(() => ({
  runPriceMonitoringCheck: vi.fn(),
  runPriceDropAlerts: vi.fn(),
  runBackgroundMaintenance: vi.fn(),
  getAuthoritativeOrderForAutomation: vi.fn(),
  recordWorkflowExecution: vi.fn(),
  authenticatedClient: vi.fn(),
}));

vi.mock("../../../../lib/automation/service", () => ({
  runPriceMonitoringCheck,
  runPriceDropAlerts,
  runBackgroundMaintenance,
  getAuthoritativeOrderForAutomation,
  recordWorkflowExecution,
}));
vi.mock("../../../../lib/supabase/auth", () => ({ authenticatedClient }));

import { POST as priceCheck } from "./price-check/route";
import { POST as priceAlerts } from "./price-alerts/route";
import { POST as maintenance } from "./maintenance/route";
import { GET as getAutomationOrder } from "./orders/[id]/route";
import { POST as callback } from "./callback/route";
import { GET as getPriceAlerts } from "../../price-alerts/route";

const TEST_SECRET = "test-n8n-webhook-secret-32-chars-min";

function signedHeaders(rawBody: string, idempotencyKey = "idem-test-1") {
  const ts = String(Math.floor(Date.now() / 1000));
  return {
    "Content-Type": "application/json",
    "x-paisabasket-timestamp": ts,
    "x-paisabasket-signature": signN8nPayload(rawBody, ts, TEST_SECRET),
    "x-paisabasket-idempotency-key": idempotencyKey,
  };
}

beforeEach(() => {
  vi.stubEnv("N8N_WEBHOOK_SECRET", TEST_SECRET);
  runPriceMonitoringCheck.mockReset();
  runPriceDropAlerts.mockReset();
  runBackgroundMaintenance.mockReset();
  getAuthoritativeOrderForAutomation.mockReset();
  recordWorkflowExecution.mockReset();
  authenticatedClient.mockReset();
});

describe("n8n automation API routes", () => {
  it("blocks unsigned requests across all n8n endpoints", async () => {
    const makeUnsigned = (url: string) =>
      new Request(url, { method: "POST", body: "{}" }) as unknown as NextRequest;
    expect((await priceCheck(makeUnsigned("http://localhost/api/automation/n8n/price-check"))).status).toBe(401);
    expect((await priceAlerts(makeUnsigned("http://localhost/api/automation/n8n/price-alerts"))).status).toBe(401);
    expect((await maintenance(makeUnsigned("http://localhost/api/automation/n8n/maintenance"))).status).toBe(401);
    expect((await callback(makeUnsigned("http://localhost/api/automation/n8n/callback"))).status).toBe(401);
    expect(
      (
        await getAutomationOrder(
          new Request("http://localhost/api/automation/n8n/orders/ord-1") as unknown as NextRequest,
          { params: Promise.resolve({ id: "ord-1" }) },
        )
      ).status,
    ).toBe(401);
  });

  it("executes price check, price alerts, maintenance, order lookup, and callback for signed requests", async () => {
    const checkBody = JSON.stringify({ executionId: "exec-pc-1" });
    runPriceMonitoringCheck.mockResolvedValue({
      executionId: "exec-pc-1",
      checkedOffers: 10,
      recordedChanges: 2,
      priceDrops: 1,
      priceIncreases: 1,
      unavailableCount: 0,
      priceSource: "catalog",
    });
    const pcRes = await priceCheck(
      new Request("http://localhost/api/automation/n8n/price-check", {
        method: "POST",
        headers: signedHeaders(checkBody, "exec-pc-1"),
        body: checkBody,
      }) as unknown as NextRequest,
    );
    expect(pcRes.status).toBe(200);
    expect((await pcRes.json()).summary.priceDrops).toBe(1);

    const alertBody = JSON.stringify({ executionId: "exec-pa-1" });
    runPriceDropAlerts.mockResolvedValue({
      executionId: "exec-pa-1",
      evaluatedAlerts: 3,
      matchedAlerts: 1,
      emailsSent: 1,
      duplicatesSkipped: 1,
      failures: 0,
    });
    const paRes = await priceAlerts(
      new Request("http://localhost/api/automation/n8n/price-alerts", {
        method: "POST",
        headers: signedHeaders(alertBody, "exec-pa-1"),
        body: alertBody,
      }) as unknown as NextRequest,
    );
    expect(paRes.status).toBe(200);
    expect((await paRes.json()).summary.emailsSent).toBe(1);

    const maintBody = JSON.stringify({ executionId: "exec-m-1" });
    runBackgroundMaintenance.mockResolvedValue({
      executionId: "exec-m-1",
      staleCartsDeleted: 2,
      expiredAlertsUpdated: 1,
      oldHistoryPruned: 0,
      outboxRetried: 1,
      outboxSucceeded: 1,
    });
    const mRes = await maintenance(
      new Request("http://localhost/api/automation/n8n/maintenance", {
        method: "POST",
        headers: signedHeaders(maintBody, "exec-m-1"),
        body: maintBody,
      }) as unknown as NextRequest,
    );
    expect(mRes.status).toBe(200);
    expect((await mRes.json()).summary.staleCartsDeleted).toBe(2);

    getAuthoritativeOrderForAutomation.mockResolvedValue({
      id: "ord-1",
      orderNumber: "PBO-1",
      status: "confirmed",
    });
    const ordRes = await getAutomationOrder(
      new Request("http://localhost/api/automation/n8n/orders/ord-1", {
        headers: signedHeaders("ord-1"),
      }) as unknown as NextRequest,
      { params: Promise.resolve({ id: "ord-1" }) },
    );
    expect(ordRes.status).toBe(200);
    expect((await ordRes.json()).order.status).toBe("confirmed");

    const cbBody = JSON.stringify({
      executionId: "exec-cb-1",
      workflowName: "order_status_automation",
      status: "succeeded",
      eventId: "order.created:ord-1",
    });
    recordWorkflowExecution.mockResolvedValue({ executionId: "exec-cb-1", status: "succeeded" });
    const cbRes = await callback(
      new Request("http://localhost/api/automation/n8n/callback", {
        method: "POST",
        headers: signedHeaders(cbBody, "exec-cb-1"),
        body: cbBody,
      }) as unknown as NextRequest,
    );
    expect(cbRes.status).toBe(200);
    expect((await cbRes.json()).log.status).toBe("succeeded");
  });

  it("blocks unauthenticated customer access to /api/price-alerts", async () => {
    authenticatedClient.mockResolvedValue({ status: "unauthorized" });
    const res = await getPriceAlerts();
    expect(res.status).toBe(401);
  });
});
