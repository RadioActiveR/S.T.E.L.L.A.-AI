import { useState } from "react";

function Copy({ text }: { text: string }) {
  const [label, setLabel] = useState("Copy");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setLabel("Copied");
    } catch {
      setLabel("Copy failed");
    }
    setTimeout(() => setLabel("Copy"), 1500);
  }
  return <button className="small" onClick={copy}>{label}</button>;
}

// Handles `inline code` and **bold**
const inline = (text: string) =>
  text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).map((part, i) =>
    i % 2 === 0 ? part
    : part[0] === "`" ? <code key={i}>{part.slice(1, -1)}</code>
    : <strong key={i}>{part.slice(2, -2)}</strong>
  );

export default function Reply({ text }: { text: string }) {
  // Every second piece between ``` fences is code, even while still streaming
  const parts = text.split("```");
  return (
    <div className="reply">
      {parts.map((part, i) => {
        if (i % 2 === 0) return part.trim() && <p key={i}>{inline(part.trim())}</p>;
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
      <Copy text={text} />
    </div>
  );
}
