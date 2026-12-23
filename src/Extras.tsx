import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { IconButton } from "./Message";
import type { Chat } from "./history";

export const HELP = `/new    start a new chat
/chats  open saved chats
/export save this chat to Downloads
/focus  show only the core (Esc to leave)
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
  onExport: (chat: Chat) => void; onClose: () => void;
};

export function Drawer({ chats, current, busy, doomed, onOpen, onDelete, onExport, onClose }: Props) {
  const [query, setQuery] = useState("");
  const wanted = query.toLowerCase();
  const found = chats.filter((c) => c.messages.some((m) => m.content.toLowerCase().includes(wanted)));

  return (
    <div className="drawer">
      <header>Saved chats <IconButton icon="close" label="Close" onClick={onClose} /></header>
      <input autoFocus placeholder="Search chats" value={query} onChange={(e) => setQuery(e.target.value)} />
      <ul>
        {found.map((c) => (
          <li key={c.id} className={c.id === current ? "current" : ""}>
            <button disabled={busy} onClick={() => onOpen(c)}>{c.title}</button>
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
