import { DirectionArrow } from "../../components/DirectionArrow";
import { Fragment, useState } from "react";
import { Link as RouterLink, useParams } from "react-router-dom";
import { LocalizedLink as Link } from "../../app/localized-links";
import { useQuery } from "@tanstack/react-query";
import { useSiteLanguage } from "../../app/providers";
import { Seo } from "../../components/Seo";
import { ApiClientError } from "../../lib/api-error";
import { WHATSAPP_URL } from "../../content/contact";
import { blogImageUrl, blogRequest, PROJECT_SECTORS, sectorName, type BlogArticle, type ProjectSector } from "./blog-api";
import { BeforeAfter, Gallery, GreenMySpace, PlantLabel, plantCountLabel, PlantsUsed } from "./ProjectParts";
import "./blog.css";
import { publicPageSeo } from "../../../../api/src/lib/public-page-seo";

/** A deliberately small formatting grammar. User text is always rendered as React text, never HTML. */
export function InlineText({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).map((part, index) => part.startsWith("**") && part.endsWith("**") ? <strong key={index}>{part.slice(2, -2)}</strong> : part.startsWith("*") && part.endsWith("*") ? <em key={index}>{part.slice(1, -1)}</em> : <Fragment key={index}>{part}</Fragment>)}</>;
}
/** A project is written once; its Arabic title and summary are used when given. */
export function wording(article: BlogArticle, isArabic: boolean) {
  const arabic = isArabic && article.kind === "project";
  return { title: (arabic && article.project?.titleAr) || article.title, excerpt: (arabic && article.project?.excerptAr) || article.excerpt };
}

export function ArticleBody({ article, admin = false, readerLanguage }: { article: BlogArticle; admin?: boolean; readerLanguage?: "en" | "ar" }) {
  const project = article.kind === "project" ? article.project : null;
  const isArabic = (project ? readerLanguage ?? article.language : article.language) === "ar";
  const { title, excerpt } = wording(article, isArabic);
  const photo = (id: string) => ({ id, src: blogImageUrl(id, admin), alt: article.images.find(image => image.id === id)?.alt ?? "" });
  // The gallery holds the photos not already shown elsewhere on the page.
  const used = new Set([article.coverId, project?.beforeId, project?.afterId, ...article.content.map(part => part.type === "image" ? part.imageId : null)]);
  return <article className={`blog-article${project ? " blog-article--project" : ""}`} lang={isArabic ? "ar" : "en"} dir={isArabic ? "rtl" : "ltr"}>
    <p className="eyebrow">{project ? sectorName(project.sector, isArabic) : article.topic}</p><h1>{title}</h1>
    {project ? null : <p className="blog-meta">{article.author}{article.publishedAt ? <> · <time dateTime={article.publishedAt}>{new Date(article.publishedAt).toLocaleDateString(article.language, { dateStyle: "long" })}</time></> : null}</p>}
    {article.coverId ? <img className="blog-cover" src={photo(article.coverId).src} alt={photo(article.coverId).alt} /> : null}
    {project ? <PlantLabel project={project} isArabic={isArabic} /> : null}
    <p className="blog-deck">{excerpt}</p>
    {project?.beforeId && project.afterId ? <BeforeAfter before={photo(project.beforeId)} after={photo(project.afterId)} isArabic={isArabic} /> : null}
    <div lang={article.language} dir={article.language === "ar" ? "rtl" : "ltr"}>{article.content.map((part, index) => {
      if (part.type === "image") return <figure key={index}><img loading="lazy" src={photo(part.imageId).src} alt={photo(part.imageId).alt} />{part.text ? <figcaption>{part.text}</figcaption> : null}</figure>;
      if (!part.text.trim()) return null;
      if (part.type === "heading") return <h2 key={index}><InlineText text={part.text} /></h2>;
      if (part.type === "quote") return <blockquote key={index}><InlineText text={part.text} /></blockquote>;
      if (part.type === "list") return <ul key={index}>{part.text.split("\n").filter(Boolean).map((line, i) => <li key={i}><InlineText text={line} /></li>)}</ul>;
      return <p key={index}><InlineText text={part.text} /></p>;
    })}</div>
    {project ? <Gallery photos={article.images.filter(image => !used.has(image.id)).map(image => photo(image.id))} isArabic={isArabic} /> : null}
    {project ? <PlantsUsed plants={article.plants ?? []} isArabic={isArabic} /> : null}
  </article>;
}

/* Shown under journal stories. */
function Advice() {
  const { isArabic } = useSiteLanguage();
  return <aside className="blog-advice"><p className="eyebrow">{isArabic ? "مساحة للنمو" : "Room to grow"}</p><h2>{isArabic ? "لديك سؤال عن نبات؟" : "A question about your plant?"}</h2><p>{isArabic ? "راجع معلومات العناية في صفحة النبات، أو تواصل مع QLeaves." : "Read the care notes on the plant’s page, or ask QLeaves."}</p><a href={WHATSAPP_URL} target="_blank" rel="noreferrer">{isArabic ? "تحدث معنا عبر واتساب" : "Ask on WhatsApp"} <DirectionArrow external rtl={isArabic} /></a></aside>;
}
function EntryCard({ article, isArabic, language, spotlight }: { article: BlogArticle; isArabic: boolean; language: string; spotlight: boolean }) {
  const project = article.kind === "project" ? article.project : null;
  const { title, excerpt } = wording(article, isArabic);
  const to = `/green-spaces/${article.slug}`;
  const CardLink = article.kind === "project" ? Link : RouterLink;
  return <article className={`blog-card${project ? " blog-card--project" : ""}${spotlight ? " blog-card--spotlight" : ""}`}>
    {article.coverId ? <div className="blog-card__photo">
      <CardLink to={to} tabIndex={-1} aria-hidden="true"><img src={blogImageUrl(article.coverId)} alt="" loading={spotlight ? "eager" : "lazy"} /></CardLink>
      {project?.plantCount ? <span className="plant-tag">{plantCountLabel(project.plantCount, isArabic)}</span> : null}
    </div> : null}
    <div>
      <p className="eyebrow">{project ? [sectorName(project.sector, isArabic), project.location].filter(Boolean).join(" · ") : article.topic || (isArabic ? "من المدونة" : "Journal")}</p>
      <h2><CardLink to={to}>{title}</CardLink></h2>
      {!project && article.publishedAt ? <time dateTime={article.publishedAt}>{new Date(article.publishedAt).toLocaleDateString(language, { dateStyle: "medium" })}</time> : null}
      <p>{excerpt}</p>
      <CardLink to={to}>{project ? (isArabic ? "شاهد المشروع" : "See the space") : (isArabic ? "اقرأ المقال" : "Read the story")} <DirectionArrow rtl={isArabic} /></CardLink>
    </div>
  </article>;
}

type Filter = "all" | "journal" | ProjectSector;

export function BlogPage() {
  const { isArabic, language } = useSiteLanguage();
  const pageSeo = publicPageSeo("/green-spaces", language)!;
  const query = useQuery({ queryKey: ["blog", language], queryFn: () => blogRequest<{ items: BlogArticle[] }>(`/blog?language=${language}`), staleTime: 0, gcTime: 0 });
  const [filter, setFilter] = useState<Filter>("all");
  const title = pageSeo.title;
  const items = query.data?.items ?? [];
  const isStory = (article: BlogArticle) => article.kind !== "project";
  // Only offer a filter that would show something.
  const sectors = PROJECT_SECTORS.filter(sector => items.some(article => !isStory(article) && article.project?.sector === sector));
  const filters: Filter[] = ["all", ...sectors, ...(items.some(isStory) && sectors.length ? ["journal" as const] : [])];
  const shown = items.filter(article => filter === "all" || (filter === "journal" ? isStory(article) : article.project?.sector === filter));
  const spotlight = filter === "all" ? shown.find(article => article.featured && article.coverId) : undefined;
  return <section className="page-shell blog-page"><Seo title={title} description={pageSeo.description} path="/green-spaces" />
    <header className="blog-heading"><p className="eyebrow">{isArabic ? "أعمالنا وقصص النباتات" : "Our work and plant stories"}</p><h1>{title}</h1>
      <p>{isArabic ? "مساحات زيّنّاها بالنباتات في قطر، ومعها نصائح للعناية بها." : "Rooms, desks and doorways we have greened across Qatar, with notes on keeping them that way."}</p></header>
    {filters.length > 1 ? <div className="space-filters" role="group" aria-label={isArabic ? "تصفية" : "Filter"}>{filters.map(entry => <button type="button" key={entry} aria-pressed={filter === entry} onClick={() => setFilter(entry)}>{entry === "all" ? (isArabic ? "الكل" : "All") : entry === "journal" ? (isArabic ? "المدونة" : "Journal") : sectorName(entry, isArabic)}</button>)}</div> : null}
    {query.isPending ? <p role="status">{isArabic ? "جارٍ التحميل…" : "Loading articles…"}</p> : query.isError ? <div role="alert"><p>{isArabic ? "تعذر تحميل المقالات." : "Articles could not be loaded."}</p><button type="button" onClick={() => void query.refetch()}>{isArabic ? "حاول مرة أخرى" : "Try again"}</button></div> : <>
      {!items.length ? <p>{isArabic ? "ستظهر مشاريعنا هنا قريبًا." : "Our projects will appear here soon."}</p> : null}
      {spotlight ? <EntryCard article={spotlight} isArabic={isArabic} language={language} spotlight /> : null}
      <div className="blog-grid">{shown.filter(article => article !== spotlight).map(article => <EntryCard key={article.id} article={article} isArabic={isArabic} language={language} spotlight={false} />)}</div></>}
    <GreenMySpace isArabic={isArabic} />
  </section>;
}
export function BlogArticlePage() {
  const { slug } = useParams();
  const { isArabic, language } = useSiteLanguage();
  const query = useQuery({ queryKey: ["blog-article", slug], queryFn: () => blogRequest<BlogArticle>(`/blog/${encodeURIComponent(slug ?? "")}`), staleTime: 0, gcTime: 0, retry: false });
  return <section className="page-shell blog-page"><nav aria-label={isArabic ? "التنقل" : "Green Spaces navigation"}><Link to="/green-spaces">{isArabic ? "العودة إلى مساحات خضراء" : "Back to Green Spaces"}</Link></nav>{query.isPending ? <p role="status">{isArabic ? "جارٍ التحميل…" : "Loading article…"}</p> : query.isError ? <><Seo title={isArabic ? "المقال غير متاح" : "Article unavailable"} description={isArabic ? "المقال غير متاح الآن." : "This article is currently unavailable."} path={`/green-spaces/${encodeURIComponent(slug ?? "")}`} noIndex={query.error instanceof ApiClientError && query.error.status === 404} /><h1>{isArabic ? "المقال غير متاح" : "Article unavailable"}</h1><p>{isArabic ? "قد يكون المقال غير منشور، أو تعذر تحميله. يمكنك المحاولة مرة أخرى." : "This article may be unpublished, or it could not be loaded. You can try again."}</p><button type="button" onClick={() => void query.refetch()}>{isArabic ? "حاول مرة أخرى" : "Try again"}</button></> : <><Seo title={wording(query.data, isArabic).title} description={wording(query.data, isArabic).excerpt} path={`/green-spaces/${query.data.slug}`} pageLanguage={query.data.kind === "project" ? language : query.data.language} translated={query.data.kind === "project"} noIndex={query.data.slug === "test-test"}
      image={query.data.coverId ? blogImageUrl(query.data.coverId) : undefined}
      structuredData={query.data.slug === "test-test" ? undefined : { "@context": "https://schema.org", "@type": query.data.kind === "project" ? "Article" : "BlogPosting", "@id": `https://qleaves.qa/green-spaces/${query.data.slug}#article`, headline: wording(query.data, isArabic).title, description: wording(query.data, isArabic).excerpt,
        inLanguage: query.data.kind === "project" ? language : query.data.language, author: { name: query.data.author }, publisher: { "@id": "https://qleaves.qa/#organization" },
        mainEntityOfPage: `https://qleaves.qa/green-spaces/${query.data.slug}`,
        ...(query.data.publishedAt ? { datePublished: query.data.publishedAt } : {}),
        ...(query.data.coverId ? { image: `https://qleaves.qa${blogImageUrl(query.data.coverId)}` } : {}) }} /><ArticleBody article={query.data} readerLanguage={language} />{query.data.kind === "project" ? <GreenMySpace title={wording(query.data, isArabic).title} isArabic={isArabic} /> : <Advice />}</>}</section>;
}
