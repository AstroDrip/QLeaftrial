/** Editorial classifications: assign only when supported by verified product details. */
export const SHOP_SPACES = [
  { key: "corner", en: "Corner Plants", ar: "نباتات الزوايا" },
  { key: "window", en: "Window Plants", ar: "نباتات النوافذ" },
  { key: "desk", en: "Desk Plants", ar: "نباتات المكاتب" },
  { key: "floor", en: "Floor Plants", ar: "نباتات أرضية" },
  { key: "shelf", en: "Shelf Plants", ar: "نباتات الرفوف" },
  { key: "hanging", en: "Hanging Plants", ar: "نباتات معلقة" },
] as const;
export type ShopSpace = typeof SHOP_SPACES[number]["key"];
