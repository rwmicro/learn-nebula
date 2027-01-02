import { AUTHOR } from "@/lib/site";
import { t } from "@/lib/i18n";

// Single site-wide footer, the same on every page (the desktop home closes on
// its own colophon, components/home/HomeDesk.tsx, and hides this one).
//
// A sky over Rembrandt's Three Trees (1643, Art Institute of Chicago, CC0),
// whose colour follows the reader's clock: aube, jour, estampe (ink on the
// plate's paper), crépuscule, nuit. Each sky is a set of tokens on
// footer[data-ciel] (assets/css/footer.css); SKY_SCRIPT below picks it from
// the local hour before the footer paints, and holds back the etching
// (gf-far: ~300 KB of masks) until the footer comes within 1000px of the
// screen. A low strip on purpose: the wordmark, a line of Candide, the
// licence and the etching's credit, no navigation (the header and the tab bar have it).
//
// Built in the default locale (fr) like every other string, and swapped at
// runtime by public/js/i18n.js through the data-i18n markers, which only
// replace textContent: each run of text carries its own key.

// 5–8 h aube, 8–11 h jour, 11–15 h estampe, 15–17 h jour, 17–20 h
// crépuscule, otherwise nuit. Runs inline right after the footer, so the
// right sky is set before the first paint; re-checked every minute.
const SKY_SCRIPT = `(function(){var f=document.getElementById("site-foot");if(!f)return;function s(){var h=new Date().getHours();f.dataset.ciel=h>=5&&h<8?"aube":h>=11&&h<15?"estampe":h>=8&&h<17?"jour":h>=17&&h<20?"crepuscule":"nuit"}s();setInterval(s,60000);if("IntersectionObserver"in window){f.classList.add("gf-far");var o=new IntersectionObserver(function(e){if(e.some(function(x){return x.isIntersecting})){f.classList.remove("gf-far");o.disconnect()}},{rootMargin:"1000px 0px"});o.observe(f)}})();`;

export function Footer() {
  const year = new Date().getFullYear();
  return (
    <>
      <footer id="site-foot" data-pagefind-ignore className="site-foot gf" data-ciel="nuit">
        <div className="gf-veil" aria-hidden="true" />
        <div
          className="gf-land"
          role="img"
          aria-label={t("footer.engravingAlt")}
          data-i18n-aria-label="footer.engravingAlt"
        >
          <i />
          <i />
          <i />
        </div>
        <div className="gf-soil" aria-hidden="true" />
        <div className="gf-in">
          <a className="gf-word" href="/">
            {/* eslint-disable-next-line @next/next/no-img-element -- static export, 4 KB PNG */}
            <img src="/brand/logo-sombre.png" alt="" width={28} height={28} />
            <span>Garden of Knowledge</span>
          </a>
          <p className="gf-quote" dir="auto">
            <q data-i18n="footer.quote">{t("footer.quote")}</q>{" "}
            <cite data-i18n="footer.quoteBy">{t("footer.quoteBy")}</cite>
          </p>
          <div className="gf-colo">
            <span>
              © {year} {AUTHOR} ·{" "}
              <a
                href="https://creativecommons.org/licenses/by-nc-sa/4.0/"
                title={t("footer.licenseAlt")}
                data-i18n-title="footer.licenseAlt"
              >
                CC BY-NC-SA 4.0
              </a>
            </span>
            <span>
              Rembrandt,{" "}
              <a href="https://www.artic.edu/artworks/29271">
                <i data-i18n="footer.threeTrees">{t("footer.threeTrees")}</i>
              </a>
              , 1643
            </span>
          </div>
        </div>
      </footer>
      <script dangerouslySetInnerHTML={{ __html: SKY_SCRIPT }} />
    </>
  );
}
