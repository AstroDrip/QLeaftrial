import type { ImgHTMLAttributes } from "react";

export function ProductImagePlaceholder({
  className,
  ...props
}: Omit<ImgHTMLAttributes<HTMLDivElement>, "src">) {
  return (
    <div
      {...props}
      className={`product-image-placeholder ${className ?? ""}`.trim()}
      role="img"
      aria-label="Photo coming soon - الصورة قريبًا"
    >
      <svg aria-hidden="true" viewBox="0 0 48 48" className="product-image-placeholder__icon">
        <rect x="5" y="10" width="38" height="28" rx="4" />
        <circle cx="18" cy="21" r="4" />
        <path d="M9 34l9-9 6 6 5-5 10 8" />
      </svg>
      <span lang="en">Photo coming soon</span>
      <span lang="ar" dir="rtl">الصورة قريبًا</span>
    </div>
  );
}
