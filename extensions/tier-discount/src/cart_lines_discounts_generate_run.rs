use crate::pricing::{self, Buyer, Eligibility, Line, Rule, Tier};
use crate::schema;
use crate::schema::cart_lines_discounts_generate_run::input::cart::lines::Merchandise;
use shopify_function::prelude::*;
use shopify_function::Result;

/// JSON stored by the admin app in the discount's `$app:function-configuration` metafield.
/// The same document supplies the input query variables (`customerTags`, `collectionIds`).
/// Contract: contracts/function-configuration.schema.json
#[derive(Debug, Deserialize, PartialEq)]
#[shopify_function(rename_all = "camelCase")]
pub struct Configuration {
    pub title: String,
    pub eligibility: String,
    pub product_ids: Option<Vec<String>>,
    pub collection_ids: Option<Vec<String>>,
    pub customer_tags: Option<Vec<String>>,
    pub tiers: Vec<ConfigTier>,
}

#[derive(Debug, Deserialize, PartialEq)]
#[shopify_function(rename_all = "camelCase")]
pub struct ConfigTier {
    pub min_quantity: i32,
    pub percent_off: f64,
}

const NO_CHANGES: fn() -> schema::CartLinesDiscountsGenerateRunResult =
    || schema::CartLinesDiscountsGenerateRunResult { operations: vec![] };

#[shopify_function]
fn cart_lines_discounts_generate_run(
    input: schema::cart_lines_discounts_generate_run::Input,
) -> Result<schema::CartLinesDiscountsGenerateRunResult> {
    let discount = input.discount();
    if !discount
        .discount_classes()
        .contains(&schema::DiscountClass::Product)
    {
        return Ok(NO_CHANGES());
    }
    let Some(config) = discount.configuration().map(|m| m.json_value()) else {
        log!("no configuration metafield");
        return Ok(NO_CHANGES());
    };
    let Some(rule) = to_rule(config) else {
        log!("unknown eligibility {}", config.eligibility);
        return Ok(NO_CHANGES());
    };

    let cart = input.cart();
    let buyer = cart
        .buyer_identity()
        .map(|b| Buyer {
            is_b2b: b.purchasing_company().is_some(),
            has_matching_tag: b.customer().map(|c| *c.has_any_tag()).unwrap_or(false),
        })
        .unwrap_or_default();

    let lines: Vec<Line> = cart
        .lines()
        .iter()
        .map(|l| {
            let (product_id, in_collection) = match l.merchandise() {
                Merchandise::ProductVariant(v) => (
                    Some(v.product().id().clone()),
                    *v.product().in_any_collection(),
                ),
                _ => (None, false),
            };
            Line {
                id: l.id().clone(),
                quantity: *l.quantity(),
                product_id,
                in_target_collection: in_collection,
            }
        })
        .collect();

    let Some(decision) = pricing::decide(&rule, &buyer, &lines) else {
        return Ok(NO_CHANGES());
    };

    Ok(schema::CartLinesDiscountsGenerateRunResult {
        operations: vec![schema::CartOperation::ProductDiscountsAdd(
            schema::ProductDiscountsAddOperation {
                selection_strategy: schema::ProductDiscountSelectionStrategy::First,
                candidates: vec![schema::ProductDiscountCandidate {
                    associated_discount_code: None,
                    message: Some(decision.message),
                    targets: decision
                        .line_ids
                        .into_iter()
                        .map(|(id, _)| {
                            schema::ProductDiscountCandidateTarget::CartLine(
                                schema::CartLineTarget { id, quantity: None },
                            )
                        })
                        .collect(),
                    value: schema::ProductDiscountCandidateValue::Percentage(schema::Percentage {
                        value: Decimal(decision.percent_off),
                    }),
                }],
            },
        )],
    })
}

fn to_rule(config: &Configuration) -> Option<Rule> {
    Some(Rule {
        title: config.title.clone(),
        eligibility: Eligibility::parse(&config.eligibility)?,
        product_ids: config.product_ids.clone().unwrap_or_default(),
        restrict_to_collections: config
            .collection_ids
            .as_ref()
            .is_some_and(|c| !c.is_empty()),
        tiers: config
            .tiers
            .iter()
            .map(|t| Tier {
                min_quantity: t.min_quantity,
                percent_off: t.percent_off,
            })
            .collect(),
    })
}

#[cfg(test)]
mod tests;
