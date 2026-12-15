// Compares function-runner results with the expected fixture outputs and
// prints instruction counts against Shopify's 11M limit (carts up to 200 lines).
// Usage: node scripts/check-function-runs.mjs  (after scripts/function-runs.sh)
import { readdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(
  /^\/([A-Za-z]:)/,
  "$1",
);
const dir = join(root, "artifacts", "function-runs");
const LIMIT = 11_000_000;

const normalize = (v) => {
  if (Array.isArray(v)) return v.map(normalize);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v)
        .filter(([, x]) => x !== null)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, x]) => [k, normalize(x)]),
    );
  }
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
};

let failed = 0;
const rows = [];
for (const file of readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort()) {
  const [fn, name] = file.replace(/\.json$/, "").split("--");
  const run = JSON.parse(readFileSync(join(dir, file), "utf8"));
  const expectedPath = join(
    root,
    "extensions",
    fn,
    "fixtures",
    `${name}.output.json`,
  );
  let status = run.success === false ? "error" : "ran";
  if (existsSync(expectedPath)) {
    const same =
      JSON.stringify(normalize(run.output)) ===
      JSON.stringify(normalize(JSON.parse(readFileSync(expectedPath, "utf8"))));
    status = same ? "match" : "MISMATCH";
    if (!same) {
      failed++;
      console.error(`${fn}/${name} output:`, JSON.stringify(run.output));
    }
  }
  const instructions =
    run.instructions ?? run.fuel_consumed ?? run.instructionCount;
  if (instructions > LIMIT || run.success === false) failed++;
  rows.push({
    fn,
    fixture: name,
    status,
    instructions,
    pctOfLimit: ((instructions / LIMIT) * 100).toFixed(2),
  });
}
console.table(rows);
writeFileSync(join(dir, "summary.json"), JSON.stringify(rows, null, 2));
if (failed) {
  console.error(`${failed} fixture(s) failed`);
  process.exit(1);
}
