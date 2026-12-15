// Demo catalog: a wholesale coffee supplier. Ids are stable so tests can name them.
const catalog = [
  {
    title: "House Espresso Blend",
    type: "Coffee",
    tags: ["espresso", "wholesale"],
    variants: [
      ["250 g", "9.50"],
      ["1 kg", "32.00"],
      ["5 kg", "145.00"],
    ],
  },
  {
    title: "Ethiopia Guji Natural",
    type: "Coffee",
    tags: ["single-origin"],
    variants: [
      ["250 g", "13.00"],
      ["1 kg", "44.00"],
    ],
  },
  {
    title: "Colombia Decaf",
    type: "Coffee",
    tags: ["decaf"],
    variants: [
      ["250 g", "11.00"],
      ["1 kg", "38.00"],
    ],
  },
  {
    title: "Brazil Cerrado",
    type: "Coffee",
    tags: ["espresso"],
    variants: [
      ["1 kg", "28.00"],
      ["5 kg", "128.00"],
    ],
  },
  {
    title: "Oat Milk Barista Edition",
    type: "Dairy alternative",
    tags: ["milk"],
    variants: [
      ["1 L", "3.20"],
      ["Case of 12", "34.00"],
    ],
  },
  {
    title: "Paper Cups 8 oz",
    type: "Packaging",
    tags: ["cups"],
    variants: [
      ["Sleeve of 50", "4.50"],
      ["Box of 1000", "72.00"],
    ],
  },
  {
    title: "Paper Cups 12 oz",
    type: "Packaging",
    tags: ["cups"],
    variants: [
      ["Sleeve of 50", "5.20"],
      ["Box of 1000", "84.00"],
    ],
  },
  {
    title: "Steel Tamper 58 mm",
    type: "Equipment",
    tags: ["barista"],
    variants: [["Default", "39.00"]],
  },
  {
    title: "Milk Pitcher 600 ml",
    type: "Equipment",
    tags: ["barista"],
    variants: [["Default", "24.00"]],
  },
  {
    title: "Burr Grinder Pro",
    type: "Equipment",
    tags: ["equipment"],
    variants: [["Default", "649.00"]],
  },
  {
    title: "Cleaning Tablets",
    type: "Supplies",
    tags: ["cleaning"],
    variants: [["Tub of 100", "18.00"]],
  },
  {
    title: "Espresso Starter Kit",
    type: "Bundle",
    tags: ["bundle"],
    variants: [["Default", "89.00"]],
  },
  {
    title: "Cafe Opening Pack",
    type: "Bundle",
    tags: ["bundle"],
    variants: [["Default", "799.00"]],
  },
];

export function seed() {
  const products = [];
  const variants = [];
  catalog.forEach((c, i) => {
    const productId = `gid://shopify/Product/${1001 + i}`;
    products.push({
      id: productId,
      title: c.title,
      handle: c.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, ""),
      productType: c.type,
      tags: c.tags,
      status: "ACTIVE",
      vendor: "Demo B2B Coffee Supply",
      totalVariants: c.variants.length,
      createdAt: "2026-11-01T09:00:00Z",
      updatedAt: "2026-12-01T09:00:00Z",
    });
    c.variants.forEach(([title, price], j) => {
      variants.push({
        id: `gid://shopify/ProductVariant/${(1001 + i) * 10 + j}`,
        productId,
        title,
        price,
        sku: `${c.title
          .split(" ")
          .map((w) => w[0])
          .join("")
          .toUpperCase()}-${j + 1}`,
        availableForSale: true,
        inventoryQuantity: 500,
      });
    });
  });
  const byTitle = (t) => products.find((p) => p.title === t).id;
  const collections = [
    {
      id: "gid://shopify/Collection/501",
      title: "Coffee",
      handle: "coffee",
      productIds: [
        "House Espresso Blend",
        "Ethiopia Guji Natural",
        "Colombia Decaf",
        "Brazil Cerrado",
      ].map(byTitle),
    },
    {
      id: "gid://shopify/Collection/502",
      title: "Cafe Supplies",
      handle: "cafe-supplies",
      productIds: [
        "Oat Milk Barista Edition",
        "Paper Cups 8 oz",
        "Paper Cups 12 oz",
        "Cleaning Tablets",
      ].map(byTitle),
    },
    {
      id: "gid://shopify/Collection/503",
      title: "Barista Tools",
      handle: "barista-tools",
      productIds: [
        "Steel Tamper 58 mm",
        "Milk Pitcher 600 ml",
        "Burr Grinder Pro",
      ].map(byTitle),
    },
  ];
  return { products, variants, collections };
}
