import { useState, type ReactNode } from "react";

const PATHS = {
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  done: "M5 12l5 5L20 7",
  retry: "M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5",
  chat: "M4 5h16v11H9l-5 4z",
  minimize: "M5 18h14",
  close: "M6 6l12 12M18 6 6 18",
  download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6",
  focus: "M2 12c5-9 15-9 20 0-5 9-15 9-20 0M12 9a3 3 0 1 0 .1 0",
  fullscreen: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  windowed: "M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5",
  attach: "M20 11l-8 8a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8",
  help: "M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.200-1.500 2.400M12 17.500v.500",
  group: "M12 7a3 3 0 1 0 .1 0M5 19c0-8 14-8 14 0M5 8.500a2 2 0 1 0 .1 0M2 17c0-4 2-4.500 4-4M19 8.500a2 2 0 1 0 .1 0M22 17c0-4-2-4.500-4-4",
  drag: "M9 6h.1M15 6h.1M9 12h.1M15 12h.1M9 18h.1M15 18h.1",
  pin: "M9 4h6l-1 6 4 4H6l4-4zM12 14v6",
  edit: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
  dots: "M12 5h.1M12 12h.1M12 19h.1",
  power: "M12 3v9M7 6a8 8 0 1 0 10 0",
};

export function IconButton({ icon, label, onClick }: { icon: keyof typeof PATHS; label: string; onClick: () => void }) {
  return (
    <button className="icon" title={label} aria-label={label} onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[icon]} /></svg>
    </button>
  );
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(text);
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  }
  return <IconButton icon={done ? "done" : "copy"} label="Copy" onClick={copy} />;
}

export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

export function Time({ at }: { at?: number }) {
  if (!at) return null;
  return (
    <time className="time">
      {new Date(at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
    </time>
  );
}

// Handles `inline code` and **bold**
const inline = (text: string) =>
  text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).map((part, i) =>
    i % 2 === 0 ? part
    : part[0] === "`" ? <code key={i}>{part.slice(1, -1)}</code>
    : <strong key={i}>{part.slice(2, -2)}</strong>
  );

const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

// Tables and headings; everything else stays as plain paragraphs
function blocks(text: string) {
  const lines = text.split("\n");
  const out: ReactNode[] = [];
  let plain: string[] = [];
  const flush = () => {
    const joined = plain.join("\n").trim();
    if (joined) out.push(<p key={out.length}>{inline(joined)}</p>);
    plain = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const heading = lines[i].match(/^#{1,4}\s+(.*)/);
    if (lines[i].trim().startsWith("|") && /^[\s|:-]*-[\s|:-]*$/.test(lines[i + 1] ?? "")) {
      flush();
      const head = cells(lines[i]);
      const rows: string[][] = [];
      for (i += 2; lines[i]?.trim().startsWith("|"); i++) rows.push(cells(lines[i]));
      i--;
      out.push(
        <div key={out.length} className="table">
          <table>
            <thead><tr>{head.map((c, n) => <th key={n}>{inline(c)}</th>)}</tr></thead>
            <tbody>{rows.map((r, n) => <tr key={n}>{r.map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    } else if (heading) {
      flush();
      out.push(<h3 key={out.length}>{inline(heading[1])}</h3>);
    } else {
      plain.push(lines[i]);
    }
  }
  flush();
  return out;
}

export default function Reply({ text, at, onRetry }: { text: string; at?: number; onRetry?: () => void }) {
  // Every second piece between ``` fences is code, even while still streaming
  const parts = text.split("```");
  return (
    <div className="reply msg">
      {parts.map((part, i) => {
        if (i % 2 === 0) return <div key={i}>{blocks(part)}</div>;
        const newline = part.indexOf("\n");
        const language = part.slice(0, Math.max(0, newline)).trim();
        const code = part.slice(newline + 1).replace(/\n$/, "");
        return (
          <figure key={i}>
            <figcaption>{language || "code"} <Copy text={code} /></figcaption>
            <pre>{code}</pre>
          </figure>
        );
      })}
      <div className="actions">
        <Copy text={text} />
        {onRetry && <IconButton icon="retry" label="Regenerate reply" onClick={onRetry} />}
        <Time at={at} />
      </div>
    </div>
  );
}
