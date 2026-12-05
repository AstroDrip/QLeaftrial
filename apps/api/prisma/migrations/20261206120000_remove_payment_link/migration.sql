-- Remove the legacy paymentUrl column from the Order table.
--
-- SQLite stores enums as TEXT, so there is no enum type to change: the
-- PaymentMethod value set is enforced at the application/Prisma level and by
-- the updated schema.prisma (COD and FAWRAN only).
--
-- paymentUrl was exclusively associated with the removed Payment Link method
-- and has no active consumers in the application code.

ALTER TABLE "Order" DROP COLUMN "paymentUrl";
