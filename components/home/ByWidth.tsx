"use client";

// The home is built once for every width: the phone dashboard, the desktop
// almanac and the tablet tree are all in index.html, and CSS shows one
// (phone/home.css, home-desk.css). Hydrating the hidden ones cost a phone
// the desktop home's render, its effects and its fetches before the page
// answered a tap. So in the browser a layout whose media query doesn't
// match is not rendered: in its place goes an empty <section> with
// dangerouslySetInnerHTML, which hydration adopts without looking inside,
// so the server's HTML stays as it is and none of its code runs. Turning a
// tablet or resizing a window across 640px renders the real one.
//
// Not a Suspense boundary around a lazy component: React's server renderer
// moves a boundary that large to the end of the document (a late segment it
// swaps in), so the layout would be missing until the whole HTML is parsed.

import { useEffect, useState, type ComponentType } from "react";
import { HomeDashboard } from "@/components/home/HomeDashboard";
import { HomeDesk } from "@/components/home/HomeDesk";
import { HomeContent } from "@/components/home/HomeContent";

const EMPTY = { __html: "" };

/** True on the server (it renders every layout) and wherever `query` matches;
 *  turns true for good once it does. */
function useShownAt(query: string): boolean {
  const [shown, setShown] = useState(() => typeof window === "undefined" || window.matchMedia(query).matches);
  useEffect(() => {
    if (shown) return;
    const mq = window.matchMedia(query);
    const on = () => {
      if (mq.matches) setShown(true);
    };
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query, shown]);
  return shown;
}

/** `Component` where `query` matches; elsewhere its server HTML, untouched.
 *  `className` is that of the <section> the component renders as its root. */
function byWidth<P extends object>(query: string, Component: ComponentType<P>, className: string) {
  function ByWidth(props: P) {
    const shown = useShownAt(query);
    return shown ? <Component {...props} /> : <section className={className} suppressHydrationWarning dangerouslySetInnerHTML={EMPTY} />;
  }
  return ByWidth;
}

const PHONE = "(max-width: 639.98px)";
const WIDE = "(min-width: 640px)";

/** The phone dashboard (phone/home.css hides it from 640px). */
export const HomeDashboardByWidth = byWidth(PHONE, HomeDashboard, "dash");
/** The desktop almanac (home-desk.css shows it from 640px). */
export const HomeDeskByWidth = byWidth(WIDE, HomeDesk, "hd");
/** The tree under the dashboard (home-desk.css hides it from 640px). */
export const HomeContentByWidth = byWidth(PHONE, HomeContent, "home-content");
