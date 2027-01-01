import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { part } from "./CoreSwap";
import { RINGS_AT, ignite } from "./Core";
import { glowing, looks, useRig, type SkinProps } from "./Skins";

export type LayerSample = { norms: [number[], number[]]; links: [number[], number[]] };

const PALETTE = looks("#ff9a2e", "#ffc04d", "#ffd36b");
const NODES = 8;
const WIDTH = 10;
const nodeY = (n: number) => 1.6 - (n * 3.6) / (NODES - 1);
const NEGATIVE = new THREE.Color("#3da9ff");
const POSITIVE = new THREE.Color("#ff9a2e");
const UNSURE = new THREE.Color("#6dff8b");

// Columns: input, then attention and feed-forward for each layer, then output
function build(data: LayerSample[]) {
  const layers = data.length || 32;
  const columns = layers * 2 + 2;
  const x = (c: number) => (c / (columns - 1) - 0.5) * WIDTH;
  const high = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length * 0.95)] || 1;
  const linkTop = high(data.flatMap((l) => [...l.links[0], ...l.links[1]].map(Math.abs)));
  const norms = data.flatMap((l) => [...l.norms[0], ...l.norms[1]]);
  const normTop = high(norms);
  const normLow = norms.reduce((a, b) => Math.min(a, b), normTop);

  const points: number[] = [];
  const colors: THREE.Color[] = [];
  const column: number[] = [];
  const line = (c: number, a: [number, number], b: [number, number], color: THREE.Color) => {
    points.push(a[0], a[1], 0, b[0], b[1], 0);
    colors.push(color, color);
    column.push(c, c);
  };
  for (let c = 0; c < columns - 1; c++) {
    // The wires from column c lead into stage c (the first and last are decoration)
    const weights = data[Math.floor(c / 2)]?.links[c % 2];
    const real = c < layers * 2 && weights;
    for (let a = 0; a < NODES; a++)
      for (let b = 0; b < NODES; b++) {
        const w = real ? weights[a * NODES + b] ?? 0 : 0;
        const color = real
          ? (w < 0 ? NEGATIVE : POSITIVE).clone().multiplyScalar(Math.min(1, Math.abs(w) / linkTop) ** 2 * 0.5)
          : new THREE.Color(0.05, 0.04, 0.02);
        line(c, [x(c), nodeY(a)], [x(c + 1), nodeY(b)], color);
      }
  }
  // The bypass line that carries information past each layer
  const bypass = new THREE.Color("#8a7a30");
  for (let l = 0; l < layers; l++) {
    const [from, to] = [x(2 * l + 1) - 0.05, x(2 * l + 2) + 0.05];
    line(2 * l + 1, [from, 1.75], [from + 0.05, 2.05], bypass);
    line(2 * l + 1, [from + 0.05, 2.05], [to - 0.05, 2.05], bypass);
    line(2 * l + 2, [to - 0.05, 2.05], [to, 1.75], bypass);
  }
  const nodes = Array.from({ length: columns * NODES }, (_, i) => {
    const c = Math.floor(i / NODES);
    const value = c > 0 && c < columns - 1 ? data[Math.floor((c - 1) / 2)]?.norms[(c - 1) % 2][i % NODES] : undefined;
    const size = value === undefined ? 0.5 : Math.min(1, Math.max(0, (value - normLow) / (normTop - normLow || 1)));
    return { x: x(c), y: nodeY(i % NODES), column: c, size };
  });
  return { layers, columns, points, colors, column, nodes, x };
}

export function DiagramCore(props: SkinProps & { data: LayerSample[] }) {
  const { group, rig } = useRig(props, PALETTE, [10.6, 5]);
  const net = useMemo(() => build(props.data), [props.data]);
  const wires = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(net.points, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(net.points.length, 3));
    return g;
  }, [net]);
  const dots = useRef<THREE.InstancedMesh>(null);
  const marker = useRef<THREE.Mesh>(null);
  const moved = useRef(false);
  const mouse = useRef<{ x: number; y: number } | null>(null);
  const tip = useRef<HTMLDivElement | null>(null);
  const size = useThree((s) => s.size);
  const viewport = useThree((s) => s.viewport);

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    net.nodes.forEach((n, i) => {
      dummy.position.set(n.x, n.y, 0.01);
      dummy.scale.setScalar(0.022 + n.size * 0.03);
      dummy.updateMatrix();
      dots.current?.setMatrixAt(i, dummy.matrix);
    });
    if (dots.current) dots.current.instanceMatrix.needsUpdate = true;
  }, [net]);

  useEffect(() => {
    const box = document.createElement("div");
    box.className = "layer-tip";
    box.hidden = true;
    document.body.appendChild(box);
    tip.current = box;
    // Only react when the pointer is over the empty middle column
    const move = (e: PointerEvent) => {
      const over = (e.target as Element).classList?.contains("stage");
      mouse.current = over ? { x: e.clientX, y: e.clientY } : null;
    };
    const leave = () => (mouse.current = null);
    addEventListener("pointermove", move);
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      box.remove();
    };
  }, []);

  useFrame(({ clock }) => {
    const run = rig.current;
    const t = clock.elapsedTime;
    const now = performance.now() / 1000;
    // Wake-up: the two outer columns ignite slowly, then the rest flicker on from both edges inward
    const reveal = (c: number) => {
      const fromEdge = Math.min(c, net.columns - 1 - c);
      if (fromEdge === 0) return ignite(run.time);
      const age = run.time - RINGS_AT - (fromEdge / (net.columns / 2)) * 1.4;
      return age < 0 ? 0 : age > 0.25 ? 1 : Math.random();
    };
    const shown: number[] = [];
    // Brightness and doubt per column: one pulse per token, waves while thinking
    const level: number[] = [];
    const doubt: number[] = [];
    for (let c = 0; c < net.columns; c++) {
      let hit = 0;
      let unsure = 0;
      for (const p of props.pulses.current) {
        const near = Math.exp(-(((now - p.born) * 90 - c) ** 2) / 8);
        hit += near * (0.5 + p.p);
        unsure = Math.max(unsure, near * (1 - p.p));
      }
      const wave = Math.max(0, Math.sin(t * (1.5 + run.busy * 6) - c * 0.25)) ** 8 * (0.25 + run.busy);
      shown[c] = reveal(c);
      level[c] = (run.glow + wave * 1.5 + Math.min(hit, 2) * 2) * run.flicker;
      doubt[c] = unsure;
    }

    const apart = props.burst?.current ?? 0;
    const turn = apart * apart * (3 - 2 * apart);
    if (group.current) {
      group.current.rotation.y = turn * 0.85;
      group.current.rotation.x = turn * 0.22;
    }
    if (apart > 0 || moved.current) {
      moved.current = apart > 0;
      // Where a point on the flat diagram sits once its column has rolled into a ring
      const place = (x: number, y: number, c: number): [number, number, number] => {
        const away = part(apart, c / net.columns);
        const n = Math.round(((nodeY(0) - y) / 3.6) * (NODES - 1));
        const angle = (Math.min(n, NODES) / NODES) * Math.PI * 2 + c * 0.12 + apart * 1.5;
        return [
          x * (1 - away * 0.4),
          y + (Math.cos(angle) * 1.3 - y) * away,
          Math.sin(angle) * 1.3 * away,
        ];
      };
      const position = wires.getAttribute("position") as THREE.BufferAttribute;
      for (let v = 0; v < position.count; v++) {
        const x = net.points[v * 3];
        const c = Math.min(net.columns - 1, Math.max(0, Math.round((x / WIDTH + 0.5) * (net.columns - 1))));
        position.setXYZ(v, ...place(x, net.points[v * 3 + 1], c));
      }
      position.needsUpdate = true;
      const dummy = new THREE.Object3D();
      net.nodes.forEach((n, i) => {
        dummy.position.set(...place(n.x, n.y, n.column));
        dummy.scale.setScalar(0.022 + n.size * 0.03);
        dummy.updateMatrix();
        dots.current?.setMatrixAt(i, dummy.matrix);
      });
      if (dots.current) dots.current.instanceMatrix.needsUpdate = true;
    }

    const asleep = props.state === "sleeping";
    const paint = wires.getAttribute("color") as THREE.BufferAttribute;
    net.colors.forEach((color, i) => {
      const c = net.column[i];
      // A wire appears only once both of its ends are lit
      const arch = net.points[i * 3 + 1] > 1.7 ? 1 - turn : 1;
      const k = level[c] * Math.min(1, shown[c], shown[Math.min(c + 1, net.columns - 1)]) * (1 - turn * 0.82) * arch;
      const grey = asleep ? (color.r + color.g + color.b) / 3 : 0;
      paint.setXYZ(i, (grey || color.r) * k, (grey || color.g) * k, (grey || color.b) * k);
    });
    paint.needsUpdate = true;

    const shade = new THREE.Color();
    net.nodes.forEach((n, i) => {
      shade.copy(run.color).lerp(UNSURE, Math.min(1, doubt[n.column] * 1.6));
      dots.current?.setColorAt(i, shade.multiplyScalar(level[n.column] * shown[n.column] * (0.35 + n.size) * (1 - turn * 0.4)));
    });
    if (dots.current?.instanceColor) dots.current.instanceColor.needsUpdate = true;

    // Hover details
    const box = tip.current;
    const g = group.current;
    if (!box || !g || !marker.current) return;
    const at = mouse.current;
    const unit = viewport.width / size.width;
    // worldToLocal also accounts for focus-mode zoom and movement
    const local = g.worldToLocal(new THREE.Vector3(
      at ? (at.x - size.width / 2) * unit : 999,
      at ? (size.height / 2 - at.y) * unit : 999,
      0
    ));
    const localX = local.x;
    const localY = local.y;
    const c = Math.round((localX / WIDTH + 0.5) * (net.columns - 1));
    const layer = Math.floor((c - 1) / 2);
    const inside = at && c > 0 && c < net.columns - 1 && localY > -2.3 && localY < 2.3;
    marker.current.visible = !!inside;
    box.hidden = !inside;
    if (!inside) return;
    marker.current.position.x = (net.x(2 * layer + 1) + net.x(2 * layer + 2)) / 2;
    const data = props.data[layer];
    const describe = (name: string, stage: number) => {
      const w = data.links[stage];
      return `${name}: weights ${Math.min(...w).toFixed(3)} to ${Math.max(...w).toFixed(3)}`;
    };
    box.textContent = data
      ? `Layer ${layer + 1} of ${net.layers}\n${describe("Attention output", 0)}\n${describe("Feed-forward", 1)}\n64 sampled from each`
      : `Layer ${layer + 1}: weights not loaded`;
    box.style.left = `${Math.min(at.x + 14, innerWidth - 300)}px`;
    box.style.top = `${at.y + 14}px`;
  });

  return (
    <group ref={group}>
      <lineSegments geometry={wires} frustumCulled={false}>
        <lineBasicMaterial {...glowing} vertexColors />
      </lineSegments>
      <instancedMesh key={net.nodes.length} ref={dots} args={[undefined, undefined, net.nodes.length]} frustumCulled={false}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <mesh ref={marker} visible={false}>
        <planeGeometry args={[WIDTH / net.layers, 4.5]} />
        <meshBasicMaterial color="#e6c832" transparent opacity={0.15} depthWrite={false} />
      </mesh>
    </group>
  );
}
