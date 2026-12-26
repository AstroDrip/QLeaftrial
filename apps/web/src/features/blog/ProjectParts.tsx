import { useEffect, useRef, useState } from "react";
import { LocalizedLink as Link } from "../../app/localized-links";
import { DirectionArrow } from "../../components/DirectionArrow";
import { WHATSAPP_URL } from "../../content/contact";
import { sectorName, type ProjectDetails, type UsedPlant } from "./blog-api";

export const whatsAppWith = (text: string) => `${WHATSAPP_URL}${WHATSAPP_URL.includes("?") ? "&" : "?"}text=${encodeURIComponent(text)}`;
export const plantCountLabel = (count: number, isArabic: boolean) => isArabic ? `عدد النباتات: ${count}` : `${count} ${count === 1 ? "plant" : "plants"}`;

/** The project's facts, set out like the label tied to a nursery plant. */
export function PlantLabel({ project, isArabic }: { project: ProjectDetails; isArabic: boolean }) {
  const month = project.completedOn ? new Date(`${project.completedOn}-01T12:00:00Z`).toLocaleDateString(isArabic ? "ar" : "en", { month: "long", year: "numeric" }) : "";
  const facts = [
    [isArabic ? "المساحة" : "Space", sectorName(project.sector, isArabic)],
    [isArabic ? "الموقع" : "Location", project.location],
    [isArabic ? "العميل" : "Client", project.client],
    [isArabic ? "تاريخ التنفيذ" : "Completed", month],
    [isArabic ? "النباتات" : "Plants", project.plantCount ? String(project.plantCount) : ""],
  ].filter(([, value]) => value);
  return <dl className="plant-label">{facts.map(([term, value]) => <div key={term}><dt>{term}</dt><dd><bdi>{value}</bdi></dd></div>)}</dl>;
}

/** Drag, tap or use the arrow keys to wipe between the two photos. */
export function BeforeAfter({ before, after, isArabic }: { before: { src: string; alt: string }; after: { src: string; alt: string }; isArabic: boolean }) {
  const [shown, setShown] = useState(50);
  return (
    <figure className="before-after" dir="ltr">
      <div className="before-after__stage">
        <img src={after.src} alt={after.alt} />
        <img src={before.src} alt={before.alt} style={{ clipPath: `inset(0 ${100 - shown}% 0 0)` }} />
        <span className="before-after__line" style={{ left: `${shown}%` }} aria-hidden="true" />
        <input type="range" min={0} max={100} value={shown} onChange={(event) => setShown(Number(event.target.value))} aria-label={isArabic ? "قارن قبل وبعد" : "Compare before and after"} aria-valuetext={`${shown}%`} />
      </div>
      <figcaption><span>{isArabic ? "قبل" : "Before"}</span><span>{isArabic ? "بعد" : "After"}</span></figcaption>
    </figure>
  );
}

/** Project photos; choosing one opens it large, with previous and next. */
export function Gallery({ photos, isArabic }: { photos: { id: string; src: string; alt: string }[]; isArabic: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open !== null && !node.open) { if (node.showModal) node.showModal(); else node.setAttribute("open", ""); }
    if (open === null && node.open) { if (node.close) node.close(); else node.removeAttribute("open"); }
  }, [open]);
  if (!photos.length) return null;
  const step = (by: number) => setOpen((index) => index === null ? null : (index + by + photos.length) % photos.length);
  return (
    <section className="gallery" aria-label={isArabic ? "صور المشروع" : "Project photos"}>
      <div className="gallery__grid">
        {photos.map((photo, index) => <button type="button" key={photo.id} onClick={() => setOpen(index)} aria-label={`${isArabic ? "تكبير الصورة" : "Enlarge photo"} ${index + 1}: ${photo.alt}`}><img src={photo.src} alt="" loading="lazy" /></button>)}
      </div>
      <dialog ref={dialog} className="gallery__viewer" onClose={() => setOpen(null)} onKeyDown={(event) => { if (event.key === "ArrowRight") step(1); if (event.key === "ArrowLeft") step(-1); }}>
        {open !== null ? <>
          <img src={photos[open].src} alt={photos[open].alt} />
          <div>
            <button type="button" onClick={() => step(-1)}>{isArabic ? "السابقة" : "Previous"}</button>
            <span>{open + 1} / {photos.length}</span>
            <button type="button" onClick={() => step(1)}>{isArabic ? "التالية" : "Next"}</button>
            <button type="button" onClick={() => setOpen(null)}>{isArabic ? "إغلاق" : "Close"}</button>
          </div>
        </> : null}
      </dialog>
    </section>
  );
}

export function PlantsUsed({ plants, isArabic }: { plants: UsedPlant[]; isArabic: boolean }) {
  if (!plants.length) return null;
  return (
    <section className="plants-used" aria-labelledby="plants-used-heading">
      <h2 id="plants-used-heading">{isArabic ? "النباتات المستخدمة في هذه المساحة" : "Plants in this space"}</h2>
      <ul>{plants.map((plant) => <li key={plant.id}><Link to={`/plants/${plant.slug}`}>
        {plant.imageUrl ? <img src={plant.imageUrl} alt="" loading="lazy" /> : <span className="plants-used__blank" />}
        <span>{isArabic && plant.nameAr ? plant.nameAr : plant.name}</span>
      </Link></li>)}</ul>
    </section>
  );
}

export function GreenMySpace({ title, isArabic }: { title?: string; isArabic: boolean }) {
  const message = title
    ? (isArabic ? `مرحبًا QLeaves، رأيت مشروع «${title}» وأرغب في شيء مشابه لمساحتي.` : `Hello QLeaves, I saw your “${title}” project and would like something similar for my space.`)
    : (isArabic ? "مرحبًا QLeaves، أرغب في تزيين مساحتي بالنباتات." : "Hello QLeaves, I would like help adding plants to my space.");
  return (
    <aside className="green-my-space">
      <p className="eyebrow">{isArabic ? "مساحتك التالية" : "Your space next"}</p>
      <h2>{title ? (isArabic ? "هل تريد مثل هذا في مساحتك؟" : "Want this in your space?") : (isArabic ? "لديك مساحة تحتاج إلى الخضرة؟" : "Have a space that needs green?")}</h2>
      <p>{isArabic ? "أخبرنا عن المكان والضوء فيه، وسنقترح النباتات المناسبة." : "Tell us about the room and its light, and we will suggest plants that suit it."}</p>
      <a className="button" href={whatsAppWith(message)} target="_blank" rel="noreferrer">{isArabic ? "تحدث معنا عبر واتساب" : "Plan it on WhatsApp"} <DirectionArrow external rtl={isArabic} /></a>
    </aside>
  );
}
