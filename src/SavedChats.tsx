import { useEffect, useState } from "react";
import { reorderChats, type Chat } from "./history";
import { Icon, IconButton } from "./Message";
import { useSortable } from "./useSortable";

type Props = {
  chats: Chat[]; current: number; busy: boolean; doomed: number; shown: boolean;
  onOpen: (chat: Chat) => void; onDelete: (id: number) => void; onExport: (chat: Chat) => void;
  onClose: () => void; onRename: (id: number, title: string) => void; onPin: (chat: Chat) => void;
  onReorder: () => void;
};

export function Drawer({ chats, current, busy, doomed, shown, onOpen, onDelete, onExport, onClose, onRename, onPin, onReorder }: Props) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ id: number; title: string } | null>(null);
  const [menu, setMenu] = useState<{ id: number; top: number } | null>(null);
  const [order, setOrder] = useState<Chat[]>(chats);
  useEffect(() => setOrder(chats), [chats]);

  const wanted = query.toLowerCase();
  const found = order.filter((c) => c.messages.some((m) => m.content.toLowerCase().includes(wanted)));
  const chosen = order.find((c) => c.id === menu?.id);

  // Pinned and unpinned chats are sorted separately
  function move(id: number, to: number) {
    setOrder((list) => {
      const from = list.findIndex((c) => c.id === id);
      if (from < 0 || to < 0 || to >= list.length || !list[from].pinned !== !list[to].pinned) return list;
      const next = [...list];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
  }
  const persist = (list: Chat[]) => reorderChats(list).then(onReorder);
  const sort = useSortable(move, () => persist(order));

  useEffect(() => {
    if (!shown) {
      setEditing(null);
      setMenu(null);
    }
  }, [shown]);

  useEffect(() => {
    if (!menu) return;
    const outside = (e: PointerEvent) => !(e.target as Element).closest(".popup, .dots") && setMenu(null);
    addEventListener("pointerdown", outside);
    return () => removeEventListener("pointerdown", outside);
  }, [menu]);

  function toggle(id: number, button: HTMLElement) {
    if (menu?.id === id) return setMenu(null);
    const panel = button.closest(".drawer")!.getBoundingClientRect();
    const spot = button.getBoundingClientRect();
    // Opens upward when there is no room below
    const below = spot.bottom - panel.top;
    setMenu({ id, top: below + 130 > panel.height ? spot.top - panel.top - 126 : below });
  }

  function choose(action: () => void) {
    setMenu(null);
    action();
  }

  function finish() {
    const title = editing?.title.trim();
    if (editing && title) onRename(editing.id, title);
    setEditing(null);
  }

  return (
    <div className={shown ? "drawer shown" : "drawer"}>
      <header>Saved chats <IconButton icon="close" label="Close" onClick={onClose} /></header>
      <input placeholder="Search chats" value={query} onChange={(e) => setQuery(e.target.value)} />
      <ul ref={sort.list} onScroll={() => setMenu(null)}>
        {found.map((c) => (
          <li key={c.id} data-id={c.id} className={`${c.id === current ? "current" : ""}${sort.dragging === c.id ? " lifted" : ""}`}>
            {!query && (
              <button className="handle" aria-label={`Move ${c.title}. Drag, or use the up and down keys`}
                onPointerDown={(e) => sort.start(c.id, e)}
                onKeyDown={(e) => {
                  const step = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
                  if (!step) return;
                  e.preventDefault();
                  const next = [...order];
                  const from = next.indexOf(c);
                  if (!next[from + step] || !next[from + step].pinned !== !c.pinned) return;
                  next.splice(from + step, 0, ...next.splice(from, 1));
                  setOrder(next);
                  persist(next);
                }}>
                <Icon name="drag" />
              </button>
            )}
            {editing?.id === c.id ? (
              <input autoFocus aria-label="Chat name" maxLength={60} value={editing.title}
                onChange={(e) => setEditing({ id: c.id, title: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") finish();
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setEditing(null);
                  }
                }}
                onBlur={finish} />
            ) : (
              <button className="title" disabled={busy} title={c.title} onClick={() => onOpen(c)}>{c.title}</button>
            )}
            {c.pinned && <span className="pinned" title="Pinned" aria-label="Pinned"><Icon name="pin" /></span>}
            <button className="icon dots" aria-label={`Options for ${c.title}`} aria-expanded={menu?.id === c.id}
              onClick={(e) => toggle(c.id, e.currentTarget)}>
              <Icon name="dots" />
            </button>
            <button disabled={busy} aria-label="Delete chat" onClick={() => onDelete(c.id)}>
              {doomed === c.id ? "Sure?" : "×"}
            </button>
          </li>
        ))}
      </ul>
      {!found.length && <p>No chats found</p>}
      {menu && chosen && (
        <div className="popup" style={{ top: menu.top }}>
          <button onClick={() => choose(() => onPin(chosen))}><Icon name="pin" />{chosen.pinned ? "Unpin" : "Pin to top"}</button>
          <button onClick={() => choose(() => setEditing({ id: chosen.id, title: chosen.title }))}><Icon name="edit" />Rename</button>
          <button onClick={() => choose(() => onExport(chosen))}><Icon name="download" />Export</button>
        </div>
      )}
    </div>
  );
}
