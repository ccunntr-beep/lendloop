"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  signWebhookPayload,
} from "./lib/hmac";

/**
 * Sends a signed, data-minimized event payload from Convex to n8n
 * whenever a borrow request is created or changes status.
 */
export const dispatchLoanEvent = internalAction({
  args: {
    loanId: v.id("loans"),
    eventType: v.union(
      v.literal("request_created"),
      v.literal("request_approved"),
      v.literal("request_declined"),
      v.literal("loan_returned")
    ),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const webhookUrl = process.env.N8N_REQUEST_WEBHOOK_URL;
    const sharedSecret = process.env.N8N_SHARED_SECRET;

    const loan = await ctx.runQuery(internal.loans.getMinimalLoanForWebhook, {
      loanId: args.loanId,
    });
    if (!loan) return;

    // Minimal recipient routing: only send the contact needed for this specific event
    const recipient =
      args.eventType === "request_created" || args.eventType === "loan_returned"
        ? {
            role: "owner" as const,
            firstName: loan.ownerFirstName,
            email: loan.ownerEmail,
          }
        : {
            role: "borrower" as const,
            firstName: loan.borrowerFirstName,
            email: loan.borrowerEmail,
          };

    const eventCategory =
      args.eventType === "request_created"
        ? ("request_notification" as const)
        : ("status_notification" as const);

    if (!webhookUrl || !sharedSecret) {
      await ctx.runMutation(internal.loans.recordAutomationEventIdempotent, {
        loanId: args.loanId,
        idempotencyKey: args.idempotencyKey,
        eventType: eventCategory,
        status: "failed",
        channel: "n8n-webhook",
        summary: "n8n webhook skipped: N8N_REQUEST_WEBHOOK_URL or N8N_SHARED_SECRET not configured.",
      });
      return;
    }

    const payload = JSON.stringify({
      idempotencyKey: args.idempotencyKey,
      eventType: args.eventType,
      loanId: loan.loanId,
      toolName: loan.toolName,
      status: loan.status,
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipient,
    });

    const { timestamp, signature } = await signWebhookPayload(
      sharedSecret,
      payload
    );

    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [TIMESTAMP_HEADER]: timestamp,
          [SIGNATURE_HEADER]: signature,
        },
        body: payload,
      });

      if (!response.ok) {
        throw new Error(`n8n responded with HTTP ${response.status}`);
      }

      const labelMap: Record<typeof args.eventType, string> = {
        request_created: "New borrow request notification dispatched",
        request_approved: "Approval notification sent to borrower",
        request_declined: "Decline notification sent to borrower",
        loan_returned: "Return confirmation notification sent",
      };

      await ctx.runMutation(internal.loans.recordAutomationEventIdempotent, {
        loanId: args.loanId,
        idempotencyKey: args.idempotencyKey,
        eventType: eventCategory,
        status: "sent",
        channel: "n8n-webhook",
        summary: labelMap[args.eventType],
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown webhook error";
      await ctx.runMutation(internal.loans.recordAutomationEventIdempotent, {
        loanId: args.loanId,
        idempotencyKey: args.idempotencyKey,
        eventType: eventCategory,
        status: "failed",
        channel: "n8n-webhook",
        summary: `Webhook delivery failed (${message.slice(0, 120)})`,
      });
    }
  },
});
