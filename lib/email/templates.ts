import type { EmailOutboxType, OrderEmailTemplateData } from "../orders/types";
import type { AppLocale } from "../../i18n/config";
import enMessages from "../../messages/en.json";
import hiMessages from "../../messages/hi.json";
import teMessages from "../../messages/te.json";
import taMessages from "../../messages/ta.json";
import knMessages from "../../messages/kn.json";
import mlMessages from "../../messages/ml.json";
import bnMessages from "../../messages/bn.json";
import mrMessages from "../../messages/mr.json";
import esMessages from "../../messages/es.json";
import frMessages from "../../messages/fr.json";
import deMessages from "../../messages/de.json";

const EMAIL_LOCALE_MESSAGES: Record<AppLocale, typeof enMessages> = {
  en: enMessages,
  hi: hiMessages,
  te: teMessages,
  ta: taMessages,
  kn: knMessages,
  ml: mlMessages,
  bn: bnMessages,
  mr: mrMessages,
  es: esMessages,
  fr: frMessages,
  de: deMessages,
};

function getLocalizedEmailText(
  locale: AppLocale,
  key: keyof typeof enMessages.emails,
  params?: Record<string, string>,
): string {
  const dict = EMAIL_LOCALE_MESSAGES[locale] ?? enMessages;
  let template = dict.emails?.[key] || enMessages.emails[key];
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      template = template.replaceAll(`{${k}}`, v);
    }
  }
  return template;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatInr(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

function formatPack(qty: number, unit: string): string {
  if (unit === "g" && qty >= 1000) return `${qty / 1000} kg`;
  if (unit === "ml" && qty >= 1000) return `${qty / 1000} L`;
  return `${qty} ${unit}`;
}

function statusLabel(status: string): string {
  return status
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

const TEMPLATE_META: Record<
  EmailOutboxType,
  {
    badge: string;
    heading: string;
    accentBg: string;
    accentFg: string;
    subjectPrefix: string;
  }
> = {
  order_confirmation: {
    badge: "Order Confirmed",
    heading: "Your grocery order has been placed",
    accentBg: "#dcfce7",
    accentFg: "#065f46",
    subjectPrefix: "Order Confirmed",
  },
  order_status_update: {
    badge: "Order Update",
    heading: "Your order status has been updated",
    accentBg: "#dbeafe",
    accentFg: "#1e40af",
    subjectPrefix: "Order Status Update",
  },
  order_cancellation: {
    badge: "Order Cancelled",
    heading: "Your grocery order has been cancelled",
    accentBg: "#fee2e2",
    accentFg: "#991b1b",
    subjectPrefix: "Order Cancelled",
  },
  payment_confirmation: {
    badge: "Payment Confirmed",
    heading: "Payment received for your grocery order",
    accentBg: "#d1fae5",
    accentFg: "#065f46",
    subjectPrefix: "Payment Confirmed",
  },
};

export function buildOrderEmailSubject(
  type: EmailOutboxType,
  data: OrderEmailTemplateData,
  locale: AppLocale = "en",
): string {
  if (locale !== "en") {
    const subjectKey = `${type}_subject` as keyof typeof enMessages.emails;
    return `${getLocalizedEmailText(locale, subjectKey, {
      orderNumber: data.orderNumber,
      retailerName: data.retailerName,
      status: statusLabel(data.status),
    })} · PaisaBasket`;
  }
  const meta = TEMPLATE_META[type];
  if (type === "order_status_update") {
    return `${meta.subjectPrefix}: ${data.orderNumber} (${statusLabel(data.status)}) · PaisaBasket`;
  }
  return `${meta.subjectPrefix}: ${data.orderNumber} · ${data.retailerName} · PaisaBasket`;
}

export function renderOrderEmail(
  type: EmailOutboxType,
  data: OrderEmailTemplateData,
  locale: AppLocale = "en",
): { subject: string; html: string; text: string } {
  const meta = TEMPLATE_META[type];
  const subject = buildOrderEmailSubject(type, data, locale);
  const localizedHeading =
    locale !== "en"
      ? getLocalizedEmailText(locale, `${type}_heading` as keyof typeof enMessages.emails)
      : meta.heading;
  const readableStatus = statusLabel(data.status);

  const itemRowsHtml = data.items
    .map(
      (item) => `
      <tr>
        <td style="padding:10px 0;border-bottom:1px solid #e5e7eb;color:#111827;font-size:14px;">
          <strong>${escapeHtml(item.productName)}</strong><br/>
          <span style="color:#6b7280;font-size:12px;">${escapeHtml(formatPack(item.packageQuantity, item.unit))} × ${item.quantity}</span>
        </td>
        <td align="right" style="padding:10px 0;border-bottom:1px solid #e5e7eb;color:#111827;font-size:14px;font-weight:600;white-space:nowrap;">
          ${escapeHtml(formatInr(item.lineTotalPaise))}
        </td>
      </tr>`,
    )
    .join("");

  const noteBlockHtml =
    type === "order_cancellation" && data.cancellationReason
      ? `<p style="margin:12px 0 0;padding:12px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;color:#991b1b;font-size:13px;"><strong>Cancellation reason:</strong> ${escapeHtml(data.cancellationReason)}</p>`
      : data.statusNote
        ? `<p style="margin:12px 0 0;padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;color:#334155;font-size:13px;"><strong>Update note:</strong> ${escapeHtml(data.statusNote)}</p>`
        : "";

  const paymentRefHtml =
    type === "payment_confirmation" && data.paymentReference
      ? `<p style="margin:8px 0 0;font-size:13px;color:#065f46;"><strong>Payment reference:</strong> ${escapeHtml(data.paymentReference)}</p>`
      : "";

  const html = `<!DOCTYPE html>
<html lang="${escapeHtml(locale)}">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1.0"/><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f7f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f7f5;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:16px;border:1px solid #e5e7eb;overflow:hidden;">
          <tr>
            <td style="padding:24px;background:#0d6e4e;color:#ffffff;">
              <div style="font-size:13px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.9;">PaisaBasket</div>
              <h1 style="margin:8px 0 0;font-size:22px;line-height:1.3;font-weight:700;">${escapeHtml(localizedHeading)}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              <p style="margin:0 0 14px;font-size:15px;color:#374151;">Hi ${escapeHtml(data.customerName)},</p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:14px;">
                <tr>
                  <td style="padding:10px 14px;font-size:13px;color:#4b5563;">
                    <div><strong>Order ID:</strong> ${escapeHtml(data.orderNumber)}</div>
                    <div style="margin-top:4px;"><strong>Retailer:</strong> ${escapeHtml(data.retailerName)}</div>
                    <div style="margin-top:4px;"><strong>Payment:</strong> ${escapeHtml(data.paymentMethod.toUpperCase())} (${escapeHtml(statusLabel(data.paymentStatus))})</div>
                  </td>
                  <td align="right" valign="top" style="padding:10px 14px;">
                    <span style="display:inline-block;padding:6px 12px;border-radius:999px;background:${meta.accentBg};color:${meta.accentFg};font-size:12px;font-weight:700;">
                      ${escapeHtml(readableStatus)}
                    </span>
                  </td>
                </tr>
              </table>
              ${noteBlockHtml}
              ${paymentRefHtml}
              <h2 style="margin:22px 0 8px;font-size:15px;color:#111827;">Order Items</h2>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                ${itemRowsHtml}
              </table>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:16px;">
                <tr>
                  <td style="padding:4px 0;font-size:14px;color:#4b5563;">Subtotal</td>
                  <td align="right" style="padding:4px 0;font-size:14px;color:#111827;">${escapeHtml(formatInr(data.subtotalPaise))}</td>
                </tr>
                <tr>
                  <td style="padding:4px 0;font-size:14px;color:#059669;">Discounts</td>
                  <td align="right" style="padding:4px 0;font-size:14px;color:#059669;">-${escapeHtml(formatInr(data.discountPaise))}</td>
                </tr>
                <tr>
                  <td style="padding:4px 0;font-size:14px;color:#4b5563;">Delivery Charges</td>
                  <td align="right" style="padding:4px 0;font-size:14px;color:#111827;">${escapeHtml(formatInr(data.deliveryFeePaise))}</td>
                </tr>
                <tr>
                  <td style="padding:12px 0 0;border-top:2px solid #e5e7eb;font-size:16px;font-weight:700;color:#111827;">Final Total</td>
                  <td align="right" style="padding:12px 0 0;border-top:2px solid #e5e7eb;font-size:18px;font-weight:800;color:#0d6e4e;">${escapeHtml(formatInr(data.totalPaise))}</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;">
              PaisaBasket · Whole-pack grocery comparison &amp; checkout
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textLines = [
    `PaisaBasket — ${meta.heading}`,
    `Order ID: ${data.orderNumber}`,
    `Retailer: ${data.retailerName}`,
    `Status: ${readableStatus}`,
    `Payment: ${data.paymentMethod.toUpperCase()} (${statusLabel(data.paymentStatus)})`,
    ...(data.statusNote ? [`Note: ${data.statusNote}`] : []),
    ...(data.cancellationReason ? [`Cancellation reason: ${data.cancellationReason}`] : []),
    "",
    "Items:",
    ...data.items.map(
      (i) => `- ${i.productName} (${formatPack(i.packageQuantity, i.unit)}) x ${i.quantity}: ${formatInr(i.lineTotalPaise)}`,
    ),
    "",
    `Subtotal: ${formatInr(data.subtotalPaise)}`,
    `Discounts: -${formatInr(data.discountPaise)}`,
    `Delivery Charges: ${formatInr(data.deliveryFeePaise)}`,
    `Final Total: ${formatInr(data.totalPaise)}`,
  ];

  return { subject, html, text: textLines.join("\n") };
}

export interface PriceDropEmailData {
  productName: string;
  retailerName: string;
  targetPricePaise: number;
  currentPricePaise: number;
  savingsPaise: number;
  compareUrl?: string;
}

export function renderPriceDropEmail(
  data: PriceDropEmailData,
  locale: AppLocale = "en",
): {
  subject: string;
  html: string;
  text: string;
} {
  const subject =
    locale !== "en"
      ? `${getLocalizedEmailText(locale, "price_drop_subject", { productName: data.productName })} · PaisaBasket`
      : `Price Drop Alert: ${data.productName} is now ${formatInr(data.currentPricePaise)} on ${data.retailerName}`;
  const compareUrl = data.compareUrl ?? "https://paisabasket.vercel.app/compare";

  const html = `<!doctype html>
<html lang="${escapeHtml(locale)}">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#f4f7f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f7f5;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:16px;border:1px solid #e5e7eb;overflow:hidden;">
          <tr>
            <td style="padding:24px;background:#0d6e4e;color:#ffffff;">
              <div style="font-size:13px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.9;">PaisaBasket Price Alert</div>
              <h1 style="margin:8px 0 0;font-size:22px;line-height:1.3;font-weight:700;">Price dropped on ${escapeHtml(data.productName)}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              <p style="margin:0 0 14px;font-size:15px;color:#374151;">Good news — ${escapeHtml(data.productName)} at <strong>${escapeHtml(data.retailerName)}</strong> matched your target price.</p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:14px;">
                <tr><td style="padding:6px 12px;font-size:14px;color:#4b5563;">Current Price</td><td align="right" style="padding:6px 12px;font-size:16px;font-weight:700;color:#0d6e4e;">${escapeHtml(formatInr(data.currentPricePaise))}</td></tr>
                <tr><td style="padding:6px 12px;font-size:14px;color:#4b5563;">Your Target Price</td><td align="right" style="padding:6px 12px;font-size:14px;color:#111827;">${escapeHtml(formatInr(data.targetPricePaise))}</td></tr>
                <tr><td style="padding:6px 12px;font-size:14px;color:#059669;">Estimated Savings</td><td align="right" style="padding:6px 12px;font-size:15px;font-weight:700;color:#059669;">${escapeHtml(formatInr(data.savingsPaise))}</td></tr>
              </table>
              <p style="margin:20px 0 0;"><a href="${escapeHtml(compareUrl)}" style="display:inline-block;padding:12px 20px;background:#0d6e4e;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;">Compare &amp; Order Now →</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `PaisaBasket Price Drop Alert: ${data.productName}`,
    `Retailer: ${data.retailerName}`,
    `Current Price: ${formatInr(data.currentPricePaise)}`,
    `Target Price: ${formatInr(data.targetPricePaise)}`,
    `Estimated Savings: ${formatInr(data.savingsPaise)}`,
    `Compare now: ${compareUrl}`,
  ].join("\n");

  return { subject, html, text };
}

export interface SavingsAlertEmailData {
  headline: string;
  retailerName: string;
  totalSavingsPaise: number;
  summaryText: string;
  compareUrl?: string;
}

export function renderSavingsAlertEmail(
  data: SavingsAlertEmailData,
  locale: AppLocale = "en",
): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = `PaisaBasket Savings Alert: Save ${formatInr(data.totalSavingsPaise)} on ${data.retailerName}`;
  const compareUrl = data.compareUrl ?? "https://paisabasket.vercel.app/savings";

  const html = `<!doctype html>
<html lang="${escapeHtml(locale)}">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#f4f7f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f7f5;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:16px;border:1px solid #e5e7eb;overflow:hidden;">
          <tr>
            <td style="padding:24px;background:#0d6e4e;color:#ffffff;">
              <div style="font-size:13px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.9;">PaisaBasket Smart Savings</div>
              <h1 style="margin:8px 0 0;font-size:22px;line-height:1.3;font-weight:700;">${escapeHtml(data.headline)}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              <p style="margin:0 0 14px;font-size:15px;color:#374151;">${escapeHtml(data.summaryText)}</p>
              <p style="margin:0 0 16px;font-size:16px;font-weight:700;color:#059669;">Potential Savings: ${escapeHtml(formatInr(data.totalSavingsPaise))}</p>
              <a href="${escapeHtml(compareUrl)}" style="display:inline-block;padding:12px 20px;background:#0d6e4e;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;">View Smart Savings →</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `PaisaBasket Smart Savings — ${data.headline}`,
    `Retailer: ${data.retailerName}`,
    `Potential Savings: ${formatInr(data.totalSavingsPaise)}`,
    data.summaryText,
    `View savings: ${compareUrl}`,
  ].join("\n");

  return { subject, html, text };
}
