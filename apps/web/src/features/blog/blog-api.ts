import { errorFromResponse } from "../../lib/api-error";
export type BlogBlock = { type: "paragraph" | "heading" | "quote" | "list"; text: string } | { type: "image"; imageId: string; text: string };
export type BlogImage = { id: string; alt: string };
export const PROJECT_SECTORS = ["office", "home", "hospitality", "retail", "event", "landscape", "other"] as const;
export type ProjectSector = typeof PROJECT_SECTORS[number];
export const sectorName = (sector: ProjectSector, isArabic: boolean) => (isArabic
  ? { office: "مكاتب", home: "منازل", hospitality: "فنادق ومقاهٍ", retail: "متاجر", event: "فعاليات", landscape: "تنسيق خارجي", other: "مشاريع أخرى" }
  : { office: "Offices", home: "Homes", hospitality: "Hotels & cafés", retail: "Retail", event: "Events", landscape: "Landscaping", other: "Other spaces" })[sector];
export type ProjectDetails = { sector: ProjectSector; location: string; client: string; completedOn: string; plantCount: number | null; titleAr: string; excerptAr: string; productIds: string[]; beforeId: string | null; afterId: string | null };
export type UsedPlant = { id: string; slug: string; name: string; nameAr: string | null; priceQar: number; imageUrl: string | null };
export type BlogArticle = { kind?: "story" | "project"; featured?: boolean; project?: ProjectDetails | null; plants?: UsedPlant[]; id: string; slug: string; title: string; excerpt: string; author: string; topic: string; language: "en" | "ar"; content: BlogBlock[]; images: BlogImage[]; coverId: string | null; published: boolean; publishedAt: string | null };
export type BlogInput = Omit<BlogArticle, "id" | "images" | "publishedAt" | "plants">;
export async function blogRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1${path}`, { ...init, credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json", ...init?.headers } });
  if (!response.ok) {
    if (response.status === 401 && path.startsWith("/admin/")) window.dispatchEvent(new Event("qleaves:admin-unauthorized"));
    throw await errorFromResponse(response);
  }
  return response.status === 204 ? undefined as T : response.json();
}
export const blogImageUrl = (id: string, admin = false) => `/api/v1/${admin ? "admin/" : ""}blog/images/${encodeURIComponent(id)}`;
