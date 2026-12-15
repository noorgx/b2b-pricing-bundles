//! Bundle expand and merge planning with no Shopify types.

#[derive(Debug, Clone, PartialEq)]
pub struct Component {
    pub variant_id: String,
    pub quantity: i32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Bundle {
    pub parent_variant_id: String,
    pub title: String,
    pub percent_off: f64,
    pub components: Vec<Component>,
}

#[derive(Debug, Clone)]
pub struct Line {
    pub id: String,
    pub quantity: i32,
    pub variant_id: Option<String>,
    /// Set by the storefront "build a bundle" block: the parent variant id this line belongs to.
    pub bundle_tag: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Plan {
    Expand {
        line_id: String,
        bundle: Bundle,
    },
    Merge {
        parent_variant_id: String,
        title: String,
        percent_off: f64,
        lines: Vec<(String, i32)>,
    },
}

const MAX_COMPONENT_QUANTITY: i32 = 2000;

fn valid(bundle: &Bundle) -> bool {
    !bundle.components.is_empty()
        && (0.0..=100.0).contains(&bundle.percent_off)
        && bundle
            .components
            .iter()
            .all(|c| c.quantity >= 1 && c.quantity <= MAX_COMPONENT_QUANTITY)
}

pub fn plan(bundles: &[Bundle], lines: &[Line]) -> Vec<Plan> {
    let bundles: Vec<&Bundle> = bundles.iter().filter(|b| valid(b)).collect();
    let mut plans = Vec::new();

    // 1. A bundle parent in the cart is expanded into its components.
    for line in lines {
        let Some(variant) = &line.variant_id else {
            continue;
        };
        if let Some(b) = bundles.iter().find(|b| &b.parent_variant_id == variant) {
            plans.push(Plan::Expand {
                line_id: line.id.clone(),
                bundle: (*b).clone(),
            });
        }
    }

    // 2. Component lines tagged for a bundle are merged, as many complete bundles as fit.
    for b in &bundles {
        let tagged: Vec<&Line> = lines
            .iter()
            .filter(|l| l.bundle_tag.as_deref() == Some(b.parent_variant_id.as_str()))
            .collect();
        if tagged.is_empty() {
            continue;
        }
        let available = |variant: &str| -> i32 {
            tagged
                .iter()
                .filter(|l| l.variant_id.as_deref() == Some(variant))
                .map(|l| l.quantity)
                .sum()
        };
        let complete = b
            .components
            .iter()
            .map(|c| available(&c.variant_id) / c.quantity)
            .min()
            .unwrap_or(0);
        if complete < 1 {
            continue;
        }
        let mut merge_lines = Vec::new();
        for c in &b.components {
            let mut needed = c.quantity * complete;
            for l in tagged
                .iter()
                .filter(|l| l.variant_id.as_deref() == Some(c.variant_id.as_str()))
            {
                if needed == 0 {
                    break;
                }
                let take = needed.min(l.quantity);
                merge_lines.push((l.id.clone(), take));
                needed -= take;
            }
        }
        plans.push(Plan::Merge {
            parent_variant_id: b.parent_variant_id.clone(),
            title: b.title.clone(),
            percent_off: b.percent_off,
            lines: merge_lines,
        });
    }
    plans
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kit() -> Bundle {
        Bundle {
            parent_variant_id: "P".into(),
            title: "Starter kit".into(),
            percent_off: 10.0,
            components: vec![
                Component {
                    variant_id: "A".into(),
                    quantity: 2,
                },
                Component {
                    variant_id: "B".into(),
                    quantity: 1,
                },
            ],
        }
    }

    fn line(id: &str, qty: i32, variant: &str, tag: Option<&str>) -> Line {
        Line {
            id: id.into(),
            quantity: qty,
            variant_id: Some(variant.into()),
            bundle_tag: tag.map(Into::into),
        }
    }

    #[test]
    fn parent_line_is_expanded() {
        let plans = plan(&[kit()], &[line("L1", 3, "P", None)]);
        assert_eq!(
            plans,
            vec![Plan::Expand {
                line_id: "L1".into(),
                bundle: kit()
            }]
        );
    }

    #[test]
    fn tagged_components_merge_into_complete_bundles() {
        let lines = [line("L1", 5, "A", Some("P")), line("L2", 2, "B", Some("P"))];
        let plans = plan(&[kit()], &lines);
        // 5 A / 2 per bundle = 2 bundles; 2 B / 1 = 2 bundles -> 2 bundles, 1 A left over
        assert_eq!(
            plans,
            vec![Plan::Merge {
                parent_variant_id: "P".into(),
                title: "Starter kit".into(),
                percent_off: 10.0,
                lines: vec![("L1".into(), 4), ("L2".into(), 2)],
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
        let lines = [
            line("L1", 1, "A", Some("P")),
            line("L3", 1, "A", Some("P")),
            line("L2", 1, "B", Some("P")),
        ];
        let plans = plan(&[kit()], &lines);
        match &plans[0] {
            Plan::Merge { lines, .. } => {
                assert_eq!(
                    lines,
                    &vec![("L1".into(), 1), ("L3".into(), 1), ("L2".into(), 1)]
                )
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn invalid_bundles_are_ignored() {
        let mut bad = kit();
        bad.components[0].quantity = 0;
        let mut pricey = kit();
        pricey.parent_variant_id = "Q".into();
        pricey.percent_off = 120.0;
        let lines = [line("L1", 1, "P", None), line("L2", 1, "Q", None)];
        assert!(plan(&[bad, pricey], &lines).is_empty());
    }
}
