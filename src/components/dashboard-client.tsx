"use client";

import { UserButton } from "@clerk/nextjs";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import {
  BadgeCheck,
  Bell,
  Check,
  Clock,
  Pencil,
  Plus,
  RotateCcw,
  Shield,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";
import {
  CATEGORY_LABELS,
  CONDITION_LABELS,
  type ToolCategory,
  type ToolCondition,
  formatRelativeTime,
} from "@/lib/format";

type TabId = "all" | "my_listings" | "my_requests" | "incoming" | "admin";

const CATEGORIES = Object.keys(CATEGORY_LABELS) as ToolCategory[];
const CONDITIONS = Object.keys(CONDITION_LABELS) as ToolCondition[];

function StatusBadge({ status, overdue }: { status: string; overdue?: boolean }) {
  if (overdue) {
    return (
      <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700">
        Overdue
      </span>
    );
  }
  const styles: Record<string, string> = {
    available: "bg-emerald-50 text-emerald-700",
    reserved_soon: "bg-amber-50 text-amber-800",
    borrowed: "bg-stone-200 text-stone-700",
    pending: "bg-amber-50 text-amber-800",
    approved: "bg-emerald-50 text-emerald-700",
    declined: "bg-rose-50 text-rose-700",
    returned: "bg-sky-50 text-sky-700",
  };
  const label = status.replace("_", " ");
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${
        styles[status] ?? "bg-stone-100 text-stone-700"
      }`}
    >
      {label}
    </span>
  );
}

function AutomationActivityList({
  events,
}: {
  events: Array<{
    _id: string;
    status: "sent" | "failed";
    summary: string;
    createdAt: number;
  }>;
}) {
  if (events.length === 0) return null;
  return (
    <div className="mt-3 rounded-lg bg-stone-50 p-3 text-xs text-stone-600">
      <div className="mb-1.5 flex items-center gap-1.5 font-medium text-stone-700">
        <Bell className="h-3.5 w-3.5" />
        Recent automation activity
      </div>
      <ul className="space-y-1">
        {events.map((ev) => (
          <li key={ev._id} className="flex items-center justify-between gap-2">
            <span className={ev.status === "failed" ? "text-rose-700" : ""}>
              {ev.summary}
            </span>
            <span className="shrink-0 text-stone-400">
              {formatRelativeTime(ev.createdAt)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DashboardInner() {
  const syncCurrentUser = useMutation(api.users.syncCurrentUser);
  const currentUser = useQuery(api.users.getCurrentUser);

  const [activeTab, setActiveTab] = useState<TabId>("all");
  const [selectedCategory, setSelectedCategory] = useState<ToolCategory | "all">(
    "all"
  );
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  // Create / Edit tool form state
  const [editingToolId, setEditingToolId] = useState<Id<"tools"> | null>(null);
  const [toolName, setToolName] = useState("");
  const [toolCategory, setToolCategory] = useState<ToolCategory>("power_tools");
  const [toolCondition, setToolCondition] = useState<ToolCondition>("good");
  const [toolDescription, setToolDescription] = useState("");

  // Borrow modal state
  const [borrowTarget, setBorrowTarget] = useState<{
    toolId: Id<"tools">;
    toolName: string;
  } | null>(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [borrowNote, setBorrowNote] = useState("");

  useEffect(() => {
    syncCurrentUser().catch(() => {
      // Handled when Clerk token finishes initializing
    });
  }, [syncCurrentUser]);

  const catalog = useQuery(
    api.tools.listCatalog,
    currentUser
      ? selectedCategory === "all"
        ? {}
        : { category: selectedCategory }
      : "skip"
  );
  const myListings = useQuery(
    api.tools.listMyListings,
    currentUser ? {} : "skip"
  );
  const myRequests = useQuery(
    api.loans.listMyRequests,
    currentUser ? {} : "skip"
  );
  const incomingRequests = useQuery(
    api.loans.listIncomingRequests,
    currentUser ? {} : "skip"
  );
  const adminLoans = useQuery(
    api.loans.listAllLoansAdmin,
    currentUser?.role === "admin" && activeTab === "admin" ? {} : "skip"
  );
  const adminUsers = useQuery(
    api.users.listUsersForAdmin,
    currentUser?.role === "admin" && activeTab === "admin" ? {} : "skip"
  );

  const createTool = useMutation(api.tools.createTool);
  const updateTool = useMutation(api.tools.updateTool);
  const deleteTool = useMutation(api.tools.deleteTool);
  const requestLoan = useMutation(api.loans.requestLoan);
  const respondToRequest = useMutation(api.loans.respondToRequest);
  const markReturned = useMutation(api.loans.markReturned);
  const setTrustedLender = useMutation(api.users.setTrustedLender);

  const notify = (kind: "ok" | "err", text: string) => {
    setFeedback({ kind, text });
  };

  async function handleSaveTool(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      if (editingToolId) {
        await updateTool({
          toolId: editingToolId,
          name: toolName,
          category: toolCategory,
          condition: toolCondition,
          description: toolDescription,
        });
        notify("ok", "Tool listing updated.");
      } else {
        await createTool({
          name: toolName,
          category: toolCategory,
          condition: toolCondition,
          description: toolDescription,
        });
        notify("ok", "Tool listed on LendLoop.");
      }
      setEditingToolId(null);
      setToolName("");
      setToolDescription("");
      setToolCategory("power_tools");
      setToolCondition("good");
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Action failed.");
    }
  }

  async function handleBorrowSubmit(e: FormEvent) {
    e.preventDefault();
    if (!borrowTarget) return;
    setFeedback(null);
    try {
      await requestLoan({
        toolId: borrowTarget.toolId,
        startDate,
        endDate,
        note: borrowNote || undefined,
      });
      notify("ok", `Borrow request sent for ${borrowTarget.toolName}.`);
      setBorrowTarget(null);
      setStartDate("");
      setEndDate("");
      setBorrowNote("");
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Request failed.");
    }
  }

  return (
    <div className="min-h-screen bg-stone-50">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-stone-900 text-white">
              <Wrench className="h-4 w-4" />
            </span>
            <span className="text-lg font-semibold tracking-tight text-stone-900">
              LendLoop
            </span>
          </Link>

          <div className="flex items-center gap-3">
            {currentUser?.role === "admin" && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                <Shield className="h-3.5 w-3.5" />
                Admin
              </span>
            )}
            {currentUser?.trustedLender && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                <BadgeCheck className="h-3.5 w-3.5" />
                Trusted Lender
              </span>
            )}
            <UserButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {feedback && (
          <div
            className={`mb-6 flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${
              feedback.kind === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="cursor-pointer opacity-70 hover:opacity-100"
              aria-label="Dismiss"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <nav className="mb-6 flex flex-wrap gap-2 border-b border-stone-200 pb-3">
          {(
            [
              ["all", "All Tools"],
              ["my_listings", "My Listings"],
              ["my_requests", "My Requests"],
              ["incoming", "Incoming Requests"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`cursor-pointer rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                activeTab === id
                  ? "bg-stone-900 text-white"
                  : "bg-white text-stone-700 hover:bg-stone-100"
              }`}
            >
              {label}
            </button>
          ))}

          {currentUser?.role === "admin" && (
            <button
              type="button"
              onClick={() => setActiveTab("admin")}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                activeTab === "admin"
                  ? "bg-indigo-700 text-white"
                  : "bg-indigo-50 text-indigo-800 hover:bg-indigo-100"
              }`}
            >
              <Shield className="h-4 w-4" />
              Admin
            </button>
          )}
        </nav>

        {/* ALL TOOLS TAB */}
        {activeTab === "all" && (
          <section>
            <div className="mb-5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedCategory("all")}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium ${
                  selectedCategory === "all"
                    ? "bg-stone-900 text-white"
                    : "border border-stone-200 bg-white text-stone-600"
                }`}
              >
                All Categories
              </button>
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium ${
                    selectedCategory === cat
                      ? "bg-stone-900 text-white"
                      : "border border-stone-200 bg-white text-stone-600"
                  }`}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {(catalog ?? []).map((tool) => (
                <div
                  key={tool._id}
                  className="flex flex-col justify-between rounded-xl border border-stone-200 bg-white p-5 shadow-xs"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-semibold text-stone-900">
                        {tool.name}
                      </h3>
                      <StatusBadge status={tool.availabilityStatus} />
                    </div>
                    <p className="mt-1 text-xs text-stone-500">
                      {CATEGORY_LABELS[tool.category as ToolCategory]} ·{" "}
                      {CONDITION_LABELS[tool.condition as ToolCondition]}
                    </p>
                    <p className="mt-3 text-sm text-stone-600">
                      {tool.description}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-stone-100 pt-3">
                    <span className="inline-flex items-center gap-1 text-xs text-stone-500">
                      {tool.ownerName}
                      {tool.ownerTrustedLender && (
                        <span
                          title="Trusted Lender"
                          className="inline-flex items-center text-emerald-600"
                        >
                          <BadgeCheck className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </span>

                    <div className="flex items-center gap-2">
                      {!tool.isMine && (
                        <button
                          type="button"
                          onClick={() =>
                            setBorrowTarget({
                              toolId: tool._id,
                              toolName: tool.name,
                            })
                          }
                          className="cursor-pointer rounded-md bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800"
                        >
                          Request to borrow
                        </button>
                      )}
                      {currentUser?.role === "admin" && (
                        <button
                          type="button"
                          onClick={() =>
                            deleteTool({ toolId: tool._id })
                              .then(() => notify("ok", "Listing removed by admin."))
                              .catch((e) =>
                                notify("err", e instanceof Error ? e.message : "Failed")
                              )
                          }
                          className="cursor-pointer rounded-md border border-rose-200 p-1.5 text-rose-700 hover:bg-rose-50"
                          title="Admin: remove listing"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* MY LISTINGS TAB */}
        {activeTab === "my_listings" && (
          <section className="grid gap-8 lg:grid-cols-5">
            <form
              onSubmit={handleSaveTool}
              className="rounded-xl border border-stone-200 bg-white p-6 lg:col-span-2"
            >
              <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
                <Plus className="h-4 w-4" />
                {editingToolId ? "Edit Listing" : "List a Tool"}
              </h2>

              <div className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-stone-700">
                    Tool Name
                  </label>
                  <input
                    required
                    value={toolName}
                    onChange={(e) => setToolName(e.target.value)}
                    placeholder="e.g. DeWalt 20V Cordless Drill"
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700">
                      Category
                    </label>
                    <select
                      value={toolCategory}
                      onChange={(e) =>
                        setToolCategory(e.target.value as ToolCategory)
                      }
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {CATEGORY_LABELS[c]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700">
                      Condition
                    </label>
                    <select
                      value={toolCondition}
                      onChange={(e) =>
                        setToolCondition(e.target.value as ToolCondition)
                      }
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    >
                      {CONDITIONS.map((c) => (
                        <option key={c} value={c}>
                          {CONDITION_LABELS[c]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700">
                    Short Description
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={toolDescription}
                    onChange={(e) => setToolDescription(e.target.value)}
                    placeholder="Includes charger and two batteries. Pickup on weekdays after 6pm."
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="cursor-pointer rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-800"
                  >
                    {editingToolId ? "Save Changes" : "Publish Listing"}
                  </button>
                  {editingToolId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingToolId(null);
                        setToolName("");
                        setToolDescription("");
                      }}
                      className="cursor-pointer rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            </form>

            <div className="space-y-3 lg:col-span-3">
              {(myListings ?? []).length === 0 ? (
                <div className="rounded-xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-500">
                  You haven&apos;t listed any tools yet.
                </div>
              ) : (
                (myListings ?? []).map((tool) => (
                  <div
                    key={tool._id}
                    className="flex items-start justify-between gap-4 rounded-xl border border-stone-200 bg-white p-5"
                  >
                    <div>
                      <h3 className="font-semibold text-stone-900">
                        {tool.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-stone-500">
                        {CATEGORY_LABELS[tool.category as ToolCategory]} ·{" "}
                        {CONDITION_LABELS[tool.condition as ToolCondition]}
                      </p>
                      <p className="mt-2 text-sm text-stone-600">
                        {tool.description}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingToolId(tool._id);
                          setToolName(tool.name);
                          setToolCategory(tool.category as ToolCategory);
                          setToolCondition(tool.condition as ToolCondition);
                          setToolDescription(tool.description);
                        }}
                        className="cursor-pointer rounded-md border border-stone-200 p-2 text-stone-700 hover:bg-stone-50"
                        title="Edit listing"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          deleteTool({ toolId: tool._id })
                            .then(() => notify("ok", "Listing removed."))
                            .catch((e) =>
                              notify("err", e instanceof Error ? e.message : "Failed")
                            )
                        }
                        className="cursor-pointer rounded-md border border-rose-200 p-2 text-rose-700 hover:bg-rose-50"
                        title="Delete listing"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {/* MY REQUESTS TAB */}
        {activeTab === "my_requests" && (
          <section className="space-y-3">
            {(myRequests ?? []).length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-500">
                No borrow requests yet.
              </div>
            ) : (
              (myRequests ?? []).map((loan) => (
                <div
                  key={loan._id}
                  className="rounded-xl border border-stone-200 bg-white p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-stone-900">
                        {loan.toolName}
                      </h3>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-stone-500">
                        <Clock className="h-3.5 w-3.5" />
                        {loan.startDate} → {loan.endDate} · Owner:{" "}
                        {loan.ownerName}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={loan.status} overdue={loan.isOverdue} />
                      {loan.status === "approved" && (
                        <button
                          type="button"
                          onClick={() =>
                            markReturned({ loanId: loan._id })
                              .then(() => notify("ok", "Marked as returned."))
                              .catch((e) =>
                                notify("err", e instanceof Error ? e.message : "Failed")
                              )
                          }
                          className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-stone-300 px-3 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Mark returned
                        </button>
                      )}
                    </div>
                  </div>
                  <AutomationActivityList events={loan.recentAutomation} />
                </div>
              ))
            )}
          </section>
        )}

        {/* INCOMING REQUESTS TAB */}
        {activeTab === "incoming" && (
          <section className="space-y-3">
            {(incomingRequests ?? []).length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-500">
                No incoming requests for your tools yet.
              </div>
            ) : (
              (incomingRequests ?? []).map((loan) => (
                <div
                  key={loan._id}
                  className="rounded-xl border border-stone-200 bg-white p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-semibold text-stone-900">
                        {loan.toolName}
                      </h3>
                      <p className="mt-0.5 text-xs text-stone-500">
                        Requested by {loan.borrowerName} · {loan.startDate} →{" "}
                        {loan.endDate}
                      </p>
                      {loan.note && (
                        <p className="mt-1 text-sm text-stone-600">
                          &ldquo;{loan.note}&rdquo;
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <StatusBadge status={loan.status} overdue={loan.isOverdue} />
                      {loan.status === "pending" && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              respondToRequest({
                                loanId: loan._id,
                                decision: "approved",
                              })
                                .then(() => notify("ok", "Request approved."))
                                .catch((e) =>
                                  notify("err", e instanceof Error ? e.message : "Failed")
                                )
                            }
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              respondToRequest({
                                loanId: loan._id,
                                decision: "declined",
                              })
                                .then(() => notify("ok", "Request declined."))
                                .catch((e) =>
                                  notify("err", e instanceof Error ? e.message : "Failed")
                                )
                            }
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                          >
                            <X className="h-3.5 w-3.5" />
                            Decline
                          </button>
                        </>
                      )}
                      {loan.status === "approved" && (
                        <button
                          type="button"
                          onClick={() =>
                            markReturned({ loanId: loan._id })
                              .then(() => notify("ok", "Loan marked returned."))
                              .catch((e) =>
                                notify("err", e instanceof Error ? e.message : "Failed")
                              )
                          }
                          className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Mark returned
                        </button>
                      )}
                    </div>
                  </div>
                  <AutomationActivityList events={loan.recentAutomation} />
                </div>
              ))
            )}
          </section>
        )}

        {/* ADMIN TAB */}
        {activeTab === "admin" && currentUser?.role === "admin" && (
          <section className="space-y-8">
            <div>
              <h2 className="mb-3 text-base font-semibold text-stone-900">
                Trusted Lenders
              </h2>
              <div className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
                {(adminUsers ?? []).map((u) => (
                  <div
                    key={u._id}
                    className="flex items-center justify-between px-5 py-3.5"
                  >
                    <div>
                      <p className="text-sm font-medium text-stone-900">
                        {u.name}{" "}
                        <span className="text-xs font-normal text-stone-500">
                          ({u.role})
                        </span>
                      </p>
                      <p className="text-xs text-stone-500">{u.email}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setTrustedLender({
                          userId: u._id,
                          trustedLender: !u.trustedLender,
                        })
                          .then(() =>
                            notify("ok", "Updated Trusted Lender badge.")
                          )
                          .catch((e) =>
                            notify("err", e instanceof Error ? e.message : "Failed")
                          )
                      }
                      className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium ${
                        u.trustedLender
                          ? "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                          : "border border-stone-300 text-stone-700 hover:bg-stone-50"
                      }`}
                    >
                      {u.trustedLender
                        ? "Trusted Lender ✓ (Revoke)"
                        : "Mark as Trusted Lender"}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h2 className="mb-3 text-base font-semibold text-stone-900">
                All Platform Loans
              </h2>
              <div className="space-y-3">
                {(adminLoans ?? []).map((loan) => (
                  <div
                    key={loan._id}
                    className="rounded-xl border border-stone-200 bg-white p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-medium text-stone-900">
                          {loan.toolName}
                        </p>
                        <p className="text-xs text-stone-500">
                          {loan.ownerName} → {loan.borrowerName} ·{" "}
                          {loan.startDate} to {loan.endDate}
                        </p>
                      </div>
                      <StatusBadge status={loan.status} overdue={loan.isOverdue} />
                    </div>
                    <AutomationActivityList events={loan.recentAutomation} />
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* BORROW MODAL */}
        {borrowTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <form
              onSubmit={handleBorrowSubmit}
              className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-stone-900">
                  Request: {borrowTarget.toolName}
                </h3>
                <button
                  type="button"
                  onClick={() => setBorrowTarget(null)}
                  className="cursor-pointer text-stone-400 hover:text-stone-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700">
                      Start Date
                    </label>
                    <input
                      type="date"
                      required
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700">
                      Return Date
                    </label>
                    <input
                      type="date"
                      required
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">
                    Note to Owner (optional)
                  </label>
                  <textarea
                    rows={2}
                    value={borrowNote}
                    onChange={(e) => setBorrowNote(e.target.value)}
                    placeholder="Need this for a Saturday shelf install."
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBorrowTarget(null)}
                  className="cursor-pointer rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="cursor-pointer rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-800"
                >
                  Send Request
                </button>
              </div>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}

export function DashboardClient() {
  const hasRuntimeConfig = Boolean(
    process.env.NEXT_PUBLIC_CONVEX_URL &&
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
  );

  if (!hasRuntimeConfig) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-16 text-sm text-stone-600">
        Configure Clerk and Convex environment variables in{" "}
        <code className="rounded bg-stone-100 px-1.5 py-0.5">.env.local</code>{" "}
        to use the authenticated LendLoop dashboard.
      </div>
    );
  }

  return <DashboardInner />;
}
