import { describe, expect, it } from "vitest";
import { parseUtcTimestamp, safeDbInteger, utcTimestamp } from "../src/lib/pg-values.js";
import { isConstraintViolation, isMissingPgSchema, isPgUnavailable, isTransactionConflict } from "../src/lib/pg-errors.js";

describe("PostgreSQL value and error contracts", () => {
  it("uses explicit UTC independent of the machine timezone", () => {
    const value = new Date("2026-12-13T21:45:00.123Z");
    expect(utcTimestamp(value)).toBe("2026-12-13T21:45:00.123");
    expect(parseUtcTimestamp("2026-12-13 21:45:00.123456").toISOString()).toBe(value.toISOString());
    expect(() => utcTimestamp(new Date(NaN))).toThrow(RangeError);
    expect(() => parseUtcTimestamp("infinity")).toThrow(RangeError);
  });
  it("does not silently round database integer totals", () => {
    expect(safeDbInteger("9007199254740991")).toBe(Number.MAX_SAFE_INTEGER);
    expect(safeDbInteger(22n)).toBe(22);
    for (const value of ["9007199254740992", "1.2", "", NaN]) expect(() => safeDbInteger(value)).toThrow(RangeError);
  });
  it("distinguishes expected constraints and error classes", () => {
    expect(isConstraintViolation({ code: "23505", constraint: "Order_idempotencyKey_key" }, "23505", "Order_idempotencyKey_key")).toBe(true);
    expect(isConstraintViolation({ code: "23505", constraint: "Order_orderNumber_key" }, "23505", "Order_idempotencyKey_key")).toBe(false);
    expect(isTransactionConflict({ code: "40001" })).toBe(true);
    expect(isTransactionConflict({ code: "40P01" })).toBe(true);
    expect(isTransactionConflict({ code: "08006" })).toBe(false);
    expect(isPgUnavailable({ code: "08006" })).toBe(true);
    expect(isPgUnavailable({ code: "23505" })).toBe(false);
    expect(isMissingPgSchema({ code: "42703" })).toBe(true);
    expect(isMissingPgSchema({ code: "08006" })).toBe(false);
  });
});
