import { describe, expect, it } from "vitest";
import { appliedPrefix, readSqlMigrations, type HistoryRow } from "../scripts/sql-migrations.js";

const migrations = readSqlMigrations();
const history: HistoryRow[] = migrations.map(m => ({
  migration_name: m.name,
  checksum: m.checksum,
  finished_at: "finished",
  rolled_back_at: null
}));

describe("historical SQL migration register", () => {
  it("pins all 26 scripts and removes only the reviewed outer wrappers", () => {
    expect(migrations).toHaveLength(26);

    const inventory = migrations.find(m => m.name === "9i_remove_reseller_inventory")!;
    expect(inventory.sql).toContain("DO $$\nBEGIN");
    expect(inventory.sql).not.toMatch(/^BEGIN;$/m);
    expect(inventory.sql).not.toMatch(/^COMMIT;$/m);

    const reviews = migrations.find(m => m.name === "9m_review_invitations")!;
    expect(reviews.name).toBe("9m_review_invitations");
    expect(reviews.sql).toContain('FOREIGN KEY ("orderItemId", "productId")');
    expect(reviews.sql).toContain('ON DELETE SET NULL ("orderItemId")');
    expect(reviews.sql).toContain('CREATE TABLE public."ReviewInvitation"');
    expect(reviews.sql).toContain('"tokenCipher" TEXT NOT NULL');

    const security = migrations.find(m => m.name === "9n_review_invitation_security")!;
    expect(security.name).toBe("9n_review_invitation_security");
    expect(security.sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(security.sql).toContain("NO FORCE ROW LEVEL SECURITY");
    expect(security.sql).toContain("REVOKE ALL PRIVILEGES");
    expect(security.sql).toContain("PUBLIC, anon, authenticated");
  });

  it("accepts prefixes and both historical Windows checksum representations", () => {
    expect(appliedPrefix(migrations, [])).toBe(0);
    expect(appliedPrefix(migrations, history.slice(0, 18))).toBe(18);
    expect(appliedPrefix(migrations, history.slice(0, 23))).toBe(23);
    expect(appliedPrefix(migrations, history)).toBe(26);

    expect(
      appliedPrefix(
        migrations,
        history.map((h, i) => ({
          ...h,
          checksum: migrations[i].accepted.at(-1)!
        }))
      )
    ).toBe(26);

    expect(
      appliedPrefix(migrations, [
        { ...history[0], finished_at: null, rolled_back_at: "rolled back" },
        ...history
      ])
    ).toBe(26);
  });

  it("refuses unknown, incomplete, out-of-order, duplicate or changed entries", () => {
    for (const invalid of [
      [...history.slice(1)],
      [history[1], history[0]],
      [history[0], history[0]],
      [{ ...history[0], checksum: "wrong" }],
      [{ ...history[0], finished_at: null }],
      [{ ...history[0], migration_name: "unknown" }]
    ]) {
      expect(() => appliedPrefix(migrations, invalid)).toThrow(/ledger/);
    }
  });
});