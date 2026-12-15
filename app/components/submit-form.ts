/** Submits a page form from a button in the page header (Polaris buttons there sit outside the form). */
export function submitForm(formId: string, intent = "save") {
  const form = document.getElementById(formId) as HTMLFormElement | null;
  if (!form) return;
  let field = form.querySelector<HTMLInputElement>('input[name="intent"]');
  if (!field) {
    field = Object.assign(document.createElement("input"), {
      type: "hidden",
      name: "intent",
    });
    form.appendChild(field);
  }
  field.value = intent;
  form.requestSubmit();
}
