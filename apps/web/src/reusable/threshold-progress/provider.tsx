import { createContext, useContext, useState, type ReactNode } from "react";
import { createThresholdStore, freeDeliveryProgress, useFreeDeliveryController } from "./free-delivery-store";

export type ProgressCopy = {
  label: string;
  subject: string;
  unlockedLead: string;
  remainingLead: (amount: number) => string;
  note: string;
};
type Config = {
  total: number;
  threshold: number;
  currency: string;
  language: string;
  copy: ProgressCopy;
  store: ReturnType<typeof createThresholdStore>;
};
const Context = createContext<Config | null>(null);
export function useThresholdConfig() {
  const value = useContext(Context);
  if (!value) throw new Error("Progress components require ThresholdProgressProvider");
  return value;
}
function Controller() { useFreeDeliveryController(); return null; }

/** One independent animation state per provider; no application/cart dependencies. */
export function ThresholdProgressProvider({ children, total, threshold, currency, language = "en", copy, ...options }: Omit<Config, "store"> & { children: ReactNode; store?: Config["store"] }) {
  total = Number.isFinite(total) ? Math.max(0, total) : 0;
  const progress = freeDeliveryProgress(total, threshold);
  const [store] = useState(() => options.store ?? createThresholdStore(progress.unlocked));
  return <Context.Provider value={{ total, threshold, currency, language, copy, store }}><Controller />{children}</Context.Provider>;
}
