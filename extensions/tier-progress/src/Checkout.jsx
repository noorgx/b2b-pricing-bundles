import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { tierProgress } from "./progress.js";

export default function extension() {
  render(<TierProgress />, document.body);
}

function TierProgress() {
  const entry = shopify.appMetafields.value.find(
    (e) => e.metafield.key === "tiers" && e.target.type === "shop",
  );
  if (!entry) return null;
  let rules;
  try {
    rules = JSON.parse(entry.metafield.value);
  } catch {
    return null;
  }
  const lines = shopify.lines.value.map((line) => ({
    quantity: line.quantity,
    productId: line.merchandise?.product?.id ?? null,
  }));
  const isB2B = Boolean(shopify.buyerIdentity?.purchasingCompany?.value);
  const progress = tierProgress(rules, lines, { isB2B });
  if (!progress) return null;

  const t = shopify.i18n.translate;
  if (!progress.next) {
    return (
      <s-banner tone="success">
        {t("top", { percent: progress.reached.percentOff })}
      </s-banner>
    );
  }
  return (
    <s-banner tone="info" heading={progress.rule}>
      <s-stack gap="small-200">
        {progress.reached && (
          <s-text>
            {t("reached", { percent: progress.reached.percentOff })}
          </s-text>
        )}
        <s-text>
          {t("next", {
            count: progress.next.missing,
            percent: progress.next.percentOff,
          })}
        </s-text>
      </s-stack>
    </s-banner>
  );
}
