import { db } from "./history";
import type { Message } from "./ollama";

export const EMBEDDER = "nomic-embed-text";

export async function embed(text: string): Promise<number[]> {
  const response = await fetch("http://localhost:11434/api/embed", {
    method: "POST",
    // num_gpu 0 keeps it on the CPU, so dedicated memory stays free for the chat model
    body: JSON.stringify({ model: EMBEDDER, input: text, options: { num_gpu: 0 } }),
  });
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()).embeddings[0];
}

// Stores each question and answer pair once
export async function remember(chat: number, messages: Message[]) {
  for (let i = 0; i + 1 < messages.length; i++) {
    if (messages[i].role !== "user" || messages[i + 1].role !== "assistant") continue;
    const text = `User: ${messages[i].content}\nSTELLA: ${messages[i + 1].content}`.slice(0, 1200);
    const id = `${chat}:${i}`;
    if ((await db.memories.get(id))?.text === text) continue;
    const vector = await embed(`search_document: ${text}`);
    // The chat may have been deleted while we were working
    if (await db.chats.get(chat)) await db.memories.put({ id, chat, text, vector });
  }
}

export const similarity = (a: number[], b: number[]) => dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));

const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0);

// The closest matches from other chats, if any are close enough
export async function recall(question: string, current: number): Promise<string[]> {
  const memories = (await db.memories.toArray()).filter((m) => m.chat !== current && /^User: r>/i.test(m.text));
  if (!memories.length) return [];
  const query = await embed(`search_query: ${question}`);
  return memories
    .map((m) => ({ text: m.text, score: similarity(query, m.vector) }))
    .filter((m) => m.score > 0.6)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((m) => m.text.split("\nSTELLA:")[0].replace(/^User: r>\s*/i, ""));
}
