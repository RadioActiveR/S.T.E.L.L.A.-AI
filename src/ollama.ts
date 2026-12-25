export let MODEL = "mannix/llama3.1-8b-lexi";
export const setModel = (name: string) => {
  MODEL = name;
};

export async function listModels(): Promise<string[]> {
  const data = await (await fetch("http://localhost:11434/api/tags")).json();
  return data.models
    .map((m: { name: string }) => m.name.replace(/:latest$/, ""))
    .filter((name: string) => !name.includes("embed"));
}

export type Message = { role: "system" | "user" | "assistant"; content: string; time?: number; file?: { name: string; text: string } };
export type Stats = { speed: number; context: number };

export type Odds = { token: string; logprob: number; top_logprobs?: { token: string; logprob: number }[] };

export async function modelPath(): Promise<string> {
  const response = await fetch("http://localhost:11434/api/show", {
    method: "POST",
    body: JSON.stringify({ model: MODEL }),
  });
  const path = (await response.json()).modelfile?.match(/^FROM (.+)$/m)?.[1];
  if (!path) throw new Error("Model file not found");
  return path.trim();
}

// A request with no prompt just loads the model into memory
export async function preload(keep: string | number) {
  const response = await fetch("http://localhost:11434/api/generate", {
    method: "POST",
    body: JSON.stringify({ model: MODEL, keep_alive: keep }),
  });
  if (!response.ok) throw new Error(await response.text());
  await response.json();
}

// keep_alive 0 unloads the model at once
export const unload = () => preload(0);

export type ModelInfo = { thinking: boolean; system: string };

export async function modelInfo(): Promise<ModelInfo> {
  const response = await fetch("http://localhost:11434/api/show", {
    method: "POST",
    body: JSON.stringify({ model: MODEL }),
  });
  if (!response.ok) throw new Error(await response.text());
  const data = await response.json();
  return { thinking: data.capabilities?.includes("thinking") ?? false, system: data.system ?? "" };
}

// Streams a reply, calling onToken for each piece of text
export async function chat(
  messages: Message[],
  onToken: (text: string, odds: Odds[]) => void,
  signal: AbortSignal,
  keep: string | number,
  think?: boolean // left out for models that cannot think
): Promise<Stats | null> {
  const response = await fetch("http://localhost:11434/api/chat", {
    method: "POST",
    body: JSON.stringify({ model: MODEL, messages, stream: true, logprobs: true, top_logprobs: 3, keep_alive: keep, think, options: { temperature: 0.5 } }),
    signal,
  });
  if (!response.ok || !response.body) throw new Error(await response.text());

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let stats: Stats | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) return stats;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? ""; // keep the unfinished line

    for (const line of lines) {
      if (!line.trim()) continue;
      const data = JSON.parse(line);
      if (data.error) throw new Error(data.error);
      if (data.message?.content) onToken(data.message.content, data.logprobs ?? []);
      if (data.done) {
        stats = {
          speed: data.eval_count / (data.eval_duration / 1e9),
          context: (data.prompt_eval_count ?? 0) + data.eval_count,
        };
      }
    }
  }
}

export type Loaded = { size: number; size_vram: number; context_length?: number };

export async function running(): Promise<Loaded | null> {
  const response = await fetch("http://localhost:11434/api/ps");
  const data = await response.json();
  return data.models?.find((m: { name: string }) => m.name.startsWith(MODEL)) ?? null;
}
