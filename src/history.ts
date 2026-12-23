import Dexie, { type Table } from "dexie";
import type { Message } from "./ollama";

export type Chat = { id: number; title: string; updated: number; messages: Message[] };

const db = new Dexie("stella") as Dexie & { chats: Table<Chat, number> };
db.version(1).stores({ chats: "id, updated" });

export const listChats = () => db.chats.orderBy("updated").reverse().toArray();
export const deleteChat = (id: number) => db.chats.delete(id);
export const saveChat = (id: number, messages: Message[]) =>
  db.chats.put({ id, messages, title: messages[0].content.slice(0, 40), updated: Date.now() });
