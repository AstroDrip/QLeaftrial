let contextualMessage: string | null = null;
const listeners = new Set<() => void>();

export function setPlantEnquiry(message: string): () => void {
  contextualMessage = message;
  listeners.forEach((listener) => listener());
  return () => {
    if (contextualMessage !== message) return;
    contextualMessage = null;
    listeners.forEach((listener) => listener());
  };
}

export function getPlantEnquiry(): string | null { return contextualMessage; }
export function subscribePlantEnquiry(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
