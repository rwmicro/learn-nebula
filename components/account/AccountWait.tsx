import { Sprout } from "@/components/ui/GrowLoader";

/** The phone's profile (AccountPhone.tsx) before the server has answered: the
 *  same boxes at the same places, empty, a seed coming up in the avatar's
 *  circle. Shown by CSS only to a browser that was signed in
 *  (assets/css/account.css, `data-account` on <html>). */
export function AccountWait({ label }: { label: string }) {
  return (
    <div className="ap ap-wait" role="status" aria-label={label}>
      <div className="ap-hero">
        <span className="ap-wait-av">
          <Sprout />
        </span>
        <i className="sk ap-wait-h1" />
        <i className="sk ap-wait-who" />
      </div>
      <div className="ap-stat3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="ap-st">
            <i className="sk" />
            <i className="sk" />
            <i className="sk" />
          </div>
        ))}
      </div>
      <div className="ap-card ap-weekcard">
        <div className="ap-wait-week">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <i key={i} className="sk" />
          ))}
        </div>
        <i className="sk ap-wait-bar" />
      </div>
      <i className="sk ap-wait-sect" />
      <div className="ap-list">
        {[0, 1].map((i) => (
          <div key={i} className="ap-row">
            <i className="sk ap-ico" />
            <span className="ap-tx">
              <i className="sk" />
              <i className="sk" />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
