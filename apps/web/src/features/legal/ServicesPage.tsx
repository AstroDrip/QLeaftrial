import { DirectionArrow } from "../../components/DirectionArrow";
import { useSiteLanguage } from "../../app/providers";
import { Seo } from "../../components/Seo";
import { WHATSAPP_URL } from "../../content/contact";
import "./BrandPages.css";

// Extend only with owner-confirmed services. These are enquiries, not preset packages.
const services = [
  { image: "watering.webp", pixels: 784, alt: "Watering a potted Monstera", altAr: "ري نبات مونستيرا في أصيص", en: "Watering and irrigation", ar: "الري والسقاية", body: "Regular watering and soil-moisture checks help avoid overwatering and root rot.", bodyAr: "ري منتظم وفحص رطوبة التربة للمساعدة على تجنب الإفراط في الري وتعفن الجذور." },
  { image: "pruning.webp", pixels: 873, alt: "Trimming a yellow leaf from a peace lily", altAr: "تقليم ورقة صفراء من زنبق السلام", en: "Pruning and trimming", ar: "التقليم والتشذيب", body: "We remove dry and yellow leaves, trim dead branches and maintain the plant's shape.", bodyAr: "نزيل الأوراق الجافة والصفراء ونقص الأغصان الميتة ونحافظ على شكل النبات." },
  { image: "leaf-cleaning.webp", pixels: 876, alt: "Wiping a broad green leaf with a soft cloth", altAr: "مسح ورقة خضراء بقطعة قماش ناعمة", en: "Leaf cleaning", ar: "تنظيف الأوراق", body: "We clean dust from leaves to keep foliage looking healthy and shiny, and clear away dead leaves and debris.", bodyAr: "ننظف الغبار عن الأوراق للحفاظ على مظهرها الصحي ولمعانها، ونزيل الأوراق الميتة والمخلفات." },
  { image: "fertilizing.webp", pixels: 881, alt: "Measuring liquid fertilizer beside a snake plant", altAr: "قياس سماد سائل بجانب نبات جلد النمر", en: "Fertilizing", ar: "التسميد", body: "We provide suitable nutrients through monthly or seasonal fertilizing.", bodyAr: "نوفر العناصر الغذائية المناسبة من خلال التسميد الشهري أو الموسمي." },
];

export function ServicesPage() {
  const { isArabic } = useSiteLanguage();
  const title = isArabic ? "العناية بنباتات المكاتب" : "Office plant maintenance";
  const description = isArabic ? "العناية بنباتات مكتبك في قطر، من الري والتقليم إلى تنظيف الأوراق والتسميد." : "Care for your office plants in Qatar, from watering and pruning to leaf cleaning and fertilizing.";
  return <section className="page-shell brand-page services-page">
    <Seo title={isArabic ? `${title} في قطر` : `${title} in Qatar`} description={description} path="/services" structuredData={{ "@context": "https://schema.org", "@type": "Service", name: title, description, provider: { "@type": "Organization", name: "QLeaves", url: "https://qleaves.qa" }, areaServed: { "@type": "Country", name: "Qatar" }, url: "https://qleaves.qa/services" }} />
    <header className="brand-hero services-hero">
      <div>
        <p className="eyebrow">{isArabic ? "خدمات QLeaves" : "QLeaves services"}</p>
        <h1>{title}</h1>
        <p>{description}</p>
        <div className="brand-copy"><p>{isArabic ? "تحتاج نباتات المكتب إلى عناية منتظمة بالتربة والأوراق والنمو. تشمل خدماتنا مهام العناية التالية، ويمكنك التواصل معنا لمناقشة ما تحتاجه نباتاتك." : "Office plants need regular attention to their soil, leaves and growth. Our maintenance services cover the care tasks below. Tell us about your plants so we can discuss what they need."}</p></div>
        <a className="primary-button" href="#service-enquiry">{isArabic ? "استفسر عن العناية بالنباتات" : "Ask about plant care"}</a>
      </div>
    </header>
    <section className="services-overview" aria-labelledby="services-heading">
      <h2 id="services-heading">{isArabic ? "خدماتنا" : "Our services"}</h2>
    <div className="brand-services services-gallery">
      {services.map((service, index) => <section className="brand-service" key={service.en} aria-labelledby={`service-${index}`}>
        <img className="service-photo" src={`/media/services/${service.image}`} width={service.pixels} height={service.pixels} alt={isArabic ? service.altAr : service.alt} loading="lazy" decoding="async" />
        <div className="service-copy">
        <span className="brand-service__number" aria-hidden="true">0{index + 1}</span>
        <h2 id={`service-${index}`}>{isArabic ? service.ar : service.en}</h2>
        <p>{isArabic ? service.bodyAr : service.body}</p>
        </div>
      </section>)}
    </div>
    </section>
    <section className="brand-enquiry" id="service-enquiry" aria-labelledby="service-enquiry-heading">
      <div className="brand-enquiry__intro">
        <p className="eyebrow">{isArabic ? "لنتحدث عن نباتاتك" : "Let’s talk plant care"}</p>
        <h2 id="service-enquiry-heading">{isArabic ? "أخبرنا عن نباتات مكتبك" : "Tell us about your office plants"}</h2>
        <p>{isArabic ? "تواصل معنا لمناقشة العناية التي تحتاجها نباتاتك وتأكيد الخدمات المشمولة في خطة الصيانة." : "Get in touch to discuss the care your plants need and confirm which services would be included in your maintenance plan."}</p>
      </div>
      <div className="brand-enquiry__guide">
        <h3>{isArabic ? "ما الذي يمكنك مشاركته معنا؟" : "What to share with us"}</h3>
        <ol>
          <li>{isArabic ? "موقع المكتب وعدد النباتات." : "Your office location and the number of plants."}</li>
          <li>{isArabic ? "أي أوراق جافة أو صفراء، أو أسئلة عن الري." : "Any dry or yellow leaves, or questions about watering."}</li>
          <li>{isArabic ? "صور توضح ما يحتاج إلى عناية." : "Photos that show what needs attention."}</li>
        </ol>
        <p>{isArabic ? "اسأل الفريق عن المواعيد والتكلفة قبل الاتفاق على الخدمة." : "Ask the team about scheduling and cost before agreeing to the service."}</p>
      </div>
      <a className="primary-button brand-enquiry__contact" href={WHATSAPP_URL} target="_blank" rel="noreferrer">{isArabic ? "تواصل مع QLeaves عبر واتساب" : "Contact QLeaves on WhatsApp"}<DirectionArrow external rtl={isArabic} /></a>
    </section>
  </section>;
}
