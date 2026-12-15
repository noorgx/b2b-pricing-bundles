export const pct = (value: number | string) =>
  `${Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

export function ago(date: Date | string) {
  const s = Math.round((Date.now() - new Date(date).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

export const ELIGIBILITY_LABEL = {
  B2B_ONLY: "B2B company buyers",
  TAGGED_CUSTOMERS: "Customers with tags",
  EVERYONE: "Everyone",
} as const;
