const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function assertValidDateRange(startDate: string, endDate: string): void {
  if (!ISO_DATE_RE.test(startDate) || !ISO_DATE_RE.test(endDate)) {
    throw new Error("INVALID_DATE: Dates must use YYYY-MM-DD format.");
  }
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) {
    throw new Error("INVALID_DATE: Provided calendar date is invalid.");
  }
  if (end < start) {
    throw new Error("INVALID_DATE_RANGE: Return date must be on or after start date.");
  }
  const maxDays = 60;
  const durationDays = (end - start) / (1000 * 60 * 60 * 24);
  if (durationDays > maxDays) {
    throw new Error(`INVALID_DATE_RANGE: Borrow duration cannot exceed ${maxDays} days.`);
  }
}

export function dateRangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

export function todayUtcIsoDate(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}
