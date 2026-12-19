import { describe, expect, it } from "vitest";
import {
  PAISABASKET_UPI_ID,
  PAISABASKET_PAYEE_NAME,
  buildUpiPaymentUri,
  buildAppSpecificUpiLinks,
  createPaymentOrder,
  submitPaymentDetails,
  sanitizeReceiptForPublic,
  verifyPaymentStatus,
  getMerchantPayments,
} from "./service";
import type { CustomerPaymentRecord } from "./types";

describe("Payment Service - UPI & Security Engine", () => {
  it("uses the verified UPI ID 9344830153@ptaxis", () => {
    expect(PAISABASKET_UPI_ID).toBe("9344830153@ptaxis");
    expect(PAISABASKET_PAYEE_NAME).toBe("PaisaBasket Grocery Orders");
  });

  it("builds compliant NPCI UPI payment URI with exact parameters", () => {
    const uri = buildUpiPaymentUri(450.5, "PB-20261013-ABCDE", "Zepto (Indiranagar)");
    expect(uri).toContain("upi://pay?");
    expect(uri).toContain("pa=9344830153%40ptaxis");
    expect(uri).toContain("cu=INR");
    expect(uri).toContain("am=450.50");
    expect(uri).toContain("pn=PaisaBasket+Grocery+Orders");
  });

  it("builds app-specific deep links for GPay, PhonePe, and Paytm", () => {
    const links = buildAppSpecificUpiLinks(199.0, "PB-TEST-123");
    expect(links.upi).toContain("upi://pay?");
    expect(links.gpay).toContain("upi://pay?");
    expect(links.phonepe).toContain("phonepe://pay?");
    expect(links.paytm).toContain("paytmmp://pay?");
  });

  it("creates an order session in pending state", async () => {
    const order = await createPaymentOrder({
      shopId: "shop-zepto",
      shopName: "Zepto (Indiranagar)",
      amountPaise: 49900,
      items: [
        { productId: "rice", name: "Sona Masoori Rice", quantity: 1, pricePaise: 49900 },
      ],
      customerName: "Keshav",
      customerPhone: "9876543210",
    });

    expect(order.orderId).toMatch(/^PB-\d{8}-[A-Z0-9]+$/);
    expect(order.status).toBe("pending");
    expect(order.amountPaise).toBe(49900);
    expect(order.amountInr).toBe(499);
    expect(order.upiId).toBe("9344830153@ptaxis");
  });

  it("records payment submission with UTR number", async () => {
    const order = await createPaymentOrder({
      shopId: "shop-blinkit",
      shopName: "Blinkit (Koramangala)",
      amountPaise: 25000,
      items: [],
    });

    const updated = await submitPaymentDetails({
      orderId: order.orderId,
      paymentMethod: "upi_qr",
      transactionRef: "428901234567",
      customerName: "Rahul",
      customerPhone: "9123456789",
    });

    expect(updated.orderId).toBe(order.orderId);
    expect(updated.transactionRef).toBe("428901234567");
    expect(updated.status).toBe("pending");
  });

  it("strictly masks transactionRef and hides customer phone in public receipts", () => {
    const record: CustomerPaymentRecord = {
      id: "rec-123",
      orderId: "PB-20261013-SECURE",
      userId: "user-1",
      shopId: "shop-dmart",
      shopName: "DMart Ready",
      amountPaise: 120000,
      amountInr: 1200,
      paymentMethod: "paytm",
      upiId: "9344830153@ptaxis",
      payerIdentifier: "paytm-user@paytm",
      transactionRef: "PTM882390192384",
      status: "pending",
      items: [],
      customerName: "Secret User",
      customerPhone: "9876543210",
      customerNote: null,
      createdAt: new Date().toISOString(),
      verifiedAt: null,
      verifiedBy: null,
    };

    const publicReceipt = sanitizeReceiptForPublic(record);

    expect(publicReceipt.orderId).toBe("PB-20261013-SECURE");
    expect(publicReceipt.maskedPayerRef).toBe("••••••••2384");
    // Verify private details are NOT present on public receipt
    expect((publicReceipt as unknown as Record<string, unknown>).customerPhone).toBeUndefined();
    expect((publicReceipt as unknown as Record<string, unknown>).customerName).toBeUndefined();
    expect((publicReceipt as unknown as Record<string, unknown>).transactionRef).toBeUndefined();
  });

  it("allows merchant to verify or reject order", async () => {
    const order = await createPaymentOrder({
      shopId: "shop-nature",
      shopName: "Nature's Basket",
      amountPaise: 89000,
      items: [],
    });

    const verified = await verifyPaymentStatus(order.orderId, "verify", "merchant-admin-1");
    expect(verified?.status).toBe("verified");
    expect(verified?.verifiedBy).toBe("merchant-admin-1");

    const rejected = await verifyPaymentStatus(order.orderId, "reject", "merchant-admin-1");
    expect(rejected?.status).toBe("failed");
  });

  it("fetches merchant payments with unmasked details for merchant console", async () => {
    const list = await getMerchantPayments();
    expect(Array.isArray(list)).toBe(true);
    expect(list.length).toBeGreaterThan(0);
  });
});
