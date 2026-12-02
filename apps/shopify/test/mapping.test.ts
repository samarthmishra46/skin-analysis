import { describe, expect, it } from "vitest";
import {
  attributionFromOrder,
  forwardQuery,
  productsFromBulkJsonl,
  toCatalogInput,
} from "../app/lib/mapping";

describe("toCatalogInput", () => {
  it("maps a GraphQL product with variants, image, ingredients and stock", () => {
    const input = toCatalogInput(
      {
        id: "gid://shopify/Product/1",
        title: "Niacinamide Serum",
        description: "Pores",
        productType: "Serum",
        handle: "niacinamide-serum",
        onlineStoreUrl: null,
        tags: ["oily"],
        status: "ACTIVE",
        ingredients: { value: "Aqua, Niacinamide 10%" },
        media: { nodes: [{ preview: { image: { url: "https://cdn.shopify.com/a.jpg" } } }] },
        variants: {
          nodes: [
            {
              id: "gid://shopify/ProductVariant/11",
              title: "30ml",
              sku: "N30",
              price: "599.00",
              availableForSale: false,
            },
            {
              id: "gid://shopify/ProductVariant/12",
              title: "60ml",
              sku: "N60",
              price: "999.00",
              availableForSale: true,
            },
          ],
        },
      },
      "demo.myshopify.com",
      "INR",
    )!;
    expect(input).toMatchObject({
      externalId: "gid://shopify/Product/1",
      url: "https://demo.myshopify.com/products/niacinamide-serum",
      imageUrl: "https://cdn.shopify.com/a.jpg",
      price: 599,
      inStock: true,
      published: true,
      ingredients: "Aqua, Niacinamide 10%",
    });
    expect(input.variants).toHaveLength(2);
  });

  it("marks drafts unpublished and fully sold-out products out of stock", () => {
    const input = toCatalogInput(
      {
        id: "gid://shopify/Product/2",
        title: "X",
        handle: "x",
        status: "DRAFT",
        variants: {
          nodes: [{ id: "gid://shopify/ProductVariant/21", title: "D", availableForSale: false }],
        },
      },
      "s.myshopify.com",
    )!;
    expect(input.published).toBe(false);
    expect(input.inStock).toBe(false);
  });
});

describe("productsFromBulkJsonl", () => {
  it("reassembles parents and children", () => {
    const jsonl = [
      JSON.stringify({ id: "gid://shopify/Product/1", title: "A", handle: "a", status: "ACTIVE" }),
      JSON.stringify({
        preview: { image: { url: "https://cdn/a.jpg" } },
        __parentId: "gid://shopify/Product/1",
      }),
      JSON.stringify({
        id: "gid://shopify/ProductVariant/9",
        title: "Default",
        price: "10.00",
        availableForSale: true,
        __parentId: "gid://shopify/Product/1",
      }),
      JSON.stringify({ id: "gid://shopify/Product/2", title: "B", handle: "b", status: "ACTIVE" }),
      "",
    ].join("\n");
    const products = productsFromBulkJsonl(jsonl);
    expect(products).toHaveLength(2);
    expect(products[0]!.variants!.nodes[0]!.id).toBe("gid://shopify/ProductVariant/9");
    expect(products[0]!.media!.nodes![0]!.preview!.image!.url).toBe("https://cdn/a.jpg");
    expect(products[1]!.variants!.nodes).toEqual([]);
  });
});

describe("attributionFromOrder", () => {
  it("keeps only lines added from a scan", () => {
    const a = attributionFromOrder({
      id: 1001,
      admin_graphql_api_id: "gid://shopify/Order/1001",
      currency: "INR",
      line_items: [
        {
          product_id: 1,
          price: "599.00",
          quantity: 2,
          properties: [{ name: "_skinscan_id", value: "abc123" }],
        },
        { product_id: 2, price: "100.00", quantity: 1, properties: [] },
        {
          product_id: null,
          price: "5.00",
          quantity: 1,
          properties: [{ name: "_skinscan_id", value: "abc123" }],
        },
      ],
    });
    expect(a).toEqual({
      orderId: "gid://shopify/Order/1001",
      currency: "INR",
      lines: [{ scanId: "abc123", productId: "gid://shopify/Product/1", valueMinor: 119800 }],
    });
  });
});

describe("forwardQuery", () => {
  it("drops app-proxy signature params", () => {
    const q = new URLSearchParams(
      "shop=a.myshopify.com&timestamp=1&signature=x&path_prefix=/apps/skinscan&anonId=abc",
    );
    expect(forwardQuery(q)).toBe("?anonId=abc");
    expect(forwardQuery(new URLSearchParams("signature=x"))).toBe("");
  });
});
