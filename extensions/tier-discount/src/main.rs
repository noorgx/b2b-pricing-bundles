use shopify_function::prelude::*;
use std::process;

pub mod cart_lines_discounts_generate_run;
pub mod pricing;

#[typegen("./schema.graphql")]
pub mod schema {
    #[query(
        "./src/cart_lines_discounts_generate_run.graphql",
        custom_scalar_overrides = {
            "Input.discount.configuration.jsonValue" => super::cart_lines_discounts_generate_run::Configuration,
        }
    )]
    pub mod cart_lines_discounts_generate_run {}
}

fn main() {
    log!("Invoke a named export");
    process::abort();
}
