import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PlantEnquiry, plantEnquiryText } from "./PlantEnquiry";
import type { ProductDetail } from "./product-types";

const product: ProductDetail = { id: "1", slug: "rubber-tree", name: "Rubber Tree", nameAr: "شجرة المطاط", category: "Indoor", categoryAr: "داخلي", categoryParent: "indoor", priceQar: 580, description: "", light: null, image: null, media: [], heightCm: 80 };
const url = "https://qleaves.qa/plants/rubber-tree";

describe("PlantEnquiry", () => {
  it("uses localized name, category, normal price, height and absolute URL", () => {
    const text = plantEnquiryText(product, false, url);
    expect(text).toContain("Rubber Tree"); expect(text).toContain("Category: Indoor");
    expect(text).toContain("Price: QAR 580"); expect(text).toContain("Height: About 80 cm with the pot"); expect(text).toContain(url);
    expect(text).not.toContain("undefined");
  });
  it("localizes Arabic normal prices", () => expect(plantEnquiryText(product, true, url)).toContain("السعر: 580 ر.ق"));
  it("marks starting prices in English and Arabic", () => {
    const outdoor = { ...product, categoryParent: "outdoor", category: "Outdoor" };
    expect(plantEnquiryText(outdoor, false, url)).toContain("Price: From QAR 580");
    expect(plantEnquiryText(outdoor, true, url)).toContain("سعر بداية وليس السعر النهائي المؤكد");
  });
  it("explains zero prices are coming soon in both languages", () => {
    expect(plantEnquiryText({ ...product, priceQar: 0 }, false, url)).toContain("Price: Coming soon — our team will confirm the price with you.");
    expect(plantEnquiryText({ ...product, priceQar: 0 }, true, url)).toContain("سيؤكده فريقنا");
  });
  it("omits missing height and uses the supplied localized display values", () => {
    const text = plantEnquiryText({ ...product, heightCm: null }, true, url, "الاسم الظاهر", "الفئة الظاهرة");
    expect(text).toContain("الاسم الظاهر"); expect(text).toContain("الفئة الظاهرة"); expect(text).not.toContain("الارتفاع:");
  });
  it("encodes the WhatsApp message and exposes the same text on the link", () => {
    render(<PlantEnquiry product={product} isArabic={false} name={product.name} category={product.category} url={url} />);
    const link = screen.getByRole("link", { name: /enquire on whatsapp/i });
    expect(link.getAttribute("href")).toContain("https://wa.me/97452040988?text=");
    expect(decodeURIComponent(link.getAttribute("href")!)).toContain(url);
  });
});
