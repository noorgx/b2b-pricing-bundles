// Downloads the public Admin GraphQL schema for one API version and stores it as SDL.
// The simulator executes against it and the contract tests validate every app query against it.
// Usage: node scripts/fetch-admin-schema.mjs 2026-10
import { writeFileSync } from "node:fs";
import { buildClientSchema, getIntrospectionQuery, printSchema } from "graphql";

const version = process.argv[2] ?? "2026-10";
const res = await fetch(
  `https://shopify.dev/admin-graphql-direct-proxy/${version}`,
  {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      query: getIntrospectionQuery({ descriptions: false }),
    }),
  },
);
if (!res.ok) throw new Error(`schema fetch failed: ${res.status}`);
const { data } = await res.json();
const sdl = printSchema(buildClientSchema(data));
const out = `contracts/shopify/admin-${version}.graphql`;
writeFileSync(
  out,
  `# Shopify Admin GraphQL API ${version}, fetched ${new Date().toISOString().slice(0, 10)} from shopify.dev\n${sdl}\n`,
);
console.log(`${out}: ${(sdl.length / 1024).toFixed(0)} KiB`);
