/** Eight-digit ordinary Qatar contact numbers; allow older clients to send spaces or the country prefix. */
export function isQatarContactPhone(value: string): boolean {
  const ascii = value.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) - (digit.charCodeAt(0) >= 0x6f0 ? 0x6f0 : 0x660)));
  const compact = ascii.replace(/[ ()-]/g, "");
  return /^(?:(?:\+974|00974|974))?[0-9]{8}$/.test(compact);
}
