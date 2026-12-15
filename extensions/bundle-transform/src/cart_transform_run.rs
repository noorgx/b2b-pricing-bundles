use crate::bundles::{self, Bundle, Component, Line, Plan};
use crate::schema;
use crate::schema::cart_transform_run::input::cart::lines::Merchandise;
use shopify_function::prelude::*;
use shopify_function::Result;

/// JSON stored by the admin app in the cart transform's `$app:function-configuration` metafield.
/// Contract: contracts/bundle-configuration.schema.json
#[derive(Debug, Deserialize, PartialEq)]
#[shopify_function(rename_all = "camelCase")]
pub struct Configuration {
    pub bundles: Vec<ConfigBundle>,
}

#[derive(Debug, Deserialize, PartialEq)]
#[shopify_function(rename_all = "camelCase")]
pub struct ConfigBundle {
    pub parent_variant_id: String,
    pub title: String,
    pub percent_off: f64,
    pub components: Vec<ConfigComponent>,
}

#[derive(Debug, Deserialize, PartialEq)]
#[shopify_function(rename_all = "camelCase")]
pub struct ConfigComponent {
    pub variant_id: String,
    pub quantity: i32,
}

#[shopify_function]
fn cart_transform_run(
    input: schema::cart_transform_run::Input,
) -> Result<schema::CartTransformRunResult> {
    let Some(config) = input
        .cart_transform()
        .configuration()
        .map(|m| m.json_value())
    else {
        return Ok(schema::CartTransformRunResult { operations: vec![] });
    };
    let bundles: Vec<Bundle> = config
        .bundles
        .iter()
        .map(|b| Bundle {
            parent_variant_id: &b.parent_variant_id,
            title: &b.title,
            percent_off: b.percent_off,
            components: b
                .components
                .iter()
                .map(|c| Component {
                    variant_id: &c.variant_id,
                    quantity: c.quantity,
                })
                .collect(),
        })
        .collect();

    let lines: Vec<Line> = input
        .cart()
        .lines()
        .iter()
        .map(|l| Line {
            id: l.id(),
            quantity: *l.quantity(),
            variant_id: match l.merchandise() {
                Merchandise::ProductVariant(v) => Some(v.id().as_str()),
                _ => None,
            },
            bundle_tag: l.bundle_id().and_then(|a| a.value().map(String::as_str)),
        })
        .collect();

    let operations = bundles::plan(&bundles, &lines)
        .into_iter()
        .map(to_operation)
        .collect();
    Ok(schema::CartTransformRunResult { operations })
}

fn discount(percent_off: f64) -> Option<schema::PriceAdjustment> {
    (percent_off > 0.0).then_some(schema::PriceAdjustment {
        percentage_decrease: Some(schema::PriceAdjustmentValue {
            value: Decimal(percent_off),
        }),
    })
}

fn to_operation(plan: Plan) -> schema::Operation {
    match plan {
        Plan::Expand { line_id, bundle } => {
            schema::Operation::LineExpand(schema::LineExpandOperation {
                cart_line_id: line_id.to_string(),
                title: Some(bundle.title.to_string()),
                image: None,
                price: discount(bundle.percent_off),
                expanded_cart_items: bundle
                    .components
                    .iter()
                    .map(|c| schema::ExpandedItem {
                        merchandise_id: c.variant_id.to_string(),
                        quantity: c.quantity,
                        price: None,
                        attributes: None,
                    })
                    .collect(),
            })
        }
        Plan::Merge { bundle, lines } => {
            schema::Operation::LinesMerge(schema::LinesMergeOperation {
                parent_variant_id: bundle.parent_variant_id.to_string(),
                title: Some(bundle.title.to_string()),
                image: None,
                attributes: None,
                price: discount(bundle.percent_off),
                cart_lines: lines
                    .into_iter()
                    .map(|(id, quantity)| schema::CartLineInput {
                        cart_line_id: id.to_string(),
                        quantity,
                    })
                    .collect(),
            })
        }
    }
}

#[cfg(test)]
mod tests;
