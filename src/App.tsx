import { useEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { EffectComposer, Bloom } from "@react-three/postprocessing";
import { invoke } from "@tauri-apps/api/core";
import Core, { type CoreState, type Pulse } from "./Core";
import { chat, modelPath, preload, MODEL, type Message, type Stats, type Odds } from "./ollama";
import { listChats, saveChat, deleteChat, type Chat } from "./history";
import { CodeRain, Panel, Spark, SystemPanels, useLoaded } from "./Hud";
import Reply, { IconButton, Time } from "./Message";
import "./App.css";

const DEFAULT_PROMPT = "You are STELLA, a helpful, concise assistant.";

export default function App() {
  const [state, setState] = useState<CoreState>("idle");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [open, setOpen] = useState(true);
  const [prompt, setPrompt] = useState(() => localStorage.getItem("prompt") ?? DEFAULT_PROMPT);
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

  const [boot, setBoot] = useState("Loading model into memory");
  useEffect(() => {
    if (rings === "loading") return; // wait until Ollama has answered
    preload().then(
      () => setBoot(""),
      (e) => setBoot(`Model did not load: ${e}`)
    );
  }, [rings]);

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

  // Drops the last reply and asks again
  function regenerate() {
    const last = messages.map((m) => m.role).lastIndexOf("user");
    if (last >= 0) send(messages.slice(0, last + 1));
  }

  async function send(redo?: Message[]) {
    const text = draft.trim();
    if (busy || (!redo && !text)) return;
    const history: Message[] = redo ?? [...messages, { role: "user", content: text, time: Date.now() }];
    let reply = "";
    let answered = 0;
    setMessages(history);
    if (!redo) setDraft("");
    setError("");
    setState("thinking");
    abort.current = new AbortController();
    await save(history);

    try {
      const result = await chat(
        [{ role: "system", content: prompt }, ...history],
        (token, odds) => {
          reply += token;
          answered ||= Date.now();
          for (const o of odds) {
            const p = Math.exp(o.logprob);
            pulses.current.push({
              born: performance.now() / 1000,
              p,
              alts: o.top_logprobs?.map((t) => Math.exp(t.logprob)) ?? [],
            });
            if (p < 0.5) setDoubt(o);
          }
          setState("speaking");
          setMessages([...history, { role: "assistant", content: reply, time: answered }]);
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
      if (reply) await save([...history, { role: "assistant", content: reply, time: answered }]);
    }
  }

  return (
    <main className={open ? "hud" : "hud closed"}>
      <CodeRain />
      {boot && (
        <div className="boot" role="status">
          <h2>STELLA boot sequence</h2>
          <p>Reading layer weights: {rings}</p>
          <p>{rings === "loading" ? "Waiting for Ollama" : boot}</p>
          <button onClick={() => setBoot("")}>Skip</button>
        </div>
      )}
      <div className="visor" aria-hidden="true" />

      <aside className="left">
        <h1>S.T.E.L.L.A.</h1>
        <SystemPanels />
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
      </section>

      <aside className="right">
        <div className="restore">
          {!open && <IconButton icon="chat" label="Show chat" onClick={() => setOpen(true)} />}
        </div>
        <div className={`emblem ${state}`}><span>{state}</span></div>
        <Panel title="Neural core">
          <dl>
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
          <dd>
            {loaded
              ? `${Math.round((loaded.size_vram / loaded.size) * 100)}% on GPU of ${(loaded.size / 1e9).toFixed(1)} GB`
              : "not loaded"}
          </dd>
        </Panel>
        {doubt && (
          <Panel title="Last unsure choice">
            {doubt.top_logprobs?.map((t) => (
              <dd key={t.token}>{JSON.stringify(t.token)} {Math.round(Math.exp(t.logprob) * 100)}%</dd>
            ))}
          </Panel>
        )}
      </aside>

      {/* Hidden rather than removed, so a half-typed message survives */}
      <aside className="chat" hidden={!open}>
        <header>
          STELLA terminal, v0.1.10
          <IconButton icon="minimize" label="Minimize chat" onClick={() => setOpen(false)} />
        </header>
        <div className="tools">
          <button disabled={busy} onClick={() => show(Date.now(), [])}>New chat</button>
          <details>
            <summary>Saved chats ({chats.length})</summary>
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
          </details>
          <details>
            <summary>System prompt</summary>
            <textarea
              rows={6}
              value={prompt}
              onChange={(e) => {
                setPrompt(e.target.value);
                localStorage.setItem("prompt", e.target.value);
              }}
            />
          </details>
        </div>
        <div className="log" aria-live="polite">
          {messages.map((m, i) =>
            m.role === "user" ? (
              <div key={i} className="msg">
                <p className="user">{"> "}{m.content}</p>
                <Time at={m.time} />
              </div>
            ) : (
              <Reply key={i} text={m.content} at={m.time}
                onRetry={!busy && i === messages.length - 1 ? regenerate : undefined} />
            )
          )}
          {!busy && messages[messages.length - 1]?.role === "user" && (
            <IconButton icon="retry" label="Try again" onClick={regenerate} />
          )}
          {error && <p role="alert">{error}</p>}
          <div ref={end} />
        </div>
        <div className="input">
          <input
            autoFocus
            value={draft}
            placeholder="Message STELLA"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && send()}
          />
          <button onClick={() => (busy ? abort.current?.abort() : send())}>{busy ? "Stop" : "Send"}</button>
        </div>
      </aside>
    </main>
  );
}
