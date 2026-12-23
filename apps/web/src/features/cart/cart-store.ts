import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { ProductMedia } from "../catalog/product-types";

export type CartProduct = {
  id: string;
  slug: string;
  name: string;
  nameAr?: string | null;
  priceQar: number;
  category?: string | null;
  categoryParent?: string | null;
  image: ProductMedia | null;
};

export type CartItem = CartProduct & {
  quantity: number;
};

type CartState = {
  items: CartItem[];
  addItem: (product: CartProduct) => boolean;
  setQuantity: (id: string, quantity: number) => void;
  removeItem: (id: string) => void;
  clear: () => void;
};

export const MAX_CART_QUANTITY = 100;

function clampQuantity(quantity: number): number {
  return Math.max(0, Math.min(Math.trunc(quantity), MAX_CART_QUANTITY));
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      addItem: (product) => {
        if (product.priceQar <= 0) return false;
        const existing = get().items.find((item) => item.id === product.id);
        if (existing && existing.quantity >= MAX_CART_QUANTITY) return false;

        set((state) => {
          const current = state.items.find((item) => item.id === product.id);
          if (!current) {
            return { items: [...state.items, { ...product, quantity: 1 }] };
          }
          return {
            items: state.items.map((item) =>
              item.id === product.id
                ? {
                    ...item,
                    ...product,
                    quantity: clampQuantity(item.quantity + 1),
                  }
                : item,
            ),
          };
        });
        return true;
      },
      setQuantity: (id, quantity) =>
        set((state) => ({
          items: state.items
            .map((item) =>
              item.id === id
                ? { ...item, quantity: clampQuantity(quantity) }
                : item,
            )
            .filter((item) => item.quantity > 0),
        })),
      removeItem: (id) =>
        set((state) => ({ items: state.items.filter((item) => item.id !== id) })),
      clear: () => set({ items: [] }),
    }),
    {
      name: "qleaves-cart",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ items: state.items }),
    },
  ),
);

export function cartSubtotal(items: CartItem[]): number {
  return items.reduce(
    (total, item) => total + item.priceQar * item.quantity,
    0,
  );
}
