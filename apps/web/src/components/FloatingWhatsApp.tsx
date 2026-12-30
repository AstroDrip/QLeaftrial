import { useSyncExternalStore, type RefObject } from "react";
import { useLocation } from "react-router-dom";
import { useSiteLanguage } from "../app/providers";
import { whatsappLink } from "../content/contact";
import { getPlantEnquiry, subscribePlantEnquiry } from "../content/enquiry";
import { useFooterPlacement } from "../hooks/use-footer-placement";
import { WhatsAppIcon } from "./icons";

const HIDDEN_ON = /^\/(?:cart|checkout|review|order\/[^/]+|invoice\/[^/]+)\/?$/;
export function FloatingWhatsApp({ footer }: { footer: RefObject<HTMLElement | null> }) {
  const { pathname } = useLocation();
  const { isArabic } = useSiteLanguage();
  const contextual = useSyncExternalStore(subscribePlantEnquiry, getPlantEnquiry, () => null);
  const visible = !HIDDEN_ON.test(pathname) && !/^\/admin(?:\/|$)/.test(pathname);
  const placement = useFooterPlacement(footer, visible);
  if (!visible) return null;
  const message = contextual ?? (isArabic ? "مرحبًا، أود الاستفسار عن نباتات QLeaves." : "Hello, I'd like to enquire about QLeaves plants.");
  const label = isArabic ? "تواصل مع QLeaves عبر واتساب" : "Contact QLeaves on WhatsApp";
  return <a className={`floating-whatsapp${placement.docked ? " floating-whatsapp--docked" : ""}`} style={placement.docked ? { "--footer-height": `${placement.footerHeight}px` } as React.CSSProperties : undefined}
    href={whatsappLink(message)} target="_blank" rel="noreferrer" aria-label={label} data-testid="floating-whatsapp">
    <WhatsAppIcon />
  </a>;
}
