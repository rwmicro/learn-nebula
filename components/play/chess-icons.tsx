// The line icons of the chess pages (24×24, drawn with currentColor): the
// tactical motifs, and the few actions of the training.

const PATHS = {
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  ok: '<path d="M5 12.500l4.5 4.500L19 7.5"/>',
  undo: '<path d="M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2"/>',
  clock: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/>',
  flame: '<path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2.5 1.5-4 2.5-5 .3 1.8 1 2.5 2 3C10.5 8.5 10.5 6 12 3Z"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8"/>',
  book: '<path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2ZM12 6v14"/>',
  bulb: '<path d="M9 18h6M10 21h4M8.5 14.500A6 6 0 1 1 15.5 14.500c-.7.7-1 1.5-1 2.500h-5c0-1-.3-1.8-1-2.500Z"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  play: '<path d="M7 4.500v15l12-7.500Z"/>',
  up: '<path d="M4 17l6-6 4 4 6-8M15 7h5v5"/>',
  down: '<path d="M4 7l6 6 4-4 6 8M15 17h5v-5"/>',
  eq: '<path d="M5 9h14M5 15h14"/>',
  next: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  rep: '<path d="M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5"/>',
  cards: '<rect x="3" y="7" width="13" height="14" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v12"/>',
  bolt: '<path d="M13 2L5 13.500h6L10 22l8-11.500h-6Z"/>',
  cal: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  star: '<path d="M12 3.500l2.6 5.4 5.9.8-4.3 4.1 1 5.900L12 16.900l-5.2 2.8 1-5.900L3.5 9.700l5.9-.8Z"/>',
  mate: '<path d="M12 3v5M9.5 5.500h5M7 20h10M7.5 17c-4-3-4-8 0-8 2 0 3.5 1 4.5 3 1-2 2.5-3 4.5-3 4 0 4 5 0 8Z"/>',
  fork: '<circle cx="12" cy="19" r="2.5"/><path d="M10.5 17L5 7M13.5 17L19 7M4 11l1-4.500L9 8.500M20 11l-1-4.5-4 2"/>',
  pin: '<circle cx="4.5" cy="19.5" r="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 18l4-4M14 10l2-2"/><rect x="16.5" y="3" width="4.5" height="4.5" rx="1"/>',
  disc: '<path d="M3 12h17M16 8l4 4-4 4"/><path d="M9 9V4M7 6l2-2 2 2"/><circle cx="9" cy="12" r="2"/>',
  skew: '<path d="M3 21L20 4M15 4h5v5"/><circle cx="8" cy="16" r="2.5"/><circle cx="14" cy="10" r="2.5"/>',
  sac: '<path d="M12 3v11M8 10l4 4 4-4M4 20h16"/><path d="M6 17h12"/>',
  trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0ZM7 6H4c0 3 1 5 3.5 5M17 6h3c0 3-1 5-3.5 5M12 14v4M8 21h8M9.5 18h5"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  take: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><circle cx="12" cy="12" r="3.5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>',
  filter: '<path d="M4 7h16M7 12h10M10 17h4"/>',
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  pen: '<path d="M4 20l1-4.500L16 4.500l3.500 3.500L8.5 19ZM14 6.500l3.500 3.500"/>',
  trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',
  dl: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  chat: '<path d="M4 5h16v11H10l-4 4v-4H4Z"/>',
  link: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
  flag: '<path d="M6 21V4h12l-3 4.500 3 4.500H6"/>',
  tower: '<path d="M7 20h10M8 20l1-9h6l1 9M6 4v5h12V4h-3v2h-2V4h-2v2H9V4Z"/>',
  first: '<path d="M6 5v14M18 6l-7 6 7 6"/>',
  prev: '<path d="M15 5l-7 7 7 7"/>',
  fwd: '<path d="M9 5l7 7-7 7"/>',
  last: '<path d="M18 5v14M6 6l7 6-7 6"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  cog: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.200 2.200M16.200 16.200l2.200 2.200M18.400 5.600l-2.200 2.200M7.800 16.200l-2.200 2.200"/>',
  friends: '<circle cx="9" cy="8" r="3.500"/><path d="M3 20c0-4 2.500-6 6-6s6 2 6 6M16 5a3.500 3.500 0 0 1 0 6.500M18 14.500c2 .8 3 2.700 3 5.500"/>',
  flip: '<path d="M8 4v15M4.500 15.500L8 19l3.500-3.500M16 20V5M12.500 8.500L16 5l3.500 3.500"/>',
  half: '<path d="M7 5v7M5.500 6.500L7 5M18 5L6 19M14 14.500c.5-1.500 4-1.500 4 .5 0 1.500-4 2.500-4 4h4"/>',
  tree: '<circle cx="6" cy="12" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="18" cy="18" r="2"/><path d="M8 12h3c3 0 2-6 5-6M11 12c3 0 2 6 5 6"/>',
} as const;
export type ChessIconName = keyof typeof PATHS;

/** The icon of each motif (lib/chess-records.ts MOTIFS). */
export const MOTIF_ICON: Record<string, ChessIconName> = {
  fork: "fork",
  pin: "pin",
  mateIn1: "mate",
  mateIn2: "mate",
  skewer: "skew",
  sacrifice: "sac",
  discoveredAttack: "disc",
  hangingPiece: "take",
};

export function ChessIcon({ name, className }: { name: ChessIconName; className?: string }) {
  return (
    <svg
      className={`chess-ic${name === "next" ? " is-next" : ""}${className ? ` ${className}` : ""}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: PATHS[name] }}
    />
  );
}
