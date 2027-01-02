"use client";

// One account's gains, opened under its row in "comptes lecteurs" — GET
// /api/admin/accounts/:id. Thirty days of the coin ledger by day and kind, with
// the hours they fell between: ninety reviews in an evening read differently
// from ninety in a minute. "C'est normal" clears the flag; "Retirer" takes the
// flagged coins back (the reader sees a "Correction" line in their ledger).

import { useCallback, useEffect, useState } from "react";
import { BUTTON_CLASS, ErrorLine, Muted, Unauthorized, fmtDate, fmtDateTime, type AdminCardProps } from "./shared";
import { adminJson, answerError } from "./admin-api";
import { URLS } from "./store";

interface Gains {
  id: number;
  email: string;
  coins: number;
  unchecked24h: number;
  checkedAt: number | null;
  streak: number;
  gains: { day: string; kind: string; n: number; amount: number; first: number; last: number }[];
}

const KIND: Record<string, string> = {
  welcome: "bienvenue",
  read: "notes lues",
  review: "révisions",
  active: "journée active",
  streak: "palier de série",
  purchase: "achats",
  correction: "correction",
};
const HOUR = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const NUM = new Intl.NumberFormat("fr-FR");
const signed = (n: number) => (n > 0 ? `+${NUM.format(n)}` : NUM.format(n));

export function AccountDetail({
  id,
  flagged,
  onChecked,
  token,
  onUnauthorized,
  onToast,
}: AdminCardProps & { id: number; flagged: boolean; onChecked: () => void }) {
  const [data, setData] = useState<Gains | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const a = await adminJson<Gains>(`${URLS.accounts}/${id}`, token);
      if (a.ok && a.data) {
        setData(a.data);
        setError(null);
      } else setError(answerError(a, "Impossible de lire ce compte"));
    } catch (e) {
      if (e instanceof Unauthorized) onUnauthorized();
      else setError("Impossible de lire ce compte.");
    }
  }, [id, token, onUnauthorized]);
  useEffect(() => {
    load();
  }, [load]);

  async function check(withdraw: boolean) {
    if (!data) return;
    const n = Math.min(data.unchecked24h, Math.max(0, data.coins));
    if (withdraw && !window.confirm(`Retirer ${NUM.format(n)} pièces à ${data.email} ? Ce compte le verra dans son historique.`))
      return;
    setBusy(true);
    try {
      const a = await adminJson<{ taken: number }>(`${URLS.accounts}/${id}/check`, token, {
        method: "POST",
        body: JSON.stringify({ withdraw }),
      });
      if (!a.ok) {
        setError(answerError(a, "Action impossible"));
        return;
      }
      onToast(withdraw ? `${NUM.format(a.data?.taken ?? 0)} pièces retirées.` : "Compte vérifié.");
      onChecked();
      await load();
    } catch (e) {
      if (e instanceof Unauthorized) onUnauthorized();
      else setError("Action impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-account-detail">
      {error && <ErrorLine>{error}</ErrorLine>}
      {!data && !error && <Muted>Chargement…</Muted>}
      {data && (
        <>
          <p className="m-0 mb-2 text-small text-muted-warm">
            Série de {data.streak} j · {data.checkedAt ? `vérifié le ${fmtDateTime(data.checkedAt)}` : "jamais vérifié"}
          </p>
          {data.gains.length === 0 ? (
            <Muted>Aucun mouvement de pièces depuis 30 jours.</Muted>
          ) : (
            <ul className="admin-gains">
              {data.gains.map((g) => (
                <li key={`${g.day}:${g.kind}`}>
                  <span className="tabular-nums text-muted-warm">{fmtDate(`${g.day}T12:00:00`)}</span>
                  <span>
                    {KIND[g.kind] ?? g.kind}
                    {g.n > 1 && ` × ${g.n}`}
                    <span className="text-muted-warm">
                      {" · "}
                      {HOUR.format(g.first)}
                      {g.n > 1 && ` à ${HOUR.format(g.last)}`}
                    </span>
                  </span>
                  <strong className="tabular-nums">{signed(g.amount)}</strong>
                </li>
              ))}
            </ul>
          )}
          {flagged && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={BUTTON_CLASS} disabled={busy} onClick={() => check(false)}>
                C&apos;est normal
              </button>
              <button
                type="button"
                className={`${BUTTON_CLASS} admin-btn-danger`}
                disabled={busy || data.coins <= 0}
                onClick={() => check(true)}
              >
                Retirer {NUM.format(Math.min(data.unchecked24h, Math.max(0, data.coins)))} pièces
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
