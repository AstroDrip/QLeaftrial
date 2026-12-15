import { managementAuditRow, insertAudit, type Actor } from "./audit.js";
import { first, execute, transaction, type DbValue } from "../../lib/db-query.js";
import type { QueryExecutor } from "../../lib/pg-transaction.js";
const SETTINGS_ID = "storefront";
type Settings = { orderingEnabled: boolean; commercialRegistration: string | null; ecommerceLicense: string | null; businessAddress: string | null; supportEmail: string | null; supportPhone: string | null };
const fields = ["orderingEnabled", "commercialRegistration", "ecommerceLicense", "businessAddress", "supportEmail", "supportPhone"] as const;
const projection = fields.map(key => `"${key}"`).join(",");
async function read(tx?: QueryExecutor, lock = false) {
  return first<Settings>(`SELECT ${projection} FROM public."StoreSettings" WHERE "id"=$1${lock ? " FOR UPDATE" : ""}`, [SETTINGS_ID], tx);
}
async function ensure(tx: QueryExecutor) {
  await execute('INSERT INTO public."StoreSettings" ("id","updatedAt") VALUES ($1,$2) ON CONFLICT ("id") DO NOTHING', [SETTINGS_ID, new Date()], tx);
}
export async function getStoreSettings(): Promise<Settings> {
  const existing = await read();
  if (existing) return existing;
  return transaction(async tx => { await ensure(tx); const value = await read(tx); if (!value) throw new Error("Store settings missing after initialization"); return value; });
}
export async function updateStoreSettings(updates: Partial<Settings>, actor: Actor = { id: null, name: "Admin" }): Promise<Settings> {
  return transaction(async tx => {
    // Serialize initialization and updates; do not overwrite unrelated fields.
    const initial = await read(tx, true);
    if (!initial) await ensure(tx);
    const before = initial ?? await read(tx, true);
    if (!before) throw new Error("Store settings missing");
    const keys = fields.filter(key => updates[key] !== undefined);
    const changed = keys.filter(key => !initial || !Object.is(before[key], updates[key]));
    let after = before;
    if (keys.length) {
      const values: DbValue[] = keys.map(key => updates[key]!);
      const assignments = keys.map((key, i) => `"${key}"=$${i+1}`);
      values.push(new Date(), SETTINGS_ID);
      const result = await first<Settings>(`UPDATE public."StoreSettings" SET ${assignments.join(",")},"updatedAt"=$${values.length-1} WHERE "id"=$${values.length} RETURNING ${projection}`, values, tx);
      if (!result) throw new Error("Store settings update lost");
      after = result;
    }
    if (changed.length) await insertAudit(tx, managementAuditRow(actor, "store.settings", { fields: changed, ...(changed.includes("orderingEnabled") ? { orderingEnabled: { from: initial?.orderingEnabled ?? null, to: after.orderingEnabled } } : {}) }));
    return after;
  });
}
