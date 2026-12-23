import { useEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { EffectComposer, Bloom } from "@react-three/postprocessing";
import { invoke } from "@tauri-apps/api/core";
import Core, { type CoreState, type Pulse } from "./Core";
import { chat, modelPath, MODEL, type Message, type Stats, type Odds } from "./ollama";
import { listChats, saveChat, deleteChat, type Chat } from "./history";
import { CodeRain, Panel, Spark, useLoaded } from "./Hud";
import "./App.css";

const SYSTEM: Message = {
  role: "system",
  content: "You are STELLA, a helpful, concise assistant.",
};

export default function App() {
  const [state, setState] = useState<CoreState>("idle");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [open, setOpen] = useState(true);
  const [doomed, setDoomed] = useState(0);
  const [weights, setWeights] = useState<number[][]>([]);
  const [rings, setRings] = useState("loading");
  const [doubt, setDoubt] = useState<Odds | null>(null);
  const [speeds, setSpeeds] = useState<number[]>([]);
  const loaded = useLoaded();
  const limit = loaded?.context_length;
  const pulses = useRef<Pulse[]>([]);
  const chatId = useRef(Date.now());
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const busy = state === "thinking" || state === "speaking";

  useEffect(() => {
    end.current?.scrollIntoView();
  }, [messages]);

  const refresh = () => listChats().then(setChats);
  useEffect(() => {
    refresh();
  }, []);

  useEffect(() => {
    // Retries while Ollama is still starting
    async function load(tries: number) {
      try {
        const layers = await invoke<number[][]>("layer_weights", { path: await modelPath() });
        if (!layers.length) throw new Error("No layer weights found");
        setWeights(layers);
        setRings(`${layers.length} real layers`);
      } catch (e) {
        if (tries > 0) setTimeout(() => load(tries - 1), 1500);
        else setRings(`placeholder (${e})`);
      }
    }
    load(5);
  }, []);

  async function save(list: Message[]) {
    await saveChat(chatId.current, list);
    await refresh();
  }

  function show(id: number, list: Message[]) {
    chatId.current = id;
    setMessages(list);
    setError("");
    setStats(null);
    setState("idle");
  }

  // First click asks, second click deletes
  async function remove(id: number) {
    if (doomed !== id) return setDoomed(id);
    await deleteChat(id);
    if (id === chatId.current) show(Date.now(), []);
    await refresh();
  }

  async function send() {
    const text = draft.trim();
    if (!text || busy) return;
    const history: Message[] = [...messages, { role: "user", content: text }];
    let reply = "";
    setMessages(history);
    setDraft("");
    setError("");
    setState("thinking");
    abort.current = new AbortController();
    await save(history);

    try {
      const result = await chat(
        [SYSTEM, ...history],
        (token, odds) => {
          reply += token;
          for (const o of odds) {
            const p = Math.exp(o.logprob);
            pulses.current.push({ born: performance.now() / 1000, p });
            if (p < 0.5) setDoubt(o);
          }
          setState("speaking");
          setMessages([...history, { role: "assistant", content: reply }]);
        },
        abort.current.signal
      );
      setStats(result);
      if (result) setSpeeds((list) => [...list, result.speed].slice(-20));
      setState("idle");
    } catch (e) {
      if (abort.current.signal.aborted) return setState("idle");
      setError(`Couldn't get a reply. Check that Ollama is open. (${e})`);
      setState("error");
    } finally {
      // Also keeps a partial reply if you press Stop
      if (reply) await save([...history, { role: "assistant", content: reply }]);
    }
  }

  return (
    <main className={open ? "hud" : "hud closed"}>
      <CodeRain />
      <aside>
        <button aria-expanded={open} aria-label="Toggle history" onClick={() => setOpen(!open)}>
          {open ? "«" : "»"}
        </button>
        {open && (
          <>
            <h1>S.T.E.L.L.A.</h1>
            <Panel title="Core status">
              <dl>
                <dt>Status</dt><dd>{state}</dd>
                <dt>Model</dt><dd>{MODEL}</dd>
                <dt>Rings</dt><dd>{rings}</dd>
              </dl>
            </Panel>
            <Panel title="Tokens per second">
              <dd>{stats ? stats.speed.toFixed(1) : "none yet"}</dd>
              <Spark values={speeds} />
            </Panel>
            <Panel title="Context">
              <dd>{stats?.context ?? 0}{limit ? ` of ${limit}` : ""} tokens</dd>
              {limit && <meter min={0} max={limit} value={stats?.context ?? 0} />}
            </Panel>
            <Panel title="Model memory">
              {loaded ? (
                <>
                  <dd>{Math.round((loaded.size_vram / loaded.size) * 100)}% on GPU, {(loaded.size / 1e9).toFixed(1)} GB total</dd>
                  <meter min={0} max={loaded.size} value={loaded.size_vram} />
                </>
              ) : (
                <dd>not loaded</dd>
              )}
            </Panel>
            {doubt && (
              <Panel title="Last unsure choice">
                {doubt.top_logprobs?.map((t) => (
                  <dd key={t.token}>
                    {JSON.stringify(t.token)} {Math.round(Math.exp(t.logprob) * 100)}%
                  </dd>
                ))}
              </Panel>
            )}
            <button disabled={busy} onClick={() => show(Date.now(), [])}>New chat</button>
            <ul>
              {chats.map((c) => (
                <li key={c.id} className={c.id === chatId.current ? "current" : ""}>
                  <button disabled={busy} onClick={() => show(c.id, c.messages)}>{c.title}</button>
                  <button disabled={busy} aria-label="Delete chat" onClick={() => remove(c.id)}>
                    {doomed === c.id ? "Sure?" : "×"}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>

      <section className="centre">
        <div className="stage">
          <Canvas camera={{ position: [0, 0, 6.5], fov: 45 }} dpr={[1, 1.5]}>
            <Core state={state} weights={weights} pulses={pulses} />
            <EffectComposer>
              <Bloom mipmapBlur intensity={1.1} luminanceThreshold={0.2} />
            </EffectComposer>
          </Canvas>
        </div>
        <div className="input">
          <input
            autoFocus
            value={draft}
            placeholder="Message STELLA"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && send()}
          />
          <button onClick={busy ? () => abort.current?.abort() : send}>
            {busy ? "Stop" : "Send"}
          </button>
        </div>
      </section>

      <aside className="log" aria-live="polite">
        <header>STELLA terminal, v0.1.6</header>
        {messages.map((m, i) => (
          <p key={i} className={m.role}>{m.role === "user" ? "> " : ""}{m.content}</p>
        ))}
        {error && <p role="alert">{error}</p>}
        <div ref={end} />
      </aside>
    </main>
  );
}
