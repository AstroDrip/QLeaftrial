import { Link } from "react-router-dom";

export type RailItem = { key: string; to: string; image: string; srcSet?: string; name: string; count?: string };

/** A single, user-controlled row. No autoplay, cloned links or slideshow controls. */
export function CategoryRail({ items, headingId, title, viewAll, onIntent }: {
  items: RailItem[]; headingId: string; title: string; viewAll: string; onIntent?: () => void;
}) {
  return (
    <>
      <div className="section-head">
        <h2 id={headingId}>{title}</h2>
        <div className="section-head__aside"><Link to="/shop">{viewAll}</Link></div>
      </div>
      <div className="rail__scroller" role="group" aria-labelledby={headingId} tabIndex={0}>
        <ul className="home-categories">
          {items.map(item => (
            <li key={item.key}>
              <Link to={item.to} onMouseEnter={onIntent} onFocus={onIntent}>
                <img src={item.image} srcSet={item.srcSet} sizes={item.srcSet ? "(max-width: 1023px) 50vw, 33vw" : undefined} alt="" width={640} height={640} loading="lazy" decoding="async" draggable={false} />
                <span className="home-categories__name">{item.name}</span>
                {item.count ? <span className="home-categories__count">{item.count}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
