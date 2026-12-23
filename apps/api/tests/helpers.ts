import { settleBackgroundWork } from "../src/lib/after-response.js";
import { first } from "../src/lib/db-query.js";
import type { ProductRow } from "../src/lib/db-rows.js";
import { fixtureWrite, fixtureStoreSettings } from "./sql-fixtures.js";
import request from "supertest";
import { createApp } from "../src/app";
import { seedDatabase } from "../scripts/seed";

type ValidOrder = {
  customerName: string;
  phone: string;
  email: string;
  addressLine1: string;
  area: string;
  deliveryNotes?: string;
  paymentMethod: "COD" | "FAWRAN";
  deliveryFeeQar: number;
  items: Array<{ productId: string; quantity: number; unitPriceQar?: number }>;
};

export async function resetDatabase(): Promise<void> {
  await settleBackgroundWork();
  await fixtureWrite("DELETE FROM public.\"RateLimitBucket\"",[]);
  await fixtureWrite("DELETE FROM public.\"AdminAuditLog\"",[]);
  await fixtureWrite("DELETE FROM public.\"NotificationOutbox\"",[]);
  await fixtureWrite("DELETE FROM public.\"CareTemplate\"",[]);
  await fixtureWrite("DELETE FROM public.\"ReviewInvitation\"",[]);
  await fixtureWrite("DELETE FROM public.\"OrderItem\"",[]);
  await fixtureWrite("DELETE FROM public.\"Order\"",[]);
  await fixtureWrite("DELETE FROM public.\"StoreSettings\"",[]);
  await fixtureWrite("DELETE FROM public.\"Review\"",[]);
  await fixtureWrite("DELETE FROM public.\"Product\"",[]);
  await fixtureWrite("DELETE FROM public.\"AdminUser\"",[]);
}

export async function seededProduct(slug: string) {
  await seedDatabase();
  await fixtureStoreSettings();
  const product = await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",[slug]);

  if (!product) {
    throw new Error(`Seeded product not found: ${slug}`);
  }

  return product;
}

export function validOrder(overrides: Partial<ValidOrder> = {}): ValidOrder {
  return {
    customerName: "Aisha Al-Mansoori",
    phone: "+974 5555 1234",
    email: "aisha@example.com",
    addressLine1: "12 Palm Street",
    area: "Doha",
    paymentMethod: "COD",
    deliveryFeeQar: 0,
    items: [],
    ...overrides,
  };
}

export async function loggedInAgent() {
  await seedDatabase();
  const agent = request.agent(createApp());
  // The disposable PostgreSQL suite supplies a dedicated test password.
  const password = process.env.QLEAVES_ADMIN_SEED_PASSWORD;
  const response = await agent.post("/api/v1/auth/login").send({ password });

  if (response.status !== 200) {
    throw new Error(`Development admin login failed with status ${response.status}`);
  }

  return agent;
}
