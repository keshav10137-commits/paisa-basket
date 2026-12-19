import {
  ExplainValidationError,
  generateGroqExplanation,
  validateComparisonResult,
} from "../../../lib/explain";
import { getClientIp } from "../../../lib/security/http-guards";
import { distributedRateLimit } from "../../../lib/security/redis";

export async function POST(request: Request): Promise<Response> {
  const rl = await distributedRateLimit(`explain:${getClientIp(request)}`, 40, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: { code: "RATE_LIMITED", message: "Too many explanation requests. Please wait." } },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
    );
  }
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json(
        { error: { code: "INVALID_REQUEST", message: "Malformed JSON body." } },
        { status: 400 }
      );
    }

    if (body === null || typeof body !== "object") {
      return Response.json(
        { error: { code: "INVALID_REQUEST", message: "Request body must be an object." } },
        { status: 400 }
      );
    }

    // Support either { result: CompareResponse } or directly CompareResponse
    const rawResult =
      "result" in (body as Record<string, unknown>)
        ? (body as Record<string, unknown>).result
        : body;

    let validatedResult;
    try {
      validatedResult = validateComparisonResult(rawResult);
    } catch (validationErr) {
      if (validationErr instanceof ExplainValidationError) {
        return Response.json(
          { error: { code: "INVALID_REQUEST", message: validationErr.message } },
          { status: 400 }
        );
      }
      throw validationErr;
    }

    const { explanation, source, model } = await generateGroqExplanation(validatedResult);

    return Response.json({
      explanation,
      source,
      model,
    });
  } catch (error) {
    console.error("Explanation generation encountered unexpected error:", error);
    return Response.json(
      { error: { code: "EXPLANATION_FAILED", message: "Unable to generate explanation." } },
      { status: 500 }
    );
  }
}
