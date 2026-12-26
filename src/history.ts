import Dexie, { type Table } from "dexie";
import type { Message } from "./ollama";

export type Chat = { id: number; title: string; updated: number; messages: Message[]; renamed?: boolean; pinned?: boolean; order?: number };
export type Memory = { id: string; chat: number; text: string; vector: number[] };

export type Knowledge = { id?: number; title: string; text: string; guests: boolean; vector?: number[]; order?: number };

export const db = new Dexie("stella") as Dexie & { chats: Table<Chat, number>; memories: Table<Memory, string>; knowledge: Table<Knowledge, number> };
db.version(1).stores({ chats: "id, updated" });
db.version(2).stores({ chats: "id, updated", memories: "id, chat" });

db.version(3).stores({ chats: "id, updated", memories: "id, chat", knowledge: "++id" });

// Pinned chats first, then the most recently used
export const listChats = async () => {
  const chats = await db.chats.orderBy("updated").reverse().toArray();
  // Then your own order. Chats you have not placed yet stay at the top, newest first.
  const place = (c: Chat) => c.order ?? -1;
  return chats.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || place(a) - place(b));
};
export const reorderChats = (chats: Chat[]) =>
  db.transaction("rw", db.chats, () => Promise.all(chats.map((c, order) => db.chats.update(c.id, { order }))));
export const renameChat = (id: number, title: string) => db.chats.update(id, { title, renamed: true });
export const pinChat = (id: number, pinned: boolean) => db.chats.update(id, { pinned });
export const deleteChat = async (id: number) => {
  await db.memories.where("chat").equals(id).delete();
  await db.chats.delete(id);
};
// Keeps your chosen name and pin when a chat gets new messages
export const saveChat = (id: number, messages: Message[]) =>
  db.transaction("rw", db.chats, async () => {
    const old = await db.chats.get(id);
    const title = old?.renamed ? old.title : messages[0].content.slice(0, 40);
    await db.chats.put({ ...old, id, messages, title, updated: Date.now() });
  });
