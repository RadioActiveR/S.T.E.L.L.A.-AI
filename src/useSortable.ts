import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointer } from "react";

// Drag to reorder: the held row follows the pointer and the others slide out of its way.
// Rows need data-id, and the list needs position: relative.
export function useSortable(move: (id: number, to: number) => void, drop: () => void) {
  const list = useRef<HTMLUListElement>(null);
  const [dragging, setDragging] = useState(0);
  const tops = useRef(new Map<number, number>());
  const grab = useRef(0);
  const pointer = useRef(0);
  const latest = useRef({ move, drop });
  latest.current = { move, drop };

  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>(":scope > li[data-id]") ?? [])];
  const inList = (clientY: number) => clientY - list.current!.getBoundingClientRect().top + list.current!.scrollTop;

  function follow(row: HTMLElement) {
    row.style.translate = `0 ${inList(pointer.current) - grab.current - row.offsetTop}px`;
  }

  useLayoutEffect(() => {
    for (const row of rows()) {
      const id = Number(row.dataset.id);
      const before = tops.current.get(id);
      const now = row.offsetTop;
      if (id === dragging) follow(row);
      else if (before !== undefined && before !== now && row.offsetParent)
        row.animate([{ translate: `0 ${before - now}px` }, { translate: "0 0" }], { duration: 200, easing: "ease" });
      tops.current.set(id, now);
    }
  });

  useEffect(() => {
    if (!dragging) return;
    const held = () => rows().find((r) => Number(r.dataset.id) === dragging);
    function onMove(e: PointerEvent) {
      pointer.current = e.clientY;
      const row = held();
      if (!row) return;
      follow(row);
      const middle = inList(e.clientY) - grab.current + row.offsetHeight / 2;
      const all = rows();
      const to = all.filter((r) => r !== row && r.offsetTop + r.offsetHeight / 2 < middle).length;
      if (to !== all.indexOf(row)) latest.current.move(dragging, to);
    }
    function onUp() {
      const row = held();
      if (row) {
        const from = row.style.translate;
        row.style.translate = "";
        row.animate([{ translate: from }, { translate: "0 0" }], { duration: 150, easing: "ease" });
      }
      setDragging(0);
      latest.current.drop();
    }
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", onUp);
    addEventListener("pointercancel", onUp);
    return () => {
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", onUp);
      removeEventListener("pointercancel", onUp);
    };
  }, [dragging]);

  function start(id: number, e: ReactPointer<HTMLElement>) {
    const row = e.currentTarget.closest("li")!;
    e.preventDefault();
    pointer.current = e.clientY;
    grab.current = inList(e.clientY) - row.offsetTop;
    setDragging(id);
  }

  return { list, dragging, start };
}
