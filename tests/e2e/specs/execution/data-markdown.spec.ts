import { test, expect } from "@playwright/test";
import { humanizeKey, renderDataAsMarkdown } from "@/src/features/execution/skills/runtime/utils/data-markdown";

test("field names are shown in sentence case", () => {
  expect(humanizeKey("customer_name")).toBe("Customer name");
  expect(humanizeKey("orderTotal")).toBe("Order total");
  expect(humanizeKey("SKU")).toBe("Sku");
  expect(humanizeKey("__")).toBe("__");
});

test("structured data renders to the same Markdown layout every time", () => {
  const report = {
    customer_name: "Avery",
    order_count: 0,
    active: false,
    note: null,
    tags: ["vip", "west"],
    empty: [],
    address: { city: "Lexington", geo: { lat: 38.04, details: { zone: { code: "E" } } } },
    items: [{ sku: "A-1", qty: 2 }, { sku: "B-2", qty: 1 }],
  };

  const expected = [
    "**Customer name:** Avery",
    "**Order count:** 0",
    "**Active:** false",
    "**Note:** None",
    "## Tags",
    "- vip\n- west",
    "**Empty:** None",
    "## Address",
    "**City:** Lexington",
    "### Geo",
    "**Lat:** 38.04",
    "#### Details",
    "**Zone**",
    "**Code:** E",
    "## Items",
    "### Item 1",
    "**Sku:** A-1",
    "**Qty:** 2",
    "### Item 2",
    "**Sku:** B-2",
    "**Qty:** 1",
  ].join("\n\n");
  expect(renderDataAsMarkdown(report)).toBe(expected);
  expect(renderDataAsMarkdown(report)).toBe(renderDataAsMarkdown(structuredClone(report)));
});

test("top-level arrays and scalars render without a wrapper", () => {
  expect(renderDataAsMarkdown([1, "two", true])).toBe("- 1\n- two\n- true");
  expect(renderDataAsMarkdown([{ id: 1 }])).toBe("## Item 1\n\n**Id:** 1");
  expect(renderDataAsMarkdown(42)).toBe("42");
  expect(renderDataAsMarkdown({})).toBe("None");
});
