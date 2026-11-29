export type AnalyticsRange = "7d" | "30d" | "90d" | "all";

export function parseAnalyticsRange(value: string | null): AnalyticsRange {
  return value === "7d" || value === "30d" || value === "90d"
    ? value
    : "all";
}

export function withAnalyticsRange(
  searchParams: URLSearchParams,
  range: AnalyticsRange
) {
  const next = new URLSearchParams(searchParams);
  if (range === "all") next.delete("range");
  else next.set("range", range);
  return next;
}
