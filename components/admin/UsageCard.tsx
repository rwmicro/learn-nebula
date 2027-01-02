"use client";

// The assistant's traffic against its caps — GET /api/admin/usage: assistant questions and
// translations over the last 24 h against ASK_DAILY_LIMIT /
// TRANSLATE_DAILY_LIMIT (the server-wide caps in server/routes/ask.ts and
// translate.ts). While SERVER_LLM_OFFERED is off the answers are written on the
// reader's own device: the server only looks up excerpts, so this is a count of
// searches and costs nothing. Counted in memory, so a restart starts from zero.

import { CardHeader, ErrorLine, Muted, RefreshButton, type AdminCardProps } from "./shared";
import { URLS, useAdminResource } from "./store";
import { SERVER_LLM_OFFERED } from "@/lib/client/garden-ai-flags";

export interface Meter {
  used: number | null;
  limit: number | null;
}

export interface UsageData {
  ask: Meter;
  translate: Meter;
}

/** From this share of the cap on, the meter (and its dashboard tile) warns. */
export const USAGE_WARN = 0.8;

export function nearCap(m: Meter | undefined): boolean {
  return !!m && m.used !== null && !!m.limit && m.used / m.limit >= USAGE_WARN;
}

const POLL_MS = 60_000;

export function UsageCard({ token, onUnauthorized }: AdminCardProps) {
  const res = useAdminResource<UsageData>(URLS.usage, token, onUnauthorized, { pollMs: POLL_MS });
  const d = res.data;
  return (
    <section id="admin-usage" className="admin-card">
      <CardHeader title={SERVER_LLM_OFFERED ? "assistant · coût" : "assistant · recherches"}>
        <RefreshButton busy={res.busy} onClick={() => res.reload()} label="Actualiser la consommation" />
      </CardHeader>
      {res.failed && <ErrorLine>Impossible de lire la consommation.</ErrorLine>}
      {!d && !res.failed && <Muted>Chargement…</Muted>}
      {d && (
        <>
          <MeterRow
            label={SERVER_LLM_OFFERED ? "Questions à l'assistant" : "Recherches d'extraits"}
            env="ASK_DAILY_LIMIT" m={d.ask} />
          {(SERVER_LLM_OFFERED || !!d.translate.used) && (
            <MeterRow label="Traductions" env="TRANSLATE_DAILY_LIMIT" m={d.translate} />
          )}
          <p className="m-0 mt-2 text-micro text-muted-warm">
            {!SERVER_LLM_OFFERED &&
              "Le serveur cherche les extraits, la réponse s'écrit sur l'appareil du lecteur : rien n'est facturé. "}
            Appels des dernières 24 h, comptés en mémoire depuis le dernier démarrage du serveur.
          </p>
        </>
      )}
    </section>
  );
}

function MeterRow({ label, env, m }: { label: string; env: string; m: Meter }) {
  if (m.limit === null || m.used === null) {
    return (
      <div className="admin-meter">
        <div className="admin-meter-head">
          <span>{label}</span>
          <span className="text-muted-warm">
            pas de plafond (<code>{env}</code>)
          </span>
        </div>
      </div>
    );
  }
  const share = m.limit ? Math.min(1, m.used / m.limit) : 0;
  const warn = nearCap(m);
  return (
    <div className={`admin-meter ${warn ? "is-warn" : ""}`}>
      <div className="admin-meter-head">
        <span>{label}</span>
        <span className="tabular-nums">
          <strong>{m.used.toLocaleString("fr-FR")}</strong> / {m.limit.toLocaleString("fr-FR")}
          {warn && <span className="admin-pill is-warn ml-2">{share >= 1 ? "plafond atteint" : "proche du plafond"}</span>}
        </span>
      </div>
      <div
        className="admin-meter-track"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={m.limit}
        aria-valuenow={m.used}
      >
        <span style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  );
}
