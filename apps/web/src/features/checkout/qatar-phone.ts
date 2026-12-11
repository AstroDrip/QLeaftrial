/** Qatar national contact number. The fixed prefix is rendered separately. */
export function qatarPhoneInput(raw: string, previous = ""): string {
  const ascii = raw.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) - (digit.charCodeAt(0) >= 0x6f0 ? 0x6f0 : 0x660)));
  const compact = ascii.replace(/[ ()-]/g, "");
  const local = compact.replace(/^(?:\+974|00974|974)(?=[0-9]{8}$)/, "");
  if (!/^[0-9]*$/.test(local) || local.length > 8) return previous;
  return local;
}
