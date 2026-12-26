import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { adminApi } from "./admin-api";
import { PROJECT_SECTORS, sectorName, type BlogInput, type ProjectDetails } from "../blog/blog-api";

export const emptyProject = (): ProjectDetails => ({ sector: "office", location: "", client: "", completedOn: "", plantCount: null, titleAr: "", excerptAr: "", productIds: [], beforeId: null, afterId: null });

/** Search the shop for the plants a project used, so visitors can order the same ones. */
function PlantPicker({ ids, onChange, isArabic }: { ids: string[]; onChange: (ids: string[]) => void; isArabic: boolean }) {
  const [search, setSearch] = useState("");
  const tr = (en: string, ar: string) => isArabic ? ar : en;
  const term = search.trim();
  const found = useQuery({ queryKey: ["admin", "project-plants", term], queryFn: () => adminApi.productsPage({ page: 1, pageSize: 25, q: term, publication: "published" }), enabled: term.length >= 2 });
  // Names for plants chosen earlier.
  const chosen = useQuery({ queryKey: ["admin", "project-plant-names"], queryFn: () => adminApi.products(), enabled: ids.length > 0 });
  const nameOf = (id: string) => chosen.data?.find(product => product.id === id)?.name ?? found.data?.items.find(product => product.id === id)?.name ?? tr("Plant", "نبتة");
  return <fieldset className="project-plants">
    <legend>{tr("Plants used (links to your shop)", "النباتات المستخدمة (روابط إلى المتجر)")}</legend>
    {ids.length ? <ul>{ids.map(id => <li key={id}><button type="button" onClick={() => onChange(ids.filter(entry => entry !== id))} aria-label={`${tr("Remove", "إزالة")} ${nameOf(id)}`}>{nameOf(id)} ×</button></li>)}</ul> : null}
    <label>{tr("Find a plant", "ابحث عن نبتة")}<input type="search" value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} /></label>
    {term.length >= 2 ? <ul>{(found.data?.items ?? []).filter(product => !ids.includes(product.id)).slice(0, 8).map(product => <li key={product.id}><button type="button" disabled={ids.length >= 24} onClick={() => { onChange([...ids, product.id]); setSearch(""); }}>+ {product.name}</button></li>)}</ul> : null}
  </fieldset>;
}

export function ProjectFields({ draft, onChange, isArabic }: { draft: BlogInput; onChange: (patch: Partial<BlogInput>) => void; isArabic: boolean }) {
  const project = draft.project ?? emptyProject();
  const set = (patch: Partial<ProjectDetails>) => onChange({ project: { ...project, ...patch } });
  const tr = (en: string, ar: string) => isArabic ? ar : en;
  return <>
    <label>{tr("Type of space", "نوع المساحة")}<select value={project.sector} onChange={event => set({ sector: event.target.value as ProjectDetails["sector"] })}>{PROJECT_SECTORS.map(sector => <option key={sector} value={sector}>{sectorName(sector, isArabic)}</option>)}</select></label>
    <label>{tr("Location (area or city)", "الموقع (المنطقة أو المدينة)")}<input maxLength={80} value={project.location} onChange={event => set({ location: event.target.value })} /></label>
    <label>{tr("Client name (only if they agreed to be named)", "اسم العميل (فقط إذا وافق على ذكره)")}<input maxLength={100} value={project.client} onChange={event => set({ client: event.target.value })} /></label>
    <label>{tr("Completed", "تاريخ التنفيذ")}<input type="month" value={project.completedOn} onChange={event => set({ completedOn: event.target.value })} /></label>
    <label>{tr("Number of plants", "عدد النباتات")}<input type="number" min={1} step={1} value={project.plantCount ?? ""} onChange={event => set({ plantCount: event.target.value ? Math.max(1, Math.floor(Number(event.target.value))) : null })} /></label>
    <label>{tr("Arabic title (optional)", "العنوان بالعربية (اختياري)")}<input dir="rtl" maxLength={180} value={project.titleAr} onChange={event => set({ titleAr: event.target.value })} /></label>
    <label>{tr("Arabic summary (optional)", "الملخص بالعربية (اختياري)")}<textarea dir="rtl" maxLength={500} value={project.excerptAr} onChange={event => set({ excerptAr: event.target.value })} /></label>
    <PlantPicker ids={project.productIds} onChange={productIds => set({ productIds })} isArabic={isArabic} />
    <label className="blog-editor__publish"><input type="checkbox" checked={Boolean(draft.featured)} onChange={event => onChange({ featured: event.target.checked })} />{tr("Show large at the top of the page", "اعرضه بحجم كبير أعلى الصفحة")}</label>
  </>;
}
