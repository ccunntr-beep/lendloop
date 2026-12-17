import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { requireAdmin, requireCurrentUser } from "./lib/auth";
import {
  assertValidDateRange,
  dateRangesOverlap,
  todayUtcIsoDate,
} from "./lib/validation";

async function enrichLoans(ctx: QueryCtx, loans: Doc<"loans">[]) {
  const enriched = await Promise.all(
    loans.map(async (loan) => {
      const [tool, owner, borrower, events] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.ownerId),
        ctx.db.get(loan.borrowerId),
        ctx.db
          .query("automationEvents")
          .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
          .collect(),
      ]);

      const recentAutomation = events
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 5)
        .map((e) => ({
          _id: e._id,
          eventType: e.eventType,
          status: e.status,
          summary: e.summary,
          channel: e.channel,
          createdAt: e.createdAt,
        }));

      const today = todayUtcIsoDate();
      const isOverdue = loan.status === "approved" && loan.endDate < today;

      return {
        _id: loan._id,
        toolId: loan.toolId,
        toolName: tool?.name ?? "Removed tool",
        toolCategory: tool?.category ?? "other",
        ownerId: loan.ownerId,
        ownerName: owner?.name ?? "Neighbor",
        ownerTrustedLender: owner?.trustedLender ?? false,
        borrowerId: loan.borrowerId,
        borrowerName: borrower?.name ?? "Neighbor",
        startDate: loan.startDate,
        endDate: loan.endDate,
        note: loan.note ?? "",
        status: loan.status,
        isOverdue,
        createdAt: loan.createdAt,
        updatedAt: loan.updatedAt,
        returnedAt: loan.returnedAt ?? null,
        recentAutomation,
      };
    })
  );

  return enriched.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Signed-in user requests to borrow another neighbor's tool for a date range.
 */
export const requestLoan = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const borrower = await requireCurrentUser(ctx);
    assertValidDateRange(args.startDate, args.endDate);

    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.isArchived) {
      throw new Error("NOT_FOUND: Tool listing not available.");
    }
    if (tool.ownerId === borrower._id) {
      throw new Error("INVALID_ACTION: You cannot borrow your own tool.");
    }

    // Prevent overlapping with an already-approved loan
    const existingLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", args.toolId))
      .collect();

    const conflict = existingLoans.find(
      (loan) =>
        loan.status === "approved" &&
        dateRangesOverlap(args.startDate, args.endDate, loan.startDate, loan.endDate)
    );
    if (conflict) {
      throw new Error(
        `CONFLICT: Tool is already booked from ${conflict.startDate} to ${conflict.endDate}.`
      );
    }

    const now = Date.now();
    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      ownerId: tool.ownerId,
      borrowerId: borrower._id,
      startDate: args.startDate,
      endDate: args.endDate,
      note: args.note?.trim().slice(0, 300),
      status: "pending",
      createdAt: now,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.n8n.dispatchLoanEvent, {
      loanId,
      eventType: "request_created",
      idempotencyKey: `loan:${loanId}:requested:${now}`,
    });

    return loanId;
  },
});

/**
 * Tool owner approves or declines an incoming borrow request.
 * Strictly enforced: only `loan.ownerId === currentUser._id` can act.
 */
export const respondToRequest = mutation({
  args: {
    loanId: v.id("loans"),
    decision: v.union(v.literal("approved"), v.literal("declined")),
  },
  handler: async (ctx, args) => {
    const owner = await requireCurrentUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new Error("NOT_FOUND: Borrow request not found.");
    }
    if (loan.ownerId !== owner._id) {
      throw new Error(
        "FORBIDDEN: Only the tool owner can approve or decline this request."
      );
    }
    if (loan.status !== "pending") {
      throw new Error(
        `INVALID_STATE: Only pending requests can be ${args.decision}.`
      );
    }

    if (args.decision === "approved") {
      const siblingLoans = await ctx.db
        .query("loans")
        .withIndex("by_tool", (q) => q.eq("toolId", loan.toolId))
        .collect();

      const conflict = siblingLoans.find(
        (other) =>
          other._id !== loan._id &&
          other.status === "approved" &&
          dateRangesOverlap(
            loan.startDate,
            loan.endDate,
            other.startDate,
            other.endDate
          )
      );
      if (conflict) {
        throw new Error(
          `CONFLICT: Overlaps with approved loan (${conflict.startDate} to ${conflict.endDate}).`
        );
      }
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, {
      status: args.decision,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.n8n.dispatchLoanEvent, {
      loanId: loan._id,
      eventType: args.decision === "approved" ? "request_approved" : "request_declined",
      idempotencyKey: `loan:${loan._id}:${args.decision}:${now}`,
    });
  },
});

/**
 * Tool owner (or borrower confirming handoff back, restricted here to owner/borrower of this loan)
 * marks an approved loan as returned.
 */
export const markReturned = mutation({
  args: {
    loanId: v.id("loans"),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new Error("NOT_FOUND: Loan not found.");
    }
    if (loan.ownerId !== user._id && loan.borrowerId !== user._id) {
      throw new Error(
        "FORBIDDEN: Only participants of this loan can mark it as returned."
      );
    }
    if (loan.status !== "approved") {
      throw new Error("INVALID_STATE: Only approved loans can be marked returned.");
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, {
      status: "returned",
      returnedAt: now,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.n8n.dispatchLoanEvent, {
      loanId: loan._id,
      eventType: "loan_returned",
      idempotencyKey: `loan:${loan._id}:returned:${now}`,
    });
  },
});

export const listMyRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .collect();
    return await enrichLoans(ctx, loans);
  },
});

export const listIncomingRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .collect();
    return await enrichLoans(ctx, loans);
  },
});

/**
 * Admin-only view of every loan across the platform.
 */
export const listAllLoansAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").collect();
    return await enrichLoans(ctx, loans);
  },
});

/**
 * Internal query for n8n outbound webhook construction (data-minimized fields only).
 */
export const getMinimalLoanForWebhook = internalQuery({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (!loan) return null;
    const [tool, owner, borrower] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.ownerId),
      ctx.db.get(loan.borrowerId),
    ]);

    return {
      loanId: loan._id,
      toolName: tool?.name ?? "Tool",
      status: loan.status,
      startDate: loan.startDate,
      endDate: loan.endDate,
      ownerFirstName: (owner?.name ?? "Neighbor").split(" ")[0],
      ownerEmail: owner?.email ?? "",
      borrowerFirstName: (borrower?.name ?? "Neighbor").split(" ")[0],
      borrowerEmail: borrower?.email ?? "",
    };
  },
});

/**
 * Internal query backing `GET /api/n8n/overdue-loans`.
 * Returns ONLY the minimal fields required to send borrower reminders.
 */
export const listOverdueLoansInternal = internalQuery({
  args: { todayIso: v.string() },
  handler: async (ctx, args) => {
    const approvedLoans = await ctx.db
      .query("loans")
      .withIndex("by_status_end_date", (q) =>
        q.eq("status", "approved").lt("endDate", args.todayIso)
      )
      .collect();

    const result = await Promise.all(
      approvedLoans.map(async (loan) => {
        const [tool, borrower] = await Promise.all([
          ctx.db.get(loan.toolId),
          ctx.db.get(loan.borrowerId),
        ]);
        const idempotencyKey = `overdue:${loan._id}:${args.todayIso}`;
        const alreadySentToday = await ctx.db
          .query("automationEvents")
          .withIndex("by_idempotency_key", (q) =>
            q.eq("idempotencyKey", idempotencyKey)
          )
          .unique();

        return {
          loanId: loan._id,
          toolName: tool?.name ?? "Borrowed tool",
          dueDate: loan.endDate,
          borrowerFirstName: (borrower?.name ?? "Neighbor").split(" ")[0],
          borrowerEmail: borrower?.email ?? "",
          idempotencyKey,
          alreadyRemindedToday: Boolean(alreadySentToday),
        };
      })
    );

    return result.filter((item) => !item.alreadyRemindedToday);
  },
});

/**
 * Idempotent write-back used by both Convex outbound actions and n8n callbacks.
 * Retries with the same `idempotencyKey` are safe no-ops and never duplicate rows.
 */
export const recordAutomationEventIdempotent = internalMutation({
  args: {
    loanId: v.id("loans"),
    idempotencyKey: v.string(),
    eventType: v.union(
      v.literal("request_notification"),
      v.literal("status_notification"),
      v.literal("overdue_reminder")
    ),
    status: v.union(v.literal("sent"), v.literal("failed")),
    summary: v.string(),
    channel: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotency_key", (q) =>
        q.eq("idempotencyKey", args.idempotencyKey)
      )
      .unique();

    if (existing) {
      return { eventId: existing._id, deduplicated: true };
    }

    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new Error("NOT_FOUND: Target loan does not exist.");
    }

    const eventId = await ctx.db.insert("automationEvents", {
      loanId: args.loanId,
      idempotencyKey: args.idempotencyKey,
      eventType: args.eventType,
      status: args.status,
      summary: args.summary.slice(0, 200),
      channel: args.channel.slice(0, 40),
      createdAt: Date.now(),
    });

    return { eventId, deduplicated: false };
  },
});
