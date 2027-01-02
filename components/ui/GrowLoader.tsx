import { LOADING_FRAMES } from "@/lib/deco-art";

/** The seed coming up (lib/deco-art.ts): three drawings that take turns
 *  (phone/sub-pages.css). Decorative; alone inside a silhouette. */
export function Sprout() {
  return (
    <span className="grow-loader-art deco" aria-hidden="true">
      {LOADING_FRAMES.map((f, i) => (
        <i key={i} dangerouslySetInnerHTML={{ __html: f }} />
      ))}
    </span>
  );
}

/** A wait shown as a seed coming up, then the words of what is loading. */
export function GrowLoader({ children }: { children: React.ReactNode }) {
  return (
    <div className="grow-loader" role="status">
      <Sprout />
      <span className="grow-loader-tx">{children}</span>
    </div>
  );
}
