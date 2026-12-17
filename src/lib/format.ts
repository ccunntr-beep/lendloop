export const CATEGORY_LABELS = {
  power_tools: "Power Tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  electronics: "Electronics",
  other: "Other",
} as const;

export type ToolCategory = keyof typeof CATEGORY_LABELS;

export const CONDITION_LABELS = {
  like_new: "Like New",
  good: "Good",
  fair: "Fair",
} as const;

export type ToolCondition = keyof typeof CONDITION_LABELS;

export function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays} day${diffDays === 1 ? "" : "s"} ago`;
}
