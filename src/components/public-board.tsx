"use client";

import { SignInButton, SignedIn, SignedOut } from "@clerk/nextjs";
import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { ArrowRight, Lock, Wrench } from "lucide-react";
import Link from "next/link";
import { CATEGORY_LABELS, type ToolCategory } from "@/lib/format";

function PublicToolsList() {
  const tools = useQuery(api.tools.listPublicAvailable);

  if (tools === undefined) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="h-24 animate-pulse rounded-xl border border-stone-200 bg-white p-4"
          />
        ))}
      </div>
    );
  }

  if (tools.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-500">
        No tools are currently listed as available. Sign in to add the first
        neighborhood tool.
      </div>
    );
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map((tool) => (
        <li
          key={tool._id}
          className="flex flex-col justify-between rounded-xl border border-stone-200 bg-white p-5 shadow-xs"
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-medium text-stone-900">{tool.name}</h3>
            <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
              Available
            </span>
          </div>
          <p className="mt-3 text-xs font-medium tracking-wide text-stone-500 uppercase">
            {CATEGORY_LABELS[tool.category as ToolCategory] ?? tool.category}
          </p>
        </li>
      ))}
    </ul>
  );
}

export function PublicBoard() {
  const hasRuntimeConfig = Boolean(
    process.env.NEXT_PUBLIC_CONVEX_URL &&
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
  );

  return (
    <div className="min-h-screen bg-stone-50">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-stone-900 text-white">
              <Wrench className="h-4 w-4" />
            </span>
            <span className="text-lg font-semibold tracking-tight text-stone-900">
              LendLoop
            </span>
          </div>

          {hasRuntimeConfig ? (
            <>
              <SignedOut>
                <SignInButton mode="modal" forceRedirectUrl="/dashboard">
                  <button
                    type="button"
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-stone-800"
                  >
                    Sign in to lend or borrow
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </SignInButton>
              </SignedOut>
              <SignedIn>
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-stone-800"
                >
                  Open Dashboard
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </SignedIn>
            </>
          ) : (
            <span className="rounded-md bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
              Configure Clerk &amp; Convex env vars to enable sign-in
            </span>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-12">
        <section className="max-w-2xl">
          <h1 className="text-3xl font-semibold tracking-tight text-stone-900 sm:text-4xl">
            Borrow what you need. Lend what you don&apos;t.
          </h1>
          <p className="mt-3 text-base text-stone-600">
            A neighborhood tool-lending board with privacy-first public browsing
            and automated loan notifications.
          </p>

          {hasRuntimeConfig && (
            <div className="mt-6">
              <SignedOut>
                <SignInButton mode="modal" forceRedirectUrl="/dashboard">
                  <button
                    type="button"
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-stone-900 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-stone-800"
                  >
                    Sign in to lend or borrow
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </SignInButton>
              </SignedOut>
              <SignedIn>
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-stone-800"
                >
                  Go to my neighborhood board
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </SignedIn>
            </div>
          )}
        </section>

        <section className="mt-12">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold tracking-wide text-stone-700 uppercase">
              Currently Available Tools
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs text-stone-500">
              <Lock className="h-3.5 w-3.5" />
              Public view omits owner details
            </span>
          </div>

          {hasRuntimeConfig ? (
            <PublicToolsList />
          ) : (
            <div className="rounded-xl border border-stone-200 bg-white p-6 text-sm text-stone-600">
              Set <code className="rounded bg-stone-100 px-1.5 py-0.5">NEXT_PUBLIC_CONVEX_URL</code>{" "}
              and{" "}
              <code className="rounded bg-stone-100 px-1.5 py-0.5">
                NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
              </code>{" "}
              in <code className="rounded bg-stone-100 px-1.5 py-0.5">.env.local</code>{" "}
              to load live available tools from Convex.
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
