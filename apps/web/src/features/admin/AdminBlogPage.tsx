import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSiteLanguage } from "../../app/providers";
import { ArticleBody } from "../blog/BlogPages";
import { blogImageUrl, blogRequest, type BlogArticle, type BlogInput } from "../blog/blog-api";

const empty = (): BlogInput => ({ title: "", slug: "", excerpt: "", author: "", topic: "", language: "en", coverId: null, published: false, content: [{ type: "paragraph", text: "" }] });
export function AdminBlogPage() {
  const { isArabic } = useSiteLanguage();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["admin", "blog"], queryFn: () => blogRequest<{ items: BlogArticle[] }>("/admin/blog") });
  const [selected, setSelected] = useState<BlogArticle | null>(null);
  const [draft, setDraft] = useState<BlogInput>(empty);
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const tr = (en: string, ar: string) => isArabic ? ar : en;
  function edit(article: BlogArticle | null) {
    setSelected(article);
    setDraft(article ? { title: article.title, slug: article.slug, excerpt: article.excerpt, author: article.author, topic: article.topic, language: article.language, content: article.content, coverId: article.coverId, published: article.published } : empty());
    setEditing(true); setPreview(false); setError(""); setConfirmDelete(false);
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const article = await blogRequest<BlogArticle>(selected ? `/admin/blog/${selected.id}` : "/admin/blog", { method: selected ? "PUT" : "POST", body: JSON.stringify(draft) });
      edit(article); await client.invalidateQueries({ queryKey: ["admin", "blog"] });
      await client.invalidateQueries({ queryKey: ["blog"] });
      await client.invalidateQueries({ queryKey: ["blog-article"] });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save article"); } finally { setBusy(false); }
  }
  async function upload(files: FileList | null) {
    if (!selected || !files) return;
    setBusy(true); setError("");
    try {
      for (const file of Array.from(files)) {
        if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 2 * 1024 * 1024) throw new Error(tr("Choose PNG, JPEG, WebP or GIF images up to 2 MB each.", "اختر صور PNG أو JPEG أو WebP أو GIF بحجم لا يزيد عن 2 ميجابايت."));
        const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error("Could not read image")); reader.readAsDataURL(file); });
        const image = await blogRequest<{ id: string; alt: string }>(`/admin/blog/${selected.id}/images`, { method: "POST", body: JSON.stringify({ dataUrl, alt: file.name.replace(/\.[^.]+$/, "") }) });
        setSelected(current => current ? { ...current, images: [...current.images, image] } : null);
      }
      await client.invalidateQueries({ queryKey: ["admin", "blog"] });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Upload failed"); } finally { setBusy(false); }
  }
  async function remove() {
    if (!selected) return;
    setBusy(true); setError("");
    try { await blogRequest(`/admin/blog/${selected.id}`, { method: "DELETE" }); setEditing(false); setSelected(null); await client.invalidateQueries({ queryKey: ["admin", "blog"] }); await client.invalidateQueries({ queryKey: ["blog"] }); await client.invalidateQueries({ queryKey: ["blog-article"] }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Delete failed"); } finally { setBusy(false); }
  }
  return <section><h1>{tr("Blog", "المدونة")}</h1><button type="button" onClick={() => edit(null)} disabled={busy}>{tr("New article", "مقال جديد")}</button>
    {query.isPending ? <p role="status">{tr("Loading…", "جارٍ التحميل…")}</p> : query.isError ? <p role="alert">{tr("Articles could not be loaded.", "تعذر تحميل المقالات.")}</p> : <ul>{query.data.items.map(article => <li key={article.id}><button type="button" onClick={() => edit(article)} disabled={busy}>{article.title} · {article.published ? tr("Published", "منشور") : tr("Draft", "مسودة")}</button></li>)}</ul>}
    {error ? <p role="alert">{error}</p> : null}
    {editing ? <form className="blog-editor" onSubmit={save}>
      <fieldset disabled={busy} className="blog-editor">
        <legend>{selected ? tr("Edit article", "تعديل المقال") : tr("New draft", "مسودة جديدة")}</legend>
        {([['title', 'Title', 'العنوان', 180], ['slug', 'URL slug', 'مسار الرابط', 140], ['author', 'Author', 'الكاتب', 120], ['topic', 'Topic', 'الموضوع', 80], ['excerpt', 'Excerpt', 'المقتطف', 500]] as const).map(([key, en, ar, max]) => <label key={key}>{tr(en, ar)}<input value={draft[key]} maxLength={max} required={key === "title" || key === "slug"} pattern={key === "slug" ? "[a-z0-9]+(-[a-z0-9]+)*" : undefined} onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} /></label>)}
        <label>{tr("Language", "اللغة")}<select value={draft.language} onChange={event => setDraft(current => ({ ...current, language: event.target.value as "en" | "ar" }))}><option value="en">English</option><option value="ar">العربية</option></select></label>
        <p>{tr("Use **bold** and *italic*. List blocks use one item per line.", "استخدم **للخط العريض** و*للخط المائل*. ضع كل عنصر قائمة في سطر منفصل.")}</p>
        {draft.content.map((part, index) => <div className="blog-editor__block" key={index}>
          <label>{tr("Block type", "نوع الفقرة")}<select value={part.type} disabled={part.type === "image"} onChange={event => setDraft(current => ({ ...current, content: current.content.map((entry, i) => i === index ? { type: event.target.value as "paragraph" | "heading" | "quote" | "list", text: entry.text } : entry) }))}>
            <option value="paragraph">{tr("Paragraph", "فقرة")}</option><option value="heading">{tr("Heading", "عنوان")}</option><option value="quote">{tr("Quote", "اقتباس")}</option><option value="list">{tr("List", "قائمة")}</option>{part.type === "image" ? <option value="image">{tr("Image", "صورة")}</option> : null}
          </select></label>
          {part.type === "image" ? <img width="160" src={blogImageUrl(part.imageId, true)} alt="" /> : null}
          <label>{part.type === "image" ? tr("Caption", "تعليق الصورة") : tr("Content", "المحتوى")}<textarea maxLength={part.type === "image" ? 500 : 10000} value={part.text} onChange={event => setDraft(current => ({ ...current, content: current.content.map((entry, i) => i === index ? { ...entry, text: event.target.value } : entry) }))} /></label>
          <div className="blog-editor__actions"><button type="button" disabled={index === 0} onClick={() => setDraft(current => { const content = [...current.content]; [content[index - 1], content[index]] = [content[index], content[index - 1]]; return { ...current, content }; })}>{tr("Move up", "للأعلى")}</button><button type="button" onClick={() => setDraft(current => ({ ...current, content: current.content.filter((_, i) => i !== index) }))}>{tr("Remove block", "حذف الفقرة")}</button></div>
        </div>)}
        <button type="button" disabled={draft.content.length >= 100} onClick={() => setDraft(current => ({ ...current, content: [...current.content, { type: "paragraph", text: "" }] }))}>{tr("Add block", "إضافة فقرة")}</button>
        {selected ? <><label>{tr("Upload images (2 MB each)", "رفع صور (2 ميجابايت لكل صورة)")}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple onChange={event => { void upload(event.target.files); event.target.value = ""; }} /></label>
          <label>{tr("Cover image", "صورة الغلاف")}<select value={draft.coverId ?? ""} onChange={event => setDraft(current => ({ ...current, coverId: event.target.value || null }))}><option value="">{tr("None", "بدون")}</option>{selected.images.map(image => <option key={image.id} value={image.id}>{image.alt}</option>)}</select></label>
          <div className="blog-editor__images">{selected.images.map(image => <div key={image.id}><img src={blogImageUrl(image.id, true)} alt={image.alt} /><button type="button" disabled={draft.content.length >= 100} onClick={() => setDraft(current => ({ ...current, content: [...current.content, { type: "image", imageId: image.id, text: "" }] }))}>{tr("Insert image", "إدراج الصورة")}</button></div>)}</div>
        </> : <p>{tr("Save the draft to upload images.", "احفظ المسودة لرفع الصور.")}</p>}
        <label><input type="checkbox" checked={draft.published} onChange={event => setDraft(current => ({ ...current, published: event.target.checked }))} />{tr("Publish (uncheck and save to unpublish)", "نشر (ألغِ الاختيار واحفظ لإلغاء النشر)")}</label>
        <div className="blog-editor__actions"><button type="submit">{tr("Save article", "حفظ المقال")}</button><button type="button" onClick={() => setPreview(!preview)}>{tr("Preview", "معاينة")}</button>{selected ? <button type="button" onClick={() => setConfirmDelete(true)}>{tr("Delete article", "حذف المقال")}</button> : null}</div>
        {confirmDelete ? <div role="alert"><p>{tr("Delete this article permanently?", "حذف هذا المقال نهائياً؟")}</p><button type="button" onClick={() => void remove()}>{tr("Confirm deletion", "تأكيد الحذف")}</button><button type="button" onClick={() => setConfirmDelete(false)}>{tr("Keep article", "إبقاء المقال")}</button></div> : null}
      </fieldset>
      {busy ? <p role="status">{tr("Saving…", "جارٍ الحفظ…")}</p> : null}
      {preview ? <section aria-label={tr("Private article preview", "معاينة خاصة للمقال")}><p>{tr("Private preview — only visible in admin", "معاينة خاصة — تظهر في الإدارة فقط")}</p><ArticleBody admin article={{ ...draft, id: selected?.id ?? "preview", images: selected?.images ?? [], publishedAt: selected?.publishedAt ?? null }} /></section> : null}
    </form> : null}
  </section>;
}
