#!/bin/sh
# Runs every fixture through the compiled wasm with function-runner (the same
# engine and limits Shopify uses). Writes one JSON result per fixture.
# Usage (inside docker/rust.Dockerfile): sh scripts/function-runs.sh
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
out="$root/artifacts/function-runs"
mkdir -p "$out"
run() {
  fn=$1 export=$2 query=$3
  built="$root/extensions/$fn/target/wasm32-unknown-unknown/release/$fn.wasm"
  wasm="$out/$fn.wasm"
  # Same post-build step Shopify CLI runs before upload
  shopify-function-trampoline -i "$built" -o "$wasm"
  for input in "$root"/extensions/$fn/fixtures/*.input.json; do
    name=$(basename "$input" .input.json)
    function-runner -f "$wasm" -e "$export" -i "$input" --json \
      -s "$root/extensions/$fn/schema.graphql" -q "$root/extensions/$fn/$query" \
      > "$out/$fn--$name.json"
  done
  echo "$fn: $(wc -c < "$wasm") bytes wasm"
}
run tier-discount cart_lines_discounts_generate_run src/cart_lines_discounts_generate_run.graphql
run bundle-transform cart_transform_run src/cart_transform_run.graphql
