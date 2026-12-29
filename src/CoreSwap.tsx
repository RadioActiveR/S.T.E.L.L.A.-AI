import { useRef } from "react";
import { useFrame } from "@react-three/fiber";

export type Burst = { current: number }; // 0 is assembled, 1 is blown apart

const clamp = (v: number) => Math.min(1, Math.max(0, v));

// How far one piece is from home. Pieces with a low order return first.
export function part(burst: number, order: number) {
  const v = clamp(burst * 1.8 - (1 - order) * 0.8);
  return v * v * (3 - 2 * v);
}

// A steady "random" number from -1 to 1 for each piece
export const scatter = (i: number, salt: number) => Math.sin(i * 12.9898 + salt * 78.233);

// Blows the core apart while models change, then lets it reassemble
export function BurstDriver({ active, burst }: { active: boolean; burst: Burst }) {
  const still = useRef(matchMedia("(prefers-reduced-motion: reduce)").matches);
  useFrame((_, delta) => {
    if (still.current) return;
    const step = Math.min(delta, 0.05);
    burst.current = clamp(burst.current + (active ? step / 0.45 : -step / 1.5));
  });
  return null;
}
