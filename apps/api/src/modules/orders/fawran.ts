// These values are approved public receiving details. Never use online banking credentials here.
export function fawranRecipient() {
  const name = process.env.FAWRAN_RECIPIENT_NAME?.trim();
  const identifier = process.env.FAWRAN_RECIPIENT_IDENTIFIER?.trim();
  return name && identifier ? { name, identifier } : null;
}
