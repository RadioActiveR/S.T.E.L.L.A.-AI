import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { modelPath } from "./ollama";
import type { LayerSample } from "./Diagram";

// Reads the real weights the two weight-based skins draw
export function useModelWeights(model: string, skin: string) {
  const [weights, setWeights] = useState<number[][]>([]);
  const [rings, setRings] = useState("loading");
  const [samples, setSamples] = useState<LayerSample[]>([]);
  const [sampleError, setSampleError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setRings("loading");
    invoke("set_model", { name: model });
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
  }, [model]);

  useEffect(() => {
    if (skin !== "diagram" || rings === "loading") return;
    setSamples([]);
    setSampleError("");
    modelPath()
      .then((path) => invoke<LayerSample[]>("layer_samples", { path }))
      .then(setSamples, (e) => setSampleError(String(e)));
  }, [skin, model, rings]);

  return { weights, rings, samples, sampleError };
}
