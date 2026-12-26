import type { PublicLanguage } from "./public-language.js";

export type PublicPageSeo = { title: string; description: string };

const pages: Record<string, Record<PublicLanguage, PublicPageSeo>> = {
  "/": {
    en: { title: "Indoor & Outdoor Plants in Qatar", description: "QLeaves is an online plant store in Qatar: hand-picked indoor and outdoor plants, delivered across Qatar." },
    ar: { title: "نباتات داخلية وخارجية في قطر", description: "QLeaves متجر إلكتروني للنباتات في قطر: نباتات داخلية وخارجية مختارة بعناية مع التوصيل داخل قطر." },
  },
  "/about": {
    en: { title: "About us", description: "Learn about QLeaves and find our business registration, licensing, customer support, and policy information." },
    ar: { title: "من نحن", description: "تعرف على QLeaves ومعلومات التسجيل والترخيص ودعم العملاء والسياسات." },
  },
  "/services": {
    en: { title: "Office plant maintenance in Qatar", description: "Care for your office plants in Qatar, from watering and pruning to leaf cleaning and fertilizing." },
    ar: { title: "العناية بنباتات المكاتب في قطر", description: "العناية بنباتات مكتبك في قطر، من الري والتقليم إلى تنظيف الأوراق والتسميد." },
  },
  "/green-spaces": {
    en: { title: "Green Spaces", description: "Offices, homes and venues greened by QLeaves in Qatar, with plant stories and growing notes." },
    ar: { title: "مساحات خضراء", description: "مكاتب ومنازل ومرافق زيّنتها QLeaves بالنباتات في قطر، مع مقالات عن العناية." },
  },
  "/privacy": {
    en: { title: "Privacy Policy", description: "How QLeaves collects, uses, shares and protects personal data under Qatar's Law No. 13 of 2016 on Personal Data Privacy Protection." },
    ar: { title: "سياسة الخصوصية", description: "كيف تجمع QLeaves البيانات الشخصية وتستخدمها وتشاركها وتحميها وفق القانون القطري رقم 13 لسنة 2016 بشأن حماية خصوصية البيانات الشخصية." },
  },
  "/terms": {
    en: { title: "Terms & Conditions", description: "Terms for buying plants from QLeaves in Qatar, governed by Qatari law including the Electronic Commerce and Consumer Protection laws." },
    ar: { title: "الشروط والأحكام", description: "شروط شراء النباتات من QLeaves في قطر، وتخضع للقانون القطري بما في ذلك قانوني التجارة الإلكترونية وحماية المستهلك." },
  },
  "/shipping-returns": {
    en: { title: "Shipping & Returns", description: "QLeaves delivery areas, cancellations, faulty items and returns for plant orders in Qatar." },
    ar: { title: "الشحن والإرجاع", description: "مناطق التوصيل والإلغاء والمنتجات المعيبة والإرجاع لطلبات النباتات من QLeaves في قطر." },
  },
};

export function publicPageSeo(path: string, language: PublicLanguage): PublicPageSeo | undefined {
  return pages[path]?.[language];
}
