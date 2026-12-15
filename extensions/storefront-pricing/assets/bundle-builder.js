// Adds all components of a bundle in one /cart/add.js call, tagged with _bundle_id.
document.addEventListener("click", async (event) => {
  const button = event.target.closest(".b2b-bundle__add");
  if (!button) return;
  const root = button.closest(".b2b-bundle");
  const error = root.querySelector(".b2b-bundle__error");
  const items = [...root.querySelectorAll("[data-variant]")].map((li) => ({
    id: Number(li.dataset.variant),
    quantity: Number(li.dataset.quantity),
    properties: { _bundle_id: root.dataset.bundleId },
  }));
  button.disabled = true;
  button.textContent = button.dataset.adding;
  error.hidden = true;
  try {
    const res = await fetch(`${window.Shopify?.routes?.root ?? "/"}cart/add.js`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ items }),
    });
    if (!res.ok) throw new Error(String(res.status));
    window.location.href = `${window.Shopify?.routes?.root ?? "/"}cart`;
  } catch {
    error.hidden = false;
    button.disabled = false;
    button.textContent = button.dataset.label;
  }
});
