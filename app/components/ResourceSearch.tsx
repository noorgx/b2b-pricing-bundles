// Search picker backed by the Admin API (/app/api/search). Works inside and outside the admin frame.
import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import type { PickerItem } from "../server/admin/gateway";

interface Props {
  kind: "products" | "collections" | "variants";
  label: string;
  selectedIds: string[];
  onPick: (item: PickerItem) => void;
}

export function ResourceSearch({ kind, label, selectedIds, onPick }: Props) {
  const fetcher = useFetcher<{ items: PickerItem[] }>();
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!query.trim()) return; // results only after the merchant types
    const t = setTimeout(
      () =>
        fetcher.load(
          `/app/api/search?kind=${kind}&q=${encodeURIComponent(query)}`,
        ),
      250,
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, kind]);

  const items = query.trim()
    ? (fetcher.data?.items ?? [])
        .filter((i) => !selectedIds.includes(i.id))
        .slice(0, 6)
    : [];

  return (
    <s-stack gap="small-200">
      <s-search-field
        label={label}
        placeholder={`Search ${kind}`}
        value={query}
        onInput={(e) => setQuery(e.currentTarget.value)}
      />
      {items.length > 0 && (
        <s-box border="base" borderRadius="base">
          {items.map((item) => (
            <s-box
              key={item.id}
              padding="small-200"
              borderWidth="none none base none"
              borderColor="base"
            >
              <s-stack
                direction="inline"
                justifyContent="space-between"
                alignItems="center"
              >
                <s-stack gap="none">
                  <s-text>{item.label}</s-text>
                  {item.detail && (
                    <s-text color="subdued">{item.detail}</s-text>
                  )}
                </s-stack>
                <s-button
                  variant="tertiary"
                  onClick={() => onPick(item)}
                  accessibilityLabel={`Add ${item.label}`}
                >
                  Add
                </s-button>
              </s-stack>
            </s-box>
          ))}
        </s-box>
      )}
    </s-stack>
  );
}
