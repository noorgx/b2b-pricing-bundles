// Every Admin GraphQL document the app sends. tests/contract/admin-documents.test.ts
// validates each one against contracts/shopify/admin-2026-10.graphql.

export const DISCOUNT_CREATE = `#graphql
  mutation TierDiscountCreate($discount: DiscountAutomaticAppInput!) {
    discountAutomaticAppCreate(automaticAppDiscount: $discount) {
      automaticAppDiscount {
        discountId
        status
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`;

export const DISCOUNT_UPDATE = `#graphql
  mutation TierDiscountUpdate($id: ID!, $discount: DiscountAutomaticAppInput!) {
    discountAutomaticAppUpdate(id: $id, automaticAppDiscount: $discount) {
      automaticAppDiscount {
        discountId
        status
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`;

export const DISCOUNT_ACTIVATE = `#graphql
  mutation TierDiscountActivate($id: ID!) {
    discountAutomaticActivate(id: $id) {
      userErrors {
        field
        message
        code
      }
    }
  }
`;

export const DISCOUNT_DEACTIVATE = `#graphql
  mutation TierDiscountDeactivate($id: ID!) {
    discountAutomaticDeactivate(id: $id) {
      userErrors {
        field
        message
        code
      }
    }
  }
`;

export const DISCOUNT_DELETE = `#graphql
  mutation TierDiscountDelete($id: ID!) {
    discountAutomaticDelete(id: $id) {
      deletedAutomaticDiscountId
      userErrors {
        field
        message
        code
      }
    }
  }
`;

export const CART_TRANSFORMS = `#graphql
  query BundleCartTransforms {
    cartTransforms(first: 5) {
      nodes {
        id
        functionId
        config: metafield(namespace: "$app", key: "function-configuration") {
          compareDigest
        }
      }
    }
  }
`;

export const CART_TRANSFORM_CREATE = `#graphql
  mutation BundleCartTransformCreate($metafields: [MetafieldInput!]) {
    cartTransformCreate(functionHandle: "bundle-transform", blockOnFailure: false, metafields: $metafields) {
      cartTransform {
        id
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`;

export const METAFIELDS_SET = `#graphql
  mutation AppMetafieldsSet($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields {
        id
        compareDigest
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`;

export const SEARCH_PRODUCTS = `#graphql
  query PickerProducts($query: String) {
    products(first: 20, query: $query, sortKey: TITLE) {
      nodes {
        id
        title
        totalVariants
      }
    }
  }
`;

export const SEARCH_COLLECTIONS = `#graphql
  query PickerCollections($query: String) {
    collections(first: 20, query: $query, sortKey: TITLE) {
      nodes {
        id
        title
      }
    }
  }
`;

export const SEARCH_VARIANTS = `#graphql
  query PickerVariants($query: String) {
    productVariants(first: 20, query: $query) {
      nodes {
        id
        displayName
        price
      }
    }
  }
`;

export const NODES_EXIST = `#graphql
  query NodesExist($ids: [ID!]!) {
    nodes(ids: $ids) {
      id
    }
  }
`;

export const APP_INSTALLATION = `#graphql
  query SummaryOwners {
    currentAppInstallation {
      id
    }
    shop {
      id
    }
  }
`;

export const SHOP_INFO = `#graphql
  query ShopInfo {
    shop {
      name
      myshopifyDomain
      currencyCode
    }
  }
`;

export const ALL_DOCUMENTS = {
  DISCOUNT_CREATE,
  DISCOUNT_UPDATE,
  DISCOUNT_ACTIVATE,
  DISCOUNT_DEACTIVATE,
  DISCOUNT_DELETE,
  CART_TRANSFORMS,
  CART_TRANSFORM_CREATE,
  METAFIELDS_SET,
  SEARCH_PRODUCTS,
  SEARCH_COLLECTIONS,
  SEARCH_VARIANTS,
  NODES_EXIST,
  APP_INSTALLATION,
  SHOP_INFO,
};
