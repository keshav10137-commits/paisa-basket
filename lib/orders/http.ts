import { NextResponse } from "next/server";
import { CartError } from "../cart/types";
import { OrderError } from "./types";

export function orderAuthError(status: "unauthorized" | "unconfigured") {
  return NextResponse.json(
    {
      error: {
        code: status === "unauthorized" ? "UNAUTHORIZED" : "SUPABASE_UNCONFIGURED",
        message: status === "unauthorized" ? "Sign in to access checkout and orders." : "Supabase is not configured.",
      },
    },
    { status: status === "unauthorized" ? 401 : 503, headers: { "Cache-Control": "no-store" } },
  );
}

export function orderErrorResponse(err: unknown) {
  if (err instanceof OrderError) {
    return NextResponse.json(
      { error: { code: err.code, message: err.message, details: err.details } },
      { status: err.status, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (err instanceof CartError) {
    return NextResponse.json(
      { error: { code: err.code, message: err.message, details: err.details } },
      { status: err.status, headers: { "Cache-Control": "no-store" } },
    );
  }
  console.error("Order route error:", err);
  return NextResponse.json(
    { error: { code: "ORDER_FAILED", message: "Unable to complete order request." } },
    { status: 500, headers: { "Cache-Control": "no-store" } },
  );
}
