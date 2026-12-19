import type { PaymentMethod } from "../types";

export type GroceryOrderStatus =
  | "pending_confirmation"
  | "confirmed"
  | "preparing"
  | "out_for_delivery"
  | "delivered"
  | "cancelled";

export type GroceryPaymentStatus = "pending" | "confirmed" | "failed" | "not_required";

export type EmailOutboxType =
  | "order_confirmation"
  | "order_status_update"
  | "order_cancellation"
  | "payment_confirmation";

export type EmailOutboxStatus = "pending" | "sending" | "sent" | "failed";

export interface DeliveryAddress {
  line1: string;
  line2?: string;
  city: string;
  pincode: string;
  landmark?: string;
}

export interface CheckoutInput {
  confirmed: boolean;
  idempotencyKey: string;
  paymentMethod: PaymentMethod;
  upiOfferEligible: boolean;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  deliveryAddress: DeliveryAddress;
  notes?: string;
  paymentReference?: string;
}

export interface GroceryOrderItemRecord {
  id: string;
  orderId: string;
  productId: string;
  offerId: string;
  productName: string;
  unit: "g" | "ml" | "pcs";
  packageQuantity: number;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  imageUrl?: string | null;
}

export interface GroceryOrderStatusHistoryRecord {
  id: string;
  orderId: string;
  status: string;
  note: string | null;
  recordedAt: string;
}

export interface EmailOutboxRecord {
  id: string;
  orderId: string;
  emailType: EmailOutboxType;
  idempotencyKey: string;
  recipientEmail: string;
  subject: string;
  payload: OrderEmailTemplateData;
  status: EmailOutboxStatus;
  attempts: number;
  maxAttempts: number;
  providerMessageId: string | null;
  lastError: string | null;
  nextRetryAt: string | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GroceryOrderRecord {
  id: string;
  orderNumber: string;
  userId: string;
  idempotencyKey: string;
  retailerId: string;
  retailerName: string;
  status: GroceryOrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: GroceryPaymentStatus;
  paymentReference: string | null;
  subtotalPaise: number;
  discountPaise: number;
  deliveryFeePaise: number;
  totalPaise: number;
  appliedDiscountId: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  deliveryAddress: DeliveryAddress;
  notes: string | null;
  confirmedByUserAt: string;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
  items: GroceryOrderItemRecord[];
  statusHistory?: GroceryOrderStatusHistoryRecord[];
  emailDeliveries?: EmailOutboxRecord[];
}

export interface OrderEmailItemSummary {
  productName: string;
  packageQuantity: number;
  unit: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface OrderEmailTemplateData {
  orderNumber: string;
  retailerName: string;
  customerName: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  paymentReference?: string | null;
  subtotalPaise: number;
  discountPaise: number;
  deliveryFeePaise: number;
  totalPaise: number;
  items: OrderEmailItemSummary[];
  statusNote?: string | null;
  cancellationReason?: string | null;
}

export class OrderError extends Error {
  constructor(
    public readonly code:
      | "INVALID_REQUEST"
      | "CONFIRMATION_REQUIRED"
      | "CART_EMPTY"
      | "ITEMS_UNAVAILABLE"
      | "MINIMUM_ORDER_NOT_MET"
      | "DUPLICATE_ORDER"
      | "ORDER_NOT_FOUND"
      | "INVALID_STATUS_TRANSITION"
      | "RATE_LIMITED"
      | "ORDER_FAILED",
    message: string,
    public readonly status: number = 400,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "OrderError";
  }
}
