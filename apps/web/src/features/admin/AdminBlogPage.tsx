import { useEffect, useState, type FormEvent } from "react";
import { useBlocker } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSiteLanguage } from "../../app/providers";
import { ArticleBody } from "../blog/BlogPages";
import { emptyProject, ProjectFields } from "./ProjectFields";
import { preparePhoto } from "./prepare-photo";
import { blogImageUrl, blogRequest, type BlogArticle, type BlogInput } from "../blog/blog-api";

const empty = (kind: "story" | "project" = "story"): BlogInput => ({ title: "", slug: "", excerpt: "", author: "", topic: "", language: "en", coverId: null, published: false, content: [{ type: "paragraph", text: "" }], kind, featured: false, project: kind === "project" ? emptyProject() : null });
/** A web address made from the title; Arabic titles have no Latin letters, so they get a dated one. */
export const slugFrom = (title: string, kind: string) => title.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120)
  || `${kind}-${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 6)}`;
const articleInput = (article: BlogArticle): BlogInput => ({ title: article.title, slug: article.slug, excerpt: article.excerpt, author: article.author, topic: article.topic, language: article.language, content: article.content, coverId: article.coverId, published: article.published, kind: article.kind ?? "story", featured: article.featured ?? false, project: article.project ?? null });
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
  const [savedDraft, setSavedDraft] = useState(() => JSON.stringify(empty()));
  const [notice, setNotice] = useState("");
  const [pendingSelection, setPendingSelection] = useState<{ article: BlogArticle | null; kind: "story" | "project" } | null>(null);
  const isProject = draft.kind === "project";
  const change = (patch: Partial<BlogInput>) => setDraft(current => ({ ...current, ...patch }));
  const dirty = editing && JSON.stringify(draft) !== savedDraft;
  const blocker = useBlocker(dirty || busy);
  const tr = (en: string, ar: string) => isArabic ? ar : en;
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);
  function requestEdit(article: BlogArticle | null, kind: "story" | "project" = "story") {
    if (dirty) setPendingSelection({ article, kind }); else edit(article, kind);
  }
  function edit(article: BlogArticle | null, kind: "story" | "project" = "story") {
    const next = article ? articleInput(article) : empty(kind);
    setSelected(article);
    setDraft(next); setSavedDraft(JSON.stringify(next)); setNotice(""); setPendingSelection(null);
    setEditing(true); setPreview(false); setError(""); setConfirmDelete(false);
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const article = await blogRequest<BlogArticle>(selected ? `/admin/blog/${selected.id}` : "/admin/blog", { method: selected ? "PUT" : "POST", body: JSON.stringify(draft) });
      edit(article); setNotice(article.published ? tr("Published article saved.", "تم حفظ المقال المنشور.") : tr("Draft saved. It is not visible in the shop.", "تم حفظ المسودة. لا تظهر في المتجر.")); await client.invalidateQueries({ queryKey: ["admin", "blog"] });
      await client.invalidateQueries({ queryKey: ["blog"] });
      await client.invalidateQueries({ queryKey: ["blog-article"] });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save article"); } finally { setBusy(false); }
  }
  async function upload(files: FileList | null) {
    if (!selected || !files?.length) return;
    setBusy(true); setError(""); setNotice("");
    try {
      for (const file of Array.from(files)) {
        if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error(tr("Choose PNG, JPEG, WebP or GIF images.", "اختر صور PNG أو JPEG أو WebP أو GIF."));
        const photo = await preparePhoto(file);
        if (photo.size > 2 * 1024 * 1024) throw new Error(tr("This photo is still over 2 MB. Choose a smaller one.", "ما زالت الصورة أكبر من 2 ميجابايت. اختر صورة أصغر."));
        const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error("Could not read image")); reader.readAsDataURL(photo); });
        const image = await blogRequest<{ id: string; alt: string }>(`/admin/blog/${selected.id}/images`, { method: "POST", body: JSON.stringify({ dataUrl, alt: file.name.replace(/\.[^.]+$/, "") }) });
        setSelected(current => current ? { ...current, images: [...current.images, image] } : null);
      }
      setNotice(tr("Images uploaded. Save the article to apply cover or content changes.", "تم رفع الصور. احفظ المقال لتطبيق تغييرات الغلاف أو المحتوى."));
      await client.invalidateQueries({ queryKey: ["admin", "blog"] });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Upload failed"); } finally { setBusy(false); }
  }
  async function removeImage(imageId: string) {
    if (!selected || !window.confirm(tr("Delete this photo?", "حذف هذه الصورة؟"))) return;
    setBusy(true); setError("");
    try {
      await blogRequest(`/admin/blog/${selected.id}/images/${imageId}`, { method: "DELETE" });
      setSelected(current => current ? { ...current, images: current.images.filter(image => image.id !== imageId) } : null);
      await client.invalidateQueries({ queryKey: ["admin", "blog"] });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Delete failed"); } finally { setBusy(false); }
  }
  async function remove() {
    if (!selected) return;
    setBusy(true); setError("");
    try { await blogRequest(`/admin/blog/${selected.id}`, { method: "DELETE" }); setEditing(false); setSelected(null); setNotice(tr("Article deleted.", "تم حذف المقال.")); await client.invalidateQueries({ queryKey: ["admin", "blog"] }); await client.invalidateQueries({ queryKey: ["blog"] }); await client.invalidateQueries({ queryKey: ["blog-article"] }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Delete failed"); } finally { setBusy(false); }
  }
  return <section className="page-shell admin-page admin-blog" data-testid="admin-blog-page">
    <header className="page-shell__header admin-blog__header">
      <div><p className="eyebrow">{tr("Content", "المحتوى")}</p><h1>{tr("Green Spaces", "مساحات خضراء")}</h1><p className="admin-page__lead">{tr("Show finished projects and write plant stories. Drafts stay private until you publish.", "اعرض المشاريع المنجزة واكتب مقالات النباتات. تبقى المسودات خاصة حتى تنشرها.")}</p></div>
      <div className="admin-blog__new"><button type="button" className="primary-button" onClick={() => requestEdit(null, "project")} disabled={busy}>{tr("New project", "مشروع جديد")}</button><button type="button" onClick={() => requestEdit(null)} disabled={busy}>{tr("New story", "مقال جديد")}</button></div>
    </header>
    <div className={`admin-blog__workspace${editing ? " is-editing" : ""}`}>
    <section className="admin-panel admin-blog__library" aria-labelledby="blog-library-heading">
      <h2 id="blog-library-heading">{tr("Projects and stories", "المشاريع والمقالات")}</h2>
    {query.isPending ? <p role="status">{tr("Loading…", "جارٍ التحميل…")}</p> : query.isError ? <div role="alert"><p>{tr("Articles could not be loaded.", "تعذر تحميل المقالات.")}</p><button type="button" onClick={() => void query.refetch()}>{tr("Try again", "حاول مرة أخرى")}</button></div> : query.data.items.length ? <ul className="blog-editor__list">{query.data.items.map(article => <li key={article.id}><button type="button" onClick={() => requestEdit(article)} disabled={busy} aria-current={selected?.id === article.id ? "true" : undefined} aria-label={`${article.title} · ${article.published ? tr("Published", "منشور") : tr("Draft", "مسودة")}`}><span className="blog-editor__article-title">{article.title}<small>{article.kind === "project" ? tr("Project", "مشروع") : tr("Story", "مقال")}</small></span><span className={`blog-editor__article-status${article.published ? " is-published" : ""}`}>{article.published ? tr("Published", "منشور") : tr("Draft", "مسودة")}</span></button></li>)}</ul> : <p>{tr("No articles yet. Start with a new draft.", "لا توجد مقالات بعد. ابدأ بمسودة جديدة.")}</p>}
    </section>
    <div className="admin-blog__detail">
    {!editing ? <div className="admin-panel admin-blog__empty"><h2>{tr("Your writing workspace", "مساحة كتابة المقالات")}</h2><p>{tr("Select an article to edit, or create a new draft.", "اختر مقالاً لتعديله أو أنشئ مسودة جديدة.")}</p></div> : null}
    {dirty ? <p role="status">{tr("Unsaved changes", "تغييرات غير محفوظة")}</p> : null}
    {notice && (!dirty || notice === tr("Images uploaded. Save the article to apply cover or content changes.", "تم رفع الصور. احفظ المقال لتطبيق تغييرات الغلاف أو المحتوى.")) ? <p role="status">{notice}</p> : null}
    {pendingSelection || blocker.state === "blocked" ? <div className="blog-editor__warning" role="alertdialog" aria-labelledby="blog-unsaved-title" aria-describedby="blog-unsaved-description">
      <h2 id="blog-unsaved-title">{tr("Leave this edit?", "مغادرة التعديل؟")}</h2><p id="blog-unsaved-description">{busy ? tr("Wait for the current operation to finish.", "انتظر حتى تنتهي العملية الحالية.") : tr("Your unsaved changes will be lost.", "ستفقد التغييرات غير المحفوظة.")}</p>
      <button type="button" autoFocus onClick={() => { setPendingSelection(null); if (blocker.state === "blocked") blocker.reset(); }}>{tr("Keep editing", "متابعة التعديل")}</button>
      <button type="button" disabled={busy} onClick={() => { if (blocker.state === "blocked") blocker.proceed(); else if (pendingSelection) edit(pendingSelection.article, pendingSelection.kind); }}>{tr("Discard changes", "تجاهل التغييرات")}</button>
    </div> : null}
    {error ? <p role="alert">{error}</p> : null}
    {editing ? <form className="blog-editor" onSubmit={save}>
      <fieldset disabled={busy} className="blog-editor">
        <legend>{isProject ? (selected ? tr("Edit project", "تعديل المشروع") : tr("New project", "مشروع جديد")) : selected ? tr("Edit article", "تعديل المقال") : tr("New draft", "مسودة جديدة")}</legend>
        {isProject ? <p>{tr("Save once, then add photos. A project needs a title, a short summary and a cover photo to be published.", "احفظ أولاً ثم أضف الصور. يحتاج المشروع إلى عنوان وملخص قصير وصورة غلاف قبل النشر.")}</p> : null}
        <label>{tr("Title", "العنوان")}<input value={draft.title} maxLength={180} required onChange={event => { const title = event.target.value; setDraft(current => ({ ...current, title, slug: !selected && (!current.slug || current.slug === slugFrom(current.title, current.kind ?? "story")) ? (title ? slugFrom(title, current.kind ?? "story") : "") : current.slug })); }} /></label>
        <label>{tr("URL slug", "مسار الرابط")}<input value={draft.slug} maxLength={140} required pattern="[a-z0-9]+(-[a-z0-9]+)*" onChange={event => change({ slug: event.target.value })} /></label>
        <label>{isProject ? tr("Short summary", "ملخص قصير") : tr("Excerpt", "المقتطف")}<textarea value={draft.excerpt} maxLength={500} onChange={event => change({ excerpt: event.target.value })} /></label>
        {isProject ? <ProjectFields draft={draft} onChange={change} isArabic={isArabic} /> : <>
          {([['author', 'Author', 'الكاتب', 120], ['topic', 'Topic', 'الموضوع', 80]] as const).map(([key, en, ar, max]) => <label key={key}>{tr(en, ar)}<input value={draft[key]} maxLength={max} onChange={event => change({ [key]: event.target.value })} /></label>)}
          <label>{tr("Language", "اللغة")}<select value={draft.language} onChange={event => change({ language: event.target.value as "en" | "ar" })}><option value="en">English</option><option value="ar">العربية</option></select></label>
        </>}
        <p>{tr("Use **bold** and *italic*. List blocks use one item per line.", "استخدم **للخط العريض** و*للخط المائل*. ضع كل عنصر قائمة في سطر منفصل.")}</p>
        {draft.content.map((part, index) => <div className="blog-editor__block" key={index}>
          <label>{tr("Block type", "نوع الفقرة")}<select value={part.type} disabled={part.type === "image"} onChange={event => setDraft(current => ({ ...current, content: current.content.map((entry, i) => i === index ? { type: event.target.value as "paragraph" | "heading" | "quote" | "list", text: entry.text } : entry) }))}>
            <option value="paragraph">{tr("Paragraph", "فقرة")}</option><option value="heading">{tr("Heading", "عنوان")}</option><option value="quote">{tr("Quote", "اقتباس")}</option><option value="list">{tr("List", "قائمة")}</option>{part.type === "image" ? <option value="image">{tr("Image", "صورة")}</option> : null}
          </select></label>
          {part.type === "image" ? <img width="160" src={blogImageUrl(part.imageId, true)} alt="" /> : null}
          <label>{part.type === "image" ? tr("Caption", "تعليق الصورة") : tr("Content", "المحتوى")}<textarea maxLength={part.type === "image" ? 500 : 10000} value={part.text} onChange={event => setDraft(current => ({ ...current, content: current.content.map((entry, i) => i === index ? { ...entry, text: event.target.value } : entry) }))} /></label>
          <div className="blog-editor__actions"><button type="button" disabled={index === 0} onClick={() => setDraft(current => { const content = [...current.content]; [content[index - 1], content[index]] = [content[index], content[index - 1]]; return { ...current, content }; })}>{tr("Move up", "للأعلى")}</button><button type="button" disabled={index === draft.content.length - 1} onClick={() => setDraft(current => { const content = [...current.content]; [content[index], content[index + 1]] = [content[index + 1], content[index]]; return { ...current, content }; })}>{tr("Move down", "للأسفل")}</button><button type="button" onClick={() => setDraft(current => ({ ...current, content: current.content.filter((_, i) => i !== index) }))}>{tr("Remove block", "حذف الفقرة")}</button></div>
        </div>)}
        <button type="button" disabled={draft.content.length >= 100} onClick={() => setDraft(current => ({ ...current, content: [...current.content, { type: "paragraph", text: "" }] }))}>{tr("Add block", "إضافة فقرة")}</button>
        {selected ? <><label>{tr("Upload photos (large ones are resized)", "رفع الصور (تُصغّر الكبيرة تلقائياً)")}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple onChange={event => { void upload(event.target.files); event.target.value = ""; }} /></label>
          <div className="blog-editor__images">{selected.images.map(image => {
            const project = draft.project;
            const roles = [draft.coverId === image.id ? tr("Cover", "الغلاف") : "", project?.beforeId === image.id ? tr("Before", "قبل") : "", project?.afterId === image.id ? tr("After", "بعد") : ""].filter(Boolean);
            const setRole = (key: "beforeId" | "afterId") => project && change({ project: { ...project, [key]: project[key] === image.id ? null : image.id, ...(project[key === "beforeId" ? "afterId" : "beforeId"] === image.id ? { [key === "beforeId" ? "afterId" : "beforeId"]: null } : {}) } });
            return <div key={image.id}>
              <img src={blogImageUrl(image.id, true)} alt={image.alt} />
              <span>{roles.join(" · ") || image.alt}</span>
              <button type="button" aria-pressed={draft.coverId === image.id} onClick={() => change({ coverId: draft.coverId === image.id ? null : image.id })}>{tr("Cover", "الغلاف")}</button>
              {isProject ? <><button type="button" aria-pressed={project?.beforeId === image.id} onClick={() => setRole("beforeId")}>{tr("Before", "قبل")}</button><button type="button" aria-pressed={project?.afterId === image.id} onClick={() => setRole("afterId")}>{tr("After", "بعد")}</button></> : null}
              <button type="button" disabled={draft.content.length >= 100} onClick={() => setDraft(current => ({ ...current, content: [...current.content, { type: "image", imageId: image.id, text: "" }] }))}>{tr("Insert image", "إدراج الصورة")}</button>
              <button type="button" onClick={() => void removeImage(image.id)}>{tr("Delete photo", "حذف الصورة")}</button>
            </div>;
          })}</div>
          {isProject ? <p>{tr("Photos not used as cover, before, after or in the text appear in the project gallery.", "تظهر في معرض المشروع الصور التي لم تُستخدم غلافاً أو قبل أو بعد أو داخل النص.")}</p> : null}
        </> : <p>{tr("Save the draft to upload images.", "احفظ المسودة لرفع الصور.")}</p>}
        <label className="blog-editor__publish"><input type="checkbox" checked={draft.published} onChange={event => setDraft(current => ({ ...current, published: event.target.checked }))} />{tr("Publish (uncheck and save to unpublish)", "نشر (ألغِ الاختيار واحفظ لإلغاء النشر)")}</label>
        <div className="blog-editor__actions"><button type="submit">{isProject ? tr("Save project", "حفظ المشروع") : tr("Save article", "حفظ المقال")}</button><button type="button" onClick={() => setPreview(!preview)}>{tr("Preview", "معاينة")}</button>{selected ? <button type="button" onClick={() => setConfirmDelete(true)}>{isProject ? tr("Delete project", "حذف المشروع") : tr("Delete article", "حذف المقال")}</button> : null}</div>
        {confirmDelete ? <div role="alert"><p>{tr("Delete this article permanently?", "حذف هذا المقال نهائياً؟")}</p><button type="button" onClick={() => void remove()}>{tr("Confirm deletion", "تأكيد الحذف")}</button><button type="button" onClick={() => setConfirmDelete(false)}>{tr("Keep article", "إبقاء المقال")}</button></div> : null}
      </fieldset>
      {busy ? <p role="status">{tr("Saving…", "جارٍ الحفظ…")}</p> : null}
      {preview ? <section aria-label={tr("Private article preview", "معاينة خاصة للمقال")}><p>{tr("Private preview — only visible in admin", "معاينة خاصة — تظهر في الإدارة فقط")}</p><ArticleBody admin article={{ ...draft, id: selected?.id ?? "preview", images: selected?.images ?? [], publishedAt: selected?.publishedAt ?? null }} /></section> : null}
    </form> : null}
    </div>
    </div>
  </section>;
}
