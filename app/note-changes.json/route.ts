// /note-changes.json — slug → [from, until[, the reads a later edit has
// outdated (lib/note-changes.ts). Fetched by the note lists, and only for a
// reader who has read something (lib/client/note-changes.ts).
import { noteChangesJson } from "@/lib/node/note-changes";

export const dynamic = "force-static";

export async function GET() {
  return new Response(noteChangesJson(), {
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
