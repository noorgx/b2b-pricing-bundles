//! Runs the real entrypoint on fixture inputs; scripts/run-functions.mjs replays
//! the same fixtures against the compiled wasm.
use super::*;
use shopify_function::run_function_with_input;

fn run(name: &str) -> schema::CartTransformRunResult {
    let path = format!("{}/fixtures/{name}.input.json", env!("CARGO_MANIFEST_DIR"));
    run_function_with_input(cart_transform_run, &std::fs::read_to_string(path).unwrap()).unwrap()
}

#[test]
fn parent_variant_is_expanded_with_discount() {
    let result = run("expand-parent");
    assert_eq!(result.operations.len(), 1);
    let schema::Operation::LineExpand(op) = &result.operations[0] else {
        panic!()
    };
    assert_eq!(op.cart_line_id, "gid://shopify/CartLine/1");
    let items: Vec<(&str, i32)> = op
        .expanded_cart_items
        .iter()
        .map(|i| (i.merchandise_id.as_str(), i.quantity))
        .collect();
    assert_eq!(
        items,
        [
            ("gid://shopify/ProductVariant/101", 2),
            ("gid://shopify/ProductVariant/102", 1)
        ]
    );
    let pct = op
        .price
        .as_ref()
        .unwrap()
        .percentage_decrease
        .as_ref()
        .unwrap()
        .value
        .0;
    assert_eq!(pct, 10.0);
}

#[test]
fn tagged_components_merge() {
    let result = run("merge-tagged");
    let schema::Operation::LinesMerge(op) = &result.operations[0] else {
        panic!()
    };
    assert_eq!(op.parent_variant_id, "gid://shopify/ProductVariant/900");
    let lines: Vec<i32> = op.cart_lines.iter().map(|l| l.quantity).collect();
    assert_eq!(lines, [4, 2]);
}

#[test]
fn nothing_to_do() {
    assert!(run("untagged-components").operations.is_empty());
    assert!(run("no-config").operations.is_empty());
}

#[test]
fn full_200_line_cart_runs() {
    let result = run("cart-200-lines");
    assert_eq!(result.operations.len(), 40);
}
