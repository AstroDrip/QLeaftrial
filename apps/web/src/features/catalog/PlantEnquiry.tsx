import { useEffect } from "react";
import { whatsappLink } from "../../content/contact";
import { setPlantEnquiry } from "../../content/enquiry";
import type { ProductDetail } from "./product-types";
import { isStartingPrice } from "./product-presentation";

export function plantEnquiryText(product: ProductDetail, isArabic: boolean, url: string, displayName = isArabic ? product.nameAr?.trim() || product.name : product.name, displayCategory = isArabic ? product.categoryAr?.trim() || product.category : product.category): string {
  const name = displayName;
  const category = displayCategory;
  const price = product.priceQar <= 0
    ? (isArabic ? "السعر: سيُعلن قريبًا، وسيؤكده فريقنا معك." : "Price: Coming soon — our team will confirm the price with you.")
    : isArabic
      ? `السعر: ${isStartingPrice(product) ? "يبدأ من " : ""}${product.priceQar} ر.ق${isStartingPrice(product) ? " (سعر بداية وليس السعر النهائي المؤكد)" : ""}`
      : `Price: ${isStartingPrice(product) ? "From " : ""}QAR ${product.priceQar}`;
  const height = product.heightCm ? (isArabic ? `الارتفاع: نحو ${product.heightCm} سم مع الأصيص` : `Height: About ${product.heightCm} cm with the pot`) : "";
  return [isArabic ? `مرحبًا، أود الاستفسار عن ${name}` : `Hello, I'd like to enquire about ${name}`, `${isArabic ? "الفئة" : "Category"}: ${category}`, price, height, `${isArabic ? "رابط النبات" : "Plant link"}: ${url}`, isArabic ? "ما سؤالك؟ أضف استفسارك هنا." : "What would you like to know? Add your question here."].filter(Boolean).join("\n");
}

export function PlantEnquiry({ product, isArabic, url, name, category }: { product: ProductDetail; isArabic: boolean; url: string; name: string; category: string }) {
  const message = plantEnquiryText(product, isArabic, url, name, category);
  useEffect(() => setPlantEnquiry(message), [message]);
  return <section className="product-enquiry" aria-label={isArabic ? "استفسار عن النبات" : "Plant enquiry"}>
    <p>{isArabic ? "هل لديك سؤال عن هذا النبات؟" : "Have a question about this plant?"}</p>
    <a className="product-detail__ask" href={whatsappLink(message)} target="_blank" rel="noreferrer">{isArabic ? "استفسر عبر واتساب" : "Enquire on WhatsApp"}</a>
  </section>;
}
