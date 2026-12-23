import { useState } from "react";
import { Canvas } from "@react-three/fiber";
import { EffectComposer, Bloom } from "@react-three/postprocessing";
import Core, { CoreState } from "./Core";
import "./App.css";

const STATES: CoreState[] = ["idle", "thinking", "speaking", "error"];

export default function App() {
  const [state, setState] = useState<CoreState>("idle");

  return (
    <main className="hud">
      <Canvas camera={{ position: [0, 0, 6.5], fov: 45 }} dpr={[1, 1.5]}>
        <Core state={state} />
        <EffectComposer>
          <Bloom mipmapBlur intensity={1.1} luminanceThreshold={0.2} />
        </EffectComposer>
      </Canvas>

      <h1>S.T.E.L.L.A.</h1>

      <nav aria-label="Test core states">
        {STATES.map((s) => (
          <button key={s} aria-pressed={s === state} onClick={() => setState(s)}>
            {s}
          </button>
        ))}
      </nav>
    </main>
  );
}
