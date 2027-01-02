import { ERAGNY_SIZES, srcSet } from "@/lib/responsive-image";

// Pissarro's garden on the phone home. Its box shows a 16-pixel copy of the
// painting, blurred, from the first paint (a data: URL in phone/home.css, 118
// bytes); the picture comes into focus over it once loaded. Written as HTML so
// that its `onload` works before React has hydrated, which is when the picture
// usually lands. A picture there with the page (the browser's cache) shows as
// it is, with no animation.

const ONLOAD =
  "var p=performance.getEntriesByType('paint')[0];if(p&&performance.now()-p.startTime>150)this.setAttribute('data-in','')";

const HTML =
  `<source type="image/avif" srcset="${srcSet("/images/eragny", "avif")}" sizes="${ERAGNY_SIZES}">` +
  `<img src="/images/eragny.webp" srcset="${srcSet("/images/eragny", "webp")}" sizes="${ERAGNY_SIZES}" alt="" width="1200" height="950" fetchpriority="high" decoding="async" onload="${ONLOAD}">`;

export function HomePainting() {
  return <picture className="dash-paint" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: HTML }} />;
}
