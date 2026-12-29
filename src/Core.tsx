import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { part, scatter } from "./CoreSwap";

export type CoreState = "idle" | "thinking" | "speaking" | "error" | "sleeping";

const LAYERS = 32;

// Wake-up timeline in seconds
export const RINGS_AT = 2.8;
export const SLIDE_AT = 4.5;
export const SLIDE_FOR = 1.2;
export const END = SLIDE_AT + SLIDE_FOR;

export const ramp = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));

// Brightness of the centre as it ignites: darkness, ember, flicker, slow swell, flare
export function ignite(t: number) {
  if (t < 0.4) return 0;
  if (t < 0.9) return 0.14 * ramp(t, 0.4, 0.9);
  if (t < 1.4) return Math.random() > 0.8 ? 0.05 : 0.14 + Math.random() * 0.04;
  if (t < 2.5) return 0.16 + 0.84 * ramp(t, 1.4, 2.5) ** 2;
  return 1 + 0.8 * Math.sin(Math.PI * ramp(t, 2.5, 2.9));
}

export type Pulse = { born: number; p: number; alts: number[] };

const MOOD = {
  sleeping: { color: "#a88a74", spin: 0.008, glow: 0.24, squeeze: 0.95, pulse: 0 },
  idle:     { color: "#ff8a1f", spin: 0.08, glow: 0.8, squeeze: 1.0,  pulse: 0 },
  thinking: { color: "#ffb02e", spin: 0.6,  glow: 1.1, squeeze: 0.86, pulse: 0.2 },
  speaking: { color: "#ffc247", spin: 0.22, glow: 1.0, squeeze: 1.03, pulse: 0 },
  error:    { color: "#ff2a1a", spin: 0.02, glow: 0.9, squeeze: 1.0,  pulse: 0 },
};

// Ticks show real weight values when loaded. The broken arcs are decoration.
function makeRing(radius: number, values?: number[]) {
  const points: number[] = [];
  const at = (a: number, r: number, z: number) =>
    points.push(Math.cos(a) * r, Math.sin(a) * r, z);

  let angle = 0;
  while (angle < Math.PI * 2) {
    const length = 0.08 + Math.random() * 0.5;
    const z = (Math.random() - 0.5) * 0.12;
    const steps = Math.ceil(length * 20);
    for (let i = 0; i < steps; i++) {
      at(angle + (length * i) / steps, radius, z);
      at(angle + (length * (i + 1)) / steps, radius, z);
    }
    for (let t = 0; t < length; t += 0.04) {
      if (!values && Math.random() > 0.65) {
        at(angle + t, radius, z);
        at(angle + t, radius + Math.random() * 0.14, z);
      }
    }
    angle += length + Math.random() * 0.3;
  }

  values?.forEach((v, j) => {
    const a = (j / values.length) * Math.PI * 2;
    at(a, radius, 0);
    at(a, radius + 0.008 + v * 0.13, 0);
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  return geometry;
}

type Props = { state: CoreState; weights: number[][]; pulses: { current: Pulse[] }; stage: { current: HTMLDivElement | null }; awake: boolean; rush: { current: boolean }; settled?: boolean; dying?: { current: boolean }; burst?: { current: number } };
const UNSURE = new THREE.Color("#6dff8b");

export default function Core({ state, weights, pulses, stage, awake, rush, settled, dying, burst }: Props) {
  const rings = useMemo(
    () => {
      // Scale across all layers so they can be compared
      const all = weights.flat().sort((a, b) => a - b);
      const low = all[Math.floor(all.length * 0.02)];
      const range = all[Math.floor(all.length * 0.98)] - low || 1;
      const count = weights.length || LAYERS;
      return Array.from({ length: count }, (_, i) =>
        makeRing(
          0.55 + (i * 1.92) / Math.max(1, count - 1),
          weights[i]?.map((v) => Math.min(1, Math.max(0, (v - low) / range)))
        )
      );
    },
    [weights]
  );
  // Keeps the whole core inside its space at any window size
  const viewport = useThree((s) => s.viewport);
  const size = useThree((s) => s.size);
  const intro = useRef({ time: settled ? END : 0, last: 0, rate: 1, still: matchMedia("(prefers-reduced-motion: reduce)").matches });
  const heartColor = useRef(new THREE.Color(MOOD.idle.color));
  const night = useRef(new THREE.Color("#7f93b0"));
  const roused = useRef(0);
  const before = useRef(state);
  const group = useRef<THREE.Group>(null);
  const lines = useRef<(THREE.LineSegments | null)[]>([]);
  const heart = useRef<THREE.Mesh>(null);
  const live = useRef({ ...MOOD.idle, color: new THREE.Color(MOOD.idle.color) });
  const target = useRef(new THREE.Color());

  // Jagged branches for unsure words: one per alternative, longer if more likely
  const splinter = useRef<THREE.LineSegments>(null);
  const shards = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(3 * 6 * 2 * 3), 3));
    return g;
  }, []);

  function fork(now: number) {
    const pulse = [...pulses.current].reverse().find((p) => p.p < 0.5);
    const line = splinter.current;
    if (!line) return;
    line.visible = !!pulse;
    if (!pulse) return;
    const age = now - pulse.born;
    const position = shards.getAttribute("position") as THREE.BufferAttribute;
    let n = 0;
    for (let branch = 0; branch < 3; branch++) {
      const reach = Math.min(1, age * 3) * 2.5 * Math.sqrt(pulse.alts[branch] ?? 0);
      const base = pulse.born * 7 + (branch * Math.PI * 2) / 3;
      for (let step = 0; step < 6; step++) {
        for (const k of [step, step + 1]) {
          const r = 0.3 + (reach * k) / 6;
          const a = base + (k % 2 ? 0.09 : -0.09);
          position.setXYZ(n++, Math.cos(a) * r, Math.sin(a) * r, 0.1);
        }
      }
    }
    position.needsUpdate = true;
    (line.material as THREE.LineBasicMaterial).opacity = Math.max(0, 1 - age);
  }

  useFrame(({ clock }, delta) => {
    const goal = MOOD[state];
    const now = live.current;
    const ease = 1 - Math.exp(-delta * 4); // smooth state changes
    now.color.lerp(target.current.set(goal.color), ease);
    now.spin += (goal.spin - now.spin) * ease;
    now.glow += (goal.glow - now.glow) * ease;
    now.squeeze += (goal.squeeze - now.squeeze) * ease;
    now.pulse += (goal.pulse - now.pulse) * ease;

    const t = clock.elapsedTime;
    const flicker = state === "error" && Math.sin(t * 22) > 0 ? 0.35 : 1;

    const clockNow = performance.now() / 1000;
    pulses.current = pulses.current.filter((p) => clockNow - p.born < 1);

    // The wake-up has its own clock, so a click can fast-forward it
    const run = intro.current;
    if (awake) {
      if (run.still) run.time = dying?.current ? 0 : END;
      if (dying?.current && run.rate > 0) {
        run.rate = -1.2; // shutting down plays the wake-up backwards
        run.time = Math.min(run.time, END);
      }
      if (rush.current && run.rate === 1) run.rate = Math.max(1, (END - run.time) / 0.5);
      if (run.last) run.time = Math.max(0, Math.min(END + 1, run.time + (clockNow - run.last) * run.rate));
      run.last = clockNow;
    }
    if (before.current === "sleeping" && state !== "sleeping") roused.current = clockNow;
    before.current = state;
    fork(clockNow);

    lines.current.forEach((line, i) => {
      if (!line) return;
      // Wake-up: rings light one by one, flickering as they catch
      const age = run.time - RINGS_AT - i * 0.045;
      let lit = age < 0 ? 0 : age > 0.3 ? 1 : Math.random();
      // Waking from sleep relights the rings one by one
      const again = roused.current ? clockNow - roused.current - i * 0.045 : 1;
      if (again < 0.3) lit *= again < 0 ? 0.2 : Math.random();
      const away = part(burst?.current ?? 0, i / LAYERS);
      line.position.set(scatter(i, 1) * away * 1.4, scatter(i, 2) * away * 1.4, scatter(i, 3) * away * 1.5);
      line.rotation.x = scatter(i, 4) * away * 2.2;
      line.rotation.y = scatter(i, 5) * away * 2.2;
      line.scale.setScalar(1 + away * (0.5 + Math.abs(scatter(i, 6))));
      line.rotation.z += delta * now.spin * (i % 2 ? 1 : -0.6) * (1 + (i % 5) * 0.2);
      // A wave travelling from the centre outward, layer by layer
      const wave = Math.pow(Math.max(0, Math.sin(t * 6 - i * 0.35)), 6) * now.pulse;
      const material = line.material as THREE.LineBasicMaterial;
      // One pulse per token travels outward. Unsure tokens turn green.
      let hit = 0;
      let doubt = 0;
      for (const p of pulses.current) {
        const near = Math.exp(-(((clockNow - p.born) * 45 - i) ** 2) / 3);
        hit += near * (0.5 + p.p);
        doubt = Math.max(doubt, near * (1 - p.p));
      }
      material.color.copy(now.color).lerp(UNSURE, Math.min(1, doubt * 1.6));
      material.color.multiplyScalar((now.glow + wave * 2.2 + Math.min(hit, 2) * 1.6) * flicker * lit);
    });

    if (group.current) {
      // Follow the empty middle column every frame, so panel animations stay smooth
      const box = stage.current?.getBoundingClientRect();
      if (box) {
        const unit = viewport.width / size.width;
        // Wake-up starts mid-window, then slides into place once the rings are lit
        const slide = ramp(run.time, SLIDE_AT, SLIDE_AT + SLIDE_FOR);
        const k = slide * slide * (3 - 2 * slide);
        const mix = (from: number, to: number) => from + (to - from) * k;
        group.current.position.set(
          mix(0, (box.left + box.width / 2 - size.width / 2) * unit),
          mix(0, (size.height / 2 - box.top - box.height / 2) * unit),
          0
        );
        const fit = (mix(Math.min(size.width, size.height), Math.min(box.width, box.height)) * unit) / 6.5;
        group.current.scale.setScalar((now.squeeze + Math.sin(t * 1.2) * 0.012) * fit);
      }
      group.current.rotation.x = -0.35 + Math.sin(t * 0.3) * 0.08;
      group.current.rotation.y = Math.sin(t * 0.2) * 0.2;
    }
    if (heart.current) {
      heart.current.rotation.x += delta * now.spin * 2;
      heart.current.rotation.y += delta * 0.5;
      const material = heart.current.material as THREE.MeshBasicMaterial;
      const asleep = state === "sleeping";
      // Slow, dim grey-blue standby breathing while asleep
      const breath = asleep ? 0.22 + 0.13 * Math.sin(t * 1.4) : 1;
      heartColor.current.lerp(asleep ? night.current : now.color, ease);
      const glow = ignite(run.time);
      material.color.copy(heartColor.current).multiplyScalar(2.5 * flicker * glow * breath);
      heart.current.scale.setScalar((0.6 + 0.4 * ramp(run.time, 0.4, 2.5)) * (1 - 0.6 * (burst?.current ?? 0)));
    }
  });

  return (
    <group ref={group}>
      {rings.map((geometry, i) => (
        <lineSegments key={i} ref={(el) => { lines.current[i] = el; }} geometry={geometry}>
          <lineBasicMaterial
            transparent
            opacity={0.55}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </lineSegments>
      ))}
      <lineSegments ref={splinter} geometry={shards} frustumCulled={false}>
        <lineBasicMaterial color="#9dffb0" transparent depthWrite={false} toneMapped={false} />
      </lineSegments>
      <mesh ref={heart}>
        <torusKnotGeometry args={[0.22, 0.025, 120, 8, 2, 5]} />
        <meshBasicMaterial toneMapped={false} />
      </mesh>
    </group>
  );
}
