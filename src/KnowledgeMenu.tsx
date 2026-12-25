import { useEffect, useState } from "react";
import type { Knowledge } from "./history";
import { deleteKnowledge, importKnowledge, listKnowledge, reorderKnowledge, saveKnowledge, toMarkdown } from "./knowledge";
import { Icon, IconButton } from "./Message";
import { invoke } from "@tauri-apps/api/core";

const BLANK: Knowledge = { title: "", text: "", guests: false };

export function KnowledgeMenu({ shown, onClose }: { shown: boolean; onClose: () => void }) {
  const [entries, setEntries] = useState<Knowledge[]>([]);
  const [draft, setDraft] = useState(BLANK);
  const [doomed, setDoomed] = useState(0);
  const [status, setStatus] = useState("");

  const refresh = () => listKnowledge().then(setEntries);
  useEffect(() => {
    if (shown) refresh();
    setDoomed(0);
    setStatus("");
  }, [shown]);

  const [dragging, setDragging] = useState(0);

  function move(id: number, to: number) {
    const from = entries.findIndex((e) => e.id === id);
    if (to < 0 || to >= entries.length || from === to) return entries;
    const next = [...entries];
    next.splice(to, 0, ...next.splice(from, 1));
    setEntries(next);
    return next;
  }

  // Pointer events, because the desktop window blocks the browser's own drag and drop
  function drag(x: number, y: number) {
    if (!dragging) return;
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>("li[data-id]");
    if (row) move(dragging, entries.findIndex((e) => e.id === Number(row.dataset.id)));
  }

  function drop() {
    if (!dragging) return;
    setDragging(0);
    reorderKnowledge(entries);
  }

  async function attempt(work: () => Promise<string>) {
    try {
      setStatus(await work());
      await refresh();
    } catch (e) {
      setStatus(`That did not work: ${e}`);
    }
  }

  const save = () =>
    attempt(async () => {
      await saveKnowledge({ ...draft, title: draft.title.trim(), text: draft.text.trim() });
      setDraft(BLANK);
      return "Saved";
    });

  // First click asks, second click deletes
  function remove(id: number) {
    if (doomed !== id) return setDoomed(id);
    attempt(async () => {
      await deleteKnowledge(id);
      if (draft.id === id) setDraft(BLANK);
      return "Deleted";
    });
  }

  return (
    <div className={shown ? "drawer knowledge shown" : "drawer knowledge"}>
      <header>Intelligence <IconButton icon="close" label="Close" onClick={onClose} /></header>
      <input placeholder="Title" value={draft.title}
        onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
      <textarea rows={5} placeholder="Notes about this person or topic" value={draft.text}
        onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
      <span className={draft.text.length > 800 ? "count over" : "count"}>{draft.text.length} / 800</span>
      <label className="check">
        <input type="checkbox" checked={draft.guests} onChange={(e) => setDraft({ ...draft, guests: e.target.checked })} />
        Allow guests
      </label>
      <div className="row">
        <button disabled={!draft.title.trim() || !draft.text.trim()} onClick={save}>
          {draft.id ? "Save changes" : "Add entry"}
        </button>
        {draft.id && <button onClick={() => setDraft(BLANK)}>Cancel</button>}
      </div>
      <ul onPointerMove={(e) => drag(e.clientX, e.clientY)} onPointerUp={drop} onPointerCancel={drop}>
        {entries.map((e, i) => (
          <li key={e.id} data-id={e.id} className={dragging === e.id ? "lifted" : ""}>
            <button
              className="handle" aria-label={`Move ${e.title}. Drag, or use the up and down keys`}
              onPointerDown={(event) => {
                event.currentTarget.releasePointerCapture(event.pointerId);
                setDragging(e.id!);
              }}
              onKeyDown={(event) => {
                const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
                if (step) {
                  event.preventDefault();
                  reorderKnowledge(move(e.id!, i + step));
                }
              }}
            >
              <Icon name="drag" />
            </button>
            <button title="Edit" onClick={() => setDraft(e)}>{e.title}</button>
            {e.text.length > 800 && <span className="over" title="Over 800 characters">!</span>}
            {e.guests && <span className="shared" title="Guests can see this" aria-label="Guests can see this"><Icon name="group" /></span>}
            <button aria-label="Delete entry" onClick={() => remove(e.id!)}>{doomed === e.id ? "Sure?" : "×"}</button>
          </li>
        ))}
      </ul>
      {!entries.length && <p>No entries yet</p>}
      <div className="row">
        <label className="pick">
          Import file
          <input type="file" accept=".txt,.md" onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) attempt(async () => `Added ${await importKnowledge(file.name, await file.text())} entries`);
            e.target.value = "";
          }} />
        </label>
        <button disabled={!entries.length} onClick={() => attempt(async () =>
          `Saved to ${await invoke("export_chat", { name: "intelligence", text: toMarkdown(entries) })}`)}>
          Export
        </button>
      </div>
      {status && <p role="status">{status}</p>}
    </div>
  );
}
