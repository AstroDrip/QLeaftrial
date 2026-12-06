import { errorFromResponse } from "../../lib/api-error";
export type BlogBlock = { type: "paragraph" | "heading" | "quote" | "list"; text: string } | { type: "image"; imageId: string; text: string };
export type BlogImage = { id: string; alt: string };
export type BlogArticle = { id: string; slug: string; title: string; excerpt: string; author: string; topic: string; language: "en" | "ar"; content: BlogBlock[]; images: BlogImage[]; coverId: string | null; published: boolean; publishedAt: string | null };
export type BlogInput = Omit<BlogArticle, "id" | "images" | "publishedAt">;
export async function blogRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1${path}`, { ...init, credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json", ...init?.headers } });
  if (!response.ok) {
    if (response.status === 401 && path.startsWith("/admin/")) window.dispatchEvent(new Event("qleaves:admin-unauthorized"));
    throw await errorFromResponse(response);
  }
  return response.status === 204 ? undefined as T : response.json();
}
export const blogImageUrl = (id: string, admin = false) => `/api/v1/${admin ? "admin/" : ""}blog/images/${encodeURIComponent(id)}`;
