export function safeAuthNext(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/dashboard";
  if (value === "/dashboard" || value.startsWith("/dashboard?")) return value;
  if (/^\/live(?:\/[a-f0-9-]{36})?$/.test(value)) return value;
  if (value === "/merchant") return value;
  if (value === "/login/reset-password") return value;
  if (value === "/cart" || value === "/checkout") return value;
  if (/^\/orders(?:\/[a-f0-9-]{36})?$/.test(value)) return value;
  if (value === "/compare" || value.startsWith("/compare?")) return value;
  return "/dashboard";
}
