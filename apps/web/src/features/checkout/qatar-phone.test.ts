import { describe, expect, it } from "vitest";
import { qatarPhoneInput } from "./qatar-phone";
describe("Qatar checkout phone", () => {
  it.each(["55551234", "+974 5555 1234", "00974 5555 1234", "97455551234", "٥٥٥٥١٢٣٤", "۵۵۵۵۱۲۳۴"])("normalizes %s to eight national digits", raw => expect(qatarPhoneInput(raw)).toBe("55551234"));
  it.each(["+91 9876543210", "555512345", "text", "+9745555"])("refuses %s without truncating a different number", raw => expect(qatarPhoneInput(raw, "5555")).toBe("5555"));
});
