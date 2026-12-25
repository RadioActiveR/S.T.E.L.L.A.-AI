import { db, type Chat, type Memory, type Knowledge } from "./history";

export async function makeBackup(settings: object): Promise<string> {
  const [chats, memories, knowledge] = await Promise.all([db.chats.toArray(), db.memories.toArray(), db.knowledge.toArray()]);
  return JSON.stringify({ app: "stella", format: 1, chats, memories, knowledge, settings });
}

// Adds what is missing. Chats already here are never overwritten.
export async function restoreBackup(text: string): Promise<{ added: number; settings: object }> {
  const data = JSON.parse(text);
  const chats: Chat[] = data.chats;
  const memories: Memory[] = data.memories;
  const knowledge: Knowledge[] = data.knowledge ?? []; // older backups have none
  const valid =
    data.app === "stella" && Array.isArray(chats) && Array.isArray(memories) &&
    chats.every((c) => typeof c.id === "number" && Array.isArray(c.messages));
  if (!valid) throw new Error("This is not a STELLA backup file");

  let added = 0;
  await db.transaction("rw", db.chats, db.memories, async () => {
    const have = new Set(await db.chats.toCollection().primaryKeys());
    const fresh = chats.filter((c) => !have.has(c.id));
    added = fresh.length;
    await db.chats.bulkAdd(fresh);
    const ids = new Set(fresh.map((c) => c.id));
    await db.memories.bulkPut(memories.filter((m) => ids.has(m.chat)));
  });
  await db.transaction("rw", db.knowledge, async () => {
    const same = (e: Knowledge) => JSON.stringify([e.title, e.text]);
    const have = new Set((await db.knowledge.toArray()).map(same));
    await db.knowledge.bulkAdd(knowledge.filter((e) => !have.has(same(e))).map(({ id: _, ...e }) => e));
  });
  return { added, settings: data.settings ?? {} };
}
