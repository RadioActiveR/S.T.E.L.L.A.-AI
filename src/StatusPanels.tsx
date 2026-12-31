import { useEffect, useRef, useState } from "react";
import { Panel, Spark } from "./Hud";
import { MODEL, type Loaded, type Odds, type Stats } from "./ollama";

type Props = {
  own: boolean; rings: string; diagramError: string; stats: Stats | null; speeds: number[];
  limit?: number; loaded: Loaded | null | undefined; recalled: string[]; doubt: Odds | null;
};

export function StatusPanels({ own, rings, diagramError, stats, speeds, limit, loaded, recalled, doubt }: Props) {
  const [showMemories, setShowMemories] = useState(false);
  const memoryBox = useRef<HTMLDivElement>(null);

  // A click anywhere else, or Escape, closes the notes pop-out
  useEffect(() => {
    if (!showMemories) return;
    const outside = (e: PointerEvent) => !memoryBox.current?.contains(e.target as Node) && setShowMemories(false);
    const escape = (e: KeyboardEvent) => e.key === "Escape" && setShowMemories(false);
    addEventListener("pointerdown", outside);
    addEventListener("keydown", escape);
    return () => {
      removeEventListener("pointerdown", outside);
      removeEventListener("keydown", escape);
    };
  }, [showMemories]);

  return (
    <>
        <Panel title="Neural core">
          <dl>
            <dt>Model</dt><dd>{MODEL}</dd>
            <dt>Personality</dt><dd>{own ? "Model's own" : "STELLA"}</dd>
            <dt>Rings</dt><dd>{rings}</dd>
            {diagramError && <><dt>Diagram</dt><dd>{diagramError}</dd></>}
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
    </>
  );
}
