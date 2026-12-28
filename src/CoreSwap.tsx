import { useRef, type ReactNode, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

// While models change, the core spins down into itself, then springs back open
export function CoreSwap({ active, stage, children }: {
  active: boolean; stage: RefObject<HTMLDivElement | null>; children: ReactNode;
}) {
  const group = useRef<THREE.Group>(null);
  const viewport = useThree((s) => s.viewport);
  const size = useThree((s) => s.size);
  const motion = useRef({ scale: 1, speed: 0, angle: 0, spin: 0 });
  const still = useRef(matchMedia("(prefers-reduced-motion: reduce)").matches);

  useFrame(({ clock }, delta) => {
    const node = group.current;
    const box = stage.current?.getBoundingClientRect();
    if (!node || !box || still.current) return;
    const m = motion.current;
    const step = Math.min(delta, 0.05);
    const goal = active ? 0.3 + Math.sin(clock.elapsedTime * 9) * 0.03 : 1;
    // A damped spring, so it overshoots a little on the way back out
    m.speed += (goal - m.scale) * 110 * step;
    m.speed *= Math.exp(-11 * step);
    m.scale += m.speed * step;

    if (active) {
      m.spin += (9 - m.spin) * step * 3;
      m.angle += m.spin * step;
    } else {
      // Finish on a whole turn, so the core ends the way it started
      const whole = Math.ceil(m.angle / (Math.PI * 2)) * Math.PI * 2;
      m.angle += (whole - m.angle) * (1 - Math.exp(-step * 4));
      if (Math.abs(whole - m.angle) < 0.001) m.angle = 0;
      m.spin = 0;
    }

    // Turn and shrink around the middle column, not the middle of the window
    const unit = viewport.width / size.width;
    const x = (box.left + box.width / 2 - size.width / 2) * unit;
    const y = (size.height / 2 - box.top - box.height / 2) * unit;
    const cos = Math.cos(m.angle);
    const sin = Math.sin(m.angle);
    node.position.set(x - m.scale * (x * cos - y * sin), y - m.scale * (x * sin + y * cos), 0);
    node.rotation.z = m.angle;
    node.scale.setScalar(m.scale);
  });

  return <group ref={group}>{children}</group>;
}
