import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { readAttachment } from "./attachments";
import type { Message } from "./ollama";

// The attached file, from the paperclip button or dropped onto the window
export function useAttachment(setNotice: (text: string) => void, onDrop: () => void) {
  const [file, setFile] = useState<Message["file"]>();
  const [hovering, setHovering] = useState(false);
  const dropped = useRef(onDrop);
  dropped.current = onDrop;

  async function attach(name: string, load: () => Promise<ArrayBuffer>) {
    setNotice(`Reading ${name}`);
    try {
      const result = await readAttachment(name, await load());
      setFile(result.file);
      setNotice(result.note);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    }
  }

  // The desktop window handles drops itself and hands us file paths
  useEffect(() => {
    const listening = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "enter") setHovering(payload.paths.length > 0);
      if (payload.type === "leave") setHovering(false);
      if (payload.type !== "drop") return;
      setHovering(false);
      const path = payload.paths[0];
      if (!path) return;
      dropped.current();
      attach(path.split(/[\\/]/).pop()!, () => invoke<ArrayBuffer>("read_attachment", { path }));
    });
    return () => {
      listening.then((stop) => stop());
    };
  }, []);

  return { file, setFile, hovering, attach };
}
