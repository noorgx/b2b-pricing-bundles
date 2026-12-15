const TONES: Record<
  string,
  "success" | "info" | "warning" | "critical" | "neutral"
> = {
  ACTIVE: "success",
  DRAFT: "neutral",
  PAUSED: "warning",
  BROKEN: "critical",
  PENDING: "info",
  RUNNING: "info",
  DONE: "success",
  DEAD: "critical",
};

export function StatusBadge({ status }: { status: string }) {
  const label = status.charAt(0) + status.slice(1).toLowerCase();
  return <s-badge tone={TONES[status] ?? "neutral"}>{label}</s-badge>;
}
