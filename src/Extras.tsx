import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { IconButton } from "./Message";
import { listModels } from "./ollama";
import { SYSTEM_PROMPT, upgradePrompt } from "./prompt";
import type { Chat } from "./history";

export const HELP = `/new    start a new chat
/chats  open saved chats
/export save this chat to Downloads
/settings open settings
/focus  show only the core (Esc to leave)
/intel  open the intelligence files
/help   show this list`;

export function exportChat(chat: Chat): Promise<string> {
  const text = chat.messages
    .map((m) => `## ${m.role === "user" ? "You" : "STELLA"}\n\n${m.content}`)
    .join("\n\n");
  return invoke<string>("export_chat", { name: chat.title, text });
}

export function Alerts({ problems }: { problems: { id: string; text: string }[] }) {
  const [hidden, setHidden] = useState<string[]>([]);
  // A dismissed alert can return once its problem has cleared
  const stillHidden = hidden.filter((id) => problems.some((p) => p.id === id));
  if (stillHidden.length !== hidden.length) setHidden(stillHidden);

  return (
    <div className="alerts" role="alert">
      {problems.filter((p) => !hidden.includes(p.id)).map((p) => (
        <div key={p.id} className="alert">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 21h20zM12 10v5M12 17.5v.5" /></svg>
          <span>{p.text}</span>
          <IconButton icon="close" label="Dismiss" onClick={() => setHidden([...hidden, p.id])} />
        </div>
      ))}
    </div>
  );
}

type Props = {
  chats: Chat[]; current: number; busy: boolean; doomed: number;
  onOpen: (chat: Chat) => void; onDelete: (id: number) => void;
  onExport: (chat: Chat) => void; onClose: () => void; shown: boolean;
  onRename: (id: number, title: string) => void; onPin: (chat: Chat) => void;
};

export function Drawer({ chats, current, busy, doomed, onOpen, onDelete, onExport, onClose, shown, onRename, onPin }: Props) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ id: number; title: string } | null>(null);

  useEffect(() => {
    if (!shown) setEditing(null);
  }, [shown]);

  function finish() {
    const title = editing?.title.trim();
    if (editing && title) onRename(editing.id, title);
    setEditing(null);
  }
  const wanted = query.toLowerCase();
  const found = chats.filter((c) => c.messages.some((m) => m.content.toLowerCase().includes(wanted)));

  return (
    <div className={shown ? "drawer shown" : "drawer"}>
      <header>Saved chats <IconButton icon="close" label="Close" onClick={onClose} /></header>
      <input placeholder="Search chats" value={query} onChange={(e) => setQuery(e.target.value)} />
      <ul>
        {found.map((c) => (
          <li key={c.id} className={c.id === current ? "current" : ""}>
            <span className={c.pinned ? "pinned" : ""}>
              <IconButton icon="pin" label={c.pinned ? "Unpin" : "Pin to top"} onClick={() => onPin(c)} />
            </span>
            {editing?.id === c.id ? (
              <input
                autoFocus aria-label="Chat name" maxLength={60} value={editing.title}
                onChange={(e) => setEditing({ id: c.id, title: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") finish();
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setEditing(null);
                  }
                }}
                onBlur={finish}
              />
            ) : (
              <button className="title" disabled={busy} title={c.title} onClick={() => onOpen(c)}>{c.title}</button>
            )}
            <IconButton icon="edit" label="Rename" onClick={() => setEditing({ id: c.id, title: c.title })} />
            <IconButton icon="download" label="Export" onClick={() => onExport(c)} />
            <button disabled={busy} aria-label="Delete chat" onClick={() => onDelete(c.id)}>
              {doomed === c.id ? "Sure?" : "×"}
            </button>
          </li>
        ))}
      </ul>
      {!found.length && <p>No chats found</p>}
    </div>
  );
}

export const DEFAULTS = {
  prompt: SYSTEM_PROMPT,
  refresh: 500,
  width: 380,
  model: "mannix/llama3.1-8b-lexi",
  memory: true,
  skin: "layers",
  think: false,
  own: [] as string[], // models that use their built-in prompt
  keep: 2,
};
export type Settings = typeof DEFAULTS;

// Slider positions; -1 keeps the model until STELLA closes
const KEEP = [5, 15, 30, 60, -1];
export const keepAlive = (i: number) => (KEEP[i] < 0 ? -1 : `${KEEP[i] ?? 30}m`);

export function loadSettings(): Settings {
  try {
    const old = localStorage.getItem("prompt"); // from earlier versions
    const saved = JSON.parse(localStorage.getItem("settings") ?? "{}");
    const merged = { ...DEFAULTS, ...(old === null ? {} : { prompt: old }), ...saved };
    // Upgrade the old one-line default, but keep a prompt you wrote yourself
    if (merged.prompt === "You are STELLA, a helpful, concise assistant.") merged.prompt = SYSTEM_PROMPT;
    merged.prompt = upgradePrompt(merged.prompt);
    return merged;
  } catch {
    return DEFAULTS;
  }
}

export function SettingsMenu({ settings, onChange, onClose, shown, onExport, onImport, status, onReplay, builtIn }: {
  onReplay: () => void; builtIn: string;
  settings: Settings; onChange: (s: Settings) => void; onClose: () => void; shown: boolean;
  onExport: () => void; onImport: (file: File) => void; status: string;
}) {
  const [models, setModels] = useState<string[]>([]);
  useEffect(() => {
    if (shown) listModels().then(setModels, () => setModels([]));
  }, [shown]);

  const own = !!builtIn && settings.own.includes(settings.model);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => onChange({ ...settings, [key]: value });

  // Kept outside the <label>, so clicking a label never triggers a reset
  const heading = (title: string, key: keyof Settings) => (
    <div className="heading">
      <label htmlFor={`set-${key}`}>{title}</label>
      <button className="small" aria-label={`Reset ${title} to default`} disabled={settings[key] === DEFAULTS[key]}
        onClick={() => set(key, DEFAULTS[key])}>
        Reset
      </button>
    </div>
  );

  return (
    <div className={shown ? "modal shown" : "modal"} role="dialog" aria-label="Settings"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div>
        <header>Settings <IconButton icon="close" label="Close" onClick={onClose} /></header>
        <div className="setting">
          {heading("Model", "model")}
          <select id="set-model" value={settings.model} onChange={(e) => set("model", e.target.value)}>
            {[...new Set([settings.model, ...models])].map((m) => <option key={m}>{m}</option>)}
          </select>
        </div>
        <div className="setting">
          {heading("Core skin", "skin")}
          <select id="set-skin" value={settings.skin} onChange={(e) => set("skin", e.target.value)}>
            <option value="layers">Layer Weight Core</option>
            <option value="diagram">Layer Weight Diagram</option>
            <option value="jarvis">Jarvis</option>
            <option value="neuron">Neuron</option>
          </select>
        </div>
        <div className="setting">
          {heading("Remember past chats", "memory")}
          <label className="check">
            <input id="set-memory" type="checkbox" checked={settings.memory} onChange={(e) => set("memory", e.target.checked)} />
            Only for messages starting with r&gt;
          </label>
        </div>
        <div className="setting">
          {heading("System prompt", "prompt")}
          <div className="row choice" role="group" aria-label="Which personality to use for this model">
            <button aria-pressed={!own} onClick={() => set("own", settings.own.filter((m) => m !== settings.model))}>STELLA</button>
            <button aria-pressed={own} disabled={!builtIn} onClick={() => set("own", [...settings.own, settings.model])}>Model's own</button>
          </div>
          {!builtIn && <small>This model has no built-in prompt.</small>}
          {own ? (
            <textarea id="set-prompt" rows={8} readOnly value={builtIn} />
          ) : (
            <textarea id="set-prompt" rows={8} value={settings.prompt} onChange={(e) => set("prompt", e.target.value)} />
          )}
        </div>
        <div className="setting">
          {heading("System info refresh", "refresh")}
          <input id="set-refresh" type="range" min={200} max={2000} step={100} value={settings.refresh}
            onChange={(e) => set("refresh", Number(e.target.value))} />
          <span>{(settings.refresh / 1000).toFixed(1)} seconds</span>
        </div>
        <div className="setting">
          {heading("Keep model loaded", "keep")}
          <input id="set-keep" type="range" min={0} max={4} step={1} value={settings.keep}
            onChange={(e) => set("keep", Number(e.target.value))} />
          <span>{KEEP[settings.keep] < 0 ? "While STELLA is open" : `${KEEP[settings.keep]} minutes after the last message`}</span>
        </div>
        <button onClick={onReplay}>Replay boot sequence</button>
        <div className="backup">
          <button onClick={onExport}>Export backup</button>
          <label className="pick">
            Import backup
            <input type="file" accept=".json" onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImport(file);
              e.target.value = "";
            }} />
          </label>
        </div>
        {status && <p role="status">{status}</p>}
        <button onClick={() => onChange(DEFAULTS)}>Return all to defaults</button>
      </div>
    </div>
  );
}

const SHORTCUTS = [
  ["Ctrl+N", "New chat"], ["Ctrl+B", "Show or hide chat"], ["Ctrl+Shift+F", "Focus mode"],
  ["Ctrl+,", "Settings"], ["Esc", "Close menus or leave focus mode"], ["F11", "Full screen"],
  ["/help", "List the chat commands"],
  ["Scroll", "Zoom, in focus mode"], ["W A S D", "Move around, in focus mode"], ["R", "Reset the view, in focus mode"],
];

export function ShortcutsMenu({ shown, onClose }: { shown: boolean; onClose: () => void }) {
  return (
    <div className={shown ? "modal shown" : "modal"} role="dialog" aria-label="Shortcuts"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div>
        <header>Shortcuts <IconButton icon="close" label="Close" onClick={onClose} /></header>
        <table>
          <tbody>{SHORTCUTS.map(([key, what]) => <tr key={key}><th>{key}</th><td>{what}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}
