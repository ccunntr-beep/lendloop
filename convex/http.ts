import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction } from "./_generated/server";
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verifyWebhookSignature,
} from "./lib/hmac";
import { todayUtcIsoDate } from "./lib/validation";

const http = httpRouter();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Signed endpoint for the n8n daily Overdue Reminders workflow.
 * Verifies HMAC-SHA256 over `${timestamp}.GET:/api/n8n/overdue-loans`.
 */
http.route({
  path: "/api/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.N8N_SHARED_SECRET ?? "";
    const verification = await verifyWebhookSignature({
      secret,
      timestampHeader: request.headers.get(TIMESTAMP_HEADER),
      signatureHeader: request.headers.get(SIGNATURE_HEADER),
      payload: "GET:/api/n8n/overdue-loans",
    });

    if (!verification.ok) {
      return jsonResponse(
        { error: "Unauthorized", detail: verification.reason },
        401
      );
    }

    const todayIso = todayUtcIsoDate();
    const overdueLoans = await ctx.runQuery(
      internal.loans.listOverdueLoansInternal,
      { todayIso }
    );

    return jsonResponse({
      date: todayIso,
      count: overdueLoans.length,
      loans: overdueLoans,
    });
  }),
});

/**
 * Signed, idempotent write-back endpoint for n8n reminder completion callbacks.
 * Verifies HMAC-SHA256 over `${timestamp}.${rawBody}`.
 */
http.route({
  path: "/api/n8n/reminder-callback",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.N8N_SHARED_SECRET ?? "";
    const rawBody = await request.text();

    const verification = await verifyWebhookSignature({
      secret,
      timestampHeader: request.headers.get(TIMESTAMP_HEADER),
      signatureHeader: request.headers.get(SIGNATURE_HEADER),
      payload: rawBody,
    });

    if (!verification.ok) {
      return jsonResponse(
        { error: "Unauthorized", detail: verification.reason },
        401
      );
    }

    let parsed: {
      loanId?: string;
      idempotencyKey?: string;
      status?: "sent" | "failed";
      channel?: string;
      summary?: string;
    };

    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return jsonResponse({ error: "Invalid JSON payload" }, 400);
    }

    if (
      !parsed.loanId ||
      !parsed.idempotencyKey ||
      (parsed.status !== "sent" && parsed.status !== "failed")
    ) {
      return jsonResponse(
        { error: "Missing required fields: loanId, idempotencyKey, status" },
        400
      );
    }

    try {
      const result = await ctx.runMutation(
        internal.loans.recordAutomationEventIdempotent,
        {
          loanId: parsed.loanId as Id<"loans">,
          idempotencyKey: parsed.idempotencyKey,
          eventType: "overdue_reminder",
          status: parsed.status,
          channel: parsed.channel ?? "n8n-overdue-cron",
          summary:
            parsed.summary ??
            (parsed.status === "sent"
              ? "Overdue reminder sent to borrower"
              : "Overdue reminder delivery failed"),
        }
      );

      return jsonResponse({ ok: true, ...result }, 200);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to persist callback";
      return jsonResponse({ error: message }, 400);
    }
  }),
});

export default http;
