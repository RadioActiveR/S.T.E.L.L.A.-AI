import { useEffect, useRef, useState, type ReactNode } from "react";
import { running, type Loaded } from "./ollama";

export function CodeRain() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    let drops: number[] = [];
    function draw() {
      if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
        canvas.width = innerWidth;
        canvas.height = innerHeight;
        drops = Array.from({ length: Math.ceil(innerWidth / 18) }, () => Math.random() * 60);
      }
      // Fade old characters while keeping the canvas see-through
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0,0.12)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#6dff8b";
      ctx.font = "13px monospace";
      drops.forEach((y, x) => {
        ctx.fillText(String(Math.floor(Math.random() * 10)), x * 18, y * 16);
        drops[x] = y * 16 > canvas.height && Math.random() > 0.97 ? 0 : y + 1;
      });
    }
    draw();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(draw, 90);
    return () => clearInterval(timer);
  }, []);
  return <canvas ref={ref} className="rain" aria-hidden="true" />;
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function Spark({ values }: { values: number[] }) {
  const top = Math.max(1, ...values);
  const points = values.map((v, i) => `${(i / 19) * 100},${30 - (v / top) * 28}`).join(" ");
  return (
    <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points} />
    </svg>
  );
}

// Checks every few seconds what Ollama has loaded
export function useLoaded() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    const check = () => running().then(setLoaded, () => setLoaded(null));
    check();
    const timer = setInterval(check, 5000);
    return () => clearInterval(timer);
  }, []);
  return loaded;
}
