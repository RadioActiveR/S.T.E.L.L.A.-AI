import Dexie, { type Table } from "dexie";
import type { Message } from "./ollama";

export type Chat = { id: number; title: string; updated: number; messages: Message[] };
export type Memory = { id: string; chat: number; text: string; vector: number[] };

export const db = new Dexie("stella") as Dexie & { chats: Table<Chat, number>; memories: Table<Memory, string> };
db.version(1).stores({ chats: "id, updated" });
db.version(2).stores({ chats: "id, updated", memories: "id, chat" });

export const listChats = () => db.chats.orderBy("updated").reverse().toArray();
export const deleteChat = async (id: number) => {
  await db.memories.where("chat").equals(id).delete();
  await db.chats.delete(id);
};
export const saveChat = (id: number, messages: Message[]) =>
  db.chats.put({ id, messages, title: messages[0].content.slice(0, 40), updated: Date.now() });
