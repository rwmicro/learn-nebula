// Missions done in the training terminal (/terminal/), kept in localStorage
// and synced with the rest of the progress. On its own, without the shell:
// progress-transfer.ts is on every page.

export const SHELL_KEY = "gkShell";

/** Mission id → when it was first completed (ms). */
export type ShellDone = Record<string, number>;

export function parseShell(raw: string | null): ShellDone {
  const out: ShellDone = {};
  try {
    const v: unknown = JSON.parse(raw ?? "null");
    if (v && typeof v === "object" && !Array.isArray(v))
      for (const [id, t] of Object.entries(v))
        if (/^[a-z][a-z0-9-]{0,40}$/.test(id) && typeof t === "number" && Number.isFinite(t) && t > 0) out[id] = Math.round(t);
  } catch {
    /* not ours */
  }
  return out;
}

/** Union; the earliest date of each. */
export function mergeShell(a: ShellDone, b: ShellDone): ShellDone {
  const out = { ...a };
  for (const [id, t] of Object.entries(b)) out[id] = id in out ? Math.min(out[id], t) : t;
  return out;
}
