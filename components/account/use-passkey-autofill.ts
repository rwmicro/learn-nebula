"use client";

import { useCallback, useEffect, useRef } from "react";
import { autofillSignIn, cancelPasskey, passkeySignIn } from "@/lib/client/passkey-client";
import { readHint, writeHint } from "@/lib/client/account-client";
import { nextParam } from "@/components/account/use-turnstile";

/** Signed in by a passkey: remember it, then go where the login was for. */
function signedIn() {
  writeHint({ ...readHint(), in: true });
  const next = nextParam();
  if (next) location.assign(next);
  else location.reload();
}

/**
 * Passkeys in the login form's e-mail autofill (conditional mediation): the
 * field must carry `autocomplete="username webauthn"`. Picking a passkey signs
 * in at once; the magic link below stays for every other case. Re-armed after
 * a refused attempt (an expired challenge, a dismissed prompt) a few times.
 *
 * Returns `signIn()`, the same sign-in from a button: it holds the autofill
 * while the browser's dialog is open (starting one aborts the other, and a
 * re-armed autofill would close the dialog), then re-arms it if the reader
 * dismissed the dialog.
 */
export function usePasskeyAutofill(enabled: boolean | undefined): () => Promise<"ok" | "retry" | "stop"> {
  const ctl = useRef<{ held: boolean; rearm: (() => void) | null }>({ held: false, rearm: null });

  useEffect(() => {
    if (!enabled) return;
    const c = ctl.current;
    let live = true;
    let tries = 0;
    const arm = () => {
      if (c.held) return;
      void autofillSignIn().then((res) => {
        if (!live) return;
        if (res === "ok") signedIn();
        else if (res === "retry" && !c.held && ++tries < 3) window.setTimeout(arm, 1000);
      });
    };
    c.rearm = () => {
      tries = 0;
      arm();
    };
    arm();
    return () => {
      live = false;
      c.rearm = null;
      cancelPasskey();
    };
  }, [enabled]);

  return useCallback(async () => {
    const c = ctl.current;
    c.held = true;
    const res = await passkeySignIn();
    c.held = false;
    if (res === "ok") signedIn();
    else c.rearm?.();
    return res;
  }, []);
}
