import { Canvas } from "@react-three/fiber";
import { EffectComposer, Bloom } from "@react-three/postprocessing";
import Core from "./Core";
import { BurstDriver } from "./CoreSwap";
import { DiagramCore, type LayerSample } from "./Diagram";
import { Explorer } from "./Explorer";
import { JarvisCore, NeuronCore, type SkinProps } from "./Skins";

type Props = SkinProps & {
  skin: string; swapping: boolean; explore: boolean; run: number;
  data: LayerSample[]; weights: number[][]; burst: { current: number };
};

export function CoreView({ skin, swapping, explore, run, data, weights, ...shared }: Props) {
  return (
    <div className="space">
      <Canvas camera={{ position: [0, 0, 6.5], fov: 45 }} dpr={1}>
        <BurstDriver active={swapping} burst={shared.burst} />
        <Explorer active={explore}>
          {skin === "diagram" ? (
            <DiagramCore key={run} data={data} {...shared} />
          ) : skin === "jarvis" ? (
            <JarvisCore key={run} {...shared} />
          ) : skin === "neuron" ? (
            <NeuronCore key={run} {...shared} />
          ) : (
            <Core key={run} weights={weights} {...shared} />
          )}
        </Explorer>
        <EffectComposer>
          <Bloom mipmapBlur intensity={1.1} luminanceThreshold={0.2} />
        </EffectComposer>
      </Canvas>
    </div>
  );
}
