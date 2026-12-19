export const PAISABASKET_UPI_ID = "9344830153@ptaxis";
export const PAISABASKET_PAYEE_NAME = "PaisaBasket Grocery Orders";
export const PAISABASKET_QR_IMAGE = "/upi-qr-code.png";

export type PaymentMethod =
  | "upi_qr"
  | "gpay"
  | "phonepe"
  | "paytm"
  | "razorpay"
  | "card"
  | "netbanking";

export type PaymentStatus = "pending" | "verified" | "failed" | "cancelled";

export interface OrderItem {
  productId: string;
  name: string;
  quantity: number;
  unit?: string;
  pricePaise: number;
  totalPaise?: number;
}

export interface CustomerPaymentRecord {
  id: string;
  orderId: string;
  userId?: string | null;
  shopId: string;
  shopName: string;
  amountPaise: number;
  amountInr: number;
  paymentMethod: PaymentMethod;
  upiId: string;
  // Sensitive customer and bank details (Restricted: ONLY Admin and Merchants can access)
  payerIdentifier?: string | null; // Customer UPI ID, Paytm phone, or card last 4
  transactionRef?: string | null; // UTR, Paytm Txn ID, or Razorpay payment ID
  status: PaymentStatus;
  items: OrderItem[];
  customerName?: string | null;
  customerPhone?: string | null;
  customerNote?: string | null;
  createdAt: string;
  verifiedAt?: string | null;
  verifiedBy?: string | null;
}

export interface PublicPaymentReceipt {
  orderId: string;
  shopId: string;
  shopName: string;
  amountPaise: number;
  amountInr: number;
  paymentMethod: PaymentMethod;
  status: PaymentStatus;
  upiId: string;
  createdAt: string;
  items: OrderItem[];
  maskedPayerRef?: string | null;
}

export interface CreateOrderRequest {
  shopId: string;
  shopName: string;
  amountPaise: number;
  items: OrderItem[];
  customerName?: string;
  customerPhone?: string;
}

export interface SubmitPaymentRequest {
  orderId: string;
  paymentMethod: PaymentMethod;
  payerIdentifier?: string; // UPI ID, Paytm number, Card last 4
  transactionRef: string; // 12-digit UTR, Paytm Order Ref, or Gateway Payment ID
  customerName?: string;
  customerPhone?: string;
  customerNote?: string;
  shopId?: string;
  shopName?: string;
  amountPaise?: number;
  items?: OrderItem[];
}

export interface VerifyPaymentRequest {
  orderId: string;
  action: "verify" | "reject";
  adminNote?: string;
}
