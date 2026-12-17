import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireAdmin, requireCurrentUser } from "./lib/auth";
import { todayUtcIsoDate } from "./lib/validation";

const categoryValidator = v.union(
  v.literal("power_tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("electronics"),
  v.literal("other")
);

const conditionValidator = v.union(
  v.literal("like_new"),
  v.literal("good"),
  v.literal("fair")
);

/**
 * PUBLIC DATA-MINIMIZATION QUERY:
 * Unauthenticated visitors ONLY see available tool names and categories.
 * Owner IDs, owner names, emails, descriptions, and loan history are NEVER exposed.
 */
export const listPublicAvailable = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_archived", (q) => q.eq("isArchived", false))
      .collect();

    const today = todayUtcIsoDate();
    const activeLoans = await ctx.db
      .query("loans")
      .withIndex("by_status_end_date", (q) => q.eq("status", "approved"))
      .collect();

    const currentlyBorrowedToolIds = new Set(
      activeLoans
        .filter((loan) => loan.startDate <= today && loan.endDate >= today)
        .map((loan) => loan.toolId)
    );

    return tools
      .filter((tool) => !currentlyBorrowedToolIds.has(tool._id))
      .map((tool) => ({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
      }));
  },
});

/**
 * Authenticated browse view: all non-archived tools with availability status & category filter.
 */
export const listCatalog = query({
  args: {
    category: v.optional(categoryValidator),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireCurrentUser(ctx);

    const tools = args.category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", args.category!))
          .collect()
      : await ctx.db
          .query("tools")
          .withIndex("by_archived", (q) => q.eq("isArchived", false))
          .collect();

    const visibleTools = tools.filter((t) => !t.isArchived);
    const today = todayUtcIsoDate();

    const enriched = await Promise.all(
      visibleTools.map(async (tool) => {
        const owner = await ctx.db.get(tool.ownerId);
        const toolLoans = await ctx.db
          .query("loans")
          .withIndex("by_tool", (q) => q.eq("toolId", tool._id))
          .collect();

        const activeApproved = toolLoans.find(
          (l) =>
            l.status === "approved" && l.startDate <= today && l.endDate >= today
        );
        const upcomingApproved = toolLoans.find(
          (l) => l.status === "approved" && l.startDate > today
        );

        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          ownerId: tool.ownerId,
          ownerName: owner?.name ?? "Neighbor",
          ownerTrustedLender: owner?.trustedLender ?? false,
          isMine: tool.ownerId === currentUser._id,
          availabilityStatus: activeApproved
            ? ("borrowed" as const)
            : upcomingApproved
              ? ("reserved_soon" as const)
              : ("available" as const),
          nextAvailableAfter: activeApproved?.endDate ?? null,
          createdAt: tool.createdAt,
        };
      })
    );

    return enriched.sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const listMyListings = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .collect();

    return tools
      .filter((t) => !t.isArchived)
      .sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const createTool = mutation({
  args: {
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);

    const name = args.name.trim();
    const description = args.description.trim();
    if (name.length < 2 || name.length > 80) {
      throw new Error("VALIDATION: Tool name must be between 2 and 80 characters.");
    }
    if (description.length < 5 || description.length > 500) {
      throw new Error(
        "VALIDATION: Short description must be between 5 and 500 characters."
      );
    }

    const now = Date.now();
    return await ctx.db.insert("tools", {
      ownerId: user._id,
      name,
      category: args.category,
      condition: args.condition,
      description,
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    });
  },
});

/**
 * User can edit ONLY their own listing (server-enforced ownership).
 */
export const updateTool = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.isArchived) {
      throw new Error("NOT_FOUND: Tool listing not found.");
    }
    if (tool.ownerId !== user._id) {
      throw new Error("FORBIDDEN: You can only edit your own listings.");
    }

    const name = args.name.trim();
    const description = args.description.trim();
    if (name.length < 2 || name.length > 80) {
      throw new Error("VALIDATION: Tool name must be between 2 and 80 characters.");
    }
    if (description.length < 5 || description.length > 500) {
      throw new Error(
        "VALIDATION: Short description must be between 5 and 500 characters."
      );
    }

    await ctx.db.patch(args.toolId, {
      name,
      category: args.category,
      condition: args.condition,
      description,
      updatedAt: Date.now(),
    });
  },
});

/**
 * Owner can delete their own listing; admin can remove ANY listing.
 */
export const deleteTool = mutation({
  args: {
    toolId: v.id("tools"),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.isArchived) {
      throw new Error("NOT_FOUND: Tool listing not found.");
    }
    if (tool.ownerId !== user._id && user.role !== "admin") {
      throw new Error(
        "FORBIDDEN: Only the listing owner or an admin can remove this listing."
      );
    }

    // Soft-archive so historical loan/audit records keep referential integrity
    await ctx.db.patch(args.toolId, {
      isArchived: true,
      updatedAt: Date.now(),
    });
  },
});

/**
 * Explicit admin moderation action for removing any listing.
 */
export const adminRemoveTool = mutation({
  args: {
    toolId: v.id("tools"),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.isArchived) {
      throw new Error("NOT_FOUND: Tool listing not found.");
    }
    await ctx.db.patch(args.toolId, {
      isArchived: true,
      updatedAt: Date.now(),
    });
  },
});
