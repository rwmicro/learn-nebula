"use client";

// The settings' « Ton fournisseur d'IA » section: the reader plugs in their
// own model, a server on their computer (Ollama, LM Studio…) or a cloud API
// with their key. Saved in this browser only (lib/client/ai/provider.ts);
// once saved it answers first, Gemini Nano and the downloaded model behind it.

import { useRef, useState } from "react";
import {
  PRESETS,
  listModels,
  preset as presetOf,
  urlAllowed,
  type ProviderConfig,
} from "@/lib/ai-providers";
import {
  providerConfig,
  providerRemembered,
  saveProvider,
} from "@/lib/client/ai/provider";
import type { Tr } from "@/components/chat/chat-helpers";

type Test =
  | { state: "idle" }
  | { state: "testing" }
  | { state: "ok"; models: string[] }
  | { state: "error"; why: string };

export function ChatProvider({ tr, phone }: { tr: Tr; phone: boolean }) {
  const [saved, setSaved] = useState<ProviderConfig | null>(() => providerConfig());
  const [editing, setEditing] = useState(false);
  const [presetId, setPresetId] = useState(saved?.preset ?? (phone ? "openai" : "ollama"));
  const [baseUrl, setBaseUrl] = useState(saved?.baseUrl ?? presetOf(presetId)?.baseUrl ?? "");
  const [key, setKey] = useState(saved?.key ?? "");
  const [model, setModel] = useState(saved?.model ?? "");
  const [remember, setRemember] = useState(() => providerRemembered());
  const [test, setTest] = useState<Test>({ state: "idle" });

  const p = presetOf(presetId) ?? PRESETS[0];
  const origin = typeof location !== "undefined" ? location.origin : "";
  const urlOk = urlAllowed(baseUrl);
  const canSave = urlOk && !!model.trim() && (!p.needsKey || !!key.trim());

  /** The provider on screen, to drop a test's answer that comes after the
   *  reader picked another one. */
  const testing = useRef(0);

  /** Each provider has its own key: one typed for another is never kept in
   *  the field, or « Tester » would send it to the wrong company. */
  function pick(id: string) {
    const np = presetOf(id);
    const mine = saved?.preset === id ? saved : null;
    testing.current++;
    setPresetId(id);
    setBaseUrl(mine?.baseUrl ?? np?.baseUrl ?? "");
    setKey(mine?.key ?? "");
    setModel(mine?.model ?? "");
    setTest({ state: "idle" });
  }

  function cancel() {
    pick(saved?.preset ?? (phone ? "openai" : "ollama"));
    setRemember(providerRemembered());
    setEditing(false);
  }

  async function runTest() {
    const mine = ++testing.current;
    setTest({ state: "testing" });
    const out = await listModels({ preset: p.id, baseUrl, key });
    if (mine !== testing.current) return;
    if (out.error) setTest({ state: "error", why: out.error });
    else {
      setTest({ state: "ok", models: out.models });
      if (!model && out.models.length) setModel(out.models[0]);
    }
  }

  function save() {
    if (!canSave) return;
    const c: ProviderConfig = { preset: p.id, baseUrl: baseUrl.trim(), model: model.trim(), ...(p.needsKey ? { key: key.trim() } : {}) };
    saveProvider(c, remember);
    setSaved(c);
    setEditing(false);
  }

  function forget() {
    saveProvider(null);
    setSaved(null);
    setKey("");
    setModel("");
    setTest({ state: "idle" });
    setEditing(false);
  }

  const savedPreset = saved ? presetOf(saved.preset) : undefined;

  return (
    <>
      <div className="gc-grp">{tr("chat.provTitle")}</div>
      {!editing && (
        <div className="gc-box">
          {saved ? (
            <div className="gc-li">
              <span className="gc-li-tx">
                {saved.model} · {savedPreset?.name ?? saved.preset}
                <span>{tr("chat.provFirst")}</span>
              </span>
              <button type="button" className="gc-btn sec gc-btn-fit" onClick={() => setEditing(true)}>
                {tr("chat.provEdit")}
              </button>
            </div>
          ) : (
            <div className="gc-li">
              <span className="gc-li-tx">
                {tr("chat.provIntro")}
                <span>{tr("chat.provIntroSub")}</span>
              </span>
              <button type="button" className="gc-btn sec gc-btn-fit" onClick={() => setEditing(true)}>
                {tr("chat.provAdd")}
              </button>
            </div>
          )}
        </div>
      )}
      {editing && (
        <div className="gc-box gc-prov">
          <label className="gc-field">
            <span>{tr("chat.provPreset")}</span>
            <select value={presetId} onChange={(e) => pick(e.target.value)}>
              {PRESETS.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.id === "custom" ? tr("chat.provCustom") : x.name}
                </option>
              ))}
            </select>
          </label>
          {p.local && (
            <label className="gc-field">
              <span>{tr("chat.provUrl")}</span>
              <input
                type="url"
                inputMode="url"
                spellCheck={false}
                autoComplete="off"
                value={baseUrl}
                aria-invalid={!urlOk || undefined}
                onChange={(e) => {
                  setBaseUrl(e.target.value);
                  setTest({ state: "idle" });
                }}
              />
              {!urlOk && <em className="gc-field-err">{tr("chat.provUrlBlocked")}</em>}
            </label>
          )}
          {p.needsKey && (
            <label className="gc-field">
              <span>
                {tr("chat.provKey")}
                {p.help && (
                  <a href={p.help} target="_blank" rel="noopener noreferrer">
                    {tr("chat.provKeyGet")}
                  </a>
                )}
              </span>
              <input
                type="password"
                spellCheck={false}
                autoComplete="off"
                value={key}
                onChange={(e) => {
                  setKey(e.target.value);
                  setTest({ state: "idle" });
                }}
              />
            </label>
          )}
          <div className="gc-field gc-field-row">
            <button
              type="button"
              className="gc-btn sec"
              disabled={!urlOk || (p.needsKey && !key.trim()) || test.state === "testing"}
              onClick={() => void runTest()}
            >
              {tr(test.state === "testing" ? "chat.provTesting" : "chat.provTest")}
            </button>
          </div>
          {test.state === "ok" && (
            <p className="gc-field-ok" role="status">
              {tr("chat.provTestOk", { n: test.models.length })}
            </p>
          )}
          {test.state === "error" && (
            <p className="gc-field-err" role="alert">
              {test.why === "unreachable"
                ? tr(p.local ? "chat.provUnreachableLocal" : "chat.provUnreachable", { name: p.name })
                : tr("chat.provError", { name: p.name, why: test.why })}
            </p>
          )}
          <label className="gc-field">
            <span>{tr("chat.provModel")}</span>
            <input
              list="gc-prov-models"
              spellCheck={false}
              autoComplete="off"
              placeholder={tr("chat.provModelPh")}
              value={model}
              onChange={(e) => setModel(e.target.value)}
            />
            <datalist id="gc-prov-models">
              {test.state === "ok" && test.models.map((m) => <option key={m} value={m} />)}
            </datalist>
          </label>
          {p.needsKey && (
            <label className="gc-check">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              <span>{tr("chat.provRemember")}</span>
            </label>
          )}
          <p className="gc-fine gc-fine-left">
            {p.local ? tr("chat.provPrivacyLocal") : tr("chat.provPrivacyCloud", { name: p.name })}
          </p>
          {p.local && (
            <div className="gc-prov-help">
              <p>{tr(phone ? "chat.provHelpPhone" : "chat.provHelpLocal")}</p>
              {p.id === "ollama" && (
                <>
                  <p>{tr("chat.provHelpOllama")}</p>
                  <code>{`OLLAMA_ORIGINS=${origin} ollama serve`}</code>
                </>
              )}
              {p.id === "lmstudio" && <p>{tr("chat.provHelpLmstudio")}</p>}
            </div>
          )}
          <div className="gc-btns gc-prov-actions">
            {saved && (
              <button type="button" className="gc-btn lnk gc-danger" onClick={forget}>
                {tr("chat.provForget")}
              </button>
            )}
            <button type="button" className="gc-btn sec" onClick={cancel}>
              {tr("chat.cancel")}
            </button>
            <button type="button" className="gc-btn pri" disabled={!canSave} onClick={save}>
              {tr("chat.provSave")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
