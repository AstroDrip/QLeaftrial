import request from "supertest";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { seedDatabase } from "../prisma/seed";

type ValidOrder = {
  customerName: string;
  phone: string;
  email: string;
  addressLine1: string;
  area: string;
  deliveryNotes?: string;
  paymentMethod: "COD" | "PAYMENT_LINK" | "FAWRAN";
  deliveryFeeQar: number;
  items: Array<{ productId: string; quantity: number; unitPriceQar?: number }>;
};

export async function resetDatabase(): Promise<void> {
  await prisma.rateLimitBucket.deleteMany();
  await prisma.inventoryMovement.deleteMany();
  await (prisma as any).adminAuditLog.deleteMany();
  await (prisma as any).notificationOutbox.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.storeSettings.deleteMany();
  await prisma.review.deleteMany();
  await prisma.product.deleteMany();
  await prisma.adminUser.deleteMany();
}

export async function seededProduct(slug: string) {
  await seedDatabase();
  await prisma.storeSettings.upsert({
    where: { id: "storefront" },
    create: { id: "storefront", deliveryFeeQar: 0 },
    update: {},
  });
  const product = await prisma.product.findUnique({ where: { slug } });

  if (!product) {
    throw new Error(`Seeded product not found: ${slug}`);
  }

  return product;
}

export async function inventoryFor(productId: string) {
  const inventory = await prisma.inventory.findUnique({ where: { productId } });

  if (!inventory) {
    throw new Error(`Inventory not found for product: ${productId}`);
  }

  return inventory;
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
  // SQLite test runs use the development seed password; the PostgreSQL run seeds its own (tests/pg/use-pg-database.ts).
  const password = process.env.QLEAVES_DATABASE_PROVIDER === "postgresql" ? process.env.QLEAVES_ADMIN_SEED_PASSWORD : "taimuomar";
  const response = await agent.post("/api/v1/auth/login").send({ password });

  if (response.status !== 200) {
    throw new Error(`Development admin login failed with status ${response.status}`);
  }

  return agent;
}
