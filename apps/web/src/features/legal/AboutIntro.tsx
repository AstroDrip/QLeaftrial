import { Link } from "react-router-dom";
import { useSiteLanguage } from "../../app/providers";
import "./BrandPages.css";

/** Add a founding-story section only when its real details are supplied. */
export function AboutIntro() {
  const { isArabic } = useSiteLanguage();
  return <>
    <header className="brand-hero">
      <div>
        <p className="eyebrow">{isArabic ? "QLeaves · تأسست عام 2018" : "QLeaves · Founded in 2018"}</p>
        <h1>{isArabic ? "من نحن" : "About us"}</h1>
        <p>{isArabic ? "نؤمن بأن كل مساحة تستحق لمسة من الطبيعة. نحب النباتات الداخلية ونساعد محبي النباتات على صنع مساحات خضراء جميلة ومنعشة." : "We believe every space deserves a touch of nature. We love indoor plants and helping plant lovers create beautiful, refreshing green spaces."}</p>
      </div>
      <img className="brand-photo" src="/media/categories/tabletop-plants-960.webp" alt={isArabic ? "نبات عصاري أخضر في أصيص أبيض بجوار النافذة" : "Green succulent in a white pot beside a window"} width={960} height={960} decoding="async" />
    </header>
    <section className="brand-story" aria-labelledby="about-plants-heading">
      <h2 id="about-plants-heading">{isArabic ? "نباتات نختارها بعناية" : "Plants chosen with care"}</h2>
      <div>
        <p>{isArabic ? "نختار مجموعتنا بعناية لنقدم نباتات عالية الجودة وأصنافاً جميلة، مع إرشادات تساعدك على العناية بها." : "We choose our collection with care, offering quality plants and attractive varieties, along with guidance to help you look after them."}</p>
        <p>{isArabic ? "سواء كنت تعتني بنبتتك الأولى أو لديك خبرة طويلة مع النباتات، فإن QLeaves هنا لتنمو معك. لنجعل كل مساحة أكثر خضرة." : "Whether you're caring for your first plant or have been growing them for years, QLeaves is here to grow with you. Let's make every space greener."}</p>
        <Link className="primary-button" to="/shop">{isArabic ? "تصفح النباتات" : "Explore the plants"}</Link>
      </div>
    </section>
  </>;
}
