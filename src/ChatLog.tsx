import { useEffect, useRef } from "react";
import Reply, { IconButton, Time } from "./Message";
import { isOwner } from "./prompt";
import type { Message } from "./ollama";

type Props = { messages: Message[]; busy: boolean; notice: string; error: string; onRegenerate: () => void };

export function ChatLog({ messages, busy, notice, error, onRegenerate }: Props) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView();
  }, [messages]);

  return (
        <div className="log" aria-live="polite">
          {messages.map((m, i) =>
            m.role === "user" ? (
              <div key={i} className="msg">
                <p className="user">{isOwner(m.content) ? "" : "> "}{m.content}</p>
                {m.file && <p className="file">Attached: {m.file.name}</p>}
                <Time at={m.time} />
              </div>
            ) : (
              <Reply key={i} text={m.content} at={m.time}
                onRetry={!busy && i === messages.length - 1 ? onRegenerate : undefined} />
            )
          )}
          {!busy && messages[messages.length - 1]?.role === "user" && (
            <IconButton icon="retry" label="Try again" onClick={onRegenerate} />
          )}
          {notice && <p className="notice">{notice}</p>}
          {error && <p role="alert">{error}</p>}
          <div ref={end} />
        </div>
  );
}
