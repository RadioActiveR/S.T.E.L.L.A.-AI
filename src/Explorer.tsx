import { useEffect, useRef, type ReactNode } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

// Scroll to zoom and WASD to move, only while in focus mode
export function Explorer({ active, children }: { active: boolean; children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  const goal = useRef({ zoom: 1, x: 0, y: 0 });
  const held = useRef(new Set<string>());
  const height = useThree((s) => s.viewport.height);

  useEffect(() => {
    const reset = () => {
      goal.current = { zoom: 1, x: 0, y: 0 };
      held.current.clear();
    };
    if (!active) return reset();
    (document.activeElement as HTMLElement | null)?.blur();

    const wheel = (e: WheelEvent) => {
      const g = goal.current;
      const zoom = Math.min(6, Math.max(0.5, g.zoom * Math.exp(-e.deltaY * 0.0012)));
      // Keeps the middle of the screen fixed while zooming
      g.x *= zoom / g.zoom;
      g.y *= zoom / g.zoom;
      g.zoom = zoom;
    };
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || (e.target as Element).matches?.("input, textarea, select")) return;
      const key = e.key.toLowerCase();
      if (key === "r") reset();
      else if ("wasd".includes(key)) held.current.add(key);
    };
    const up = (e: KeyboardEvent) => held.current.delete(e.key.toLowerCase());
    const clear = () => held.current.clear();

    addEventListener("wheel", wheel);
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    addEventListener("blur", clear);
    return () => {
      removeEventListener("wheel", wheel);
      removeEventListener("keydown", down);
      removeEventListener("keyup", up);
      removeEventListener("blur", clear);
      reset();
    };
  }, [active]);

  useFrame((_, delta) => {
    const g = goal.current;
    const keys = held.current;
    const step = height * 0.6 * Math.min(delta, 0.05);
    // The view moves in the direction of the key, so the core slides the other way
    if (keys.has("a")) g.x += step;
    if (keys.has("d")) g.x -= step;
    if (keys.has("w")) g.y -= step;
    if (keys.has("s")) g.y += step;
    const node = group.current;
    if (!node) return;
    const ease = 1 - Math.exp(-delta * 10);
    node.scale.setScalar(node.scale.x + (g.zoom - node.scale.x) * ease);
    node.position.x += (g.x - node.position.x) * ease;
    node.position.y += (g.y - node.position.y) * ease;
  });

  return <group ref={group}>{children}</group>;
}
