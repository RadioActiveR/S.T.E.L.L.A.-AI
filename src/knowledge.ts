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

// Everyday words, and names found in most entries, say nothing about the topic
const COMMON = new Set("about also because been could does from have into just know like made make more much some tell than that their them then there they this very what when where which will with would your radioactive stella r'cee cornelius any many who whom the and for are was has had his her him she you".split(" "));
const keywords = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [])
    .map((w) => w.replace(/'s$/, ""))
    .filter((w) => w.length > 2 && !COMMON.has(w))
    .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w)); // friends and friend match

// Entries named in the question come first, then ones with a similar meaning
export async function lookUp(question: string, owner: boolean): Promise<Knowledge[]> {
  const entries = (await listKnowledge()).filter((e) => owner || e.guests);
  if (!entries.length) return [];
  const words = new Set(keywords(question));
  const hits = (text: string) => keywords(text).some((w) => words.has(w));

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
    .map((e) => ({ e, score: hits(e.title) ? 3 : hits(e.text) ? 2 : query && e.vector ? similarity(query, e.vector) : 0 }))
    .filter((m) => m.score > 0.6)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((m) => m.e);
}
