import { DirectionArrow } from "../../components/DirectionArrow";
import { Fragment } from "react";
import { useParams } from "react-router-dom";
import { LocalizedLink as Link } from "../../app/localized-links";
import { useQuery } from "@tanstack/react-query";
import { useSiteLanguage } from "../../app/providers";
import { Seo } from "../../components/Seo";
import { ApiClientError } from "../../lib/api-error";
import { WHATSAPP_URL } from "../../content/contact";
import { blogImageUrl, blogRequest, type BlogArticle } from "./blog-api";
import "./blog.css";
import { publicPageSeo } from "../../../../api/src/lib/public-page-seo";

/** A deliberately small formatting grammar. User text is always rendered as React text, never HTML. */
export function InlineText({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).map((part, index) => part.startsWith("**") && part.endsWith("**") ? <strong key={index}>{part.slice(2, -2)}</strong> : part.startsWith("*") && part.endsWith("*") ? <em key={index}>{part.slice(1, -1)}</em> : <Fragment key={index}>{part}</Fragment>)}</>;
}
export function ArticleBody({ article, admin = false }: { article: BlogArticle; admin?: boolean }) {
  return <article className="blog-article" lang={article.language} dir={article.language === "ar" ? "rtl" : "ltr"}>
    <p className="eyebrow">{article.topic}</p><h1>{article.title}</h1>
    <p className="blog-meta">{article.author}{article.publishedAt ? <> · <time dateTime={article.publishedAt}>{new Date(article.publishedAt).toLocaleDateString(article.language, { dateStyle: "long" })}</time></> : null}</p>
    {article.coverId ? <img className="blog-cover" src={blogImageUrl(article.coverId, admin)} alt={article.images.find(image => image.id === article.coverId)?.alt ?? ""} /> : null}
    <p className="blog-deck">{article.excerpt}</p>
    {article.content.map((part, index) => {
      if (part.type === "image") return <figure key={index}><img loading="lazy" src={blogImageUrl(part.imageId, admin)} alt={article.images.find(image => image.id === part.imageId)?.alt ?? ""} />{part.text ? <figcaption>{part.text}</figcaption> : null}</figure>;
      if (part.type === "heading") return <h2 key={index}><InlineText text={part.text} /></h2>;
      if (part.type === "quote") return <blockquote key={index}><InlineText text={part.text} /></blockquote>;
      if (part.type === "list") return <ul key={index}>{part.text.split("\n").filter(Boolean).map((line, i) => <li key={i}><InlineText text={line} /></li>)}</ul>;
      return <p key={index}><InlineText text={part.text} /></p>;
    })}
  </article>;
}
function Advice() {
  const { isArabic } = useSiteLanguage();
  return <aside className="blog-advice"><p className="eyebrow">{isArabic ? "مساحة للنمو" : "Room to grow"}</p><h2>{isArabic ? "لديك سؤال عن نبات؟" : "A question about your plant?"}</h2><p>{isArabic ? "راجع معلومات العناية في صفحة النبات، أو تواصل مع QLeaves." : "Read the care notes on the plant’s page, or ask QLeaves."}</p><a href={WHATSAPP_URL} target="_blank" rel="noreferrer">{isArabic ? "تحدث معنا عبر واتساب" : "Ask on WhatsApp"} <DirectionArrow external rtl={isArabic} /></a></aside>;
}
export function BlogPage() {
  const { isArabic, language } = useSiteLanguage();
  const pageSeo = publicPageSeo("/blog", language)!;
  const query = useQuery({ queryKey: ["blog", language], queryFn: () => blogRequest<{ items: BlogArticle[] }>(`/blog?language=${language}`), staleTime: 0, gcTime: 0 });
  const title = pageSeo.title;
  return <section className="page-shell blog-page"><Seo title={title} description={pageSeo.description} path="/blog" />
    <header className="blog-heading"><p className="eyebrow">QLEAVES JOURNAL</p><h1>{title}</h1></header>
    {query.isPending ? <p role="status">{isArabic ? "جارٍ التحميل…" : "Loading articles…"}</p> : query.isError ? <div role="alert"><p>{isArabic ? "تعذر تحميل المقالات." : "Articles could not be loaded."}</p><button type="button" onClick={() => void query.refetch()}>{isArabic ? "حاول مرة أخرى" : "Try again"}</button></div> : <>
      {!query.data.items.length ? <p>{isArabic ? "ستظهر المقالات هنا عند نشرها." : "Articles will appear here when they’re published."}</p> : null}
      <div className="blog-grid">{query.data.items.map(article => <article className="blog-card" key={article.id}>
        {article.coverId ? <Link to={`/blog/${article.slug}`} tabIndex={-1} aria-hidden="true"><img src={blogImageUrl(article.coverId)} alt="" loading="lazy" /></Link> : null}
        <p className="eyebrow">{article.topic}</p><h2><Link to={`/blog/${article.slug}`}>{article.title}</Link></h2>
        {article.publishedAt ? <time dateTime={article.publishedAt}>{new Date(article.publishedAt).toLocaleDateString(language, { dateStyle: "medium" })}</time> : null}
        <p>{article.excerpt}</p><Link to={`/blog/${article.slug}`}>{isArabic ? "اقرأ المقال" : "Read the story"} <DirectionArrow rtl={isArabic} /></Link>
      </article>)}</div></>}
    <Advice />
  </section>;
}
export function BlogArticlePage() {
  const { slug } = useParams();
  const { isArabic } = useSiteLanguage();
  const query = useQuery({ queryKey: ["blog-article", slug], queryFn: () => blogRequest<BlogArticle>(`/blog/${encodeURIComponent(slug ?? "")}`), staleTime: 0, gcTime: 0, retry: false });
  return <section className="page-shell blog-page"><nav aria-label={isArabic ? "التنقل في المدونة" : "Journal navigation"}><Link to="/blog">{isArabic ? "العودة للمدونة" : "Back to the journal"}</Link></nav>{query.isPending ? <p role="status">{isArabic ? "جارٍ التحميل…" : "Loading article…"}</p> : query.isError ? <><Seo title={isArabic ? "المقال غير متاح" : "Article unavailable"} description={isArabic ? "المقال غير متاح الآن." : "This article is currently unavailable."} path={`/blog/${encodeURIComponent(slug ?? "")}`} noIndex={query.error instanceof ApiClientError && query.error.status === 404} /><h1>{isArabic ? "المقال غير متاح" : "Article unavailable"}</h1><p>{isArabic ? "قد يكون المقال غير منشور، أو تعذر تحميله. يمكنك المحاولة مرة أخرى." : "This article may be unpublished, or it could not be loaded. You can try again."}</p><button type="button" onClick={() => void query.refetch()}>{isArabic ? "حاول مرة أخرى" : "Try again"}</button></> : <><Seo title={query.data.title} description={query.data.excerpt} path={`/blog/${query.data.slug}`} pageLanguage={query.data.language} noIndex={query.data.slug === "test-test"}
      image={query.data.coverId ? blogImageUrl(query.data.coverId) : undefined}
      structuredData={query.data.slug === "test-test" ? undefined : { "@context": "https://schema.org", "@type": "BlogPosting", "@id": `https://qleaves.qa/blog/${query.data.slug}#article`, headline: query.data.title, description: query.data.excerpt,
        inLanguage: query.data.language, author: { name: query.data.author }, publisher: { "@id": "https://qleaves.qa/#organization" },
        mainEntityOfPage: `https://qleaves.qa/blog/${query.data.slug}`,
        ...(query.data.publishedAt ? { datePublished: query.data.publishedAt } : {}),
        ...(query.data.coverId ? { image: `https://qleaves.qa${blogImageUrl(query.data.coverId)}` } : {}) }} /><ArticleBody article={query.data} /><Advice /></>}</section>;
}
