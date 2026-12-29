import { useEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { EffectComposer, Bloom } from "@react-three/postprocessing";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { invoke } from "@tauri-apps/api/core";
import { JarvisCore, NeuronCore } from "./Skins";
import { DiagramCore, type LayerSample } from "./Diagram";
import { BurstDriver } from "./CoreSwap";
import { Explorer } from "./Explorer";
import Core, { type CoreState, type Pulse } from "./Core";
import { chat, modelPath, preload, unload, setModel, modelInfo, type ModelInfo, MODEL, type Message, type Stats, type Odds } from "./ollama";
import { listChats, saveChat, deleteChat, renameChat, pinChat, type Chat } from "./history";
import { CodeRain, Panel, Spark, SystemPanels, useLoaded, type Metrics } from "./Hud";
import { isOwner, speakerLine, withoutTag } from "./prompt";
import { readAttachment, TYPES } from "./attachments";
import { Drawer } from "./SavedChats";
import Reply, { IconButton, Time } from "./Message";
import { lookUp } from "./knowledge";
import { KnowledgeMenu } from "./KnowledgeMenu";
import { makeBackup, restoreBackup } from "./backup";
import { remember, recall } from "./memory";
import { Alerts, exportChat, loadSettings, keepAlive, SettingsMenu, ShortcutsMenu, DEFAULTS, HELP, type Settings } from "./Extras";
import "./App.css";

export default function App() {
  const [state, setState] = useState<CoreState>("idle");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [open, setOpen] = useState(true);
  const [settings, setSettings] = useState(loadSettings);
  const [menu, setMenu] = useState(false);
  const [help, setHelp] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [full, setFull] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const [file, setFile] = useState<Message["file"]>();
  const picker = useRef<HTMLInputElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [recalled, setRecalled] = useState<string[]>([]);
  setModel(settings.model);
  const toggleFull = () => invoke<boolean>("toggle_fullscreen").then(setFull);
  const [doomed, setDoomed] = useState(0);
  const [weights, setWeights] = useState<number[][]>([]);
  const [rings, setRings] = useState("loading");
  const [doubt, setDoubt] = useState<Odds | null>(null);
  const [speeds, setSpeeds] = useState<number[]>([]);
  const [loaded, checkLoaded] = useLoaded();
  const lastLimit = useRef<number>(undefined);
  if (loaded?.context_length) lastLimit.current = loaded.context_length;
  const limit = lastLimit.current; // still known while the model sleeps
  const [waking, setWaking] = useState(false);
  const [showMemories, setShowMemories] = useState(false);
  const [reading, setReading] = useState<Metrics | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [library, setLibrary] = useState(false);
  const [focus, setFocus] = useState(false);
  const [notice, setNotice] = useState("");
  const [off, setOff] = useState(false); // the shutdown sequence is playing
  const dying = useRef(false);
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
    let cancelled = false;
    setRings("loading");
    invoke("set_model", { name: settings.model });
    // Retries while Ollama is still starting
    async function load(tries: number) {
      try {
        const layers = await invoke<number[][]>("layer_weights", { path: await modelPath() });
        if (!layers.length) throw new Error("No layer weights found");
        if (cancelled) return;
        setWeights(layers);
        setRings(`${layers.length} real layers`);
      } catch (e) {
        if (cancelled) return;
        if (tries > 0) setTimeout(() => load(tries - 1), 1500);
        else {
          setWeights([]);
          setRings(`placeholder (${e})`);
        }
      }
    }
    load(5);
    return () => {
      cancelled = true;
    };
  }, [settings.model]);

  const [boot, setBoot] = useState("Loading model into memory");
  // Changing models: hold the "swapping cores" look until the new one is loaded
  const [swapping, setSwapping] = useState(false);
  const burst = useRef(0); // how far the core is blown apart
  const swap = useRef({ model: settings.model, since: 0 });
  useEffect(() => {
    if (swap.current.model === settings.model) return;
    swap.current = { model: settings.model, since: Date.now() };
    setSwapping(true);
  }, [settings.model]);
  // Long enough to see, even when the model loads at once
  const swapped = () => setTimeout(() => setSwapping(false), Math.max(0, 1800 - (Date.now() - swap.current.since)));

  useEffect(() => {
    if (rings === "loading") return; // wait until Ollama has answered
    preload(keepAlive(settings.keep)).then(
      async () => {
        await checkLoaded();
        setBoot("");
        swapped();
      },
      (e) => {
        swapped();
        if (intro) setBoot(`Model did not load: ${e}`);
        else setNotice(`Model did not load: ${e}`);
      }
    );
  }, [rings]);

  useEffect(() => {
    const leave = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFocus(false);
      if (e.key === "F11") {
        e.preventDefault();
        toggleFull();
      }
    };
    addEventListener("keydown", leave);
    return () => removeEventListener("keydown", leave);
  }, []);

  const [, used, total, temp] = reading?.gpu?.values ?? [];
  const problems = [
    temp != null && temp >= 85 && { id: "heat", text: `GPU is running hot: ${temp} °C` },
    used != null && total != null && used / total >= 0.97 && { id: "vram", text: "Dedicated GPU memory is nearly full" },
    reading && reading.ram_used / reading.ram_total >= 0.92 && { id: "ram", text: "System RAM is nearly full" },
    limit && stats && stats.context / limit >= 0.8 && {
      id: "context", text: `Context is ${Math.round((stats.context / limit) * 100)}% full. Older messages may be dropped soon; /new starts fresh.`,
    },
  ].filter((p): p is { id: string; text: string } => !!p);

  async function download(chat?: Chat) {
    if (!chat) return setNotice("Nothing to export yet");
    try {
      setNotice(`Saved to ${await exportChat(chat)}`);
    } catch (e) {
      setNotice(`Export failed: ${e}`);
    }
  }

  async function attach(name: string, load: () => Promise<ArrayBuffer>) {
    setNotice(`Reading ${name}`);
    try {
      const result = await readAttachment(name, await load());
      setFile(result.file);
      setNotice(result.note);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    }
  }

  // The desktop window handles drops itself and hands us file paths
  const [hovering, setHovering] = useState(false);
  useEffect(() => {
    const listening = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "enter") setHovering(payload.paths.length > 0);
      if (payload.type === "leave") setHovering(false);
      if (payload.type !== "drop") return;
      setHovering(false);
      const path = payload.paths[0];
      if (!path) return;
      setFocus(false);
      setOpen(true);
      attach(path.split(/[\\/]/).pop()!, () => invoke<ArrayBuffer>("read_attachment", { path }));
    });
    return () => {
      listening.then((stop) => stop());
    };
  }, []);

  function command(name: string) {
    setDraft("");
    if (name === "/new") show(Date.now(), []);
    else if (name === "/chats") setDrawer(true);
    else if (name === "/intel" || name === "/knowledge") setLibrary(true);
    else if (name === "/settings") setMenu(true);
    else if (name === "/focus") setFocus(true);
    else if (name === "/export") download(chats.find((c) => c.id === chatId.current));
    else setNotice(HELP);
  }

  function change(next: Settings) {
    setSettings(next);
    localStorage.setItem("settings", JSON.stringify(next));
  }

  const resize = (width: number) =>
    change({ ...settings, width: Math.round(Math.max(300, Math.min(width, innerWidth * 0.45))) });

  // Indexes chats saved before memory existed
  useEffect(() => {
    if (boot || !settings.memory) return;
    listChats().then(async (all) => {
      for (const c of all) await remember(c.id, c.messages);
    }).catch((e) => setNotice(`Memory unavailable: ${e}`));
  }, [boot, settings.memory]);


  async function toggleSleep() {
    setNotice("");
    try {
      if (asleep) {
        setWaking(true);
        await preload(keepAlive(settings.keep));
      } else {
        await unload();
      }
      setState("idle");
    } catch (e) {
      setNotice(`Could not ${asleep ? "wake" : "sleep"} the model: ${e}`);
    }
    await checkLoaded();
    setWaking(false);
  }

  // A new slider position applies to the loaded model straight away
  useEffect(() => {
    if (!boot && loaded && !busy) preload(keepAlive(settings.keep)).catch(() => {});
  }, [settings.keep]);

  const [intro, setIntro] = useState(true);
  const rush = useRef(false);
  const asleep = !boot && !intro && !busy && !waking && !swapping && loaded === null;
  const shown: CoreState = off ? "idle" : waking || swapping ? "thinking" : asleep ? "sleeping" : state;
  const label = swapping ? "swapping cores" : waking ? "waking" : asleep ? "asleep" : state;

  // The wake-up lasts about 6.5 seconds once the boot screen goes
  useEffect(() => {
    if (boot) return;
    const timer = setTimeout(() => setIntro(false), 6500);
    return () => clearTimeout(timer);
  }, [boot]);

  // Speeds everything up to finish in half a second, with no jumps
  function fastForward() {
    if (rush.current) return;
    rush.current = true;
    for (const animation of document.getAnimations()) {
      const name = (animation as CSSAnimation).animationName;
      const end = Number(animation.effect?.getComputedTiming().endTime);
      if (name?.startsWith("from-")) {
        animation.updatePlaybackRate(Math.max(1, (end - Number(animation.currentTime)) / 500));
      }
    }
    setTimeout(() => setIntro(false), 600);
  }

  const [backupStatus, setBackupStatus] = useState("");

  async function exportBackup() {
    try {
      const path = await invoke<string>("save_backup", { text: await makeBackup(settings) });
      setBackupStatus(`Saved to ${path}`);
    } catch (e) {
      setBackupStatus(`Export failed: ${e}`);
    }
  }

  async function importBackup(file: File) {
    try {
      const result = await restoreBackup(await file.text());
      change({ ...DEFAULTS, ...settings, ...result.settings });
      await refresh();
      setBackupStatus(`Imported ${result.added} chats, your intelligence files and settings`);
    } catch (e) {
      setBackupStatus(`Import failed: ${e}`);
    }
  }

  const memoryBox = useRef<HTMLDivElement>(null);

  // A click anywhere else closes the notes pop-out
  useEffect(() => {
    if (!showMemories) return;
    const outside = (e: PointerEvent) => !memoryBox.current?.contains(e.target as Node) && setShowMemories(false);
    addEventListener("pointerdown", outside);
    return () => removeEventListener("pointerdown", outside);
  }, [showMemories]);

  // Keyboard shortcuts. Re-attached on every render so they see current state.
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (off) return;
      if (e.key === "Escape") {
        setMenu(false);
        setHelp(false);
        setDrawer(false);
        setLibrary(false);
        setShowMemories(false);
        return;
      }
      if (!e.ctrlKey || e.altKey || e.repeat || intro) return;
      const key = e.key.toLowerCase();
      if (key === "n" && !e.shiftKey) {
        if (!busy) {
          show(Date.now(), []);
          setOpen(true);
        }
      } else if (key === "b" && !e.shiftKey) {
        setFocus(false);
        setOpen(focus || !open);
      } else if (key === "f" && e.shiftKey) setFocus(!focus);
      else if (key === ",") setMenu(!menu);
      else return;
      e.preventDefault();
    }
    addEventListener("keydown", shortcut);
    return () => removeEventListener("keydown", shortcut);
  });

  const [samples, setSamples] = useState<LayerSample[]>([]);
  const [sampleError, setSampleError] = useState("");
  const [run, setRun] = useState(0); // changing it restarts the skin's wake-up

  useEffect(() => {
    if (settings.skin !== "diagram" || rings === "loading") return;
    setSamples([]);
    setSampleError("");
    modelPath()
      .then((path) => invoke<LayerSample[]>("layer_samples", { path }))
      .then(setSamples, (e) => setSampleError(String(e)));
  }, [settings.skin, settings.model, rings]);


  // Panels away, lights out ring by ring, then quit. A replay boots again instead.
  function shutDown(replay: boolean) {
    if (off) return;
    abort.current?.abort();
    setOff(true);
    setLeaving(false);
    setMenu(false);
    setHelp(false);
    setDrawer(false);
    setLibrary(false);
    setShowMemories(false);
    setFocus(true);
    setTimeout(() => (dying.current = true), 700);
    setTimeout(() => {
      if (!replay) return void invoke("quit");
      revive();
    }, 6200);
  }

  // After a replayed shutdown: no boot screen, just a fade and the panels sliding back
  function revive() {
    dying.current = false;
    setOff(false);
    setFocus(false);
    setRun((n) => n + 1); // a fresh core, already lit
    const fade = (selector: string, frames: Keyframe[], delay = 0) =>
      document.querySelector(selector)?.animate(frames, { duration: 1400, delay, easing: "ease", fill: "backwards" });
    fade(".hud > .space", [{ opacity: 0 }, { opacity: 1 }]);
    fade(".hud > .veil", [{ opacity: 1 }, { opacity: 0 }]);
    fade(".hud > .visor", [{ opacity: 0 }, {}], 300);
    fade(".hud > .rain", [{ opacity: 0 }, {}], 300);
    for (const panel of document.querySelectorAll(".hud > aside")) {
      const from = panel.classList.contains("left") ? "-60px" : "60px";
      panel.animate([{ translate: `${from} 0`, opacity: 0 }, { translate: "0 0", opacity: 1 }], {
        duration: 700, delay: 500, easing: "cubic-bezier(0.2, 1.35, 0.4, 1)", fill: "backwards",
      });
    }
  }

  // Plays the boot screen and wake-up again. The model and chats are not touched.
  function replayBoot() {
    setMenu(false);
    setFocus(false);
    rush.current = false;
    setIntro(true);
    setBoot("Replaying the boot sequence");
    setRun((n) => n + 1);
    setTimeout(() => setBoot(""), 1500);
  }

  // "wake up" and "go to sleep" work the button, and the app writes the reply
  async function obey(wake: boolean, text: string) {
    const id = chatId.current;
    setDraft("");
    const sleeping = loaded === null;
    let reply = wake ? "I'm already awake." : "I'm already asleep.";
    try {
      if (wake && sleeping) {
        setWaking(true);
        await preload(keepAlive(settings.keep));
        reply = "Awake and ready.";
      } else if (!wake && !sleeping) {
        await unload();
        reply = "Going to sleep. Send a message or press Wake when you need me.";
      }
    } catch (e) {
      reply = `I couldn't ${wake ? "wake up" : "go to sleep"}: ${e}`;
    }
    await checkLoaded();
    setWaking(false);
    setState("idle");
    const list: Message[] = [...messages,
      { role: "user", content: text, time: Date.now() },
      { role: "assistant", content: reply, time: Date.now() }];
    if (id === chatId.current) setMessages(list);
    await save(list, id);
  }

  const [info, setInfo] = useState<ModelInfo>({ thinking: false, system: "" });
  useEffect(() => {
    let cancelled = false;
    setInfo({ thinking: false, system: "" });
    modelInfo().then((i) => !cancelled && setInfo(i), () => {});
    return () => {
      cancelled = true;
    };
  }, [settings.model, rings]);
  const own = !!info.system && settings.own.includes(settings.model);

  // Pass the id the work started in, so switching chats cannot redirect it
  async function save(list: Message[], id = chatId.current) {
    await saveChat(id, list);
    await refresh();
  }

  const [fresh, setFresh] = useState(0); // replays the new-chat animation

  function show(id: number, list: Message[]) {
    if (!list.length) setFresh((n) => n + 1);
    chatId.current = id;
    setMessages(list);
    setError("");
    setNotice("");
    setStats(null);
    setRecalled([]);
    setState("idle");
  }

  // First click asks, second click deletes
  async function remove(id: number) {
    if (doomed !== id) return setDoomed(id);
    await deleteChat(id);
    if (id === chatId.current) show(Date.now(), []);
    await refresh();
  }

  useEffect(() => {
    if (!drawer) setDoomed(0);
  }, [drawer]);

  // Drops the last reply and asks again
  function regenerate() {
    const last = messages.map((m) => m.role).lastIndexOf("user");
    if (last >= 0) send(messages.slice(0, last + 1));
  }

  async function send(redo?: Message[]) {
    const text = draft.trim();
    if (busy || (!redo && !text && !file)) return;
    const body = text.replace(/^r>\s*/i, "");
    if (!redo && body.startsWith("/")) return command(body.toLowerCase());
    if (!redo && !body && !file) return;
    const order = !redo && !file && body.match(/^(?:stella[,\s]+)?(wake up|go to sleep)(?:[,\s]+stella)?[.!]*$/i);
    if (order) return obey(order[1].toLowerCase() === "wake up", text);
    setNotice("");
    const history: Message[] = redo ?? [...messages, { role: "user", content: body ? text : `${isOwner(text) ? "r> " : ""}Look at ${file?.name}`, time: Date.now(), file }];
    const id = chatId.current;
    let reply = "";
    let answered = 0;
    setMessages(history);
    if (!redo) {
      setDraft("");
      setFile(undefined);
    }
    setError("");
    setState("thinking");
    abort.current = new AbortController();
    await save(history, id);

    try {
      const question = history[history.length - 1].content;
      // Guests never get excerpts from past chats
      // "Model's own" is left untouched: no STELLA prompt, notes or memories
      const notes = !own && settings.memory && isOwner(question)
        ? await recall(question, chatId.current).catch(() => [])
        : [];
      const owner = isOwner(question);
      // Guests only ever receive entries marked "Allow guests"
      const earlier = history.slice(-3, -1).map((m) => withoutTag(m.content)).join("\n");
      const facts = own ? [] : await lookUp(withoutTag(question), owner, earlier).catch(() => []);
      setRecalled([...facts.map((f) => `Intel: ${f.title}`), ...notes]);
      const known = facts.length
        ? `\n\nNotes about RadioActive R and people he knows${owner ? " (RadioActive R is the person typing)" : " (about him, not the person typing)"}. Use only if relevant:\n${facts.map((f) => `- ${f.title}: ${f.text.slice(0, 800)}`).join("\n")}`
        : "";
      const system = notes.length
        ? `${settings.prompt}\n\nThings RadioActive R said in earlier chats. Use them only if relevant:\n${notes.join("\n---\n")}`
        : settings.prompt;
      if (abort.current.signal.aborted) return setState("idle");
      const result = await chat(
        [...(own ? [] : [{ role: "system" as const, content: `${system}${known}\n\n${speakerLine(owner)}` }]), ...history.map((m) =>
          // The r> tag is for the app; the model is told the speaker above
          m.role === "user" ? { ...m, content: withoutTag(m.content) } : m
        ).map((m) =>
          m.file ? { ...m, content: `${m.content}\n\nAttached file ${m.file.name}:\n${m.file.text}` } : m
        )],
        (token, odds) => {
          reply += token;
          if (!answered) checkLoaded(); // so the status does not flash "asleep" afterwards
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
        abort.current.signal,
        keepAlive(settings.keep),
        info.thinking ? settings.think : undefined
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
      if (reply) {
        const full: Message[] = [...history, { role: "assistant", content: reply, time: answered }];
        await save(full, id);
        if (settings.memory) remember(id, full).catch((e) => setNotice(`Memory unavailable: ${e}`));
      }
      await checkLoaded();
    }
  }

  return (
    <main
      className={`hud${off ? " dying" : ""} ${boot ? "booting" : "awake"}${focus ? " focus" : open ? "" : " closed"}${dragging ? " dragging" : ""}`}
      style={{ "--chat": `${settings.width}px` } as React.CSSProperties}
    >
      {hovering && <div className="drop-here">Drop to attach</div>}
      {off && (
        <>
          <div className="skipper" />
          <p className="farewell" role="status">Shutting down</p>
          <div className="collapse" aria-hidden="true" />
        </>
      )}
      <CodeRain />
      <div className="veil" aria-hidden="true" />
      <SettingsMenu onReplayOff={() => shutDown(true)} builtIn={info.system} onReplay={replayBoot} onExport={exportBackup} onImport={importBackup} status={backupStatus} shown={menu} settings={settings} onChange={change} onClose={() => setMenu(false)} />
      <div className="space">
        <Canvas camera={{ position: [0, 0, 6.5], fov: 45 }} dpr={1}>
          <BurstDriver active={swapping && !off} burst={burst} />
          <Explorer active={focus && !menu && !help && !off}>
          {settings.skin === "diagram" ? (
            <DiagramCore key={run} burst={burst} dying={dying} data={samples} state={shown} pulses={pulses} stage={stage} awake={!boot} rush={rush} settled={!intro} />
          ) : settings.skin === "jarvis" ? (
            <JarvisCore key={run} burst={burst} dying={dying} state={shown} pulses={pulses} stage={stage} awake={!boot} rush={rush} settled={!intro} />
          ) : settings.skin === "neuron" ? (
            <NeuronCore key={run} burst={burst} dying={dying} state={shown} pulses={pulses} stage={stage} awake={!boot} rush={rush} settled={!intro} />
          ) : (
            <Core key={run} burst={burst} dying={dying} state={shown} weights={weights} pulses={pulses} stage={stage} awake={!boot} rush={rush} settled={!intro} />
          )}
          </Explorer>
          <EffectComposer>
            <Bloom mipmapBlur intensity={1.1} luminanceThreshold={0.2} />
          </EffectComposer>
        </Canvas>
      </div>
      <Alerts problems={problems} />
      {focus && !off && (
        <div className="leave"><IconButton icon="close" label="Leave focus mode" onClick={() => setFocus(false)} /></div>
      )}
        <Drawer shown={drawer} chats={chats} current={chatId.current} busy={busy} doomed={doomed}
          onOpen={(c) => { show(c.id, c.messages); setOpen(true); setDrawer(false); }}
          onDelete={remove} onExport={download} onClose={() => setDrawer(false)}
          onRename={(id, title) => renameChat(id, title).then(refresh)}
          onPin={(c) => pinChat(c.id, !c.pinned).then(refresh)}
          onReorder={refresh} />
      {/* Also stops clicks landing on panels that are not visible yet */}
      {!boot && intro && <div className="skipper" onClick={fastForward} />}
      {(drawer || library) && <div className="backdrop" onPointerDown={() => { setDrawer(false); setLibrary(false); }} />}
      <ShortcutsMenu shown={help} onClose={() => setHelp(false)} />
      <KnowledgeMenu shown={library} onClose={() => setLibrary(false)} />
      <div className={boot ? "boot" : "boot gone"} role="status">
          <h2>STELLA boot sequence</h2>
          <div className="loader" aria-hidden="true" />
          <p>Reading layer weights: {rings}</p>
          <p>{rings === "loading" ? "Waiting for Ollama" : boot}</p>
          <button onClick={() => setBoot("")}>Skip</button>
        </div>
      <div className="visor" aria-hidden="true" />

      <aside className="left">
        <h1>S.T.E.L.L.A.</h1>
        <button className="chats new" disabled={busy} onClick={() => { show(Date.now(), []); setOpen(true); }}>New chat</button>
        <button className="chats saved" onClick={() => setDrawer(true)}>Saved chats</button>
        <button className="chats library" onClick={() => setLibrary(true)}>Intelligence</button>
        <SystemPanels onReading={setReading} refresh={settings.refresh} />
      </aside>

      <section className="centre">
        <div className="stage" ref={stage} />
      </section>

      <aside className="right">
        <div className="crown">
          <div className="restore">
            {leaving ? (
              <button className="small" autoFocus onBlur={() => setLeaving(false)} onClick={() => shutDown(false)}>Exit?</button>
            ) : (
              <IconButton icon="power" label="Shut down STELLA" onClick={() => setLeaving(true)} />
            )}
            <IconButton icon={full ? "windowed" : "fullscreen"} label="Full screen (F11)" onClick={toggleFull} />
            <IconButton icon="settings" label="Settings" onClick={() => setMenu(true)} />
            <IconButton icon="help" label="Shortcuts" onClick={() => setHelp(true)} />
            <IconButton icon="focus" label="Focus mode" onClick={() => setFocus(true)} />
            {!open && <IconButton icon="chat" label="Show chat" onClick={() => setOpen(true)} />}
          </div>
          <div className={`emblem ${swapping ? "swapping" : shown}`}><span>{label}</span></div>
          <button className={asleep ? "nap wake" : "nap"} disabled={busy || waking || swapping || !!boot || loaded === undefined} onClick={toggleSleep}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={asleep
                ? "M12 8a4 4 0 1 0 .1 0M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"
                : "M20 14.5A8.5 8.5 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.5z"} />
            </svg>
            {asleep ? "Wake" : "Sleep"}
          </button>
        </div>
        <Panel title="Neural core">
          <dl>
            <dt>Model</dt><dd>{MODEL}</dd>
            <dt>Personality</dt><dd>{own ? "Model's own" : "STELLA"}</dd>
            <dt>Rings</dt><dd>{rings}</dd>
            {settings.skin === "diagram" && sampleError && <><dt>Diagram</dt><dd>{sampleError}</dd></>}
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
              : loaded === null ? "Sleeping, wakes on next message" : "waiting for Ollama"}
          </dd>
        </Panel>
        {recalled.length > 0 && (
          <div className="memories" ref={memoryBox}>
            <button className="small" aria-expanded={showMemories} onClick={() => setShowMemories(!showMemories)}>
              {recalled.length} {recalled.length === 1 ? "note" : "notes"} used
            </button>
            {showMemories && (
              <Panel title="Used in this reply">
                {recalled.map((r, i) => <dd key={i}>{r.slice(0, 120)}</dd>)}
              </Panel>
            )}
          </div>
        )}
        {doubt && (
          <Panel title="Last unsure choice">
            <div className="choices">
            {doubt.top_logprobs?.map((t) => (
              <dd key={t.token}>{JSON.stringify(t.token)} {Math.round(Math.exp(t.logprob) * 100)}%</dd>
            ))}
            </div>
          </Panel>
        )}
      </aside>

      {/* Collapsed rather than removed, so a half-typed message survives */}
      <aside className="chat">
        {fresh > 0 && <div key={fresh} className="sweep" aria-hidden="true" />}
        <div
          className="grip" role="separator" tabIndex={0} aria-label="Resize chat" aria-orientation="vertical"
          onDoubleClick={() => resize(DEFAULTS.width)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") resize(settings.width + 20);
            if (e.key === "ArrowRight") resize(settings.width - 20);
          }}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDragging(true); }}
          onPointerMove={(e) => dragging && resize(innerWidth - e.clientX - 34)}
          onLostPointerCapture={() => setDragging(false)}
        />
        <header>
          STELLA Terminal - v0.1.40
          <span className="tools-right">
            {info.thinking && (
              <button className="switch" role="switch" aria-checked={settings.think} disabled={busy}
                onClick={() => change({ ...settings, think: !settings.think })}>
                Think <i aria-hidden="true" />
              </button>
            )}
            <IconButton icon="minimize" label="Minimize chat" onClick={() => setOpen(false)} />
          </span>
        </header>
        <div className="log" aria-live="polite">
          {messages.map((m, i) =>
            m.role === "user" ? (
              <div key={i} className="msg">
                <p className="user">{isOwner(m.content) ? "" : "> "}{m.content}</p>
                {m.file && <p className="file">Attached: {m.file.name}</p>}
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
          {notice && <p className="notice">{notice}</p>}
          {error && <p role="alert">{error}</p>}
          <div ref={end} />
        </div>
        {file && (
          <div className="attached">
            {file.name}
            <IconButton icon="close" label="Remove file" onClick={() => setFile(undefined)} />
          </div>
        )}
        <div className="input">
          <input ref={picker} type="file" hidden
            accept={TYPES.map((t) => `.${t}`).join(",")}
            onChange={(e) => {
              const picked = e.target.files?.[0];
              if (picked) attach(picked.name, () => picked.arrayBuffer());
              e.target.value = "";
            }} />
          <IconButton icon="attach" label="Attach a file, or drop one on the window" onClick={() => picker.current?.click()} />
          <input
            autoFocus
            value={draft}
            placeholder="Message STELLA, or /help"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && send()}
          />
          <button onClick={() => (busy ? abort.current?.abort() : send())}>{busy ? "Stop" : "Send"}</button>
        </div>
      </aside>
    </main>
  );
}
