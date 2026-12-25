import { db, type Knowledge } from "./history";
import { embed, similarity } from "./memory";

export const listKnowledge = () => db.knowledge.toArray();
export const deleteKnowledge = (id: number) => db.knowledge.delete(id);
// The vector is left out on save, so an edited entry gets a fresh one
export const saveKnowledge = ({ vector: _, ...entry }: Knowledge) => db.knowledge.put(entry);

// Splits a text or Markdown file into one entry per heading
export async function importKnowledge(name: string, text: string) {
  const parts = text.split(/^(?=#{1,3}\s)/m).map((p) => p.trim()).filter(Boolean);
  const entries = parts.map((part) => {
    const heading = part.match(/^#{1,3}\s+(.*)/);
    return {
      title: heading ? heading[1].trim() : name.replace(/\.\w+$/, ""),
      text: heading ? part.slice(heading[0].length).trim() : part,
      guests: false,
    };
  }).filter((e) => e.text);
  await db.knowledge.bulkAdd(entries);
  return entries.length;
}

export const toMarkdown = (entries: Knowledge[]) => entries.map((e) => `## ${e.title}\n\n${e.text}`).join("\n\n");

// Entries named in the question come first, then ones with a similar meaning
export async function lookUp(question: string, owner: boolean): Promise<Knowledge[]> {
  const entries = (await listKnowledge()).filter((e) => owner || e.guests);
  if (!entries.length) return [];
  const words = new Set(question.toLowerCase().match(/[\p{L}\p{N}']+/gu));
  const named = (e: Knowledge) =>
    (e.title.toLowerCase().match(/[\p{L}\p{N}']{3,}/gu) ?? []).some((w) => words.has(w) || words.has(`${w}'s`));

  let query: number[] | null = null;
  try {
    query = await embed(`search_query: ${question}`);
    for (const e of entries) {
      if (e.vector) continue;
      e.vector = await embed(`search_document: ${e.title}\n${e.text}`);
      await db.knowledge.update(e.id!, { vector: e.vector });
    }
  } catch {
    // Without the embedding model, matching by name still works
  }

  return entries
    .map((e) => ({ e, score: named(e) ? 2 : query && e.vector ? similarity(query, e.vector) : 0 }))
    .filter((m) => m.score > 0.6)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((m) => m.e);
}
