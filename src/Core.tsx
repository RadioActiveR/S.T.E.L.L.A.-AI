import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

export type CoreState = "idle" | "thinking" | "speaking" | "error";

const LAYERS = 32;

const MOOD = {
  idle:     { color: "#ff8a1f", spin: 0.08, glow: 0.8, squeeze: 1.0,  pulse: 0 },
  thinking: { color: "#ffb02e", spin: 0.6,  glow: 1.1, squeeze: 0.86, pulse: 0.2 },
  speaking: { color: "#ffc247", spin: 0.22, glow: 1.0, squeeze: 1.03, pulse: 1 },
  error:    { color: "#ff2a1a", spin: 0.02, glow: 0.9, squeeze: 1.0,  pulse: 0 },
};

// Broken arcs plus short radial ticks. Random for now, real tensor data later.
function makeRing(radius: number) {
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
      if (Math.random() > 0.65) {
        at(angle + t, radius, z);
        at(angle + t, radius + Math.random() * 0.14, z);
      }
    }
    angle += length + Math.random() * 0.3;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  return geometry;
}

export default function Core({ state }: { state: CoreState }) {
  const rings = useMemo(
    () => Array.from({ length: LAYERS }, (_, i) => makeRing(0.55 + i * 0.062)),
    []
  );
  // Keeps the whole core inside its space at any window size
  const viewport = useThree((s) => s.viewport);
  const fit = Math.min(viewport.width, viewport.height) / 6.5;
  const group = useRef<THREE.Group>(null);
  const lines = useRef<(THREE.LineSegments | null)[]>([]);
  const heart = useRef<THREE.Mesh>(null);
  const live = useRef({ ...MOOD.idle, color: new THREE.Color(MOOD.idle.color) });
  const target = useRef(new THREE.Color());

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

    lines.current.forEach((line, i) => {
      if (!line) return;
      line.rotation.z += delta * now.spin * (i % 2 ? 1 : -0.6) * (1 + (i % 5) * 0.2);
      // A wave travelling from the centre outward, layer by layer
      const wave = Math.pow(Math.max(0, Math.sin(t * 6 - i * 0.35)), 6) * now.pulse;
      const material = line.material as THREE.LineBasicMaterial;
      material.color.copy(now.color).multiplyScalar((now.glow + wave * 2.2) * flicker);
    });

    if (group.current) {
      group.current.scale.setScalar((now.squeeze + Math.sin(t * 1.2) * 0.012) * fit);
      group.current.rotation.x = -0.35 + Math.sin(t * 0.3) * 0.08;
      group.current.rotation.y = Math.sin(t * 0.2) * 0.2;
    }
    if (heart.current) {
      heart.current.rotation.x += delta * now.spin * 2;
      heart.current.rotation.y += delta * 0.5;
      const material = heart.current.material as THREE.MeshBasicMaterial;
      material.color.copy(now.color).multiplyScalar(2.5 * flicker);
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
      <mesh ref={heart}>
        <torusKnotGeometry args={[0.22, 0.025, 120, 8, 2, 5]} />
        <meshBasicMaterial toneMapped={false} />
      </mesh>
    </group>
  );
}
