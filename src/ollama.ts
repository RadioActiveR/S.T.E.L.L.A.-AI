export const MODEL = "mannix/llama3.1-8b-lexi";

export type Message = { role: "system" | "user" | "assistant"; content: string };
export type Stats = { speed: number; context: number };

// Streams a reply, calling onToken for each piece of text
export async function chat(
  messages: Message[],
  onToken: (text: string) => void,
  signal: AbortSignal
): Promise<Stats | null> {
  const response = await fetch("http://localhost:11434/api/chat", {
    method: "POST",
    body: JSON.stringify({ model: MODEL, messages, stream: true }),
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
      if (data.message?.content) onToken(data.message.content);
      if (data.done) {
        stats = {
          speed: data.eval_count / (data.eval_duration / 1e9),
          context: (data.prompt_eval_count ?? 0) + data.eval_count,
        };
      }
    }
  }
}
