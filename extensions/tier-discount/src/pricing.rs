//! Tier pricing rules with no Shopify types, so they can be tested directly.

#[derive(Debug, Clone, PartialEq)]
pub struct Tier {
    pub min_quantity: i32,
    pub percent_off: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Eligibility {
    B2bOnly,
    TaggedCustomers,
    Everyone,
}

impl Eligibility {
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "B2B_ONLY" => Some(Self::B2bOnly),
            "TAGGED_CUSTOMERS" => Some(Self::TaggedCustomers),
            "EVERYONE" => Some(Self::Everyone),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Rule {
    pub title: String,
    pub eligibility: Eligibility,
    pub product_ids: Vec<String>,
    pub restrict_to_collections: bool,
    pub tiers: Vec<Tier>,
}

#[derive(Debug, Clone, Default)]
pub struct Buyer {
    pub is_b2b: bool,
    pub has_matching_tag: bool,
}

#[derive(Debug, Clone)]
pub struct Line {
    pub id: String,
    pub quantity: i32,
    pub product_id: Option<String>,
    pub in_target_collection: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Decision {
    pub line_ids: Vec<(String, i32)>,
    pub percent_off: f64,
    pub tier_min_quantity: i32,
    pub message: String,
}

pub fn buyer_is_eligible(rule: &Rule, buyer: &Buyer) -> bool {
    match rule.eligibility {
        Eligibility::B2bOnly => buyer.is_b2b,
        Eligibility::TaggedCustomers => buyer.has_matching_tag,
        Eligibility::Everyone => true,
    }
}

fn line_is_targeted(rule: &Rule, line: &Line) -> bool {
    let Some(product_id) = &line.product_id else {
        return false; // gift cards, custom items
    };
    let product_listed = rule.product_ids.iter().any(|id| id == product_id);
    let no_scope = rule.product_ids.is_empty() && !rule.restrict_to_collections;
    no_scope || product_listed || (rule.restrict_to_collections && line.in_target_collection)
}

/// Highest tier whose threshold the quantity reaches. Tiers with bad values are skipped.
pub fn best_tier(tiers: &[Tier], quantity: i32) -> Option<&Tier> {
    tiers
        .iter()
        .filter(|t| t.min_quantity >= 1 && t.percent_off > 0.0 && t.percent_off <= 100.0)
        .filter(|t| quantity >= t.min_quantity)
        .max_by_key(|t| t.min_quantity)
}

/// Quantities of all targeted lines count together (mix and match across the rule's products).
pub fn decide(rule: &Rule, buyer: &Buyer, lines: &[Line]) -> Option<Decision> {
    if !buyer_is_eligible(rule, buyer) {
        return None;
    }
    let targeted: Vec<&Line> = lines
        .iter()
        .filter(|l| l.quantity > 0 && line_is_targeted(rule, l))
        .collect();
    let total: i32 = targeted.iter().map(|l| l.quantity).sum();
    let tier = best_tier(&rule.tiers, total)?;
    Some(Decision {
        line_ids: targeted
            .iter()
            .map(|l| (l.id.clone(), l.quantity))
            .collect(),
        percent_off: tier.percent_off,
        tier_min_quantity: tier.min_quantity,
        message: format!(
            "{}: {}+ units, {}% off",
            rule.title,
            tier.min_quantity,
            trim(tier.percent_off)
        ),
    })
}

fn trim(value: f64) -> String {
    let s = format!("{value:.2}");
    s.trim_end_matches('0').trim_end_matches('.').to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(eligibility: Eligibility) -> Rule {
        Rule {
            title: "Wholesale".into(),
            eligibility,
            product_ids: vec![
                "gid://shopify/Product/1".into(),
                "gid://shopify/Product/2".into(),
            ],
            restrict_to_collections: false,
            tiers: vec![
                Tier {
                    min_quantity: 10,
                    percent_off: 5.0,
                },
                Tier {
                    min_quantity: 50,
                    percent_off: 12.5,
                },
                Tier {
                    min_quantity: 100,
                    percent_off: 20.0,
                },
            ],
        }
    }

    fn line(id: &str, qty: i32, product: &str) -> Line {
        Line {
            id: id.into(),
            quantity: qty,
            product_id: Some(product.into()),
            in_target_collection: false,
        }
    }

    const B2B: Buyer = Buyer {
        is_b2b: true,
        has_matching_tag: false,
    };

    #[test]
    fn picks_highest_tier_reached() {
        let lines = [
            line("L1", 30, "gid://shopify/Product/1"),
            line("L2", 25, "gid://shopify/Product/2"),
        ];
        let d = decide(&rule(Eligibility::B2bOnly), &B2B, &lines).unwrap();
        assert_eq!(d.percent_off, 12.5);
        assert_eq!(d.tier_min_quantity, 50);
        assert_eq!(d.line_ids.len(), 2);
        assert_eq!(d.message, "Wholesale: 50+ units, 12.5% off");
    }

    #[test]
    fn below_first_tier_gives_nothing() {
        let lines = [line("L1", 9, "gid://shopify/Product/1")];
        assert!(decide(&rule(Eligibility::B2bOnly), &B2B, &lines).is_none());
    }

    #[test]
    fn exact_threshold_counts() {
        let lines = [line("L1", 10, "gid://shopify/Product/1")];
        assert_eq!(
            decide(&rule(Eligibility::B2bOnly), &B2B, &lines)
                .unwrap()
                .percent_off,
            5.0
        );
    }

    #[test]
    fn untargeted_products_do_not_count_or_get_discount() {
        let lines = [
            line("L1", 8, "gid://shopify/Product/1"),
            line("L9", 500, "gid://shopify/Product/9"),
        ];
        assert!(decide(&rule(Eligibility::B2bOnly), &B2B, &lines).is_none());
    }

    #[test]
    fn retail_buyer_gets_nothing_on_b2b_rule() {
        let lines = [line("L1", 200, "gid://shopify/Product/1")];
        assert!(decide(&rule(Eligibility::B2bOnly), &Buyer::default(), &lines).is_none());
    }

    #[test]
    fn tagged_rule_needs_tag() {
        let lines = [line("L1", 200, "gid://shopify/Product/1")];
        let r = rule(Eligibility::TaggedCustomers);
        assert!(decide(&r, &B2B, &lines).is_none());
        let tagged = Buyer {
            is_b2b: false,
            has_matching_tag: true,
        };
        assert_eq!(decide(&r, &tagged, &lines).unwrap().percent_off, 20.0);
    }

    #[test]
    fn collection_scope_uses_membership_flag() {
        let mut r = rule(Eligibility::Everyone);
        r.product_ids.clear();
        r.restrict_to_collections = true;
        let mut l = line("L1", 12, "gid://shopify/Product/7");
        assert!(decide(&r, &Buyer::default(), &[l.clone()]).is_none());
        l.in_target_collection = true;
        assert_eq!(
            decide(&r, &Buyer::default(), &[l]).unwrap().percent_off,
            5.0
        );
    }

    #[test]
    fn empty_scope_means_all_products() {
        let mut r = rule(Eligibility::Everyone);
        r.product_ids.clear();
        let lines = [line("L1", 10, "gid://shopify/Product/42")];
        assert!(decide(&r, &Buyer::default(), &lines).is_some());
    }

    #[test]
    fn bad_tiers_are_ignored() {
        let tiers = [
            Tier {
                min_quantity: 0,
                percent_off: 50.0,
            },
            Tier {
                min_quantity: 5,
                percent_off: 150.0,
            },
            Tier {
                min_quantity: 5,
                percent_off: -1.0,
            },
            Tier {
                min_quantity: 3,
                percent_off: 2.0,
            },
        ];
        assert_eq!(best_tier(&tiers, 10).unwrap().percent_off, 2.0);
    }

    #[test]
    fn lines_without_product_are_skipped() {
        let mut r = rule(Eligibility::Everyone);
        r.product_ids.clear();
        let l = Line {
            id: "L1".into(),
            quantity: 99,
            product_id: None,
            in_target_collection: false,
        };
        assert!(decide(&r, &Buyer::default(), &[l]).is_none());
    }
}
