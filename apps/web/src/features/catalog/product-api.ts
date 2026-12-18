import type {
  ProductDetail,
  ProductListParams,
  ProductListResponse,
  ProductSummary,
} from "./product-types.js";
import { ApiClientError, errorFromResponse } from "../../lib/api-error";
import type { CategorySeoState } from "../../../../api/src/lib/category-seo";

const BASE_URL = "/api/v1";
const DEFAULT_TIMEOUT_MS = 15_000;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  // If the caller provided their own signal, listen to it as well
  const abort = () => controller.abort();
  init?.signal?.addEventListener("abort", abort, { once: true });
  if (init?.signal?.aborted) abort();

  try {
    const response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { "Content-Type": "application/json", ...init?.headers },
    });

    if (!response.ok) {
      throw await errorFromResponse(response);
    }

    return await response.json() as T;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      if (init?.signal?.aborted) {
        throw error;
      }
      throw new ApiClientError("The request timed out", "API_TIMEOUT");
    }
    // Mobile WebKit throws "Load failed" on connection drops/offline; translate to clear message
    if (error instanceof TypeError) throw new ApiClientError("Connection failed", "NETWORK_CONNECTION_FAILED");
    if (error instanceof SyntaxError) throw new ApiClientError("Invalid API response", "INVALID_API_RESPONSE");
    throw error;
  } finally {
    clearTimeout(timeoutId);
    init?.signal?.removeEventListener("abort", abort);
  }
}


export const productApi = {
  categorySeo: async (slug: string, signal?: AbortSignal): Promise<CategorySeoState> => {
    const result = await request<{ state: CategorySeoState }>("/category-seo/" + encodeURIComponent(slug), { signal });
    const state = result?.state;
    if (!state || !["populated", "empty", "inactive", "invalid", "unavailable"].includes(state.kind) ||
        (state.kind === "populated" && (!Number.isSafeInteger(state.count) || state.count < 1))) {
      throw new ApiClientError("Invalid category response", "INVALID_API_RESPONSE");
    }
    return state;
  },
  list: (params: ProductListParams, signal?: AbortSignal): Promise<ProductListResponse> => {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== "") search.set(key, String(value));
    });
    return request<ProductListResponse>(`/products?${search}`, { signal });
  },
  detail: async (slug: string, signal?: AbortSignal): Promise<ProductDetail> => {
    const product = await request<ProductDetail>(`/products/${slug}`, { signal });
    if (!product || typeof product.slug !== "string" || typeof product.name !== "string" ||
        typeof product.description !== "string" || !Array.isArray(product.media)) {
      throw new ApiClientError("Invalid product response", "INVALID_API_RESPONSE");
    }
    return product;
  },
  filters: (): Promise<{
    totalProducts?: number;
    categories: string[];
    lights: string[];
    categoryLabels?: Record<string, string>;
    lightLabels?: Record<string, string>;
    categoryCounts?: Record<string, number>;
    categoryOrder?: string[];
    activeCategories?: string[];
    sizes?: Array<"small" | "medium" | "large">;
  }> => request("/products/filters"),
};

export type {
  ProductDetail,
  ProductListParams,
  ProductListResponse,
  ProductSummary,
};
