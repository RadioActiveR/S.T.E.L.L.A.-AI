import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { running, type Loaded } from "./ollama";

export function CodeRain() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    let drops: number[] = [];
    function step() {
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
    function resize() {
      canvas.width = innerWidth;
      canvas.height = innerHeight;
      drops = Array.from({ length: Math.ceil(innerWidth / 18) }, () => Math.random() * 60);
      for (let i = 0; i < 60; i++) step();
    }
    resize();
    addEventListener("resize", resize);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = still ? 0 : setInterval(step, 90);
    return () => {
      removeEventListener("resize", resize);
      clearInterval(timer);
    };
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

export function Spark({ values, max, length = 20 }: { values: number[]; max?: number; length?: number }) {
  const top = max ?? Math.max(1, ...values);
  const points = values.map((v, i) => `${(i / (length - 1)) * 100},${30 - (v / top) * 28}`).join(" ");
  return (
    <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points} />
    </svg>
  );
}

// Checks every few seconds what Ollama has loaded
export function useLoaded() {
  // undefined means not known yet, null means not loaded
  const [loaded, setLoaded] = useState<Loaded | null>();
  const check = () => running().then(setLoaded, () => setLoaded(undefined));
  useEffect(() => {
    check();
    const timer = setInterval(check, 5000);
    return () => clearInterval(timer);
  }, []);
  return [loaded, check] as const;
}

export type Metrics = {
  cpu: number; ram_used: number; ram_total: number; disk_used: number; disk_total: number;
  down: number; up: number; uptime: number; gpu: { name: string; values: (number | null)[] } | null;
  cores: number[]; ghz: number; swap_used: number; swap_total: number;
};

const gb = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);
const rate = (bytes: number) =>
  bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB/s` : `${Math.round(bytes / 1e3)} KB/s`;

function Gauge({ label, value, history }: { label: string; value: string; history?: number[] }) {
  return (
    <div className="gauge">
      <span>{label}</span>
      <b>{value}</b>
      {history && <Spark values={history} max={100} length={120} />}
    </div>
  );
}

function Graphics({ gpu, past }: { gpu: NonNullable<Metrics["gpu"]>; past: Metrics[] }) {
  const [load, used, total, temp, watts, mhz] = gpu.values;
  const show = (v: number | null, unit: string) => (v === null ? "n/a" : `${v}${unit}`);
  return (
    <>
      <div>{gpu.name}</div>
      <Gauge label="Load" value={show(load, "%")} history={past.map((m) => m.gpu?.values[0] ?? 0)} />
      <Gauge label="Dedicated memory"
        value={used === null || total === null ? "n/a" : `${(used / 1024).toFixed(1)} of ${(total / 1024).toFixed(1)} GB`}
        history={past.map((m) => ((m.gpu?.values[1] ?? 0) / (m.gpu?.values[2] || 1)) * 100)} />
      <Gauge label="Temp" value={show(temp, " °C")} />
      <Gauge label="Power" value={show(watts, " W")} />
      <Gauge label="Core clock" value={show(mhz, " MHz")} />
    </>
  );
}

export function SystemPanels({ onReading, refresh }: { onReading: (m: Metrics) => void; refresh: number }) {
  const [now, setNow] = useState<Metrics | null>(null);
  const [past, setPast] = useState<Metrics[]>([]);
  const [battery, setBattery] = useState("unavailable");
  const [error, setError] = useState("");

  useEffect(() => {
    let timer = 0;
    let stopped = false;
    async function poll() {
      const began = performance.now();
      try {
        const m = await invoke<Metrics>("metrics");
        setNow(m);
        onReading(m);
        setPast((list) => [...list, m].slice(-120));
        setError("");
      } catch (e) {
        setError(String(e));
      }
      const power = await (navigator as any).getBattery?.();
      if (power) setBattery(`${Math.round(power.level * 100)}%${power.charging ? ", charging" : ""}`);
      if (!stopped) timer = window.setTimeout(poll, Math.max(0, refresh - (performance.now() - began)));
    }
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [refresh]);

  if (!now) return <Panel title="System diagnostics">{error || "Scanning"}</Panel>;
  return (
    <>
      <Panel title="System diagnostics">
        <Gauge label="CPU" value={`${now.cpu.toFixed(0)}%`} history={past.map((m) => m.cpu)} />
        <div className="cores" aria-label="Load per CPU thread">
          {now.cores.map((c, i) => <i key={i} style={{ height: `${Math.max(4, c)}%` }} />)}
        </div>
        <Gauge label="Clock" value={`${now.ghz.toFixed(2)} GHz`} />
        <Gauge label="RAM" value={`${gb(now.ram_used)} of ${gb(now.ram_total)} GB`}
          history={past.map((m) => (m.ram_used / m.ram_total) * 100)} />
        <Gauge label="Swap" value={`${gb(now.swap_used)} of ${gb(now.swap_total)} GB`} />
      </Panel>
      <Panel title="Graphics">
        {now.gpu ? <Graphics gpu={now.gpu} past={past} /> : "No NVIDIA reading"}
      </Panel>
      <Panel title="Storage, network, power">
        <Gauge label="Disks" value={`${gb(now.disk_used)} of ${gb(now.disk_total)} GB`} />
        <Gauge label="Down" value={rate(now.down)} />
        <Gauge label="Up" value={rate(now.up)} />
        <Gauge label="Battery" value={battery} />
        <Gauge label="Uptime" value={`${Math.floor(now.uptime / 3600)} h ${Math.floor(now.uptime / 60) % 60} min`} />
      </Panel>
    </>
  );
}
