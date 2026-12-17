import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import {
  isBootstrapAdminEmail,
  requireAdmin,
  requireCurrentUser,
} from "./lib/auth";

/**
 * Idempotently provisions or updates the current Clerk user in Convex.
 * Role promotion to `admin` is strictly server-controlled via `ADMIN_EMAILS`.
 */
export const syncCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("UNAUTHORIZED: Sign in required.");
    }

    const email = (identity.email ?? "").trim().toLowerCase();
    const displayName =
      identity.name?.trim() ||
      identity.nickname?.trim() ||
      email.split("@")[0] ||
      "Neighbor";

    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    const shouldBeAdmin = isBootstrapAdminEmail(email);

    if (existing) {
      const updates: {
        name?: string;
        email?: string;
        role?: "admin" | "user";
      } = {};
      if (existing.name !== displayName) updates.name = displayName;
      if (email && existing.email !== email) updates.email = email;
      if (shouldBeAdmin && existing.role !== "admin") updates.role = "admin";

      if (Object.keys(updates).length > 0) {
        await ctx.db.patch(existing._id, updates);
      }
      return existing._id;
    }

    return await ctx.db.insert("users", {
      clerkId: identity.subject,
      name: displayName,
      email,
      role: shouldBeAdmin ? "admin" : "user",
      trustedLender: false,
      createdAt: Date.now(),
    });
  },
});

export const getCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) return null;

    return {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      trustedLender: user.trustedLender,
    };
  },
});

/**
 * Admin-only: list all users to manage Trusted Lender status.
 */
export const listUsersForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const allUsers = await ctx.db.query("users").collect();
    return allUsers.map((u) => ({
      _id: u._id,
      name: u.name,
      email: u.email,
      role: u.role,
      trustedLender: u.trustedLender,
      createdAt: u.createdAt,
    }));
  },
});

/**
 * Admin-only: toggle "Trusted Lender" badge on a user.
 */
export const setTrustedLender = mutation({
  args: {
    userId: v.id("users"),
    trustedLender: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) {
      throw new Error("NOT_FOUND: User does not exist.");
    }
    await ctx.db.patch(args.userId, { trustedLender: args.trustedLender });
    return { userId: args.userId, trustedLender: args.trustedLender };
  },
});

/**
 * Authenticated helper to verify role presence during tests/diagnostics.
 */
export const whoami = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    return {
      _id: user._id,
      role: user.role,
      trustedLender: user.trustedLender,
    };
  },
});
