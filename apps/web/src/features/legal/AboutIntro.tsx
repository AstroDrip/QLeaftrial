import { LocalizedLink as Link } from "../../app/localized-links";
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
        <div className="brand-copy">
          <p>{isArabic ? "في Qleaves، نؤمن بأن كل مساحة تستحق لمسة من الطبيعة. نحن شغوفون بالنباتات الداخلية ومساعدة محبي النباتات على إنشاء مساحات خضراء جميلة ومنعشة." : "At Qleaves, we believe every space deserves a touch of nature. We are passionate about indoor plants and helping plant lovers create beautiful, refreshing green spaces."}</p>
          <p>{isArabic ? "نختار مجموعتنا بعناية، لنقدم نباتات عالية الجودة وأصنافاً جذابة وإرشادات مفيدة للعناية بالنباتات." : "Our collection is selected with care, offering quality plants, attractive varieties and helpful plant-care guidance."}</p>
          <p>{isArabic ? "سواء كنت مبتدئاً أو من محبي النباتات ذوي الخبرة، فإن Qleaves هنا لتنمو معك. لنجعل كل مساحة أكثر خضرة!" : "Whether you are a beginner or an experienced plant enthusiast, Qleaves is here to grow with you. Let's make every space greener!"}</p>
        </div>
        <Link className="primary-button" to="/shop">{isArabic ? "تصفح النباتات" : "Explore the plants"}</Link>
      </div>
      <img className="brand-photo" src="/media/categories/tabletop-plants-960.webp" alt={isArabic ? "نبات عصاري أخضر في أصيص أبيض بجوار النافذة" : "Green succulent in a white pot beside a window"} width={960} height={960} decoding="async" />
    </header>
  </>;
}
