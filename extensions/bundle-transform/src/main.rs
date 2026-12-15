use shopify_function::prelude::*;
use std::process;

pub mod bundles;
pub mod cart_transform_run;

#[typegen("./schema.graphql")]
pub mod schema {
    #[query(
        "./src/cart_transform_run.graphql",
        custom_scalar_overrides = {
            "Input.cartTransform.configuration.jsonValue" => super::cart_transform_run::Configuration,
        }
    )]
    pub mod cart_transform_run {}
}

fn main() {
    log!("Invoke a named export");
    process::abort();
}
