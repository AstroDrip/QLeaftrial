import { describe, expect, it } from "vitest";
import { rows } from "../src/lib/db-query.js";
import { requiredSchemaState } from "../src/lib/schema-check.js";

const expectedTables = [
  "AdminAuditLog", "AdminUser", "BlogArticle", "BlogImage", "CareTemplate", "Category",
  "NotificationOutbox", "Order", "OrderDeliveryLocation", "OrderItem", "OrderReviewInvitation", "ReviewProduct",
  "Product", "ProductCategory", "ProductMedia", "RateLimitBucket",
  "Review", "ReviewInvitation", "Session", "StoreSettings",
  "qleaves_schema_migrations",
].sort();

describe("PostgreSQL database contract", () => {
  it("contains the complete application table set and all order-critical columns", async () => {
    const actual = await rows<{ table_name: string }>("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name");
    expect(actual.map(row => row.table_name).sort()).toEqual(expectedTables);
    expect(await requiredSchemaState()).toBe("current");
  });
});
