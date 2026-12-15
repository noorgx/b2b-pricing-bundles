//! Runs the real entrypoint on fixture inputs. The same fixtures are replayed
//! against the compiled wasm by scripts/run-functions.mjs (function-runner).
use super::*;
use shopify_function::run_function_with_input;

fn run(name: &str) -> schema::CartLinesDiscountsGenerateRunResult {
    let path = format!("{}/fixtures/{name}.input.json", env!("CARGO_MANIFEST_DIR"));
    let input = std::fs::read_to_string(path).unwrap();
    run_function_with_input(cart_lines_discounts_generate_run, &input).unwrap()
}

fn only_candidate(
    result: &schema::CartLinesDiscountsGenerateRunResult,
) -> &schema::ProductDiscountCandidate {
    assert_eq!(result.operations.len(), 1);
    match &result.operations[0] {
        schema::CartOperation::ProductDiscountsAdd(op) => {
            assert_eq!(
                op.selection_strategy,
                schema::ProductDiscountSelectionStrategy::First
            );
            assert_eq!(op.candidates.len(), 1);
            &op.candidates[0]
        }
        other => panic!("unexpected operation {other:?}"),
    }
}

fn target_ids(c: &schema::ProductDiscountCandidate) -> Vec<String> {
    c.targets
        .iter()
        .map(|t| match t {
            schema::ProductDiscountCandidateTarget::CartLine(l) => l.id.clone(),
        })
        .collect()
}

fn percent(c: &schema::ProductDiscountCandidate) -> f64 {
    match &c.value {
        schema::ProductDiscountCandidateValue::Percentage(p) => p.value.0,
        other => panic!("unexpected value {other:?}"),
    }
}

#[test]
fn b2b_buyer_gets_mix_and_match_tier() {
    let result = run("b2b-55-units");
    let c = only_candidate(&result);
    assert_eq!(percent(c), 12.5);
    assert_eq!(
        target_ids(c),
        ["gid://shopify/CartLine/1", "gid://shopify/CartLine/2"]
    );
    assert_eq!(
        c.message.as_deref(),
        Some("Wholesale: 50+ units, 12.5% off")
    );
}

#[test]
fn custom_items_are_skipped() {
    let result = run("custom-item");
    let c = only_candidate(&result);
    assert_eq!(percent(c), 5.0);
    assert_eq!(target_ids(c), ["gid://shopify/CartLine/1"]);
}

#[test]
fn no_discount_cases() {
    for name in [
        "retail-buyer",
        "below-first-tier",
        "order-class-only",
        "missing-config",
    ] {
        assert!(
            run(name).operations.is_empty(),
            "{name} should give no operations"
        );
    }
}

#[test]
fn full_200_line_cart_runs() {
    let result = run("cart-200-lines");
    assert_eq!(target_ids(only_candidate(&result)).len(), 200);
}
