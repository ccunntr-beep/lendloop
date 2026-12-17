import { anyApi, componentsGeneric } from "convex/server";
import type { ApiFromModules, FilterApi, FunctionReference } from "convex/server";
import type * as loans from "../loans";
import type * as n8n from "../n8n";
import type * as tools from "../tools";
import type * as users from "../users";

const fullApi: ApiFromModules<{
  loans: typeof loans;
  n8n: typeof n8n;
  tools: typeof tools;
  users: typeof users;
}> = anyApi as any;

export const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
> = anyApi as any;

export const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
> = anyApi as any;

export const components = componentsGeneric();
