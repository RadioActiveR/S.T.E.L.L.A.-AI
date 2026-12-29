import { useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { part, scatter } from "./CoreSwap";
import { END, RINGS_AT, SLIDE_AT, SLIDE_FOR, ignite, ramp, type CoreState, type Pulse } from "./Core";

export type SkinProps = {
  state: CoreState; pulses: { current: Pulse[] }; stage: RefObject<HTMLDivElement | null>;
  awake: boolean; rush: { current: boolean }; settled: boolean; dying?: { current: boolean }; burst?: { current: number };
};

type Look = { color: string; spin: number; glow: number; busy: number };
type Palette = Record<CoreState, Look>;

export const looks = (idle: string, thinking: string, speaking: string): Palette => ({
  idle: { color: idle, spin: 0.12, glow: 0.8, busy: 0.15 },
  thinking: { color: thinking, spin: 0.9, glow: 1.1, busy: 1 },
  speaking: { color: speaking, spin: 0.35, glow: 1, busy: 0.6 },
  error: { color: "#ff2a1a", spin: 0.02, glow: 0.9, busy: 0 },
  sleeping: { color: "#8a8078", spin: 0.01, glow: 0.22, busy: 0.02 },
});
const JARVIS = looks("#ff8a1f", "#ffb02e", "#ffc247");
const NEURON = looks("#27a8d8", "#7ab8ff", "#4dffc3");

// Boot timeline, placement and smooth mood changes shared by the skins
export function useRig(props: SkinProps, palette: Palette, fit: [number, number] = [6.5, 6.5]) {
  const viewport = useThree((s) => s.viewport);
  const size = useThree((s) => s.size);
  const group = useRef<THREE.Group>(null);
  const goalColor = useRef(new THREE.Color());
  const rig = useRef({
    time: props.settled ? END : 0, last: 0, rate: 1, born: 0, wave: 0,
    color: new THREE.Color(palette.idle.color), spin: 0, glow: 0.8, busy: 0, flicker: 1,
    still: matchMedia("(prefers-reduced-motion: reduce)").matches,
  });

  useFrame(({ clock }, delta) => {
    const run = rig.current;
    const now = performance.now() / 1000;
    const goal = palette[props.state];
    const ease = 1 - Math.exp(-delta * 4);
    if (!run.born) run.born = now;
    if (props.awake) {
      if (run.still) run.time = props.dying?.current ? 0 : END;
      if (props.dying?.current && run.rate > 0) {
        run.rate = -1.2;
        run.time = Math.min(run.time, END);
      }
      if (props.rush.current && run.rate === 1) run.rate = Math.max(1, (END - run.time) / 0.5);
      if (run.last) run.time = Math.max(0, Math.min(END + 1, run.time + (now - run.last) * run.rate));
      run.last = now;
    }
    run.color.lerp(goalColor.current.set(goal.color), ease);
    run.spin += (goal.spin - run.spin) * ease;
    run.glow += (goal.glow - run.glow) * ease;
    run.busy += (goal.busy - run.busy) * ease;
    run.flicker = props.state === "error" && Math.sin(clock.elapsedTime * 22) > 0 ? 0.35 : 1;
    props.pulses.current = props.pulses.current.filter((p) => now - p.born < 1);
    run.wave = Math.min(1.5, props.pulses.current.reduce((sum, p) => sum + Math.exp(-(now - p.born) * 7), 0));

    const box = props.stage.current?.getBoundingClientRect();
    if (!group.current || !box) return;
    const unit = viewport.width / size.width;
    const slide = ramp(run.time, SLIDE_AT, SLIDE_AT + SLIDE_FOR);
    const k = slide * slide * (3 - 2 * slide);
    group.current.position.set(
      (box.left + box.width / 2 - size.width / 2) * unit * k,
      (size.height / 2 - box.top - box.height / 2) * unit * k,
      0
    );
    const full = Math.min(size.width / fit[0], size.height / fit[1]);
    const placed = Math.min(box.width / fit[0], box.height / fit[1]);
    // Fades in by growing when you switch skins
    const grow = 0.85 + 0.15 * ramp(now - run.born, 0, 0.6);
    group.current.scale.setScalar((full + (placed - full) * k) * unit * grow);
  });

  return { group, rig };
}

export const glowing = { transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending };

function geometry(points: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  return g;
}

// Rough circular band: broken arcs with uneven radial spikes
function band(radius: number, spikes: number) {
  const points: number[] = [];
  const at = (a: number, r: number, z: number) => points.push(Math.cos(a) * r, Math.sin(a) * r, z);
  for (let a = 0; a < Math.PI * 2; a += 0.025) {
    const z = (Math.random() - 0.5) * 0.18;
    const r = radius + (Math.random() - 0.5) * 0.1;
    if (Math.sin(a * 5 + radius * 9) > -0.6) {
      at(a, r, z);
      at(a + 0.04, r, z);
    }
    if (Math.random() < spikes) {
      at(a, r, z);
      at(a, r + Math.random() ** 2 * 0.4, z);
    }
  }
  return geometry(points);
}

export function JarvisCore(props: SkinProps) {
  const { group, rig } = useRig(props, JARVIS);
  const bands = useMemo(() => [0.7, 0.85, 1.2, 1.55, 1.65, 2.05, 2.15, 2.25].map((r, i) => band(r, i % 3 ? 0.25 : 0.55)), []);
  const orbits = useMemo(() => [0.35, 0.45, 0.55].map((r) => band(r, 0.05)), []);
  const dust = useMemo(() => {
    const points: number[] = [];
    for (let i = 0; i < 900; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.3 + Math.sqrt(Math.random()) * 2.2;
      points.push(Math.cos(a) * r, Math.sin(a) * r, (Math.random() - 0.5) * 0.5);
    }
    return geometry(points);
  }, []);
  const rings = useRef<(THREE.LineSegments | null)[]>([]);
  const loops = useRef<(THREE.LineSegments | null)[]>([]);
  const motes = useRef<THREE.Points>(null);
  const heart = useRef<THREE.Mesh>(null);

  useFrame(({ clock }, delta) => {
    const run = rig.current;
    const t = clock.elapsedTime;
    const lit = (i: number) => {
      const age = run.time - RINGS_AT - i * 0.18;
      return age < 0 ? 0 : age > 0.3 ? 1 : Math.random();
    };
    rings.current.forEach((ring, i) => {
      if (!ring) return;
      ring.rotation.z += delta * run.spin * (i % 2 ? 1 : -0.7);
      const away = part(props.burst?.current ?? 0, i / 8);
      ring.scale.setScalar(1 + run.wave * 0.05 * Math.sin(i * 1.7 + t * 9) + away * (0.4 + i * 0.08));
      ring.rotation.x = scatter(i, 1) * away * 2.5;
      ring.rotation.y = scatter(i, 2) * away * 2.5;
      (ring.material as THREE.LineBasicMaterial).color.copy(run.color)
        .multiplyScalar((run.glow + run.wave * 0.9) * lit(i) * run.flicker * (1 - away * 0.85));
    });
    const centre = ignite(run.time) * run.flicker * (run.glow < 0.4 ? 0.35 : 1);
    loops.current.forEach((loop, i) => {
      if (!loop) return;
      loop.rotation.x += delta * (run.spin + 0.15) * (i + 1) * 0.9;
      loop.rotation.y += delta * (run.spin + 0.1) * (3 - i);
      loop.scale.setScalar(1 + part(props.burst?.current ?? 0, i / 3) * (2 + i));
      (loop.material as THREE.LineBasicMaterial).color.copy(run.color).multiplyScalar(1.8 * centre);
    });
    if (heart.current) {
      heart.current.scale.setScalar(1 + run.wave * 0.5);
      (heart.current.material as THREE.MeshBasicMaterial).color.copy(run.color).multiplyScalar(3 * centre);
    }
    if (motes.current) {
      const cloud = props.burst?.current ?? 0;
      motes.current.rotation.z -= delta * (run.spin * 0.6 + cloud * 7); // dust swirls while swapping
      motes.current.scale.setScalar(1 + cloud * 0.5 * (1 + Math.sin(t * 6) * 0.15));
      (motes.current.material as THREE.PointsMaterial).color.copy(run.color).multiplyScalar(run.glow * lit(4));
    }
    if (group.current) {
      group.current.rotation.x = -0.3 + Math.sin(t * 0.3) * 0.1;
      group.current.rotation.y = Math.sin(t * 0.22) * 0.25;
    }
  });

  return (
    <group ref={group}>
      {bands.map((g, i) => (
        <lineSegments key={i} ref={(el) => { rings.current[i] = el; }} geometry={g}>
          <lineBasicMaterial {...glowing} opacity={0.7} />
        </lineSegments>
      ))}
      {orbits.map((g, i) => (
        <lineSegments key={i} ref={(el) => { loops.current[i] = el; }} geometry={g} rotation={[i, i * 2, 0]}>
          <lineBasicMaterial {...glowing} />
        </lineSegments>
      ))}
      <points ref={motes} geometry={dust}>
        <pointsMaterial {...glowing} size={0.025} />
      </points>
      <mesh ref={heart}>
        <icosahedronGeometry args={[0.16, 1]} />
        <meshBasicMaterial wireframe toneMapped={false} />
      </mesh>
    </group>
  );
}

const NODES = 170;
const SIGNALS = 90;

// A rough ball of neurons, each joined to its three nearest neighbours
function network() {
  const nodes = [new THREE.Vector3()];
  while (nodes.length < NODES) {
    const v = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
    if (v.length() <= 1) nodes.push(v.multiply(new THREE.Vector3(2.5, 2.1, 1.4)));
  }
  const edges: [THREE.Vector3, THREE.Vector3][] = [];
  nodes.forEach((a) => {
    [...nodes].sort((x, y) => a.distanceToSquared(x) - a.distanceToSquared(y)).slice(1, 4)
      .forEach((b) => edges.push([a, b]));
  });
  // Inner connections first, so the network grows outward as it wakes
  edges.sort((x, y) => x[0].length() - y[0].length());
  nodes.sort((a, b) => a.length() - b.length());
  return { nodes, edges };
}

export function NeuronCore(props: SkinProps) {
  const { group, rig } = useRig(props, NEURON);
  const { nodes, edges } = useMemo(network, []);
  const web = useMemo(() => geometry(edges.flatMap(([a, b]) => [...a.toArray(), ...b.toArray()])), [edges]);
  const cells = useMemo(() => geometry(nodes.flatMap((n) => n.toArray())), [nodes]);
  const sparks = useMemo(() => geometry(new Array(SIGNALS * 3).fill(0)), []);
  const travel = useRef(Array.from({ length: SIGNALS }, () => ({ edge: Math.floor(Math.random() * NODES * 3), at: Math.random() })));
  const lines = useRef<THREE.LineSegments>(null);
  const dots = useRef<THREE.Points>(null);
  const firing = useRef<THREE.Points>(null);
  const soma = useRef<THREE.Mesh>(null);
  const moved = useRef(false);

  useFrame(({ clock }, delta) => {
    const run = rig.current;
    const t = clock.elapsedTime;
    const grown = ramp(run.time, RINGS_AT, SLIDE_AT);
    const apart = props.burst?.current ?? 0;
    if (apart > 0 || moved.current) {
      moved.current = apart > 0;
      const at = new Map<THREE.Vector3, THREE.Vector3>();
      const cell = cells.getAttribute("position") as THREE.BufferAttribute;
      nodes.forEach((n, i) => {
        const away = part(apart, i / NODES);
        const p = new THREE.Vector3(scatter(i, 1), scatter(i, 2), scatter(i, 3)).multiplyScalar(away * 2.2)
          .add(n).multiplyScalar(1 + away * 0.3);
        at.set(n, p);
        cell.setXYZ(i, p.x, p.y, p.z);
      });
      // Links shrink back into their nodes, and only regrow once those are nearly home
      const reach = 1 - Math.min(1, apart * 3);
      const link = web.getAttribute("position") as THREE.BufferAttribute;
      const end = new THREE.Vector3();
      edges.forEach(([a, b], i) => {
        const from = at.get(a)!;
        end.lerpVectors(from, at.get(b)!, reach);
        link.setXYZ(i * 2, from.x, from.y, from.z);
        link.setXYZ(i * 2 + 1, end.x, end.y, end.z);
      });
      cell.needsUpdate = true;
      link.needsUpdate = true;
    }
    web.setDrawRange(0, Math.floor(edges.length * grown) * 2);
    cells.setDrawRange(0, Math.floor(NODES * grown));

    // Signals run along the connections: more of them while thinking or speaking
    const active = Math.floor(SIGNALS * Math.min(1, run.busy + run.wave * 0.5)) * (grown === 1 ? 1 : 0);
    const position = sparks.getAttribute("position") as THREE.BufferAttribute;
    const point = new THREE.Vector3();
    travel.current.forEach((s, i) => {
      s.at += delta * (0.8 + run.spin * 2 + run.wave * 2);
      if (s.at > 1) {
        s.at = 0;
        s.edge = Math.floor(Math.random() * edges.length);
      }
      const [a, b] = edges[s.edge % edges.length];
      point.lerpVectors(a, b, s.at);
      position.setXYZ(i, point.x, point.y, point.z);
    });
    position.needsUpdate = true;
    sparks.setDrawRange(0, apart > 0.05 ? 0 : active);

    const paint = (object: THREE.Object3D | null, amount: number) => {
      const material = (object as THREE.LineSegments | null)?.material as THREE.LineBasicMaterial | undefined;
      material?.color.copy(run.color).multiplyScalar(amount * run.flicker);
    };
    paint(lines.current, run.glow * 0.4 + run.wave * 0.35);
    paint(dots.current, run.glow * 1.3 + run.wave);
    paint(firing.current, 3);
    paint(soma.current, 3 * ignite(run.time) * (run.glow < 0.4 ? 0.3 : 1));
    soma.current?.scale.setScalar(1 + run.wave * 0.4 + Math.sin(t * 2) * 0.08);
    if (group.current) {
      group.current.rotation.y += delta * run.spin * 0.35;
      group.current.rotation.x = Math.sin(t * 0.25) * 0.2;
    }
  });

  return (
    <group ref={group}>
      <lineSegments ref={lines} geometry={web}>
        <lineBasicMaterial {...glowing} />
      </lineSegments>
      <points ref={dots} geometry={cells}>
        <pointsMaterial {...glowing} size={0.07} />
      </points>
      <points ref={firing} geometry={sparks} frustumCulled={false}>
        <pointsMaterial {...glowing} size={0.1} />
      </points>
      <mesh ref={soma}>
        <icosahedronGeometry args={[0.18, 2]} />
        <meshBasicMaterial toneMapped={false} />
      </mesh>
    </group>
  );
}
