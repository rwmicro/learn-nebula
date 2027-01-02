// The index of changed notes (/note-changes.json), for the lists: fetched
// once per page, and only when the reader has read a note.

import { useEffect, useState } from "react";
import type { ChangeIndex } from "../note-changes";
import type { ReadingStore } from "../reading-progress";

let pending: Promise<ChangeIndex | null> | null = null;

export function loadChangeIndex(store: ReadingStore): Promise<ChangeIndex | null> {
  if (pending) return pending;
  if (!Object.values(store).some((e) => e.r != null)) return Promise.resolve(null);
  // "no-cache": asks the server whether it moved, a 304 most of the time.
  pending = fetch("/note-changes.json", { cache: "no-cache" })
    .then((r) => (r.ok ? (r.json() as Promise<ChangeIndex>) : null))
    .catch(() => null);
  return pending;
}

/** The index once loaded, null until then (and for a first visit). */
export function useChangeIndex(store: ReadingStore): ChangeIndex | null {
  const [index, setIndex] = useState<ChangeIndex | null>(null);
  useEffect(() => {
    let live = true;
    void loadChangeIndex(store).then((i) => live && setIndex(i));
    return () => {
      live = false;
    };
  }, [store]);
  return index;
}
