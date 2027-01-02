"use client";

import { useMemo, useState, type ReactNode } from "react";
import { SAY_MAX } from "@/lib/chess-friend";
import { encodeQr, qrPath } from "@/lib/qr";
import { ChessIcon } from "./chess-icons";
import { Sheet, type Tr } from "./chess-ui";

// What the two ways of playing a friend share: the link to send
// (ChessFriend.tsx, live; ChessMail.tsx, by correspondence) and the messages.

function Qr({ text, label }: { text: string; label: string }) {
  const qr = useMemo(() => {
    try {
      return encodeQr(text, "M");
    } catch {
      return null;
    }
  }, [text]);
  if (!qr) return null;
  const n = qr.size + 8;
  return (
    <svg className="chess-qr" viewBox={`0 0 ${n} ${n}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#fff" />
      <path d={qrPath(qr, 4)} fill="#000" />
    </svg>
  );
}

/** Send or copy an address of this page. */
export function useShare(hash: string, tr: Tr) {
  const [copied, setCopied] = useState(false);
  const url = typeof location === "undefined" ? "" : `${location.origin}/echecs/${hash}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the link stays selectable */
    }
  };
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ url, title: tr("chessFriend.shareTitle") });
      else await copy();
    } catch {
      /* closed without sharing */
    }
  };
  return { url, copied, copy, share };
}

export function ShareLink({ link, tr }: { link: ReturnType<typeof useShare>; tr: Tr }) {
  return (
    <>
      <h2 className="chess-xl2">{tr("chessFriend.sendLink")}</h2>
      <Qr text={link.url} label={tr("chessFriend.qr")} />
      <p className="chess-url" dir="ltr">
        {link.url.replace(/^https?:\/\//, "")}
      </p>
      <div className="chess-duo">
        <button type="button" className="chess-btn chess-btn--pri" onClick={() => void link.share()}>
          <ChessIcon name="next" />
          {tr("chessFriend.share")}
        </button>
        <button type="button" className="chess-btn" onClick={() => void link.copy()}>
          <ChessIcon name={link.copied ? "ok" : "copy"} />
          {tr(link.copied ? "chess.copied" : "chessFriend.copy")}
        </button>
      </div>
    </>
  );
}

/** `onSay` answers whether the message left: the field is emptied then. */
export function TalkSheet({
  talk,
  ready,
  quick,
  onSay,
  onClose,
  tr,
  children,
}: {
  talk: readonly { mine: boolean; x: string }[];
  ready: boolean;
  quick: readonly string[];
  onSay: (x: string) => boolean | Promise<boolean>;
  onClose: () => void;
  tr: Tr;
  children?: ReactNode;
}) {
  const [text, setText] = useState("");
  const say = async (raw: string) => {
    const x = raw.trim().slice(0, SAY_MAX);
    if (x && ready && (await onSay(x))) setText("");
  };
  return (
    <Sheet title={tr("chessFriend.message")} closeLabel={tr("chess.endClose")} onClose={onClose}>
      <div className="chess-talk" role="log">
        {talk.map((x, i) => (
          <p key={i} className={x.mine ? "chess-asked" : "chess-told"}>
            {x.x}
          </p>
        ))}
      </div>
      <p className="chess-suggest">
        {quick.map((k) => (
          <button key={k} type="button" className="chess-chip-btn" disabled={!ready} onClick={() => void say(tr(k))}>
            {tr(k)}
          </button>
        ))}
      </p>
      <form
        className="chess-ask"
        onSubmit={(e) => {
          e.preventDefault();
          void say(text);
        }}
      >
        <input value={text} maxLength={SAY_MAX} placeholder={tr("chessFriend.yourMessage")} aria-label={tr("chessFriend.yourMessage")} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="chess-round-btn is-pri" aria-label={tr("chessCoach.send")} disabled={!ready || !text.trim()}>
          <ChessIcon name="next" />
        </button>
      </form>
      {children}
    </Sheet>
  );
}
