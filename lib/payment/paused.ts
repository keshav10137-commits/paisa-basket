/** The comparison catalogue has no verified merchant-to-payee binding. */
export function paymentPaused(): Response {
  return Response.json({ error: { code: "PAYMENT_UNAVAILABLE", message: "Online payment is paused until merchant payees, provider checkout, and final price checks are verified. Do not send money based on a demo comparison." } }, { status: 503, headers: { "Cache-Control": "no-store" } });
}
