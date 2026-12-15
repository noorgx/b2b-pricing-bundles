//! Bundle expand and merge planning with no Shopify types.
//!
//! Everything borrows from the function input: no string copies. Shopify ids share a
//! long prefix (`gid://shopify/ProductVariant/`), so ids are compared from the end,
//! where they differ. Measured with function-runner on a 200-line cart (artifacts/function-runs).

use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq)]
pub struct Component<'a> {
    pub variant_id: &'a str,
    pub quantity: i32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Bundle<'a> {
    pub parent_variant_id: &'a str,
    pub title: &'a str,
    pub percent_off: f64,
    pub components: Vec<Component<'a>>,
}

#[derive(Debug, Clone)]
pub struct Line<'a> {
    pub id: &'a str,
    pub quantity: i32,
    pub variant_id: Option<&'a str>,
    /// Set by the storefront "build a bundle" block: the parent variant id this line belongs to.
    pub bundle_tag: Option<&'a str>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Plan<'p, 'a> {
    Expand {
        line_id: &'a str,
        bundle: &'p Bundle<'a>,
    },
    Merge {
        bundle: &'p Bundle<'a>,
        lines: Vec<(&'a str, i32)>,
    },
}

const MAX_COMPONENT_QUANTITY: i32 = 2000;

/// Equality that checks the length, then the bytes from the end.
#[inline]
pub fn same_id(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().rev().eq(b.bytes().rev())
}

fn valid(bundle: &Bundle) -> bool {
    !bundle.components.is_empty()
        && (0.0..=100.0).contains(&bundle.percent_off)
        && bundle
            .components
            .iter()
            .all(|c| c.quantity >= 1 && c.quantity <= MAX_COMPONENT_QUANTITY)
}

pub fn plan<'p, 'a>(bundles: &'p [Bundle<'a>], lines: &[Line<'a>]) -> Vec<Plan<'p, 'a>> {
    let by_parent: HashMap<&str, &'p Bundle<'a>> = bundles
        .iter()
        .filter(|b| valid(b))
        .map(|b| (b.parent_variant_id, b))
        .collect();

    let mut plans = Vec::new();
    // Groups of tagged lines in cart order: (bundle, lines)
    let mut groups: Vec<(&'p Bundle<'a>, Vec<&Line<'a>>)> = Vec::new();
    let mut group_of: HashMap<&str, usize> = HashMap::new();

    for line in lines {
        let Some(variant) = line.variant_id else {
            continue;
        };
        // 1. A bundle parent in the cart is expanded into its components.
        if let Some(bundle) = by_parent.get(variant) {
            plans.push(Plan::Expand {
                line_id: line.id,
                bundle,
            });
            continue;
        }
        let Some(tag) = line.bundle_tag else {
            continue;
        };
        let Some(bundle) = by_parent.get(tag) else {
            continue;
        };
        let index = *group_of.entry(tag).or_insert_with(|| {
            groups.push((bundle, Vec::new()));
            groups.len() - 1
        });
        groups[index].1.push(line);
    }

    // 2. Tagged component lines are merged, as many complete bundles as fit.
    for (bundle, group) in groups {
        // Which component each line is, found once per line.
        let slots: Vec<Option<usize>> = group
            .iter()
            .map(|l| {
                let v = l.variant_id?;
                bundle
                    .components
                    .iter()
                    .position(|c| same_id(c.variant_id, v))
            })
            .collect();
        let mut available = vec![0i32; bundle.components.len()];
        for (line, slot) in group.iter().zip(&slots) {
            if let Some(i) = slot {
                available[*i] += line.quantity;
            }
        }
        let complete = bundle
            .components
            .iter()
            .zip(&available)
            .map(|(c, have)| have / c.quantity)
            .min()
            .unwrap_or(0);
        if complete < 1 {
            continue;
        }
        let mut needed: Vec<i32> = bundle
            .components
            .iter()
            .map(|c| c.quantity * complete)
            .collect();
        let mut merge_lines = Vec::new();
        for (line, slot) in group.iter().zip(&slots) {
            let Some(i) = slot else { continue };
            if needed[*i] == 0 {
                continue;
            }
            let take = needed[*i].min(line.quantity);
            merge_lines.push((line.id, take));
            needed[*i] -= take;
        }
        plans.push(Plan::Merge {
            bundle,
            lines: merge_lines,
        });
    }
    plans
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kit() -> Bundle<'static> {
        Bundle {
            parent_variant_id: "P",
            title: "Starter kit",
            percent_off: 10.0,
            components: vec![
                Component {
                    variant_id: "A",
                    quantity: 2,
                },
                Component {
                    variant_id: "B",
                    quantity: 1,
                },
            ],
        }
    }

    fn line(
        id: &'static str,
        qty: i32,
        variant: &'static str,
        tag: Option<&'static str>,
    ) -> Line<'static> {
        Line {
            id,
            quantity: qty,
            variant_id: Some(variant),
            bundle_tag: tag,
        }
    }

    #[test]
    fn parent_line_is_expanded() {
        let bundles = [kit()];
        let plans = plan(&bundles, &[line("L1", 3, "P", None)]);
        assert_eq!(
            plans,
            vec![Plan::Expand {
                line_id: "L1",
                bundle: &bundles[0]
            }]
        );
    }

    #[test]
    fn tagged_components_merge_into_complete_bundles() {
        let bundles = [kit()];
        let lines = [line("L1", 5, "A", Some("P")), line("L2", 2, "B", Some("P"))];
        // 5 A / 2 per bundle = 2 bundles; 2 B / 1 = 2 bundles -> 2 bundles, 1 A left over
        assert_eq!(
            plan(&bundles, &lines),
            vec![Plan::Merge {
                bundle: &bundles[0],
                lines: vec![("L1", 4), ("L2", 2)]
            }]
        );
    }

    #[test]
    fn untagged_components_are_left_alone() {
        let lines = [line("L1", 4, "A", None), line("L2", 2, "B", None)];
        assert!(plan(&[kit()], &lines).is_empty());
    }

    #[test]
    fn incomplete_bundle_is_not_merged() {
        let lines = [line("L1", 1, "A", Some("P")), line("L2", 5, "B", Some("P"))];
        assert!(plan(&[kit()], &lines).is_empty());
    }

    #[test]
    fn split_lines_of_one_component_are_combined() {
        let bundles = [kit()];
        let lines = [
            line("L1", 1, "A", Some("P")),
            line("L3", 1, "A", Some("P")),
            line("L2", 1, "B", Some("P")),
        ];
        match &plan(&bundles, &lines)[0] {
            Plan::Merge { lines, .. } => assert_eq!(lines, &vec![("L1", 1), ("L3", 1), ("L2", 1)]),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn invalid_bundles_are_ignored() {
        let mut bad = kit();
        bad.components[0].quantity = 0;
        let mut pricey = kit();
        pricey.parent_variant_id = "Q";
        pricey.percent_off = 120.0;
        let lines = [line("L1", 1, "P", None), line("L2", 1, "Q", None)];
        assert!(plan(&[bad, pricey], &lines).is_empty());
    }

    #[test]
    fn same_id_compares_from_the_end() {
        assert!(same_id(
            "gid://shopify/ProductVariant/12",
            "gid://shopify/ProductVariant/12"
        ));
        assert!(!same_id(
            "gid://shopify/ProductVariant/12",
            "gid://shopify/ProductVariant/13"
        ));
        assert!(!same_id(
            "gid://shopify/ProductVariant/1",
            "gid://shopify/ProductVariant/12"
        ));
    }
}
