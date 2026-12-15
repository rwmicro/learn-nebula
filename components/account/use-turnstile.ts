"use client";

import { useEffect, useRef } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      getResponse: (id?: string) => string | undefined;
      reset: (id?: string) => void;
    };
  }
}

/** Turnstile's name for each interface language: it otherwise follows the
 *  browser's, and asked a French reader to "Verify you are human". */
const TURNSTILE_LANG: Record<string, string> = { fr: "fr", en: "en", es: "es", ar: "ar", zh: "zh-cn", id: "id" };

/** The Cloudflare Turnstile widget of the login form, when the server asks
 *  for one: `box` is the element it renders into (keep it mounted), `token()`
 *  its current answer ("" without a widget), `reset()` after each request.
 *  `locale` is the site's language at first render (Turnstile can't switch
 *  a widget's language once drawn). */
export function useTurnstile(siteKey: string | undefined, locale?: string) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);

  useEffect(() => {
    if (!siteKey) return;
    const render = () => {
      if (window.turnstile && box.current && widget.current == null) {
        widget.current = window.turnstile.render(box.current, {
          sitekey: siteKey,
          size: "flexible",
          theme: "auto",
          language: (locale && TURNSTILE_LANG[locale]) || "auto",
        });
      }
    };
    if (window.turnstile) render();
    else {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
      s.async = true;
      s.onload = render;
      document.head.appendChild(s);
    }
    // Not on a locale change: the widget is drawn once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey]);

  return {
    box,
    token: () => (window.turnstile && widget.current != null ? (window.turnstile.getResponse(widget.current) ?? "") : ""),
    reset: () => {
      if (window.turnstile && widget.current != null) window.turnstile.reset(widget.current);
    },
  };
}

/** `?next=/admin/` on /compte/: where the e-mailed link, or a passkey, brings
 *  the reader. Only a path of this site: "//host" and "/\host" (which
 *  browsers read as "//host") resolve to another origin and are dropped, and
 *  what is returned is rebuilt from the parsed URL, never the raw value. */
export function nextParam(): string | undefined {
  const next = new URLSearchParams(location.search).get("next");
  if (!next || !next.startsWith("/")) return undefined;
  try {
    const u = new URL(next, location.origin);
    return u.origin === location.origin ? u.pathname + u.search + u.hash : undefined;
  } catch {
    return undefined;
  }
}
