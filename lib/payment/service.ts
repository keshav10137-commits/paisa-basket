import { createClient } from "../supabase/server";
import { hasSupabaseConfig } from "../supabase/config";
import {
  PAISABASKET_UPI_ID,
  PAISABASKET_PAYEE_NAME,
  PAISABASKET_QR_IMAGE,
  type CustomerPaymentRecord,
  type PublicPaymentReceipt,
  type CreateOrderRequest,
  type SubmitPaymentRequest,
} from "./types";

export { PAISABASKET_UPI_ID, PAISABASKET_PAYEE_NAME, PAISABASKET_QR_IMAGE };

// In-memory fallback storage for transactions when Supabase is unconfigured or in local offline mode
const memoryPayments = new Map<string, CustomerPaymentRecord>();
const paymentIdempotency = new Map<string, string>();

export class PaymentSecurityError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function clearMemoryPaymentsForTests(): void {
  memoryPayments.clear();
  paymentIdempotency.clear();
}

/**
 * Builds a standardized NPCI UPI payment deep-link URI.
 */
export function buildUpiPaymentUri(amountInr: number, orderId: string, shopName = "PaisaBasket"): string {
  const note = `PaisaBasket order ${orderId} from ${shopName.slice(0, 20)}`;
  const params = new URLSearchParams({
    pa: PAISABASKET_UPI_ID,
    pn: PAISABASKET_PAYEE_NAME,
    am: amountInr.toFixed(2),
    cu: "INR",
    tn: note,
  });
  return `upi://pay?${params.toString()}`;
}

/**
 * Builds app-specific intent URIs for Google Pay, PhonePe, and Paytm.
 */
export function buildAppSpecificUpiLinks(amountInr: number, orderId: string, shopName = "PaisaBasket") {
  const standardUri = buildUpiPaymentUri(amountInr, orderId, shopName);
  return {
    upi: standardUri,
    gpay: standardUri,
    phonepe: standardUri.replace("upi://", "phonepe://"),
    paytm: standardUri.replace("upi://", "paytmmp://"),
  };
}

/**
 * Generates a unique, human-readable secure Order ID.
 */
export function generateOrderId(): string {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randomPart = Math.random().toString(36).substring(2, 7).toUpperCase();
  return `PB-${dateStr}-${randomPart}`;
}

/**
 * Creates and registers a new pending payment order.
 */
export async function createPaymentOrder(
  req: CreateOrderRequest,
  userId?: string | null
): Promise<CustomerPaymentRecord> {
  const orderId = generateOrderId();
  const now = new Date().toISOString();

  const record: CustomerPaymentRecord = {
    id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `ord-${Date.now()}`,
    orderId,
    userId: userId ?? null,
    shopId: req.shopId,
    shopName: req.shopName,
    amountPaise: req.amountPaise,
    amountInr: req.amountPaise / 100,
    paymentMethod: "upi_qr",
    upiId: PAISABASKET_UPI_ID,
    payerIdentifier: null,
    transactionRef: null,
    status: "pending",
    items: req.items,
    customerName: req.customerName ?? null,
    customerPhone: req.customerPhone ?? null,
    customerNote: null,
    createdAt: now,
    verifiedAt: null,
    verifiedBy: null,
  };

  memoryPayments.set(orderId, record);

  if (hasSupabaseConfig()) {
    try {
      const supabase = await createClient();
      await supabase.from("customer_payments").insert({
        order_id: record.orderId,
        user_id: record.userId,
        shop_id: record.shopId,
        shop_name: record.shopName,
        amount_paise: record.amountPaise,
        payment_method: record.paymentMethod,
        upi_id: record.upiId,
        status: record.status,
        items: record.items,
        customer_name: record.customerName,
        customer_phone: record.customerPhone,
      });
    } catch (err) {
      console.warn("Could not persist payment order to Supabase, stored in local memory:", err);
    }
  }

  return record;
}

/**
 * Records customer payment submission (e.g. UPI UTR number, Paytm Order ID, Card ref).
 */
export async function submitPaymentDetails(
  req: SubmitPaymentRequest,
  userId?: string | null
): Promise<CustomerPaymentRecord> {
  const existing = memoryPayments.get(req.orderId);
  if (existing && existing.userId && (!userId || existing.userId !== userId)) {
    throw new PaymentSecurityError(
      "FORBIDDEN",
      "You are not authorized to update another user's payment.",
      403,
    );
  }
  const now = new Date().toISOString();

  const updated: CustomerPaymentRecord = existing
    ? {
        ...existing,
        paymentMethod: req.paymentMethod,
        payerIdentifier: req.payerIdentifier ?? existing.payerIdentifier,
        transactionRef: req.transactionRef,
        customerName: req.customerName ?? existing.customerName,
        customerPhone: req.customerPhone ?? existing.customerPhone,
        customerNote: req.customerNote ?? existing.customerNote,
        amountPaise: existing.amountPaise || (req.amountPaise ?? 0),
        amountInr: (existing.amountPaise || (req.amountPaise ?? 0)) / 100,
        shopId: existing.shopId || (req.shopId ?? "shop-a"),
        shopName: existing.shopName || (req.shopName ?? "PaisaBasket Grocery Store"),
        items: existing.items?.length ? existing.items : (req.items ?? []),
        status: "pending",
      }
    : {
        id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `ord-${Date.now()}`,
        orderId: req.orderId,
        userId: userId ?? null,
        shopId: req.shopId ?? "shop-a",
        shopName: req.shopName ?? "PaisaBasket Grocery Store",
        amountPaise: req.amountPaise ?? 0,
        amountInr: (req.amountPaise ?? 0) / 100,
        paymentMethod: req.paymentMethod,
        upiId: PAISABASKET_UPI_ID,
        payerIdentifier: req.payerIdentifier ?? null,
        transactionRef: req.transactionRef,
        status: "pending",
        items: req.items ?? [],
        customerName: req.customerName ?? null,
        customerPhone: req.customerPhone ?? null,
        customerNote: req.customerNote ?? null,
        createdAt: now,
        verifiedAt: null,
        verifiedBy: null,
      };

  memoryPayments.set(req.orderId, updated);

  if (hasSupabaseConfig()) {
    try {
      const supabase = await createClient();
      const { data: existingRow } = await supabase
        .from("customer_payments")
        .select("order_id, user_id")
        .eq("order_id", req.orderId)
        .maybeSingle();

      if (existingRow) {
        if (existingRow.user_id && (!userId || existingRow.user_id !== userId)) {
          throw new PaymentSecurityError(
            "FORBIDDEN",
            "You are not authorized to update another user's payment.",
            403,
          );
        }
        await supabase
          .from("customer_payments")
          .update({
            payment_method: updated.paymentMethod,
            payer_identifier: updated.payerIdentifier,
            transaction_ref: updated.transactionRef,
            customer_name: updated.customerName,
            customer_phone: updated.customerPhone,
            customer_note: updated.customerNote,
            status: "pending",
          })
          .eq("order_id", req.orderId)
          .eq("user_id", userId ?? "");
      } else {
        await supabase.from("customer_payments").insert({
          order_id: updated.orderId,
          user_id: updated.userId,
          shop_id: updated.shopId,
          shop_name: updated.shopName,
          amount_paise: updated.amountPaise,
          payment_method: updated.paymentMethod,
          upi_id: updated.upiId,
          payer_identifier: updated.payerIdentifier,
          transaction_ref: updated.transactionRef,
          status: "pending",
          items: updated.items,
          customer_name: updated.customerName,
          customer_phone: updated.customerPhone,
          customer_note: updated.customerNote,
        });
      }
    } catch (err) {
      if (err instanceof PaymentSecurityError) throw err;
      console.warn("Could not update payment in Supabase:", err);
    }
  }

  return updated;
}

/**
 * Strictly restricted to Merchants and Admins.
 * Returns full customer payment records including sensitive Paytm, phone, and UTR details.
 */
export async function getMerchantPayments(shopId?: string): Promise<CustomerPaymentRecord[]> {
  if (hasSupabaseConfig()) {
    try {
      const supabase = await createClient();
      let query = supabase
        .from("customer_payments")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      if (shopId) {
        query = query.eq("shop_id", shopId);
      }

      const { data, error } = await query;
      if (!error && data && data.length > 0) {
        return data.map((d) => ({
          id: d.id,
          orderId: d.order_id,
          userId: d.user_id,
          shopId: d.shop_id,
          shopName: d.shop_name,
          amountPaise: Number(d.amount_paise),
          amountInr: Number(d.amount_paise) / 100,
          paymentMethod: d.payment_method,
          upiId: d.upi_id,
          payerIdentifier: d.payer_identifier,
          transactionRef: d.transaction_ref,
          status: d.status,
          items: d.items ?? [],
          customerName: d.customer_name,
          customerPhone: d.customer_phone,
          customerNote: d.customer_note,
          createdAt: d.created_at,
          verifiedAt: d.verified_at,
          verifiedBy: d.verified_by,
        }));
      }
    } catch (err) {
      console.warn("Could not fetch merchant payments from Supabase, returning memory records:", err);
    }
  }

  const records = Array.from(memoryPayments.values());
  return records
    .filter((r) => !shopId || r.shopId === shopId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/**
 * Merchant / Admin verifies or rejects a customer payment.
 */
export async function verifyPaymentStatus(
  orderId: string,
  action: "verify" | "reject",
  verifiedByUserId?: string
): Promise<CustomerPaymentRecord | null> {
  const status = action === "verify" ? "verified" : "failed";
  const now = new Date().toISOString();

  const record = memoryPayments.get(orderId);
  if (record) {
    record.status = status;
    record.verifiedAt = now;
    record.verifiedBy = verifiedByUserId ?? "merchant-admin";
    memoryPayments.set(orderId, record);
  }

  if (hasSupabaseConfig()) {
    try {
      const supabase = await createClient();
      await supabase
        .from("customer_payments")
        .update({
          status,
          verified_at: now,
          verified_by: verifiedByUserId ?? null,
        })
        .eq("order_id", orderId);
    } catch (err) {
      console.warn("Could not update verification status in Supabase:", err);
    }
  }

  return record ?? null;
}

/**
 * Public Sanitizer: Hides sensitive Paytm, phone, and banking references from public users.
 * Only order status, amount, store, and masked UTR are displayed to customer.
 */
export function sanitizeReceiptForPublic(record: CustomerPaymentRecord): PublicPaymentReceipt {
  const maskedRef = record.transactionRef
    ? record.transactionRef.length > 4
      ? `••••••••${record.transactionRef.slice(-4)}`
      : "••••"
    : null;

  return {
    orderId: record.orderId,
    shopId: record.shopId,
    shopName: record.shopName,
    amountPaise: record.amountPaise,
    amountInr: record.amountInr,
    paymentMethod: record.paymentMethod,
    status: record.status,
    upiId: record.upiId,
    createdAt: record.createdAt,
    items: record.items,
    maskedPayerRef: maskedRef,
  };
}
