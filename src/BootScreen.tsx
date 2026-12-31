export function BootScreen({ boot, rings, onSkip }: { boot: string; rings: string; onSkip: () => void }) {
  return (
    <div className={boot ? "boot" : "boot gone"} role="status">
      <h2>STELLA boot sequence</h2>
      <div className="loader" aria-hidden="true" />
      <p>Reading layer weights: {rings}</p>
      <p>{rings === "loading" ? "Waiting for Ollama" : boot}</p>
      <button onClick={onSkip}>Skip</button>
    </div>
  );
}
