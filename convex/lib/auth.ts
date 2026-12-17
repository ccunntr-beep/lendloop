import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type AuthCtx = QueryCtx | MutationCtx;

/**
 * Resolves the authenticated Clerk identity to a Convex `users` document.
 * Throws if unauthenticated or not yet provisioned.
 */
export async function requireCurrentUser(ctx: AuthCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new Error("UNAUTHORIZED: Sign in required.");
  }

  const user = await ctx.db
    .query("users")
    .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
    .unique();

  if (!user) {
    throw new Error(
      "USER_NOT_PROVISIONED: Call users.syncCurrentUser before accessing protected resources."
    );
  }

  return user;
}

/**
 * Enforces admin-only RBAC on the server side. Never rely solely on UI hiding.
 */
export async function requireAdmin(ctx: AuthCtx): Promise<Doc<"users">> {
  const user = await requireCurrentUser(ctx);
  if (user.role !== "admin") {
    throw new Error("FORBIDDEN: Admin privileges required.");
  }
  return user;
}

/**
 * Checks whether an email is configured in Convex `ADMIN_EMAILS` for bootstrap admin promotion.
 */
export function isBootstrapAdminEmail(email: string): boolean {
  const raw = process.env.ADMIN_EMAILS ?? "";
  if (!raw.trim()) return false;
  const normalized = email.trim().toLowerCase();
  return raw
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .includes(normalized);
}
