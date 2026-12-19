import type { SupabaseClient } from "@supabase/supabase-js";
import { getValidatedCart } from "../cart/service";
import { deliverOutboxById, normalizeOutboxRow, processOutboxRecord } from "../email/resend";
import { buildOrderEmailSubject } from "../email/templates";
import { dispatchToN8n } from "../automation/n8n";
import { checkRateLimit } from "../security/rate-limit";
import type { PaymentMethod } from "../types";
import {
  OrderError,
  type CheckoutInput,
  type DeliveryAddress,
  type EmailOutboxRecord,
  type GroceryOrderItemRecord,
  type GroceryOrderRecord,
  type GroceryOrderStatus,
  type GroceryOrderStatusHistoryRecord,
  type OrderEmailTemplateData,
} from "./types";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function generateOrderNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  return `PBO-${datePart}-${rand}`;
}

export function parseCheckoutPayload(raw: unknown): CheckoutInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new OrderError("INVALID_REQUEST", "Checkout request must be a JSON object.", 400);
  }
  const body = raw as Record<string, unknown>;

  if (body.confirmed !== true) {
    throw new OrderError(
      "CONFIRMATION_REQUIRED",
      "Explicit customer confirmation (confirmed: true) is required before placing an order.",
      400,
    );
  }

  const idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
  if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
    throw new OrderError(
      "INVALID_REQUEST",
      "A unique idempotencyKey (8–128 characters) is required to prevent duplicate submissions.",
      400,
    );
  }

  const paymentMethod: PaymentMethod =
    body.paymentMethod === "card" || body.paymentMethod === "cash" || body.paymentMethod === "upi"
      ? body.paymentMethod
      : (() => {
          throw new OrderError("INVALID_REQUEST", "Payment method must be upi, card, or cash.", 400);
        })();

  const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
  if (customerName.length < 2 || customerName.length > 100) {
    throw new OrderError("INVALID_REQUEST", "Enter a valid customer name (2–100 characters).", 400);
  }

  const customerEmail = typeof body.customerEmail === "string" ? body.customerEmail.trim() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail) || customerEmail.length > 200) {
    throw new OrderError("INVALID_REQUEST", "Enter a valid email address for order updates.", 400);
  }

  const phoneDigits = typeof body.customerPhone === "string" ? body.customerPhone.replace(/\D/g, "") : "";
  if (phoneDigits.length < 10 || phoneDigits.length > 15) {
    throw new OrderError("INVALID_REQUEST", "Enter a valid 10-digit mobile number.", 400);
  }

  const rawAddr = body.deliveryAddress;
  if (!rawAddr || typeof rawAddr !== "object" || Array.isArray(rawAddr)) {
    throw new OrderError("INVALID_REQUEST", "Delivery address is required.", 400);
  }
  const addr = rawAddr as Record<string, unknown>;
  const line1 = typeof addr.line1 === "string" ? addr.line1.trim() : "";
  const line2 = typeof addr.line2 === "string" ? addr.line2.trim().slice(0, 200) : undefined;
  const city = typeof addr.city === "string" ? addr.city.trim() : "Bengaluru";
  const pincode = typeof addr.pincode === "string" ? addr.pincode.trim() : "";
  const landmark = typeof addr.landmark === "string" ? addr.landmark.trim().slice(0, 120) : undefined;

  if (line1.length < 5 || line1.length > 200) {
    throw new OrderError("INVALID_REQUEST", "Enter a complete street / apartment address (5–200 chars).", 400);
  }
  if (city.length < 2 || city.length > 80) {
    throw new OrderError("INVALID_REQUEST", "Enter a valid city name.", 400);
  }
  if (!/^\d{6}$/.test(pincode)) {
    throw new OrderError("INVALID_REQUEST", "Enter a valid 6-digit pincode.", 400);
  }

  const deliveryAddress: DeliveryAddress = {
    line1,
    ...(line2 ? { line2 } : {}),
    city,
    pincode,
    ...(landmark ? { landmark } : {}),
  };

  return {
    confirmed: true,
    idempotencyKey,
    paymentMethod,
    upiOfferEligible: body.upiOfferEligible !== false,
    customerName,
    customerEmail,
    customerPhone: phoneDigits,
    deliveryAddress,
    notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 240) : undefined,
    paymentReference: typeof body.paymentReference === "string" ? body.paymentReference.trim().slice(0, 120) : undefined,
  };
}

function normalizeOrderItemRow(row: Record<string, unknown>): GroceryOrderItemRecord {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    productId: String(row.product_id),
    offerId: String(row.offer_id),
    productName: String(row.product_name),
    unit: row.unit as GroceryOrderItemRecord["unit"],
    packageQuantity: Number(row.package_quantity),
    quantity: Number(row.quantity),
    unitPricePaise: Number(row.unit_price_paise),
    lineTotalPaise: Number(row.line_total_paise),
    imageUrl: (row.image_url as string | null) ?? null,
  };
}

function normalizeHistoryRow(row: Record<string, unknown>): GroceryOrderStatusHistoryRecord {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    status: String(row.status),
    note: (row.note as string | null) ?? null,
    recordedAt: String(row.recorded_at),
  };
}

function normalizeOrderRow(
  row: Record<string, unknown>,
  items: GroceryOrderItemRecord[] = [],
  statusHistory?: GroceryOrderStatusHistoryRecord[],
  emailDeliveries?: EmailOutboxRecord[],
): GroceryOrderRecord {
  return {
    id: String(row.id),
    orderNumber: String(row.order_number),
    userId: String(row.user_id),
    idempotencyKey: String(row.idempotency_key),
    retailerId: String(row.retailer_id),
    retailerName: String(row.retailer_name),
    status: row.status as GroceryOrderStatus,
    paymentMethod: row.payment_method as PaymentMethod,
    paymentStatus: row.payment_status as GroceryOrderRecord["paymentStatus"],
    paymentReference: (row.payment_reference as string | null) ?? null,
    subtotalPaise: Number(row.subtotal_paise),
    discountPaise: Number(row.discount_paise),
    deliveryFeePaise: Number(row.delivery_fee_paise),
    totalPaise: Number(row.total_paise),
    appliedDiscountId: (row.applied_discount_id as string | null) ?? null,
    customerName: String(row.customer_name),
    customerEmail: String(row.customer_email),
    customerPhone: String(row.customer_phone),
    deliveryAddress: (row.delivery_address ?? {}) as DeliveryAddress,
    notes: (row.notes as string | null) ?? null,
    confirmedByUserAt: String(row.confirmed_by_user_at),
    cancelledAt: (row.cancelled_at as string | null) ?? null,
    cancellationReason: (row.cancellation_reason as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    items,
    ...(statusHistory ? { statusHistory } : {}),
    ...(emailDeliveries ? { emailDeliveries } : {}),
  };
}

function toEmailTemplateData(
  order: Pick<
    GroceryOrderRecord,
    | "orderNumber"
    | "retailerName"
    | "customerName"
    | "status"
    | "paymentMethod"
    | "paymentStatus"
    | "paymentReference"
    | "subtotalPaise"
    | "discountPaise"
    | "deliveryFeePaise"
    | "totalPaise"
    | "items"
  >,
  extra?: { statusNote?: string | null; cancellationReason?: string | null },
): OrderEmailTemplateData {
  return {
    orderNumber: order.orderNumber,
    retailerName: order.retailerName,
    customerName: order.customerName,
    status: order.status,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    paymentReference: order.paymentReference,
    subtotalPaise: order.subtotalPaise,
    discountPaise: order.discountPaise,
    deliveryFeePaise: order.deliveryFeePaise,
    totalPaise: order.totalPaise,
    items: order.items.map((item) => ({
      productName: item.productName,
      packageQuantity: item.packageQuantity,
      unit: item.unit,
      quantity: item.quantity,
      unitPricePaise: item.unitPricePaise,
      lineTotalPaise: item.lineTotalPaise,
    })),
    ...(extra?.statusNote ? { statusNote: extra.statusNote } : {}),
    ...(extra?.cancellationReason ? { cancellationReason: extra.cancellationReason } : {}),
  };
}

export async function placeGroceryOrder(
  supabase: SupabaseClient,
  userId: string,
  rawPayload: unknown,
): Promise<{ order: GroceryOrderRecord; emailDelivery: EmailOutboxRecord | null }> {
  const rl = checkRateLimit(`checkout:${userId}`, 10, 60_000);
  if (!rl.allowed) {
    throw new OrderError(
      "RATE_LIMITED",
      `Too many checkout attempts. Please wait ${rl.retryAfterSeconds}s and try again.`,
      429,
      { retryAfterSeconds: rl.retryAfterSeconds },
    );
  }

  const input = parseCheckoutPayload(rawPayload);

  // Duplicate submission check before validation/transaction
  const { data: existingOrder } = await supabase
    .from("grocery_orders")
    .select("*")
    .eq("user_id", userId)
    .eq("idempotency_key", input.idempotencyKey)
    .maybeSingle();

  if (existingOrder) {
    throw new OrderError(
      "DUPLICATE_ORDER",
      "This order confirmation has already been submitted.",
      409,
      { existingOrderId: existingOrder.id, orderNumber: existingOrder.order_number },
    );
  }

  // Authoritative backend cart & price validation (never trusts frontend prices)
  const validatedCart = await getValidatedCart(
    supabase,
    userId,
    input.paymentMethod,
    input.upiOfferEligible,
  );

  if (!validatedCart.retailerId || !validatedCart.retailerName || validatedCart.items.length === 0) {
    throw new OrderError("CART_EMPTY", "Your cart is empty. Add items before checking out.", 422);
  }
  if (validatedCart.hasUnavailableItems) {
    throw new OrderError(
      "ITEMS_UNAVAILABLE",
      "One or more items in your cart are out of stock or expired. Remove them before placing your order.",
      422,
    );
  }
  if (!validatedCart.minimumOrderMet) {
    throw new OrderError(
      "MINIMUM_ORDER_NOT_MET",
      `Minimum order for ${validatedCart.retailerName} is ₹${(validatedCart.minimumOrderPaise / 100).toFixed(0)}.`,
      422,
    );
  }

  const orderNumber = generateOrderNumber();
  const initialStatus: GroceryOrderStatus =
    input.paymentMethod === "cash" ? "confirmed" : "pending_confirmation";
  const paymentStatus = input.paymentMethod === "cash" ? "not_required" : "pending";

  const orderItemsPayload = validatedCart.items.map((item) => ({
    productId: item.productId,
    offerId: item.offerId,
    productName: item.productName,
    unit: item.unit,
    packageQuantity: item.packageQuantity,
    quantity: item.quantity,
    unitPricePaise: item.currentUnitPricePaise,
    lineTotalPaise: item.lineTotalPaise,
    imageUrl: item.imageUrl,
  }));

  const emailPayload: OrderEmailTemplateData = {
    orderNumber,
    retailerName: validatedCart.retailerName,
    customerName: input.customerName,
    status: initialStatus,
    paymentMethod: input.paymentMethod,
    paymentStatus,
    paymentReference: input.paymentReference ?? null,
    subtotalPaise: validatedCart.subtotalPaise,
    discountPaise: validatedCart.discountPaise,
    deliveryFeePaise: validatedCart.deliveryFeePaise,
    totalPaise: validatedCart.finalTotalPaise,
    items: orderItemsPayload.map((item) => ({
      productName: item.productName,
      packageQuantity: item.packageQuantity,
      unit: item.unit,
      quantity: item.quantity,
      unitPricePaise: item.unitPricePaise,
      lineTotalPaise: item.lineTotalPaise,
    })),
  };
  const emailSubject = buildOrderEmailSubject("order_confirmation", emailPayload);

  const { data: txResult, error: txError } = await supabase.rpc("place_grocery_order_tx", {
    p_order_number: orderNumber,
    p_idempotency_key: input.idempotencyKey,
    p_retailer_id: validatedCart.retailerId,
    p_retailer_name: validatedCart.retailerName,
    p_payment_method: input.paymentMethod,
    p_payment_status: paymentStatus,
    p_payment_reference: input.paymentReference ?? null,
    p_subtotal_paise: validatedCart.subtotalPaise,
    p_discount_paise: validatedCart.discountPaise,
    p_delivery_fee_paise: validatedCart.deliveryFeePaise,
    p_total_paise: validatedCart.finalTotalPaise,
    p_applied_discount_id: validatedCart.appliedDiscountId,
    p_customer_name: input.customerName,
    p_customer_email: input.customerEmail,
    p_customer_phone: input.customerPhone,
    p_delivery_address: input.deliveryAddress,
    p_notes: input.notes ?? null,
    p_items: orderItemsPayload,
    p_email_subject: emailSubject,
    p_email_payload: emailPayload,
  });

  if (txError || !txResult) {
    if (txError?.code === "23505" || txError?.message?.includes("duplicate key")) {
      throw new OrderError("DUPLICATE_ORDER", "This order confirmation has already been submitted.", 409);
    }
    throw new OrderError("ORDER_FAILED", txError?.message ?? "Failed to create order.", 500);
  }

  const outboxId = (txResult as { outboxId?: string }).outboxId ?? null;
  const orderId = (txResult as { orderId?: string }).orderId;
  if (!orderId) {
    throw new OrderError("ORDER_FAILED", "Order transaction did not return an order ID.", 500);
  }

  // Deliver confirmation email AFTER successful order creation; failure does not roll back or fail the order.
  const emailDelivery = await deliverOutboxById(supabase, userId, outboxId);
  const order = await getGroceryOrderDetail(supabase, userId, orderId);

  await dispatchToN8n({
    eventId: `order.created:${order.id}`,
    eventType: "order.created",
    webhookPath: "/order-status",
    userId,
    orderId: order.id,
    payload: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      retailerId: order.retailerId,
      status: order.status,
      totalPaise: order.totalPaise,
    },
  }).catch(() => {});

  return { order, emailDelivery };
}

export async function listGroceryOrders(
  supabase: SupabaseClient,
  userId: string,
): Promise<GroceryOrderRecord[]> {
  const { data: orders, error } = await supabase
    .from("grocery_orders")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    throw new OrderError("ORDER_FAILED", "Unable to load order history.", 503);
  }
  if (!orders || orders.length === 0) return [];

  const orderIds = orders.map((o) => String((o as Record<string, unknown>).id));
  const [{ data: items }, { data: outboxRows }] = await Promise.all([
    supabase.from("grocery_order_items").select("*").in("order_id", orderIds),
    supabase.from("email_outbox").select("*").in("order_id", orderIds).order("created_at", { ascending: false }),
  ]);

  const itemsByOrder = new Map<string, GroceryOrderItemRecord[]>();
  for (const row of items ?? []) {
    const normalized = normalizeOrderItemRow(row as Record<string, unknown>);
    const list = itemsByOrder.get(normalized.orderId) ?? [];
    list.push(normalized);
    itemsByOrder.set(normalized.orderId, list);
  }

  const emailsByOrder = new Map<string, EmailOutboxRecord[]>();
  for (const row of outboxRows ?? []) {
    const normalized = normalizeOutboxRow(row as Record<string, unknown>);
    const list = emailsByOrder.get(normalized.orderId) ?? [];
    list.push(normalized);
    emailsByOrder.set(normalized.orderId, list);
  }

  return orders.map((row) => {
    const rec = row as Record<string, unknown>;
    const id = String(rec.id);
    return normalizeOrderRow(rec, itemsByOrder.get(id) ?? [], undefined, emailsByOrder.get(id) ?? []);
  });
}

export async function getGroceryOrderDetail(
  supabase: SupabaseClient,
  userId: string,
  orderId: string,
): Promise<GroceryOrderRecord> {
  if (!UUID_REGEX.test(orderId)) {
    throw new OrderError("ORDER_NOT_FOUND", "Order not found.", 404);
  }

  const { data: order, error } = await supabase
    .from("grocery_orders")
    .select("*")
    .eq("id", orderId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw new OrderError("ORDER_FAILED", "Could not fetch order details.", 503);
  }
  if (!order) {
    throw new OrderError("ORDER_NOT_FOUND", "Order not found.", 404);
  }

  const [{ data: items }, { data: history }, { data: outbox }] = await Promise.all([
    supabase.from("grocery_order_items").select("*").eq("order_id", orderId),
    supabase
      .from("grocery_order_status_history")
      .select("*")
      .eq("order_id", orderId)
      .order("recorded_at", { ascending: false }),
    supabase
      .from("email_outbox")
      .select("*")
      .eq("order_id", orderId)
      .order("created_at", { ascending: false }),
  ]);

  return normalizeOrderRow(
    order as Record<string, unknown>,
    (items ?? []).map((r) => normalizeOrderItemRow(r as Record<string, unknown>)),
    (history ?? []).map((r) => normalizeHistoryRow(r as Record<string, unknown>)),
    (outbox ?? []).map((r) => normalizeOutboxRow(r as Record<string, unknown>)),
  );
}

export async function cancelGroceryOrder(
  supabase: SupabaseClient,
  userId: string,
  orderId: string,
  reason?: string,
): Promise<{ order: GroceryOrderRecord; emailDelivery: EmailOutboxRecord | null }> {
  const existing = await getGroceryOrderDetail(supabase, userId, orderId);
  if (existing.status !== "pending_confirmation" && existing.status !== "confirmed") {
    throw new OrderError(
      "INVALID_STATUS_TRANSITION",
      `Orders in "${existing.status}" status cannot be cancelled.`,
      409,
    );
  }

  const cleanReason = (reason ?? "Cancelled by customer").trim().slice(0, 200) || "Cancelled by customer";
  const emailPayload = toEmailTemplateData(
    { ...existing, status: "cancelled" },
    { cancellationReason: cleanReason },
  );
  const emailSubject = buildOrderEmailSubject("order_cancellation", emailPayload);

  const { data: txResult, error: txError } = await supabase.rpc("cancel_grocery_order_tx", {
    p_order_id: orderId,
    p_reason: cleanReason,
    p_email_subject: emailSubject,
    p_email_payload: emailPayload,
  });

  if (txError || !txResult) {
    throw new OrderError(
      txError?.message?.includes("cannot be cancelled") ? "INVALID_STATUS_TRANSITION" : "ORDER_FAILED",
      txError?.message ?? "Unable to cancel order.",
      txError?.message?.includes("cannot be cancelled") ? 409 : 500,
    );
  }

  const outboxId = (txResult as { outboxId?: string | null }).outboxId ?? null;
  const emailDelivery = await deliverOutboxById(supabase, userId, outboxId);
  const order = await getGroceryOrderDetail(supabase, userId, orderId);

  await dispatchToN8n({
    eventId: `order.cancelled:${order.id}`,
    eventType: "order.cancelled",
    webhookPath: "/order-status",
    userId,
    orderId: order.id,
    payload: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      retailerId: order.retailerId,
      status: order.status,
    },
  }).catch(() => {});

  return { order, emailDelivery };
}

const ALLOWED_PROGRESSION: Record<GroceryOrderStatus, GroceryOrderStatus[]> = {
  pending_confirmation: ["confirmed", "preparing", "out_for_delivery", "delivered"],
  confirmed: ["preparing", "out_for_delivery", "delivered"],
  preparing: ["out_for_delivery", "delivered"],
  out_for_delivery: ["delivered"],
  delivered: [],
  cancelled: [],
};

export async function updateGroceryOrderStatus(
  supabase: SupabaseClient,
  userId: string,
  orderId: string,
  nextStatus: GroceryOrderStatus,
  note?: string,
): Promise<{ order: GroceryOrderRecord; emailDelivery: EmailOutboxRecord | null }> {
  const existing = await getGroceryOrderDetail(supabase, userId, orderId);
  if (existing.status === nextStatus) {
    return { order: existing, emailDelivery: null };
  }
  if (!ALLOWED_PROGRESSION[existing.status]?.includes(nextStatus)) {
    throw new OrderError(
      "INVALID_STATUS_TRANSITION",
      `Cannot transition order from "${existing.status}" to "${nextStatus}".`,
      409,
    );
  }

  const statusNote = note?.trim().slice(0, 200) || `Order status updated to ${nextStatus}.`;
  const emailPayload = toEmailTemplateData(
    { ...existing, status: nextStatus },
    { statusNote },
  );
  const emailSubject = buildOrderEmailSubject("order_status_update", emailPayload);

  const { data: txResult, error: txError } = await supabase.rpc("update_grocery_order_status_tx", {
    p_order_id: orderId,
    p_new_status: nextStatus,
    p_note: statusNote,
    p_email_subject: emailSubject,
    p_email_payload: emailPayload,
  });

  if (txError || !txResult) {
    throw new OrderError("ORDER_FAILED", txError?.message ?? "Unable to update order status.", 500);
  }

  const outboxId = (txResult as { outboxId?: string | null }).outboxId ?? null;
  const emailDelivery = await deliverOutboxById(supabase, userId, outboxId);
  const order = await getGroceryOrderDetail(supabase, userId, orderId);

  await dispatchToN8n({
    eventId: `order.${nextStatus}:${order.id}`,
    eventType: `order.${nextStatus}`,
    webhookPath: "/order-status",
    userId,
    orderId: order.id,
    payload: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      retailerId: order.retailerId,
      status: order.status,
    },
  }).catch(() => {});

  return { order, emailDelivery };
}

export async function confirmGroceryOrderPayment(
  supabase: SupabaseClient,
  userId: string,
  orderId: string,
  paymentReference: string,
): Promise<{ order: GroceryOrderRecord; emailDelivery: EmailOutboxRecord | null }> {
  const cleanRef = paymentReference.trim().slice(0, 120);
  if (cleanRef.length < 4) {
    throw new OrderError("INVALID_REQUEST", "A valid payment reference (min 4 characters) is required.", 400);
  }

  const existing = await getGroceryOrderDetail(supabase, userId, orderId);
  if (existing.status === "cancelled") {
    throw new OrderError("INVALID_STATUS_TRANSITION", "Cannot confirm payment on a cancelled order.", 409);
  }

  const nextStatus: GroceryOrderStatus =
    existing.status === "pending_confirmation" ? "confirmed" : existing.status;

  const emailPayload = toEmailTemplateData({
    ...existing,
    status: nextStatus,
    paymentStatus: "confirmed",
    paymentReference: cleanRef,
  });
  const emailSubject = buildOrderEmailSubject("payment_confirmation", emailPayload);

  const { data: txResult, error: txError } = await supabase.rpc("confirm_grocery_order_payment_tx", {
    p_order_id: orderId,
    p_payment_reference: cleanRef,
    p_email_subject: emailSubject,
    p_email_payload: emailPayload,
  });

  if (txError || !txResult) {
    throw new OrderError("ORDER_FAILED", txError?.message ?? "Unable to confirm order payment.", 500);
  }

  const outboxId = (txResult as { outboxId?: string | null }).outboxId ?? null;
  const emailDelivery = await deliverOutboxById(supabase, userId, outboxId);
  const order = await getGroceryOrderDetail(supabase, userId, orderId);
  return { order, emailDelivery };
}

export async function retryOrderEmails(
  supabase: SupabaseClient,
  userId: string,
  orderId: string,
): Promise<EmailOutboxRecord[]> {
  const rl = checkRateLimit(`email-retry:${userId}:${orderId}`, 5, 60_000);
  if (!rl.allowed) {
    throw new OrderError(
      "RATE_LIMITED",
      `Too many email retry requests. Wait ${rl.retryAfterSeconds}s before retrying.`,
      429,
      { retryAfterSeconds: rl.retryAfterSeconds },
    );
  }

  const order = await getGroceryOrderDetail(supabase, userId, orderId);
  const results: EmailOutboxRecord[] = [];
  for (const record of order.emailDeliveries ?? []) {
    if (record.status === "sent" || record.attempts >= record.maxAttempts) {
      results.push(record);
      continue;
    }
    const processed = await processOutboxRecord(supabase, userId, record, { forceRetry: true });
    results.push(processed);
  }
  return results;
}
